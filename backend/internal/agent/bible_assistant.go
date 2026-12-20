package agent

import (
	"context"
	"fmt"
	"strings"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
)

type BibleBatchProgress struct {
	Batch        int    `json:"batch"`
	Created      int    `json:"created"`
	Updated      int    `json:"updated"`
	Deleted      int    `json:"deleted"`
	HasMore      bool   `json:"has_more"`
	ProgressNote string `json:"progress_note"`
}

type BibleAssistantCallbacks struct {
	OnStatus func(msg string, batch int)
	OnBatch  func(info BibleBatchProgress)
}

type bibleAssistantTurn struct {
	Reply            string            `json:"reply"`
	HasMore          bool              `json:"has_more"`
	ProgressNote     string            `json:"progress_note"`
	ContinuationHint string            `json:"continuation_hint"`
	Patch            *model.BiblePatch `json:"patch"`
}

type bibleSnapshot struct {
	Project    model.Project
	Rules      []model.WorldRule
	Characters []model.Character
	Items      []model.Item
	Skills     []model.Skill
	Timeline   []model.TimelineEvent
	Hooks      []model.PlotHook
}

const bibleAssistantSystemPrompt = `你是长篇小说「设定圣经 AI 助手（Bible Assistant）」，负责帮作者检索、校验、扩写、拆分、修改当前作品的结构化设定圣经，只输出严格 JSON（不要输出 markdown 解释之外的多余文本）。

## 你可以操作的数据表与字段
1. world_rules（世界观铁律）：id, category, title, content, priority(1=铁律,2=普通设定), tags([])
2. characters（人物档案）：id, name, aliases([]), role(protagonist|antagonist|supporting|minor), faction, personality, motivation, voice_style, status(alive|injured|missing|dead), location, power_level, knowledge, notes
3. items（物品/道具）：id, name, category, grade, description, owner_character_id(可填已有角色id或角色name), location, quantity(>=1), status(intact|consumed|destroyed|lost)
4. skills（技能/功法）：id, name, category, owner_character_id(可填已有角色id或角色name), description, prerequisites, cost_cooldown, proficiency
5. timeline_events（时间线）：id, story_time, sort_order, title, description, location, character_ids([角色id或name]), causal_parent_id
6. plot_hooks（伏笔账本）：id, title, premise, payoff_timing(immediate|near-term|mid-arc|slow-burn|endgame), status(seed|planted|advanced|resolved|superseded), planted_chapter, last_advanced_chapter, expected_payoff_chapter, resolved_chapter, related_entities([]), notes

## 严格执行规则
1. **纯问答/建议**：若用户只是提问或讨论、不要求改动设定，请把 "patch" 置为 null 或全部为空数组，直接在 "reply" 中回答。
2. **修改与删除**：修改（*_update）和删除（*_delete）**必须使用上下文中 [id=...] 给定的真实 id，并同时保留原 name/title**，禁止编造 id。修改人物境界请填在 power_level 字段；修改条目时只需填写需要修改的字段，未填写的字段后端会自动保留原值。
3. **禁止单批截断（大批量拆分协议）**：
   - 当作者要求一次性新增或拆分大量条目（例如把「七十二根魔神柱 x72」拆分为 72 个独立物品、或批量生成几十个角色/技能/伏笔）时，**单批 JSON 绝对不要超过 20 条新增条目**！
   - 第 1 批同时在 items_delete（或对应 *_delete）中填入原聚合条目的 id，并生成第 1 批 15~20 条独立条目；设置 "has_more": true、"progress_note" 说明当前进度（如 "已完成第 1~18 柱"）、"continuation_hint" 说明下一批应从第几项继续。
   - 后续每批继续输出 15~20 条，**严禁重复前面批次已经生成的名字**，直到全部完成才将 "has_more": false。
4. **内容质量**：每条拆分/扩写的新条目必须有各自独特的名称、定位、能力或外观/历史细节，不得敷衍复读；严格服从当前作品题材、基调与铁律。

## 唯一输出 JSON 格式
{
  "reply": "给作者的简明中文回复或本次变更摘要",
  "has_more": false,
  "progress_note": "",
  "continuation_hint": "",
  "patch": {
    "world_rules_create": [],
    "world_rules_update": [],
    "world_rules_delete": [],
    "characters_create": [],
    "characters_update": [],
    "characters_delete": [],
    "items_create": [],
    "items_update": [],
    "items_delete": [],
    "skills_create": [],
    "skills_update": [],
    "skills_delete": [],
    "timeline_create": [],
    "timeline_update": [],
    "timeline_delete": [],
    "hooks_create": [],
    "hooks_update": [],
    "hooks_delete": []
  }
}`

