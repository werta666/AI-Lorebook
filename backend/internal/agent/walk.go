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

func (o *Orchestrator) RunWalkTurnStream(ctx context.Context, sessionID, userInput string, onDelta func(string) error) (model.WalkSession, error) {
	return o.RunWalkTurnStreamWithCallbacks(ctx, sessionID, userInput, llm.StreamCallbacks{OnDelta: onDelta})
}

func (o *Orchestrator) RunWalkTurnStreamWithCallbacks(ctx context.Context, sessionID, userInput string, cb llm.StreamCallbacks) (model.WalkSession, error) {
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

	sysPrompt := prompt.BuildWalkSystemPrompt(ws.Mode, ws.Persona, anchorTitle) + "\n\n" + worldCtx

	msgs := make([]llm.Message, 0, len(ws.Messages)+1)
	for _, m := range ws.Messages {
		msgs = append(msgs, llm.Message{Role: m.Role, Content: m.Content})
	}
	userText := strings.TrimSpace(userInput)
	if userText == "" {
		if ws.Mode == "interview" {
			userText = "请作为责编开启本轮采风，结合现有设定帮我敲定最关键的缺口细节。"
		} else if ws.Mode == "timeline" {
			userText = "请推演如果这个节点发生偏离或改写，会引发哪些连锁变化？"
		} else {
			userText = "我已进入当前场景，请描摹此刻环境与身边人物动向。"
		}
	}
	msgs = append(msgs, llm.Message{Role: "user", Content: userText})

	// Use planner role route for fast interactive storytelling
	res, err := o.router.StreamRoleWithCallbacks(ctx, ws.ProjectID, ws.ChapterID, "planner", sysPrompt, msgs, cb)
	if err != nil {
		return ws, err
	}

	now := store.NowISO()
	ws.Messages = append(ws.Messages,
		model.WalkMessage{Role: "user", Content: userText, CreatedAt: now},
		model.WalkMessage{Role: "assistant", Content: strings.TrimSpace(res.Content), CreatedAt: store.NowISO()},
	)
	return o.store.UpdateWalkSession(ctx, ws)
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
