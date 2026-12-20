package store

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"storyforge/backend/internal/model"
)

func ClassifyItemDurability(it model.Item) string {
	joined := it.Category + "|" + it.Name + "|" + it.Description
	for _, kw := range []string{"丹药", "丹", "丸", "药", "符", "箓", "消耗", "一次性", "毒", "引信"} {
		if strings.Contains(joined, kw) {
			return "consumable"
		}
	}
	return "durable"
}

func matchPersonaChar(chars []model.Character, personaName string) *model.Character {
	p := strings.TrimSpace(personaName)
	if p == "" {
		return nil
	}
	for i := range chars {
		if chars[i].Name == p {
			return &chars[i]
		}
	}
	for i := range chars {
		if strings.Contains(chars[i].Name, p) {
			return &chars[i]
		}
		for _, al := range chars[i].Aliases {
			if al == p {
				return &chars[i]
			}
		}
	}
	return nil
}

type snapPayload struct {
	Items []struct {
		ID       string `json:"id"`
		Name     string `json:"name"`
		Quantity int    `json:"quantity"`
		Status   string `json:"status"`
	} `json:"items"`
}

func (s *Store) BuildWalkContextSnapshot(ctx context.Context, projectID, chapterID, personaName, sessionID string) (model.WalkContextSnapshot, error) {
	out := model.WalkContextSnapshot{
		Items:      []model.WalkContextItem{},
		Skills:     []model.Skill{},
		Quests:     []model.WalkContextQuest{},
		Ties:       []model.WalkContextTie{},
		Storylines: []model.Storyline{},
		OOCState: NormalizeWalkState(model.WalkSessionState{
			MaxOOC: 5,
		}),
	}

	proj, err := s.GetProject(ctx, projectID)
	if err != nil {
		return out, err
	}
	chapters, _ := s.ListChapterMetas(ctx, projectID)
	volumes, _ := s.ListVolumes(ctx, projectID)
	chars, _ := s.ListCharacters(ctx, projectID)
	items, _ := s.ListItems(ctx, projectID)
	skills, _ := s.ListSkills(ctx, projectID)
	hooks, _ := s.ListPlotHooks(ctx, projectID)
	snaps, _ := s.ListSnapshots(ctx, projectID)
	graph, _ := s.GetTopologyGraph(ctx, projectID)
	storylines, _ := s.ListStorylines(ctx, projectID)
	if storylines != nil {
		out.Storylines = storylines
	}

	var ws *model.WalkSession
	if sessionID != "" {
		if got, err := s.GetWalkSession(ctx, sessionID); err == nil {
			ws = &got
			out.OOCState = got.State
			if chapterID == "" {
				chapterID = got.ChapterID
			}
			if personaName == "" {
				personaName = got.Persona
			}
		}
	}

	// Determine anchored chapter and volume range
	var anchorCh *model.Chapter
	maxCommitted := 0
	maxNum := 0
	for i := range chapters {
		if chapters[i].ChapterNumber > maxNum {
			maxNum = chapters[i].ChapterNumber
		}
		if chapters[i].Status == "committed" && chapters[i].ChapterNumber > maxCommitted {
			maxCommitted = chapters[i].ChapterNumber
		}
		if chapterID != "" && chapters[i].ID == chapterID {
			anchorCh = &chapters[i]
		}
	}

	if anchorCh != nil {
		out.ChapterNumber = anchorCh.ChapterNumber
		out.ChapterTitle = anchorCh.Title
		out.ChapterOutline = anchorCh.Outline
		out.MainlineGoal = anchorCh.Outline
		if anchorCh.Summary != "" && out.MainlineGoal == "" {
			out.MainlineGoal = anchorCh.Summary
		}
	} else {
		out.ChapterNumber = maxCommitted + 1
		if out.ChapterNumber <= 0 {
			out.ChapterNumber = 1
		}
		out.ChapterTitle = "推演新章"
		out.MainlineGoal = proj.Brief
	}

	// Match volume & chapter range
	var vol *model.Volume
	for i := range volumes {
		if anchorCh != nil && anchorCh.VolumeID == volumes[i].ID {
			vol = &volumes[i]
			break
		}
	}
	if vol == nil && len(volumes) > 0 {
		vol = &volumes[0]
	}
	if vol != nil {
		out.VolumeTitle = vol.Title
		minC, maxC := 0, 0
		for _, ch := range chapters {
			if ch.VolumeID == vol.ID {
				if minC == 0 || ch.ChapterNumber < minC {
					minC = ch.ChapterNumber
				}
				if ch.ChapterNumber > maxC {
					maxC = ch.ChapterNumber
				}
			}
		}
		if minC > 0 {
			out.VolumeRange = fmt.Sprintf("Ch.%d–Ch.%d", minC, maxC)
		}
		if out.MainlineGoal == "" {
			out.MainlineGoal = vol.Summary
		}
	}

	// Persona & owned gear/skills/ties
	persona := matchPersonaChar(chars, personaName)
	if persona == nil && len(chars) > 0 {
		persona = &chars[0]
	}
	out.Persona = persona

	// Snapshot at chapter < anchorChapterNumber (latest committed prior state)
	var priorItems map[string]struct {
		Quantity int
		Status   string
	}
	for _, sn := range snaps {
		if sn.ChapterNumber < out.ChapterNumber {
			var sp snapPayload
			if json.Unmarshal([]byte(sn.SnapshotJSON), &sp) == nil {
				priorItems = map[string]struct {
					Quantity int
					Status   string
				}{}
				for _, pi := range sp.Items {
					priorItems[pi.ID] = struct {
						Quantity int
						Status   string
					}{Quantity: pi.Quantity, Status: pi.Status}
				}
			}
			break
		}
	}

	for _, it := range items {
		if persona != nil && it.OwnerCharacterID != "" && it.OwnerCharacterID != persona.ID && it.OwnerCharacterID != persona.Name {
			continue
		}
		qty := it.Quantity
		status := it.Status
		if priorItems != nil {
			if pi, ok := priorItems[it.ID]; ok {
				qty = pi.Quantity
				status = pi.Status
			}
		}
		dur := ClassifyItemDurability(it)
		delta := 0
		if ws != nil {
			delta = ws.State.ItemDeltas[it.Name]
		}
		rem := qty + delta
		if rem < 0 {
			rem = 0
		}

		usable := true
		statusLabel := "可用"
		reason := ""
		if dur == "consumable" {
			statusLabel = "一次性 · 可用"
		} else {
			statusLabel = "持久法器 · 可用"
		}

		if status == "consumed" || status == "destroyed" || status == "lost" {
			usable = false
			switch status {
			case "consumed":
				statusLabel = "前章已消耗"
				reason = "正史台账标记已消耗，不可再用"
			case "destroyed":
				statusLabel = "已损毁"
				reason = "正史台账标记已损毁，不可再用"
			case "lost":
				statusLabel = "已遗失"
				reason = "目前不在身边"
			}
		} else if rem <= 0 {
			usable = false
			if delta < 0 {
				statusLabel = "本场已耗尽"
				reason = "本次推演已用光"
			} else {
				statusLabel = "数量为 0"
				reason = "当前余量为 0"
			}
		}

		out.Items = append(out.Items, model.WalkContextItem{
			ID:          it.ID,
			Name:        it.Name,
			Category:    it.Category,
			Grade:       it.Grade,
			Description: it.Description,
			Durability:  dur,
			Quantity:    qty,
			Remaining:   rem,
			Usable:      usable,
			StatusLabel: statusLabel,
			Reason:      reason,
		})
	}

	for _, sk := range skills {
		if persona != nil && sk.OwnerCharacterID != "" && sk.OwnerCharacterID != persona.ID && sk.OwnerCharacterID != persona.Name {
			continue
		}
		out.Skills = append(out.Skills, sk)
	}

	nodeLabels := map[string]string{}
	for _, n := range graph.Nodes {
		nodeLabels[n.ID] = n.Label
	}
	if persona != nil {
		for _, e := range graph.Edges {
			if e.Inferred {
				continue
			}
			if e.SourceID == persona.ID {
				out.Ties = append(out.Ties, model.WalkContextTie{Other: nodeLabels[e.TargetID], Label: e.Label})
			} else if e.TargetID == persona.ID {
				out.Ties = append(out.Ties, model.WalkContextTie{Other: nodeLabels[e.SourceID], Label: e.Label})
			}
		}
	}

	// Chapter-anchored Quests (PlotHooks)
	for _, hk := range hooks {
		q := model.WalkContextQuest{
			ID:                    hk.ID,
			Title:                 hk.Title,
			Premise:               hk.Premise,
			PlantedChapter:        hk.PlantedChapter,
			ExpectedPayoffChapter: hk.ExpectedPayoffChapter,
			ResolvedChapter:       hk.ResolvedChapter,
		}

		if hk.Status == "resolved" && (hk.ResolvedChapter == 0 || hk.ResolvedChapter <= out.ChapterNumber) {
			q.Status = "completed"
			q.StatusLabel = fmt.Sprintf("Ch.%d 已完成", hk.ResolvedChapter)
			q.Note = hk.Notes
		} else if hk.Status == "superseded" {
			q.Status = "completed"
			q.StatusLabel = "已废弃/替代"
		} else if hk.PlantedChapter > out.ChapterNumber || (hk.Status == "seed" && hk.PlantedChapter == 0) {
			q.Status = "locked"
			q.StatusLabel = fmt.Sprintf("Ch.%d 开启（未至）", hk.PlantedChapter)
		} else if hk.ExpectedPayoffChapter > 0 && out.ChapterNumber >= hk.ExpectedPayoffChapter {
			q.Status = "overdue"
			q.StatusLabel = fmt.Sprintf("逾期危急(期Ch.%d)", hk.ExpectedPayoffChapter)
		} else {
			q.Status = "active"
			q.StatusLabel = fmt.Sprintf("进行中(Ch.%d→%d)", hk.PlantedChapter, hk.ExpectedPayoffChapter)
		}

		if ws != nil {
			if ov, ok := ws.State.QuestOverrides[hk.Title]; ok {
				q.Status = ov.Status
				if ov.Note != "" {
					q.Note = ov.Note
				}
				switch ov.Status {
				case "harder":
					q.StatusLabel = "OOC 导致变困难"
				case "failed":
					q.StatusLabel = "支线已失败"
				case "completed":
					q.StatusLabel = "本场已完成"
				}
			}
		}
		out.Quests = append(out.Quests, q)
	}

	return out, nil
}
