package agent

import (
	"context"
	"fmt"
	"strings"

	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
)

const bookDeconstructSystemPrompt = `你是资深网文主编与叙事结构拆书专家。
请深入拆解用户提供的参考小说文本，提取可直接复用到新卷纲与章纲的商业化叙事骨架，严格输出如下 JSON（不要输出 Markdown 以外的解释）：
{
  "genre_formula": "12-30字的核心卖点公式，例如：宗门悬疑探案 + 信息差反杀 + 残器成长",
  "golden_three": ["第1拍开篇钩子结构", "第2拍压迫危机建立", "第3拍局部爽点/破局兑现"],
  "cliffhanger_patterns": ["章尾卡点公式1", "章尾卡点公式2", "章尾卡点公式3"],
  "pacing_rhythm": "50-120字的节奏律动总结：抑扬频率、对话与动作交替占比、爽点间距",
  "character_roles": ["核心角色功能位1", "功能位2", "功能位3"],
  "volume_template": {
    "title": "可复用卷纲标题模板",
    "summary": "60-140字本卷矛盾递进逻辑",
    "irreversible_change": "本卷末尾不可逆转的世界/阵营代价"
  },
  "chapter_blueprints": [
    {
      "chapter_offset": 1,
      "title": "对应位置示例章名",
      "outline": "50-100字单章推进目标、冲突与反转",
      "hook_formula": "本集结尾悬念卡点写法",
      "target_tension": 68
    }
  ]
}`

// RunBookDeconstruct reverse-engineers genre formula, hooks, pacing rhythm, and chapter blueprints from sample excerpts.
func (o *Orchestrator) RunBookDeconstruct(ctx context.Context, projectID, samples string, targetChapters int) (model.BookDeconstructResult, error) {
	trimmed := strings.TrimSpace(samples)
	if trimmed == "" {
		return model.BookDeconstructResult{}, fmt.Errorf("请先粘贴至少一段需要拆解的标杆章节文本")
	}
	if targetChapters < 3 {
		targetChapters = 4
	}
	if targetChapters > 6 {
		targetChapters = 6
	}

	metrics := ComputeStyleMetrics(trimmed)
	excerpt := truncateRunes(trimmed, 8000)
	userMsg := fmt.Sprintf(
		"# 量化文风参考\n- 字数：%d · 段落：%d · 平均句长：%.1f 字 · 对话占比：%.1f%% · 短段占比：%.1f%%\n- 请生成 %d 集连续章节结构蓝图（chapter_blueprints 数量为 %d）。\n\n# 拆书原文样本\n%s",
		metrics.CharCount, metrics.ParagraphCount, metrics.AvgSentenceLen, metrics.DialogueRatio, metrics.ShortParaRatio,
		targetChapters, targetChapters, excerpt,
	)

	res, err := o.router.CompleteRole(ctx, projectID, "", "planner", bookDeconstructSystemPrompt, []llm.Message{
		{Role: "user", Content: userMsg},
	}, true)
	if err != nil {
		return model.BookDeconstructResult{}, err
	}

	parsed, err := ExtractJSON[model.BookDeconstructResult](res.Content)
	if err != nil {
		return model.BookDeconstructResult{}, fmt.Errorf("拆书结构解析失败: %w", err)
	}
	if parsed.GoldenThree == nil {
		parsed.GoldenThree = []string{}
	}
	if parsed.CliffhangerPatterns == nil {
		parsed.CliffhangerPatterns = []string{}
	}
	if parsed.CharacterRoles == nil {
		parsed.CharacterRoles = []string{}
	}
	if parsed.ChapterBlueprints == nil {
		parsed.ChapterBlueprints = []model.DeconstructBlueprint{}
	}
	for i := range parsed.ChapterBlueprints {
		if parsed.ChapterBlueprints[i].ChapterOffset <= 0 {
			parsed.ChapterBlueprints[i].ChapterOffset = i + 1
		}
		if parsed.ChapterBlueprints[i].TargetTension <= 0 {
			parsed.ChapterBlueprints[i].TargetTension = 60
		}
	}
	parsed.Metrics = metrics
	return parsed, nil
}

// ApplyDeconstructToProject materializes a deconstructed volume template + chapter blueprints into the project store.
func (o *Orchestrator) ApplyDeconstructToProject(ctx context.Context, projectID string, res model.BookDeconstructResult) (model.Volume, []model.Chapter, error) {
	existingVols, err := o.store.ListVolumes(ctx, projectID)
	if err != nil {
		return model.Volume{}, nil, err
	}
	volTitle := strings.TrimSpace(res.VolumeTemplate.Title)
	if volTitle == "" {
		volTitle = "拆书结构复用卷"
	}
	summary := strings.TrimSpace(res.VolumeTemplate.Summary)
	if summary == "" {
		summary = res.PacingRhythm
	}

	createdVol, err := o.store.CreateVolume(ctx, model.Volume{
		ProjectID:          projectID,
		SortOrder:          len(existingVols) + 1,
		Title:              volTitle,
		Summary:            summary,
		EndState:           strings.TrimSpace(res.GenreFormula),
		IrreversibleChange: strings.TrimSpace(res.VolumeTemplate.IrreversibleChange),
	})
	if err != nil {
		return model.Volume{}, nil, err
	}

	existingChaps, err := o.store.ListChapterMetas(ctx, projectID)
	if err != nil {
		return createdVol, nil, err
	}
	nextNum := 1
	for _, c := range existingChaps {
		if c.ChapterNumber >= nextNum {
			nextNum = c.ChapterNumber + 1
		}
	}

	createdChaps := make([]model.Chapter, 0, len(res.ChapterBlueprints))
	for _, bp := range res.ChapterBlueprints {
		title := strings.TrimSpace(bp.Title)
		if title == "" {
			title = fmt.Sprintf("待命名章节 %d", nextNum)
		}
		outline := strings.TrimSpace(bp.Outline)
		if strings.TrimSpace(bp.HookFormula) != "" {
			if outline != "" {
				outline += "\n"
			}
			outline += "【章尾卡点】" + strings.TrimSpace(bp.HookFormula)
		}
		ch, err := o.store.CreateChapter(ctx, model.Chapter{
			ProjectID:     projectID,
			VolumeID:      createdVol.ID,
			ChapterNumber: nextNum,
			Title:         title,
			Outline:       outline,
			Status:        "planned",
		})
		if err != nil {
			return createdVol, createdChaps, err
		}
		createdChaps = append(createdChaps, ch)
		nextNum++
	}
	return createdVol, createdChaps, nil
}
