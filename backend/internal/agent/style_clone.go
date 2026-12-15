package agent

import (
	"context"
	"fmt"
	"math"
	"strings"
	"unicode"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
)

const styleCloneSystemPrompt = `你是资深小说文体学编辑与风格指纹提取师。
请拆解用户提供的参考样章片段，提取可直接指导长篇续写与润色的可执行规范，严格输出如下 JSON（不要输出解释文字）：
{
  "tone": "4-12字的整体叙事基调，例如：冷峻克制、压迫悬疑",
  "style_guide": "80-180字的可执行文风规范：包含句式长短节奏、感官描写偏好、对话密度与留白方式",
  "prohibitions": "50-120字的明确文风禁忌：必须规避的套话、腔调或抒情模式",
  "voice_summary": "40-80字的一句话灵魂概括",
  "signature_techniques": ["具体技法标签1", "具体技法标签2", "具体技法标签3"]
}`

// ComputeStyleMetrics computes deterministic stylometry statistics from reference excerpts.
func ComputeStyleMetrics(samples string) model.StyleMetrics {
	normalized := strings.ReplaceAll(samples, "\r\n", "\n")
	rawLines := strings.Split(normalized, "\n")

	var paragraphs []string
	var totalChars int
	var dialogueChars int
	var inQuote rune

	for _, line := range rawLines {
		t := strings.TrimSpace(line)
		if t == "" {
			continue
		}
		paragraphs = append(paragraphs, t)
	}

	for _, r := range normalized {
		if unicode.IsSpace(r) {
			continue
		}
		totalChars++
		switch r {
		case '“', '「':
			if inQuote == 0 {
				inQuote = r
				continue
			}
		case '”', '」':
			if inQuote != 0 {
				inQuote = 0
				continue
			}
		case '"':
			if inQuote == '"' {
				inQuote = 0
				continue
			} else if inQuote == 0 {
				inQuote = '"'
				continue
			}
		}
		if inQuote != 0 {
			dialogueChars++
		}
	}

	shortParas := 0
	for _, p := range paragraphs {
		if countNonSpaceRunes(p) <= 45 {
			shortParas++
		}
	}

	sentCount := 0
	inSent := false
	for _, r := range normalized {
		if unicode.IsSpace(r) && r != '\n' {
			continue
		}
		switch r {
		case '。', '！', '？', '!', '?', '…', '\n':
			if inSent {
				sentCount++
				inSent = false
			}
		default:
			inSent = true
		}
	}
	if inSent {
		sentCount++
	}
	if sentCount == 0 && totalChars > 0 {
		sentCount = 1
	}

	avgSent := 0.0
	if sentCount > 0 {
		avgSent = math.Round((float64(totalChars)/float64(sentCount))*10) / 10
	}
	dialogueRatio := 0.0
	if totalChars > 0 {
		dialogueRatio = math.Round((float64(dialogueChars)/float64(totalChars))*1000) / 10
	}
	shortRatio := 0.0
	if len(paragraphs) > 0 {
		shortRatio = math.Round((float64(shortParas)/float64(len(paragraphs)))*1000) / 10
	}

	return model.StyleMetrics{
		CharCount:      totalChars,
		ParagraphCount: len(paragraphs),
		AvgSentenceLen: avgSent,
		DialogueRatio:  dialogueRatio,
		ShortParaRatio: shortRatio,
	}
}

func countNonSpaceRunes(s string) int {
	n := 0
	for _, r := range s {
		if !unicode.IsSpace(r) {
			n++
		}
	}
	return n
}

func truncateRunes(s string, maxRunes int) string {
	r := []rune(s)
	if len(r) <= maxRunes {
		return s
	}
	return string(r[:maxRunes])
}

func (o *Orchestrator) RunStyleClone(ctx context.Context, projectID, samples string) (model.StyleCloneResult, error) {
	trimmed := strings.TrimSpace(samples)
	if trimmed == "" {
		return model.StyleCloneResult{}, fmt.Errorf("请先粘贴至少一段参考样章")
	}

	metrics := ComputeStyleMetrics(trimmed)
	excerpt := truncateRunes(trimmed, 6000)
	userMsg := fmt.Sprintf(
		"# 量化文风参考\n- 样章字数：%d · 段落数：%d · 平均句长：%.1f 字 · 对话占比：%.1f%% · 短段占比：%.1f%%\n\n# 样章原文\n%s",
		metrics.CharCount, metrics.ParagraphCount, metrics.AvgSentenceLen, metrics.DialogueRatio, metrics.ShortParaRatio, excerpt,
	)

	res, err := o.router.CompleteRole(ctx, projectID, "", "planner", styleCloneSystemPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true)
	if err != nil {
		return model.StyleCloneResult{}, err
	}

	parsed, err := ExtractJSON[model.StyleCloneResult](res.Content)
	if err != nil {
		return model.StyleCloneResult{}, fmt.Errorf("文风指纹解析失败: %w", err)
	}
	if parsed.SignatureTechniques == nil {
		parsed.SignatureTechniques = []string{}
	}
	parsed.Metrics = metrics
	return parsed, nil
}
