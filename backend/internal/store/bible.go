package store

import (
	"context"
	"database/sql"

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
