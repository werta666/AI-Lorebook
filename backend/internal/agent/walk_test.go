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
	var seenPersonaGear bool
	var seenActionWrapper bool
	var composeSawMetaTag bool
	var turnCount int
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
		var reply string
		if strings.Contains(sys, "沉浸推演成片执笔师") {
			if strings.Contains(lastUser, "---ACTIONS---") || strings.Contains(lastUser, "---STATE---") {
				composeSawMetaTag = true
			}
			reply = "暴雨砸在执灯阁外檐。沈砚指尖按住那册泛黄账簿，纸页微潮。\n\n陆九没抬头，只用算盘珠子磕了磕桌面。"
		} else {
			turnCount++
			if strings.Contains(sys, "寒髓丹") && strings.Contains(sys, "青冥引气诀") {
				seenPersonaGear = true
			}
			if strings.Contains(lastUser, "本轮玩家明确行动") {
				seenActionWrapper = true
			}
			if strings.Contains(lastUser, "幕后导演指令") {
				seenDirector = true
			}
			if turnCount == 1 {
				reply = "你腰间摸空，引得陆九冷笑收起算盘。\n---STATE---\n{\"ooc_delta\":1,\"ooc_reason\":\"身上并未携带斧头且违背冷静隐忍人设\",\"npc_awakening\":\"陆九起疑收起货单不再配合\",\"npc_name\":\"陆九\",\"item_events\":[],\"quest_events\":[{\"title\":\"血契真相\",\"status\":\"harder\",\"note\":\"陆九抬价\"}]}\n---ACTIONS---\n1. 顺势圆场\n2. 压低声音试探\n3. 撤出当铺"
			} else {
				reply = "你压低嗓音说是刻意装疯引探子，陆九半信半疑，你趁机吞服半颗寒髓丹稳住气息。\n---STATE---\n{\"ooc_delta\":-1,\"ooc_reason\":\"成功以人设方式自圆其说\",\"npc_awakening\":\"陆九将信将疑\",\"npc_name\":\"陆九\",\"item_events\":[{\"name\":\"寒髓丹\",\"delta\":-1}],\"quest_events\":[]}\n---ACTIONS---\n1. 追问火漆来源\n2. 收好残玉\n3. 告辞离去"
			}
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
	hero, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "沈砚", Role: "protagonist", Personality: "冷静隐忍"})
	_, _ = s.CreateItem(ctx, model.Item{ProjectID: proj.ID, Name: "寒髓丹", Category: "丹药", OwnerCharacterID: hero.ID, Quantity: 1})
	_, _ = s.CreateSkill(ctx, model.Skill{ProjectID: proj.ID, Name: "青冥引气诀", OwnerCharacterID: hero.ID, Proficiency: "纯熟"})
	_, _ = s.CreatePlotHook(ctx, model.PlotHook{ProjectID: proj.ID, Title: "血契真相", Status: "planted", PlantedChapter: 1, ExpectedPayoffChapter: 5})
	chOld, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 2, Title: "旧章"})

	ws, _ := s.CreateWalkSession(ctx, model.WalkSession{
		ProjectID: proj.ID, ChapterID: chOld.ID, Mode: "roleplay", RuleMode: "strict_ooc", Persona: "沈砚", Title: "鬼市夜试",
	})

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	// Turn 1: strict_ooc violation increments OOC and marks quest harder
	ws, err = orch.RunWalkTurnStreamWithCallbacks(ctx, ws.ID, agent.WalkTurnRequest{
		Input:        "我拿起斧头就是砍",
		DirectorNote: "让陆九暗中戒备",
		Intensity:    "action",
		RuleMode:     "strict_ooc",
	}, llm.StreamCallbacks{})
	if err != nil || len(ws.Messages) != 2 || !seenDirector || !seenPersonaGear || !seenActionWrapper {
		t.Fatalf("walk turn 1 failed: err=%v len=%d dir=%v gear=%v wrap=%v",
			err, len(ws.Messages), seenDirector, seenPersonaGear, seenActionWrapper)
	}
	if ws.State.OOCCount != 1 || ws.State.QuestOverrides["血契真相"].Status != "harder" {
		t.Fatalf("expected OOCCount=1 and quest harder, got state=%+v", ws.State)
	}

	// Turn 2: recovery (-1 OOC) + consumable usage (-1 寒髓丹 -> Remaining=0, Usable=false)
	ws, err = orch.RunWalkTurnStreamWithCallbacks(ctx, ws.ID, agent.WalkTurnRequest{
		Input:     "我是装疯试探门外眼线，顺手吞下寒髓丹",
		Intensity: "suspense",
	}, llm.StreamCallbacks{})
	if err != nil || ws.State.OOCCount != 0 {
		t.Fatalf("expected OOCCount recovered to 0, got err=%v state=%+v", err, ws.State)
	}
	snap, err := s.BuildWalkContextSnapshot(ctx, proj.ID, chOld.ID, "沈砚", ws.ID)
	if err != nil || len(snap.Items) != 1 || snap.Items[0].Usable || snap.Items[0].Remaining != 0 {
		t.Fatalf("expected 寒髓丹 depleted in snapshot, got %+v err=%v", snap.Items, err)
	}

	// Rewind pops Turn 2 cleanly
	ws, err = orch.RewindWalkSession(ctx, ws.ID)
	if err != nil || len(ws.Messages) != 2 || ws.State.OOCCount != 1 {
		t.Fatalf("walk rewind failed: err=%v len=%d ooc=%d", err, len(ws.Messages), ws.State.OOCCount)
	}

	// Compose with CreateNew=true despite bound ws.ChapterID
	var streamed strings.Builder
	chNew, err := orch.RunWalkComposeStreamWithCallbacks(ctx, ws.ID, agent.WalkComposeRequest{
		ChapterTitle: "鬼市试玉",
		CreateNew:    true,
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
	if composeSawMetaTag {
		t.Fatal("compose prompt leaked ---STATE--- or ---ACTIONS--- block from walk transcript")
	}
	if chNew.ID == chOld.ID || chNew.Title != "鬼市试玉" || !strings.Contains(chNew.DraftContent, "陆九") || streamed.Len() == 0 {
		t.Fatalf("expected brand new composed chapter, got: %+v", chNew)
	}

	// Verify stale deleted chapter ID gracefully creates a new chapter instead of failing
	chFallback, err := orch.RunWalkComposeStreamWithCallbacks(ctx, ws.ID, agent.WalkComposeRequest{
		ChapterID:    "non-existent-id",
		ChapterTitle: "降级新章",
		TargetWords:  1500,
	}, llm.StreamCallbacks{})
	if err != nil || chFallback.Title != "降级新章" {
		t.Fatalf("stale chapter fallback failed: err=%v ch=%+v", err, chFallback)
	}
}
