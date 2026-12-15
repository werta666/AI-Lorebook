package export_test

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"strings"
	"testing"

	"storyforge/backend/internal/export"
	"storyforge/backend/internal/model"
)

func TestBuildEPUBAndDOCX(t *testing.T) {
	proj := model.Project{
		ID:    "proj-001",
		Title: "青冥录 <试读版> & 修订",
		Genre: "东方仙侠悬疑",
		POV:   "第三人称有限",
		Brief: "外门弟子沈砚雨夜寻师，发现「选剑试」实为续命献祭。",
	}
	chapters := []model.Chapter{
		{
			ChapterNumber: 1,
			Title:         "雨夜孤灯",
			CanonContent:  "沈砚推开偏殿大门，风灯在雨声里晃出一片微光。\n\"师父的魂灯还亮着。\" 他低声自语。",
		},
		{
			ChapterNumber: 2,
			Title:         "鬼市血契",
			DraftContent:  "山道潮湿，寒髓丹在怀里微微发烫 & 残玉震颤不止。",
		},
	}

	// 1. Verify EPUB archive structure, mimetype compression, and valid XML
	epubBytes, err := export.BuildEPUB(proj, chapters)
	if err != nil {
		t.Fatalf("BuildEPUB failed: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(epubBytes), int64(len(epubBytes)))
	if err != nil {
		t.Fatalf("open epub zip: %v", err)
	}
	if len(zr.File) == 0 || zr.File[0].Name != "mimetype" {
		t.Fatalf("expected first zip entry to be mimetype")
	}
	if zr.File[0].Method != zip.Store {
		t.Fatalf("expected mimetype stored uncompressed (Method=Store), got %d", zr.File[0].Method)
	}
	seenCh1 := false
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(rc)
		_ = rc.Close()
		if f.Name == "mimetype" && string(raw) != "application/epub+zip" {
			t.Fatalf("unexpected mimetype: %q", string(raw))
		}
		if strings.HasSuffix(f.Name, ".xml") || strings.HasSuffix(f.Name, ".xhtml") || strings.HasSuffix(f.Name, ".opf") || strings.HasSuffix(f.Name, ".ncx") {
			dec := xml.NewDecoder(bytes.NewReader(raw))
			for {
				if _, err := dec.Token(); err != nil {
					if err == io.EOF {
						break
					}
					t.Fatalf("invalid XML in %s: %v\n%s", f.Name, err, string(raw))
				}
			}
		}
		if f.Name == "OEBPS/ch001.xhtml" {
			seenCh1 = true
			if !strings.Contains(string(raw), "雨夜孤灯") || !strings.Contains(string(raw), "沈砚推开偏殿大门") {
				t.Fatalf("ch001 missing expected content")
			}
		}
	}
	if !seenCh1 {
		t.Fatalf("missing OEBPS/ch001.xhtml")
	}

	// 2. Verify DOCX archive structure & XML validity
	docxBytes, err := export.BuildDOCX(proj, chapters)
	if err != nil {
		t.Fatalf("BuildDOCX failed: %v", err)
	}
	dzr, err := zip.NewReader(bytes.NewReader(docxBytes), int64(len(docxBytes)))
	if err != nil {
		t.Fatalf("open docx zip: %v", err)
	}
	seenDocXML := false
	for _, f := range dzr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(rc)
		_ = rc.Close()
		if strings.HasSuffix(f.Name, ".xml") || strings.HasSuffix(f.Name, ".rels") {
			dec := xml.NewDecoder(bytes.NewReader(raw))
			for {
				if _, err := dec.Token(); err != nil {
					if err == io.EOF {
						break
					}
					t.Fatalf("invalid XML in %s: %v", f.Name, err)
				}
			}
		}
		if f.Name == "word/document.xml" {
			seenDocXML = true
			s := string(raw)
			if !strings.Contains(s, "鬼市血契") || !strings.Contains(s, "&amp;") {
				t.Fatalf("word/document.xml missing chapter content or XML escaping")
			}
		}
	}
	if !seenDocXML {
		t.Fatalf("missing word/document.xml")
	}
}
