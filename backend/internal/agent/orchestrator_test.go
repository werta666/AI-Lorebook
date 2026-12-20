package agent_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"storyforge/backend/internal/agent"
	"storyforge/backend/internal/db"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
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

		var content string
		switch {
		case strings.Contains(sys, "定点修订师"):
			content = "雨夜寒风掠过屋檐，林渊横起断月剑，指节发白。"
		case strings.Contains(sys, "网文写手"):
			content = "雨夜冷风吹过，林渊握紧断月剑。"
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

		if req.Stream {
			w.Header().Set("Content-Type", "text/event-stream")
			chunk, _ := json.Marshal(map[string]any{
				"choices": []any{map[string]any{"delta": map[string]any{"content": content}}},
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

func TestRunProjectIdeateWithoutMaxTokens(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	var sawMaxTokens bool
	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var raw map[string]any
		_ = json.NewDecoder(r.Body).Decode(&raw)
		if _, exists := raw["max_tokens"]; exists {
			sawMaxTokens = true
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{
				"content": `{"title":"夜班冥钞","genre":"现代民俗悬疑","tone":"阴冷诡谲、节奏紧凑","pov":"第三人称有限","target_words":3000,"prohibitions":"严禁无代价破局","style_guide":"多用夜雨声、塑料袋摩擦声与数字对比白描","brief":"外卖员林安深夜接到一单送往废弃火葬场的订单，从此每次准时送达都会收到一张冥币，必须在子时便利店买命续寿。"}`,
			}}},
			"usage": map[string]int{"prompt_tokens": 80, "completion_tokens": 90},
		})
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "Mock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-x", Models: []string{"m1"}, IsDefault: true,
	})
	// Even if role_routes previously saved max_tokens=16384, Router must clear it to 0.
	_ = s.SaveRoleRoutes(ctx, []model.RoleRoute{{Role: "architect", Temperature: 0.7, MaxTokens: 16384}})

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))
	out, err := orch.RunProjectIdeate(ctx, model.ProjectIdeateRequest{Idea: "外卖员收到冥币买命"})
	if err != nil {
		t.Fatalf("RunProjectIdeate: %v", err)
	}
	if sawMaxTokens {
		t.Fatalf("expected max_tokens NOT to be sent in OpenAI request payload")
	}
	if out.Title != "夜班冥钞" || out.Brief == "" || out.StyleGuide == "" {
		t.Fatalf("unexpected ideate result: %+v", out)
	}
}

