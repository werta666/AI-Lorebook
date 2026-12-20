package store

import (
	"context"
	"database/sql"
	"strings"

	"storyforge/backend/internal/model"
)

// --- World Rules ---

func (s *Store) ListWorldRules(ctx context.Context, projectID string) ([]model.WorldRule, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, category, title, content, priority, tags, updated_at
		FROM world_rules WHERE project_id = ? ORDER BY priority ASC, updated_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.WorldRule{}
	for rows.Next() {
		var r model.WorldRule
		var tagsRaw string
		if err := rows.Scan(&r.ID, &r.ProjectID, &r.Category, &r.Title, &r.Content, &r.Priority, &tagsRaw, &r.UpdatedAt); err != nil {
			return nil, err
		}
		r.Tags = unmarshalStringSlice(tagsRaw)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) CreateWorldRule(ctx context.Context, r model.WorldRule) (model.WorldRule, error) {
	if r.ID == "" {
		r.ID = NewID()
	}
	if r.Priority != 1 && r.Priority != 2 {
		r.Priority = 2
	}
	r.UpdatedAt = NowISO()
	if r.Tags == nil {
		r.Tags = []string{}
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO world_rules (id, project_id, category, title, content, priority, tags, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.ProjectID, r.Category, r.Title, r.Content, r.Priority, marshalStringSlice(r.Tags), r.UpdatedAt)
	return r, err
}

func (s *Store) UpdateWorldRule(ctx context.Context, r model.WorldRule) (model.WorldRule, error) {
	if r.Priority != 1 && r.Priority != 2 {
		r.Priority = 2
	}
	r.UpdatedAt = NowISO()
	if r.Tags == nil {
		r.Tags = []string{}
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE world_rules SET category=?, title=?, content=?, priority=?, tags=?, updated_at=? WHERE id=?`,
		r.Category, r.Title, r.Content, r.Priority, marshalStringSlice(r.Tags), r.UpdatedAt, r.ID)
	if err != nil {
		return r, err
	}
	return r, ensureAffected(res)
}

func (s *Store) DeleteWorldRule(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM world_rules WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// --- Characters ---

func (s *Store) ListCharacters(ctx context.Context, projectID string) ([]model.Character, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, name, aliases, role, faction, personality, motivation, voice_style, status, location, power_level, knowledge, notes, updated_at
		FROM characters WHERE project_id = ? ORDER BY CASE role WHEN 'protagonist' THEN 0 WHEN 'antagonist' THEN 1 WHEN 'supporting' THEN 2 ELSE 3 END, name ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Character{}
	for rows.Next() {
		var c model.Character
		var aliasesRaw string
		if err := rows.Scan(&c.ID, &c.ProjectID, &c.Name, &aliasesRaw, &c.Role, &c.Faction,
			&c.Personality, &c.Motivation, &c.VoiceStyle, &c.Status, &c.Location, &c.PowerLevel,
			&c.Knowledge, &c.Notes, &c.UpdatedAt); err != nil {
			return nil, err
		}
		c.Aliases = unmarshalStringSlice(aliasesRaw)
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) CreateCharacter(ctx context.Context, c model.Character) (model.Character, error) {
	if c.ID == "" {
		c.ID = NewID()
	}
	if c.Role == "" {
		c.Role = "supporting"
	}
	if c.Status == "" {
		c.Status = "alive"
	}
	if c.Aliases == nil {
		c.Aliases = []string{}
	}
	c.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO characters (id, project_id, name, aliases, role, faction, personality, motivation, voice_style, status, location, power_level, knowledge, notes, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.ID, c.ProjectID, c.Name, marshalStringSlice(c.Aliases), c.Role, c.Faction,
		c.Personality, c.Motivation, c.VoiceStyle, c.Status, c.Location, c.PowerLevel,
		c.Knowledge, c.Notes, c.UpdatedAt)
	return c, err
}

func (s *Store) UpdateCharacter(ctx context.Context, c model.Character) (model.Character, error) {
	if c.Aliases == nil {
		c.Aliases = []string{}
	}
	c.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE characters SET name=?, aliases=?, role=?, faction=?, personality=?, motivation=?, voice_style=?, status=?, location=?, power_level=?, knowledge=?, notes=?, updated_at=?
		WHERE id=?`,
		c.Name, marshalStringSlice(c.Aliases), c.Role, c.Faction, c.Personality, c.Motivation,
		c.VoiceStyle, c.Status, c.Location, c.PowerLevel, c.Knowledge, c.Notes, c.UpdatedAt, c.ID)
	if err != nil {
		return c, err
	}
	return c, ensureAffected(res)
}

func (s *Store) DeleteCharacter(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM characters WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// --- Items ---

func (s *Store) ListItems(ctx context.Context, projectID string) ([]model.Item, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, name, category, grade, description, owner_character_id, location, quantity, status, updated_at
		FROM items WHERE project_id = ? ORDER BY updated_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Item{}
	for rows.Next() {
		var it model.Item
		if err := rows.Scan(&it.ID, &it.ProjectID, &it.Name, &it.Category, &it.Grade, &it.Description,
			&it.OwnerCharacterID, &it.Location, &it.Quantity, &it.Status, &it.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, it)
	}
	return out, rows.Err()
}

func (s *Store) CreateItem(ctx context.Context, it model.Item) (model.Item, error) {
	if it.ID == "" {
		it.ID = NewID()
	}
	if it.Status == "" {
		it.Status = "intact"
	}
	if it.Quantity == 0 {
		it.Quantity = 1
	}
	it.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO items (id, project_id, name, category, grade, description, owner_character_id, location, quantity, status, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		it.ID, it.ProjectID, it.Name, it.Category, it.Grade, it.Description,
		it.OwnerCharacterID, it.Location, it.Quantity, it.Status, it.UpdatedAt)
	return it, err
}

func (s *Store) UpdateItem(ctx context.Context, it model.Item) (model.Item, error) {
	it.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE items SET name=?, category=?, grade=?, description=?, owner_character_id=?, location=?, quantity=?, status=?, updated_at=?
		WHERE id=?`,
		it.Name, it.Category, it.Grade, it.Description, it.OwnerCharacterID, it.Location, it.Quantity, it.Status, it.UpdatedAt, it.ID)
	if err != nil {
		return it, err
	}
	return it, ensureAffected(res)
}

func (s *Store) DeleteItem(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM items WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// --- Skills ---

func (s *Store) ListSkills(ctx context.Context, projectID string) ([]model.Skill, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, name, category, owner_character_id, description, prerequisites, cost_cooldown, proficiency, updated_at
		FROM skills WHERE project_id = ? ORDER BY updated_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Skill{}
	for rows.Next() {
		var sk model.Skill
		if err := rows.Scan(&sk.ID, &sk.ProjectID, &sk.Name, &sk.Category, &sk.OwnerCharacterID,
			&sk.Description, &sk.Prerequisites, &sk.CostCooldown, &sk.Proficiency, &sk.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, sk)
	}
	return out, rows.Err()
}

func (s *Store) CreateSkill(ctx context.Context, sk model.Skill) (model.Skill, error) {
	if sk.ID == "" {
		sk.ID = NewID()
	}
	sk.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO skills (id, project_id, name, category, owner_character_id, description, prerequisites, cost_cooldown, proficiency, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		sk.ID, sk.ProjectID, sk.Name, sk.Category, sk.OwnerCharacterID, sk.Description,
		sk.Prerequisites, sk.CostCooldown, sk.Proficiency, sk.UpdatedAt)
	return sk, err
}

func (s *Store) UpdateSkill(ctx context.Context, sk model.Skill) (model.Skill, error) {
	sk.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE skills SET name=?, category=?, owner_character_id=?, description=?, prerequisites=?, cost_cooldown=?, proficiency=?, updated_at=?
		WHERE id=?`,
		sk.Name, sk.Category, sk.OwnerCharacterID, sk.Description, sk.Prerequisites, sk.CostCooldown, sk.Proficiency, sk.UpdatedAt, sk.ID)
	if err != nil {
		return sk, err
	}
	return sk, ensureAffected(res)
}

func (s *Store) DeleteSkill(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM skills WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// --- Timeline Events ---

func (s *Store) ListTimelineEvents(ctx context.Context, projectID string) ([]model.TimelineEvent, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, story_time, sort_order, title, description, location, chapter_id, character_ids, causal_parent_id, updated_at
		FROM timeline_events WHERE project_id = ? ORDER BY sort_order ASC, updated_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.TimelineEvent{}
	for rows.Next() {
		var ev model.TimelineEvent
		var charRaw string
		if err := rows.Scan(&ev.ID, &ev.ProjectID, &ev.StoryTime, &ev.SortOrder, &ev.Title, &ev.Description,
			&ev.Location, &ev.ChapterID, &charRaw, &ev.CausalParentID, &ev.UpdatedAt); err != nil {
			return nil, err
		}
		ev.CharacterIDs = unmarshalStringSlice(charRaw)
		out = append(out, ev)
	}
	return out, rows.Err()
}

func (s *Store) CreateTimelineEvent(ctx context.Context, ev model.TimelineEvent) (model.TimelineEvent, error) {
	if ev.ID == "" {
		ev.ID = NewID()
	}
	if ev.CharacterIDs == nil {
		ev.CharacterIDs = []string{}
	}
	ev.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO timeline_events (id, project_id, story_time, sort_order, title, description, location, chapter_id, character_ids, causal_parent_id, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ev.ID, ev.ProjectID, ev.StoryTime, ev.SortOrder, ev.Title, ev.Description, ev.Location,
		ev.ChapterID, marshalStringSlice(ev.CharacterIDs), ev.CausalParentID, ev.UpdatedAt)
	return ev, err
}

func (s *Store) UpdateTimelineEvent(ctx context.Context, ev model.TimelineEvent) (model.TimelineEvent, error) {
	if ev.CharacterIDs == nil {
		ev.CharacterIDs = []string{}
	}
	ev.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE timeline_events SET story_time=?, sort_order=?, title=?, description=?, location=?, chapter_id=?, character_ids=?, causal_parent_id=?, updated_at=?
		WHERE id=?`,
		ev.StoryTime, ev.SortOrder, ev.Title, ev.Description, ev.Location, ev.ChapterID,
		marshalStringSlice(ev.CharacterIDs), ev.CausalParentID, ev.UpdatedAt, ev.ID)
	if err != nil {
		return ev, err
	}
	return ev, ensureAffected(res)
}

func (s *Store) DeleteTimelineEvent(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM timeline_events WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// --- Plot Hooks ---

func (s *Store) ListPlotHooks(ctx context.Context, projectID string) ([]model.PlotHook, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, title, premise, payoff_timing, status, planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities, notes, updated_at
		FROM plot_hooks WHERE project_id = ? ORDER BY CASE status WHEN 'planted' THEN 0 WHEN 'advanced' THEN 1 WHEN 'seed' THEN 2 WHEN 'resolved' THEN 3 ELSE 4 END, updated_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.PlotHook{}
	for rows.Next() {
		var h model.PlotHook
		var relRaw string
		if err := rows.Scan(&h.ID, &h.ProjectID, &h.Title, &h.Premise, &h.PayoffTiming, &h.Status,
			&h.PlantedChapter, &h.LastAdvancedChapter, &h.ExpectedPayoffChapter, &h.ResolvedChapter,
			&relRaw, &h.Notes, &h.UpdatedAt); err != nil {
			return nil, err
		}
		h.RelatedEntities = unmarshalStringSlice(relRaw)
		out = append(out, h)
	}
	return out, rows.Err()
}

func (s *Store) CreatePlotHook(ctx context.Context, h model.PlotHook) (model.PlotHook, error) {
	if h.ID == "" {
		h.ID = NewID()
	}
	if h.PayoffTiming == "" {
		h.PayoffTiming = "mid-arc"
	}
	if h.Status == "" {
		h.Status = "seed"
	}
	if h.RelatedEntities == nil {
		h.RelatedEntities = []string{}
	}
	h.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO plot_hooks (id, project_id, title, premise, payoff_timing, status, planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities, notes, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		h.ID, h.ProjectID, h.Title, h.Premise, h.PayoffTiming, h.Status, h.PlantedChapter,
		h.LastAdvancedChapter, h.ExpectedPayoffChapter, h.ResolvedChapter,
		marshalStringSlice(h.RelatedEntities), h.Notes, h.UpdatedAt)
	return h, err
}

func (s *Store) UpdatePlotHook(ctx context.Context, h model.PlotHook) (model.PlotHook, error) {
	if h.RelatedEntities == nil {
		h.RelatedEntities = []string{}
	}
	h.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE plot_hooks SET title=?, premise=?, payoff_timing=?, status=?, planted_chapter=?, last_advanced_chapter=?, expected_payoff_chapter=?, resolved_chapter=?, related_entities=?, notes=?, updated_at=?
		WHERE id=?`,
		h.Title, h.Premise, h.PayoffTiming, h.Status, h.PlantedChapter, h.LastAdvancedChapter,
		h.ExpectedPayoffChapter, h.ResolvedChapter, marshalStringSlice(h.RelatedEntities), h.Notes, h.UpdatedAt, h.ID)
	if err != nil {
		return h, err
	}
	return h, ensureAffected(res)
}

func (s *Store) DeletePlotHook(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM plot_hooks WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// ApplyArchitectDraft persists a reviewed ArchitectDraft atomically into the project's bible and volumes.
func (s *Store) ApplyArchitectDraft(ctx context.Context, projectID string, draft model.ArchitectDraft) error {
	return s.withTx(ctx, func(tx *sql.Tx) error {
		now := NowISO()
		charNameToID := map[string]string{}

		for _, r := range draft.WorldRules {
			id := NewID()
			pri := r.Priority
			if pri != 1 && pri != 2 {
				pri = 2
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO world_rules (id, project_id, category, title, content, priority, tags, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				id, projectID, r.Category, r.Title, r.Content, pri, marshalStringSlice(r.Tags), now); err != nil {
				return err
			}
		}

		for _, c := range draft.Characters {
			id := NewID()
			charNameToID[c.Name] = id
			role := c.Role
			if role == "" {
				role = "supporting"
			}
			status := c.Status
			if status == "" {
				status = "alive"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO characters (id, project_id, name, aliases, role, faction, personality, motivation, voice_style, status, location, power_level, knowledge, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id, projectID, c.Name, marshalStringSlice(c.Aliases), role, c.Faction, c.Personality,
				c.Motivation, c.VoiceStyle, status, c.Location, c.PowerLevel, c.Knowledge, c.Notes, now); err != nil {
				return err
			}
		}

		resolveOwner := func(raw string) string {
			if id, ok := charNameToID[raw]; ok {
				return id
			}
			return raw
		}

		for _, it := range draft.Items {
			qty := it.Quantity
			if qty == 0 {
				qty = 1
			}
			status := it.Status
			if status == "" {
				status = "intact"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO items (id, project_id, name, category, grade, description, owner_character_id, location, quantity, status, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, it.Name, it.Category, it.Grade, it.Description,
				resolveOwner(it.OwnerCharacterID), it.Location, qty, status, now); err != nil {
				return err
			}
		}

		for _, sk := range draft.Skills {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO skills (id, project_id, name, category, owner_character_id, description, prerequisites, cost_cooldown, proficiency, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, sk.Name, sk.Category, resolveOwner(sk.OwnerCharacterID),
				sk.Description, sk.Prerequisites, sk.CostCooldown, sk.Proficiency, now); err != nil {
				return err
			}
		}

		for idx, ev := range draft.TimelineEvents {
			order := ev.SortOrder
			if order == 0 {
				order = (idx + 1) * 10
			}
			var charIDs []string
			for _, ref := range ev.CharacterIDs {
				charIDs = append(charIDs, resolveOwner(ref))
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO timeline_events (id, project_id, story_time, sort_order, title, description, location, chapter_id, character_ids, causal_parent_id, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, ev.StoryTime, order, ev.Title, ev.Description, ev.Location,
				ev.ChapterID, marshalStringSlice(charIDs), ev.CausalParentID, now); err != nil {
				return err
			}
		}

		for _, h := range draft.PlotHooks {
			timing := h.PayoffTiming
			if timing == "" {
				timing = "mid-arc"
			}
			status := h.Status
			if status == "" {
				status = "seed"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO plot_hooks (id, project_id, title, premise, payoff_timing, status, planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, h.Title, h.Premise, timing, status, h.PlantedChapter,
				h.LastAdvancedChapter, h.ExpectedPayoffChapter, h.ResolvedChapter,
				marshalStringSlice(h.RelatedEntities), h.Notes, now); err != nil {
				return err
			}
		}

		for idx, v := range draft.Volumes {
			order := v.SortOrder
			if order == 0 {
				order = idx + 1
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO volumes (id, project_id, sort_order, title, summary, end_state, irreversible_change, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, order, v.Title, v.Summary, v.EndState, v.IrreversibleChange, now); err != nil {
				return err
			}
		}
		return nil
	})
}

// ApplyBiblePatch atomically applies AI-proposed creates, partial updates, and deletes
// across all 6 Bible tables within a single SQLite transaction.
func (s *Store) ApplyBiblePatch(ctx context.Context, projectID string, patch model.BiblePatch) (model.BiblePatchApplyResult, error) {
	result := model.BiblePatchApplyResult{
		Applied:  true,
		Warnings: []string{},
	}
	err := s.withTx(ctx, func(tx *sql.Tx) error {
		now := NowISO()
		charNameToID := map[string]string{}
		charIDs := map[string]bool{}

		rows, err := tx.QueryContext(ctx, `SELECT id, name, aliases FROM characters WHERE project_id = ?`, projectID)
		if err != nil {
			return err
		}
		for rows.Next() {
			var id, name, aliasesRaw string
			if err := rows.Scan(&id, &name, &aliasesRaw); err != nil {
				rows.Close()
				return err
			}
			charIDs[id] = true
			if k := strings.TrimSpace(name); k != "" {
				charNameToID[k] = id
			}
			if nk := normalizeMatchKey(name); nk != "" && charNameToID[nk] == "" {
				charNameToID[nk] = id
			}
			for _, al := range unmarshalStringSlice(aliasesRaw) {
				if k := strings.TrimSpace(al); k != "" && charNameToID[k] == "" {
					charNameToID[k] = id
				}
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		resolveOwner := func(raw string) string {
			if raw == "" {
				return ""
			}
			if charIDs[raw] {
				return raw
			}
			if id := charNameToID[strings.TrimSpace(raw)]; id != "" {
				return id
			}
			if id := charNameToID[normalizeMatchKey(raw)]; id != "" {
				return id
			}
			return raw
		}

		resolveCharID := func(rawID, rawName string) string {
			if rawID != "" && charIDs[rawID] {
				return rawID
			}
			for _, cand := range []string{rawName, rawID} {
				k := strings.TrimSpace(cand)
				if k != "" && charNameToID[k] != "" {
					return charNameToID[k]
				}
				nk := normalizeMatchKey(cand)
				if nk != "" && charNameToID[nk] != "" {
					return charNameToID[nk]
				}
			}
			return ""
		}

		resolveTableRowID := func(table, col, rawID, rawLabel string) string {
			var found string
			if rawID != "" {
				if err := tx.QueryRowContext(ctx,
					`SELECT id FROM `+table+` WHERE id = ? AND project_id = ? LIMIT 1`,
					rawID, projectID).Scan(&found); err == nil && found != "" {
					return found
				}
			}
			for _, cand := range []string{rawLabel, rawID} {
				k := strings.TrimSpace(cand)
				if k == "" {
					continue
				}
				if err := tx.QueryRowContext(ctx,
					`SELECT id FROM `+table+` WHERE `+col+` = ? AND project_id = ? LIMIT 1`,
					k, projectID).Scan(&found); err == nil && found != "" {
					return found
				}
				nk := normalizeMatchKey(cand)
				if nk != "" && nk != k {
					if err := tx.QueryRowContext(ctx,
						`SELECT id FROM `+table+` WHERE `+col+` = ? AND project_id = ? LIMIT 1`,
						nk, projectID).Scan(&found); err == nil && found != "" {
						return found
					}
				}
			}
			return ""
		}

		// 1. Characters (create first so newly added characters can own items/skills/events)
		for _, c := range patch.CharactersCreate {
			id := NewID()
			if c.Name != "" {
				charNameToID[c.Name] = id
			}
			charIDs[id] = true
			role := c.Role
			if role == "" {
				role = "supporting"
			}
			status := c.Status
			if status == "" {
				status = "alive"
			}
			if c.Aliases == nil {
				c.Aliases = []string{}
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO characters (id, project_id, name, aliases, role, faction, personality, motivation, voice_style, status, location, power_level, knowledge, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id, projectID, c.Name, marshalStringSlice(c.Aliases), role, c.Faction, c.Personality,
				c.Motivation, c.VoiceStyle, status, c.Location, c.PowerLevel, c.Knowledge, c.Notes, now); err != nil {
				return err
			}
			result.Created++
		}

		for _, u := range patch.CharactersUpdate {
			targetID := resolveCharID(u.ID, u.Name)
			if targetID == "" {
				result.Warnings = append(result.Warnings, "未找到待修改的人物: "+nonEmptyFirst(u.Name, u.ID))
				continue
			}
			var cur model.Character
			var aliasesRaw string
			err := tx.QueryRowContext(ctx, `
				SELECT id, project_id, name, aliases, role, faction, personality, motivation, voice_style, status, location, power_level, knowledge, notes
				FROM characters WHERE id = ? AND project_id = ?`, targetID, projectID).Scan(
				&cur.ID, &cur.ProjectID, &cur.Name, &aliasesRaw, &cur.Role, &cur.Faction,
				&cur.Personality, &cur.Motivation, &cur.VoiceStyle, &cur.Status, &cur.Location,
				&cur.PowerLevel, &cur.Knowledge, &cur.Notes)
			if err == sql.ErrNoRows {
				result.Warnings = append(result.Warnings, "未找到待修改的人物: "+targetID)
				continue
			}
			if err != nil {
				return err
			}
			cur.Aliases = unmarshalStringSlice(aliasesRaw)
			if u.Name != "" && normalizeMatchKey(u.Name) != cur.Name {
				cur.Name = u.Name
				charNameToID[u.Name] = cur.ID
			}
			if len(u.Aliases) > 0 {
				cur.Aliases = u.Aliases
			}
			if u.Role != "" {
				cur.Role = u.Role
			}
			if u.Faction != "" {
				cur.Faction = u.Faction
			}
			if u.Personality != "" {
				cur.Personality = u.Personality
			}
			if u.Motivation != "" {
				cur.Motivation = u.Motivation
			}
			if u.VoiceStyle != "" {
				cur.VoiceStyle = u.VoiceStyle
			}
			if u.Status != "" {
				cur.Status = u.Status
			}
			if u.Location != "" {
				cur.Location = u.Location
			}
			if u.PowerLevel != "" {
				cur.PowerLevel = u.PowerLevel
			}
			if u.Knowledge != "" {
				cur.Knowledge = u.Knowledge
			}
			if u.Notes != "" {
				cur.Notes = u.Notes
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE characters SET name=?, aliases=?, role=?, faction=?, personality=?, motivation=?, voice_style=?, status=?, location=?, power_level=?, knowledge=?, notes=?, updated_at=?
				WHERE id=? AND project_id=?`,
				cur.Name, marshalStringSlice(cur.Aliases), cur.Role, cur.Faction, cur.Personality,
				cur.Motivation, cur.VoiceStyle, cur.Status, cur.Location, cur.PowerLevel,
				cur.Knowledge, cur.Notes, now, cur.ID, projectID); err != nil {
				return err
			}
			result.Updated++
		}

		for _, id := range dedupeStrings(patch.CharactersDelete) {
			targetID := resolveCharID(id, id)
			if targetID == "" {
				targetID = id
			}
			res, err := tx.ExecContext(ctx, `DELETE FROM characters WHERE id=? AND project_id=?`, targetID, projectID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				result.Deleted++
			} else {
				result.Warnings = append(result.Warnings, "未找到待删除的人物: "+id)
			}
		}

		// 2. World Rules
		for _, r := range patch.WorldRulesCreate {
			pri := r.Priority
			if pri != 1 && pri != 2 {
				pri = 2
			}
			if r.Tags == nil {
				r.Tags = []string{}
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO world_rules (id, project_id, category, title, content, priority, tags, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, r.Category, r.Title, r.Content, pri, marshalStringSlice(r.Tags), now); err != nil {
				return err
			}
			result.Created++
		}

		for _, u := range patch.WorldRulesUpdate {
			targetID := resolveTableRowID("world_rules", "title", u.ID, u.Title)
			if targetID == "" {
				result.Warnings = append(result.Warnings, "未找到待修改的世界观铁律: "+nonEmptyFirst(u.Title, u.ID))
				continue
			}
			var cur model.WorldRule
			var tagsRaw string
			err := tx.QueryRowContext(ctx, `
				SELECT id, project_id, category, title, content, priority, tags
				FROM world_rules WHERE id = ? AND project_id = ?`, targetID, projectID).Scan(
				&cur.ID, &cur.ProjectID, &cur.Category, &cur.Title, &cur.Content, &cur.Priority, &tagsRaw)
			if err == sql.ErrNoRows {
				result.Warnings = append(result.Warnings, "未找到待修改的世界观铁律: "+targetID)
				continue
			}
			if err != nil {
				return err
			}
			cur.Tags = unmarshalStringSlice(tagsRaw)
			if u.Category != "" {
				cur.Category = u.Category
			}
			if u.Title != "" && normalizeMatchKey(u.Title) != cur.Title {
				cur.Title = u.Title
			}
			if u.Content != "" {
				cur.Content = u.Content
			}
			if u.Priority == 1 || u.Priority == 2 {
				cur.Priority = u.Priority
			}
			if len(u.Tags) > 0 {
				cur.Tags = u.Tags
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE world_rules SET category=?, title=?, content=?, priority=?, tags=?, updated_at=?
				WHERE id=? AND project_id=?`,
				cur.Category, cur.Title, cur.Content, cur.Priority, marshalStringSlice(cur.Tags), now, cur.ID, projectID); err != nil {
				return err
			}
			result.Updated++
		}

		for _, id := range dedupeStrings(patch.WorldRulesDelete) {
			targetID := resolveTableRowID("world_rules", "title", id, id)
			if targetID == "" {
				targetID = id
			}
			res, err := tx.ExecContext(ctx, `DELETE FROM world_rules WHERE id=? AND project_id=?`, targetID, projectID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				result.Deleted++
			} else {
				result.Warnings = append(result.Warnings, "未找到待删除的世界观铁律: "+id)
			}
		}

		// 3. Items
		for _, it := range patch.ItemsCreate {
			qty := it.Quantity
			if qty <= 0 {
				qty = 1
			}
			status := it.Status
			if status == "" {
				status = "intact"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO items (id, project_id, name, category, grade, description, owner_character_id, location, quantity, status, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, it.Name, it.Category, it.Grade, it.Description,
				resolveOwner(it.OwnerCharacterID), it.Location, qty, status, now); err != nil {
				return err
			}
			result.Created++
		}

		for _, u := range patch.ItemsUpdate {
			targetID := resolveTableRowID("items", "name", u.ID, u.Name)
			if targetID == "" {
				result.Warnings = append(result.Warnings, "未找到待修改的物品: "+nonEmptyFirst(u.Name, u.ID))
				continue
			}
			var cur model.Item
			err := tx.QueryRowContext(ctx, `
				SELECT id, project_id, name, category, grade, description, owner_character_id, location, quantity, status
				FROM items WHERE id = ? AND project_id = ?`, targetID, projectID).Scan(
				&cur.ID, &cur.ProjectID, &cur.Name, &cur.Category, &cur.Grade, &cur.Description,
				&cur.OwnerCharacterID, &cur.Location, &cur.Quantity, &cur.Status)
			if err == sql.ErrNoRows {
				result.Warnings = append(result.Warnings, "未找到待修改的物品: "+targetID)
				continue
			}
			if err != nil {
				return err
			}
			if u.Name != "" && normalizeMatchKey(u.Name) != cur.Name {
				cur.Name = u.Name
			}
			if u.Category != "" {
				cur.Category = u.Category
			}
			if u.Grade != "" {
				cur.Grade = u.Grade
			}
			if u.Description != "" {
				cur.Description = u.Description
			}
			if u.OwnerCharacterID != "" {
				cur.OwnerCharacterID = resolveOwner(u.OwnerCharacterID)
			}
			if u.Location != "" {
				cur.Location = u.Location
			}
			if u.Quantity > 0 {
				cur.Quantity = u.Quantity
			}
			if u.Status != "" {
				cur.Status = u.Status
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE items SET name=?, category=?, grade=?, description=?, owner_character_id=?, location=?, quantity=?, status=?, updated_at=?
				WHERE id=? AND project_id=?`,
				cur.Name, cur.Category, cur.Grade, cur.Description, cur.OwnerCharacterID, cur.Location, cur.Quantity, cur.Status, now, cur.ID, projectID); err != nil {
				return err
			}
			result.Updated++
		}

		for _, id := range dedupeStrings(patch.ItemsDelete) {
			targetID := resolveTableRowID("items", "name", id, id)
			if targetID == "" {
				targetID = id
			}
			res, err := tx.ExecContext(ctx, `DELETE FROM items WHERE id=? AND project_id=?`, targetID, projectID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				result.Deleted++
			} else {
				result.Warnings = append(result.Warnings, "未找到待删除的物品: "+id)
			}
		}

		// 4. Skills
		for _, sk := range patch.SkillsCreate {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO skills (id, project_id, name, category, owner_character_id, description, prerequisites, cost_cooldown, proficiency, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, sk.Name, sk.Category, resolveOwner(sk.OwnerCharacterID),
				sk.Description, sk.Prerequisites, sk.CostCooldown, sk.Proficiency, now); err != nil {
				return err
			}
			result.Created++
		}

		for _, u := range patch.SkillsUpdate {
			targetID := resolveTableRowID("skills", "name", u.ID, u.Name)
			if targetID == "" {
				result.Warnings = append(result.Warnings, "未找到待修改的技能: "+nonEmptyFirst(u.Name, u.ID))
				continue
			}
			var cur model.Skill
			err := tx.QueryRowContext(ctx, `
				SELECT id, project_id, name, category, owner_character_id, description, prerequisites, cost_cooldown, proficiency
				FROM skills WHERE id = ? AND project_id = ?`, targetID, projectID).Scan(
				&cur.ID, &cur.ProjectID, &cur.Name, &cur.Category, &cur.OwnerCharacterID,
				&cur.Description, &cur.Prerequisites, &cur.CostCooldown, &cur.Proficiency)
			if err == sql.ErrNoRows {
				result.Warnings = append(result.Warnings, "未找到待修改的技能: "+targetID)
				continue
			}
			if err != nil {
				return err
			}
			if u.Name != "" && normalizeMatchKey(u.Name) != cur.Name {
				cur.Name = u.Name
			}
			if u.Category != "" {
				cur.Category = u.Category
			}
			if u.OwnerCharacterID != "" {
				cur.OwnerCharacterID = resolveOwner(u.OwnerCharacterID)
			}
			if u.Description != "" {
				cur.Description = u.Description
			}
			if u.Prerequisites != "" {
				cur.Prerequisites = u.Prerequisites
			}
			if u.CostCooldown != "" {
				cur.CostCooldown = u.CostCooldown
			}
			if u.Proficiency != "" {
				cur.Proficiency = u.Proficiency
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE skills SET name=?, category=?, owner_character_id=?, description=?, prerequisites=?, cost_cooldown=?, proficiency=?, updated_at=?
				WHERE id=? AND project_id=?`,
				cur.Name, cur.Category, cur.OwnerCharacterID, cur.Description, cur.Prerequisites, cur.CostCooldown, cur.Proficiency, now, cur.ID, projectID); err != nil {
				return err
			}
			result.Updated++
		}

		for _, id := range dedupeStrings(patch.SkillsDelete) {
			targetID := resolveTableRowID("skills", "name", id, id)
			if targetID == "" {
				targetID = id
			}
			res, err := tx.ExecContext(ctx, `DELETE FROM skills WHERE id=? AND project_id=?`, targetID, projectID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				result.Deleted++
			} else {
				result.Warnings = append(result.Warnings, "未找到待删除的技能: "+id)
			}
		}

		// 5. Timeline Events
		var maxSortOrder int
		_ = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM timeline_events WHERE project_id = ?`, projectID).Scan(&maxSortOrder)
		for _, ev := range patch.TimelineCreate {
			order := ev.SortOrder
			if order == 0 {
				maxSortOrder += 10
				order = maxSortOrder
			} else if order > maxSortOrder {
				maxSortOrder = order
			}
			charList := make([]string, 0, len(ev.CharacterIDs))
			for _, ref := range ev.CharacterIDs {
				charList = append(charList, resolveOwner(ref))
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO timeline_events (id, project_id, story_time, sort_order, title, description, location, chapter_id, character_ids, causal_parent_id, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, ev.StoryTime, order, ev.Title, ev.Description, ev.Location,
				ev.ChapterID, marshalStringSlice(charList), ev.CausalParentID, now); err != nil {
				return err
			}
			result.Created++
		}

		for _, u := range patch.TimelineUpdate {
			targetID := resolveTableRowID("timeline_events", "title", u.ID, u.Title)
			if targetID == "" {
				result.Warnings = append(result.Warnings, "未找到待修改的时间线事件: "+nonEmptyFirst(u.Title, u.ID))
				continue
			}
			var cur model.TimelineEvent
			var charRaw string
			err := tx.QueryRowContext(ctx, `
				SELECT id, project_id, story_time, sort_order, title, description, location, chapter_id, character_ids, causal_parent_id
				FROM timeline_events WHERE id = ? AND project_id = ?`, targetID, projectID).Scan(
				&cur.ID, &cur.ProjectID, &cur.StoryTime, &cur.SortOrder, &cur.Title, &cur.Description,
				&cur.Location, &cur.ChapterID, &charRaw, &cur.CausalParentID)
			if err == sql.ErrNoRows {
				result.Warnings = append(result.Warnings, "未找到待修改的时间线事件: "+targetID)
				continue
			}
			if err != nil {
				return err
			}
			cur.CharacterIDs = unmarshalStringSlice(charRaw)
			if u.StoryTime != "" {
				cur.StoryTime = u.StoryTime
			}
			if u.SortOrder != 0 {
				cur.SortOrder = u.SortOrder
			}
			if u.Title != "" && normalizeMatchKey(u.Title) != cur.Title {
				cur.Title = u.Title
			}
			if u.Description != "" {
				cur.Description = u.Description
			}
			if u.Location != "" {
				cur.Location = u.Location
			}
			if u.ChapterID != "" {
				cur.ChapterID = u.ChapterID
			}
			if len(u.CharacterIDs) > 0 {
				resolved := make([]string, 0, len(u.CharacterIDs))
				for _, ref := range u.CharacterIDs {
					resolved = append(resolved, resolveOwner(ref))
				}
				cur.CharacterIDs = resolved
			}
			if u.CausalParentID != "" {
				cur.CausalParentID = u.CausalParentID
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE timeline_events SET story_time=?, sort_order=?, title=?, description=?, location=?, chapter_id=?, character_ids=?, causal_parent_id=?, updated_at=?
				WHERE id=? AND project_id=?`,
				cur.StoryTime, cur.SortOrder, cur.Title, cur.Description, cur.Location, cur.ChapterID,
				marshalStringSlice(cur.CharacterIDs), cur.CausalParentID, now, cur.ID, projectID); err != nil {
				return err
			}
			result.Updated++
		}

		for _, id := range dedupeStrings(patch.TimelineDelete) {
			targetID := resolveTableRowID("timeline_events", "title", id, id)
			if targetID == "" {
				targetID = id
			}
			res, err := tx.ExecContext(ctx, `DELETE FROM timeline_events WHERE id=? AND project_id=?`, targetID, projectID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				result.Deleted++
			} else {
				result.Warnings = append(result.Warnings, "未找到待删除的时间线事件: "+id)
			}
		}

		// 6. Plot Hooks
		for _, h := range patch.HooksCreate {
			timing := h.PayoffTiming
			if timing == "" {
				timing = "mid-arc"
			}
			status := h.Status
			if status == "" {
				status = "seed"
			}
			if h.RelatedEntities == nil {
				h.RelatedEntities = []string{}
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO plot_hooks (id, project_id, title, premise, payoff_timing, status, planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), projectID, h.Title, h.Premise, timing, status, h.PlantedChapter,
				h.LastAdvancedChapter, h.ExpectedPayoffChapter, h.ResolvedChapter,
				marshalStringSlice(h.RelatedEntities), h.Notes, now); err != nil {
				return err
			}
			result.Created++
		}

		for _, u := range patch.HooksUpdate {
			targetID := resolveTableRowID("plot_hooks", "title", u.ID, u.Title)
			if targetID == "" {
				result.Warnings = append(result.Warnings, "未找到待修改的伏笔: "+nonEmptyFirst(u.Title, u.ID))
				continue
			}
			var cur model.PlotHook
			var relRaw string
			err := tx.QueryRowContext(ctx, `
				SELECT id, project_id, title, premise, payoff_timing, status, planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities, notes
				FROM plot_hooks WHERE id = ? AND project_id = ?`, targetID, projectID).Scan(
				&cur.ID, &cur.ProjectID, &cur.Title, &cur.Premise, &cur.PayoffTiming, &cur.Status,
				&cur.PlantedChapter, &cur.LastAdvancedChapter, &cur.ExpectedPayoffChapter, &cur.ResolvedChapter,
				&relRaw, &cur.Notes)
			if err == sql.ErrNoRows {
				result.Warnings = append(result.Warnings, "未找到待修改的伏笔: "+targetID)
				continue
			}
			if err != nil {
				return err
			}
			cur.RelatedEntities = unmarshalStringSlice(relRaw)
			if u.Title != "" && normalizeMatchKey(u.Title) != cur.Title {
				cur.Title = u.Title
			}
			if u.Premise != "" {
				cur.Premise = u.Premise
			}
			if u.PayoffTiming != "" {
				cur.PayoffTiming = u.PayoffTiming
			}
			if u.Status != "" {
				cur.Status = u.Status
			}
			if u.PlantedChapter != 0 {
				cur.PlantedChapter = u.PlantedChapter
			}
			if u.LastAdvancedChapter != 0 {
				cur.LastAdvancedChapter = u.LastAdvancedChapter
			}
			if u.ExpectedPayoffChapter != 0 {
				cur.ExpectedPayoffChapter = u.ExpectedPayoffChapter
			}
			if u.ResolvedChapter != 0 {
				cur.ResolvedChapter = u.ResolvedChapter
			}
			if len(u.RelatedEntities) > 0 {
				cur.RelatedEntities = u.RelatedEntities
			}
			if u.Notes != "" {
				cur.Notes = u.Notes
			}
			if _, err := tx.ExecContext(ctx, `
				UPDATE plot_hooks SET title=?, premise=?, payoff_timing=?, status=?, planted_chapter=?, last_advanced_chapter=?, expected_payoff_chapter=?, resolved_chapter=?, related_entities=?, notes=?, updated_at=?
				WHERE id=? AND project_id=?`,
				cur.Title, cur.Premise, cur.PayoffTiming, cur.Status, cur.PlantedChapter, cur.LastAdvancedChapter,
				cur.ExpectedPayoffChapter, cur.ResolvedChapter, marshalStringSlice(cur.RelatedEntities), cur.Notes, now, cur.ID, projectID); err != nil {
				return err
			}
			result.Updated++
		}

		for _, id := range dedupeStrings(patch.HooksDelete) {
			targetID := resolveTableRowID("plot_hooks", "title", id, id)
			if targetID == "" {
				targetID = id
			}
			res, err := tx.ExecContext(ctx, `DELETE FROM plot_hooks WHERE id=? AND project_id=?`, targetID, projectID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				result.Deleted++
			} else {
				result.Warnings = append(result.Warnings, "未找到待删除的伏笔: "+id)
			}
		}

		return nil
	})
	return result, err
}

func dedupeStrings(in []string) []string {
	if len(in) == 0 {
		return nil
	}
	seen := make(map[string]bool, len(in))
	out := make([]string, 0, len(in))
	for _, s := range in {
		if s == "" || seen[s] {
			continue
		}
		seen[s] = true
		out = append(out, s)
	}
	return out
}

func normalizeMatchKey(s string) string {
	s = strings.TrimSpace(s)
	for _, sep := range []string{"（", "(", "|", "·"} {
		if idx := strings.Index(s, sep); idx > 0 {
			s = strings.TrimSpace(s[:idx])
		}
	}
	return s
}

func nonEmptyFirst(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}
