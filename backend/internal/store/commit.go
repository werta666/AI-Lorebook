package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"

	"storyforge/backend/internal/model"
)

// CommitChapter atomically promotes draft_content to canon_content, applies the
// human-approved StateDiff to the Bible tables, writes a commit revision and
// a state snapshot, and updates the FTS5 search index.
func (s *Store) CommitChapter(ctx context.Context, chapterID string, diff model.StateDiff) (model.CommitResult, error) {
	var result model.CommitResult
	ch, err := s.GetChapter(ctx, chapterID)
	if err != nil {
		return result, err
	}

	content := ch.DraftContent
	if content == "" {
		content = ch.CanonContent
	}
	if content == "" {
		return result, fmt.Errorf("chapter has no draft or canon content to commit")
	}

	now := NowISO()
	wc := CountWords(content)
	summary := diff.ChapterSummary
	if summary == "" {
		summary = ch.Summary
	}

	err = s.withTx(ctx, func(tx *sql.Tx) error {
		// 1. Promote chapter content & clear pending_diff
		if _, err := tx.ExecContext(ctx, `
			UPDATE chapters
			SET canon_content=?, draft_content=?, summary=?, word_count=?, status='committed', pending_diff='', updated_at=?
			WHERE id=?`,
			content, content, summary, wc, now, chapterID); err != nil {
			return err
		}

		// 2. Apply StateDiff updates & creations
		for _, cu := range diff.CharacterUpdates {
			applied, err := applyCharacterUpdate(ctx, tx, ch.ProjectID, cu, now)
			if err != nil {
				return err
			}
			if !applied {
				result.Warnings = append(result.Warnings, "character not found for update: "+cu.ID)
			}
		}
		for _, nc := range diff.NewCharacters {
			nc.ID = NewID()
			nc.ProjectID = ch.ProjectID
			if nc.Role == "" {
				nc.Role = "supporting"
			}
			if nc.Status == "" {
				nc.Status = "alive"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO characters (id, project_id, name, aliases, role, faction, personality, motivation, voice_style, status, location, power_level, knowledge, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				nc.ID, nc.ProjectID, nc.Name, marshalStringSlice(nc.Aliases), nc.Role, nc.Faction,
				nc.Personality, nc.Motivation, nc.VoiceStyle, nc.Status, nc.Location, nc.PowerLevel,
				nc.Knowledge, nc.Notes, now); err != nil {
				return err
			}
		}

		for _, iu := range diff.ItemUpdates {
			applied, err := applyItemUpdate(ctx, tx, ch.ProjectID, iu, now)
			if err != nil {
				return err
			}
			if !applied {
				result.Warnings = append(result.Warnings, "item not found for update: "+iu.ID)
			}
		}
		for _, ni := range diff.NewItems {
			ni.ID = NewID()
			ni.ProjectID = ch.ProjectID
			if ni.Quantity == 0 {
				ni.Quantity = 1
			}
			if ni.Status == "" {
				ni.Status = "intact"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO items (id, project_id, name, category, grade, description, owner_character_id, location, quantity, status, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				ni.ID, ni.ProjectID, ni.Name, ni.Category, ni.Grade, ni.Description,
				ni.OwnerCharacterID, ni.Location, ni.Quantity, ni.Status, now); err != nil {
				return err
			}
		}

		for _, su := range diff.SkillUpdates {
			applied, err := applySkillUpdate(ctx, tx, ch.ProjectID, su, now)
			if err != nil {
				return err
			}
			if !applied {
				result.Warnings = append(result.Warnings, "skill not found for update: "+su.ID)
			}
		}
		for _, ns := range diff.NewSkills {
			ns.ID = NewID()
			ns.ProjectID = ch.ProjectID
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO skills (id, project_id, name, category, owner_character_id, description, prerequisites, cost_cooldown, proficiency, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				ns.ID, ns.ProjectID, ns.Name, ns.Category, ns.OwnerCharacterID,
				ns.Description, ns.Prerequisites, ns.CostCooldown, ns.Proficiency, now); err != nil {
				return err
			}
		}

		var maxOrder sql.NullInt64
		_ = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(sort_order), 0) FROM timeline_events WHERE project_id = ?`, ch.ProjectID).Scan(&maxOrder)
		baseOrder := int(maxOrder.Int64)
		for idx, ev := range diff.TimelineEvents {
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO timeline_events (id, project_id, story_time, sort_order, title, description, location, chapter_id, character_ids, causal_parent_id, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				NewID(), ch.ProjectID, ev.StoryTime, baseOrder+(idx+1)*10, ev.Title, ev.Description,
				ev.Location, ch.ID, marshalStringSlice(ev.CharacterIDs), ev.CausalParentID, now); err != nil {
				return err
			}
		}

		for _, hu := range diff.HookUpdates {
			applied, err := applyHookUpdate(ctx, tx, ch.ProjectID, hu, ch.ChapterNumber, now)
			if err != nil {
				return err
			}
			if !applied {
				result.Warnings = append(result.Warnings, "hook not found for update: "+hu.ID)
			}
		}
		for _, nh := range diff.NewHooks {
			nh.ID = NewID()
			nh.ProjectID = ch.ProjectID
			if nh.PayoffTiming == "" {
				nh.PayoffTiming = "mid-arc"
			}
			if nh.Status == "" {
				nh.Status = "planted"
			}
			if nh.PlantedChapter == 0 {
				nh.PlantedChapter = ch.ChapterNumber
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO plot_hooks (id, project_id, title, premise, payoff_timing, status, planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				nh.ID, nh.ProjectID, nh.Title, nh.Premise, nh.PayoffTiming, nh.Status, nh.PlantedChapter,
				nh.LastAdvancedChapter, nh.ExpectedPayoffChapter, nh.ResolvedChapter,
				marshalStringSlice(nh.RelatedEntities), nh.Notes, now); err != nil {
				return err
			}
		}

		for _, su := range diff.StorylineUpdates {
			applied, err := applyStorylineUpdate(ctx, tx, ch.ProjectID, su, ch.ChapterNumber, now)
			if err != nil {
				return err
			}
			if !applied {
				result.Warnings = append(result.Warnings, "storyline not found for update: "+nonEmptyFirst(su.Title, su.ID))
			}
		}

		// 3. Revision record
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO chapter_revisions (id, chapter_id, kind, content, word_count, note, created_at)
			VALUES (?, ?, 'commit', ?, ?, ?, ?)`,
			NewID(), ch.ID, content, wc, "committed to canon", now); err != nil {
			return err
		}

		// 4. Snapshot of whole project state at this chapter
		snapBytes, err := buildSnapshotJSON(ctx, tx, ch.ProjectID)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO state_snapshots (id, project_id, chapter_id, chapter_number, snapshot_json, created_at)
			VALUES (?, ?, ?, ?, ?, ?)`,
			NewID(), ch.ProjectID, ch.ID, ch.ChapterNumber, snapBytes, now); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			DELETE FROM state_snapshots
			WHERE project_id = ?
			  AND chapter_number % 20 != 0
			  AND id NOT IN (
			    SELECT id FROM state_snapshots
			    WHERE project_id = ?
			    ORDER BY chapter_number DESC, created_at DESC
			    LIMIT 20
			  )`,
			ch.ProjectID, ch.ProjectID); err != nil {
			return err
		}

		// 5. Refresh FTS5 index
		if _, err := tx.ExecContext(ctx, `DELETE FROM chapters_fts WHERE chapter_id = ?`, ch.ID); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO chapters_fts (chapter_id, project_id, title, content) VALUES (?, ?, ?, ?)`,
			ch.ID, ch.ProjectID, ch.Title, content); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return result, err
	}

	updated, err := s.GetChapter(ctx, chapterID)
	if err != nil {
		return result, err
	}
	result.Chapter = updated
	if result.Warnings == nil {
		result.Warnings = []string{}
	}
	return result, nil
}

func applyCharacterUpdate(ctx context.Context, tx *sql.Tx, projectID string, u model.CharacterUpdate, now string) (bool, error) {
	var status, location, power, knowledge, notes string
	err := tx.QueryRowContext(ctx, `SELECT status, location, power_level, knowledge, notes FROM characters WHERE id=? AND project_id=?`, u.ID, projectID).
		Scan(&status, &location, &power, &knowledge, &notes)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if u.Status != nil {
		status = *u.Status
	}
	if u.Location != nil {
		location = *u.Location
	}
	if u.PowerLevel != nil {
		power = *u.PowerLevel
	}
	if u.Knowledge != nil {
		knowledge = *u.Knowledge
	}
	if u.Notes != nil {
		notes = *u.Notes
	}
	_, err = tx.ExecContext(ctx, `UPDATE characters SET status=?, location=?, power_level=?, knowledge=?, notes=?, updated_at=? WHERE id=?`,
		status, location, power, knowledge, notes, now, u.ID)
	return true, err
}

func applyItemUpdate(ctx context.Context, tx *sql.Tx, projectID string, u model.ItemUpdate, now string) (bool, error) {
	var owner, location, status string
	var qty int
	err := tx.QueryRowContext(ctx, `SELECT owner_character_id, location, quantity, status FROM items WHERE id=? AND project_id=?`, u.ID, projectID).
		Scan(&owner, &location, &qty, &status)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if u.OwnerCharacterID != nil {
		owner = *u.OwnerCharacterID
	}
	if u.Location != nil {
		location = *u.Location
	}
	if u.Quantity != nil {
		qty = *u.Quantity
	}
	if u.Status != nil {
		status = *u.Status
	}
	_, err = tx.ExecContext(ctx, `UPDATE items SET owner_character_id=?, location=?, quantity=?, status=?, updated_at=? WHERE id=?`,
		owner, location, qty, status, now, u.ID)
	return true, err
}

func applySkillUpdate(ctx context.Context, tx *sql.Tx, projectID string, u model.SkillUpdate, now string) (bool, error) {
	var owner, prof, desc string
	err := tx.QueryRowContext(ctx, `SELECT owner_character_id, proficiency, description FROM skills WHERE id=? AND project_id=?`, u.ID, projectID).
		Scan(&owner, &prof, &desc)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if u.OwnerCharacterID != nil {
		owner = *u.OwnerCharacterID
	}
	if u.Proficiency != nil {
		prof = *u.Proficiency
	}
	if u.Description != nil {
		desc = *u.Description
	}
	_, err = tx.ExecContext(ctx, `UPDATE skills SET owner_character_id=?, proficiency=?, description=?, updated_at=? WHERE id=?`,
		owner, prof, desc, now, u.ID)
	return true, err
}

func applyHookUpdate(ctx context.Context, tx *sql.Tx, projectID string, u model.HookUpdate, chapterNum int, now string) (bool, error) {
	var status, notes string
	var planted, lastAdv, resolved int
	err := tx.QueryRowContext(ctx, `SELECT status, planted_chapter, last_advanced_chapter, resolved_chapter, notes FROM plot_hooks WHERE id=? AND project_id=?`, u.ID, projectID).
		Scan(&status, &planted, &lastAdv, &resolved, &notes)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if u.Status != nil {
		status = *u.Status
		switch status {
		case "planted":
			if planted == 0 {
				planted = chapterNum
			}
		case "advanced":
			lastAdv = chapterNum
		case "resolved":
			resolved = chapterNum
			lastAdv = chapterNum
		}
	}
	if u.Notes != nil {
		notes = *u.Notes
	}
	_, err = tx.ExecContext(ctx, `UPDATE plot_hooks SET status=?, planted_chapter=?, last_advanced_chapter=?, resolved_chapter=?, notes=?, updated_at=? WHERE id=?`,
		status, planted, lastAdv, resolved, notes, now, u.ID)
	return true, err
}

func applyStorylineUpdate(ctx context.Context, tx *sql.Tx, projectID string, u model.StorylineUpdate, chapterNum int, now string) (bool, error) {
	var row *sql.Row
	if u.ID != "" {
		row = tx.QueryRowContext(ctx, `
			SELECT id, project_id, title, kind, status, summary, beats, progress, current_state, character_ids, sort_order, updated_at
			FROM storylines WHERE id=? AND project_id=?`, u.ID, projectID)
	} else if strings.TrimSpace(u.Title) != "" {
		row = tx.QueryRowContext(ctx, `
			SELECT id, project_id, title, kind, status, summary, beats, progress, current_state, character_ids, sort_order, updated_at
			FROM storylines WHERE title=? AND project_id=? LIMIT 1`, strings.TrimSpace(u.Title), projectID)
	} else {
		return false, nil
	}
	sl, err := scanStoryline(row)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	for _, doneTitle := range u.CompletedBeats {
		dt := strings.TrimSpace(doneTitle)
		if dt == "" {
			continue
		}
		for i := range sl.Beats {
			bt := strings.TrimSpace(sl.Beats[i].Title)
			if bt == dt || (len([]rune(dt)) >= 2 && strings.Contains(bt, dt)) {
				sl.Beats[i].Done = true
				if sl.Beats[i].ChapterNumber == 0 {
					sl.Beats[i].ChapterNumber = chapterNum
				}
			}
		}
	}
	if u.Progress != nil && len(sl.Beats) == 0 {
		sl.Progress = *u.Progress
	}
	if u.CurrentState != nil && strings.TrimSpace(*u.CurrentState) != "" {
		sl.CurrentState = strings.TrimSpace(*u.CurrentState)
	}
	if u.Status != nil && *u.Status != "" {
		sl.Status = *u.Status
	}
	NormalizeStoryline(&sl)
	_, err = tx.ExecContext(ctx, `
		UPDATE storylines SET beats=?, progress=?, current_state=?, status=?, updated_at=? WHERE id=?`,
		marshalJSON(sl.Beats), sl.Progress, sl.CurrentState, sl.Status, now, sl.ID)
	return true, err
}

func buildSnapshotJSON(ctx context.Context, tx *sql.Tx, projectID string) (string, error) {
	type snap struct {
		Characters []map[string]string `json:"characters"`
		Items      []map[string]any    `json:"items"`
		Skills     []map[string]string `json:"skills"`
		Hooks      []map[string]any    `json:"hooks"`
	}
	out := snap{
		Characters: []map[string]string{},
		Items:      []map[string]any{},
		Skills:     []map[string]string{},
		Hooks:      []map[string]any{},
	}

	cRows, err := tx.QueryContext(ctx, `SELECT id, name, status, location, power_level FROM characters WHERE project_id=?`, projectID)
	if err != nil {
		return "", err
	}
	for cRows.Next() {
		var id, name, status, loc, power string
		if err := cRows.Scan(&id, &name, &status, &loc, &power); err != nil {
			cRows.Close()
			return "", err
		}
		out.Characters = append(out.Characters, map[string]string{
			"id": id, "name": name, "status": status, "location": loc, "power_level": power,
		})
	}
	cRows.Close()

	iRows, err := tx.QueryContext(ctx, `SELECT id, name, owner_character_id, location, quantity, status FROM items WHERE project_id=?`, projectID)
	if err != nil {
		return "", err
	}
	for iRows.Next() {
		var id, name, owner, loc, status string
		var qty int
		if err := iRows.Scan(&id, &name, &owner, &loc, &qty, &status); err != nil {
			iRows.Close()
			return "", err
		}
		out.Items = append(out.Items, map[string]any{
			"id": id, "name": name, "owner_character_id": owner, "location": loc, "quantity": qty, "status": status,
		})
	}
	iRows.Close()

	sRows, err := tx.QueryContext(ctx, `SELECT id, name, owner_character_id, proficiency FROM skills WHERE project_id=?`, projectID)
	if err != nil {
		return "", err
	}
	for sRows.Next() {
		var id, name, owner, prof string
		if err := sRows.Scan(&id, &name, &owner, &prof); err != nil {
			sRows.Close()
			return "", err
		}
		out.Skills = append(out.Skills, map[string]string{
			"id": id, "name": name, "owner_character_id": owner, "proficiency": prof,
		})
	}
	sRows.Close()

	hRows, err := tx.QueryContext(ctx, `SELECT id, title, status, planted_chapter, last_advanced_chapter, resolved_chapter FROM plot_hooks WHERE project_id=?`, projectID)
	if err != nil {
		return "", err
	}
	for hRows.Next() {
		var id, title, status string
		var p, l, r int
		if err := hRows.Scan(&id, &title, &status, &p, &l, &r); err != nil {
			hRows.Close()
			return "", err
		}
		out.Hooks = append(out.Hooks, map[string]any{
			"id": id, "title": title, "status": status, "planted": p, "last_advanced": l, "resolved": r,
		})
	}
	hRows.Close()

	b, err := json.Marshal(out)
	return string(b), err
}