func (o *Orchestrator) RunBibleAssistant(
	ctx context.Context,
	projectID string,
	req model.BibleChatRequest,
	cb BibleAssistantCallbacks,
) (model.BibleChatResult, error) {
	if strings.TrimSpace(req.Message) == "" {
		return model.BibleChatResult{}, fmt.Errorf("消息不能为空")
	}

	snap, err := o.loadBibleSnapshot(ctx, projectID)
	if err != nil {
		return model.BibleChatResult{}, err
	}

	mentions := req.Mentions
	if len(mentions) == 0 {
		mentions = []model.BibleMention{{Scope: "global", Label: "全局"}}
	}

	contextText := buildBibleAssistantContext(snap, mentions)

	var baseMsgs []llm.Message
	history := req.History
	if len(history) > 8 {
		history = history[len(history)-8:]
	}
	for _, h := range history {
		role := h.Role
		if role != "user" && role != "assistant" {
			continue
		}
		if strings.TrimSpace(h.Content) == "" {
			continue
		}
		baseMsgs = append(baseMsgs, llm.Message{Role: role, Content: h.Content})
	}

	var mentionLabels []string
	for _, m := range mentions {
		if m.Label != "" {
			mentionLabels = append(mentionLabels, "@"+m.Label)
		} else {
			mentionLabels = append(mentionLabels, "@"+m.Scope)
		}
	}
	userTurnContent := fmt.Sprintf(
		"%s\n\n# 本轮引用范围\n%s\n\n# 作者指令\n%s",
		contextText,
		strings.Join(mentionLabels, "、"),
		strings.TrimSpace(req.Message),
	)
	msgs := append(baseMsgs, llm.Message{Role: "user", Content: userTurnContent})

	const maxBatches = 8
	var merged model.BiblePatch
	seen := newPatchDeduper()
	var replies []string
	batches := 0

	for batch := 1; batch <= maxBatches; batch++ {
		if cb.OnStatus != nil {
			if batch == 1 {
				cb.OnStatus("正在检索设定并规划修改...", batch)
			} else {
				cb.OnStatus(fmt.Sprintf("正在继续生成第 %d 批设定...", batch), batch)
			}
		}

		turn, err := o.completeBibleTurn(ctx, projectID, req.ProviderID, req.Model, msgs)
		if err != nil {
			if batches > 0 {
				// Return partial progress instead of discarding earlier completed batches if a later batch fails.
				replies = append(replies, fmt.Sprintf("第 %d 批生成中断（%v），已保留前 %d 批结果。", batch, err, batches))
				break
			}
			return model.BibleChatResult{}, err
		}
		batches = batch

		mergeBiblePatch(&merged, turn.Patch, seen)
		if r := strings.TrimSpace(turn.Reply); r != "" {
			replies = append(replies, r)
		}

		c, u, d := merged.Counts()
		if cb.OnBatch != nil {
			cb.OnBatch(BibleBatchProgress{
				Batch:        batch,
				Created:      c,
				Updated:      u,
				Deleted:      d,
				HasMore:      turn.HasMore && batch < maxBatches,
				ProgressNote: turn.ProgressNote,
			})
		}

		if !turn.HasMore || batch == maxBatches {
			if turn.HasMore && batch == maxBatches {
				replies = append(replies, fmt.Sprintf("已达到单轮最大批次数（%d 批），共汇总 +%d 新增 / ~%d 修改 / -%d 删除。", maxBatches, c, u, d))
			}
			break
		}

		hint := strings.TrimSpace(turn.ContinuationHint)
		if hint == "" {
			hint = "请继续生成下一批（每次不超过 18 条），不要重复前面批次已经生成过的名称。"
		}
		createdSummary := summarizeCreatedNames(seen)
		msgs = append(msgs,
			llm.Message{
				Role:    "assistant",
				Content: fmt.Sprintf("已完成第 %d 批（%s）。累计：+%d 新增 / ~%d 修改 / -%d 删除。已生成条目（禁止重复）：%s", batch, turn.ProgressNote, c, u, d, createdSummary),
			},
			llm.Message{
				Role:    "user",
				Content: fmt.Sprintf("继续下一批：%s\n要求：原待删条目已在第1批列入删除，无需重复删除；每批最多 18 条新增；全部完成后设置 has_more=false。", hint),
			},
		)
	}

	finalReply := strings.Join(replies, "\n\n")
	if batches > 1 {
		c, u, d := merged.Counts()
		last := replies[len(replies)-1]
		finalReply = fmt.Sprintf("已分 %d 批生成完成（共 +%d 新增 / ~%d 修改 / -%d 删除）。\n\n%s", batches, c, u, d, last)
	}
	if strings.TrimSpace(finalReply) == "" {
		finalReply = "已生成设定变更方案，请在下方确认并应用。"
	}

	var patchPtr *model.BiblePatch
	if !merged.IsEmpty() {
		normalizeBiblePatchIDs(&merged, snap, mentions)
		patchPtr = &merged
	}

	return model.BibleChatResult{
		Reply:   finalReply,
		Patch:   patchPtr,
		Batches: batches,
	}, nil
}

