package agent

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
	"storyforge/backend/internal/store"
)

func (o *Orchestrator) RunRelationMiner(ctx context.Context, projectID string) ([]model.EntityRelation, error) {
	graph, err := o.store.GetTopologyGraph(ctx, projectID)
	if err != nil {
		return nil, err
	}
	if len(graph.Nodes) < 2 {
		return []model.EntityRelation{}, nil
	}

	var b strings.Builder
	b.WriteString("# 现有节点清单\n")
	for _, n := range graph.Nodes {
		fmt.Fprintf(&b, "- id=%s | type=%s | label=%s | desc=%s\n", n.ID, n.Type, n.Label, n.Subtitle)
	}
	if len(graph.Edges) > 0 {
		b.WriteString("\n# 已有关系（避免重复）\n")
		for _, e := range graph.Edges {
			fmt.Fprintf(&b, "- %s -> %s [%s]\n", e.SourceID, e.TargetID, e.Label)
		}
	}

	res, err := o.router.CompleteRole(ctx, projectID, "", "architect", prompt.BuildRelationMinePrompt(), []llm.Message{
		{Role: "user", Content: b.String()},
	}, true)
	if err != nil {
		return nil, err
	}

	parsed, err := ExtractJSON[struct {
		Relations []model.EntityRelation `json:"relations"`
	}](res.Content)
	if err != nil {
		return nil, fmt.Errorf("relation miner parse failed: %w", err)
	}

	nodeType := map[string]string{}
	for _, n := range graph.Nodes {
		nodeType[n.ID] = n.Type
	}
	valid := make([]model.EntityRelation, 0, len(parsed.Relations))
	for _, r := range parsed.Relations {
		st, ok1 := nodeType[r.SourceID]
		tt, ok2 := nodeType[r.TargetID]
		if !ok1 || !ok2 || r.SourceID == r.TargetID || strings.TrimSpace(r.Label) == "" {
			continue
		}
		r.ProjectID = projectID
		r.SourceType = st
		r.TargetType = tt
		valid = append(valid, r)
	}
	if err := o.store.ApplyRelations(ctx, projectID, valid); err != nil {
		return nil, err
	}
	return o.store.ListRelations(ctx, projectID)
}

type WalkTurnRequest struct {
	Input        string `json:"input"`
	DirectorNote string `json:"director_note"`
	Intensity    string `json:"intensity"`
	RuleMode     string `json:"rule_mode"`
}

type WalkComposeRequest struct {
	ChapterID    string `json:"chapter_id"`
	ChapterTitle string `json:"chapter_title"`
	CreateNew    bool   `json:"create_new"`
	TargetWords  int    `json:"target_words"`
	POV          string `json:"pov"`
	Instruction  string `json:"instruction"`
}

type walkStateDelta struct {
	OOCDelta     int    `json:"ooc_delta"`
	OOCReason    string `json:"ooc_reason"`
	NPCAwakening string `json:"npc_awakening"`
	NPCName      string `json:"npc_name"`
	ItemEvents   []struct {
		Name  string `json:"name"`
		Delta int    `json:"delta"`
	} `json:"item_events"`
	QuestEvents []struct {
		Title  string `json:"title"`
		Status string `json:"status"`
		Note   string `json:"note"`
	} `json:"quest_events"`
}

func stripWalkMetaBlocks(text string) string {
	sIdx := strings.Index(text, "---STATE---")
	aIdx := strings.Index(text, "---ACTIONS---")
	cut := -1
	if sIdx >= 0 && aIdx >= 0 {
		cut = min(sIdx, aIdx)
	} else if sIdx >= 0 {
		cut = sIdx
	} else if aIdx >= 0 {
		cut = aIdx
	}
	if cut >= 0 {
		return strings.TrimSpace(text[:cut])
	}
	return strings.TrimSpace(text)
}

func parseWalkStateBlock(raw string) *walkStateDelta {
	sIdx := strings.Index(raw, "---STATE---")
	if sIdx < 0 {
		return nil
	}
	tail := raw[sIdx+len("---STATE---"):]
	if aIdx := strings.Index(tail, "---ACTIONS---"); aIdx >= 0 {
		tail = tail[:aIdx]
	}
	d, err := ExtractJSON[walkStateDelta](tail)
	if err != nil {
		return nil
	}
	return &d
}

func (o *Orchestrator) RunWalkTurnStream(ctx context.Context, sessionID, userInput string, onDelta func(string) error) (model.WalkSession, error) {
	return o.RunWalkTurnStreamWithCallbacks(ctx, sessionID, WalkTurnRequest{Input: userInput}, llm.StreamCallbacks{OnDelta: onDelta})
}

