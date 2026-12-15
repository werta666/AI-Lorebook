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