func (o *Orchestrator) completeBibleTurn(ctx context.Context, projectID, providerID, modelName string, msgs []llm.Message) (bibleAssistantTurn, error) {
	res, err := o.router.CompleteRoleWithOverride(ctx, projectID, "", "architect", providerID, modelName, bibleAssistantSystemPrompt, msgs, true)
	if err == nil {
		if turn, perr := ExtractJSON[bibleAssistantTurn](res.Content); perr == nil {
			return turn, nil
		}
	}

	// Retry once with compact batching reminder if JSON parse failed or output truncated.
	retryMsgs := append([]llm.Message{}, msgs...)
	retryMsgs = append(retryMsgs, llm.Message{
		Role:    "user",
		Content: "上一轮输出未能解析为完整 JSON（可能因单批条数过多触发长度截断）。请严格只输出合法 JSON 对象，且单批新增条目不超过 10 条，必要时将 has_more 设为 true 分批返回。",
	})
	res2, err2 := o.router.CompleteRoleWithOverride(ctx, projectID, "", "architect", providerID, modelName, bibleAssistantSystemPrompt, retryMsgs, true)
	if err2 != nil {
		if err != nil {
			return bibleAssistantTurn{}, err
		}
		return bibleAssistantTurn{}, err2
	}
	turn2, perr2 := ExtractJSON[bibleAssistantTurn](res2.Content)
	if perr2 != nil {
		return bibleAssistantTurn{}, fmt.Errorf("设定助手返回格式解析失败: %w", perr2)
	}
	return turn2, nil
}

func (o *Orchestrator) loadBibleSnapshot(ctx context.Context, projectID string) (bibleSnapshot, error) {
	proj, err := o.store.GetProject(ctx, projectID)
	if err != nil {
		return bibleSnapshot{}, err
	}
	rules, err := o.store.ListWorldRules(ctx, projectID)
	if err != nil {
		return bibleSnapshot{}, err
	}
	chars, err := o.store.ListCharacters(ctx, projectID)
	if err != nil {
		return bibleSnapshot{}, err
	}
	items, err := o.store.ListItems(ctx, projectID)
	if err != nil {
		return bibleSnapshot{}, err
	}
	skills, err := o.store.ListSkills(ctx, projectID)
	if err != nil {
		return bibleSnapshot{}, err
	}
	timeline, err := o.store.ListTimelineEvents(ctx, projectID)
	if err != nil {
		return bibleSnapshot{}, err
	}
	hooks, err := o.store.ListPlotHooks(ctx, projectID)
	if err != nil {
		return bibleSnapshot{}, err
	}
	return bibleSnapshot{
		Project:    proj,
		Rules:      rules,
		Characters: chars,
		Items:      items,
		Skills:     skills,
		Timeline:   timeline,
		Hooks:      hooks,
	}, nil
}

