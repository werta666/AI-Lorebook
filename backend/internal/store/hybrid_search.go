package store

import (
	"context"
	"math"
	"sort"
	"strings"
	"unicode"

	"storyforge/backend/internal/model"
)

// SearchChaptersHybrid blends FTS5/LIKE exact hits, Bible entity-alias expansion,
// and lightweight CJK bigram/unigram TF-IDF cosine similarity via Reciprocal Rank Fusion.
func (s *Store) SearchChaptersHybrid(ctx context.Context, projectID, query string, limit int) ([]model.SearchHit, error) {
	q := strings.TrimSpace(query)
	if q == "" {
		return []model.SearchHit{}, nil
	}
	if limit <= 0 {
		limit = 8
	}

	exactHits, err := s.SearchChapters(ctx, projectID, q, limit*2)
	if err != nil {
		exactHits = nil
	}
	exactRank := make(map[string]int, len(exactHits))
	exactSnippet := make(map[string]string, len(exactHits))
	for i, h := range exactHits {
		exactRank[h.ChapterID] = i + 1
		exactSnippet[h.ChapterID] = h.Snippet
	}

	// Expand query with matching entity aliases/descriptions from Story Bible
	expandedTerms, matchedAlias := s.expandQueryFromBible(ctx, projectID, q)
	metas, err := s.ListChapterMetas(ctx, projectID)
	if err != nil || len(metas) == 0 {
		return exactHits, nil
	}

	var chapters []model.Chapter
	if len(metas) <= 30 {
		chapters, err = s.ListChapters(ctx, projectID)
		if err != nil {
			return exactHits, nil
		}
	} else {
		// Bounded FTS5/LIKE candidate recall to avoid full-book body reads & TF-IDF scans on long books.
		seenID := make(map[string]bool, 30)
		var candIDs []string
		addCand := func(id string) {
			if id == "" || seenID[id] || len(candIDs) >= 30 {
				return
			}
			seenID[id] = true
			candIDs = append(candIDs, id)
		}
		for _, h := range exactHits {
			addCand(h.ChapterID)
		}
		for i, term := range expandedTerms {
			if i >= 4 || len(candIDs) >= 30 {
				break
			}
			if extraHits, eerr := s.SearchChapters(ctx, projectID, term, 15); eerr == nil {
				for _, h := range extraHits {
					addCand(h.ChapterID)
				}
			}
		}
		if len(candIDs) > 0 {
			for _, id := range candIDs {
				if ch, gerr := s.GetChapter(ctx, id); gerr == nil {
					chapters = append(chapters, ch)
				}
			}
		} else {
			start := max(0, len(metas)-30)
			chapters = metas[start:]
		}
	}
	if len(chapters) == 0 {
		return exactHits, nil
	}

	// Tokenize chapters into overlapping CJK bigrams + unigrams/word tokens
	docFreq := make(map[string]int)
	docTFs := make([]map[string]float64, len(chapters))
	chapText := make([]string, len(chapters))

	for i, ch := range chapters {
		body := ch.CanonContent
		if strings.TrimSpace(body) == "" {
			body = ch.DraftContent
		}
		combined := strings.Join([]string{ch.Title, ch.Summary, ch.Outline, body}, "\n")
		chapText[i] = combined
		tf := tokenizeHybrid(combined)
		docTFs[i] = tf
		for tok := range tf {
			docFreq[tok]++
		}
	}

	qCombined := q
	if len(expandedTerms) > 0 {
		qCombined = q + " " + strings.Join(expandedTerms, " ")
	}
	qTF := tokenizeHybrid(qCombined)
	if len(qTF) == 0 {
		return exactHits, nil
	}

	numDocs := float64(len(chapters))
	qVec := make(map[string]float64, len(qTF))
	var qNorm float64
	for tok, freq := range qTF {
		idf := math.Log((numDocs+1.0)/(float64(docFreq[tok])+1.0)) + 1.0
		w := (1.0 + math.Log(freq)) * idf
		qVec[tok] = w
		qNorm += w * w
	}
	qNorm = math.Sqrt(qNorm)

	type simEntry struct {
		idx   int
		score float64
	}
	var simEntries []simEntry
	for i := range chapters {
		if len(docTFs[i]) == 0 || qNorm == 0 {
			continue
		}
		var dot, dNorm float64
		for tok, freq := range docTFs[i] {
			idf := math.Log((numDocs+1.0)/(float64(docFreq[tok])+1.0)) + 1.0
			w := (1.0 + math.Log(freq)) * idf
			dNorm += w * w
			if qw, ok := qVec[tok]; ok {
				dot += qw * w
			}
		}
		if dNorm == 0 || dot == 0 {
			continue
		}
		cos := dot / (qNorm * math.Sqrt(dNorm))
		if cos > 0.03 {
			simEntries = append(simEntries, simEntry{idx: i, score: cos})
		}
	}
	sort.Slice(simEntries, func(i, j int) bool {
		return simEntries[i].score > simEntries[j].score
	})

	simRank := make(map[string]int, len(simEntries))
	simCos := make(map[string]float64, len(simEntries))
	for rank, e := range simEntries {
		cid := chapters[e.idx].ID
		simRank[cid] = rank + 1
		simCos[cid] = e.score
	}

	// Reciprocal Rank Fusion (k=40)
	type scoredHit struct {
		hit model.SearchHit
		rrf float64
	}
	var fused []scoredHit
	for i, ch := range chapters {
		er := exactRank[ch.ID]
		sr := simRank[ch.ID]
		if er == 0 && sr == 0 {
			continue
		}
		var rrf float64
		mode := "hybrid_semantic"
		if er > 0 {
			rrf += 1.4 / float64(40+er)
			mode = "exact"
		}
		if sr > 0 {
			rrf += 1.0 / float64(40+sr)
			if er == 0 && matchedAlias {
				mode = "entity_alias"
			}
		}

		snip := exactSnippet[ch.ID]
		if snip == "" {
			bestTerm := findBestSnippetTerm(chapText[i], q, expandedTerms)
			snip = extractSnippet(chapText[i], bestTerm, 90)
		}
		score := math.Round(math.Min(0.99, simCos[ch.ID]+boolBonus(er > 0, 0.35))*100) / 100
		fused = append(fused, scoredHit{
			hit: model.SearchHit{
				ChapterID: ch.ID,
				Title:     ch.Title,
				Snippet:   snip,
				Score:     score,
				MatchMode: mode,
			},
			rrf: rrf,
		})
	}

	sort.Slice(fused, func(i, j int) bool {
		return fused[i].rrf > fused[j].rrf
	})
	if len(fused) > limit {
		fused = fused[:limit]
	}
	out := make([]model.SearchHit, 0, len(fused))
	for _, f := range fused {
		out = append(out, f.hit)
	}
	return out, nil
}