func (o *Orchestrator) RunWalkTurnStreamWithCallbacks(ctx context.Context, sessionID string, req WalkTurnRequest, cb llm.StreamCallbacks) (model.WalkSession, error) {
	ws, err := o.store.GetWalkSession(ctx, sessionID)
	if err != nil {
		return ws, err
	}
	if req.RuleMode == "free" || req.RuleMode == "strict_ooc" {
		ws.RuleMode = req.RuleMode
	}
	if ws.RuleMode != "free" {
		ws.RuleMode = "strict_ooc"
	}

	worldCtx, err := prompt.BuildWalkWorldContext(ctx, o.store, ws.ProjectID, ws.ChapterID)
	if err != nil {
		return ws, err
	}
	snap, _ := o.store.BuildWalkContextSnapshot(ctx, ws.ProjectID, ws.ChapterID, ws.Persona, ws.ID)
	snapshotText := prompt.FormatWalkSnapshotForLLM(snap)

	anchorTitle := ws.Title
	if ws.AnchorTimelineID != "" {
		events, _ := o.store.ListTimelineEvents(ctx, ws.ProjectID)
		for _, ev := range events {
			if ev.ID == ws.AnchorTimelineID {
				anchorTitle = fmt.Sprintf("[%s] %s（%s）", ev.StoryTime, ev.Title, ev.Description)
				break
			}
		}
	}

	sysPrompt := prompt.BuildWalkSystemPrompt(ws.Mode, ws.RuleMode, ws.Persona, anchorTitle, req.Intensity, snapshotText) + "\n\n" + worldCtx

	msgs := make([]llm.Message, 0, len(ws.Messages)+1)
	for _, m := range ws.Messages {
		content := m.Content
		if m.Role == "assistant" {
			content = stripWalkMetaBlocks(content)
		}
		msgs = append(msgs, llm.Message{Role: m.Role, Content: content})
	}
	userText := strings.TrimSpace(req.Input)
	if userText == "" {
		if ws.Mode == "interview" {
			userText = "请作为责编开启本轮采风，结合现有设定帮我敲定最关键的缺口细节。"
		} else if ws.Mode == "timeline" {
			userText = "请推演如果这个节点发生偏离或改写，会引发哪些连锁变化？"
		} else {
			userText = "我已进入当前场景，请描摹此刻环境与身边人物动向。"
		}
	}

	llmUserText := userText
	if ws.Mode != "interview" {
		if ws.RuleMode == "free" {
			llmUserText = fmt.Sprintf(
				"【本轮玩家明确行动（自由强执模式：首句正面承接动作并落地现场后果，严禁复读上一幕或代写妥协）】\n代入角色：%s\n玩家指令：%s",
				ws.Persona, userText,
			)
		} else {
			llmUserText = fmt.Sprintf(
				"【本轮玩家明确行动（穿书严格人设+现实账本核验模式：核对性格与当前可用物品，违背则判 ooc_delta:+1 并触发 NPC 自主偏离；巧妙圆场则判 -1）】\n代入角色：%s\n当前OOC：%d/%d\n玩家指令：%s",
				ws.Persona, ws.State.OOCCount, ws.State.MaxOOC, userText,
			)
		}
	}
	storedUserText := userText
	if note := strings.TrimSpace(req.DirectorNote); note != "" {
		llmUserText += "\n[幕后导演指令（仅指导本轮场景与NPC动向，不要在正文中复述指令）]：" + note
		storedUserText += "\n[导演指令] " + note
	}
	msgs = append(msgs, llm.Message{Role: "user", Content: llmUserText})

	// Use writer route (temp ~0.75) for vivid reactive roleplay/timeline, planner for interview
	roleRoute := "writer"
	if ws.Mode == "interview" {
		roleRoute = "planner"
	}
	res, err := o.router.StreamRoleWithCallbacks(ctx, ws.ProjectID, ws.ChapterID, roleRoute, sysPrompt, msgs, cb)
	if err != nil {
		return ws, err
	}

	now := store.NowISO()
	turnNum := (len(ws.Messages) / 2) + 1
	ws.Messages = append(ws.Messages,
		model.WalkMessage{Role: "user", Content: storedUserText, CreatedAt: now},
		model.WalkMessage{Role: "assistant", Content: strings.TrimSpace(res.Content), CreatedAt: store.NowISO()},
	)

	if delta := parseWalkStateBlock(res.Content); delta != nil {
		st := store.NormalizeWalkState(ws.State)
		if ws.RuleMode == "strict_ooc" && delta.OOCDelta != 0 {
			step := delta.OOCDelta
			if step > 1 {
				step = 1
			} else if step < -1 {
				step = -1
			}
			prevCount := st.OOCCount
			nextCount := prevCount + step
			if nextCount < 0 {
				nextCount = 0
			} else if nextCount > st.MaxOOC {
				nextCount = st.MaxOOC
			}
			st.OOCCount = nextCount
			st.OOCLogs = append(st.OOCLogs, model.WalkOOCLogEntry{
				Turn:        turnNum,
				Delta:       nextCount - prevCount,
				Reason:      strings.TrimSpace(delta.OOCReason),
				NPCReaction: strings.TrimSpace(delta.NPCAwakening),
				CreatedAt:   now,
			})
		}
		if strings.TrimSpace(delta.NPCAwakening) != "" {
			npc := strings.TrimSpace(delta.NPCName)
			if npc == "" {
				npc = "在场角色"
			}
			st.NPCAwakenings = append(st.NPCAwakenings, model.WalkNPCAwakening{
				Name:   npc,
				Status: "shifted",
				Note:   strings.TrimSpace(delta.NPCAwakening),
			})
		}
		for _, ie := range delta.ItemEvents {
			nm := strings.TrimSpace(ie.Name)
			if nm != "" && ie.Delta != 0 {
				st.ItemDeltas[nm] += ie.Delta
			}
		}
		for _, qe := range delta.QuestEvents {
			t := strings.TrimSpace(qe.Title)
			sv := strings.TrimSpace(qe.Status)
			if t != "" && (sv == "active" || sv == "harder" || sv == "failed" || sv == "completed") {
				st.QuestOverrides[t] = model.WalkQuestOverride{
					Title:  t,
					Status: sv,
					Note:   strings.TrimSpace(qe.Note),
				}
			}
		}
		ws.State = store.NormalizeWalkState(st)
	}

	return o.store.UpdateWalkSession(ctx, ws)
}

