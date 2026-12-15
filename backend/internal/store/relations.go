package store

import (
	"context"
	"database/sql"

	"storyforge/backend/internal/model"
)

func (s *Store) ListRelations(ctx context.Context, projectID string) ([]model.EntityRelation, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, source_type, source_id, target_type, target_id, label, strength, notes, updated_at
		FROM entity_relations WHERE project_id = ? ORDER BY updated_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.EntityRelation{}
	for rows.Next() {
		var r model.EntityRelation
		if err := rows.Scan(&r.ID, &r.ProjectID, &r.SourceType, &r.SourceID, &r.TargetType, &r.TargetID,
			&r.Label, &r.Strength, &r.Notes, &r.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) CreateRelation(ctx context.Context, r model.EntityRelation) (model.EntityRelation, error) {
	if r.ID == "" {
		r.ID = NewID()
	}
	if r.Strength < 1 || r.Strength > 5 {
		r.Strength = 3
	}
	r.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO entity_relations (id, project_id, source_type, source_id, target_type, target_id, label, strength, notes, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.ProjectID, r.SourceType, r.SourceID, r.TargetType, r.TargetID, r.Label, r.Strength, r.Notes, r.UpdatedAt)
	return r, err
}

func (s *Store) UpdateRelation(ctx context.Context, r model.EntityRelation) (model.EntityRelation, error) {
	if r.Strength < 1 || r.Strength > 5 {
		r.Strength = 3
	}
	r.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE entity_relations SET label=?, strength=?, notes=?, updated_at=? WHERE id=?`,
		r.Label, r.Strength, r.Notes, r.UpdatedAt, r.ID)
	if err != nil {
		return r, err
	}
	return r, ensureAffected(res)
}

func (s *Store) DeleteRelation(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM entity_relations WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

func (s *Store) ApplyRelations(ctx context.Context, projectID string, rels []model.EntityRelation) error {
	return s.withTx(ctx, func(tx *sql.Tx) error {
		now := NowISO()
		for _, r := range rels {
			if r.SourceID == "" || r.TargetID == "" || r.Label == "" {
				continue
			}
			str := r.Strength
			if str < 1 || str > 5 {
				str = 3
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO entity_relations (id, project_id, source_type, source_id, target_type, target_id, label, strength, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, r.SourceType, r.SourceID, r.TargetType, r.TargetID, r.Label, str, r.Notes, now); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) GetTopologyGraph(ctx context.Context, projectID string) (model.TopologyGraph, error) {
	graph := model.TopologyGraph{
		Nodes: []model.TopologyNode{},
		Edges: []model.TopologyEdge{},
	}
	nodeExists := map[string]bool{}

	chars, err := s.ListCharacters(ctx, projectID)
	if err != nil {
		return graph, err
	}
	for _, c := range chars {
		nodeExists[c.ID] = true
		graph.Nodes = append(graph.Nodes, model.TopologyNode{
			ID:       c.ID,
			Type:     "character",
			Label:    c.Name,
			Subtitle: c.Role + emptyPrefix(" · ", c.Faction),
			Status:   c.Status,
		})
	}

	items, err := s.ListItems(ctx, projectID)
	if err != nil {
		return graph, err
	}
	for _, it := range items {
		nodeExists[it.ID] = true
		graph.Nodes = append(graph.Nodes, model.TopologyNode{
			ID:       it.ID,
			Type:     "item",
			Label:    it.Name,
			Subtitle: it.Category + emptyPrefix(" · ", it.Grade),
			Status:   it.Status,
		})
		if it.OwnerCharacterID != "" && nodeExists[it.OwnerCharacterID] {
			graph.Edges = append(graph.Edges, model.TopologyEdge{
				ID:       "inferred-item-" + it.ID,
				SourceID: it.OwnerCharacterID,
				TargetID: it.ID,
				Label:    "持有",
				Strength: 3,
				Inferred: true,
			})
		}
	}

	skills, err := s.ListSkills(ctx, projectID)
	if err != nil {
		return graph, err
	}
	for _, sk := range skills {
		nodeExists[sk.ID] = true
		graph.Nodes = append(graph.Nodes, model.TopologyNode{
			ID:       sk.ID,
			Type:     "skill",
			Label:    sk.Name,
			Subtitle: sk.Proficiency,
			Status:   "active",
		})
		if sk.OwnerCharacterID != "" && nodeExists[sk.OwnerCharacterID] {
			graph.Edges = append(graph.Edges, model.TopologyEdge{
				ID:       "inferred-skill-" + sk.ID,
				SourceID: sk.OwnerCharacterID,
				TargetID: sk.ID,
				Label:    "掌握",
				Strength: 3,
				Inferred: true,
			})
		}
	}

	hooks, err := s.ListPlotHooks(ctx, projectID)
	if err != nil {
		return graph, err
	}
	for _, h := range hooks {
		nodeExists[h.ID] = true
		graph.Nodes = append(graph.Nodes, model.TopologyNode{
			ID:       h.ID,
			Type:     "hook",
			Label:    h.Title,
			Subtitle: h.PayoffTiming,
			Status:   h.Status,
		})
		for idx, relID := range h.RelatedEntities {
			if nodeExists[relID] {
				graph.Edges = append(graph.Edges, model.TopologyEdge{
					ID:       "inferred-hook-" + h.ID + "-" + string(rune('0'+idx)),
					SourceID: h.ID,
					TargetID: relID,
					Label:    "关联伏笔",
					Strength: 2,
					Inferred: true,
				})
			}
		}
	}

	events, err := s.ListTimelineEvents(ctx, projectID)
	if err != nil {
		return graph, err
	}
	for _, ev := range events {
		nodeExists[ev.ID] = true
		graph.Nodes = append(graph.Nodes, model.TopologyNode{
			ID:       ev.ID,
			Type:     "timeline",
			Label:    ev.Title,
			Subtitle: ev.StoryTime,
			Status:   "event",
		})
		for idx, cid := range ev.CharacterIDs {
			if nodeExists[cid] {
				graph.Edges = append(graph.Edges, model.TopologyEdge{
					ID:       "inferred-ev-" + ev.ID + "-" + string(rune('0'+idx)),
					SourceID: cid,
					TargetID: ev.ID,
					Label:    "参与事件",
					Strength: 2,
					Inferred: true,
				})
			}
		}
		if ev.CausalParentID != "" && nodeExists[ev.CausalParentID] {
			graph.Edges = append(graph.Edges, model.TopologyEdge{
				ID:       "inferred-causal-" + ev.ID,
				SourceID: ev.CausalParentID,
				TargetID: ev.ID,
				Label:    "因果推动",
				Strength: 4,
				Inferred: true,
			})
		}
	}

	rels, err := s.ListRelations(ctx, projectID)
	if err != nil {
		return graph, err
	}
	for _, r := range rels {
		if nodeExists[r.SourceID] && nodeExists[r.TargetID] {
			graph.Edges = append(graph.Edges, model.TopologyEdge{
				ID:       r.ID,
				SourceID: r.SourceID,
				TargetID: r.TargetID,
				Label:    r.Label,
				Strength: r.Strength,
				Notes:    r.Notes,
				Inferred: false,
			})
		}
	}

	return graph, nil
}

func emptyPrefix(prefix, val string) string {
	if val == "" {
		return ""
	}
	return prefix + val
}