func buildBibleAssistantContext(snap bibleSnapshot, mentions []model.BibleMention) string {
	var b strings.Builder
	p := snap.Project
	fmt.Fprintf(&b, "# 当前作品\n- 书名：%s\n- 题材：%s\n- 基调：%s\n- 视角：%s\n- 作品禁忌：%s\n- 简介：%s\n",
		p.Title, p.Genre, p.Tone, p.POV, p.Prohibitions, compactSnippet(p.Brief, 220))

	charNameByID := make(map[string]string, len(snap.Characters))
	if len(snap.Characters) > 0 {
		b.WriteString("\n## 人物ID速查表\n")
		for _, c := range snap.Characters {
			charNameByID[c.ID] = c.Name
			fmt.Fprintf(&b, "- [id=%s] %s | %s | 境界:%s | 势力:%s\n", c.ID, c.Name, c.Role, c.PowerLevel, c.Faction)
		}
	}

	hasGlobal := false
	scopes := map[string]bool{}
	specificIDs := map[string]bool{}
	for _, m := range mentions {
		if m.Scope == "" || m.Scope == "global" {
			hasGlobal = true
		} else {
			scopes[m.Scope] = true
			if m.EntityID != "" {
				specificIDs[m.EntityID] = true
			}
		}
	}

	// Highlight any specific @ entity targets first with complete fields.
	if len(specificIDs) > 0 {
		b.WriteString("\n# 重点 @ 指定修改目标（完整详情）\n")
		for _, r := range snap.Rules {
			if specificIDs[r.ID] {
				fmt.Fprintf(&b, "- [铁律][id=%s] category=%q title=%q priority=%d tags=%v content=%q\n",
					r.ID, r.Category, r.Title, r.Priority, r.Tags, r.Content)
			}
		}
		for _, c := range snap.Characters {
			if specificIDs[c.ID] {
				fmt.Fprintf(&b, "- [人物][id=%s] name=%q aliases=%v role=%q faction=%q status=%q location=%q power_level=%q personality=%q motivation=%q voice_style=%q knowledge=%q notes=%q\n",
					c.ID, c.Name, c.Aliases, c.Role, c.Faction, c.Status, c.Location, c.PowerLevel, c.Personality, c.Motivation, c.VoiceStyle, c.Knowledge, c.Notes)
			}
		}
		for _, it := range snap.Items {
			if specificIDs[it.ID] {
				owner := charNameByID[it.OwnerCharacterID]
				if owner == "" {
					owner = it.OwnerCharacterID
				}
				fmt.Fprintf(&b, "- [物品][id=%s] name=%q category=%q grade=%q quantity=%d status=%q owner=%q location=%q description=%q\n",
					it.ID, it.Name, it.Category, it.Grade, it.Quantity, it.Status, owner, it.Location, it.Description)
			}
		}
		for _, sk := range snap.Skills {
			if specificIDs[sk.ID] {
				owner := charNameByID[sk.OwnerCharacterID]
				if owner == "" {
					owner = sk.OwnerCharacterID
				}
				fmt.Fprintf(&b, "- [技能][id=%s] name=%q category=%q owner=%q proficiency=%q prerequisites=%q cost_cooldown=%q description=%q\n",
					sk.ID, sk.Name, sk.Category, owner, sk.Proficiency, sk.Prerequisites, sk.CostCooldown, sk.Description)
			}
		}
		for _, ev := range snap.Timeline {
			if specificIDs[ev.ID] {
				fmt.Fprintf(&b, "- [时间线][id=%s] story_time=%q sort_order=%d title=%q location=%q description=%q\n",
					ev.ID, ev.StoryTime, ev.SortOrder, ev.Title, ev.Location, ev.Description)
			}
		}
		for _, hk := range snap.Hooks {
			if specificIDs[hk.ID] {
				fmt.Fprintf(&b, "- [伏笔][id=%s] title=%q status=%q payoff_timing=%q planted=%d expected_payoff=%d premise=%q notes=%q\n",
					hk.ID, hk.Title, hk.Status, hk.PayoffTiming, hk.PlantedChapter, hk.ExpectedPayoffChapter, hk.Premise, hk.Notes)
			}
		}
	}

	includeCat := func(cat string) bool {
		return hasGlobal || scopes[cat]
	}
	fullDetail := func(cat string, count int) bool {
		if scopes[cat] {
			// Category explicitly mentioned: include full detail unless huge
			return count <= 80
		}
		return count <= 40
	}

	if includeCat("rules") {
		fmt.Fprintf(&b, "\n# 世界观铁律 (%d 条)\n", len(snap.Rules))
		descLimit := 90
		if fullDetail("rules", len(snap.Rules)) {
			descLimit = 400
		}
		for _, r := range snap.Rules {
			fmt.Fprintf(&b, "- [%s] (p%d/%s) %s：%s\n", r.ID, r.Priority, r.Category, r.Title, compactSnippet(r.Content, descLimit))
		}
	}

	if includeCat("characters") {
		fmt.Fprintf(&b, "\n# 人物档案 (%d 条)\n", len(snap.Characters))
		full := fullDetail("characters", len(snap.Characters))
		for _, c := range snap.Characters {
			if full {
				fmt.Fprintf(&b, "- [%s] %s | %s | 势力:%s | 境界:%s | 状态:%s | 地点:%s | 性格:%s | 动机:%s\n",
					c.ID, c.Name, c.Role, c.Faction, c.PowerLevel, c.Status, c.Location,
					compactSnippet(c.Personality, 80), compactSnippet(c.Motivation, 80))
			} else {
				fmt.Fprintf(&b, "- [%s] %s (%s/%s/%s)\n", c.ID, c.Name, c.Role, c.Faction, c.Status)
			}
		}
	}

	if includeCat("items") {
		fmt.Fprintf(&b, "\n# 物品副本 (%d 条)\n", len(snap.Items))
		descLimit := 80
		if fullDetail("items", len(snap.Items)) {
			descLimit = 220
		}
		for _, it := range snap.Items {
			owner := charNameByID[it.OwnerCharacterID]
			if owner == "" {
				owner = it.OwnerCharacterID
			}
			fmt.Fprintf(&b, "- [%s] %s | %s/%s | x%d | %s | 归属:%s | 地点:%s | %s\n",
				it.ID, it.Name, it.Grade, it.Category, it.Quantity, it.Status, owner, it.Location,
				compactSnippet(it.Description, descLimit))
		}
	}

	if includeCat("skills") {
		fmt.Fprintf(&b, "\n# 技能/功法 (%d 条)\n", len(snap.Skills))
		descLimit := 80
		if fullDetail("skills", len(snap.Skills)) {
			descLimit = 220
		}
		for _, sk := range snap.Skills {
			owner := charNameByID[sk.OwnerCharacterID]
			if owner == "" {
				owner = sk.OwnerCharacterID
			}
			fmt.Fprintf(&b, "- [%s] %s | %s | 归属:%s | 熟练度:%s | 前置:%s | 代价:%s | %s\n",
				sk.ID, sk.Name, sk.Category, owner, sk.Proficiency, sk.Prerequisites, sk.CostCooldown,
				compactSnippet(sk.Description, descLimit))
		}
	}

	if includeCat("timeline") {
		fmt.Fprintf(&b, "\n# 时间线 (%d 条)\n", len(snap.Timeline))
		descLimit := 80
		if fullDetail("timeline", len(snap.Timeline)) {
			descLimit = 220
		}
		for _, ev := range snap.Timeline {
			fmt.Fprintf(&b, "- [%s] #%d %s | %s | 地点:%s | %s\n",
				ev.ID, ev.SortOrder, ev.StoryTime, ev.Title, ev.Location,
				compactSnippet(ev.Description, descLimit))
		}
	}

	if includeCat("hooks") {
		fmt.Fprintf(&b, "\n# 伏笔账本 (%d 条)\n", len(snap.Hooks))
		descLimit := 80
		if fullDetail("hooks", len(snap.Hooks)) {
			descLimit = 220
		}
		for _, hk := range snap.Hooks {
			fmt.Fprintf(&b, "- [%s] %s | 状态:%s | 兑现:%s(Ch%d) | %s\n",
				hk.ID, hk.Title, hk.Status, hk.PayoffTiming, hk.ExpectedPayoffChapter,
				compactSnippet(hk.Premise, descLimit))
		}
	}

	return b.String()
}

