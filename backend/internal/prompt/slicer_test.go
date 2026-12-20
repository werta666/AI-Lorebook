package prompt_test

import (
	"context"
	"strings"
	"testing"

	"storyforge/backend/internal/db"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/prompt"
	"storyforge/backend/internal/store"
)

func TestBuildChapterContextSlicesBoundEntities(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, _ := s.CreateProject(ctx, model.Project{Title: "切片测试", Genre: "悬疑", TargetWords: 2500})
	r1, _ := s.CreateWorldRule(ctx, model.WorldRule{ProjectID: proj.ID, Category: "铁律", Title: "时间不可逆", Content: "死人不可复生", Priority: 1})
	_, _ = s.CreateWorldRule(ctx, model.WorldRule{ProjectID: proj.ID, Category: "背景", Title: "无关设定", Content: "北方常年下雪", Priority: 2})

	hero, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "陈默", Role: "protagonist", Status: "alive"})
	boundNPC, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "林探长", Role: "supporting", Status: "alive"})
	unboundNPC, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "路人甲", Role: "minor", Status: "alive"})

	ch, _ := s.CreateChapter(ctx, model.Chapter{
		ProjectID: proj.ID,
		Title:     "雨夜审讯",
		Outline:   "陈默与林探长对峙",
		BoundEntities: model.BoundEntities{
			CharacterIDs: []string{hero.ID, boundNPC.ID},
			RuleIDs:      []string{r1.ID},
		},
	})

	preview, err := prompt.BuildChapterContext(ctx, s, ch.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(preview.UserContext, "时间不可逆") {
		t.Fatalf("expected priority 1 rule in context")
	}
	if strings.Contains(preview.UserContext, "无关设定") {
		t.Fatalf("did not expect unbound priority 2 rule in context")
	}
	if !strings.Contains(preview.UserContext, boundNPC.Name) {
		t.Fatalf("expected bound NPC %s in context", boundNPC.Name)
	}
	if strings.Contains(preview.UserContext, unboundNPC.Name) {
		t.Fatalf("did not expect unbound minor NPC %s in context", unboundNPC.Name)
	}
	if strings.Contains(preview.UserContext, "暂无绑定") {
		t.Fatalf("did not expect empty-category placeholder bloat in context")
	}

	// Keyword auto-trigger test: outline mentions an unbound item & unbound P2 rule tag
	_, _ = s.CreateItem(ctx, model.Item{ProjectID: proj.ID, Name: "青铜古灯", Grade: "中品", Quantity: 1, Status: "intact"})
	_, _ = s.CreateWorldRule(ctx, model.WorldRule{ProjectID: proj.ID, Category: "宗规", Title: "宵禁令", Content: "子时后不得外出", Priority: 2, Tags: []string{"灯油"}})
	chAuto, _ := s.CreateChapter(ctx, model.Chapter{
		ProjectID: proj.ID,
		Title:     "夜巡",
		Outline:   "陈默手持青铜古灯检查灯油",
	})
	autoPrev, err := prompt.BuildChapterContext(ctx, s, chAuto.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(autoPrev.UserContext, "青铜古灯") || !strings.Contains(autoPrev.UserContext, "宵禁令") {
		t.Fatalf("expected keyword auto-triggered item & rule, got: %s", autoPrev.UserContext)
	}
	if len(autoPrev.AutoTriggered) < 2 {
		t.Fatalf("expected >= 2 auto_triggered hits, got %d", len(autoPrev.AutoTriggered))
	}

	// Ultra-lightweight inline context test
	inlineCtx, err := prompt.BuildInlineContext(ctx, s, chAuto.ID, "陈默握着青铜古灯缓缓前行。")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(inlineCtx, "青铜古灯") || len(inlineCtx) >= len(autoPrev.UserContext) {
		t.Fatalf("expected compact inline context mentioning 青铜古灯")
	}

	// Custom prompt override check
	if err := s.SetCustomPrompt(ctx, "writer", "自定义写手规则"); err != nil {
		t.Fatal(err)
	}
	preview2, err := prompt.BuildChapterContext(ctx, s, ch.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if preview2.SystemPrompt != "自定义写手规则" {
		t.Fatalf("expected overridden writer prompt, got %q", preview2.SystemPrompt)
	}
}

func TestSlicerStorylineRelationsAndPrevNextContinuity(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, _ := s.CreateProject(ctx, model.Project{Title: "衔接测试", Genre: "玄幻", TargetWords: 2500})
	hero, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "林川", Role: "protagonist", Status: "alive"})
	senior, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "苏晚", Role: "supporting", Status: "alive"})
	_, _ = s.CreateRelation(ctx, model.EntityRelation{
		ProjectID:  proj.ID,
		SourceType: "character",
		SourceID:   hero.ID,
		TargetType: "character",
		TargetID:   senior.ID,
		Label:      "师姐弟",
		Notes:      "互相试探",
	})
	_, _ = s.CreateStoryline(ctx, model.Storyline{
		ProjectID:    proj.ID,
		Title:        "觉醒试炼",
		Kind:         "main",
		Status:       "active",
		CurrentState: "初醒灵根",
		CharacterIDs: []string{hero.ID},
		Beats: []model.StoryBeat{
			{Title: "灵根觉醒", Done: true, ChapterNumber: 1},
			{Title: "踏入内殿", Done: false},
		},
	})

	ch1, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 1, Title: "石门之外", Outline: "开篇"})
	_, _ = s.SaveChapterDraft(ctx, ch1.ID, "长夜风急。他推开石门，寒风迎面扑来。", "draft", "")
	ch2, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 2, Title: "内殿试锋", Outline: "进入内殿"})
	_, _ = s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 3, Title: "秘境钟响", Outline: "秘境试炼开启"})

	prev, err := prompt.BuildChapterContext(ctx, s, ch2.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"# 上一章结尾原文衔接",
		"他推开石门，寒风迎面扑来。",
		"# 下一章预告",
		"秘境试炼开启",
		"# 活跃故事线进度",
		"50%",
		"初醒灵根",
		"# 出场人物核心关系网",
		"师姐弟",
		"苏晚",
	} {
		if !strings.Contains(prev.UserContext, want) {
			t.Fatalf("expected %q in UserContext, got:\n%s", want, prev.UserContext)
		}
	}
}