func (o *Orchestrator) RewindWalkSession(ctx context.Context, sessionID string) (model.WalkSession, error) {
	ws, err := o.store.GetWalkSession(ctx, sessionID)
	if err != nil {
		return ws, err
	}
	n := len(ws.Messages)
	if n == 0 {
		return ws, nil
	}
	poppedTurn := (n + 1) / 2
	if n >= 2 && ws.Messages[n-1].Role == "assistant" && ws.Messages[n-2].Role == "user" {
		ws.Messages = ws.Messages[:n-2]
	} else {
		ws.Messages = ws.Messages[:n-1]
	}
	st := store.NormalizeWalkState(ws.State)
	keptLogs := make([]model.WalkOOCLogEntry, 0, len(st.OOCLogs))
	newCount := 0
	for _, lg := range st.OOCLogs {
		if lg.Turn >= poppedTurn {
			continue
		}
		keptLogs = append(keptLogs, lg)
		newCount += lg.Delta
	}
	if newCount < 0 {
		newCount = 0
	}
	if newCount > st.MaxOOC {
		newCount = st.MaxOOC
	}
	st.OOCLogs = keptLogs
	st.OOCCount = newCount
	ws.State = store.NormalizeWalkState(st)
	return o.store.UpdateWalkSession(ctx, ws)
}

