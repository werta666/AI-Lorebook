package store

import (
	"context"
	"math"
	"strings"
	"unicode"

	"storyforge/backend/internal/model"
)

var (
	highTensionTerms = []string{
		"杀", "血", "剑", "刀", "死", "追", "逃", "战", "爆", "碎", "刺", "毒", "伏", "暗算",
		"危机", "逼近", "质问", "对峙", "揭穿", "背叛", "失踪", "灭口", "反杀", "崩溃", "警告", "冷笑", "破阵", "异变", "嘶吼",
	}
	positivePayoffTerms = []string{
		"突破", "胜利", "得手", "真相", "破局", "救出", "化解", "收获", "成功", "觉醒", "晋升", "反转", "压制", "查明", "结盟", "笑",
	}
	oppressiveCrisisTerms = []string{
		"重伤", "被困", "死局", "绝望", "围攻", "失手", "叛变", "中毒", "追杀", "惨烈", "崩塌", "危机", "枯竭", "拷问", "压迫",
	}
)

// ComputeProjectPacing deterministically analyzes chapter conflict tension, emotion polarity,
// dialogue ratio, hook activity, and flat-stretch warnings across the project.
func (s *Store) ComputeProjectPacing(ctx context.Context, projectID string) ([]model.ChapterPacingPoint, error) {
	chapters, err := s.ListChapters(ctx, projectID)
	if err != nil {
		return nil, err
	}
	hooks, err := s.ListPlotHooks(ctx, projectID)
	if err != nil {
		return nil, err
	}

	plantedByCh := make(map[int]int)
	resolvedByCh := make(map[int]int)
	for _, h := range hooks {
		if h.PlantedChapter > 0 {
			plantedByCh[h.PlantedChapter]++
		}
		if h.ResolvedChapter > 0 {
			resolvedByCh[h.ResolvedChapter]++
		}
	}

	points := make([]model.ChapterPacingPoint, 0, len(chapters))
	for _, ch := range chapters {
		text := strings.TrimSpace(ch.CanonContent)
		if text == "" {
			text = strings.TrimSpace(ch.DraftContent)
		}
		isOutlineOnly := false
		if text == "" {
			text = strings.TrimSpace(ch.Outline)
			isOutlineOnly = true
		}

		wc := CountWords(ch.CanonContent)
		if wc == 0 {
			wc = CountWords(ch.DraftContent)
		}

		dlgRatio, shortRatio := computeLocalCadence(text)
		tension, polarity := scoreTextTensionAndPolarity(text, plantedByCh[ch.ChapterNumber], resolvedByCh[ch.ChapterNumber], dlgRatio, shortRatio, isOutlineOnly)

		points = append(points, model.ChapterPacingPoint{
			ChapterID:       ch.ID,
			ChapterNumber:   ch.ChapterNumber,
			Title:           ch.Title,
			Status:          ch.Status,
			WordCount:       wc,
			DialogueRatio:   dlgRatio,
			ShortParaRatio:  shortRatio,
			TensionScore:    tension,
			EmotionPolarity: polarity,
			HookPlanted:     plantedByCh[ch.ChapterNumber],
			HookResolved:    resolvedByCh[ch.ChapterNumber],
		})
	}

	// Detect flat pacing runs: >= 3 consecutive written chapters below 42 tension or within 10-pt spread
	writtenIdx := make([]int, 0, len(points))
	for i, p := range points {
		if p.WordCount > 0 {
			writtenIdx = append(writtenIdx, i)
		}
	}
	if len(writtenIdx) >= 3 {
		for k := 0; k <= len(writtenIdx)-3; k++ {
			i0, i1, i2 := writtenIdx[k], writtenIdx[k+1], writtenIdx[k+2]
			t0, t1, t2 := points[i0].TensionScore, points[i1].TensionScore, points[i2].TensionScore
			hi := max(t0, max(t1, t2))
			lo := min(t0, min(t1, t2))
			if (t0 < 42 && t1 < 42 && t2 < 42) || (hi-lo < 10) {
				points[i0].FlatWarning = true
				points[i1].FlatWarning = true
				points[i2].FlatWarning = true
			}
		}
	}
	return points, nil
}

func computeLocalCadence(text string) (dialogueRatio, shortParaRatio float64) {
	if strings.TrimSpace(text) == "" {
		return 0, 0
	}
	normalized := strings.ReplaceAll(text, "\r\n", "\n")
	lines := strings.Split(normalized, "\n")
	var paras []string
	for _, l := range lines {
		if t := strings.TrimSpace(l); t != "" {
			paras = append(paras, t)
		}
	}
	totalChars := 0
	dialogueChars := 0
	var inQuote rune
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
	for _, p := range paras {
		n := 0
		for _, r := range p {
			if !unicode.IsSpace(r) {
				n++
			}
		}
		if n <= 45 {
			shortParas++
		}
	}
	if totalChars > 0 {
		dialogueRatio = math.Round((float64(dialogueChars)/float64(totalChars))*1000) / 10
	}
	if len(paras) > 0 {
		shortParaRatio = math.Round((float64(shortParas)/float64(len(paras)))*1000) / 10
	}
	return dialogueRatio, shortParaRatio
}

func scoreTextTensionAndPolarity(text string, hookPlanted, hookResolved int, dlgRatio, shortRatio float64, outlineOnly bool) (int, int) {
	if strings.TrimSpace(text) == "" {
		return 15, 0
	}
	charCount := max(1, len([]rune(strings.ReplaceAll(text, " ", ""))))

	exclam := strings.Count(text, "！") + strings.Count(text, "!")
	quest := strings.Count(text, "？") + strings.Count(text, "?")
	breaks := strings.Count(text, "——") + strings.Count(text, "……")

	tensionHits := countTermListHits(text, highTensionTerms)
	posHits := countTermListHits(text, positivePayoffTerms)
	negHits := countTermListHits(text, oppressiveCrisisTerms)

	scale := 1000.0 / float64(max(120, charCount))
	if outlineOnly {
		scale = 1.6
	}

	rawTension := 24.0 +
		float64(tensionHits)*scale*6.5 +
		float64(exclam*2+quest+breaks)*scale*3.5 +
		shortRatio*0.22 +
		math.Min(15.0, dlgRatio*0.25) +
		float64(hookPlanted+hookResolved)*7.0

	tension := int(math.Round(rawTension))
	if tension < 10 {
		tension = 10
	}
	if tension > 100 {
		tension = 100
	}

	rawPol := float64(posHits-negHits)*scale*18.0 + float64(hookResolved)*14.0 - float64(hookPlanted)*5.0
	pol := int(math.Round(rawPol))
	if pol < -100 {
		pol = -100
	}
	if pol > 100 {
		pol = 100
	}
	return tension, pol
}

func countTermListHits(text string, terms []string) int {
	total := 0
	for _, t := range terms {
		total += strings.Count(text, t)
	}
	return total
}
