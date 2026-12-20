package store_test

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"

	"storyforge/backend/internal/db"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

func openTestStore(t *testing.T, onDisk bool) *store.Store {
	t.Helper()
	path := ":memory:"
	if onDisk {
		path = filepath.Join(t.TempDir(), "test.db")
	}
	conn, err := db.Open(path)
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	return store.New(conn)
}

func TestWALAndForeignKeys(t *testing.T) {
	s := openTestStore(t, true)
	var mode string
	if err := s.DB().QueryRow(`PRAGMA journal_mode`).Scan(&mode); err != nil {
		t.Fatal(err)
	}
	if mode != "wal" {
		t.Fatalf("expected journal_mode=wal, got %q", mode)
	}
	var fk int
	if err := s.DB().QueryRow(`PRAGMA foreign_keys`).Scan(&fk); err != nil {
		t.Fatal(err)
	}
	if fk != 1 {
		t.Fatalf("expected foreign_keys=1, got %d", fk)
	}
}

func TestBibleCRUDAndCommitAtomic(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)

	proj, err := s.CreateProject(ctx, model.Project{
		Title:       "问道长生",
		Genre:       "玄幻",
		POV:         "第三人称有限",
		TargetWords: 3000,
	})
	if err != nil {
		t.Fatal(err)
	}

	rule, err := s.CreateWorldRule(ctx, model.WorldRule{
		ProjectID: proj.ID, Category: "力量体系", Title: "灵根铁律", Content: "凡人无灵根不可引气入体", Priority: 1,
	})
	if err != nil || rule.ID == "" {
		t.Fatalf("create rule: %v", err)
	}

	hero, err := s.CreateCharacter(ctx, model.Character{
		ProjectID: proj.ID, Name: "林渊", Role: "protagonist", Status: "alive", Location: "青云镇", PowerLevel: "炼气一层",
	})
	if err != nil {
		t.Fatal(err)
	}

	sword, err := s.CreateItem(ctx, model.Item{
		ProjectID: proj.ID, Name: "断月剑", Category: "武器", OwnerCharacterID: hero.ID, Quantity: 1, Status: "intact",
	})
	if err != nil {
		t.Fatal(err)
	}

	skill, err := s.CreateSkill(ctx, model.Skill{
		ProjectID: proj.ID, Name: "微光剑诀", OwnerCharacterID: hero.ID, Proficiency: "初窥门径",
	})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := s.CreateTimelineEvent(ctx, model.TimelineEvent{
		ProjectID: proj.ID, StoryTime: "天历元年春", Title: "初入宗门", CharacterIDs: []string{hero.ID},
	}); err != nil {
		t.Fatal(err)
	}

	hook, err := s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID: proj.ID, Title: "玉佩来历", Premise: "胸前残破玉佩会吸收灵气", Status: "planted", PlantedChapter: 1,
	})
	if err != nil {
		t.Fatal(err)
	}

	ch, err := s.CreateChapter(ctx, model.Chapter{
		ProjectID: proj.ID,
		Title:     "青云夜雨",
		Outline:   "林渊在破庙中斩杀黑衣探子，灵力耗尽",
		BoundEntities: model.BoundEntities{
			CharacterIDs: []string{hero.ID},
			ItemIDs:      []string{sword.ID},
			SkillIDs:     []string{skill.ID},
			HookIDs:      []string{hook.ID},
			RuleIDs:      []string{rule.ID},
		},
	})
	if err != nil {
		t.Fatal(err)
	}

	draft := "夜雨如注。林渊握紧断月剑，施展微光剑诀逼退了黑衣探子。\n胸前的残破玉佩忽然微微发烫，将一缕阴寒灵气吞没其中。"
	ch, err = s.SaveChapterDraft(ctx, ch.ID, draft, "draft", "initial draft")
	if err != nil {
		t.Fatal(err)
	}
	if ch.WordCount == 0 || ch.Status != "drafted" {
		t.Fatalf("unexpected draft state: wc=%d status=%s", ch.WordCount, ch.Status)
	}

	// Commit with valid updates + one missing character ID (should warn, not fail)
	newLoc := "城外破庙"
	newPower := "炼气二层"
	newStatus := "advanced"
	zero := 0
	consumed := "consumed"
	res, err := s.CommitChapter(ctx, ch.ID, model.StateDiff{
		ChapterSummary: "林渊于破庙击退黑衣探子并突破炼气二层，玉佩异动。",
		CharacterUpdates: []model.CharacterUpdate{
			{ID: hero.ID, Location: &newLoc, PowerLevel: &newPower},
			{ID: "non-existent-id", Location: &newLoc},
		},
		ItemUpdates: []model.ItemUpdate{
			{ID: sword.ID, Quantity: &zero, Status: &consumed},
		},
		HookUpdates: []model.HookUpdate{
			{ID: hook.ID, Status: &newStatus},
		},
		TimelineEvents: []model.NewTimelineEvent{
			{StoryTime: "天历元年夏夜", Title: "破庙遇袭", Description: "击退黑衣探子", Location: "城外破庙", CharacterIDs: []string{hero.ID}},
		},
	})
	if err != nil {
		t.Fatalf("commit chapter: %v", err)
	}
	if res.Chapter.Status != "committed" || res.Chapter.CanonContent != draft {
		t.Fatalf("chapter not committed properly: status=%s", res.Chapter.Status)
	}
	if len(res.Warnings) != 1 {
		t.Fatalf("expected 1 warning for missing id, got %v", res.Warnings)
	}

	// Verify updated Bible
	chars, _ := s.ListCharacters(ctx, proj.ID)
	if chars[0].Location != newLoc || chars[0].PowerLevel != newPower {
		t.Fatalf("character not updated: %+v", chars[0])
	}
	items, _ := s.ListItems(ctx, proj.ID)
	if items[0].Status != "consumed" || items[0].Quantity != 0 {
		t.Fatalf("item not updated: %+v", items[0])
	}
	hooks, _ := s.ListPlotHooks(ctx, proj.ID)
	if hooks[0].Status != "advanced" || hooks[0].LastAdvancedChapter != 1 {
		t.Fatalf("hook not updated: %+v", hooks[0])
	}
	snaps, _ := s.ListSnapshots(ctx, proj.ID)
	if len(snaps) != 1 {
		t.Fatalf("expected 1 snapshot, got %d", len(snaps))
	}

	// Verify FTS5 Chinese trigram search (>=3 chars) and LIKE fallback (<3 chars)
	hits, err := s.SearchChapters(ctx, proj.ID, "残破玉佩", 5)
	if err != nil {
		t.Fatalf("fts search: %v", err)
	}
	if len(hits) != 1 || hits[0].ChapterID != ch.ID {
		t.Fatalf("expected fts hit for 残破玉佩, got %+v", hits)
	}
	shortHits, err := s.SearchChapters(ctx, proj.ID, "玉佩", 5)
	if err != nil || len(shortHits) != 1 {
		t.Fatalf("expected short search hit, err=%v hits=%+v", err, shortHits)
	}

	// Verify revisions and restore
	revs, err := s.ListRevisions(ctx, ch.ID)
	if err != nil || len(revs) < 2 {
		t.Fatalf("expected >=2 revisions, got %d err=%v", len(revs), err)
	}
	if _, err := s.RestoreRevision(ctx, ch.ID, revs[len(revs)-1].ID); err != nil {
		t.Fatalf("restore revision: %v", err)
	}

	// Verify cascade delete
	if err := s.DeleteProject(ctx, proj.ID); err != nil {
		t.Fatalf("delete project: %v", err)
	}
	hitsAfter, err := s.SearchChapters(ctx, proj.ID, "残破玉佩", 5)
	if err != nil || len(hitsAfter) != 0 {
		t.Fatalf("expected 0 hits after project delete, got %+v err=%v", hitsAfter, err)
	}
}

