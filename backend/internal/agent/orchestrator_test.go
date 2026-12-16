package agent_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"storyforge/backend/internal/agent"
	"storyforge/backend/internal/db"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

func TestFullPipelineWithMockLLM(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	var lastHeroID string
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
			delta := "雨夜冷风吹过，林渊握紧断月剑。"
			if strings.Contains(sys, "定点修订师") {
				delta = "雨夜寒风掠过屋檐，林渊横起断月剑，指节发白。"
			}
			chunk, _ := json.Marshal(map[string]any{
				"choices": []any{map[string]any{"delta": map[string]any{"content": delta}}},
			})
			usageChunk, _ := json.Marshal(map[string]any{
				"choices": []any{},
				"usage":   map[string]int{"prompt_tokens": 120, "completion_tokens": 45},
			})
			_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
			_, _ = w.Write([]byte("data: " + string(usageChunk) + "\n\n"))
			_, _ = w.Write([]byte("data: [DONE]\n\n"))
			return
		}

		var content string
		switch {
		case strings.Contains(sys, "设定构筑师"):
			content = "```json\n" + `{
				"world_rules":[{"category":"铁律","title":"灵力守恒","content":"施法必有代价","priority":1,"tags":["铁律"]}],
				"characters":[{"name":"林渊","role":"protagonist","status":"alive","location":"青云镇","power_level":"炼气一层"}],
				"items":[{"name":"断月剑","category":"兵器","owner_character_id":"林渊","quantity":1,"status":"intact"}],
				"skills":[{"name":"惊蛰剑","owner_character_id":"林渊","cost_cooldown":"耗尽三成灵力"}],
				"timeline_events":[{"story_time":"元年冬","title":"立志","character_ids":["林渊"]}],
				"plot_hooks":[{"title":"残玉秘密","premise":"玉佩能吸灵气","status":"planted","payoff_timing":"mid-arc"}],
				"volumes":[{"sort_order":1,"title":"初出茅庐","summary":"离开青云镇","end_state":"踏入宗门","irreversible_change":"师门被毁"}]
			}` + "\n```"
		case strings.Contains(sys, "章节规划师"):
			content = "## 核心目标\n林渊试剑退敌。"
		case strings.Contains(sys, "证据化审稿员"):
			content = `{"summary":"发现一处轻微节奏问题","findings":[{"code":"AUD-001","dimension":"prose","severity":"note","scope":"local","line_start":1,"line_end":1,"quote":"雨夜冷风吹过","conflict_ref":"文风","reason":"略显平淡","suggestion":"增加动作细节"}]}`
		case strings.Contains(sys, "状态结算员"):
			content = `{"chapter_summary":"林渊拔剑戒备。","character_updates":[{"id":"` + lastHeroID + `","name":"林渊","location":"青云镇屋檐"}],"new_characters":[],"item_updates":[],"new_items":[],"skill_updates":[],"new_skills":[],"timeline_events":[],"hook_updates":[],"new_hooks":[]}`
		default:
			content = "OK"
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": content}}},
			"usage":   map[string]int{"prompt_tokens": 100, "completion_tokens": 50},
		})
	}))
	defer mockServer.Close()

	_, err = s.CreateProvider(ctx, model.LLMProvider{
		Name:      "MockOpenAI",
		APIFormat: "openai_chat",
		BaseURL:   mockServer.URL,
		APIKey:    "sk-test",
		Models:    []string{"mock-model"},
		IsDefault: true,
	})
	if err != nil {
		t.Fatal(err)
	}

	proj, _ := s.CreateProject(ctx, model.Project{Title: "Mock小说", Genre: "玄幻", Brief: "废柴逆袭"})
	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	// 1. Architect
	draft, err := orch.RunArchitect(ctx, proj.ID, "")
	if err != nil {
		t.Fatalf("RunArchitect: %v", err)
	}
	if err := s.ApplyArchitectDraft(ctx, proj.ID, draft); err != nil {
		t.Fatalf("ApplyArchitectDraft: %v", err)
	}
	chars, _ := s.ListCharacters(ctx, proj.ID)
	if len(chars) != 1 {
		t.Fatalf("expected 1 character, got %d", len(chars))
	}
	lastHeroID = chars[0].ID

	// 2. Create Chapter + Plan
	ch, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, Title: "第一章", Outline: "夜战"})
	ch, err = orch.RunPlanner(ctx, ch.ID, "", "")
	if err != nil || !strings.Contains(ch.Memo, "林渊") {
		t.Fatalf("RunPlanner: err=%v memo=%q", err, ch.Memo)
	}

	// 3. Writer SSE
	var streamed strings.Builder
	ch, err = orch.RunWriterStream(ctx, ch.ID, "", "", func(delta string) error {
		streamed.WriteString(delta)
		return nil
	})
	if err != nil || streamed.Len() == 0 || ch.DraftContent == "" {
		t.Fatalf("RunWriterStream: err=%v draft=%q", err, ch.DraftContent)
	}

	// 4. Auditor
	ch, err = orch.RunAuditor(ctx, ch.ID, "")
	if err != nil || ch.AuditReport == nil || len(ch.AuditReport.Findings) != 1 {
		t.Fatalf("RunAuditor: err=%v report=%+v", err, ch.AuditReport)
	}

	// 5. Reviser SSE
	ch, err = orch.RunReviserStream(ctx, ch.ID, "spot_fix", []string{"AUD-001"}, "", "", func(string) error { return nil })
	if err != nil || !strings.Contains(ch.DraftContent, "指节发白") {
		t.Fatalf("RunReviserStream: err=%v draft=%q", err, ch.DraftContent)
	}

	// 6. Settler + Commit
	ch, err = orch.RunSettler(ctx, ch.ID)
	if err != nil || ch.PendingDiff == nil || len(ch.PendingDiff.CharacterUpdates) != 1 {
		t.Fatalf("RunSettler: err=%v diff=%+v", err, ch.PendingDiff)
	}
	res, err := s.CommitChapter(ctx, ch.ID, *ch.PendingDiff)
	if err != nil || res.Chapter.Status != "committed" {
		t.Fatalf("CommitChapter: err=%v", err)
	}

	// Verify token usage recorded across all 6 roles
	usage, err := s.GetUsageStats(ctx, proj.ID)
	if err != nil || usage.TotalCalls != 6 {
		t.Fatalf("expected 6 usage calls, got %d err=%v", usage.TotalCalls, err)
	}
}

