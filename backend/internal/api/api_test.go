package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"storyforge/backend/internal/api"
	"storyforge/backend/internal/db"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

func TestAPIHealthPromptsAndExport(t *testing.T) {
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	s := store.New(conn)
	srv := api.NewServer(s, llm.NewRouter(s, llm.NewClient()), "")
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// 1. Health
	resp, err := http.Get(ts.URL + "/api/health")
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("health check failed: err=%v resp=%v", err, resp)
	}
	resp.Body.Close()

	// 2. Prompts (6 optimized roles)
	resp, err = http.Get(ts.URL + "/api/prompts")
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("prompts failed: %v", err)
	}
	var prompts []model.PromptTemplateInfo
	_ = json.NewDecoder(resp.Body).Decode(&prompts)
	resp.Body.Close()
	if len(prompts) != 6 {
		t.Fatalf("expected 6 prompt templates, got %d", len(prompts))
	}

	// 3. Create project + chapter + commit + export
	body, _ := json.Marshal(model.Project{Title: "测试书", Genre: "科幻"})
	resp, err = http.Post(ts.URL+"/api/projects", "application/json", bytes.NewReader(body))
	if err != nil || resp.StatusCode != 201 {
		t.Fatalf("create project failed: %v", err)
	}
	var proj model.Project
	_ = json.NewDecoder(resp.Body).Decode(&proj)
	resp.Body.Close()

	chBody, _ := json.Marshal(model.Chapter{Title: "序章", DraftContent: "星门开启，舰队跃迁。"})
	resp, err = http.Post(ts.URL+"/api/projects/"+proj.ID+"/chapters", "application/json", bytes.NewReader(chBody))
	if err != nil || resp.StatusCode != 201 {
		t.Fatalf("create chapter failed: %v", err)
	}
	var ch model.Chapter
	_ = json.NewDecoder(resp.Body).Decode(&ch)
	resp.Body.Close()

	resp, err = http.Get(ts.URL + "/api/projects/" + proj.ID + "/export?format=md")
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("export failed: %v", err)
	}
	var buf bytes.Buffer
	_, _ = buf.ReadFrom(resp.Body)
	resp.Body.Close()
	if !strings.Contains(buf.String(), "星门开启，舰队跃迁。") {
		t.Fatalf("unexpected export body: %q", buf.String())
	}

	// 4. Sync models against mock /models endpoint
	mockOpenAI := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/models" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": []map[string]string{{"id": "model-alpha"}, {"id": "model-beta"}},
			})
			return
		}
		http.NotFound(w, r)
	}))
	defer mockOpenAI.Close()

	provBody, _ := json.Marshal(model.LLMProvider{
		Name: "Mock", APIFormat: "openai_chat", BaseURL: mockOpenAI.URL + "/v1", APIKey: "sk-x",
	})
	resp, err = http.Post(ts.URL+"/api/providers", "application/json", bytes.NewReader(provBody))
	if err != nil || resp.StatusCode != 201 {
		t.Fatalf("create provider failed: %v", err)
	}
	var prov model.LLMProvider
	_ = json.NewDecoder(resp.Body).Decode(&prov)
	resp.Body.Close()

	resp, err = http.Post(ts.URL+"/api/providers/"+prov.ID+"/sync-models", "application/json", nil)
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("sync-models failed: %v", err)
	}
	var synced model.LLMProvider
	_ = json.NewDecoder(resp.Body).Decode(&synced)
	resp.Body.Close()
	if len(synced.Models) != 2 {
		t.Fatalf("expected 2 synced models, got %v", synced.Models)
	}
}