func TestSettlerSlicingAndRetrospectiveDeadCheckAndRollVolume(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, _ := s.CreateProject(ctx, model.Project{Title: "千章总成测试", Genre: "仙侠", TargetWords: 1500})
	// 1. Create 25 characters (>15 threshold): 1 protagonist + 1 mentioned NPC + 23 unrelated + 1 dead mentor
	_, _ = s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "林玄", Role: "protagonist", Status: "alive"})
	_, _ = s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "老王", Role: "supporting", Status: "alive"})
	_, _ = s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "亡师沈沧", Role: "supporting", Status: "dead"})
	for i := 0; i < 22; i++ {
		_, _ = s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: fmt.Sprintf("无关路人%02d", i), Role: "minor", Status: "alive"})
	}
	_, _ = s.CreateItem(ctx, model.Item{ProjectID: proj.ID, Name: "废丹残渣", Status: "consumed", Quantity: 0})
	_, _ = s.CreatePlotHook(ctx, model.PlotHook{ProjectID: proj.ID, Title: "已完结小悬念", Status: "resolved"})
	chCheck, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 1, Title: "首战", Outline: "林玄求助老王"})

	// Check Settler slicing
	ref, err := agent.BuildSettlerEntityRef(ctx, s, chCheck, "林玄找到老王商议对策。")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(ref, "林玄") || !strings.Contains(ref, "老王") {
		t.Fatalf("expected 林玄 and 老王 in sliced settler ref:\n%s", ref)
	}
	if strings.Contains(ref, "无关路人10") || strings.Contains(ref, "废丹残渣") || strings.Contains(ref, "已完结小悬念") {
		t.Fatalf("expected unrelated/consumed/resolved entities excluded from settler ref:\n%s", ref)
	}

	// Check retrospective dead character check: warning vs blocking
	warnFindings := agent.RunStaticHardChecks(ctx, s, proj.ID, model.Chapter{
		DraftContent: "他独自坐在院中，忽然回忆起亡师沈沧生前留下的嘱托。",
	})
	if len(warnFindings) != 1 || warnFindings[0].Severity != "warning" {
		t.Fatalf("expected retrospective mention downgraded to warning, got %+v", warnFindings)
	}
	blockFindings := agent.RunStaticHardChecks(ctx, s, proj.ID, model.Chapter{
		DraftContent: "大殿木门轰然碎裂，亡师沈沧提剑大步走入喝问。",
	})
	if len(blockFindings) != 1 || blockFindings[0].Severity != "blocking" {
		t.Fatalf("expected direct action by dead character to remain blocking, got %+v", blockFindings)
	}

	// 2. Test RunAutopilot with TargetCount=4, AutoRollVolume=true, ChaptersPerVolume=2 + AutopilotManager
	projRoll, _ := s.CreateProject(ctx, model.Project{Title: "自动滚卷测试", Genre: "玄幻", TargetWords: 1200})
	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Stream   bool `json:"stream"`
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		sys := ""
		if len(body.Messages) > 0 {
			sys = body.Messages[0].Content
		}
		content := "节拍1：稳步推进。"
		switch {
		case strings.Contains(sys, "卷级总编剧导演"):
			content = `{"finished_end_state":"第一卷结束，成功脱困","finished_irreversible_change":"山门封印破损","next_volume":{"title":"第二卷：北境风云","summary":"北上寻访宗门遗脉","irreversible_change":"唤醒北境古阵"},"new_storylines":[{"title":"北境寻脉","kind":"main","beats":["抵达雪原","找到遗迹"]}]}`
		case strings.Contains(sys, "Auditor") || strings.Contains(sys, "审稿"):
			content = `{"score":92,"findings":[],"summary":"ok"}`
		case strings.Contains(sys, "Settler") || strings.Contains(sys, "结算"):
			content = `{"chapter_summary":"主角继续推进当前节点","character_updates":[],"new_characters":[],"item_updates":[],"new_items":[],"skill_updates":[],"new_skills":[],"timeline_events":[],"hook_updates":[],"new_hooks":[],"storyline_updates":[]}`
		case strings.Contains(sys, "写手") || strings.Contains(sys, "修订"):
			content = "风雪夜归人，林玄推开山门继续前行。"
		}
		if body.Stream {
			w.Header().Set("Content-Type", "text/event-stream")
			thinkChunk, _ := json.Marshal(map[string]any{
				"choices": []any{map[string]any{"delta": map[string]any{"reasoning_content": "快速核查中"}}},
			})
			chunk, _ := json.Marshal(map[string]any{
				"choices": []any{map[string]any{"delta": map[string]any{"content": content}}},
			})
			_, _ = w.Write([]byte("data: " + string(thinkChunk) + "\n\n"))
			_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
			_, _ = w.Write([]byte("data: [DONE]\n\n"))
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"choices": []any{map[string]any{"message": map[string]any{"content": content}}},
			"usage":   map[string]int{"prompt_tokens": 100, "completion_tokens": 40},
		})
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "Mock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-x", Models: []string{"m1"}, IsDefault: true,
	})

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))
	mgr := agent.NewAutopilotManager(s, orch)
	job, err := mgr.Start(ctx, projRoll.ID, agent.AutopilotRequest{
		TargetCount:       4,
		AutoRollVolume:    true,
		ChaptersPerVolume: 2,
		AutoCommit:        true,
	})
	if err != nil {
		t.Fatalf("mgr.Start: %v", err)
	}
	if job.ID == "" || job.Total != 4 {
		t.Fatalf("unexpected started job: %+v", job)
	}

	var finalJob model.AutopilotJob
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		jobs, _ := mgr.List(ctx, projRoll.ID)
		if len(jobs) > 0 && jobs[0].Status != "running" {
			finalJob = jobs[0]
			break
		}
		time.Sleep(30 * time.Millisecond)
	}
	if finalJob.Status != "completed" || finalJob.Completed != 4 {
		t.Fatalf("expected completed 4/4 job, got status=%q completed=%d err=%q pause=%q logs=%v",
			finalJob.Status, finalJob.Completed, finalJob.ErrorMessage, finalJob.PauseReason, finalJob.Logs)
	}

	vols, _ := s.ListVolumes(ctx, projRoll.ID)
	sls, _ := s.ListStorylines(ctx, projRoll.ID)
	chs, _ := s.ListChapters(ctx, projRoll.ID)
	if len(vols) != 2 || vols[0].EndState == "" || vols[1].Title != "第二卷：北境风云" {
		t.Fatalf("expected 2 volumes with v1 end_state and v2 title, got %+v", vols)
	}
	if len(sls) != 1 || sls[0].Title != "北境寻脉" {
		t.Fatalf("expected rolled storyline 北境寻脉, got %+v", sls)
	}
	if len(chs) != 4 {
		t.Fatalf("expected 4 dynamically created chapters, got %d", len(chs))
	}
}