func TestExtractJSONStripsThinkTags(t *testing.T) {
	raw := "<think>仔细思考结构...</think>\n```json\n{\"summary\":\"ok\",\"findings\":[]}\n```"
	out, err := agent.ExtractJSON[model.AuditReport](raw)
	if err != nil || out.Summary != "ok" {
		t.Fatalf("ExtractJSON failed on <think> wrapped output: err=%v out=%+v", err, out)
	}
}

func TestRunContinueStreamWithMockLLM(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	var seenPrompt string
	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		for _, m := range req.Messages {
			if m.Role == "user" {
				seenPrompt = m.Content
			}
		}
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{
			"choices": []any{map[string]any{"delta": map[string]any{"content": "门槛外的铜铃却忽然停了声响。"}}},
		})
		usageChunk, _ := json.Marshal(map[string]any{
			"choices": []any{},
			"usage":   map[string]int{"prompt_tokens": 50, "completion_tokens": 18},
		})
		_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
		_, _ = w.Write([]byte("data: " + string(usageChunk) + "\n\n"))
		_, _ = w.Write([]byte("data: [DONE]\n\n"))
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "Mock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-x", Models: []string{"m1"}, IsDefault: true,
	})
	proj, _ := s.CreateProject(ctx, model.Project{Title: "续写测试", Genre: "玄幻"})
	ch, _ := s.CreateChapter(ctx, model.Chapter{
		ProjectID: proj.ID, Title: "第一章", Outline: "夜探旧阁", DraftContent: "原有草稿内容。",
	})
	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	var streamed strings.Builder
	cont, err := orch.RunContinueStream(ctx, ch.ID, "沈砚推开半掩的木门，", "远处灯火明灭。", "压低节奏", 300, llm.StreamCallbacks{
		OnDelta: func(d string) error { streamed.WriteString(d); return nil },
	})
	if err != nil {
		t.Fatalf("RunContinueStream: %v", err)
	}
	if cont != "门槛外的铜铃却忽然停了声响。" || streamed.String() != cont {
		t.Fatalf("unexpected cont=%q streamed=%q", cont, streamed.String())
	}
	if !strings.Contains(seenPrompt, "光标前正文") || !strings.Contains(seenPrompt, "光标后已有下文") {
		t.Fatalf("expected prefix and suffix in prompt: %q", seenPrompt)
	}
	// Must not overwrite stored draft_content in DB
	stored, _ := s.GetChapter(ctx, ch.ID)
	if stored.DraftContent != "原有草稿内容。" {
		t.Fatalf("expected stored draft untouched, got %q", stored.DraftContent)
	}
}
