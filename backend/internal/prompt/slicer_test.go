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