func TestTopologyAndWalkSessions(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)

	proj, _ := s.CreateProject(ctx, model.Project{Title: "拓扑测试"})
	a, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "甲", Role: "protagonist"})
	b, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "乙", Role: "antagonist"})
	_, _ = s.CreateItem(ctx, model.Item{ProjectID: proj.ID, Name: "玄铁令", OwnerCharacterID: a.ID})
	_, _ = s.CreateRelation(ctx, model.EntityRelation{
		ProjectID: proj.ID, SourceType: "character", SourceID: a.ID, TargetType: "character", TargetID: b.ID, Label: "宿敌", Strength: 5,
	})

	graph, err := s.GetTopologyGraph(ctx, proj.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(graph.Nodes) != 3 || len(graph.Edges) != 2 {
		t.Fatalf("expected 3 nodes and 2 edges (1 inferred + 1 explicit), got %d nodes %d edges", len(graph.Nodes), len(graph.Edges))
	}

	ws, err := s.CreateWalkSession(ctx, model.WalkSession{
		ProjectID: proj.ID, Mode: "roleplay", Persona: "甲", Title: "客栈试探",
	})
	if err != nil || ws.ID == "" {
		t.Fatalf("create walk: %v", err)
	}
	ws.Messages = append(ws.Messages, model.WalkMessage{Role: "user", Content: "推门而入", CreatedAt: store.NowISO()})
	updated, err := s.UpdateWalkSession(ctx, ws)
	if err != nil || len(updated.Messages) != 1 {
		t.Fatalf("update walk: %v", err)
	}
	if err := s.DeleteWalkSession(ctx, ws.ID); err != nil {
		t.Fatalf("delete walk: %v", err)
	}
}