func compactSnippet(s string, max int) string {
	cleaned := strings.TrimSpace(strings.ReplaceAll(s, "\n", " "))
	if len([]rune(cleaned)) <= max {
		return cleaned
	}
	return truncateRunes(cleaned, max) + "..."
}

type patchDeduper struct {
	createdNames map[string]map[string]bool
	createdList  map[string][]string
	deletedIDs   map[string]map[string]bool
}

func newPatchDeduper() *patchDeduper {
	return &patchDeduper{
		createdNames: map[string]map[string]bool{
			"rules": {}, "characters": {}, "items": {}, "skills": {}, "timeline": {}, "hooks": {},
		},
		createdList: map[string][]string{},
		deletedIDs: map[string]map[string]bool{
			"rules": {}, "characters": {}, "items": {}, "skills": {}, "timeline": {}, "hooks": {},
		},
	}
}

func mergeBiblePatch(dst *model.BiblePatch, src *model.BiblePatch, seen *patchDeduper) {
	if src == nil {
		return
	}

	for _, r := range src.WorldRulesCreate {
		key := strings.TrimSpace(r.Title)
		if key != "" && seen.createdNames["rules"][key] {
			continue
		}
		if key != "" {
			seen.createdNames["rules"][key] = true
			seen.createdList["rules"] = append(seen.createdList["rules"], key)
		}
		dst.WorldRulesCreate = append(dst.WorldRulesCreate, r)
	}
	dst.WorldRulesUpdate = append(dst.WorldRulesUpdate, src.WorldRulesUpdate...)
	for _, id := range src.WorldRulesDelete {
		if id != "" && !seen.deletedIDs["rules"][id] {
			seen.deletedIDs["rules"][id] = true
			dst.WorldRulesDelete = append(dst.WorldRulesDelete, id)
		}
	}

	for _, c := range src.CharactersCreate {
		key := strings.TrimSpace(c.Name)
		if key != "" && seen.createdNames["characters"][key] {
			continue
		}
		if key != "" {
			seen.createdNames["characters"][key] = true
			seen.createdList["characters"] = append(seen.createdList["characters"], key)
		}
		dst.CharactersCreate = append(dst.CharactersCreate, c)
	}
	dst.CharactersUpdate = append(dst.CharactersUpdate, src.CharactersUpdate...)
	for _, id := range src.CharactersDelete {
		if id != "" && !seen.deletedIDs["characters"][id] {
			seen.deletedIDs["characters"][id] = true
			dst.CharactersDelete = append(dst.CharactersDelete, id)
		}
	}

	for _, it := range src.ItemsCreate {
		key := strings.TrimSpace(it.Name)
		if key != "" && seen.createdNames["items"][key] {
			continue
		}
		if key != "" {
			seen.createdNames["items"][key] = true
			seen.createdList["items"] = append(seen.createdList["items"], key)
		}
		dst.ItemsCreate = append(dst.ItemsCreate, it)
	}
	dst.ItemsUpdate = append(dst.ItemsUpdate, src.ItemsUpdate...)
	for _, id := range src.ItemsDelete {
		if id != "" && !seen.deletedIDs["items"][id] {
			seen.deletedIDs["items"][id] = true
			dst.ItemsDelete = append(dst.ItemsDelete, id)
		}
	}

	for _, sk := range src.SkillsCreate {
		key := strings.TrimSpace(sk.Name)
		if key != "" && seen.createdNames["skills"][key] {
			continue
		}
		if key != "" {
			seen.createdNames["skills"][key] = true
			seen.createdList["skills"] = append(seen.createdList["skills"], key)
		}
		dst.SkillsCreate = append(dst.SkillsCreate, sk)
	}
	dst.SkillsUpdate = append(dst.SkillsUpdate, src.SkillsUpdate...)
	for _, id := range src.SkillsDelete {
		if id != "" && !seen.deletedIDs["skills"][id] {
			seen.deletedIDs["skills"][id] = true
			dst.SkillsDelete = append(dst.SkillsDelete, id)
		}
	}

	for _, ev := range src.TimelineCreate {
		key := strings.TrimSpace(ev.Title)
		if key != "" && seen.createdNames["timeline"][key] {
			continue
		}
		if key != "" {
			seen.createdNames["timeline"][key] = true
			seen.createdList["timeline"] = append(seen.createdList["timeline"], key)
		}
		dst.TimelineCreate = append(dst.TimelineCreate, ev)
	}
	dst.TimelineUpdate = append(dst.TimelineUpdate, src.TimelineUpdate...)
	for _, id := range src.TimelineDelete {
		if id != "" && !seen.deletedIDs["timeline"][id] {
			seen.deletedIDs["timeline"][id] = true
			dst.TimelineDelete = append(dst.TimelineDelete, id)
		}
	}

	for _, hk := range src.HooksCreate {
		key := strings.TrimSpace(hk.Title)
		if key != "" && seen.createdNames["hooks"][key] {
			continue
		}
		if key != "" {
			seen.createdNames["hooks"][key] = true
			seen.createdList["hooks"] = append(seen.createdList["hooks"], key)
		}
		dst.HooksCreate = append(dst.HooksCreate, hk)
	}
	dst.HooksUpdate = append(dst.HooksUpdate, src.HooksUpdate...)
	for _, id := range src.HooksDelete {
		if id != "" && !seen.deletedIDs["hooks"][id] {
			seen.deletedIDs["hooks"][id] = true
			dst.HooksDelete = append(dst.HooksDelete, id)
		}
	}
}

