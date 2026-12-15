package api

import (
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"storyforge/backend/internal/export"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
)

func maskKey(k string) string {
	if k == "" {
		return ""
	}
	if len(k) <= 8 {
		return "****"
	}
	return k[:3] + "****" + k[len(k)-4:]
}

func sanitizeProvider(p model.LLMProvider) model.LLMProvider {
	p.APIKey = maskKey(p.APIKey)
	return p
}

func (s *Server) handleListProviders(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListProviders(r.Context())
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	for i := range list {
		list[i] = sanitizeProvider(list[i])
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleCreateProvider(w http.ResponseWriter, r *http.Request) {
	var req model.LLMProvider
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.Name == "" || req.BaseURL == "" {
		writeError(w, http.StatusBadRequest, "name and base_url are required")
		return
	}
	created, err := s.store.CreateProvider(r.Context(), req)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, sanitizeProvider(created))
}

func (s *Server) handleUpdateProvider(w http.ResponseWriter, r *http.Request) {
	var req model.LLMProvider
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	id := r.PathValue("id")
	existing, err := s.store.GetProvider(r.Context(), id)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	req.ID = id
	if req.APIKey == "" || strings.Contains(req.APIKey, "****") {
		req.APIKey = existing.APIKey
	}
	updated, err := s.store.UpdateProvider(r.Context(), req)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sanitizeProvider(updated))
}

func (s *Server) handleDeleteProvider(w http.ResponseWriter, r *http.Request) {
	if err := s.store.DeleteProvider(r.Context(), r.PathValue("id")); err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleTestProvider(w http.ResponseWriter, r *http.Request) {
	p, err := s.store.GetProvider(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	var req struct {
		Model string `json:"model"`
	}
	_ = decodeBody(r, &req)
	reply, err := s.router.Client().TestConnection(r.Context(), p, req.Model)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"ok": "true", "reply": reply})
}

func (s *Server) handleSyncProviderModels(w http.ResponseWriter, r *http.Request) {
	p, err := s.store.GetProvider(r.Context(), r.PathValue("id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	models, err := s.router.Client().ListModels(r.Context(), p)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	if len(models) > 0 {
		p.Models = models
		p, err = s.store.UpdateProvider(r.Context(), p)
		if err != nil {
			handleStoreErr(w, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, sanitizeProvider(p))
}

func (s *Server) handleListRoutes(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListRoleRoutes(r.Context())
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleSaveRoutes(w http.ResponseWriter, r *http.Request) {
	var req []model.RoleRoute
	if err := decodeBody(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.SaveRoleRoutes(r.Context(), req); err != nil {
		handleStoreErr(w, err)
		return
	}
	list, err := s.store.ListRoleRoutes(r.Context())
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleListPrompts(w http.ResponseWriter, r *http.Request) {
	list, err := prompt.ListPromptTemplates(r.Context(), s.store)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleSetPrompt(w http.ResponseWriter, r *http.Request) {
	role := r.PathValue("role")
	if !prompt.IsValidRole(role) {
		writeError(w, http.StatusBadRequest, "unknown role: "+role)
		return
	}
	var req struct {
		CustomPrompt string `json:"custom_prompt"`
	}
	if err := decodeBody(r, &req); err != nil && err != io.EOF {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := s.store.SetCustomPrompt(r.Context(), role, req.CustomPrompt); err != nil {
		handleStoreErr(w, err)
		return
	}
	list, err := prompt.ListPromptTemplates(r.Context(), s.store)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleResetPrompt(w http.ResponseWriter, r *http.Request) {
	role := r.PathValue("role")
	if !prompt.IsValidRole(role) {
		writeError(w, http.StatusBadRequest, "unknown role: "+role)
		return
	}
	if err := s.store.ResetCustomPrompt(r.Context(), role); err != nil {
		handleStoreErr(w, err)
		return
	}
	list, err := prompt.ListPromptTemplates(r.Context(), s.store)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, list)
}

func (s *Server) handleGetUsage(w http.ResponseWriter, r *http.Request) {
	stats, err := s.store.GetUsageStats(r.Context(), r.URL.Query().Get("project_id"))
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, stats)
}

func (s *Server) handleExportProject(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := r.PathValue("id")
	proj, err := s.store.GetProject(ctx, id)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	chapters, err := s.store.ListChapters(ctx, id)
	if err != nil {
		handleStoreErr(w, err)
		return
	}
	format := r.URL.Query().Get("format")
	if format == "" {
		format = "md"
	}

	if format == "epub" {
		data, err := export.BuildEPUB(proj, chapters)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "epub build failed: "+err.Error())
			return
		}
		esc := url.PathEscape(proj.Title + ".epub")
		w.Header().Set("Content-Type", "application/epub+zip")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="book.epub"; filename*=UTF-8''%s`, esc))
		_, _ = w.Write(data)
		return
	}

	if format == "docx" {
		data, err := export.BuildDOCX(proj, chapters)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "docx build failed: "+err.Error())
			return
		}
		esc := url.PathEscape(proj.Title + ".docx")
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="book.docx"; filename*=UTF-8''%s`, esc))
		_, _ = w.Write(data)
		return
	}

	if format == "json" {
		rules, _ := s.store.ListWorldRules(ctx, id)
		chars, _ := s.store.ListCharacters(ctx, id)
		items, _ := s.store.ListItems(ctx, id)
		skills, _ := s.store.ListSkills(ctx, id)
		timeline, _ := s.store.ListTimelineEvents(ctx, id)
		hooks, _ := s.store.ListPlotHooks(ctx, id)
		volumes, _ := s.store.ListVolumes(ctx, id)
		esc := url.PathEscape(proj.Title + "-backup.json")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="lorebook-backup.json"; filename*=UTF-8''%s`, esc))
		writeJSON(w, http.StatusOK, map[string]any{
			"project":         proj,
			"world_rules":     rules,
			"characters":      chars,
			"items":           items,
			"skills":          skills,
			"timeline_events": timeline,
			"plot_hooks":      hooks,
			"volumes":         volumes,
			"chapters":        chapters,
		})
		return
	}

	var b strings.Builder
	if format == "md" {
		fmt.Fprintf(&b, "# %s\n\n> %s | %s\n\n", proj.Title, proj.Genre, proj.POV)
	} else {
		fmt.Fprintf(&b, "%s\n====================\n\n", proj.Title)
	}
	for _, ch := range chapters {
		text := ch.CanonContent
		if text == "" {
			text = ch.DraftContent
		}
		if text == "" {
			continue
		}
		if format == "md" {
			fmt.Fprintf(&b, "## 第%d章 %s\n\n%s\n\n", ch.ChapterNumber, ch.Title, text)
		} else {
			fmt.Fprintf(&b, "第%d章 %s\n\n%s\n\n", ch.ChapterNumber, ch.Title, text)
		}
	}

	ext := "md"
	if format == "txt" {
		ext = "txt"
	}
	esc := url.PathEscape(proj.Title + "." + ext)
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="book.%s"; filename*=UTF-8''%s`, ext, esc))
	_, _ = w.Write([]byte(b.String()))
}