func TestSeedDemoProject(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)

	proj, err := s.SeedDemoProject(ctx)
	if err != nil {
		t.Fatalf("SeedDemoProject: %v", err)
	}
	if proj.ID == "" || proj.Title == "" {
		t.Fatalf("expected non-empty demo project, got %+v", proj)
	}
	rules, _ := s.ListWorldRules(ctx, proj.ID)
	chars, _ := s.ListCharacters(ctx, proj.ID)
	items, _ := s.ListItems(ctx, proj.ID)
	skills, _ := s.ListSkills(ctx, proj.ID)
	hooks, _ := s.ListPlotHooks(ctx, proj.ID)
	rels, _ := s.ListRelations(ctx, proj.ID)
	chaps, _ := s.ListChapters(ctx, proj.ID)
	walks, _ := s.ListWalkSessions(ctx, proj.ID)

	if len(rules) < 3 || len(chars) != 5 || len(items) != 4 || len(skills) != 3 || len(hooks) != 4 || len(rels) < 5 || len(chaps) != 3 || len(walks) != 1 {
		t.Fatalf("unexpected counts: rules=%d chars=%d items=%d skills=%d hooks=%d rels=%d chaps=%d walks=%d",
			len(rules), len(chars), len(items), len(skills), len(hooks), len(rels), len(chaps), len(walks))
	}
	if chaps[0].Status != "committed" {
		t.Fatalf("expected Ch.1 committed, got %q", chaps[0].Status)
	}
}

func TestApplyBiblePatchFallbackMatching(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)
	proj, err := s.SeedDemoProject(ctx)
	if err != nil {
		t.Fatal(err)
	}

	// Update Character power_level with empty ID + annotated name, plus Skill/Timeline/Hook by name/title only
	res, err := s.ApplyBiblePatch(ctx, proj.ID, model.BiblePatch{
		CharactersUpdate: []model.Character{
			{ID: "", Name: "沈砚（主角）", PowerLevel: "金丹初期"},
		},
		SkillsUpdate: []model.Skill{
			{ID: "", Name: "青冥引气诀", Proficiency: "化境"},
		},
		TimelineUpdate: []model.TimelineEvent{
			{ID: "", Title: "血契封丹旧案", Location: "青冥剑冢"},
		},
		HooksUpdate: []model.PlotHook{
			{ID: "", Title: "青冥残玉的另一半", Status: "advanced"},
		},
	})
	if err != nil {
		t.Fatalf("ApplyBiblePatch: %v", err)
	}
	if res.Updated != 4 {
		t.Fatalf("expected 4 updated entities, got %d warnings=%v", res.Updated, res.Warnings)
	}

	chars, _ := s.ListCharacters(ctx, proj.ID)
	var gotPower string
	for _, c := range chars {
		if c.Name == "沈砚" {
			gotPower = c.PowerLevel
		}
	}
	if gotPower != "金丹初期" {
		t.Fatalf("expected 沈砚 power_level='金丹初期', got %q", gotPower)
	}
}

