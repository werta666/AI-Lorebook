package prompt

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"

	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

// BuildChapterContext compiles a lightweight, category-precise context bundle
// combining explicit chapter bindings and keyword auto-triggers.
func BuildChapterContext(ctx context.Context, s *store.Store, chapterID, searchQuery string) (model.ContextPreview, error) {
	return BuildChapterContextForRole(ctx, s, chapterID, "writer", "", searchQuery)
}

// BuildChapterContextForRole builds chapter context tuned to the target agent role
// while scanning extraText (e.g. author instruction) for keyword auto-triggers.
func BuildChapterContextForRole(ctx context.Context, s *store.Store, chapterID, role, extraText, searchQuery string) (model.ContextPreview, error) {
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
	allChapters, err := s.ListChapterMetas(ctx, proj.ID)
	if err != nil {
		return model.ContextPreview{}, err
	}
	chapNumByID := make(map[string]int, len(allChapters))
	for _, c := range allChapters {
		chapNumByID[c.ID] = c.ChapterNumber
	}
	storylines, _ := s.ListStorylines(ctx, proj.ID)
	relations, _ := s.ListRelations(ctx, proj.ID)

	haystack := strings.ToLower(strings.Join([]string{ch.Title, ch.Outline, ch.Memo, extraText}, "\n"))
	slimContext := role == "auditor" || role == "reviser"
	autoHits := []model.AutoTriggerHit{}
	counts := map[string]int{"rule": 0, "character": 0, "item": 0, "skill": 0, "hook": 0, "timeline": 0, "storyline": 0}

	charNameMap := make(map[string]string, len(chars))
	charPowerMap := make(map[string]string, len(chars))
	nodeLabel := make(map[string]string, len(chars)+len(items)+len(skills)+len(hooks)+len(events))
	for _, c := range chars {
		charNameMap[c.ID] = c.Name
		charPowerMap[c.ID] = c.PowerLevel
		nodeLabel[c.ID] = c.Name
	}
	for _, it := range items {
		nodeLabel[it.ID] = it.Name
	}
	for _, sk := range skills {
		nodeLabel[sk.ID] = sk.Name
	}
	for _, h := range hooks {
		nodeLabel[h.ID] = h.Title
	}
	for _, ev := range events {
		nodeLabel[ev.ID] = ev.Title
	}

	var b strings.Builder
	fmt.Fprintf(&b, "# 作品元信息\n- 书名：%s | 题材：%s | 基调：%s | 视角：%s | 目标：%d 字\n",
		proj.Title, emptyDash(proj.Genre), emptyDash(proj.Tone), emptyDash(proj.POV), proj.TargetWords)
	if strings.TrimSpace(proj.Prohibitions) != "" {
		fmt.Fprintf(&b, "- 禁忌：%s\n", strings.TrimSpace(proj.Prohibitions))
	}
	if role != "auditor" && strings.TrimSpace(proj.StyleGuide) != "" {
		fmt.Fprintf(&b, "- 文风：%s\n", strings.TrimSpace(proj.StyleGuide))
	}

	// 1. Rules: P1 iron rules always + bound P2/P3 + keyword-triggered P2/P3
	boundRuleSet := toSet(ch.BoundEntities.RuleIDs)
	var pickedRules []model.WorldRule
	for _, r := range rules {
		if r.Priority == 1 || boundRuleSet[r.ID] {
			pickedRules = append(pickedRules, r)
			continue
		}
		if kw := matchRuleKeyword(haystack, r); kw != "" {
			pickedRules = append(pickedRules, r)
			autoHits = append(autoHits, model.AutoTriggerHit{Type: "rule", ID: r.ID, Label: r.Title, MatchedBy: kw})
		}
	}
	if len(pickedRules) > 0 {
		b.WriteString("\n# 世界观铁律与相关设定\n")
		for _, r := range pickedRules {
			fmt.Fprintf(&b, "- [%s] (%s, P%d) %s：%s\n", r.ID, r.Category, r.Priority, r.Title, r.Content)
		}
		counts["rule"] = len(pickedRules)
	}

	// 2. Pyramid Volume Memory (prior volume milestones + current volume outline & progress)
	if ch.VolumeID != "" {
		var curVol *model.Volume
		for i := range volumes {
			if volumes[i].ID == ch.VolumeID {
				v := volumes[i]
				curVol = &v
				break
			}
		}
		if curVol != nil {
			var milestoneLines []string
			for _, pv := range volumes {
				if pv.SortOrder >= curVol.SortOrder {
					continue
				}
				recap := firstNonEmpty(pv.EndState, pv.IrreversibleChange, pv.Summary)
				if recap == "" {
					continue
				}
				line := fmt.Sprintf("- 第%d卷《%s》：%s", pv.SortOrder, pv.Title, strings.TrimSpace(recap))
				if ir := strings.TrimSpace(pv.IrreversibleChange); ir != "" && ir != strings.TrimSpace(recap) && strings.TrimSpace(pv.EndState) != "" {
					line += "｜不可逆变化：" + ir
				}
				milestoneLines = append(milestoneLines, line)
			}
			if len(milestoneLines) > 15 {
				milestoneLines = append(append([]string{}, milestoneLines[:2]...), milestoneLines[len(milestoneLines)-13:]...)
			}
			if !slimContext && len(milestoneLines) > 0 {
				b.WriteString("\n# 前卷里程碑（全书长期记忆）\n")
				for _, ml := range milestoneLines {
					b.WriteString(ml)
					b.WriteByte('\n')
				}
			}

			volTotal, volPos := 0, 0
			for _, c := range allChapters {
				if c.VolumeID == curVol.ID {
					volTotal++
					if c.ChapterNumber <= ch.ChapterNumber {
						volPos++
					}
				}
			}
			fmt.Fprintf(&b, "\n# 所属卷纲：%s\n", curVol.Title)
			if volTotal > 0 {
				fmt.Fprintf(&b, "- 本卷进度：第 %d/%d 章\n", volPos, volTotal)
			}
			if strings.TrimSpace(curVol.Summary) != "" {
				fmt.Fprintf(&b, "- 摘要：%s\n", curVol.Summary)
			}
			if strings.TrimSpace(curVol.IrreversibleChange) != "" {
				fmt.Fprintf(&b, "- 不可逆变化：%s\n", curVol.IrreversibleChange)
			}
		}
	}
	fmt.Fprintf(&b, "\n# 当前章节：第%d章「%s」\n", ch.ChapterNumber, ch.Title)
	b.WriteString("> 阶段纪律：只推进当前章纲与「本阶段唯一目标」；已完成剧情严禁重写，未开启阶段与未到章节的伏笔/事件严禁提前剧透。\n")
	if strings.TrimSpace(ch.Outline) != "" {
		fmt.Fprintf(&b, "## 章纲\n%s\n", ch.Outline)
	}
	if strings.TrimSpace(ch.Memo) != "" {
		fmt.Fprintf(&b, "## 执行单 (Memo)\n%s\n", ch.Memo)
	}

	// 2.5 Active Storylines Progress (strict current-stage gating: no completed-line bloat, no future beat spoilers)
	storylineCharIDs := map[string]bool{}
	var shownStorylines []model.Storyline
	for _, sl := range storylines {
		if sl.Status != "active" {
			continue
		}
		if len(shownStorylines) < 8 {
			shownStorylines = append(shownStorylines, sl)
		}
		for _, cid := range sl.CharacterIDs {
			if cid != "" {
				storylineCharIDs[cid] = true
			}
		}
	}
	if len(shownStorylines) > 0 {
		b.WriteString("\n# 活跃故事线进度（严格按当前阶段推进，禁重写已完结节点，禁剧透后续阶段）\n")
		for _, sl := range shownStorylines {
			kindTag := "主线"
			if sl.Kind == "sub" {
				kindTag = "支线"
			} else if sl.Kind == "char" {
				kindTag = "人物线"
			}
			var doneTitles, todoTitles []string
			doneCount := 0
			for _, bt := range sl.Beats {
				doneAtChap := bt.Done && (bt.ChapterNumber == 0 || ch.ChapterNumber == 0 || bt.ChapterNumber <= ch.ChapterNumber)
				if doneAtChap {
					doneCount++
					if bt.ChapterNumber > 0 {
						doneTitles = append(doneTitles, fmt.Sprintf("%s(Ch.%d)", bt.Title, bt.ChapterNumber))
					} else {
						doneTitles = append(doneTitles, bt.Title)
					}
				} else {
					todoTitles = append(todoTitles, bt.Title)
				}
			}
			if len(doneTitles) > 2 {
				doneTitles = doneTitles[len(doneTitles)-2:]
			}
			var linkedNames []string
			for _, cid := range sl.CharacterIDs {
				if name := charNameMap[cid]; name != "" {
					linkedNames = append(linkedNames, name)
				}
			}
			fmt.Fprintf(&b, "- [%s] [%s] %s（进度 %d%%", sl.ID, kindTag, sl.Title, sl.Progress)
			if len(sl.Beats) > 0 {
				fmt.Fprintf(&b, " · %d/%d", doneCount, len(sl.Beats))
			}
			b.WriteString("）")
			if len(linkedNames) > 0 {
				fmt.Fprintf(&b, " | 关联人物:%s", strings.Join(linkedNames, "、"))
			}
			if len(doneTitles) > 0 {
				fmt.Fprintf(&b, " | 已完结禁重写:%s", strings.Join(doneTitles, "→"))
			}
			if len(todoTitles) > 0 {
				fmt.Fprintf(&b, " | 👉本阶段唯一目标:%s", todoTitles[0])
				if len(todoTitles) > 1 {
					fmt.Fprintf(&b, " | 后续尚有%d个未开启阶段（本章严禁提前写到或剧透）", len(todoTitles)-1)
				}
			}
			if strings.TrimSpace(sl.CurrentState) != "" {
				fmt.Fprintf(&b, " | 当前落点:%s", strings.TrimSpace(sl.CurrentState))
			}
			b.WriteByte('\n')
		}
		counts["storyline"] = len(shownStorylines)
	}

	// 3. Characters: bound + protagonist + active storyline-linked + keyword-triggered by name/alias
	boundCharSet := toSet(ch.BoundEntities.CharacterIDs)
	var pickedChars []model.Character
	for _, c := range chars {
		if boundCharSet[c.ID] || c.Role == "protagonist" || storylineCharIDs[c.ID] {
			pickedChars = append(pickedChars, c)
			continue
		}
		if kw := matchCharKeyword(haystack, c); kw != "" {
			pickedChars = append(pickedChars, c)
			autoHits = append(autoHits, model.AutoTriggerHit{Type: "character", ID: c.ID, Label: c.Name, MatchedBy: kw})
		}
	}
	if len(pickedChars) == 0 && len(chars) > 0 {
		limit := min(2, len(chars))
		pickedChars = append(pickedChars, chars[:limit]...)
	}
	includedCharIDs := make(map[string]bool, len(pickedChars))
	if len(pickedChars) > 0 {
		b.WriteString("\n# 出场人物状态\n")
		for _, c := range pickedChars {
			includedCharIDs[c.ID] = true
			writeCompactCharacter(&b, c)
		}
		counts["character"] = len(pickedChars)
	}

	// 3.5 Explicit 1-hop Entity Relations touching included characters
	if len(relations) > 0 && len(includedCharIDs) > 0 {
		var relLines []string
		for _, rel := range relations {
			if !includedCharIDs[rel.SourceID] && !includedCharIDs[rel.TargetID] {
				continue
			}
			sName := emptyDash(nodeLabel[rel.SourceID])
			tName := emptyDash(nodeLabel[rel.TargetID])
			line := fmt.Sprintf("- %s —[%s]→ %s", sName, rel.Label, tName)
			if strings.TrimSpace(rel.Notes) != "" {
				line += "（" + strings.TrimSpace(rel.Notes) + "）"
			}
			relLines = append(relLines, line)
			if len(relLines) >= 10 {
				break
			}
		}
		if len(relLines) > 0 {
			b.WriteString("\n# 出场人物核心关系网\n" + strings.Join(relLines, "\n") + "\n")
		}
	}

	// 4. Items: bound + keyword-triggered + intact items of included characters (if none explicitly bound)
	boundItemSet := toSet(ch.BoundEntities.ItemIDs)
	var pickedItems []model.Item
	for _, it := range items {
		if boundItemSet[it.ID] {
			pickedItems = append(pickedItems, it)
			continue
		}
		if kw := matchKeyword(haystack, it.Name); kw != "" {
			pickedItems = append(pickedItems, it)
			autoHits = append(autoHits, model.AutoTriggerHit{Type: "item", ID: it.ID, Label: it.Name, MatchedBy: kw})
			continue
		}
		if len(boundItemSet) == 0 && includedCharIDs[it.OwnerCharacterID] && !isConsumedStatus(it.Status) {
			pickedItems = append(pickedItems, it)
		}
	}
	if len(pickedItems) > 0 {
		b.WriteString("\n# 相关物品账本\n")
		for _, it := range pickedItems {
			ownerLabel := charNameMap[it.OwnerCharacterID]
			if ownerLabel == "" {
				ownerLabel = it.OwnerCharacterID
			}
			var meta []string
			if it.Grade != "" {
				meta = append(meta, it.Grade)
			}
			meta = append(meta, fmt.Sprintf("数量:%d", it.Quantity))
			if it.Status != "" {
				meta = append(meta, "状态:"+it.Status)
			}
			if ownerLabel != "" {
				meta = append(meta, "归属:"+ownerLabel)
			}
			if it.Location != "" {
				meta = append(meta, "位置:"+it.Location)
			}
			desc := ""
			if strings.TrimSpace(it.Description) != "" {
				desc = "：" + strings.TrimSpace(it.Description)
			}
			fmt.Fprintf(&b, "- [%s] %s（%s）%s\n", it.ID, it.Name, strings.Join(meta, " | "), desc)
		}
		counts["item"] = len(pickedItems)
	}

	// 5. Skills: bound + keyword-triggered + matching category/owner
	boundSkillSet := toSet(ch.BoundEntities.SkillIDs)
	var pickedSkills []model.Skill
	for _, sk := range skills {
		if boundSkillSet[sk.ID] {
			pickedSkills = append(pickedSkills, sk)
			continue
		}
		if kw := matchKeyword(haystack, sk.Name); kw != "" {
			pickedSkills = append(pickedSkills, sk)
			autoHits = append(autoHits, model.AutoTriggerHit{Type: "skill", ID: sk.ID, Label: sk.Name, MatchedBy: kw})
			continue
		}
		if len(boundSkillSet) == 0 && includedCharIDs[sk.OwnerCharacterID] && len(pickedSkills) < 6 {
			pickedSkills = append(pickedSkills, sk)
		}
	}
	if len(pickedSkills) > 0 {
		var unlockedLines []string
		var lockedNames []string
		for _, sk := range pickedSkills {
			unmet := isSkillPrereqUnmet(charPowerMap[sk.OwnerCharacterID], sk.Prerequisites)
			if unmet && (role == "writer" || role == "planner") {
				lockedNames = append(lockedNames, sk.Name)
				continue
			}
			ownerLabel := charNameMap[sk.OwnerCharacterID]
			if ownerLabel == "" {
				ownerLabel = sk.OwnerCharacterID
			}
			var meta []string
			if sk.Proficiency != "" {
				meta = append(meta, "火候:"+sk.Proficiency)
			}
			if ownerLabel != "" {
				meta = append(meta, "持有:"+ownerLabel)
			}
			if sk.Prerequisites != "" {
				meta = append(meta, "前置:"+sk.Prerequisites)
			}
			if unmet {
				meta = append(meta, "⛔当前境界未达前置·本章严禁施展")
			}
			if sk.CostCooldown != "" {
				meta = append(meta, "代价:"+sk.CostCooldown)
			}
			desc := ""
			if strings.TrimSpace(sk.Description) != "" {
				desc = "：" + strings.TrimSpace(sk.Description)
			}
			unlockedLines = append(unlockedLines, fmt.Sprintf("- [%s] %s（%s）%s\n", sk.ID, sk.Name, strings.Join(meta, " | "), desc))
		}
		if len(unlockedLines) > 0 || len(lockedNames) > 0 {
			b.WriteString("\n# 相关功法与技能（严禁角色施展标注「未达前置」的高阶技能）\n")
			for _, line := range unlockedLines {
				b.WriteString(line)
			}
			if len(lockedNames) > 0 {
				fmt.Fprintf(&b, "- ⛔以下高阶技能因持有者当前境界未达前置尚未解锁，本章严禁规划、提及施展或偷用：%s\n", strings.Join(lockedNames, "、"))
			}
			counts["skill"] = len(pickedSkills)
		}
	}

	// 6. Plot Hooks: bound + keyword-matched + top active with strict chapter stage gating
	boundHookSet := toSet(ch.BoundEntities.HookIDs)
	var pickedHooks []model.PlotHook
	var activeCandidates []model.PlotHook
	for _, h := range hooks {
		if h.Status == "resolved" || h.Status == "superseded" || h.Status == "已回收" ||
			(ch.ChapterNumber > 0 && h.ResolvedChapter > 0 && h.ResolvedChapter < ch.ChapterNumber) {
			continue
		}
		if ch.ChapterNumber > 0 && h.PlantedChapter > 0 && h.PlantedChapter > ch.ChapterNumber && !boundHookSet[h.ID] {
			continue
		}
		if boundHookSet[h.ID] {
			pickedHooks = append(pickedHooks, h)
			continue
		}
		if kw := matchKeyword(haystack, h.Title); kw != "" {
			pickedHooks = append(pickedHooks, h)
			autoHits = append(autoHits, model.AutoTriggerHit{Type: "hook", ID: h.ID, Label: h.Title, MatchedBy: kw})
			continue
		}
		if h.Status == "planted" || h.Status == "advanced" {
			activeCandidates = append(activeCandidates, h)
		}
	}
	sort.SliceStable(activeCandidates, func(i, j int) bool {
		oi := activeCandidates[i].ExpectedPayoffChapter > 0 && ch.ChapterNumber >= activeCandidates[i].ExpectedPayoffChapter
		oj := activeCandidates[j].ExpectedPayoffChapter > 0 && ch.ChapterNumber >= activeCandidates[j].ExpectedPayoffChapter
		if oi != oj {
			return oi
		}
		return activeCandidates[i].LastAdvancedChapter < activeCandidates[j].LastAdvancedChapter
	})
	for _, h := range activeCandidates {
		if len(pickedHooks) >= 6 {
			break
		}
		pickedHooks = append(pickedHooks, h)
	}
	if len(pickedHooks) > 0 {
		b.WriteString("\n# 活跃伏笔账本\n")
		for _, h := range pickedHooks {
			stageTag := ""
			if ch.ChapterNumber > 0 && h.PlantedChapter == ch.ChapterNumber {
				stageTag = " | ★本章首次埋设"
			} else if ch.ChapterNumber > 0 && h.ExpectedPayoffChapter > 0 && ch.ChapterNumber >= h.ExpectedPayoffChapter {
				stageTag = " | ⚠本章应推进/回收"
			} else if ch.ChapterNumber > 0 && h.ExpectedPayoffChapter > ch.ChapterNumber {
				stageTag = " | 长期潜伏·切勿提前揭晓"
			}
			fmt.Fprintf(&b, "- [%s] 《%s》（%s | 埋设第%d章 | 预期第%d章%s）：%s\n",
				h.ID, h.Title, h.Status, h.PlantedChapter, h.ExpectedPayoffChapter, stageTag, h.Premise)
		}
		counts["hook"] = len(pickedHooks)
	}

	// 7. Timeline: events <= current chapter touching included characters or latest 3 events
	if len(events) > 0 {
		var eligibleEvents []model.TimelineEvent
		for _, ev := range events {
			if ev.ChapterID != "" && ch.ChapterNumber > 0 && chapNumByID[ev.ChapterID] > ch.ChapterNumber {
				continue
			}
			eligibleEvents = append(eligibleEvents, ev)
		}
		seenEv := map[string]bool{}
		var pickedEvents []model.TimelineEvent
		for _, ev := range eligibleEvents {
			for _, cid := range ev.CharacterIDs {
				if includedCharIDs[cid] {
					seenEv[ev.ID] = true
					pickedEvents = append(pickedEvents, ev)
					break
				}
			}
		}
		start := max(0, len(eligibleEvents)-3)
		for _, ev := range eligibleEvents[start:] {
			if !seenEv[ev.ID] {
				seenEv[ev.ID] = true
				pickedEvents = append(pickedEvents, ev)
			}
		}
		if len(pickedEvents) > 5 {
			pickedEvents = pickedEvents[len(pickedEvents)-5:]
		}
		if len(pickedEvents) > 0 {
			b.WriteString("\n# 近期时间线锚点\n")
			for _, ev := range pickedEvents {
				loc := ""
				if ev.Location != "" {
					loc = "（" + ev.Location + "）"
				}
				fmt.Fprintf(&b, "- [%s] %s | %s%s：%s\n", ev.ID, emptyDash(ev.StoryTime), ev.Title, loc, ev.Description)
			}
			counts["timeline"] = len(pickedEvents)
		}
	}

	// 8. Rolling recent chapter summaries (up to 3 chapters before current, point-loading bodies only when needed)
	var prev []model.Chapter
	var nextCh *model.Chapter
	for i := range allChapters {
		c := allChapters[i]
		if c.ChapterNumber < ch.ChapterNumber &&
			(strings.TrimSpace(c.Summary) != "" || c.WordCount > 0 || c.Status == "committed" || c.Status == "drafted" || c.Status == "audited") {
			prev = append(prev, c)
		}
		if c.ChapterNumber > ch.ChapterNumber && (strings.TrimSpace(c.Title) != "" || strings.TrimSpace(c.Outline) != "") {
			if nextCh == nil || c.ChapterNumber < nextCh.ChapterNumber {
				cand := c
				nextCh = &cand
			}
		}
	}
	if len(prev) > 0 {
		loadedFull := map[string]model.Chapter{}
		loadBody := func(meta model.Chapter) string {
			if full, ok := loadedFull[meta.ID]; ok {
				if strings.TrimSpace(full.CanonContent) != "" {
					return strings.TrimSpace(full.CanonContent)
				}
				return strings.TrimSpace(full.DraftContent)
			}
			if full, err := s.GetChapter(ctx, meta.ID); err == nil {
				loadedFull[meta.ID] = full
				if strings.TrimSpace(full.CanonContent) != "" {
					return strings.TrimSpace(full.CanonContent)
				}
				return strings.TrimSpace(full.DraftContent)
			}
			return ""
		}

		if !slimContext {
			b.WriteString("\n# 前序章节摘要\n")
			start := max(0, len(prev)-3)
			for _, c := range prev[start:] {
				sum := strings.TrimSpace(c.Summary)
				if sum == "" {
					body := loadBody(c)
					r := []rune(body)
					if len(r) > 150 {
						sum = string(r[:150]) + "..."
					} else {
						sum = body
					}
				}
				fmt.Fprintf(&b, "- 第%d章「%s」：%s\n", c.ChapterNumber, c.Title, sum)
			}
		}

		lastPrev := prev[len(prev)-1]
		prevBody := loadBody(lastPrev)
		if prevBody != "" {
			r := []rune(prevBody)
			if len(r) > 350 {
				r = r[len(r)-350:]
			}
			fmt.Fprintf(&b, "\n# 上一章结尾原文衔接（第%d章「%s」末尾）\n%s\n", lastPrev.ChapterNumber, lastPrev.Title, string(r))
		}
	}

	if !slimContext && nextCh != nil {
		fmt.Fprintf(&b, "\n# 下一章预告（仅作本章结尾留钩方向，严禁提前写穿）\n- 第%d章「%s」：%s\n",
			nextCh.ChapterNumber, nextCh.Title, emptyDash(strings.TrimSpace(nextCh.Outline)))
	}

	// 9. Optional Hybrid (FTS5 + Entity-Alias + CJK TF-IDF) historical snippets
	q := strings.TrimSpace(searchQuery)
	if q != "" {
		hits, err := s.SearchChaptersHybrid(ctx, proj.ID, q, 3)
		if err == nil && len(hits) > 0 {
			var filtered []model.SearchHit
			for _, hit := range hits {
				if hit.ChapterID != ch.ID {
					filtered = append(filtered, hit)
				}
			}
			if len(filtered) > 0 {
				fmt.Fprintf(&b, "\n# 历史正史检索（%s）\n", q)
				for _, hit := range filtered {
					fmt.Fprintf(&b, "- 「%s」：%s\n", hit.Title, hit.Snippet)
				}
			}
		}
	}

	if role == "" {
		role = "writer"
	}
	sysPrompt, err := ResolvePrompt(ctx, s, role)
	if err != nil {
		return model.ContextPreview{}, err
	}
	userCtx := b.String()
	charCount := utf8.RuneCountInString(userCtx)
	return model.ContextPreview{
		ChapterID:       ch.ID,
		SystemPrompt:    sysPrompt,
		UserContext:     userCtx,
		CharCount:       charCount,
		EstimatedTokens: max(1, int(float64(charCount)*0.65)),
		AutoTriggered:   autoHits,
		CategoryCounts:  counts,
	}, nil
}