func boolBonus(cond bool, val float64) float64 {
	if cond {
		return val
	}
	return 0
}

func (s *Store) expandQueryFromBible(ctx context.Context, projectID, query string) ([]string, bool) {
	qRunes := []rune(strings.ToLower(strings.TrimSpace(query)))
	var terms []string
	matchedAlias := false

	chars, _ := s.ListCharacters(ctx, projectID)
	for _, c := range chars {
		hay := strings.ToLower(strings.Join(append([]string{c.Name, c.Knowledge, c.Notes}, c.Aliases...), " "))
		if sharesConcept(qRunes, hay) {
			terms = append(terms, c.Name)
			terms = append(terms, c.Aliases...)
			matchedAlias = true
		}
	}
	items, _ := s.ListItems(ctx, projectID)
	for _, it := range items {
		hay := strings.ToLower(it.Name + " " + it.Category + " " + it.Description)
		if sharesConcept(qRunes, hay) {
			terms = append(terms, it.Name)
			if it.Category != "" {
				terms = append(terms, it.Category)
			}
			matchedAlias = true
		}
	}
	skills, _ := s.ListSkills(ctx, projectID)
	for _, sk := range skills {
		hay := strings.ToLower(sk.Name + " " + sk.Category + " " + sk.Description)
		if sharesConcept(qRunes, hay) {
			terms = append(terms, sk.Name)
			matchedAlias = true
		}
	}
	hooks, _ := s.ListPlotHooks(ctx, projectID)
	for _, h := range hooks {
		hay := strings.ToLower(h.Title + " " + h.Premise)
		if sharesConcept(qRunes, hay) {
			terms = append(terms, h.Title)
			matchedAlias = true
		}
	}
	return terms, matchedAlias
}

func sharesConcept(qRunes []rune, candidateLower string) bool {
	if len(qRunes) == 0 || candidateLower == "" {
		return false
	}
	qStr := string(qRunes)
	if strings.Contains(candidateLower, qStr) {
		return true
	}
	// Check single significant CJK char overlap when query is short or 2+ char term overlaps
	overlap := 0
	seen := make(map[rune]bool)
	for _, r := range qRunes {
		if seen[r] || unicode.IsSpace(r) || unicode.IsPunct(r) {
			continue
		}
		seen[r] = true
		if strings.ContainsRune(candidateLower, r) {
			overlap++
		}
	}
	if len(qRunes) <= 2 {
		return overlap >= 1 && containsCJK(qStr)
	}
	return overlap >= 2
}

func containsCJK(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

func tokenizeHybrid(text string) map[string]float64 {
	tf := make(map[string]float64)
	lower := strings.ToLower(text)
	var hanSeq []rune
	var wordSeq []rune

	flushHan := func() {
		for i, r := range hanSeq {
			tf[string(r)] += 0.35
			if i+1 < len(hanSeq) {
				tf[string(hanSeq[i:i+2])] += 1.0
			}
		}
		hanSeq = hanSeq[:0]
	}
	flushWord := func() {
		if len(wordSeq) > 0 {
			tf[string(wordSeq)] += 1.0
			wordSeq = wordSeq[:0]
		}
	}

	for _, r := range lower {
		if unicode.Is(unicode.Han, r) {
			flushWord()
			hanSeq = append(hanSeq, r)
		} else if unicode.IsLetter(r) || unicode.IsDigit(r) {
			flushHan()
			wordSeq = append(wordSeq, r)
		} else {
			flushHan()
			flushWord()
		}
	}
	flushHan()
	flushWord()
	return tf
}

func findBestSnippetTerm(text, query string, expanded []string) string {
	for _, term := range expanded {
		t := strings.TrimSpace(term)
		if t != "" && strings.Contains(text, t) {
			return t
		}
	}
	for _, r := range query {
		if unicode.Is(unicode.Han, r) && strings.ContainsRune(text, r) {
			return string(r)
		}
	}
	return query
}
