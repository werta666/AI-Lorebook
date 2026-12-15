package agent

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
	"storyforge/backend/internal/store"
)

type variantSpec struct {
	Label string
	Angle string
}

var defaultVariantSpecs = []variantSpec{
	{
		Label: "暗涌潜台词版",
		Angle: "重点强化人物微表情、眼神博弈与言外之意，通过克制试探逐步积聚压迫感，留白多于直白。",
	},
	{
		Label: "高能冲突爽点版",
		Angle: "重点加快交锋节奏，使用短句与精准动作，让优势反转、底牌威慑或即时代价来得干脆利落。",
	},
	{
		Label: "反转悬疑破局版",
		Angle: "重点从物证/信息差切入，借细节破绽引出意料之外、情理之中的局势逆转或悬念卡点。",
	},
}

// RunDraftVariants concurrently generates 2-3 alternative drafts for a chapter without mutating stored draft_content.
func (o *Orchestrator) RunDraftVariants(ctx context.Context, chapterID, instruction, searchQuery string, count int, customAngles []string) ([]model.DraftVariant, error) {
	if count < 2 {
		count = 2
	}
	if count > 3 {
		count = 3
	}

	ch, err := o.store.GetChapter(ctx, chapterID)
	if err != nil {
		return nil, err
	}
	ctxBundle, err := prompt.BuildChapterContextForRole(ctx, o.store, chapterID, "writer", instruction, searchQuery)
	if err != nil {
		return nil, err
	}

	specs := make([]variantSpec, count)
	for i := 0; i < count; i++ {
		specs[i] = defaultVariantSpecs[i%len(defaultVariantSpecs)]
		if i < len(customAngles) && strings.TrimSpace(customAngles[i]) != "" {
			specs[i].Angle = strings.TrimSpace(customAngles[i])
			specs[i].Label = fmt.Sprintf("定制方向 %d", i+1)
		}
	}

	results := make([]model.DraftVariant, count)
	errs := make([]error, count)
	var wg sync.WaitGroup

	for i := 0; i < count; i++ {
		wg.Add(1)
		go func(idx int, spec variantSpec) {
			defer wg.Done()
			var userMsg strings.Builder
			userMsg.WriteString(ctxBundle.UserContext)
			fmt.Fprintf(&userMsg, "\n# 本版本演绎方向：%s\n%s\n", spec.Label, spec.Angle)
			if strings.TrimSpace(instruction) != "" {
				fmt.Fprintf(&userMsg, "\n# 作者补充写作指令\n%s\n", strings.TrimSpace(instruction))
			}
			userMsg.WriteString("\n请直接输出完整章节正文，严禁输出大纲说明或括号外旁白。")

			res, err := o.router.CompleteRole(ctx, ch.ProjectID, ch.ID, "writer", ctxBundle.SystemPrompt, []llm.Message{
				{Role: "user", Content: userMsg.String()},
			}, false)
			if err != nil {
				errs[idx] = err
				return
			}
			text := strings.TrimSpace(res.Content)
			metrics := ComputeStyleMetrics(text)
			results[idx] = model.DraftVariant{
				Index:         idx + 1,
				Label:         spec.Label,
				Angle:         spec.Angle,
				Content:       text,
				WordCount:     store.CountWords(text),
				DialogueRatio: metrics.DialogueRatio,
			}
		}(i, specs[i])
	}
	wg.Wait()

	out := make([]model.DraftVariant, 0, count)
	var firstErr error
	for i := range results {
		if errs[i] != nil {
			if firstErr == nil {
				firstErr = errs[i]
			}
			continue
		}
		if results[i].Content != "" {
			out = append(out, results[i])
		}
	}
	if len(out) == 0 && firstErr != nil {
		return nil, firstErr
	}
	return out, nil
}
