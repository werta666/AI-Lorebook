package store_test

import (
	"context"
	"testing"

	"storyforge/backend/internal/model"
)

func TestSearchChaptersHybridAndPacing(t *testing.T) {
	ctx := context.Background()
	s := openTestStore(t, false)

	proj, err := s.CreateProject(ctx, model.Project{
		Title: "青冥录",
		Genre: "仙侠",
	})
	if err != nil {
		t.Fatal(err)
	}

	_, err = s.CreateCharacter(ctx, model.Character{
		ProjectID: proj.ID,
		Name:      "沈砚",
		Aliases:   []string{"小沈", "执灯师弟"},
	})
	if err != nil {
		t.Fatal(err)
	}

	ch1, err := s.CreateChapter(ctx, model.Chapter{
		ProjectID:     proj.ID,
		ChapterNumber: 1,
		Title:         "雨夜惊变",
		CanonContent:  "暴雨倾盆！沈砚拔剑斩断追兵退路，危机逼近死局！「逃！」他喝破黑暗！",
		Status:        "committed",
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.CreateChapter(ctx, model.Chapter{
		ProjectID:     proj.ID,
		ChapterNumber: 2,
		Title:         "宗门早课",
		DraftContent:  "清晨雾散，众人各自收拾行囊，沿石阶走回外门院落。",
		Status:        "drafted",
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.CreateChapter(ctx, model.Chapter{
		ProjectID:     proj.ID,
		ChapterNumber: 3,
		Title:         "药房领丹",
		DraftContent:  "午后阳光平淡，照着檐角青苔。执事按例登记名册，众人依次散去。",
		Status:        "drafted",
	})
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.CreateChapter(ctx, model.Chapter{
		ProjectID:     proj.ID,
		ChapterNumber: 4,
		Title:         "山道巡夜",
		DraftContent:  "山风平缓吹过，木牌坊静静立在路口，值夜弟子核对花名册。",
		Status:        "drafted",
	})
	if err != nil {
		t.Fatal(err)
	}

	// Alias query "执灯师弟" is NOT verbatim in Chapter 1, yet should recall Chapter 1 via entity-alias hybrid search
	hits, err := s.SearchChaptersHybrid(ctx, proj.ID, "执灯师弟", 5)
	if err != nil {
		t.Fatalf("SearchChaptersHybrid failed: %v", err)
	}
	if len(hits) == 0 || hits[0].ChapterID != ch1.ID {
		t.Fatalf("expected alias query to recall ch1 (%s), got %+v", ch1.ID, hits)
	}
	if hits[0].MatchMode != "entity_alias" && hits[0].MatchMode != "hybrid_semantic" {
		t.Fatalf("expected entity_alias or hybrid_semantic match_mode, got %q", hits[0].MatchMode)
	}

	// Pacing check: ch1 high tension, ch2-4 flat stretch warning
	points, err := s.ComputeProjectPacing(ctx, proj.ID)
	if err != nil {
		t.Fatalf("ComputeProjectPacing failed: %v", err)
	}
	if len(points) != 4 {
		t.Fatalf("expected 4 pacing points, got %d", len(points))
	}
	if points[0].TensionScore <= points[1].TensionScore {
		t.Fatalf("expected ch1 tension (%d) > ch2 tension (%d)", points[0].TensionScore, points[1].TensionScore)
	}
	if !points[2].FlatWarning || !points[3].FlatWarning {
		t.Fatalf("expected flat_warning=true for flat chapters ch2-ch4, got %+v", points)
	}
}