// BuildInlineContext builds an ultra-compact context for inline paragraph editing,
// injecting only style guide, prohibitions, P1 iron rules, and entities actually mentioned in selectedText.
func BuildInlineContext(ctx context.Context, s *store.Store, chapterID, selectedText string) (string, error) {
	ch, err := s.GetChapter(ctx, chapterID)
	if err != nil {
		return "", err
	}
	proj, err := s.GetProject(ctx, ch.ProjectID)
	if err != nil {
		return "", err
	}
	rules, _ := s.ListWorldRules(ctx, proj.ID)
	chars, _ := s.ListCharacters(ctx, proj.ID)
	items, _ := s.ListItems(ctx, proj.ID)
	skills, _ := s.ListSkills(ctx, proj.ID)

	hay := strings.ToLower(selectedText)
	var b strings.Builder
	fmt.Fprintf(&b, "# 作品风格：%s（%s / %s）\n", proj.Title, emptyDash(proj.Tone), emptyDash(proj.POV))
	if strings.TrimSpace(proj.StyleGuide) != "" {
		fmt.Fprintf(&b, "- 文风：%s\n", strings.TrimSpace(proj.StyleGuide))
	}
	if strings.TrimSpace(proj.Prohibitions) != "" {
		fmt.Fprintf(&b, "- 禁忌：%s\n", strings.TrimSpace(proj.Prohibitions))
	}

	var p1 []string
	for _, r := range rules {
		if r.Priority == 1 {
			p1 = append(p1, fmt.Sprintf("- %s：%s", r.Title, r.Content))
		}
	}
	if len(p1) > 0 {
		b.WriteString("\n# 核心铁律\n" + strings.Join(p1, "\n") + "\n")
	}

	var mentioned []string
	for _, c := range chars {
		if matchCharKeyword(hay, c) != "" {
			mentioned = append(mentioned, fmt.Sprintf("- 人物 %s（%s | 境界:%s | 口吻:%s）", c.Name, c.Personality, emptyDash(c.PowerLevel), emptyDash(c.VoiceStyle)))
		}
	}
	for _, it := range items {
		if matchKeyword(hay, it.Name) != "" {
			mentioned = append(mentioned, fmt.Sprintf("- 物品 %s（%s | %s）：%s", it.Name, it.Grade, it.Status, it.Description))
		}
	}
	for _, sk := range skills {
		if matchKeyword(hay, sk.Name) != "" {
			mentioned = append(mentioned, fmt.Sprintf("- 功法 %s（%s | 代价:%s）", sk.Name, sk.Proficiency, emptyDash(sk.CostCooldown)))
		}
	}
	if len(mentioned) > 0 {
		b.WriteString("\n# 选段涉及设定\n" + strings.Join(mentioned, "\n") + "\n")
	}
	return b.String(), nil
}

