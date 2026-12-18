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

func TestBibleAssistantMultiBatchSplitAndPartialUpdate(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, err := s.CreateProject(ctx, model.Project{Title: "神印王座", Genre: "玄幻"})
	if err != nil {
		t.Fatal(err)
	}
	hero, err := s.CreateCharacter(ctx, model.Character{
		ProjectID: proj.ID,
		Name:      "龙皓晨",
		Role:      "protagonist",
		Status:    "alive",
	})
	if err != nil {
		t.Fatal(err)
	}
	pillarItem, err := s.CreateItem(ctx, model.Item{
		ProjectID:   proj.ID,
		Name:        "七十二根魔神柱",
		Category:    "魔神柱",
		Grade:       "伪神器",
		Description: "七十二柱合集",
		Quantity:    72,
		Status:      "intact",
	})
	if err != nil {
		t.Fatal(err)
	}
	shieldItem, err := s.CreateItem(ctx, model.Item{
		ProjectID:   proj.ID,
		Name:        "光明之盾",
		Category:    "盾牌",
		Grade:       "灵器",
		Description: "初始护盾",
		Location:    "圣殿",
		Quantity:    1,
		Status:      "intact",
	})
	if err != nil {
		t.Fatal(err)
	}

	var calls int32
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
		n := atomic.AddInt32(&calls, 1)
		lastUser := req.Messages[len(req.Messages)-1].Content

		var content string
		if n == 1 {
			if !strings.Contains(lastUser, pillarItem.ID) {
				t.Fatalf("expected @ target item id %s in prompt context", pillarItem.ID)
			}
			content = `{
				"reply": "已生成第1批魔神柱（1~2号）",
				"has_more": true,
				"progress_note": "已完成第1~2柱",
				"continuation_hint": "继续生成第3~4柱",
				"patch": {
					"items_delete": ["` + pillarItem.ID + `"],
					"items_create": [
						{"name": "第一柱·魔神皇枫秀柱", "category": "魔神柱", "grade": "超神器", "description": "逆天魔龙族本源魔神柱", "quantity": 1, "status": "intact"},
						{"name": "第二柱·月魔神阿加雷斯柱", "category": "魔神柱", "grade": "伪神器", "description": "月魔族传承魔神柱", "quantity": 1, "status": "intact"}
					]
				}
			}`
		} else {
			content = `{
				"reply": "已补全第2批魔神柱（3~4号）并更新光明之盾",
				"has_more": false,
				"progress_note": "全部完成",
				"patch": {
					"items_create": [
						{"name": "第二柱·月魔神阿加雷斯柱", "category": "魔神柱", "grade": "伪神器", "description": "重复项应被去重", "quantity": 1},
						{"name": "第三柱·星魔神瓦沙克柱", "category": "魔神柱", "grade": "伪神器", "description": "预言星象魔神柱", "quantity": 1, "status": "intact"},
						{"name": "第四柱·死灵魔神萨米基纳柱", "category": "魔神柱", "grade": "伪神器", "description": "亡灵统御魔神柱", "quantity": 1, "status": "intact"}
					],
					"items_update": [
						{"id": "` + shieldItem.ID + `", "description": "附魔后的光明之盾", "owner_character_id": "龙皓晨"}
					]
				}
			}`
		}

		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": content}}},
			"usage":   map[string]int{"prompt_tokens": 50, "completion_tokens": 80},
		})
	}))
	defer mockServer.Close()

	_, err = s.CreateProvider(ctx, model.LLMProvider{
		Name:      "Mock",
		APIFormat: "openai_chat",
		BaseURL:   mockServer.URL,
		APIKey:    "sk-test",
		Models:    []string{"mock-model"},
		IsDefault: true,
	})
	if err != nil {
		t.Fatal(err)
	}

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))
	var batchCount int
	res, err := orch.RunBibleAssistant(ctx, proj.ID, model.BibleChatRequest{
		Message: "将七十二根魔神柱拆分成独立条目",
		Mentions: []model.BibleMention{
			{Scope: "items", EntityID: pillarItem.ID, Label: "七十二根魔神柱"},
		},
	}, agent.BibleAssistantCallbacks{
		OnBatch: func(info agent.BibleBatchProgress) {
			batchCount++
		},
	})
	if err != nil {
		t.Fatalf("RunBibleAssistant failed: %v", err)
	}
	if res.Batches != 2 || batchCount != 2 {
		t.Fatalf("expected 2 batches, got res.Batches=%d batchCount=%d", res.Batches, batchCount)
	}
	if res.Patch == nil {
		t.Fatal("expected non-nil merged patch")
	}
	if len(res.Patch.ItemsCreate) != 4 {
		t.Fatalf("expected 4 deduplicated created items, got %d", len(res.Patch.ItemsCreate))
	}
	if len(res.Patch.ItemsDelete) != 1 || res.Patch.ItemsDelete[0] != pillarItem.ID {
		t.Fatalf("unexpected items_delete: %+v", res.Patch.ItemsDelete)
	}

	applyRes, err := s.ApplyBiblePatch(ctx, proj.ID, *res.Patch)
	if err != nil {
		t.Fatalf("ApplyBiblePatch failed: %v", err)
	}
	if applyRes.Created != 4 || applyRes.Updated != 1 || applyRes.Deleted != 1 {
		t.Fatalf("unexpected apply counts: %+v", applyRes)
	}

	items, err := s.ListItems(ctx, proj.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 5 { // 4 new pillars + 1 updated shield (original pillar deleted)
		t.Fatalf("expected 5 items after patch, got %d", len(items))
	}

	var updatedShield *model.Item
	for i := range items {
		if items[i].ID == pillarItem.ID {
			t.Fatalf("original pillar item %s should have been deleted", pillarItem.ID)
		}
		if items[i].ID == shieldItem.ID {
			updatedShield = &items[i]
		}
	}
	if updatedShield == nil {
		t.Fatal("shieldItem missing after partial update")
	}
	if updatedShield.Name != "光明之盾" || updatedShield.Grade != "灵器" || updatedShield.Location != "圣殿" {
		t.Fatalf("partial update clobbered existing fields: %+v", updatedShield)
	}
	if updatedShield.Description != "附魔后的光明之盾" || updatedShield.OwnerCharacterID != hero.ID {
		t.Fatalf("partial update did not apply description/owner resolution: %+v", updatedShield)
	}
}

