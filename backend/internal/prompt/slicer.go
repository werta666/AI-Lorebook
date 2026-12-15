package prompt

import (
	"context"
	"fmt"
	"strings"

	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

// BuildChapterContext slices only the relevant world rules, bound entities,
// active plot hooks, recent timeline, recent chapter summaries, and optional
// FTS5 snippets for the target chapter.
func BuildChapterContext(ctx context.Context, s *store.Store, chapterID, searchQuery string) (model.ContextPreview, error) {
	ch, err := s.GetChapter(ctx, chapterID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	proj, err := s.GetProject(ctx, ch.ProjectID)
	if err != nil {
		return model.ContextPreview{}, err
	}

	rules, err := s.ListWorldRules(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	chars, err := s.ListCharacters(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	items, err := s.ListItems(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	skills, err := s.ListSkills(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	hooks, err := s.ListPlotHooks(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	events, err := s.ListTimelineEvents(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	volumes, err := s.ListVolumes(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	allChapters, err := s.ListChapters(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}

	var b strings.Builder
	fmt.Fprintf(&b, "# 作品元信息\n- 书名：%s\n- 题材：%s | 基调：%s | 视角：%s | 单章目标：%d 字\n",
		proj.Title, emptyDash(proj.Genre), emptyDash(proj.Tone), emptyDash(proj.POV), proj.TargetWords)
	if strings.TrimSpace(proj.Prohibitions) != "" {
		fmt.Fprintf(&b, "- 作品禁忌：%s\n", proj.Prohibitions)
	}
	if strings.TrimSpace(proj.StyleGuide) != "" {
		fmt.Fprintf(&b, "- 文风指南：%s\n", proj.StyleGuide)
	}

	// 1. Iron rules (priority == 1) + explicitly bound priority-2 rules
	boundRuleSet := toSet(ch.BoundEntities.RuleIDs)
	b.WriteString("\n# 世界观铁律与相关设定\n")
	ruleCount := 0
	for _, r := range rules {
		if r.Priority == 1 || boundRuleSet[r.ID] {
			fmt.Fprintf(&b, "- [%s] (%s, P%d) %s：%s\n", r.ID, r.Category, r.Priority, r.Title, r.Content)
			ruleCount++
		}
	}
	if ruleCount == 0 {
		b.WriteString("（暂无铁律或绑定设定）\n")
	}

	// 2. Volume & Chapter Outline / Memo
	if ch.VolumeID != "" {
		for _, v := range volumes {
			if v.ID == ch.VolumeID {
				fmt.Fprintf(&b, "\n# 所属卷纲：%s\n- 卷摘要：%s\n- 卷末终态：%s\n- 不可逆变化：%s\n",
					v.Title, emptyDash(v.Summary), emptyDash(v.EndState), emptyDash(v.IrreversibleChange))
				break
			}
		}
	}
	fmt.Fprintf(&b, "\n# 当前章节：第%d章「%s」\n", ch.ChapterNumber, ch.Title)
	if strings.TrimSpace(ch.Outline) != "" {
		fmt.Fprintf(&b, "## 章节大纲\n%s\n", ch.Outline)
	}
	if strings.TrimSpace(ch.Memo) != "" {
		fmt.Fprintf(&b, "## 章节执行单 (Memo)\n%s\n", ch.Memo)
	}

	// 3. Characters (bound or protagonist; fallback to top 6 if nothing bound)
	boundCharSet := toSet(ch.BoundEntities.CharacterIDs)
	b.WriteString("\n# 出场与核心人物状态\n")
	charWritten := 0
	for _, c := range chars {
		if len(boundCharSet) > 0 {
			if !boundCharSet[c.ID] && c.Role != "protagonist" {
				continue
			}
		} else if charWritten >= 6 && c.Role != "protagonist" {
			continue
		}
		fmt.Fprintf(&b, "- [%s] %s（%s | 状态:%s | 位置:%s | 境界:%s）\n  性格:%s | 动机:%s | 口吻:%s | 已知边界:%s\n",
			c.ID, c.Name, c.Role, c.Status, emptyDash(c.Location), emptyDash(c.PowerLevel),
			emptyDash(c.Personality), emptyDash(c.Motivation), emptyDash(c.VoiceStyle), emptyDash(c.Knowledge))
		charWritten++
	}
	if charWritten == 0 {
		b.WriteString("（暂无人物记录）\n")
	}

	// 4. Items & Skills (bound, or owned by bound characters)
	relevantCharIDs := map[string]bool{}
	for k, v := range boundCharSet {
		relevantCharIDs[k] = v
	}
	for _, c := range chars {
		if c.Role == "protagonist" {
			relevantCharIDs[c.ID] = true
		}
	}
	boundItemSet := toSet(ch.BoundEntities.ItemIDs)
	b.WriteString("\n# 相关物品账本\n")
	itemWritten := 0
	for _, it := range items {
		if boundItemSet[it.ID] || (len(boundItemSet) == 0 && relevantCharIDs[it.OwnerCharacterID]) {
			fmt.Fprintf(&b, "- [%s] %s（品阶:%s | 数量:%d | 状态:%s | 归属:%s | 位置:%s）：%s\n",
				it.ID, it.Name, emptyDash(it.Grade), it.Quantity, it.Status, emptyDash(it.OwnerCharacterID), emptyDash(it.Location), it.Description)
			itemWritten++
		}
	}
	if itemWritten == 0 {
		b.WriteString("（暂无绑定物品）\n")
	}

	boundSkillSet := toSet(ch.BoundEntities.SkillIDs)
	b.WriteString("\n# 相关技能与功法\n")
	skillWritten := 0
	for _, sk := range skills {
		if boundSkillSet[sk.ID] || (len(boundSkillSet) == 0 && relevantCharIDs[sk.OwnerCharacterID]) {
			fmt.Fprintf(&b, "- [%s] %s（熟练:%s | 持有:%s | 前置:%s | 代价/冷却:%s）：%s\n",
				sk.ID, sk.Name, emptyDash(sk.Proficiency), emptyDash(sk.OwnerCharacterID), emptyDash(sk.Prerequisites), emptyDash(sk.CostCooldown), sk.Description)
			skillWritten++
		}
	}
	if skillWritten == 0 {
		b.WriteString("（暂无绑定技能）\n")
	}

	// 5. Plot Hooks (bound + active planted/advanced hooks up to 12)
	boundHookSet := toSet(ch.BoundEntities.HookIDs)
	b.WriteString("\n# 活跃伏笔账本\n")
	hookWritten := 0
	for _, h := range hooks {
		active := h.Status == "planted" || h.Status == "advanced"
		if boundHookSet[h.ID] || (active && hookWritten < 12) {
			fmt.Fprintf(&b, "- [%s] 《%s》（状态:%s | 埋设第%d章 | 最近推进第%d章 | 时机:%s）：%s\n",
				h.ID, h.Title, h.Status, h.PlantedChapter, h.LastAdvancedChapter, h.PayoffTiming, h.Premise)
			hookWritten++
		}
	}
	if hookWritten == 0 {
		b.WriteString("（暂无活跃伏笔）\n")
	}

	// 6. Recent Timeline Events (last 5)
	b.WriteString("\n# 近期时间线锚点\n")
	if len(events) == 0 {
		b.WriteString("（暂无时间线事件）\n")
	} else {
		start := max(0, len(events)-5)
		for _, ev := range events[start:] {
			fmt.Fprintf(&b, "- [%s] %s | %s（%s）：%s\n", ev.ID, emptyDash(ev.StoryTime), ev.Title, emptyDash(ev.Location), ev.Description)
		}
	}

	// 7. Rolling recent chapter summaries (up to 3 chapters before current)
	b.WriteString("\n# 前序章节摘要\n")
	var prev []model.Chapter
	for _, c := range allChapters {
		if c.ChapterNumber < ch.ChapterNumber && (strings.TrimSpace(c.Summary) != "" || strings.TrimSpace(c.CanonContent) != "") {
			prev = append(prev, c)
		}
	}
	if len(prev) == 0 {
		b.WriteString("（本章为开篇或暂无前序摘要）\n")
	} else {
		start := max(0, len(prev)-3)
		for _, c := range prev[start:] {
			sum := strings.TrimSpace(c.Summary)
			if sum == "" {
				r := []rune(c.CanonContent)
				if len(r) > 160 {
					sum = string(r[:160]) + "..."
				} else {
					sum = c.CanonContent
				}
			}
			fmt.Fprintf(&b, "- 第%d章「%s」：%s\n", c.ChapterNumber, c.Title, sum)
		}
	}

	// 8. Optional FTS5 historical snippets
	q := strings.TrimSpace(searchQuery)
	if q != "" {
		hits, err := s.SearchChapters(ctx, proj.ID, q, 3)
		if err == nil && len(hits) > 0 {
			fmt.Fprintf(&b, "\n# 历史正史检索片段（关键词：%s）\n", q)
			for _, hit := range hits {
				if hit.ChapterID == ch.ID {
					continue
				}
				fmt.Fprintf(&b, "- 「%s」：%s\n", hit.Title, hit.Snippet)
			}
		}
	}

	sysPrompt, err := ResolvePrompt(ctx, s, "writer")
	if err != nil {
		return model.ContextPreview{}, err
	}
	userCtx := b.String()
	return model.ContextPreview{
		ChapterID:    ch.ID,
		SystemPrompt: sysPrompt,
		UserContext:  userCtx,
		CharCount:    len([]rune(userCtx)),
	}, nil
}

func toSet(ids []string) map[string]bool {
	m := make(map[string]bool, len(ids))
	for _, id := range ids {
		if id != "" {
			m[id] = true
		}
	}
	return m
}

func emptyDash(s string) string {
	if strings.TrimSpace(s) == "" {
		return "-"
	}
	return s
}
