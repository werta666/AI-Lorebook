package agent

import (
	"context"
	"fmt"
	"strings"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

type AutopilotRequest struct {
	ChapterIDs      []string `json:"chapter_ids"`
	AutoFixBlocking bool     `json:"auto_fix_blocking"`
	AutoCommit      bool     `json:"auto_commit"`
	ForceReplan     bool     `json:"force_replan"`
	Instruction     string   `json:"instruction"`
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
			out = append(out, model.AuditFinding{
				Code:        "STATIC_DEAD_CHAR",
				Dimension:   "character_state",
				Severity:    "blocking",
				Scope:       "local",
				LineStart:   1,
				LineEnd:     1,
				Quote:       matched,
				ConflictRef: fmt.Sprintf("人物状态：%s (%s)", c.Name, c.Status),
				Reason:      fmt.Sprintf("已故角色「%s」出现在正文中，若非回忆/幻觉须删改或先回溯状态。", c.Name),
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

// RunAutopilot executes Plan -> Write -> Audit (+1 spot_fix on blocking) -> Settle (+optional Commit) serially for queued chapters.
func (o *Orchestrator) RunAutopilot(ctx context.Context, projectID string, req AutopilotRequest, hooks AutopilotHooks) (AutopilotSummary, error) {
	summary := AutopilotSummary{Total: len(req.ChapterIDs)}
	if len(req.ChapterIDs) == 0 {
		return summary, fmt.Errorf("请至少选择一个待连写章节")
	}

	emit := func(event string, payload any) {
		if hooks.OnEvent != nil {
			hooks.OnEvent(event, payload)
		}
	}

	for idx, chapterID := range req.ChapterIDs {
		if err := ctx.Err(); err != nil {
			return summary, err
		}

		ch, err := o.store.GetChapter(ctx, chapterID)
		if err != nil {
			return summary, err
		}
		if ch.ProjectID != projectID {
			return summary, fmt.Errorf("chapter %s does not belong to project %s", chapterID, projectID)
		}
		chapID := ch.ID
		chapNum := ch.ChapterNumber
		chapTitle := ch.Title

		emitStep := func(stage string) {
			emit("step", map[string]any{
				"chapter_id":     chapID,
				"chapter_number": chapNum,
				"title":          chapTitle,
				"stage":          stage,
				"index":          idx,
				"total":          len(req.ChapterIDs),
			})
		}

		// 1. Plan
		emitStep("plan")
		if strings.TrimSpace(ch.Memo) == "" || req.ForceReplan {
			if err := ctx.Err(); err != nil {
				return summary, err
			}
			ch, err = o.RunPlanner(ctx, chapID, req.Instruction, "")
			if err != nil {
				return summary, fmt.Errorf("第%d章规划失败: %w", chapNum, err)
			}
		}

		// 2. Write
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		emitStep("write")
		ch, err = o.RunWriterStreamWithCallbacks(ctx, chapID, req.Instruction, "", llm.StreamCallbacks{
			OnDelta: func(text string) error {
				emit("delta", map[string]string{"chapter_id": chapID, "text": text})
				return nil
			},
			OnThinking: func(text string) error {
				emit("thinking", map[string]string{"chapter_id": chapID, "text": text})
				return nil
			},
		})
		if err != nil {
			return summary, fmt.Errorf("第%d章写作失败: %w", chapNum, err)
		}

		// 3. Audit + Static Hard Checks
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		emitStep("audit")
		ch, err = o.RunAuditor(ctx, chapID, "")
		if err != nil {
			return summary, fmt.Errorf("第%d章审稿失败: %w", chapNum, err)
		}
		allFindings, blockingCodes := mergeStaticFindings(ctx, o.store, projectID, ch)

		// 4. Auto Spot-Fix on blocking findings (at most 1 round)
		if len(blockingCodes) > 0 && req.AutoFixBlocking {
			if err := ctx.Err(); err != nil {
				return summary, err
			}
			emitStep("revise")
			ch, err = o.RunReviserStreamWithCallbacks(ctx, chapID, "spot_fix", blockingCodes, req.Instruction, "", llm.StreamCallbacks{
				OnDelta: func(text string) error {
					emit("delta", map[string]string{"chapter_id": chapID, "text": text})
					return nil
				},
				OnThinking: func(text string) error {
					emit("thinking", map[string]string{"chapter_id": chapID, "text": text})
					return nil
				},
			})
			if err != nil {
				return summary, fmt.Errorf("第%d章定点修稿失败: %w", chapNum, err)
			}
			ch, err = o.RunAuditor(ctx, chapID, "")
			if err != nil {
				return summary, fmt.Errorf("第%d章复审失败: %w", chapNum, err)
			}
			allFindings, blockingCodes = mergeStaticFindings(ctx, o.store, projectID, ch)
		}

		// Circuit-Breaker: pause cleanly if blocking issues remain
		if len(blockingCodes) > 0 {
			var blockingFindings []model.AuditFinding
			for _, f := range allFindings {
				if f.Severity == "blocking" {
					blockingFindings = append(blockingFindings, f)
				}
			}
			reason := fmt.Sprintf("第%d章「%s」仍有 %d 项阻塞级设定冲突，队列已熔断暂停。", chapNum, chapTitle, len(blockingCodes))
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

		// 5. Settle & Optional Auto-Commit
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		emitStep("settle")
		ch, err = o.RunSettler(ctx, chapID)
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