func writeCompactCharacter(b *strings.Builder, c model.Character) {
	var head []string
	head = append(head, c.Role, "状态:"+emptyDash(c.Status))
	if strings.TrimSpace(c.Location) != "" {
		head = append(head, "位置:"+c.Location)
	}
	if strings.TrimSpace(c.PowerLevel) != "" {
		head = append(head, "境界:"+c.PowerLevel)
	}
	fmt.Fprintf(b, "- [%s] %s（%s）\n", c.ID, c.Name, strings.Join(head, " | "))

	var details []string
	if strings.TrimSpace(c.Personality) != "" {
		details = append(details, "性格:"+c.Personality)
	}
	if strings.TrimSpace(c.Motivation) != "" {
		details = append(details, "动机:"+c.Motivation)
	}
	if strings.TrimSpace(c.VoiceStyle) != "" {
		details = append(details, "口吻:"+c.VoiceStyle)
	}
	if strings.TrimSpace(c.Knowledge) != "" {
		details = append(details, "已知边界:"+c.Knowledge)
	}
	if len(details) > 0 {
		fmt.Fprintf(b, "  %s\n", strings.Join(details, " | "))
	}
}

func matchKeyword(haystackLower, kw string) string {
	k := strings.TrimSpace(kw)
	if utf8.RuneCountInString(k) < 2 {
		return ""
	}
	if strings.Contains(haystackLower, strings.ToLower(k)) {
		return k
	}
	return ""
}