func TestStorylineCRUDAndCommitAdvance(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)
	proj, _ := s.CreateProject(ctx, model.Project{Title: "故事线测试", Genre: "玄幻", TargetWords: 2500})
	ch, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 1, Title: "第一章", Outline: "开篇"})
	_, _ = s.SaveChapterDraft(ctx, ch.ID, "第一章正文完成第二个节点。", "draft", "")

	sl, err := s.CreateStoryline(ctx, model.Storyline{
		ProjectID: proj.ID,
		Title:     "觉醒与入宗",
		Kind:      "main",
		Beats: []model.StoryBeat{
			{Title: "觉醒异常"},
			{Title: "血战脱身"},
			{Title: "拜入外门"},
		},
	})
	if err != nil {
		t.Fatalf("CreateStoryline: %v", err)
	}
	if sl.Progress != 0 {
		t.Fatalf("expected 0%% initial progress, got %d", sl.Progress)
	}

	sl.Beats[0].Done = true
	sl, err = s.UpdateStoryline(ctx, sl)
	if err != nil {
		t.Fatalf("UpdateStoryline: %v", err)
	}
	if sl.Progress != 33 {
		t.Fatalf("expected 33%% after 1/3 beat, got %d", sl.Progress)
	}

	state2 := "刚脱身重伤"
	if _, err := s.CommitChapter(ctx, ch.ID, model.StateDiff{
		ChapterSummary: "击败追兵",
		StorylineUpdates: []model.StorylineUpdate{
			{ID: sl.ID, CompletedBeats: []string{"血战脱身"}, CurrentState: &state2},
		},
	}); err != nil {
		t.Fatalf("CommitChapter beat 2: %v", err)
	}
	list, _ := s.ListStorylines(ctx, proj.ID)
	if len(list) != 1 || list[0].Progress != 66 || list[0].CurrentState != state2 || list[0].Beats[1].ChapterNumber != 1 {
		t.Fatalf("expected 66%% progress & beat 2 at ch1, got %+v", list)
	}

	if _, err := s.CommitChapter(ctx, ch.ID, model.StateDiff{
		ChapterSummary: "正式拜入",
		StorylineUpdates: []model.StorylineUpdate{
			{ID: sl.ID, CompletedBeats: []string{"拜入外门"}},
		},
	}); err != nil {
		t.Fatalf("CommitChapter beat 3: %v", err)
	}
	list, _ = s.ListStorylines(ctx, proj.ID)
	if list[0].Progress != 100 || list[0].Status != "completed" {
		t.Fatalf("expected 100%% completed storyline, got %+v", list[0])
	}

	if err := s.DeleteStoryline(ctx, sl.ID); err != nil {
		t.Fatalf("DeleteStoryline: %v", err)
	}
	list, _ = s.ListStorylines(ctx, proj.ID)
	if len(list) != 0 {
		t.Fatalf("expected empty list after delete, got %d", len(list))
	}
}

