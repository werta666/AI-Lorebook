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

func TestWalkTurnRewindAndCompose(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	var seenDirector bool
	var composeSawActionsTag bool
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
		sys := ""
		lastUser := ""
		for _, m := range req.Messages {
			if m.Role == "system" {
				sys = m.Content
			}
			if m.Role == "user" {
				lastUser = m.Content
			}
		}

		w.Header().Set("Content-Type", "text/event-stream")
		reply := "雨落青瓦，陆九将账簿推至案角。\n---ACTIONS---\n1. 翻开账簿末页\n2. 拔剑抵住柜台\n3. 转身望向门外"
		if strings.Contains(sys, "沉浸推演成片执笔师") {
			if strings.Contains(lastUser, "---ACTIONS---") {
				composeSawActionsTag = true
			}
			reply = "暴雨砸在执灯阁外檐。沈砚指尖按住那册泛黄账簿，纸页微潮。\n\n陆九没抬头，只用算盘珠子磕了磕桌面。"
		} else if strings.Contains(lastUser, "幕后导演指令") {
			seenDirector = true
		}

		chunk, _ := json.Marshal(map[string]any{
			"choices": []any{map[string]any{"delta": map[string]any{"content": reply}}},
		})
		_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
		_, _ = w.Write([]byte("data: [DONE]\n\n"))
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "Mock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-test", Models: []string{"m1"}, IsDefault: true,
	})
	proj, _ := s.CreateProject(ctx, model.Project{Title: "推演测试", Genre: "悬疑", POV: "第三人称有限", TargetWords: 2000})
	ws, _ := s.CreateWalkSession(ctx, model.WalkSession{ProjectID: proj.ID, Mode: "roleplay", Persona: "沈砚", Title: "鬼市夜试"})

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	// Turn 1 with director note & intensity
	ws, err = orch.RunWalkTurnStreamWithCallbacks(ctx, ws.ID, agent.WalkTurnRequest{
		Input:        "我推开当铺木门",
		DirectorNote: "让陆九暗中戒备",
		Intensity:    "suspense",
	}, llm.StreamCallbacks{})
	if err != nil || len(ws.Messages) != 2 || !seenDirector {
		t.Fatalf("walk turn 1 failed: err=%v len=%d seenDirector=%v", err, len(ws.Messages), seenDirector)
	}

	// Rewind 1 turn and verify empty
	ws, err = orch.RewindWalkSession(ctx, ws.ID)
	if err != nil || len(ws.Messages) != 0 {
		t.Fatalf("walk rewind failed: err=%v len=%d", err, len(ws.Messages))
	}

	// Turn 2 then Compose finished chapter
	ws, err = orch.RunWalkTurnStreamWithCallbacks(ctx, ws.ID, agent.WalkTurnRequest{
		Input:     "我亮出残玉试探陆九",
		Intensity: "mystery",
	}, llm.StreamCallbacks{})
	if err != nil || len(ws.Messages) != 2 {
		t.Fatalf("walk turn 2 failed: err=%v", err)
	}

	var streamed strings.Builder
	ch, err := orch.RunWalkComposeStreamWithCallbacks(ctx, ws.ID, agent.WalkComposeRequest{
		ChapterTitle: "鬼市试玉",
		TargetWords:  1500,
	}, llm.StreamCallbacks{
		OnDelta: func(d string) error {
			streamed.WriteString(d)
			return nil
		},
	})
	if err != nil {
		t.Fatalf("walk compose failed: %v", err)
	}
	if composeSawActionsTag {
		t.Fatal("compose prompt leaked ---ACTIONS--- suffix from walk transcript")
	}
	if ch.Title != "鬼市试玉" || !strings.Contains(ch.DraftContent, "陆九") || streamed.Len() == 0 {
		t.Fatalf("unexpected composed chapter: %+v", ch)
	}
	updatedWS, _ := s.GetWalkSession(ctx, ws.ID)
	if updatedWS.ChapterID != ch.ID {
		t.Fatalf("expected walk session bound to chapter %s, got %s", ch.ID, updatedWS.ChapterID)
	}
}