func TestSkipAIAuditAndAuditorContextSlimming(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, _ := s.CreateProject(ctx, model.Project{
		Title: "审稿瘦身测试", Genre: "玄幻", TargetWords: 2000, StyleGuide: "独特文风约束_SHOULD_HIDE_FOR_AUDITOR",
	})
	v1, _ := s.CreateVolume(ctx, model.Volume{ProjectID: proj.ID, SortOrder: 1, Title: "第一卷", EndState: "前卷总结_HIDE"})
	v2, _ := s.CreateVolume(ctx, model.Volume{ProjectID: proj.ID, SortOrder: 2, Title: "第二卷"})
	ch1, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, VolumeID: v1.ID, ChapterNumber: 1, Title: "第一章"})
	_, _ = s.SaveChapterDraft(ctx, ch1.ID, "第一章尾段原文。", "draft", "")
	ch2, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, VolumeID: v2.ID, ChapterNumber: 2, Title: "第二章", Outline: "正面交锋"})
	_, _ = s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, VolumeID: v2.ID, ChapterNumber: 3, Title: "第三章", Outline: "下章剧透_HIDE"})

	audCtx, err := prompt.BuildChapterContextForRole(ctx, s, ch2.ID, "auditor", "", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, forbid := range []string{"独特文风约束_SHOULD_HIDE_FOR_AUDITOR", "# 前卷里程碑", "# 前序章节摘要", "# 下一章预告", "下章剧透_HIDE"} {
		if strings.Contains(audCtx.UserContext, forbid) {
			t.Fatalf("expected %q omitted from auditor context, got:\n%s", forbid, audCtx.UserContext)
		}
	}
	if !strings.Contains(audCtx.UserContext, "# 上一章结尾原文衔接") {
		t.Fatalf("expected immediate previous tail kept for auditor continuity")
	}

	_, _ = s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "死敌黑鸦", Role: "antagonist", Status: "dead"})

	var auditCalls int
	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Stream   bool `json:"stream"`
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		sys := ""
		if len(body.Messages) > 0 {
			sys = body.Messages[0].Content
		}
		content := "节拍1：稳步推进。"
		switch {
		case strings.Contains(sys, "证据化审稿员") || strings.Contains(sys, "Auditor"):
			auditCalls++
			content = `{"summary":"ok","findings":[]}`
		case strings.Contains(sys, "状态结算员") || strings.Contains(sys, "Settler"):
			content = `{"chapter_summary":"ok","character_updates":[],"new_characters":[],"item_updates":[],"new_items":[],"skill_updates":[],"new_skills":[],"timeline_events":[],"hook_updates":[],"new_hooks":[]}`
		case strings.Contains(sys, "写手"):
			content = "大殿之外，死敌黑鸦忽然持刀现身拦路。"
		}
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{"content": content}}}})
		_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
		_, _ = w.Write([]byte("data: [DONE]\n\n"))
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "Mock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-x", Models: []string{"m1"}, IsDefault: true,
	})
	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))
	sum, err := orch.RunAutopilot(ctx, proj.ID, agent.AutopilotRequest{
		ChapterIDs:  []string{ch2.ID},
		SkipAIAudit: true,
		AutoCommit:  true,
	}, agent.AutopilotHooks{})
	if err != nil {
		t.Fatalf("RunAutopilot SkipAIAudit: %v", err)
	}
	if auditCalls != 0 {
		t.Fatalf("expected 0 AI auditor calls with SkipAIAudit=true, got %d", auditCalls)
	}
	if !sum.Paused || sum.PausedChapterID != ch2.ID {
		t.Fatalf("expected static dead-char check to pause pipeline even with SkipAIAudit=true, got %+v", sum)
	}
}

