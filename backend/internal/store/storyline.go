package store

import (
	"context"
	"database/sql"
	"encoding/json"

	"storyforge/backend/internal/model"
)

// NormalizeStoryline keeps beat completion, percentage progress, and status consistent.
func NormalizeStoryline(sl *model.Storyline) {
	if sl.Kind == "" {
		sl.Kind = "main"
	}
	if sl.Status == "" {
		sl.Status = "active"
	}
	if sl.Beats == nil {
		sl.Beats = []model.StoryBeat{}
	}
	if sl.CharacterIDs == nil {
		sl.CharacterIDs = []string{}
	}
	if len(sl.Beats) > 0 {
		done := 0
		for _, b := range sl.Beats {
			if b.Done {
				done++
			}
		}
		sl.Progress = (done * 100) / len(sl.Beats)
		if done == len(sl.Beats) {
			sl.Status = "completed"
		} else if sl.Status == "completed" {
			sl.Status = "active"
		}
		return
	}
	if sl.Progress < 0 {
		sl.Progress = 0
	} else if sl.Progress > 100 {
		sl.Progress = 100
	}
	if sl.Progress == 100 {
		sl.Status = "completed"
	}
}

func scanStoryline(scanner interface{ Scan(...any) error }) (model.Storyline, error) {
	var sl model.Storyline
	var beatsRaw, charsRaw string
	err := scanner.Scan(&sl.ID, &sl.ProjectID, &sl.Title, &sl.Kind, &sl.Status,
		&sl.Summary, &beatsRaw, &sl.Progress, &sl.CurrentState, &charsRaw, &sl.SortOrder, &sl.UpdatedAt)
	if err != nil {
		return sl, err
	}
	_ = json.Unmarshal([]byte(beatsRaw), &sl.Beats)
	sl.CharacterIDs = unmarshalStringSlice(charsRaw)
	NormalizeStoryline(&sl)
	return sl, nil
}

func (s *Store) ListStorylines(ctx context.Context, projectID string) ([]model.Storyline, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, title, kind, status, summary, beats, progress, current_state, character_ids, sort_order, updated_at
		FROM storylines WHERE project_id = ? ORDER BY sort_order ASC, updated_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Storyline{}
	for rows.Next() {
		sl, err := scanStoryline(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, sl)
	}
	return out, rows.Err()
}

func (s *Store) CreateStoryline(ctx context.Context, sl model.Storyline) (model.Storyline, error) {
	if sl.ID == "" {
		sl.ID = NewID()
	}
	if sl.SortOrder == 0 {
		var maxOrder sql.NullInt64
		_ = s.db.QueryRowContext(ctx, `SELECT MAX(sort_order) FROM storylines WHERE project_id = ?`, sl.ProjectID).Scan(&maxOrder)
		sl.SortOrder = int(maxOrder.Int64) + 10
	}
	NormalizeStoryline(&sl)
	sl.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO storylines (id, project_id, title, kind, status, summary, beats, progress, current_state, character_ids, sort_order, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		sl.ID, sl.ProjectID, sl.Title, sl.Kind, sl.Status, sl.Summary,
		marshalJSON(sl.Beats), sl.Progress, sl.CurrentState, marshalStringSlice(sl.CharacterIDs), sl.SortOrder, sl.UpdatedAt)
	return sl, err
}

func (s *Store) UpdateStoryline(ctx context.Context, sl model.Storyline) (model.Storyline, error) {
	NormalizeStoryline(&sl)
	sl.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE storylines SET title=?, kind=?, status=?, summary=?, beats=?, progress=?, current_state=?, character_ids=?, sort_order=?, updated_at=?
		WHERE id=?`,
		sl.Title, sl.Kind, sl.Status, sl.Summary, marshalJSON(sl.Beats),
		sl.Progress, sl.CurrentState, marshalStringSlice(sl.CharacterIDs), sl.SortOrder, sl.UpdatedAt, sl.ID)
	if err != nil {
		return sl, err
	}
	return sl, ensureAffected(res)
}

func (s *Store) DeleteStoryline(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM storylines WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}