func summarizeCreatedNames(seen *patchDeduper) string {
	var parts []string
	for _, k := range []string{"items", "characters", "skills", "rules", "timeline", "hooks"} {
		names := seen.createdList[k]
		if len(names) == 0 {
			continue
		}
		if len(names) > 25 {
			parts = append(parts, fmt.Sprintf("%s(共%d项，含:%s 等)", k, len(names), strings.Join(names[len(names)-10:], "、")))
		} else {
			parts = append(parts, fmt.Sprintf("%s(%s)", k, strings.Join(names, "、")))
		}
	}
	if len(parts) == 0 {
		return "无"
	}
	return strings.Join(parts, "; ")
}

func normalizeBiblePatchIDs(p *model.BiblePatch, snap bibleSnapshot, mentions []model.BibleMention) {
	if p == nil {
		return
	}
	stripName := func(s string) string {
		s = strings.TrimSpace(s)
		for _, sep := range []string{"（", "(", "|", "·"} {
			if idx := strings.Index(s, sep); idx > 0 {
				s = strings.TrimSpace(s[:idx])
			}
		}
		return s
	}
	singleMentionID := func(scope string) string {
		var ids []string
		for _, m := range mentions {
			if m.Scope == scope && m.EntityID != "" {
				ids = append(ids, m.EntityID)
			}
		}
		if len(ids) == 1 {
			return ids[0]
		}
		return ""
	}

	charIDs := map[string]bool{}
	charNames := map[string]string{}
	for _, c := range snap.Characters {
		charIDs[c.ID] = true
		if k := strings.TrimSpace(c.Name); k != "" {
			charNames[k] = c.ID
		}
		if nk := stripName(c.Name); nk != "" && charNames[nk] == "" {
			charNames[nk] = c.ID
		}
		for _, al := range c.Aliases {
			if k := strings.TrimSpace(al); k != "" && charNames[k] == "" {
				charNames[k] = c.ID
			}
		}
	}
	onlyCharMention := singleMentionID("characters")
	for i := range p.CharactersUpdate {
		u := &p.CharactersUpdate[i]
		if u.ID != "" && charIDs[u.ID] {
			continue
		}
		matched := ""
		for _, cand := range []string{u.Name, u.ID} {
			if k := strings.TrimSpace(cand); k != "" && charNames[k] != "" {
				matched = charNames[k]
				break
			}
			if nk := stripName(cand); nk != "" && charNames[nk] != "" {
				matched = charNames[nk]
				break
			}
		}
		if matched == "" && len(p.CharactersUpdate) == 1 && onlyCharMention != "" {
			matched = onlyCharMention
		}
		if matched != "" {
			u.ID = matched
		}
	}

	resolveSlice := func(scope string, curID, label string, pairs [][2]string, totalUpdates int) string {
		valid := map[string]bool{}
		byName := map[string]string{}
		for _, kv := range pairs {
			valid[kv[0]] = true
			if k := strings.TrimSpace(kv[1]); k != "" {
				byName[k] = kv[0]
			}
			if nk := stripName(kv[1]); nk != "" && byName[nk] == "" {
				byName[nk] = kv[0]
			}
		}
		if curID != "" && valid[curID] {
			return curID
		}
		for _, cand := range []string{label, curID} {
			if k := strings.TrimSpace(cand); k != "" && byName[k] != "" {
				return byName[k]
			}
			if nk := stripName(cand); nk != "" && byName[nk] != "" {
				return byName[nk]
			}
		}
		if totalUpdates == 1 {
			if only := singleMentionID(scope); only != "" {
				return only
			}
		}
		return curID
	}

	rulePairs := make([][2]string, 0, len(snap.Rules))
	for _, r := range snap.Rules {
		rulePairs = append(rulePairs, [2]string{r.ID, r.Title})
	}
	for i := range p.WorldRulesUpdate {
		p.WorldRulesUpdate[i].ID = resolveSlice("rules", p.WorldRulesUpdate[i].ID, p.WorldRulesUpdate[i].Title, rulePairs, len(p.WorldRulesUpdate))
	}

	itemPairs := make([][2]string, 0, len(snap.Items))
	for _, it := range snap.Items {
		itemPairs = append(itemPairs, [2]string{it.ID, it.Name})
	}
	for i := range p.ItemsUpdate {
		p.ItemsUpdate[i].ID = resolveSlice("items", p.ItemsUpdate[i].ID, p.ItemsUpdate[i].Name, itemPairs, len(p.ItemsUpdate))
	}

	skillPairs := make([][2]string, 0, len(snap.Skills))
	for _, sk := range snap.Skills {
		skillPairs = append(skillPairs, [2]string{sk.ID, sk.Name})
	}
	for i := range p.SkillsUpdate {
		p.SkillsUpdate[i].ID = resolveSlice("skills", p.SkillsUpdate[i].ID, p.SkillsUpdate[i].Name, skillPairs, len(p.SkillsUpdate))
	}

	tlPairs := make([][2]string, 0, len(snap.Timeline))
	for _, ev := range snap.Timeline {
		tlPairs = append(tlPairs, [2]string{ev.ID, ev.Title})
	}
	for i := range p.TimelineUpdate {
		p.TimelineUpdate[i].ID = resolveSlice("timeline", p.TimelineUpdate[i].ID, p.TimelineUpdate[i].Title, tlPairs, len(p.TimelineUpdate))
	}

	hkPairs := make([][2]string, 0, len(snap.Hooks))
	for _, hk := range snap.Hooks {
		hkPairs = append(hkPairs, [2]string{hk.ID, hk.Title})
	}
	for i := range p.HooksUpdate {
		p.HooksUpdate[i].ID = resolveSlice("hooks", p.HooksUpdate[i].ID, p.HooksUpdate[i].Title, hkPairs, len(p.HooksUpdate))
	}
}