func TestBibleAssistantModelOverride(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, err := s.CreateProject(ctx, model.Project{Title: "测试书", Genre: "玄幻"})
	if err != nil {
		t.Fatal(err)
	}

	var defaultHit, customHit string
	defaultServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Model string `json:"model"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		defaultHit = req.Model
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": `{"reply":"from-default","has_more":false}`}}},
		})
	}))
	defer defaultServer.Close()

	customServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Model string `json:"model"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		customHit = req.Model
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": `{"reply":"from-custom","has_more":false}`}}},
		})
	}))
	defer customServer.Close()

	_, err = s.CreateProvider(ctx, model.LLMProvider{
		Name:      "DefaultProv",
		APIFormat: "openai_chat",
		BaseURL:   defaultServer.URL,
		APIKey:    "sk-def",
		Models:    []string{"default-model"},
		IsDefault: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	customProv, err := s.CreateProvider(ctx, model.LLMProvider{
		Name:      "CustomProv",
		APIFormat: "openai_chat",
		BaseURL:   customServer.URL,
		APIKey:    "sk-cust",
		Models:    []string{"custom-model-a", "custom-model-b"},
		IsDefault: false,
	})
	if err != nil {
		t.Fatal(err)
	}

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	// 1. Empty override uses global default
	res1, err := orch.RunBibleAssistant(ctx, proj.ID, model.BibleChatRequest{
		Message: "你好",
	}, agent.BibleAssistantCallbacks{})
	if err != nil {
		t.Fatalf("default call failed: %v", err)
	}
	if res1.Reply != "from-default" || defaultHit != "default-model" {
		t.Fatalf("expected default route, got reply=%q model=%q", res1.Reply, defaultHit)
	}

	// 2. Explicit override routes to custom provider & model
	res2, err := orch.RunBibleAssistant(ctx, proj.ID, model.BibleChatRequest{
		Message:    "你好",
		ProviderID: customProv.ID,
		Model:      "custom-model-b",
	}, agent.BibleAssistantCallbacks{})
	if err != nil {
		t.Fatalf("override call failed: %v", err)
	}
	if res2.Reply != "from-custom" || customHit != "custom-model-b" {
		t.Fatalf("expected custom route, got reply=%q model=%q", res2.Reply, customHit)
	}
}