func TestSnapshotRetentionAndAutopilotJobCRUD(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)
	proj, _ := s.CreateProject(ctx, model.Project{Title: "千章快照裁剪", Genre: "奇幻", TargetWords: 2000})

	for i := 1; i <= 25; i++ {
		ch, err := s.CreateChapter(ctx, model.Chapter{
			ProjectID: proj.ID, ChapterNumber: i, Title: "第章", Outline: "推进",
		})
		if err != nil {
			t.Fatalf("CreateChapter %d: %v", i, err)
		}
		_, _ = s.SaveChapterDraft(ctx, ch.ID, "正文内容", "draft", "")
		if _, err := s.CommitChapter(ctx, ch.ID, model.StateDiff{ChapterSummary: "摘要"}); err != nil {
			t.Fatalf("CommitChapter %d: %v", i, err)
		}
	}

	snaps, err := s.ListSnapshots(ctx, proj.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(snaps) != 20 {
		t.Fatalf("expected 20 retained snapshots after 25 commits (ch20 is within last 20), got %d", len(snaps))
	}
	if snaps[0].ChapterNumber != 25 || snaps[len(snaps)-1].ChapterNumber != 6 {
		t.Fatalf("expected snapshots range 25..6, got %d..%d", snaps[0].ChapterNumber, snaps[len(snaps)-1].ChapterNumber)
	}

	job, err := s.CreateAutopilotJob(ctx, model.AutopilotJob{
		ProjectID: proj.ID, Status: "running", Total: 10, Completed: 2,
		RequestJSON: `{"target_count":10}`, CompletedIDs: []string{"c1", "c2"},
		Logs: []string{"init"},
	})
	if err != nil {
		t.Fatalf("CreateAutopilotJob: %v", err)
	}
	job.Completed = 3
	job.CurrentStage = "write"
	if err := s.UpdateAutopilotJob(ctx, job); err != nil {
		t.Fatalf("UpdateAutopilotJob: %v", err)
	}
	if err := s.MarkStaleAutopilotJobsPaused(ctx); err != nil {
		t.Fatalf("MarkStaleAutopilotJobsPaused: %v", err)
	}
	got, err := s.GetAutopilotJob(ctx, job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != "paused" || got.PauseReason == "" || got.Completed != 3 || len(got.CompletedIDs) != 2 {
		t.Fatalf("unexpected paused job after stale mark: %+v", got)
	}
}

func TestListChapterMetasAndHybridSearchBounded(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)
	proj, _ := s.CreateProject(ctx, model.Project{Title: "元数据与检索", Genre: "悬疑", TargetWords: 2000})

	for i := 1; i <= 35; i++ {
		ch, err := s.CreateChapter(ctx, model.Chapter{
			ProjectID: proj.ID, ChapterNumber: i, Title: fmt.Sprintf("第%d章", i), Outline: "推进剧情",
		})
		if err != nil {
			t.Fatal(err)
		}
		body := fmt.Sprintf("第%d章常规正文段落，夜色沉沉。", i)
		if i == 3 {
			body = "他在暗格里摸到一枚缺角玄鸟火漆印记，顿时惊觉十年前旧案未了。"
		}
		_, _ = s.SaveChapterDraft(ctx, ch.ID, body, "draft", "")
		if _, err := s.CommitChapter(ctx, ch.ID, model.StateDiff{ChapterSummary: fmt.Sprintf("第%d章摘要", i)}); err != nil {
			t.Fatalf("CommitChapter %d: %v", i, err)
		}
	}

	metas, err := s.ListChapterMetas(ctx, proj.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(metas) != 35 {
		t.Fatalf("expected 35 chapter metas, got %d", len(metas))
	}
	if metas[2].DraftContent != "" || metas[2].CanonContent != "" || metas[2].WordCount == 0 || metas[2].Status != "committed" || metas[2].Summary == "" {
		t.Fatalf("expected empty content bodies + intact metadata on meta row, got %+v", metas[2])
	}

	hits, err := s.SearchChaptersHybrid(ctx, proj.ID, "玄鸟火漆", 5)
	if err != nil {
		t.Fatal(err)
	}
	foundCh3 := false
	for _, h := range hits {
		if h.Title == "第3章" {
			foundCh3 = true
			break
		}
	}
	if !foundCh3 {
		t.Fatalf("expected 第3章 recalled by SearchChaptersHybrid over 35 chapters, got %+v", hits)
	}
}
