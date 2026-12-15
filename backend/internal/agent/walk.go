package agent

import (
	"context"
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
}

type WalkComposeRequest struct {
	ChapterID    string `json:"chapter_id"`
	ChapterTitle string `json:"chapter_title"`
	TargetWords  int    `json:"target_words"`
	POV          string `json:"pov"`
	Instruction  string `json:"instruction"`
}

func stripWalkActionsBlock(text string) string {
	if idx := strings.Index(text, "---ACTIONS---"); idx >= 0 {
		return strings.TrimSpace(text[:idx])
	}
	return strings.TrimSpace(text)
}

func (o *Orchestrator) RunWalkTurnStream(ctx context.Context, sessionID, userInput string, onDelta func(string) error) (model.WalkSession, error) {
	return o.RunWalkTurnStreamWithCallbacks(ctx, sessionID, WalkTurnRequest{Input: userInput}, llm.StreamCallbacks{OnDelta: onDelta})
}

func (o *Orchestrator) RunWalkTurnStreamWithCallbacks(ctx context.Context, sessionID string, req WalkTurnRequest, cb llm.StreamCallbacks) (model.WalkSession, error) {
	ws, err := o.store.GetWalkSession(ctx, sessionID)
	if err != nil {
		return ws, err
	}
	worldCtx, err := prompt.BuildWalkWorldContext(ctx, o.store, ws.ProjectID, ws.ChapterID)
	if err != nil {
		return ws, err
	}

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

	sysPrompt := prompt.BuildWalkSystemPrompt(ws.Mode, ws.Persona, anchorTitle, req.Intensity) + "\n\n" + worldCtx

	msgs := make([]llm.Message, 0, len(ws.Messages)+1)
	for _, m := range ws.Messages {
		content := m.Content
		if m.Role == "assistant" {
			content = stripWalkActionsBlock(content)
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
	storedUserText := userText
	if note := strings.TrimSpace(req.DirectorNote); note != "" {
		llmUserText += "\n\n[幕后导演指令（仅指导本轮场景与NPC动向，不要在正文中复述指令）]：" + note
		storedUserText += "\n[导演指令] " + note
	}
	msgs = append(msgs, llm.Message{Role: "user", Content: llmUserText})

	// Use planner role route for fast interactive storytelling
	res, err := o.router.StreamRoleWithCallbacks(ctx, ws.ProjectID, ws.ChapterID, "planner", sysPrompt, msgs, cb)
	if err != nil {
		return ws, err
	}

	now := store.NowISO()
	ws.Messages = append(ws.Messages,
		model.WalkMessage{Role: "user", Content: storedUserText, CreatedAt: now},
		model.WalkMessage{Role: "assistant", Content: strings.TrimSpace(res.Content), CreatedAt: store.NowISO()},
	)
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
	if n >= 2 && ws.Messages[n-1].Role == "assistant" && ws.Messages[n-2].Role == "user" {
		ws.Messages = ws.Messages[:n-2]
	} else {
		ws.Messages = ws.Messages[:n-1]
	}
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
	if targetChapterID == "" {
		targetChapterID = ws.ChapterID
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
			text = stripWalkActionsBlock(text)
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

	cleanProse := stripWalkActionsBlock(res.Content)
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
