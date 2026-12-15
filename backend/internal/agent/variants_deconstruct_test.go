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

func TestDraftVariantsAndBookDeconstruct(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), 400)
			return
		}
		var sys, user string
		for _, m := range req.Messages {
			if m.Role == "system" {
				sys = m.Content
			} else if m.Role == "user" {
				user = m.Content
			}
		}

		content := "常规正文响应。"
		if strings.Contains(sys, "叙事结构拆书专家") {
			content = `{
				"genre_formula": "悬疑修仙 + 信息差反杀",
				"golden_three": ["异常物证切入", "长老施压查岗", "反借规矩脱身"],
				"cliffhanger_patterns": ["残玉突热指路", "暗人留信威胁"],
				"pacing_rhythm": "短句压缩+对话反杀，每两章一小反转",
				"character_roles": ["隐忍侦探型主角", "笑面虎长老", "情报掮客"],
				"volume_template": {
					"title": "拆书复用卷·暗夜寻踪",
					"summary": "主角借物证步步逼近宗门黑幕",
					"irreversible_change": "内门执灯堂彻底倒戈"
				},
				"chapter_blueprints": [
					{"chapter_offset": 1, "title": "旧灯遗灰", "outline": "发现灯油异味", "hook_formula": "门外响起熟悉脚步", "target_tension": 65},
					{"chapter_offset": 2, "title": "鬼市换帖", "outline": "典当残器换线报", "hook_formula": "火漆印竟属宗主一脉", "target_tension": 78}
				]
			}`
		} else if strings.Contains(user, "暗涌潜台词版") {
			content = "沈砚没有抬头，只拨了拨灯芯。「长老夜访偏殿，原是为了旧灰？」"
		} else if strings.Contains(user, "高能冲突爽点版") {
			content = "风灯砸落石阶，沈砚反手扣住来人腕脉！「周玄的人，何时学会夜闯执灯阁了？」"
		}

		resp, _ := json.Marshal(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": content}}},
			"usage":   map[string]int{"prompt_tokens": 100, "completion_tokens": 60},
		})
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(resp)
	}))
	defer mockServer.Close()

	prov, err := s.CreateProvider(ctx, model.LLMProvider{
		Name: "mock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-test", Models: []string{"mock-m"}, IsDefault: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = s.SaveRoleRoutes(ctx, []model.RoleRoute{
		{Role: "writer", ProviderID: prov.ID, Model: "mock-m", Temperature: 0.7, MaxTokens: 2000},
		{Role: "planner", ProviderID: prov.ID, Model: "mock-m", Temperature: 0.5, MaxTokens: 2000},
	})

	proj, err := s.CreateProject(ctx, model.Project{Title: "青冥录", Genre: "仙侠"})
	if err != nil {
		t.Fatal(err)
	}
	ch, err := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 1, Title: "试演章"})
	if err != nil {
		t.Fatal(err)
	}

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	variants, err := orch.RunDraftVariants(ctx, ch.ID, "强化冲突", "", 2, nil)
	if err != nil {
		t.Fatalf("RunDraftVariants failed: %v", err)
	}
	if len(variants) != 2 {
		t.Fatalf("expected 2 variants, got %d", len(variants))
	}
	if variants[0].Content == variants[1].Content {
		t.Fatalf("expected distinct variant content")
	}

	decon, err := orch.RunBookDeconstruct(ctx, proj.ID, "这是一段示例小说样章。「夜深了。」他握紧长剑。", 3)
	if err != nil {
		t.Fatalf("RunBookDeconstruct failed: %v", err)
	}
	if len(decon.ChapterBlueprints) != 2 || decon.GenreFormula == "" {
		t.Fatalf("unexpected deconstruct output: %+v", decon)
	}

	vol, createdChaps, err := orch.ApplyDeconstructToProject(ctx, proj.ID, decon)
	if err != nil {
		t.Fatalf("ApplyDeconstructToProject failed: %v", err)
	}
	if vol.Title == "" || len(createdChaps) != 2 || createdChaps[0].ChapterNumber != 2 {
		t.Fatalf("unexpected applied volume/chapters: vol=%+v chaps=%+v", vol, createdChaps)
	}
}
