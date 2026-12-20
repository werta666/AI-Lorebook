package agent

import (
	"context"
	"fmt"
	"strings"
	"time"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
	"storyforge/backend/internal/store"
)

const autopilotStageTimeout = 150 * time.Second

func retryStage[T any](ctx context.Context, timeout time.Duration, fn func(context.Context) (T, error)) (T, error) {
	var zero T
	var lastErr error
	for attempt := 0; attempt < 2; attempt++ {
		if ctx.Err() != nil {
			return zero, ctx.Err()
		}
		sctx, cancel := context.WithTimeout(ctx, timeout)
		res, err := fn(sctx)
		cancel()
		if err == nil {
			return res, nil
		}
		lastErr = err
		if ctx.Err() != nil {
			return zero, ctx.Err()
		}
	}
	return zero, lastErr
}

type AutopilotRequest struct {
	ChapterIDs        []string `json:"chapter_ids"`
	TargetCount       int      `json:"target_count,omitempty"`
	AutoRollVolume    bool     `json:"auto_roll_volume,omitempty"`
	ChaptersPerVolume int      `json:"chapters_per_volume,omitempty"`
	SkipChapterIDs    []string `json:"skip_chapter_ids,omitempty"`
	SkipAIAudit        bool     `json:"skip_ai_audit,omitempty"`
	ContinueOnResidual bool     `json:"continue_on_residual,omitempty"`
	AutoFixBlocking    bool     `json:"auto_fix_blocking"`
	AutoCommit        bool     `json:"auto_commit"`
	ForceReplan       bool     `json:"force_replan"`
	Instruction       string   `json:"instruction"`
}

type AutopilotHooks struct {
	OnEvent func(event string, payload any)
}

type AutopilotSummary struct {
	Total           int    `json:"total"`
	Completed       int    `json:"completed"`
	Paused          bool   `json:"paused"`
	PausedChapterID string `json:"paused_chapter_id,omitempty"`
	PauseReason     string `json:"pause_reason,omitempty"`
}

var retrospectiveCues = []string{
	"回忆", "想起", "当年", "遗物", "遗言", "亡", "忌日", "坟", "墓", "牌位",
	"故人", "生前", "已死", "死前", "魂灯", "梦见", "昔日", "曾经", "祭", "葬",
	"碑", "往事", "遗愿",
}