func (o *Orchestrator) RunWalkComposeStreamWithCallbacks(ctx context.Context, sessionID string, req WalkComposeRequest, cb llm.StreamCallbacks) (model.Chapter, error) {
	ws, err := o.store.GetWalkSession(ctx, sessionID)
	if err != nil {
		return model.Chapter{}, err
	}
	if len(ws.Messages) == 0 {
		return model.Chapter{}, fmt.Errorf("对话记录为空，请先进行至少一轮沉浸推演再生成成片")
	}
	proj, err := o.store.GetProject(ctx, ws.ProjectID)
	if err != nil {
		return model.Chapter{}, err
	}
	targetChapterID := strings.TrimSpace(req.ChapterID)
	if req.CreateNew {
		targetChapterID = ""
	} else if targetChapterID == "" {
		targetChapterID = ws.ChapterID
	}
	if targetChapterID != "" {
		if _, gerr := o.store.GetChapter(ctx, targetChapterID); errors.Is(gerr, store.ErrNotFound) {
			targetChapterID = ""
		}
	}
	worldCtx, err := prompt.BuildWalkWorldContext(ctx, o.store, ws.ProjectID, targetChapterID)
	if err != nil {
		return model.Chapter{}, err
	}

	var script strings.Builder
	fmt.Fprintf(&script, "# 权威设定与世界档案\n%s\n", worldCtx)
	if ws.Harvest != nil && strings.TrimSpace(ws.Harvest.ChapterMemo) != "" {
		fmt.Fprintf(&script, "\n# 已提炼章节执行单 (Memo)\n%s\n", ws.Harvest.ChapterMemo)
	}
	script.WriteString("\n# 本场入戏推演完整实录\n")
	for idx, m := range ws.Messages {
		roleLabel := "作者行动/导演指令"
		text := strings.TrimSpace(m.Content)
		if m.Role == "assistant" {
			roleLabel = fmt.Sprintf("第%d幕场景演绎", (idx/2)+1)
			text = stripWalkMetaBlocks(text)
		}
		fmt.Fprintf(&script, "【%s】\n%s\n\n", roleLabel, text)
	}
	if extra := strings.TrimSpace(req.Instruction); extra != "" {
		fmt.Fprintf(&script, "# 作者成片附加要求\n%s\n", extra)
	}
	script.WriteString("\n请直接输出升华改写后的完整章节正文：")

	sysPrompt := prompt.BuildWalkComposePrompt(proj, req.TargetWords, req.POV)
	res, err := o.router.StreamRoleWithCallbacks(ctx, ws.ProjectID, targetChapterID, "writer", sysPrompt, []llm.Message{
		{Role: "user", Content: script.String()},
	}, cb)
	if err != nil {
		return model.Chapter{}, err
	}

	cleanProse := stripWalkMetaBlocks(res.Content)
	if strings.TrimSpace(cleanProse) == "" {
		return model.Chapter{}, fmt.Errorf("模型未输出有效成片正文，请检查模型可用性或调高 MaxTokens 后重试")
	}
	harvestMemo := ""
	if ws.Harvest != nil {
		harvestMemo = strings.TrimSpace(ws.Harvest.ChapterMemo)
	}

	if targetChapterID != "" {
		if existing, err := o.store.GetChapter(ctx, targetChapterID); err == nil && strings.TrimSpace(existing.Memo) == "" && harvestMemo != "" {
			_, _ = o.store.SaveChapterMemo(ctx, targetChapterID, harvestMemo)
		}
		return o.store.SaveChapterDraft(ctx, targetChapterID, cleanProse, "draft", "AI walk compose")
	}

	title := strings.TrimSpace(req.ChapterTitle)
	if title == "" {
		title = ws.Title
	}
	if title == "" {
		title = "入戏推演成片"
	}
	var volID string
	if vols, err := o.store.ListVolumes(ctx, ws.ProjectID); err == nil && len(vols) > 0 {
		volID = vols[0].ID
	}
	created, err := o.store.CreateChapter(ctx, model.Chapter{
		ProjectID:    ws.ProjectID,
		VolumeID:     volID,
		Title:        title,
		Memo:         harvestMemo,
		DraftContent: cleanProse,
		Status:       "drafted",
	})
	if err != nil {
		return model.Chapter{}, err
	}
	ws.ChapterID = created.ID
	_, _ = o.store.UpdateWalkSession(ctx, ws)
	return created, nil
}

func (o *Orchestrator) RunWalkHarvest(ctx context.Context, sessionID string) (model.WalkSession, error) {
	ws, err := o.store.GetWalkSession(ctx, sessionID)
	if err != nil {
		return ws, err
	}
	if len(ws.Messages) == 0 {
		return ws, fmt.Errorf("对话记录为空，请先进行至少一轮沉浸推演")
	}
	worldCtx, err := prompt.BuildWalkWorldContext(ctx, o.store, ws.ProjectID, ws.ChapterID)
	if err != nil {
		return ws, err
	}

	var conv strings.Builder
	conv.WriteString(worldCtx)
	conv.WriteString("\n# 作者与推演引擎完整对话\n")
	for _, m := range ws.Messages {
		roleLabel := "作者"
		if m.Role == "assistant" {
			roleLabel = "推演引擎"
		}
		fmt.Fprintf(&conv, "【%s】：%s\n\n", roleLabel, m.Content)
	}

	res, err := o.router.CompleteRole(ctx, ws.ProjectID, ws.ChapterID, "settler", prompt.BuildWalkHarvestPrompt(), []llm.Message{
		{Role: "user", Content: conv.String()},
	}, true)
	if err != nil {
		return ws, err
	}

	harvest, err := ExtractJSON[model.WalkHarvestResult](res.Content)
	if err != nil {
		return ws, fmt.Errorf("walk harvest parse failed: %w", err)
	}
	ws.Harvest = &harvest
	return o.store.UpdateWalkSession(ctx, ws)
}
