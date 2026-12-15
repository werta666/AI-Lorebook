package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"storyforge/backend/internal/api"
	"storyforge/backend/internal/db"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

func TestManuscriptSplitAndJSONBackupRoundTrip(t *testing.T) {
	chapters := store.SplitManuscriptChapters("第一章 初遇\n雨落青阶。\n\n## 第二章 夜谈\n茶凉灯微。\n")
	if len(chapters) != 2 || chapters[0].Title != "第一章 初遇" || chapters[1].Title != "第二章 夜谈" {
		t.Fatalf("unexpected manuscript split: %+v", chapters)
	}

	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	s := store.New(conn)
	srv := api.NewServer(s, llm.NewRouter(s, llm.NewClient()), "")
	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// Seed source project with linked character, item, volume
	ctx := t.Context()
	proj, _ := s.CreateProject(ctx, model.Project{Title: "原书备份", Genre: "玄幻", TargetWords: 2500})
	chChar, _ := s.CreateCharacter(ctx, model.Character{ProjectID: proj.ID, Name: "沈砚", Role: "protagonist"})
	_, _ = s.CreateItem(ctx, model.Item{ProjectID: proj.ID, Name: "残玉", OwnerCharacterID: chChar.ID})
	vol, _ := s.CreateVolume(ctx, model.Volume{ProjectID: proj.ID, Title: "第一卷"})

	// Import manuscript via HTTP
	impBody, _ := json.Marshal(map[string]any{
		"text":           "第一章 进山\n山雾沉沉。\n\n第二章 问剑\n石碑无字。\n",
		"volume_id":      vol.ID,
		"mark_committed": true,
	})
	resp, err := http.Post(ts.URL+"/api/projects/"+proj.ID+"/import-manuscript", "application/json", bytes.NewReader(impBody))
	if err != nil || resp.StatusCode != 201 {
		t.Fatalf("import manuscript failed: err=%v resp=%v", err, resp)
	}
	resp.Body.Close()

	// Export JSON backup
	resp, err = http.Get(ts.URL + "/api/projects/" + proj.ID + "/export?format=json")
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("export json failed: %v", err)
	}
	var backupBytes bytes.Buffer
	_, _ = backupBytes.ReadFrom(resp.Body)
	resp.Body.Close()

	// Restore into fresh project
	resp, err = http.Post(ts.URL+"/api/projects/import-json", "application/json", bytes.NewReader(backupBytes.Bytes()))
	if err != nil || resp.StatusCode != 201 {
		t.Fatalf("import json failed: err=%v resp=%v", err, resp)
	}
	var restored model.Project
	_ = json.NewDecoder(resp.Body).Decode(&restored)
	resp.Body.Close()

	if restored.ID == proj.ID || restored.Title != proj.Title {
		t.Fatalf("unexpected restored project: %+v", restored)
	}
	restoredChars, _ := s.ListCharacters(ctx, restored.ID)
	restoredItems, _ := s.ListItems(ctx, restored.ID)
	restoredChs, _ := s.ListChapters(ctx, restored.ID)
	restoredVols, _ := s.ListVolumes(ctx, restored.ID)
	if len(restoredChars) != 1 || len(restoredItems) != 1 || len(restoredChs) != 2 || len(restoredVols) != 1 {
		t.Fatalf("restored counts mismatch: chars=%d items=%d chs=%d vols=%d",
			len(restoredChars), len(restoredItems), len(restoredChs), len(restoredVols))
	}
	if restoredItems[0].OwnerCharacterID != restoredChars[0].ID {
		t.Fatalf("expected remapped item owner %s, got %s", restoredChars[0].ID, restoredItems[0].OwnerCharacterID)
	}
	if restoredChs[0].VolumeID != restoredVols[0].ID {
		t.Fatalf("expected remapped chapter volume %s, got %s", restoredVols[0].ID, restoredChs[0].VolumeID)
	}
}
