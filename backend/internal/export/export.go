package export

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"html"
	"strings"
	"time"

	"storyforge/backend/internal/model"
)

type exportChapter struct {
	Number int
	Title  string
	Paras  []string
}

func prepareChapters(chapters []model.Chapter) []exportChapter {
	var out []exportChapter
	for _, ch := range chapters {
		text := strings.TrimSpace(ch.CanonContent)
		if text == "" {
			text = strings.TrimSpace(ch.DraftContent)
		}
		if text == "" {
			continue
		}
		norm := strings.ReplaceAll(text, "\r\n", "\n")
		var paras []string
		for _, line := range strings.Split(norm, "\n") {
			t := strings.TrimSpace(line)
			if t != "" {
				paras = append(paras, sanitizeXMLRunes(t))
			}
		}
		title := sanitizeXMLRunes(strings.TrimSpace(ch.Title))
		if title == "" {
			title = fmt.Sprintf("第%d章", ch.ChapterNumber)
		}
		out = append(out, exportChapter{
			Number: ch.ChapterNumber,
			Title:  title,
			Paras:  paras,
		})
	}
	return out
}

func sanitizeXMLRunes(s string) string {
	return strings.Map(func(r rune) rune {
		if r == 0x09 || r == 0x0A || r == 0x0D ||
			(r >= 0x20 && r <= 0xD7FF) ||
			(r >= 0xE000 && r <= 0xFFFD) ||
			(r >= 0x10000 && r <= 0x10FFFF) {
			return r
		}
		return -1
	}, s)
}

func xmlEsc(s string) string {
	var b bytes.Buffer
	_ = xml.EscapeText(&b, []byte(sanitizeXMLRunes(s)))
	return b.String()
}

// BuildEPUB constructs an EPUB 3 archive (also backward-compatible with EPUB 2 readers via toc.ncx)
// using only Go's standard library.
func BuildEPUB(proj model.Project, chapters []model.Chapter) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	// 1. mimetype MUST be the first entry and stored uncompressed (Store method) per EPUB spec.
	mtHeader := &zip.FileHeader{
		Name:   "mimetype",
		Method: zip.Store,
	}
	w, err := zw.CreateHeader(mtHeader)
	if err != nil {
		return nil, err
	}
	if _, err := w.Write([]byte("application/epub+zip")); err != nil {
		return nil, err
	}

	writeEntry := func(name, content string) error {
		ew, err := zw.Create(name)
		if err != nil {
			return err
		}
		_, err = ew.Write([]byte(content))
		return err
	}

	// 2. META-INF/container.xml
	if err := writeEntry("META-INF/container.xml", `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`); err != nil {
		return nil, err
	}

	// 3. Stylesheet
	if err := writeEntry("OEBPS/style.css", `body { font-family: "Songti SC", "SimSun", "Noto Serif CJK SC", serif; line-height: 1.8; margin: 1.4em; color: #1c1d1f; }
h1, h2 { font-weight: 700; margin: 1.2em 0 0.8em; line-height: 1.35; }
.cover { text-align: center; margin-top: 18%; }
.meta { color: #555; font-size: 0.9em; margin: 0.6em 0 1.4em; }
.brief { text-align: left; text-indent: 2em; color: #333; margin-top: 2em; }
p { text-indent: 2em; margin: 0.45em 0; }
`); err != nil {
		return nil, err
	}

	title := xmlEsc(proj.Title)
	genre := xmlEsc(proj.Genre)
	pov := xmlEsc(proj.POV)
	brief := xmlEsc(proj.Brief)
	bookID := sanitizeXMLRunes(proj.ID)
	if bookID == "" {
		bookID = "ai-lorebook-export"
	}

	// 4. Cover page
	coverXHTML := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN">
<head><meta charset="utf-8"/><title>%s</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
  <div class="cover">
    <h1>%s</h1>
    <p class="meta">%s · %s</p>
    %s
  </div>
</body>
</html>
`, title, title, genre, pov, func() string {
		if brief == "" {
			return ""
		}
		return `<p class="brief">` + brief + `</p>`
	}())
	if err := writeEntry("OEBPS/cover.xhtml", coverXHTML); err != nil {
		return nil, err
	}

	// 5. Chapters
	expChaps := prepareChapters(chapters)
	var manifestItems strings.Builder
	var spineItems strings.Builder
	var navLis strings.Builder
	var ncxNavPoints strings.Builder

	navLis.WriteString(`      <li><a href="cover.xhtml">扉页简介</a></li>` + "\n")
	ncxNavPoints.WriteString(`    <navPoint id="navPoint-0" playOrder="1"><navLabel><text>扉页简介</text></navLabel><content src="cover.xhtml"/></navPoint>` + "\n")

	for i, ch := range expChaps {
		fname := fmt.Sprintf("ch%03d.xhtml", i+1)
		id := fmt.Sprintf("ch%03d", i+1)
		fullTitle := xmlEsc(fmt.Sprintf("第%d章 %s", ch.Number, ch.Title))

		var ps strings.Builder
		for _, p := range ch.Paras {
			ps.WriteString("  <p>" + html.EscapeString(p) + "</p>\n")
		}
		chXHTML := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN">
<head><meta charset="utf-8"/><title>%s</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
  <h2>%s</h2>
%s</body>
</html>
`, fullTitle, fullTitle, ps.String())
		if err := writeEntry("OEBPS/"+fname, chXHTML); err != nil {
			return nil, err
		}

		fmt.Fprintf(&manifestItems, `    <item id="%s" href="%s" media-type="application/xhtml+xml"/>`+"\n", id, fname)
		fmt.Fprintf(&spineItems, `    <itemref idref="%s"/>`+"\n", id)
		fmt.Fprintf(&navLis, `      <li><a href="%s">%s</a></li>`+"\n", fname, fullTitle)
		fmt.Fprintf(&ncxNavPoints, `    <navPoint id="navPoint-%d" playOrder="%d"><navLabel><text>%s</text></navLabel><content src="%s"/></navPoint>`+"\n", i+1, i+2, fullTitle, fname)
	}

	// 6. nav.xhtml (EPUB 3 navigation)
	navXHTML := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN">