func TestDisableThinkingAndFallbackRetryOnHTTP400(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	var sawNoThink, sawFallback int
	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var raw map[string]any
		_ = json.NewDecoder(r.Body).Decode(&raw)
		if kw, ok := raw["chat_template_kwargs"].(map[string]any); ok {
			if en, _ := kw["enable_thinking"].(bool); !en {
				sawNoThink++
				http.Error(w, "unknown parameter: chat_template_kwargs", http.StatusBadRequest)
				return
			}
		}
		sawFallback++
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{
			"choices": []any{map[string]any{"delta": map[string]any{"content": `{"summary":"回退通过","findings":[]}`}}},
		})
		_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
		_, _ = w.Write([]byte("data: [DONE]\n\n"))
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "StrictOpenAI", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-x", Models: []string{"m1"}, IsDefault: true,
	})
	proj, _ := s.CreateProject(ctx, model.Project{Title: "回退测试", Genre: "悬疑"})
	ch, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 1, Title: "第一章", DraftContent: "林渊推开门。"})
	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))

	out, err := orch.RunAuditor(ctx, ch.ID, "")
	if err != nil {
		t.Fatalf("RunAuditor fallback failed: %v", err)
	}
	if sawNoThink != 1 || sawFallback != 1 || out.AuditReport == nil || out.AuditReport.Summary != "回退通过" {
		t.Fatalf("unexpected fallback counters/report: sawNoThink=%d sawFallback=%d report=%+v", sawNoThink, sawFallback, out.AuditReport)
	}

	revOut, err := orch.RunReviserStream(ctx, ch.ID, "spot_fix", nil, "", "", func(string) error { return nil })
	if err != nil {
		t.Fatalf("RunReviserStream fallback failed: %v", err)
	}
	if sawNoThink != 2 || sawFallback != 2 || revOut.DraftContent == "" {
		t.Fatalf("expected RunReviserStream to send enable_thinking=false and fallback cleanly: noThink=%d fb=%d", sawNoThink, sawFallback)
	}
}

func TestRunSurgicalFixPatchesOnlyConflictWindow(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	mockServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{
			"choices": []any{map[string]any{"delta": map[string]any{"content": "第15行：已改为基础黑雾试探。"}}},
		})
		_, _ = w.Write([]byte("data: " + string(chunk) + "\n\n"))
		_, _ = w.Write([]byte("data: [DONE]\n\n"))
	}))
	defer mockServer.Close()

	_, _ = s.CreateProvider(ctx, model.LLMProvider{
		Name: "SurgMock", APIFormat: "openai_chat", BaseURL: mockServer.URL, APIKey: "sk-s", Models: []string{"m1"}, IsDefault: true,
	})
	proj, _ := s.CreateProject(ctx, model.Project{Title: "外科修复测试", Genre: "玄幻"})
	var lines []string
	for i := 1; i <= 30; i++ {
		lines = append(lines, fmt.Sprintf("第%d行：原文保持不变。", i))
	}
	lines[14] = "第15行：闻杰龙施展了违规硫毒雾。"
	ch, _ := s.CreateChapter(ctx, model.Chapter{
		ProjectID: proj.ID, ChapterNumber: 1, Title: "外科章", DraftContent: strings.Join(lines, "\n"),
	})

	orch := agent.NewOrchestrator(s, llm.NewRouter(s, llm.NewClient()))
	patched, err := orch.RunSurgicalFix(ctx, ch.ID, []model.AuditFinding{
		{Code: "AUD-1", Severity: "blocking", LineStart: 15, LineEnd: 15, Quote: "违规硫毒雾", Reason: "未达雾凝", Suggestion: "改为基础黑雾试探"},
	}, "", llm.StreamCallbacks{})
	if err != nil {
		t.Fatalf("RunSurgicalFix: %v", err)
	}
	if !strings.Contains(patched.DraftContent, "第1行：原文保持不变。") || !strings.Contains(patched.DraftContent, "第30行：原文保持不变。") {
		t.Fatalf("expected untouched outer lines L1 and L30 preserved:\n%s", patched.DraftContent)
	}
	if strings.Contains(patched.DraftContent, "违规硫毒雾") || !strings.Contains(patched.DraftContent, "已改为基础黑雾试探") {
		t.Fatalf("expected conflict window replaced cleanly:\n%s", patched.DraftContent)
	}
}
