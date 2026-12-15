package store

import (
	"context"
	"database/sql"
	"errors"

	"storyforge/backend/internal/model"
)

func (s *Store) ListProjects(ctx context.Context) ([]model.Project, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, title, genre, tone, pov, target_words, prohibitions, style_guide, brief, created_at, updated_at
		FROM projects ORDER BY updated_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []model.Project{}
	for rows.Next() {
		var p model.Project
		if err := rows.Scan(&p.ID, &p.Title, &p.Genre, &p.Tone, &p.POV, &p.TargetWords,
			&p.Prohibitions, &p.StyleGuide, &p.Brief, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) GetProject(ctx context.Context, id string) (model.Project, error) {
	var p model.Project
	err := s.db.QueryRowContext(ctx, `
		SELECT id, title, genre, tone, pov, target_words, prohibitions, style_guide, brief, created_at, updated_at
		FROM projects WHERE id = ?`, id).Scan(
		&p.ID, &p.Title, &p.Genre, &p.Tone, &p.POV, &p.TargetWords,
		&p.Prohibitions, &p.StyleGuide, &p.Brief, &p.CreatedAt, &p.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	return p, err
}

func (s *Store) CreateProject(ctx context.Context, p model.Project) (model.Project, error) {
	if p.ID == "" {
		p.ID = NewID()
	}
	if p.TargetWords <= 0 {
		p.TargetWords = 3000
	}
	now := NowISO()
	p.CreatedAt = now
	p.UpdatedAt = now
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO projects (id, title, genre, tone, pov, target_words, prohibitions, style_guide, brief, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		p.ID, p.Title, p.Genre, p.Tone, p.POV, p.TargetWords, p.Prohibitions, p.StyleGuide, p.Brief, p.CreatedAt, p.UpdatedAt,
	)
	return p, err
}

func (s *Store) UpdateProject(ctx context.Context, p model.Project) (model.Project, error) {
	if p.TargetWords <= 0 {
		p.TargetWords = 3000
	}
	p.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE projects
		SET title=?, genre=?, tone=?, pov=?, target_words=?, prohibitions=?, style_guide=?, brief=?, updated_at=?
		WHERE id=?`,
		p.Title, p.Genre, p.Tone, p.POV, p.TargetWords, p.Prohibitions, p.StyleGuide, p.Brief, p.UpdatedAt, p.ID,
	)
	if err != nil {
		return p, err
	}
	if err := ensureAffected(res); err != nil {
		return p, err
	}
	return s.GetProject(ctx, p.ID)
}

func (s *Store) DeleteProject(ctx context.Context, id string) error {
	return s.withTx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM chapters_fts WHERE project_id = ?`, id); err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, `DELETE FROM projects WHERE id = ?`, id)
		if err != nil {
			return err
		}
		return ensureAffected(res)
	})
}