func TestSlicerVolumePyramidMemory(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, _ := s.CreateProject(ctx, model.Project{Title: "金字塔记忆", Genre: "仙侠", TargetWords: 3000})
	v1, _ := s.CreateVolume(ctx, model.Volume{
		ProjectID:          proj.ID,
		SortOrder:          1,
		Title:              "第一卷：潜渊",
		Summary:            "外门求生",
		EndState:           "主角击杀戒律堂主并叛逃南疆",
		IrreversibleChange: "青冥宗护山阵核心受损",
	})
	v2, _ := s.CreateVolume(ctx, model.Volume{
		ProjectID: proj.ID,
		SortOrder: 2,
		Title:     "第二卷：南疆血誓",
		Summary:   "隐姓埋名调查十年前血契",
	})
	_, _ = s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, VolumeID: v1.ID, ChapterNumber: 1, Title: "旧卷尾章"})
	_, _ = s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, VolumeID: v2.ID, ChapterNumber: 2, Title: "南疆雨夜"})
	ch3, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, VolumeID: v2.ID, ChapterNumber: 3, Title: "鬼市再遇", Outline: "入城试探"})

	_, _ = s.CreateStoryline(ctx, model.Storyline{
		ProjectID: proj.ID, Title: "已完结旧线", Kind: "sub", Status: "completed",
		Beats: []model.StoryBeat{{Title: "旧节点", Done: true}},
	})
	_, _ = s.CreateStoryline(ctx, model.Storyline{
		ProjectID: proj.ID, Title: "南疆寻线索", Kind: "main", Status: "active",
		CurrentState: "刚抵达黑水坊",
		Beats:        []model.StoryBeat{{Title: "混入坊市"}},
	})

	prev, err := prompt.BuildChapterContext(ctx, s, ch3.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"# 前卷里程碑（全书长期记忆）",
		"第一卷：潜渊",
		"主角击杀戒律堂主并叛逃南疆",
		"青冥宗护山阵核心受损",
		"- 本卷进度：第 2/2 章",
		"南疆寻线索",
	} {
		if !strings.Contains(prev.UserContext, want) {
			t.Fatalf("expected %q in UserContext, got:\n%s", want, prev.UserContext)
		}
	}
	if strings.Contains(prev.UserContext, "已完结旧线") {
		t.Fatalf("did not expect completed storyline when active storylines exist, got:\n%s", prev.UserContext)
	}
}