func matchCharKeyword(haystackLower string, c model.Character) string {
	if kw := matchKeyword(haystackLower, c.Name); kw != "" {
		return kw
	}
	for _, alias := range c.Aliases {
		if kw := matchKeyword(haystackLower, alias); kw != "" {
			return kw
		}
	}
	return ""
}

func matchRuleKeyword(haystackLower string, r model.WorldRule) string {
	if kw := matchKeyword(haystackLower, r.Title); kw != "" {
		return kw
	}
	for _, tag := range r.Tags {
		if kw := matchKeyword(haystackLower, tag); kw != "" {
			return kw
		}
	}
	return ""
}

func isConsumedStatus(status string) bool {
	s := strings.ToLower(strings.TrimSpace(status))
	return s == "consumed" || s == "destroyed" || s == "已消耗" || s == "已损毁"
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

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if t := strings.TrimSpace(v); t != "" {
			return t
		}
	}
	return ""
}

func isSkillPrereqUnmet(ownerPower, prereq string) bool {
	op := strings.TrimSpace(ownerPower)
	pr := strings.TrimSpace(prereq)
	if op == "" || pr == "" {
		return false
	}
	for _, suffix := range []string{"境界", "境", "层", "期"} {
		if idx := strings.Index(pr, suffix); idx > 0 {
			realm := strings.TrimSpace(pr[:idx])
			if i := strings.LastIndexAny(realm, "，,、；;：:·｜| "); i >= 0 {
				realm = strings.TrimSpace(realm[i+1:])
			}
			if len([]rune(realm)) >= 2 && !strings.Contains(op, realm) {
				return true
			}
		}
	}
	return false
}
