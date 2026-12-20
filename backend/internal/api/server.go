package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"storyforge/backend/internal/agent"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/store"
)

type Server struct {
	store     *store.Store
	router    *llm.Router
	orch      *agent.Orchestrator
	autoMgr   *agent.AutopilotManager
	staticDir string
	mux       *http.ServeMux
}

func NewServer(s *store.Store, r *llm.Router, staticDir string) *Server {
	orch := agent.NewOrchestrator(s, r)
	srv := &Server{
		store:     s,
		router:    r,
		orch:      orch,
		autoMgr:   agent.NewAutopilotManager(s, orch),
		staticDir: staticDir,
		mux:       http.NewServeMux(),
	}
	srv.registerRoutes()
	return srv
}

func (s *Server) Handler() http.Handler {
	return corsMiddleware(s.mux)
}

func (s *Server) registerRoutes() {
	m := s.mux

	m.HandleFunc("GET /api/health", s.handleHealth)

	// Projects
	m.HandleFunc("GET /api/projects", s.handleListProjects)
	m.HandleFunc("POST /api/projects", s.handleCreateProject)
	m.HandleFunc("POST /api/projects/ai/ideate", s.handleAIProjectIdeate)
	m.HandleFunc("GET /api/projects/{id}", s.handleGetProject)
	m.HandleFunc("PUT /api/projects/{id}", s.handleUpdateProject)
	m.HandleFunc("DELETE /api/projects/{id}", s.handleDeleteProject)

	// Bible entities
	m.HandleFunc("GET /api/projects/{id}/rules", s.handleListRules)
	m.HandleFunc("POST /api/projects/{id}/rules", s.handleCreateRule)
	m.HandleFunc("PUT /api/rules/{id}", s.handleUpdateRule)
	m.HandleFunc("DELETE /api/rules/{id}", s.handleDeleteRule)

	m.HandleFunc("GET /api/projects/{id}/characters", s.handleListCharacters)
	m.HandleFunc("POST /api/projects/{id}/characters", s.handleCreateCharacter)
	m.HandleFunc("PUT /api/characters/{id}", s.handleUpdateCharacter)
	m.HandleFunc("DELETE /api/characters/{id}", s.handleDeleteCharacter)

	m.HandleFunc("GET /api/projects/{id}/items", s.handleListItems)
	m.HandleFunc("POST /api/projects/{id}/items", s.handleCreateItem)
	m.HandleFunc("PUT /api/items/{id}", s.handleUpdateItem)
	m.HandleFunc("DELETE /api/items/{id}", s.handleDeleteItem)

	m.HandleFunc("GET /api/projects/{id}/skills", s.handleListSkills)
	m.HandleFunc("POST /api/projects/{id}/skills", s.handleCreateSkill)
	m.HandleFunc("PUT /api/skills/{id}", s.handleUpdateSkill)
	m.HandleFunc("DELETE /api/skills/{id}", s.handleDeleteSkill)

	m.HandleFunc("GET /api/projects/{id}/timeline", s.handleListTimeline)
	m.HandleFunc("POST /api/projects/{id}/timeline", s.handleCreateTimeline)
	m.HandleFunc("PUT /api/timeline/{id}", s.handleUpdateTimeline)
	m.HandleFunc("DELETE /api/timeline/{id}", s.handleDeleteTimeline)

	m.HandleFunc("GET /api/projects/{id}/hooks", s.handleListHooks)
	m.HandleFunc("POST /api/projects/{id}/hooks", s.handleCreateHook)
	m.HandleFunc("PUT /api/hooks/{id}", s.handleUpdateHook)
	m.HandleFunc("DELETE /api/hooks/{id}", s.handleDeleteHook)

	m.HandleFunc("GET /api/projects/{id}/storylines", s.handleListStorylines)
	m.HandleFunc("POST /api/projects/{id}/storylines", s.handleCreateStoryline)
	m.HandleFunc("PUT /api/storylines/{id}", s.handleUpdateStoryline)
	m.HandleFunc("DELETE /api/storylines/{id}", s.handleDeleteStoryline)

	// Volumes & Chapters
	m.HandleFunc("GET /api/projects/{id}/volumes", s.handleListVolumes)
	m.HandleFunc("POST /api/projects/{id}/volumes", s.handleCreateVolume)
	m.HandleFunc("PUT /api/volumes/{id}", s.handleUpdateVolume)
	m.HandleFunc("DELETE /api/volumes/{id}", s.handleDeleteVolume)

	m.HandleFunc("GET /api/projects/{id}/chapters", s.handleListChapters)
	m.HandleFunc("POST /api/projects/{id}/chapters", s.handleCreateChapter)
	m.HandleFunc("GET /api/chapters/{id}", s.handleGetChapter)
	m.HandleFunc("PUT /api/chapters/{id}", s.handleUpdateChapter)
	m.HandleFunc("DELETE /api/chapters/{id}", s.handleDeleteChapter)

	m.HandleFunc("GET /api/chapters/{id}/revisions", s.handleListRevisions)
	m.HandleFunc("POST /api/chapters/{id}/revisions/{revId}/restore", s.handleRestoreRevision)
	m.HandleFunc("GET /api/projects/{id}/snapshots", s.handleListSnapshots)
	m.HandleFunc("GET /api/projects/{id}/search", s.handleSearchChapters)
	m.HandleFunc("GET /api/chapters/{id}/context", s.handleContextPreview)

	// AI Multi-Agent Pipeline & Atomic Commit
	m.HandleFunc("POST /api/projects/{id}/ai/architect", s.handleAIArchitect)
	m.HandleFunc("POST /api/projects/{id}/ai/architect/apply", s.handleAIArchitectApply)
	m.HandleFunc("POST /api/chapters/{id}/ai/plan", s.handleAIPlan)
	m.HandleFunc("POST /api/chapters/{id}/ai/write", s.handleAIWriteSSE)
	m.HandleFunc("POST /api/chapters/{id}/ai/audit", s.handleAIAudit)
	m.HandleFunc("POST /api/chapters/{id}/ai/revise", s.handleAIReviseSSE)
	m.HandleFunc("POST /api/chapters/{id}/ai/surgical-fix", s.handleAISurgicalFix)
	m.HandleFunc("POST /api/chapters/{id}/ai/inline", s.handleAIInlineSSE)
	m.HandleFunc("POST /api/chapters/{id}/ai/continue", s.handleAIContinueSSE)
	m.HandleFunc("POST /api/chapters/{id}/ai/settle", s.handleAISettle)
	m.HandleFunc("POST /api/chapters/{id}/commit", s.handleCommitChapter)
	m.HandleFunc("POST /api/projects/{id}/ai/autopilot", s.handleAIAutopilotSSE)
	m.HandleFunc("POST /api/projects/{id}/autopilot/jobs", s.handleStartAutopilotJob)
	m.HandleFunc("GET /api/projects/{id}/autopilot/jobs", s.handleListAutopilotJobs)
	m.HandleFunc("POST /api/autopilot/jobs/{jobId}/cancel", s.handleCancelAutopilotJob)
	m.HandleFunc("POST /api/autopilot/jobs/{jobId}/resume", s.handleResumeAutopilotJob)
	m.HandleFunc("POST /api/projects/{id}/ai/style-clone", s.handleAIStyleClone)
	m.HandleFunc("POST /api/chapters/{id}/ai/variants", s.handleAIDraftVariants)
	m.HandleFunc("POST /api/projects/{id}/ai/deconstruct", s.handleAIBookDeconstruct)
	m.HandleFunc("POST /api/projects/{id}/ai/deconstruct/apply", s.handleAIBookDeconstructApply)
	m.HandleFunc("POST /api/projects/{id}/ai/bible-chat", s.handleAIBibleChatSSE)
	m.HandleFunc("POST /api/projects/{id}/ai/bible-chat/apply", s.handleAIBibleChatApply)
	m.HandleFunc("GET /api/projects/{id}/pacing", s.handleGetProjectPacing)

	// Manuscript & JSON Backup Import
	m.HandleFunc("POST /api/projects/{id}/import-manuscript", s.handleImportManuscript)
	m.HandleFunc("POST /api/projects/import-json", s.handleImportProjectJSON)
	m.HandleFunc("POST /api/projects/seed-demo", s.handleSeedDemoProject)

	// Settings, Prompts, Usage, Export
	m.HandleFunc("GET /api/providers", s.handleListProviders)
	m.HandleFunc("POST /api/providers", s.handleCreateProvider)
	m.HandleFunc("PUT /api/providers/{id}", s.handleUpdateProvider)
	m.HandleFunc("DELETE /api/providers/{id}", s.handleDeleteProvider)
	m.HandleFunc("POST /api/providers/{id}/test", s.handleTestProvider)
	m.HandleFunc("POST /api/providers/{id}/sync-models", s.handleSyncProviderModels)

	// Topology & Relations
	m.HandleFunc("GET /api/projects/{id}/topology", s.handleGetTopology)
	m.HandleFunc("POST /api/projects/{id}/relations", s.handleCreateRelation)
	m.HandleFunc("PUT /api/relations/{id}", s.handleUpdateRelation)
	m.HandleFunc("DELETE /api/relations/{id}", s.handleDeleteRelation)
	m.HandleFunc("POST /api/projects/{id}/ai/relations", s.handleAIRelationMine)

	// Immersive Walk / Interview / Timeline Simulation
	m.HandleFunc("GET /api/projects/{id}/walk", s.handleListWalks)
	m.HandleFunc("GET /api/projects/{id}/walk-context", s.handleGetWalkContext)
	m.HandleFunc("POST /api/projects/{id}/walk", s.handleCreateWalk)
	m.HandleFunc("GET /api/walk/{id}", s.handleGetWalk)
	m.HandleFunc("DELETE /api/walk/{id}", s.handleDeleteWalk)
	m.HandleFunc("PUT /api/walk/{id}/mode", s.handleSetWalkRuleMode)
	m.HandleFunc("POST /api/walk/{id}/turn", s.handleWalkTurnSSE)
	m.HandleFunc("POST /api/walk/{id}/rewind", s.handleWalkRewind)
	m.HandleFunc("POST /api/walk/{id}/compose", s.handleWalkComposeSSE)
	m.HandleFunc("POST /api/walk/{id}/harvest", s.handleWalkHarvest)
	m.HandleFunc("POST /api/walk/{id}/apply", s.handleWalkApplyHarvest)

	m.HandleFunc("GET /api/routes", s.handleListRoutes)
	m.HandleFunc("PUT /api/routes", s.handleSaveRoutes)

	m.HandleFunc("GET /api/prompts", s.handleListPrompts)
	m.HandleFunc("PUT /api/prompts/{role}", s.handleSetPrompt)
	m.HandleFunc("DELETE /api/prompts/{role}", s.handleResetPrompt)

	m.HandleFunc("GET /api/usage", s.handleGetUsage)
	m.HandleFunc("GET /api/projects/{id}/export", s.handleExportProject)

	if s.staticDir != "" {
		m.HandleFunc("/", s.handleStatic)
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok", "service": "storyforge"})
}

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		writeError(w, http.StatusNotFound, "api route not found")
		return
	}
	clean := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	target := filepath.Join(s.staticDir, clean)
	if info, err := os.Stat(target); err == nil && !info.IsDir() {
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else if clean == "index.html" {
			w.Header().Set("Cache-Control", "no-cache, must-revalidate")
		}
		http.ServeFile(w, r, target)
		return
	}
	indexPath := filepath.Join(s.staticDir, "index.html")
	if _, err := os.Stat(indexPath); err == nil {
		w.Header().Set("Cache-Control", "no-cache, must-revalidate")
		http.ServeFile(w, r, indexPath)
		return
	}
	http.NotFound(w, r)
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func decodeBody(r *http.Request, dst any) error {
	dec := json.NewDecoder(r.Body)
	return dec.Decode(dst)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func handleStoreErr(w http.ResponseWriter, err error) {
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, err.Error())
		return
	}
	writeError(w, http.StatusInternalServerError, err.Error())
}

func writeSSEEvent(w http.ResponseWriter, flusher http.Flusher, event string, payload any) {
	b, _ := json.Marshal(payload)
	_, _ = w.Write([]byte("event: " + event + "\ndata: " + string(b) + "\n\n"))
	if flusher != nil {
		flusher.Flush()
	}
}
