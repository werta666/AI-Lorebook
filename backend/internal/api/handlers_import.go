package api

import (
	"net/http"

	"storyforge/backend/internal/model"
)

func (s *Server) handleImportManuscript(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Text          string `json:"text"`
		VolumeID      string `json:"volume_id"`
		MarkCommitted bool   `json:"mark_committed"`
	}
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid json: "+err.Error())
		return
	}
	chapters, err := s.store.ImportManuscript(r.Context(), r.PathValue("id"), req.VolumeID, req.Text, req.MarkCommitted)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"imported": len(chapters),
		"chapters": chapters,
	})
}

func (s *Server) handleImportProjectJSON(w http.ResponseWriter, r *http.Request) {
	var backup model.ProjectBackup
	if err := decodeBody(r, &backup); err != nil {
		writeError(w, http.StatusBadRequest, "invalid backup json: "+err.Error())
		return
	}
	proj, err := s.store.ImportProjectBackup(r.Context(), backup)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, proj)
}

func (s *Server) handleSeedDemoProject(w http.ResponseWriter, r *http.Request) {
	proj, err := s.store.SeedDemoProject(r.Context())
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, proj)
}
