package api

import (
	"io"
	"net/http"
	"strings"

	"storyforge/backend/internal/agent"
	"storyforge/backend/internal/model"
)

func (s *Server) handleAIBibleChatSSE(w http.ResponseWriter, r *http.Request) {
	var req model.BibleChatRequest
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if strings.TrimSpace(req.Message) == "" {
		writeError(w, http.StatusBadRequest, "message is required")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	flusher, _ := w.(http.Flusher)

	res, err := s.orch.RunBibleAssistant(r.Context(), r.PathValue("id"), req, agent.BibleAssistantCallbacks{
		OnStatus: func(msg string, batch int) {
			writeSSEEvent(w, flusher, "status", map[string]any{
				"message": msg,
				"batch":   batch,
			})
		},
		OnBatch: func(info agent.BibleBatchProgress) {
			writeSSEEvent(w, flusher, "batch", info)
		},
	})
	if err != nil {
		writeSSEEvent(w, flusher, "error", map[string]string{"error": err.Error()})
		return
	}
	writeSSEEvent(w, flusher, "done", res)
}

func (s *Server) handleAIBibleChatApply(w http.ResponseWriter, r *http.Request) {
	var patch model.BiblePatch
	if err := decodeBody(r, &patch); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	res, err := s.store.ApplyBiblePatch(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}
