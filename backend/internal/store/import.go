package store

import (
	"context"
	"database/sql"
	"fmt"
	"regexp"
	"strings"

	"storyforge/backend/internal/model"
)

type SplitChapter struct {
	Title   string
	Content string
}

var chapterHeadingRe = regexp.MustCompile(`^(?:#{1,3}\s+)?((?:第[零一二三四五六七八九十百千万0-9]+[章回节卷][^\n]*)|(?:Chapter\s+\d+[^\n]*)|(?:楔子|序章|序幕|尾声|番外[^\n]*))$`)
var mdHeadingRe = regexp.MustCompile(`^##\s+(.+)$`)

// SplitManuscriptChapters splits raw TXT or Markdown novel manuscripts by chapter headings.
func SplitManuscriptChapters(raw string) []SplitChapter {
	normalized := strings.ReplaceAll(raw, "\r\n", "\n")
	lines := strings.Split(normalized, "\n")

	var chapters []SplitChapter
	currentTitle := ""
	var buf []string
	foundHeading := false

	flush := func() {
		body := strings.TrimSpace(strings.Join(buf, "\n"))
		if body == "" && currentTitle == "" {
			buf = nil
			return
		}
		if body == "" {
			buf = nil
			return
		}
		title := strings.TrimSpace(currentTitle)
		if title == "" {
			title = fmt.Sprintf("第%d章", len(chapters)+1)
		}
		chapters = append(chapters, SplitChapter{Title: title, Content: body})
		buf = nil
	}

	for _, line := range lines {
		t := strings.TrimSpace(line)
		var matchedTitle string
		if m := chapterHeadingRe.FindStringSubmatch(t); len(m) == 2 && len([]rune(t)) <= 60 {
			matchedTitle = strings.TrimSpace(m[1])
		} else if m := mdHeadingRe.FindStringSubmatch(t); len(m) == 2 && len([]rune(t)) <= 60 {
			matchedTitle = strings.TrimSpace(m[1])
		}
		if matchedTitle != "" {
			foundHeading = true
			flush()
			currentTitle = matchedTitle
			continue
		}
		buf = append(buf, line)
	}
	flush()

	if !foundHeading && len(chapters) == 0 {
		trimmed := strings.TrimSpace(normalized)
		if trimmed != "" {
			chapters = append(chapters, SplitChapter{Title: "导入正文", Content: trimmed})
		}
	}
	return chapters
}

