package api

import (
	"io"
	"net/http"
	"strings"

	"storyforge/backend/internal/agent"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
)

func (s *Server) handleContextPreview(w http.ResponseWriter, r *http.Request) {
	out, err := prompt.BuildChapterContext(r.Context(), s.store, r.PathValue("id"), r.URL.Query().Get("q"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleAIProjectIdeate(w http.ResponseWriter, r *http.Request) {
	var req model.ProjectIdeateRequest
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	out, err := s.orch.RunProjectIdeate(r.Context(), req)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleAIArchitect(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Brief string `json:"brief"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	draft, err := s.orch.RunArchitect(r.Context(), r.PathValue("id"), req.Brief)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, draft)
}

func (s *Server) handleAIArchitectApply(w http.ResponseWriter, r *http.Request) {
	var draft model.ArchitectDraft
	if err := decodeBody(r, &draft); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.ApplyArchitectDraft(r.Context(), r.PathValue("id"), draft); err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"applied": true})
}

func (s *Server) handleAIPlan(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Instruction string `json:"instruction"`
		SearchQuery string `json:"search_query"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	ch, err := s.orch.RunPlanner(r.Context(), r.PathValue("id"), req.Instruction, req.SearchQuery)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, ch)
}

func (s *Server) handleAIWriteSSE(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Instruction string `json:"instruction"`
		SearchQuery string `json:"search_query"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	ch, err := s.orch.RunWriterStreamWithCallbacks(r.Context(), r.PathValue("id"), req.Instruction, req.SearchQuery, llm.StreamCallbacks{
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
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", ch)
}

func (s *Server) handleAIAudit(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SearchQuery string `json:"search_query"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	ch, err := s.orch.RunAuditor(r.Context(), r.PathValue("id"), req.SearchQuery)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, ch)
}

func (s *Server) handleAISurgicalFix(w http.ResponseWriter, r *http.Request) {
	var req struct {
		FindingCodes []string `json:"finding_codes"`
		Instruction  string   `json:"instruction"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	chID := r.PathValue("id")
	ch, err := s.store.GetChapter(r.Context(), chID)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	if ch.AuditReport == nil || len(ch.AuditReport.Findings) == 0 {
		writeError(w, http.StatusBadRequest, "请先执行审稿生成问题单")
		return
	}
	var matched []model.AuditFinding
	if len(req.FindingCodes) == 0 {
		matched = ch.AuditReport.Findings
	} else {
		want := make(map[string]bool, len(req.FindingCodes))
		for _, code := range req.FindingCodes {
			want[code] = true
		}
		for _, f := range ch.AuditReport.Findings {
			if want[f.Code] {
				matched = append(matched, f)
			}
		}
	}
	if len(matched) == 0 {
		writeError(w, http.StatusBadRequest, "未找到匹配的问题项")
		return
	}
	updated, err := s.orch.RunSurgicalFix(r.Context(), chID, matched, req.Instruction, llm.StreamCallbacks{})
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleAIReviseSSE(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Mode         string   `json:"mode"`
		FindingCodes []string `json:"finding_codes"`
		Instruction  string   `json:"instruction"`
		SearchQuery  string   `json:"search_query"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	ch, err := s.orch.RunReviserStreamWithCallbacks(r.Context(), r.PathValue("id"), req.Mode, req.FindingCodes, req.Instruction, req.SearchQuery, llm.StreamCallbacks{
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
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", ch)
}

func (s *Server) handleAIInlineSSE(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SelectedText string `json:"selected_text"`
		Action       string `json:"action"`
		Instruction  string `json:"instruction"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	rewritten, err := s.orch.RunInlineReviseStream(r.Context(), r.PathValue("id"), req.SelectedText, req.Action, req.Instruction, llm.StreamCallbacks{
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
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", map[string]string{"text": rewritten})
}

func (s *Server) handleAIContinueSSE(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PrefixText  string `json:"prefix_text"`
		SuffixText  string `json:"suffix_text"`
		Instruction string `json:"instruction"`
		TargetWords int    `json:"target_words"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	cont, err := s.orch.RunContinueStream(r.Context(), r.PathValue("id"), req.PrefixText, req.SuffixText, req.Instruction, req.TargetWords, llm.StreamCallbacks{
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
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", map[string]string{"text": cont})
}

func (s *Server) handleAISettle(w http.ResponseWriter, r *http.Request) {
	ch, err := s.orch.RunSettler(r.Context(), r.PathValue("id"))
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, ch)
}

func (s *Server) handleCommitChapter(w http.ResponseWriter, r *http.Request) {
	var diff model.StateDiff
	if err := decodeBody(r, &diff); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	res, err := s.store.CommitChapter(r.Context(), r.PathValue("id"), diff)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleAIAutopilotSSE(w http.ResponseWriter, r *http.Request) {
	var req agent.AutopilotRequest
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	summary, err := s.orch.RunAutopilot(r.Context(), r.PathValue("id"), req, agent.AutopilotHooks{
		OnEvent: func(event string, payload any) {
			writeSSEEvent(w, flusher, event, payload)
		},
	})
	if err != nil {
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", summary)
}

func (s *Server) handleAIStyleClone(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Samples string `json:"samples"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	res, err := s.orch.RunStyleClone(r.Context(), r.PathValue("id"), req.Samples)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleAIDraftVariants(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Instruction string   `json:"instruction"`
		SearchQuery string   `json:"search_query"`
		Count       int      `json:"count"`
		Angles      []string `json:"angles"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	variants, err := s.orch.RunDraftVariants(r.Context(), r.PathValue("id"), req.Instruction, req.SearchQuery, req.Count, req.Angles)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, variants)
}

func (s *Server) handleAIBookDeconstruct(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Samples        string `json:"samples"`
		TargetChapters int    `json:"target_chapters"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	res, err := s.orch.RunBookDeconstruct(r.Context(), r.PathValue("id"), req.Samples, req.TargetChapters)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleAIBookDeconstructApply(w http.ResponseWriter, r *http.Request) {
	var req model.BookDeconstructResult
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	vol, chaps, err := s.orch.ApplyDeconstructToProject(r.Context(), r.PathValue("id"), req)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"volume":   vol,
		"chapters": chaps,
	})
}

func (s *Server) handleGetProjectPacing(w http.ResponseWriter, r *http.Request) {
	points, err := s.store.ComputeProjectPacing(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, points)
}

func (s *Server) handleStartAutopilotJob(w http.ResponseWriter, r *http.Request) {
	var req agent.AutopilotRequest
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	job, err := s.autoMgr.Start(r.Context(), r.PathValue("id"), req)
	if err != nil {
		status := http.StatusBadRequest
		if strings.Contains(err.Error(), "已有运行中") {
			status = http.StatusConflict
		}
		writeError(w, status, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, job)
}

func (s *Server) handleListAutopilotJobs(w http.ResponseWriter, r *http.Request) {
	jobs, err := s.autoMgr.List(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, jobs)
}

func (s *Server) handleCancelAutopilotJob(w http.ResponseWriter, r *http.Request) {
	job, err := s.autoMgr.Cancel(r.Context(), r.PathValue("jobId"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, job)
}

func (s *Server) handleResumeAutopilotJob(w http.ResponseWriter, r *http.Request) {
	job, err := s.autoMgr.Resume(r.Context(), r.PathValue("jobId"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, job)
}
