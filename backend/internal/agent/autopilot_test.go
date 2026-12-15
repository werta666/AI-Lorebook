package agent_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"storyforge/backend/internal/agent"
	"storyforge/backend/internal/db"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

func TestAutopilotHappyPathAndCircuitBreaker(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	var auditBlock atomic.Bool
	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Stream   bool `json:"stream"`
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		sys := ""
		for _, m := range req.Messages {
			if m.Role == "system" {
				sys = m.Content
			}
		}

		if req.Stream {
			w.Header().Set("Content-Type", "text/event-stream")
			delta := "冷风穿过青石长廊，沈砚收剑入鞘。"
			chunk, _ := json.Marshal(map[string]any{
				"choices": []any{map[string]any{"delta": map[string]any{"content": delta}}},
			})
			_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
			_, _ = w.Write([]byte("data: [DONE]\n\n"))
			return
		}

		content := "OK"
		switch {
		case strings.Contains(sys, "章节规划师"):
			content = "## 场景1\n长廊试剑。"
		case strings.Contains(sys, "证据化审稿员"):
			if auditBlock.Load() {
				content = `{"summary":"存在阻塞冲突","findings":[{"code":"BLK-1","dimension":"character_state","severity":"blocking","scope":"local","line_start":1,"line_end":1,"quote":"收剑入鞘","conflict_ref":"战力体系","reason":"违背设定","suggestion":"删去"}]}`
			} else {
				content = `{"summary":"无冲突","findings":[]}`
			}
		case strings.Contains(sys, "状态结算员"):
			content = `{"chapter_summary":"长廊试剑结束。","character_updates":[],"new_characters":[],"item_updates":[],"new_items":[],"skill_updates":[],"new_skills":[],"timeline_events":[],"hook_updates":[],"new_hooks":[]}`
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": content}}},
			"usage":   map[string]int{"prompt_tokens": 20, "completion_tokens": 10},
		})
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "Mock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-test", Models: []string{"m1"}, IsDefault: true,
	})
	proj, _ := s.CreateProject(ctx, model.Project{Title: "连写测试", Genre: "悬疑"})
	ch1, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 1, Title: "第一章", Outline: "试剑"})
	ch2, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 2, Title: "第二章", Outline: "夜谈"})

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	// 1. Happy path commits ch1
	var events []string
	summary, err := orch.RunAutopilot(ctx, proj.ID, agent.AutopilotRequest{
		ChapterIDs:      []string{ch1.ID},
		AutoFixBlocking: true,
		AutoCommit:      true,
	}, agent.AutopilotHooks{
		OnEvent: func(ev string, _ any) { events = append(events, ev) },
	})
	if err != nil || summary.Completed != 1 || summary.Paused {
		t.Fatalf("happy autopilot failed: err=%v summary=%+v", err, summary)
	}
	got1, _ := s.GetChapter(ctx, ch1.ID)
	if got1.Status != "committed" {
		t.Fatalf("expected committed ch1, got %s", got1.Status)
	}

	// 2. Circuit-breaker pauses cleanly on persistent blocking finding
	auditBlock.Store(true)
	var pausedSeen bool
	summary2, err := orch.RunAutopilot(ctx, proj.ID, agent.AutopilotRequest{
		ChapterIDs:      []string{ch2.ID},
		AutoFixBlocking: true,
		AutoCommit:      true,
	}, agent.AutopilotHooks{
		OnEvent: func(ev string, _ any) {
			if ev == "paused" {
				pausedSeen = true
			}
		},
	})
	if err != nil || !summary2.Paused || summary2.PausedChapterID != ch2.ID || !pausedSeen {
		t.Fatalf("expected circuit-breaker pause on ch2: err=%v summary=%+v pausedSeen=%v", err, summary2, pausedSeen)
	}
}