func isRetrospectiveMention(body, matched string) bool {
	bodyRunes := []rune(body)
	matchRunes := []rune(matched)
	if len(matchRunes) == 0 || len(bodyRunes) < len(matchRunes) {
		return false
	}
	found := 0
	for i := 0; i <= len(bodyRunes)-len(matchRunes); i++ {
		ok := true
		for j := 0; j < len(matchRunes); j++ {
			if bodyRunes[i+j] != matchRunes[j] {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		found++
		lo := i - 22
		if lo < 0 {
			lo = 0
		}
		hi := i + len(matchRunes) + 22
		if hi > len(bodyRunes) {
			hi = len(bodyRunes)
		}
		prefix := string(bodyRunes[lo:i])
		suffix := string(bodyRunes[i+len(matchRunes) : hi])
		hasCue := false
		for _, cue := range retrospectiveCues {
			if strings.Contains(prefix, cue) || strings.Contains(suffix, cue) {
				hasCue = true
				break
			}
		}
		if !hasCue {
			return false
		}
		i += len(matchRunes) - 1
	}
	return found > 0
}

// RunStaticHardChecks runs zero-token deterministic checks on draft content against canon Bible state.
func RunStaticHardChecks(ctx context.Context, s *store.Store, projectID string, ch model.Chapter) []model.AuditFinding {
	body := ch.DraftContent
	if strings.TrimSpace(body) == "" {
		body = ch.CanonContent
	}
	if strings.TrimSpace(body) == "" {
		return nil
	}

	var out []model.AuditFinding
	chars, _ := s.ListCharacters(ctx, projectID)
	for _, c := range chars {
		if strings.ToLower(strings.TrimSpace(c.Status)) != "dead" && c.Status != "已故" && c.Status != "已死亡" {
			continue
		}
		matched := ""
		if c.Name != "" && strings.Contains(body, c.Name) {
			matched = c.Name
		} else {
			for _, al := range c.Aliases {
				if al != "" && strings.Contains(body, al) {
					matched = al
					break
				}
			}
		}
		if matched != "" {
			sev := "blocking"
			reason := fmt.Sprintf("已故角色「%s」出现在正文中，若非回忆/幻觉须删改或先回溯状态。", c.Name)
			if isRetrospectiveMention(body, matched) {
				sev = "warning"
				reason = fmt.Sprintf("已故角色「%s」在回忆/遗物语境中被提及，已自动降级为提示（不阻断流水线）。", c.Name)
			}
			out = append(out, model.AuditFinding{
				Code:        "STATIC_DEAD_CHAR",
				Dimension:   "character_state",
				Severity:    sev,
				Scope:       "local",
				LineStart:   1,
				LineEnd:     1,
				Quote:       matched,
				ConflictRef: fmt.Sprintf("人物状态：%s (%s)", c.Name, c.Status),
				Reason:      reason,
				Suggestion:  fmt.Sprintf("核查「%s」出现语境，删去直接行动描写或标注为回忆/遗物提及。", matched),
			})
		}
	}

	items, _ := s.ListItems(ctx, projectID)
	for _, it := range items {
		if it.Status != "consumed" && it.Status != "destroyed" {
			continue
		}
		if it.Name != "" && strings.Contains(body, it.Name) {
			out = append(out, model.AuditFinding{
				Code:        "STATIC_GONE_ITEM",
				Dimension:   "inventory",
				Severity:    "warning",
				Scope:       "local",
				LineStart:   1,
				LineEnd:     1,
				Quote:       it.Name,
				ConflictRef: fmt.Sprintf("物品状态：%s (%s)", it.Name, it.Status),
				Reason:      fmt.Sprintf("已消耗/损毁物品「%s」在正文中被提及，请确认非误用。", it.Name),
				Suggestion:  fmt.Sprintf("确认「%s」仅作往事提及，或改用替代道具。", it.Name),
			})
		}
	}

	return out
}

func mergeStaticFindings(ctx context.Context, s *store.Store, projectID string, ch model.Chapter) ([]model.AuditFinding, []string) {
	staticFindings := RunStaticHardChecks(ctx, s, projectID, ch)
	existing := []model.AuditFinding{}
	seenCode := map[string]bool{}
	if ch.AuditReport != nil {
		existing = append(existing, ch.AuditReport.Findings...)
		for _, f := range existing {
			seenCode[f.Code] = true
		}
	}
	for _, sf := range staticFindings {
		if !seenCode[sf.Code] {
			existing = append(existing, sf)
			seenCode[sf.Code] = true
		}
	}
	var blockingCodes []string
	for _, f := range existing {
		if f.Severity == "blocking" && f.Code != "" {
			blockingCodes = append(blockingCodes, f.Code)
		}
	}
	return existing, blockingCodes
}

type volumeRollResult struct {
	FinishedEndState           string `json:"finished_end_state"`
	FinishedIrreversibleChange string `json:"finished_irreversible_change"`
	NextVolume                 struct {
		Title              string `json:"title"`
		Summary            string `json:"summary"`
		IrreversibleChange string `json:"irreversible_change"`
	} `json:"next_volume"`
	NewStorylines []struct {
		Title string   `json:"title"`
		Kind  string   `json:"kind"`
		Beats []string `json:"beats"`
	} `json:"new_storylines"`
}

// RollToNextVolume summarizes the finished volume, creates the next volume, and seeds new active storylines.
func (o *Orchestrator) RollToNextVolume(ctx context.Context, projectID string, finishedVol model.Volume) (model.Volume, []model.Storyline, error) {
	proj, err := o.store.GetProject(ctx, projectID)
	if err != nil {
		return model.Volume{}, nil, err
	}
	allChapters, err := o.store.ListChapterMetas(ctx, projectID)
	if err != nil {
		return model.Volume{}, nil, err
	}
	volumes, err := o.store.ListVolumes(ctx, projectID)
	if err != nil {
		return model.Volume{}, nil, err
	}
	storylines, _ := o.store.ListStorylines(ctx, projectID)
	hooks, _ := o.store.ListPlotHooks(ctx, projectID)

	var chLines []string
	for _, c := range allChapters {
		if c.VolumeID != finishedVol.ID {
			continue
		}
		snip := strings.TrimSpace(c.Summary)
		if snip == "" {
			snip = strings.TrimSpace(c.Outline)
		}
		if snip == "" && c.WordCount > 0 {
			if full, gerr := o.store.GetChapter(ctx, c.ID); gerr == nil {
				body := strings.TrimSpace(full.CanonContent)
				if body == "" {
					body = strings.TrimSpace(full.DraftContent)
				}
				snip = tailRunes(body, 120)
			}
		}
		chLines = append(chLines, fmt.Sprintf("- 第%d章《%s》：%s", c.ChapterNumber, c.Title, snip))
	}

	var slLines []string
	for _, sl := range storylines {
		if sl.Status == "active" {
			slLines = append(slLines, fmt.Sprintf("- [%s] %s（%d%% | 现状：%s）", sl.Kind, sl.Title, sl.Progress, sl.CurrentState))
		}
	}
	var hookLines []string
	for _, h := range hooks {
		if h.Status == "planted" || h.Status == "advanced" {
			hookLines = append(hookLines, fmt.Sprintf("- 《%s》：%s", h.Title, h.Premise))
		}
		if len(hookLines) >= 8 {
			break
		}
	}

	baseSys, _ := prompt.ResolvePrompt(ctx, o.store, "planner")
	sysPrompt := baseSys + `

你现在担任长篇小说「卷级总编剧导演」。请收束当前已写完卷的阶段里程碑，并规划下一卷与 1–2 条新活跃故事线，只输出严格 JSON：
{
  "finished_end_state": "120字以内，精准总结本卷结束时的格局、主角现状与核心矛盾结果",
  "finished_irreversible_change": "本卷发生的不可逆转折（若无可留空）",
  "next_volume": {
    "title": "第N卷：新卷名",
    "summary": "下一卷核心冲突、目标与舞台转换",
    "irreversible_change": "预计在本卷发生的关键破局变化"
  },
  "new_storylines": [
    {"title": "新故事线标题", "kind": "main|sub|char", "beats": ["节点1", "节点2", "节点3", "节点4"]}
  ]
}`

	userMsg := fmt.Sprintf("作品：《%s》（%s）\n核心基调：%s\n\n# 即将收束的第%d卷《%s》\n卷纲：%s\n## 本卷章节实录\n%s\n\n# 当前未完结故事线\n%s\n\n# 未回收伏笔\n%s",
		proj.Title, proj.Genre, proj.Tone,
		finishedVol.SortOrder, finishedVol.Title, finishedVol.Summary,
		strings.Join(chLines, "\n"),
		strings.Join(slLines, "\n"),
		strings.Join(hookLines, "\n"),
	)

	res, err := o.router.CompleteRole(ctx, projectID, "", "planner", sysPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true)
	if err != nil {
		return model.Volume{}, nil, err
	}

	parsed, err := ExtractJSON[volumeRollResult](res.Content)
	if err != nil {
		return model.Volume{}, nil, fmt.Errorf("自动滚卷规划解析失败: %w", err)
	}

	if s := strings.TrimSpace(parsed.FinishedEndState); s != "" {
		finishedVol.EndState = s
	}
	if s := strings.TrimSpace(parsed.FinishedIrreversibleChange); s != "" {
		finishedVol.IrreversibleChange = s
	}
	if _, err := o.store.UpdateVolume(ctx, finishedVol); err != nil {
		return model.Volume{}, nil, err
	}

	maxSort := finishedVol.SortOrder
	for _, v := range volumes {
		if v.SortOrder > maxSort {
			maxSort = v.SortOrder
		}
	}
	nextSort := maxSort + 1
	nextTitle := strings.TrimSpace(parsed.NextVolume.Title)
	if nextTitle == "" {
		nextTitle = fmt.Sprintf("第%d卷", nextSort)
	}
	nextVol, err := o.store.CreateVolume(ctx, model.Volume{
		ProjectID:          projectID,
		SortOrder:          nextSort,
		Title:              nextTitle,
		Summary:            strings.TrimSpace(parsed.NextVolume.Summary),
		IrreversibleChange: strings.TrimSpace(parsed.NextVolume.IrreversibleChange),
	})
	if err != nil {
		return model.Volume{}, nil, err
	}

	var createdSLs []model.Storyline
	for _, ns := range parsed.NewStorylines {
		if len(createdSLs) >= 3 || strings.TrimSpace(ns.Title) == "" {
			break
		}
		var beats []model.StoryBeat
		for _, bt := range ns.Beats {
			if t := strings.TrimSpace(bt); t != "" {
				beats = append(beats, model.StoryBeat{Title: t})
			}
		}
		kind := strings.TrimSpace(ns.Kind)
		if kind == "" {
			kind = "main"
		}
		sl, err := o.store.CreateStoryline(ctx, model.Storyline{
			ProjectID: projectID,
			Title:     strings.TrimSpace(ns.Title),
			Kind:      kind,
			Status:    "active",
			Beats:     beats,
		})
		if err != nil {
			return nextVol, createdSLs, err
		}
		createdSLs = append(createdSLs, sl)
	}
	return nextVol, createdSLs, nil
}

func (o *Orchestrator) createNextAutopilotChapter(
	ctx context.Context,
	projectID string,
	req AutopilotRequest,
	chaptersPerVol int,
	emit func(string, any),
) (model.Chapter, error) {
	volumes, err := o.store.ListVolumes(ctx, projectID)
	if err != nil {
		return model.Chapter{}, err
	}
	allChapters, err := o.store.ListChapterMetas(ctx, projectID)
	if err != nil {
		return model.Chapter{}, err
	}

	var curVol model.Volume
	if len(volumes) == 0 {
		curVol, err = o.store.CreateVolume(ctx, model.Volume{
			ProjectID: projectID,
			SortOrder: 1,
			Title:     "第一卷",
		})
		if err != nil {
			return model.Chapter{}, err
		}
	} else {
		curVol = volumes[len(volumes)-1]
	}

	writtenInVol := 0
	maxChNum := 0
	for _, c := range allChapters {
		if c.ChapterNumber > maxChNum {
			maxChNum = c.ChapterNumber
		}
		if c.VolumeID == curVol.ID &&
			(c.Status == "committed" || c.Status == "drafted" || c.Status == "audited" || c.WordCount > 0) {
			writtenInVol++
		}
	}

	if req.AutoRollVolume && writtenInVol >= chaptersPerVol {
		type rollOut struct {
			vol model.Volume
			sls []model.Storyline
		}
		rolled, err := retryStage(ctx, autopilotStageTimeout, func(sctx context.Context) (rollOut, error) {
			nv, nsls, rerr := o.RollToNextVolume(sctx, projectID, curVol)
			return rollOut{vol: nv, sls: nsls}, rerr
		})
		if err != nil {
			return model.Chapter{}, err
		}
		nextVol, newSLs := rolled.vol, rolled.sls
		curVol = nextVol
		emit("volume_rolled", map[string]any{
			"new_volume_id":    nextVol.ID,
			"new_volume_title": nextVol.Title,
			"sort_order":       nextVol.SortOrder,
			"storylines_count": len(newSLs),
		})
	}

	nextNum := maxChNum + 1
	return o.store.CreateChapter(ctx, model.Chapter{
		ProjectID:     projectID,
		VolumeID:      curVol.ID,
		ChapterNumber: nextNum,
		Title:         fmt.Sprintf("第%d章（AI 自动规划）", nextNum),
		Outline:       "紧接前章因果与活跃故事线当前节点自然推进。",
	})
}

// RunAutopilot executes Plan -> Write -> Audit (+1 spot_fix on blocking) -> Settle (+optional Commit) serially for queued or dynamically generated chapters.
func (o *Orchestrator) RunAutopilot(ctx context.Context, projectID string, req AutopilotRequest, hooks AutopilotHooks) (AutopilotSummary, error) {
	skipSet := map[string]bool{}
	for _, sid := range req.SkipChapterIDs {
		if sid != "" {
			skipSet[sid] = true
		}
	}

	total := len(req.ChapterIDs)
	if req.TargetCount > total {
		total = req.TargetCount
	}
	if total == 0 {
		return AutopilotSummary{}, fmt.Errorf("请至少选择一个待连写章节或设置目标章数")
	}

	chaptersPerVol := req.ChaptersPerVolume
	if chaptersPerVol <= 0 {
		chaptersPerVol = 20
	} else if chaptersPerVol < 2 {
		chaptersPerVol = 2
	} else if chaptersPerVol > 100 {
		chaptersPerVol = 100
	}

	var queue []string
	for _, id := range req.ChapterIDs {
		if id != "" && !skipSet[id] {
			queue = append(queue, id)
		}
	}

	summary := AutopilotSummary{
		Total:     total,
		Completed: len(skipSet),
	}
	if summary.Completed >= summary.Total && len(queue) == 0 {
		return summary, nil
	}

	emit := func(event string, payload any) {
		if hooks.OnEvent != nil {
			hooks.OnEvent(event, payload)
		}
	}

	for len(queue) > 0 || (req.TargetCount > 0 && summary.Completed < total) {
		if err := ctx.Err(); err != nil {
			return summary, err
		}

		var ch model.Chapter
		var err error
		if len(queue) > 0 {
			chapterID := queue[0]
			queue = queue[1:]
			ch, err = o.store.GetChapter(ctx, chapterID)
			if err != nil {
				return summary, err
			}
			if ch.ProjectID != projectID {
				return summary, fmt.Errorf("chapter %s does not belong to project %s", chapterID, projectID)
			}
		} else {
			ch, err = o.createNextAutopilotChapter(ctx, projectID, req, chaptersPerVol, emit)
			if err != nil {
				return summary, err
			}
		}

		chapID := ch.ID
		chapNum := ch.ChapterNumber
		chapTitle := ch.Title
		idx := summary.Completed

		emitStep := func(stage string) {
			emit("step", map[string]any{
				"chapter_id":     chapID,
				"chapter_number": chapNum,
				"title":          chapTitle,
				"stage":          stage,
				"index":          idx,
				"total":          total,
			})
		}

		// 1. Plan
		emitStep("plan")
		if strings.TrimSpace(ch.Memo) == "" || req.ForceReplan {
			if err := ctx.Err(); err != nil {
				return summary, err
			}
			ch, err = retryStage(ctx, autopilotStageTimeout, func(sctx context.Context) (model.Chapter, error) {
				return o.RunPlanner(sctx, chapID, req.Instruction, "")
			})
			if err != nil {
				return summary, fmt.Errorf("第%d章规划失败: %w", chapNum, err)
			}
		}

		// 2. Write
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		emitStep("write")
		ch, err = retryStage(ctx, autopilotStageTimeout, func(sctx context.Context) (model.Chapter, error) {
			return o.RunWriterStreamWithCallbacks(sctx, chapID, req.Instruction, "", llm.StreamCallbacks{
				OnDelta: func(text string) error {
					emit("delta", map[string]string{"chapter_id": chapID, "text": text})
					return nil
				},
				OnThinking: func(text string) error {
					emit("thinking", map[string]string{"chapter_id": chapID, "text": text})
					return nil
				},
			})
		})
		if err != nil {
			return summary, fmt.Errorf("第%d章写作失败: %w", chapNum, err)
		}

		// 3. Audit + Static Hard Checks
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		emitStep("audit")
		if !req.SkipAIAudit {
			ch, err = retryStage(ctx, autopilotStageTimeout, func(sctx context.Context) (model.Chapter, error) {
				return o.RunAuditorWithCallbacks(sctx, chapID, "", llm.StreamCallbacks{
					OnThinking: func(text string) error {
						emit("thinking", map[string]string{"chapter_id": chapID, "text": text})
						return nil
					},
				})
			})
			if err != nil {
				return summary, fmt.Errorf("第%d章审稿失败: %w", chapNum, err)
			}
		}
		allFindings, blockingCodes := mergeStaticFindings(ctx, o.store, projectID, ch)

		// 4. Auto Surgical-Fix on blocking findings (up to 2 progressive self-healing rounds)
		for fixRound := 1; fixRound <= 2 && len(blockingCodes) > 0 && req.AutoFixBlocking; fixRound++ {
			if err := ctx.Err(); err != nil {
				return summary, err
			}
			emitStep("revise")
			var roundBlocking []model.AuditFinding
			for _, f := range allFindings {
				if f.Severity == "blocking" {
					roundBlocking = append(roundBlocking, f)
				}
			}
			fixInst := req.Instruction
			if fixRound == 2 {
				var lines []string
				for _, f := range roundBlocking {
					lines = append(lines, fmt.Sprintf("- [%s] L%d-%d %s（建议：%s）", f.Code, f.LineStart, f.LineEnd, f.Reason, f.Suggestion))
				}
				forced := "【第2轮强制外科替换】上一轮未清除以下阻塞级冲突，必须直接删除或按建议替换违规技能/描写，严禁原样保留：\n" + strings.Join(lines, "\n")
				if strings.TrimSpace(fixInst) != "" {
					fixInst = forced + "\n" + fixInst
				} else {
					fixInst = forced
				}
			}
			ch, err = retryStage(ctx, autopilotStageTimeout, func(sctx context.Context) (model.Chapter, error) {
				return o.RunSurgicalFix(sctx, chapID, roundBlocking, fixInst, llm.StreamCallbacks{
					OnDelta: func(text string) error {
						emit("delta", map[string]string{"chapter_id": chapID, "text": text})
						return nil
					},
					OnThinking: func(text string) error {
						emit("thinking", map[string]string{"chapter_id": chapID, "text": text})
						return nil
					},
				})
			})
			if err != nil {
				return summary, fmt.Errorf("第%d章第%d轮外科修复失败: %w", chapNum, fixRound, err)
			}
			if !req.SkipAIAudit {
				ch, err = retryStage(ctx, autopilotStageTimeout, func(sctx context.Context) (model.Chapter, error) {
					return o.RunAuditorWithCallbacks(sctx, chapID, "", llm.StreamCallbacks{
						OnThinking: func(text string) error {
							emit("thinking", map[string]string{"chapter_id": chapID, "text": text})
							return nil
						},
					})
				})
				if err != nil {
					return summary, fmt.Errorf("第%d章第%d轮复审失败: %w", chapNum, fixRound, err)
				}
			}
			allFindings, blockingCodes = mergeStaticFindings(ctx, o.store, projectID, ch)
		}

		// Circuit-Breaker: pause on deterministic hard errors or if ContinueOnResidual is disabled
		if len(blockingCodes) > 0 {
			var blockingFindings []model.AuditFinding
			var detailLines []string
			hasStaticHard := false
			for _, f := range allFindings {
				if f.Severity == "blocking" {
					if f.Code == "STATIC_DEAD_CHAR" {
						hasStaticHard = true
					}
					blockingFindings = append(blockingFindings, f)
					lineRef := ""
					if f.LineStart > 0 {
						lineRef = fmt.Sprintf(" L%d", f.LineStart)
						if f.LineEnd > f.LineStart {
							lineRef = fmt.Sprintf(" L%d-%d", f.LineStart, f.LineEnd)
						}
					}
					item := fmt.Sprintf("· [%s]%s %s", f.Code, lineRef, f.Reason)
					if strings.TrimSpace(f.Suggestion) != "" {
						item += fmt.Sprintf("（建议：%s）", f.Suggestion)
					}
					detailLines = append(detailLines, item)
				}
			}
			if req.ContinueOnResidual && !hasStaticHard {
				emit("heal_residual", map[string]any{
					"chapter_id":     chapID,
					"chapter_number": chapNum,
					"title":          chapTitle,
					"blocking_count": len(blockingCodes),
					"reason":         fmt.Sprintf("第%d章 2 轮外科自愈后仍余 %d 项 AI 疑点，已记入提醒并继续连写", chapNum, len(blockingCodes)),
				})
			} else {
				reason := fmt.Sprintf("第%d章「%s」仍有 %d 项阻塞级设定冲突，队列已熔断暂停。", chapNum, chapTitle, len(blockingCodes))
				if len(detailLines) > 0 {
					reason += "\n" + strings.Join(detailLines, "\n")
				}
				emit("paused", map[string]any{
					"chapter_id":     chapID,
					"chapter_number": chapNum,
					"title":          chapTitle,
					"blocking_count": len(blockingCodes),
					"findings":       blockingFindings,
					"reason":         reason,
				})
				summary.Paused = true
				summary.PausedChapterID = chapID
				summary.PauseReason = reason
				return summary, nil
			}
		}

		// 5. Settle & Optional Auto-Commit
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		emitStep("settle")
		ch, err = retryStage(ctx, autopilotStageTimeout, func(sctx context.Context) (model.Chapter, error) {
			return o.RunSettler(sctx, chapID)
		})
		if err != nil {
			return summary, fmt.Errorf("第%d章状态结算失败: %w", chapNum, err)
		}
		committed := false
		if req.AutoCommit && ch.PendingDiff != nil {
			res, err := o.store.CommitChapter(ctx, chapID, *ch.PendingDiff)
			if err != nil {
				return summary, fmt.Errorf("第%d章定稿入库失败: %w", chapNum, err)
			}
			ch = res.Chapter
			committed = true
		}

		summary.Completed++
		emit("chapter_done", map[string]any{
			"chapter_id":     chapID,
			"chapter_number": chapNum,
			"title":          chapTitle,
			"word_count":     ch.WordCount,
			"status":         ch.Status,
			"warning_count":  len(allFindings),
			"committed":      committed,
		})
	}

	return summary, nil
}