func TestSlicerStageGatingNoSpoilerNoRepeat(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, _ := s.CreateProject(ctx, model.Project{Title: "阶段门禁测试", Genre: "玄幻", TargetWords: 2500})
	ch1, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 1, Title: "第一章", Outline: "开篇"})
	_, _ = s.SaveChapterDraft(ctx, ch1.ID, "第一章已经完成了灵根觉醒。", "draft", "")
	ch2, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 2, Title: "第二章", Outline: "进入黑水集市"})
	ch5, _ := s.CreateChapter(ctx, model.Chapter{ProjectID: proj.ID, ChapterNumber: 5, Title: "第五章", Outline: "远期宗门大比"})

	_, _ = s.CreateStoryline(ctx, model.Storyline{
		ProjectID: proj.ID, Title: "已完结主线甲", Kind: "main", Status: "completed",
		Beats: []model.StoryBeat{{Title: "早已收官", Done: true, ChapterNumber: 1}},
	})
	_, _ = s.CreateStoryline(ctx, model.Storyline{
		ProjectID: proj.ID, Title: "主线试炼", Kind: "main", Status: "active",
		Beats: []model.StoryBeat{
			{Title: "节点1灵根觉醒", Done: true, ChapterNumber: 1},
			{Title: "节点2集市探查", Done: false},
			{Title: "节点3禁地决战未来", Done: false},
		},
	})

	_, _ = s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID: proj.ID, Title: "第1章已回收伏笔", Premise: "早就解决",
		Status: "resolved", PlantedChapter: 1, ResolvedChapter: 1,
	})
	_, _ = s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID: proj.ID, Title: "第2章当期伏笔", Premise: "集市摊位出现异常残玉",
		Status: "planted", PlantedChapter: 2, ExpectedPayoffChapter: 6,
	})
	_, _ = s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID: proj.ID, Title: "第5章未来伏笔", Premise: "宗门大比暗杀密令",
		Status: "planted", PlantedChapter: 5, ExpectedPayoffChapter: 10,
	})

	_, _ = s.CreateTimelineEvent(ctx, model.TimelineEvent{
		ProjectID: proj.ID, StoryTime: "第5日", Title: "第5章未来事件",
		Description: "大比血案爆发", ChapterID: ch5.ID,
	})

	prev, err := prompt.BuildChapterContext(ctx, s, ch2.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"本阶段唯一目标",
		"节点2集市探查",
		"后续尚有1个未开启阶段",
		"第2章当期伏笔",
		"★本章首次埋设",
	} {
		if !strings.Contains(prev.UserContext, want) {
			t.Fatalf("expected %q in UserContext, got:\n%s", want, prev.UserContext)
		}
	}
	for _, forbid := range []string{
		"节点3禁地决战未来",
		"已完结主线甲",
		"第1章已回收伏笔",
		"第5章未来伏笔",
		"第5章未来事件",
	} {
		if strings.Contains(prev.UserContext, forbid) {
			t.Fatalf("did not expect future/completed spoiler %q in UserContext, got:\n%s", forbid, prev.UserContext)
		}
	}
}

func TestSlicerMarksUnmetSkillPrerequisite(t *testing.T) {
	ctx := context.Background()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	s := store.New(conn)

	proj, _ := s.CreateProject(ctx, model.Project{Title: "技能前置测试", Genre: "玄幻", TargetWords: 2000})
	hero, _ := s.CreateCharacter(ctx, model.Character{
		ProjectID: proj.ID, Name: "闻杰龙", Role: "protagonist", Status: "alive", PowerLevel: "武境·明劲｜雾修·雾感",
	})
	skHigh, _ := s.CreateSkill(ctx, model.Skill{
		ProjectID: proj.ID, Name: "硫毒雾", OwnerCharacterID: hero.ID, Prerequisites: "雾凝境界", Description: "剧毒雾团绝招细节",
	})
	skLow, _ := s.CreateSkill(ctx, model.Skill{
		ProjectID: proj.ID, Name: "蚀雾诀", OwnerCharacterID: hero.ID, Prerequisites: "心智通透，执念深重", Description: "基础引雾功法",
	})
	ch, _ := s.CreateChapter(ctx, model.Chapter{
		ProjectID: proj.ID, ChapterNumber: 1, Title: "第一章", Outline: "交锋",
		BoundEntities: model.BoundEntities{CharacterIDs: []string{hero.ID}, SkillIDs: []string{skHigh.ID, skLow.ID}},
	})
	writerCtx, err := prompt.BuildChapterContextForRole(ctx, s, ch.ID, "writer", "", "")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(writerCtx.UserContext, "剧毒雾团绝招细节") || !strings.Contains(writerCtx.UserContext, "硫毒雾") || !strings.Contains(writerCtx.UserContext, "未解锁") {
		t.Fatalf("expected locked skill detail hidden from writer with ban-list name, got:\n%s", writerCtx.UserContext)
	}
	audCtx, err := prompt.BuildChapterContextForRole(ctx, s, ch.ID, "auditor", "", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(audCtx.UserContext, "\n") {
		if strings.Contains(line, "硫毒雾") && !strings.Contains(line, "⛔当前境界未达前置·本章严禁施展") {
			t.Fatalf("expected unmet prereq warning on 硫毒雾 line for auditor, got: %s", line)
		}
		if strings.Contains(line, "蚀雾诀") && strings.Contains(line, "⛔当前境界未达前置") {
			t.Fatalf("did not expect unmet prereq warning on 蚀雾诀 line, got: %s", line)
		}
	}
}