<head><meta charset="utf-8"/><title>目录</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目录</h1>
    <ol>
%s    </ol>
  </nav>
</body>
</html>
`, navLis.String())
	if err := writeEntry("OEBPS/nav.xhtml", navXHTML); err != nil {
		return nil, err
	}

	// 7. toc.ncx (EPUB 2 compatibility)
	tocNCX := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="urn:uuid:%s"/>
    <meta name="dtb:depth" content="1"/>
  </head>
  <docTitle><text>%s</text></docTitle>
  <navMap>
%s  </navMap>
</ncx>
`, xmlEsc(bookID), title, ncxNavPoints.String())
	if err := writeEntry("OEBPS/toc.ncx", tocNCX); err != nil {
		return nil, err
	}

	// 8. content.opf
	modified := time.Now().UTC().Format("2006-01-02T15:04:05Z")
	contentOPF := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId" xml:lang="zh-CN">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="BookId">urn:uuid:%s</dc:identifier>
    <dc:title>%s</dc:title>
    <dc:language>zh-CN</dc:language>
    <dc:creator>AI-Lorebook</dc:creator>
    <meta property="dcterms:modified">%s</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
%s  </manifest>
  <spine toc="ncx">
    <itemref idref="cover"/>
%s  </spine>
</package>
`, xmlEsc(bookID), title, modified, manifestItems.String(), spineItems.String())
	if err := writeEntry("OEBPS/content.opf", contentOPF); err != nil {
		return nil, err
	}

	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// BuildDOCX constructs a clean OpenXML Word (.docx) manuscript archive with Chinese typography styles.
func BuildDOCX(proj model.Project, chapters []model.Chapter) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	writeEntry := func(name, content string) error {
		ew, err := zw.Create(name)
		if err != nil {
			return err
		}
		_, err = ew.Write([]byte(content))
		return err
	}

	if err := writeEntry("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>
`); err != nil {
		return nil, err
	}

	if err := writeEntry("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>
`); err != nil {
		return nil, err
	}

	if err := writeEntry("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>
`); err != nil {
		return nil, err
	}

	if err := writeEntry("word/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr>
      <w:rFonts w:ascii="Calibri" w:eastAsia="宋体" w:hAnsi="Calibri"/>
      <w:sz w:val="24"/>
      <w:szCs w:val="24"/>
    </w:rPr>
    <w:pPr>
      <w:spacing w:after="140" w:line="360" w:lineRule="auto"/>
      <w:ind w:firstLineChars="200" w:firstLine="480"/>
    </w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="BookTitle">
    <w:name w:val="Title"/>
    <w:pPr><w:jc w:val="center"/><w:spacing w:before="480" w:after="240"/></w:pPr>
    <w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="44"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:spacing w:before="360" w:after="180"/><w:ind w:firstLineChars="0" w:firstLine="0"/></w:pPr>
    <w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="32"/></w:rPr>
  </w:style>
</w:styles>
`); err != nil {
		return nil, err
	}

	var body strings.Builder
	// Book Title & Meta
	fmt.Fprintf(&body, `<w:p><w:pPr><w:pStyle w:val="BookTitle"/></w:pPr><w:r><w:t>%s</w:t></w:r></w:p>`+"\n", xmlEsc(proj.Title))
	metaLine := strings.TrimSpace(fmt.Sprintf("%s · %s", proj.Genre, proj.POV))
	fmt.Fprintf(&body, `<w:p><w:pPr><w:jc w:val="center"/><w:ind w:firstLine="0"/></w:pPr><w:r><w:t>%s</w:t></w:r></w:p>`+"\n", xmlEsc(metaLine))
	if strings.TrimSpace(proj.Brief) != "" {
		fmt.Fprintf(&body, `<w:p><w:r><w:t>%s</w:t></w:r></w:p>`+"\n", xmlEsc(proj.Brief))
	}

	expChaps := prepareChapters(chapters)
	for _, ch := range expChaps {
		body.WriteString(`<w:p><w:r><w:br w:type="page"/></w:r></w:p>` + "\n")
		hTitle := fmt.Sprintf("第%d章 %s", ch.Number, ch.Title)
		fmt.Fprintf(&body, `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>%s</w:t></w:r></w:p>`+"\n", xmlEsc(hTitle))
		for _, p := range ch.Paras {
			fmt.Fprintf(&body, `<w:p><w:r><w:t xml:space="preserve">%s</w:t></w:r></w:p>`+"\n", xmlEsc(p))
		}
	}

	docXML := fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
%s    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>
`, body.String())
	if err := writeEntry("word/document.xml", docXML); err != nil {
		return nil, err
	}

	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
