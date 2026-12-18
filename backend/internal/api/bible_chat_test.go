package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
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

func TestAPIBibleChatSSEAndApply(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	s := store.New(conn)
	proj, err := s.CreateProject(ctx, model.Project{Title: "测试作品", Genre: "奇幻"})
	if err != nil {
		t.Fatal(err)
	}

	mockOpenAI := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{
				"message": map[string]any{
					"content": `{"reply":"已新增一条铁律","has_more":false,"patch":{"world_rules_create":[{"category":"世界铁律","title":"魔力反噬","content":"超限施法必遭反噬","priority":1,"tags":["铁律"]}]}}`,
				},
			}},
			"usage": map[string]int{"prompt_tokens": 20, "completion_tokens": 30},
		})
	}))
	defer mockOpenAI.Close()

	_, err = s.CreateProvider(ctx, model.LLMProvider{
		Name:      "Mock",
		APIFormat: "openai_chat",
		BaseURL:   mockOpenAI.URL,
		APIKey:    "sk-test",
		Models:    []string{"mock-model"},
		IsDefault: true,
	})
	if err != nil {
		t.Fatal(err)
	}

	srv := api.NewServer(s, llm.NewRouter(s, llm.NewClient()), "")
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	chatBody, _ := json.Marshal(model.BibleChatRequest{
		Message: "新增一条关于魔力反噬的铁律",
		Mentions: []model.BibleMention{
			{Scope: "rules", Label: "世界观铁律"},
		},
	})
	resp, err := http.Post(ts.URL+"/api/projects/"+proj.ID+"/ai/bible-chat", "application/json", bytes.NewReader(chatBody))
	if err != nil {
		t.Fatalf("bible-chat request failed: %v", err)
	}
	rawSSE, _ := io.ReadAll(resp.Body)
	resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.StatusCode, string(rawSSE))
	}
	sseText := string(rawSSE)
	if !strings.Contains(sseText, "event: status") || !strings.Contains(sseText, "event: batch") || !strings.Contains(sseText, "event: done") {
		t.Fatalf("missing expected SSE events in: %s", sseText)
	}

	// Extract done JSON payload
	idx := strings.Index(sseText, "event: done\ndata: ")
	if idx < 0 {
		t.Fatalf("done event missing: %s", sseText)
	}
	doneLine := sseText[idx+len("event: done\ndata: "):]
	if nl := strings.IndexByte(doneLine, '\n'); nl >= 0 {
		doneLine = doneLine[:nl]
	}
	var chatRes model.BibleChatResult
	if err := json.Unmarshal([]byte(doneLine), &chatRes); err != nil {
		t.Fatalf("decode done event failed: %v (%s)", err, doneLine)
	}
	if chatRes.Patch == nil || len(chatRes.Patch.WorldRulesCreate) != 1 {
		t.Fatalf("unexpected patch in done event: %+v", chatRes.Patch)
	}

	applyBody, _ := json.Marshal(chatRes.Patch)
	applyResp, err := http.Post(ts.URL+"/api/projects/"+proj.ID+"/ai/bible-chat/apply", "application/json", bytes.NewReader(applyBody))
	if err != nil {
		t.Fatalf("bible-chat apply failed: %v", err)
	}
	defer applyResp.Body.Close()
	if applyResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on apply, got %d", applyResp.StatusCode)
	}

	rules, err := s.ListWorldRules(ctx, proj.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(rules) != 1 || rules[0].Title != "魔力反噬" {
		t.Fatalf("expected applied world rule, got %+v", rules)
	}
}
