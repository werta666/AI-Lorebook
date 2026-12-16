package store_test

import (
	"context"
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
