package api

import (
	"io"
	"log"
	"net/http"

	"storyforge/backend/internal/agent"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
)

// --- Topology & Relations ---

func (s *Server) handleGetTopology(w http.ResponseWriter, r *http.Request) {
	graph, err := s.store.GetTopologyGraph(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, graph)
}

func (s *Server) handleCreateRelation(w http.ResponseWriter, r *http.Request) {
	var req model.EntityRelation
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	req.ProjectID = r.PathValue("id")
	out, err := s.store.CreateRelation(r.Context(), req)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) handleUpdateRelation(w http.ResponseWriter, r *http.Request) {
	var req model.EntityRelation
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	req.ID = r.PathValue("id")
	out, err := s.store.UpdateRelation(r.Context(), req)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleDeleteRelation(w http.ResponseWriter, r *http.Request) {
	if err := s.store.DeleteRelation(r.Context(), r.PathValue("id")); err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleAIRelationMine(w http.ResponseWriter, r *http.Request) {
	rels, err := s.orch.RunRelationMiner(r.Context(), r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rels)
}

// --- Immersive Walk / Interview / Timeline Simulation ---

func (s *Server) handleListWalks(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListWalkSessions(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateWalk(w http.ResponseWriter, r *http.Request) {
	var req model.WalkSession
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	req.ProjectID = r.PathValue("id")
	out, err := s.store.CreateWalkSession(r.Context(), req)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (s *Server) handleGetWalk(w http.ResponseWriter, r *http.Request) {
	ws, err := s.store.GetWalkSession(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ws)
}

func (s *Server) handleDeleteWalk(w http.ResponseWriter, r *http.Request) {
	if err := s.store.DeleteWalkSession(r.Context(), r.PathValue("id")); err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleGetWalkContext(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	snap, err := s.store.BuildWalkContextSnapshot(
		r.Context(),
		r.PathValue("id"),
		q.Get("chapter_id"),
		q.Get("persona"),
		q.Get("session_id"),
	)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, snap)
}

func (s *Server) handleSetWalkRuleMode(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RuleMode string `json:"rule_mode"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	ws, err := s.store.GetWalkSession(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	if req.RuleMode == "free" {
		ws.RuleMode = "free"
	} else {
		ws.RuleMode = "strict_ooc"
	}
	updated, err := s.store.UpdateWalkSession(r.Context(), ws)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleWalkTurnSSE(w http.ResponseWriter, r *http.Request) {
	var req agent.WalkTurnRequest
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	ws, err := s.orch.RunWalkTurnStreamWithCallbacks(r.Context(), r.PathValue("id"), req, llm.StreamCallbacks{
		OnDelta: func(delta string) error {
			writeSSEEvent(w, flusher, "delta", map[string]string{"text": delta})
			return nil
		},
		OnThinking: func(think string) error {
			writeSSEEvent(w, flusher, "thinking", map[string]string{"text": think})
			return nil
		},
	})
	if err != nil {
		log.Printf("[walk.turn] session=%s error: %v", r.PathValue("id"), err)
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", ws)
}

func (s *Server) handleWalkRewind(w http.ResponseWriter, r *http.Request) {
	ws, err := s.orch.RewindWalkSession(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, ws)
}

func (s *Server) handleWalkComposeSSE(w http.ResponseWriter, r *http.Request) {
	var req agent.WalkComposeRequest
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	ch, err := s.orch.RunWalkComposeStreamWithCallbacks(r.Context(), r.PathValue("id"), req, llm.StreamCallbacks{
		OnDelta: func(delta string) error {
			writeSSEEvent(w, flusher, "delta", map[string]string{"text": delta})
			return nil
		},
		OnThinking: func(think string) error {
			writeSSEEvent(w, flusher, "thinking", map[string]string{"text": think})
			return nil
		},
	})
	if err != nil {
		log.Printf("[walk.compose] session=%s error: %v", r.PathValue("id"), err)
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", ch)
}

func (s *Server) handleWalkHarvest(w http.ResponseWriter, r *http.Request) {
	ws, err := s.orch.RunWalkHarvest(r.Context(), r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, ws)
}

func (s *Server) handleWalkApplyHarvest(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	ws, err := s.store.GetWalkSession(ctx, r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	var req struct {
		ChapterID    string                   `json:"chapter_id"`
		ChapterTitle string                   `json:"chapter_title"`
		ApplyBible   bool                     `json:"apply_bible"`
		ApplyMemo    bool                     `json:"apply_memo"`
		Harvest      *model.WalkHarvestResult `json:"harvest"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	h := req.Harvest
	if h == nil {
		h = ws.Harvest
	}
	if h == nil {
		writeError(w, http.StatusBadRequest, "no harvest data available")
		return
	}

	if req.ApplyBible {
		draft := model.ArchitectDraft{
			WorldRules:     h.WorldRules,
			Characters:     h.Characters,
			Items:          h.Items,
			Skills:         h.Skills,
			TimelineEvents: h.TimelineEvents,
			PlotHooks:      h.PlotHooks,
		}
		if err := s.store.ApplyArchitectDraft(ctx, ws.ProjectID, draft); err != nil {
			handleStoreErr(w, err)
			return
		}
		// Resolve names to IDs for newly harvested relations
		if len(h.Relations) > 0 {
			graph, _ := s.store.GetTopologyGraph(ctx, ws.ProjectID)
			nameToNode := map[string]model.TopologyNode{}
			idExists := map[string]bool{}
			for _, n := range graph.Nodes {
				nameToNode[n.Label] = n
				idExists[n.ID] = true
			}
			var resolved []model.EntityRelation
			for _, rel := range h.Relations {
				if !idExists[rel.SourceID] {
					if n, ok := nameToNode[rel.SourceID]; ok {
						rel.SourceID = n.ID
						rel.SourceType = n.Type
					}
				}
				if !idExists[rel.TargetID] {
					if n, ok := nameToNode[rel.TargetID]; ok {
						rel.TargetID = n.ID
						rel.TargetType = n.Type
					}
				}
				if idExists[rel.SourceID] && idExists[rel.TargetID] {
					resolved = append(resolved, rel)
				}
			}
			if len(resolved) > 0 {
				_ = s.store.ApplyRelations(ctx, ws.ProjectID, resolved)
			}
		}
	}

	var targetChapter *model.Chapter
	if req.ApplyMemo && h.ChapterMemo != "" {
		cid := req.ChapterID
		if cid == "" {
			cid = ws.ChapterID
		}
		if cid == "" {
			title := req.ChapterTitle
			if title == "" {
				title = ws.Title
			}
			created, err := s.store.CreateChapter(ctx, model.Chapter{
				ProjectID: ws.ProjectID,
				Title:     title,
				Memo:      h.ChapterMemo,
			})
			if err != nil {
				handleStoreErr(w, err)
				return
			}
			targetChapter = &created
		} else {
			updated, err := s.store.SaveChapterMemo(ctx, cid, h.ChapterMemo)
			if err != nil {
				handleStoreErr(w, err)
				return
			}
			targetChapter = &updated
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"applied_bible": req.ApplyBible,
		"chapter":       targetChapter,
	})
}