func (s *Store) ImportManuscript(ctx context.Context, projectID, volumeID, raw string, markCommitted bool) ([]model.Chapter, error) {
	if _, err := s.GetProject(ctx, projectID); err != nil {
		return nil, err
	}
	splits := SplitManuscriptChapters(raw)
	if len(splits) == 0 {
		return nil, fmt.Errorf("未检测到可导入的正文内容")
	}

	if volumeID == "" {
		vols, err := s.ListVolumes(ctx, projectID)
		if err == nil && len(vols) > 0 {
			volumeID = vols[0].ID
		}
	}

	var created []model.Chapter
	err := s.withTx(ctx, func(tx *sql.Tx) error {
		var maxNum sql.NullInt64
		_ = tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(chapter_number), 0) FROM chapters WHERE project_id = ?`, projectID).Scan(&maxNum)
		nextNum := int(maxNum.Int64) + 1
		now := NowISO()

		for _, sp := range splits {
			id := NewID()
			wc := CountWords(sp.Content)
			status := "drafted"
			canon := ""
			if markCommitted {
				status = "committed"
				canon = sp.Content
			}
			ch := model.Chapter{
				ID:            id,
				ProjectID:     projectID,
				VolumeID:      volumeID,
				ChapterNumber: nextNum,
				Title:         sp.Title,
				DraftContent:  sp.Content,
				CanonContent:  canon,
				WordCount:     wc,
				Status:        status,
				BoundEntities: normalizeBoundEntities(model.BoundEntities{}),
				UpdatedAt:     now,
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO chapters (id, project_id, volume_id, chapter_number, title, outline, memo, draft_content, canon_content, summary, word_count, status, bound_entities, audit_report, pending_diff, updated_at)
				VALUES (?, ?, ?, ?, ?, '', '', ?, ?, '', ?, ?, ?, '', '', ?)`,
				ch.ID, ch.ProjectID, ch.VolumeID, ch.ChapterNumber, ch.Title, ch.DraftContent, ch.CanonContent,
				ch.WordCount, ch.Status, marshalJSON(ch.BoundEntities), now); err != nil {
				return err
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO chapters_fts (chapter_id, project_id, title, content) VALUES (?, ?, ?, ?)`,
				ch.ID, ch.ProjectID, ch.Title, sp.Content); err != nil {
				return err
			}
			created = append(created, ch)
			nextNum++
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return created, nil
}

func remapID(m map[string]string, old string) string {
	if old == "" {
		return ""
	}
	if next, ok := m[old]; ok {
		return next
	}
	return old
}

func remapIDSlice(m map[string]string, ids []string) []string {
	if len(ids) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		out = append(out, remapID(m, id))
	}
	return out
}

// ImportProjectBackup restores an exported JSON backup as a new project with freshly generated remapped IDs.
func (s *Store) ImportProjectBackup(ctx context.Context, b model.ProjectBackup) (model.Project, error) {
	proj := b.Project
	if strings.TrimSpace(proj.Title) == "" {
		proj.Title = "导入作品"
	}
	if proj.TargetWords <= 0 {
		proj.TargetWords = 3000
	}
	now := NowISO()
	proj.ID = NewID()
	proj.CreatedAt = now
	proj.UpdatedAt = now

	ruleMap := map[string]string{}
	charMap := map[string]string{}
	itemMap := map[string]string{}
	skillMap := map[string]string{}
	hookMap := map[string]string{}
	volMap := map[string]string{}
	chapMap := map[string]string{}
	tlMap := map[string]string{}

	for _, r := range b.WorldRules {
		if r.ID != "" {
			ruleMap[r.ID] = NewID()
		}
	}
	for _, c := range b.Characters {
		if c.ID != "" {
			charMap[c.ID] = NewID()
		}
	}
	for _, it := range b.Items {
		if it.ID != "" {
			itemMap[it.ID] = NewID()
		}
	}
	for _, sk := range b.Skills {
		if sk.ID != "" {
			skillMap[sk.ID] = NewID()
		}
	}
	for _, h := range b.PlotHooks {
		if h.ID != "" {
			hookMap[h.ID] = NewID()
		}
	}
	for _, v := range b.Volumes {
		if v.ID != "" {
			volMap[v.ID] = NewID()
		}
	}
	for _, ch := range b.Chapters {
		if ch.ID != "" {
			chapMap[ch.ID] = NewID()
		}
	}
	for _, ev := range b.TimelineEvents {
		if ev.ID != "" {
			tlMap[ev.ID] = NewID()
		}
	}

	err := s.withTx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO projects (id, title, genre, tone, pov, target_words, prohibitions, style_guide, brief, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			proj.ID, proj.Title, proj.Genre, proj.Tone, proj.POV, proj.TargetWords,
			proj.Prohibitions, proj.StyleGuide, proj.Brief, proj.CreatedAt, proj.UpdatedAt); err != nil {
			return err
		}

		for _, r := range b.WorldRules {
			id := ruleMap[r.ID]
			if id == "" {
				id = NewID()
			}
			pri := r.Priority
			if pri != 1 && pri != 2 {
				pri = 2
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO world_rules (id, project_id, category, title, content, priority, tags, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				id, proj.ID, r.Category, r.Title, r.Content, pri, marshalStringSlice(r.Tags), now); err != nil {
				return err
			}
		}

		for _, c := range b.Characters {
			id := charMap[c.ID]
			if id == "" {
				id = NewID()
			}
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
				id, proj.ID, c.Name, marshalStringSlice(c.Aliases), role, c.Faction, c.Personality, c.Motivation,
				c.VoiceStyle, status, c.Location, c.PowerLevel, c.Knowledge, c.Notes, now); err != nil {
				return err
			}
		}

		for _, it := range b.Items {
			id := itemMap[it.ID]
			if id == "" {
				id = NewID()
			}
			status := it.Status
			if status == "" {
				status = "intact"
			}
			qty := it.Quantity
			if qty == 0 {
				qty = 1
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO items (id, project_id, name, category, grade, description, owner_character_id, location, quantity, status, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id, proj.ID, it.Name, it.Category, it.Grade, it.Description, remapID(charMap, it.OwnerCharacterID),
				it.Location, qty, status, now); err != nil {
				return err
			}
		}

		for _, sk := range b.Skills {
			id := skillMap[sk.ID]
			if id == "" {
				id = NewID()
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO skills (id, project_id, name, category, owner_character_id, description, prerequisites, cost_cooldown, proficiency, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id, proj.ID, sk.Name, sk.Category, remapID(charMap, sk.OwnerCharacterID), sk.Description,
				sk.Prerequisites, sk.CostCooldown, sk.Proficiency, now); err != nil {
				return err
			}
		}

		for idx, v := range b.Volumes {
			id := volMap[v.ID]
			if id == "" {
				id = NewID()
			}
			order := v.SortOrder
			if order == 0 {
				order = idx + 1
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO volumes (id, project_id, sort_order, title, summary, end_state, irreversible_change, created_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				id, proj.ID, order, v.Title, v.Summary, v.EndState, v.IrreversibleChange, now); err != nil {
				return err
			}
		}

		for idx, ch := range b.Chapters {
			id := chapMap[ch.ID]
			if id == "" {
				id = NewID()
			}
			num := ch.ChapterNumber
			if num <= 0 {
				num = idx + 1
			}
			status := ch.Status
			if status == "" {
				status = "planned"
			}
			be := model.BoundEntities{
				CharacterIDs: remapIDSlice(charMap, ch.BoundEntities.CharacterIDs),
				ItemIDs:      remapIDSlice(itemMap, ch.BoundEntities.ItemIDs),
				SkillIDs:     remapIDSlice(skillMap, ch.BoundEntities.SkillIDs),
				HookIDs:      remapIDSlice(hookMap, ch.BoundEntities.HookIDs),
				RuleIDs:      remapIDSlice(ruleMap, ch.BoundEntities.RuleIDs),
			}
			activeText := ch.CanonContent
			if activeText == "" {
				activeText = ch.DraftContent
			}
			wc := CountWords(activeText)
			auditRaw := ""
			if ch.AuditReport != nil {
				auditRaw = marshalJSON(ch.AuditReport)
			}
			diffRaw := ""
			if ch.PendingDiff != nil {
				diffRaw = marshalJSON(ch.PendingDiff)
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO chapters (id, project_id, volume_id, chapter_number, title, outline, memo, draft_content, canon_content, summary, word_count, status, bound_entities, audit_report, pending_diff, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id, proj.ID, remapID(volMap, ch.VolumeID), num, ch.Title, ch.Outline, ch.Memo,
				ch.DraftContent, ch.CanonContent, ch.Summary, wc, status, marshalJSON(be), auditRaw, diffRaw, now); err != nil {
				return err
			}
			if activeText != "" {
				if _, err := tx.ExecContext(ctx, `
					INSERT INTO chapters_fts (chapter_id, project_id, title, content) VALUES (?, ?, ?, ?)`,
					id, proj.ID, ch.Title, activeText); err != nil {
					return err
				}
			}
		}

		for idx, ev := range b.TimelineEvents {
			id := tlMap[ev.ID]
			if id == "" {
				id = NewID()
			}
			order := ev.SortOrder
			if order == 0 {
				order = (idx + 1) * 10
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO timeline_events (id, project_id, story_time, sort_order, title, description, location, chapter_id, character_ids, causal_parent_id, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id, proj.ID, ev.StoryTime, order, ev.Title, ev.Description, ev.Location,
				remapID(chapMap, ev.ChapterID), marshalStringSlice(remapIDSlice(charMap, ev.CharacterIDs)),
				remapID(tlMap, ev.CausalParentID), now); err != nil {
				return err
			}
		}

		for _, h := range b.PlotHooks {
			id := hookMap[h.ID]
			if id == "" {
				id = NewID()
			}
			if h.PayoffTiming == "" {
				h.PayoffTiming = "mid-arc"
			}
			if h.Status == "" {
				h.Status = "seed"
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO plot_hooks (id, project_id, title, premise, payoff_timing, status, planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities, notes, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				id, proj.ID, h.Title, h.Premise, h.PayoffTiming, h.Status, h.PlantedChapter,
				h.LastAdvancedChapter, h.ExpectedPayoffChapter, h.ResolvedChapter,
				marshalStringSlice(h.RelatedEntities), h.Notes, now); err != nil {
				return err
			}
		}

		return nil
	})
	if err != nil {
		return model.Project{}, err
	}
	return s.GetProject(ctx, proj.ID)
}
