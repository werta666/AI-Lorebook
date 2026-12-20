package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"storyforge/backend/internal/model"
)

// --- Volumes ---

func (s *Store) ListVolumes(ctx context.Context, projectID string) ([]model.Volume, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, sort_order, title, summary, end_state, irreversible_change, created_at
		FROM volumes WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Volume{}
	for rows.Next() {
		var v model.Volume
		if err := rows.Scan(&v.ID, &v.ProjectID, &v.SortOrder, &v.Title, &v.Summary, &v.EndState, &v.IrreversibleChange, &v.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

func (s *Store) CreateVolume(ctx context.Context, v model.Volume) (model.Volume, error) {
	if v.ID == "" {
		v.ID = NewID()
	}
	if v.SortOrder == 0 {
		v.SortOrder = 1
	}
	v.CreatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO volumes (id, project_id, sort_order, title, summary, end_state, irreversible_change, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		v.ID, v.ProjectID, v.SortOrder, v.Title, v.Summary, v.EndState, v.IrreversibleChange, v.CreatedAt)
	return v, err
}

func (s *Store) UpdateVolume(ctx context.Context, v model.Volume) (model.Volume, error) {
	res, err := s.db.ExecContext(ctx, `
		UPDATE volumes SET sort_order=?, title=?, summary=?, end_state=?, irreversible_change=? WHERE id=?`,
		v.SortOrder, v.Title, v.Summary, v.EndState, v.IrreversibleChange, v.ID)
	if err != nil {
		return v, err
	}
	return v, ensureAffected(res)
}

func (s *Store) DeleteVolume(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM volumes WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// --- Chapters ---

func normalizeBoundEntities(b model.BoundEntities) model.BoundEntities {
	if b.CharacterIDs == nil {
		b.CharacterIDs = []string{}
	}
	if b.ItemIDs == nil {
		b.ItemIDs = []string{}
	}
	if b.SkillIDs == nil {
		b.SkillIDs = []string{}
	}
	if b.HookIDs == nil {
		b.HookIDs = []string{}
	}
	if b.RuleIDs == nil {
		b.RuleIDs = []string{}
	}
	return b
}

func scanChapter(scanner interface{ Scan(...any) error }) (model.Chapter, error) {
	var ch model.Chapter
	var boundRaw, auditRaw, diffRaw string
	err := scanner.Scan(
		&ch.ID, &ch.ProjectID, &ch.VolumeID, &ch.ChapterNumber, &ch.Title,
		&ch.Outline, &ch.Memo, &ch.DraftContent, &ch.CanonContent, &ch.Summary,
		&ch.WordCount, &ch.Status, &boundRaw, &auditRaw, &diffRaw, &ch.UpdatedAt,
	)
	if err != nil {
		return ch, err
	}
	if strings.TrimSpace(boundRaw) != "" {
		_ = json.Unmarshal([]byte(boundRaw), &ch.BoundEntities)
	}
	ch.BoundEntities = normalizeBoundEntities(ch.BoundEntities)
	if strings.TrimSpace(auditRaw) != "" {
		var ar model.AuditReport
		if json.Unmarshal([]byte(auditRaw), &ar) == nil {
			ch.AuditReport = &ar
		}
	}
	if strings.TrimSpace(diffRaw) != "" {
		var sd model.StateDiff
		if json.Unmarshal([]byte(diffRaw), &sd) == nil {
			ch.PendingDiff = &sd
		}
	}
	return ch, nil
}

func (s *Store) ListChapters(ctx context.Context, projectID string) ([]model.Chapter, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, volume_id, chapter_number, title, outline, memo, draft_content, canon_content, summary, word_count, status, bound_entities, audit_report, pending_diff, updated_at
		FROM chapters WHERE project_id = ? ORDER BY chapter_number ASC, updated_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Chapter{}
	for rows.Next() {
		ch, err := scanChapter(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, ch)
	}
	return out, rows.Err()
}

// ListChapterMetas fetches chapter metadata without large draft_content/canon_content columns.
func (s *Store) ListChapterMetas(ctx context.Context, projectID string) ([]model.Chapter, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, volume_id, chapter_number, title, outline, memo, '' AS draft_content, '' AS canon_content, summary, word_count, status, bound_entities, audit_report, pending_diff, updated_at
		FROM chapters WHERE project_id = ? ORDER BY chapter_number ASC, updated_at ASC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.Chapter{}
	for rows.Next() {
		ch, err := scanChapter(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, ch)
	}
	return out, rows.Err()
}

func (s *Store) GetChapter(ctx context.Context, id string) (model.Chapter, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT id, project_id, volume_id, chapter_number, title, outline, memo, draft_content, canon_content, summary, word_count, status, bound_entities, audit_report, pending_diff, updated_at
		FROM chapters WHERE id = ?`, id)
	ch, err := scanChapter(row)
	if errors.Is(err, sql.ErrNoRows) {
		return ch, ErrNotFound
	}
	return ch, err
}

func (s *Store) CreateChapter(ctx context.Context, ch model.Chapter) (model.Chapter, error) {
	if ch.ID == "" {
		ch.ID = NewID()
	}
	if ch.Status == "" {
		ch.Status = "planned"
	}
	if ch.ChapterNumber <= 0 {
		var maxNum sql.NullInt64
		_ = s.db.QueryRowContext(ctx, `SELECT MAX(chapter_number) FROM chapters WHERE project_id = ?`, ch.ProjectID).Scan(&maxNum)
		ch.ChapterNumber = int(maxNum.Int64) + 1
	}
	ch.BoundEntities = normalizeBoundEntities(ch.BoundEntities)
	activeText := ch.DraftContent
	if activeText == "" {
		activeText = ch.CanonContent
	}
	ch.WordCount = CountWords(activeText)
	ch.UpdatedAt = NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO chapters (id, project_id, volume_id, chapter_number, title, outline, memo, draft_content, canon_content, summary, word_count, status, bound_entities, audit_report, pending_diff, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?)`,
		ch.ID, ch.ProjectID, ch.VolumeID, ch.ChapterNumber, ch.Title, ch.Outline, ch.Memo,
		ch.DraftContent, ch.CanonContent, ch.Summary, ch.WordCount, ch.Status,
		marshalJSON(ch.BoundEntities), ch.UpdatedAt)
	return ch, err
}

func (s *Store) UpdateChapter(ctx context.Context, ch model.Chapter) (model.Chapter, error) {
	ch.BoundEntities = normalizeBoundEntities(ch.BoundEntities)
	activeText := ch.DraftContent
	if activeText == "" {
		activeText = ch.CanonContent
	}
	ch.WordCount = CountWords(activeText)
	ch.UpdatedAt = NowISO()
	auditRaw := ""
	if ch.AuditReport != nil {
		auditRaw = marshalJSON(ch.AuditReport)
	}
	diffRaw := ""
	if ch.PendingDiff != nil {
		diffRaw = marshalJSON(ch.PendingDiff)
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE chapters
		SET volume_id=?, chapter_number=?, title=?, outline=?, memo=?, draft_content=?, canon_content=?, summary=?, word_count=?, status=?, bound_entities=?, audit_report=?, pending_diff=?, updated_at=?
		WHERE id=?`,
		ch.VolumeID, ch.ChapterNumber, ch.Title, ch.Outline, ch.Memo, ch.DraftContent, ch.CanonContent,
		ch.Summary, ch.WordCount, ch.Status, marshalJSON(ch.BoundEntities), auditRaw, diffRaw, ch.UpdatedAt, ch.ID)
	if err != nil {
		return ch, err
	}
	if err := ensureAffected(res); err != nil {
		return ch, err
	}
	return s.GetChapter(ctx, ch.ID)
}

func (s *Store) SaveChapterDraft(ctx context.Context, chapterID, draft, kind, note string) (model.Chapter, error) {
	var updated model.Chapter
	err := s.withTx(ctx, func(tx *sql.Tx) error {
		now := NowISO()
		wc := CountWords(draft)
		status := "drafted"
		res, err := tx.ExecContext(ctx, `
			UPDATE chapters SET draft_content=?, word_count=?, status=CASE WHEN status='committed' THEN 'drafted' ELSE ? END, updated_at=? WHERE id=?`,
			draft, wc, status, now, chapterID)
		if err != nil {
			return err
		}
		if err := ensureAffected(res); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `
			INSERT INTO chapter_revisions (id, chapter_id, kind, content, word_count, note, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)`,
			NewID(), chapterID, kind, draft, wc, note, now)
		return err
	})
	if err != nil {
		return updated, err
	}
	return s.GetChapter(ctx, chapterID)
}

func (s *Store) SaveChapterMemo(ctx context.Context, chapterID, memo string) (model.Chapter, error) {
	now := NowISO()
	res, err := s.db.ExecContext(ctx, `UPDATE chapters SET memo=?, updated_at=? WHERE id=?`, memo, now, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	if err := ensureAffected(res); err != nil {
		return model.Chapter{}, err
	}
	return s.GetChapter(ctx, chapterID)
}

func (s *Store) SaveChapterAudit(ctx context.Context, chapterID string, report model.AuditReport) (model.Chapter, error) {
	now := NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE chapters SET audit_report=?, status=CASE WHEN status='committed' THEN status ELSE 'audited' END, updated_at=? WHERE id=?`,
		marshalJSON(report), now, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	if err := ensureAffected(res); err != nil {
		return model.Chapter{}, err
	}
	return s.GetChapter(ctx, chapterID)
}

func (s *Store) SaveChapterPendingDiff(ctx context.Context, chapterID string, diff model.StateDiff) (model.Chapter, error) {
	now := NowISO()
	res, err := s.db.ExecContext(ctx, `UPDATE chapters SET pending_diff=?, updated_at=? WHERE id=?`,
		marshalJSON(diff), now, chapterID)
	if err != nil {
		return model.Chapter{}, err
	}
	if err := ensureAffected(res); err != nil {
		return model.Chapter{}, err
	}
	return s.GetChapter(ctx, chapterID)
}

func (s *Store) DeleteChapter(ctx context.Context, id string) error {
	return s.withTx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM chapters_fts WHERE chapter_id = ?`, id); err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, `DELETE FROM chapters WHERE id = ?`, id)
		if err != nil {
			return err
		}
		return ensureAffected(res)
	})
}

// --- Revisions ---

func (s *Store) ListRevisions(ctx context.Context, chapterID string) ([]model.ChapterRevision, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, chapter_id, kind, content, word_count, note, created_at
		FROM chapter_revisions WHERE chapter_id = ? ORDER BY created_at DESC`, chapterID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.ChapterRevision{}
	for rows.Next() {
		var r model.ChapterRevision
		if err := rows.Scan(&r.ID, &r.ChapterID, &r.Kind, &r.Content, &r.WordCount, &r.Note, &r.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) RestoreRevision(ctx context.Context, chapterID, revID string) (model.Chapter, error) {
	var content string
	err := s.db.QueryRowContext(ctx, `SELECT content FROM chapter_revisions WHERE id = ? AND chapter_id = ?`, revID, chapterID).Scan(&content)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Chapter{}, ErrNotFound
	}
	if err != nil {
		return model.Chapter{}, err
	}
	return s.SaveChapterDraft(ctx, chapterID, content, "restore", "restored from revision "+revID)
}

// --- Snapshots & FTS5 Search ---

func (s *Store) ListSnapshots(ctx context.Context, projectID string) ([]model.StateSnapshot, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, chapter_id, chapter_number, snapshot_json, created_at
		FROM state_snapshots WHERE project_id = ? ORDER BY chapter_number DESC, created_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.StateSnapshot{}
	for rows.Next() {
		var sn model.StateSnapshot
		if err := rows.Scan(&sn.ID, &sn.ProjectID, &sn.ChapterID, &sn.ChapterNumber, &sn.SnapshotJSON, &sn.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, sn)
	}
	return out, rows.Err()
}

func (s *Store) SearchChapters(ctx context.Context, projectID, query string, limit int) ([]model.SearchHit, error) {
	q := strings.TrimSpace(query)
	if q == "" {
		return []model.SearchHit{}, nil
	}
	if limit <= 0 {
		limit = 8
	}
	// Trigram FTS5 requires >= 3 characters; fall back to LIKE for short 1-2 char Chinese terms.
	if len([]rune(q)) < 3 {
		like := "%" + q + "%"
		rows, err := s.db.QueryContext(ctx, `
			SELECT id, title, CASE WHEN canon_content != '' THEN canon_content ELSE draft_content END
			FROM chapters WHERE project_id = ? AND (title LIKE ? OR canon_content LIKE ? OR draft_content LIKE ?)
			ORDER BY chapter_number DESC LIMIT ?`, projectID, like, like, like, limit)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []model.SearchHit{}
		for rows.Next() {
			var hit model.SearchHit
			var content string
			if err := rows.Scan(&hit.ChapterID, &hit.Title, &content); err != nil {
				return nil, err
			}
			hit.Snippet = extractSnippet(content, q, 90)
			out = append(out, hit)
		}
		return out, rows.Err()
	}

	safeQ := `"` + strings.ReplaceAll(q, `"`, `""`) + `"`
	rows, err := s.db.QueryContext(ctx, `
		SELECT chapter_id, title, snippet(chapters_fts, 3, '【', '】', '...', 24)
		FROM chapters_fts WHERE project_id = ? AND chapters_fts MATCH ? LIMIT ?`, projectID, safeQ, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.SearchHit{}
	for rows.Next() {
		var hit model.SearchHit
		if err := rows.Scan(&hit.ChapterID, &hit.Title, &hit.Snippet); err != nil {
			return nil, err
		}
		out = append(out, hit)
	}
	return out, rows.Err()
}

func extractSnippet(text, query string, radius int) string {
	idx := strings.Index(text, query)
	if idx < 0 {
		r := []rune(text)
		if len(r) > radius*2 {
			return string(r[:radius*2]) + "..."
		}
		return text
	}
	prefix := []rune(text[:idx])
	matchRunes := []rune(query)
	suffix := []rune(text[idx+len(query):])
	start := max(0, len(prefix)-radius)
	end := min(len(suffix), radius)
	return "..." + string(prefix[start:]) + "【" + string(matchRunes) + "】" + string(suffix[:end]) + "..."
}
