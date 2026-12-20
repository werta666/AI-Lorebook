package store

import (
	"context"
	"database/sql"
	"errors"

	"storyforge/backend/internal/model"
)

func scanAutopilotJob(scanner interface{ Scan(...any) error }) (model.AutopilotJob, error) {
	var j model.AutopilotJob
	var completedRaw, logsRaw string
	err := scanner.Scan(
		&j.ID, &j.ProjectID, &j.Status, &j.RequestJSON,
		&j.Total, &j.Completed, &j.CurrentChapterID, &j.CurrentChapterNumber,
		&j.CurrentStage, &completedRaw, &j.PausedChapterID, &j.PauseReason,
		&j.ErrorMessage, &logsRaw, &j.CreatedAt, &j.UpdatedAt,
	)
	if err != nil {
		return j, err
	}
	j.CompletedIDs = unmarshalStringSlice(completedRaw)
	j.Logs = unmarshalStringSlice(logsRaw)
	return j, nil
}

func (s *Store) CreateAutopilotJob(ctx context.Context, j model.AutopilotJob) (model.AutopilotJob, error) {
	if j.ID == "" {
		j.ID = NewID()
	}
	if j.Status == "" {
		j.Status = "running"
	}
	if j.RequestJSON == "" {
		j.RequestJSON = "{}"
	}
	if j.CompletedIDs == nil {
		j.CompletedIDs = []string{}
	}
	if j.Logs == nil {
		j.Logs = []string{}
	}
	now := NowISO()
	j.CreatedAt = now
	j.UpdatedAt = now
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO autopilot_jobs (
			id, project_id, status, request_json, total, completed,
			current_chapter_id, current_chapter_number, current_stage,
			completed_ids_json, paused_chapter_id, pause_reason,
			error_message, logs_json, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		j.ID, j.ProjectID, j.Status, j.RequestJSON, j.Total, j.Completed,
		j.CurrentChapterID, j.CurrentChapterNumber, j.CurrentStage,
		marshalJSON(j.CompletedIDs), j.PausedChapterID, j.PauseReason,
		j.ErrorMessage, marshalJSON(j.Logs), j.CreatedAt, j.UpdatedAt,
	)
	return j, err
}

func (s *Store) UpdateAutopilotJob(ctx context.Context, j model.AutopilotJob) error {
	if j.CompletedIDs == nil {
		j.CompletedIDs = []string{}
	}
	if j.Logs == nil {
		j.Logs = []string{}
	}
	j.UpdatedAt = NowISO()
	res, err := s.db.ExecContext(ctx, `
		UPDATE autopilot_jobs
		SET status=?, request_json=?, total=?, completed=?,
			current_chapter_id=?, current_chapter_number=?, current_stage=?,
			completed_ids_json=?, paused_chapter_id=?, pause_reason=?,
			error_message=?, logs_json=?, updated_at=?
		WHERE id=?`,
		j.Status, j.RequestJSON, j.Total, j.Completed,
		j.CurrentChapterID, j.CurrentChapterNumber, j.CurrentStage,
		marshalJSON(j.CompletedIDs), j.PausedChapterID, j.PauseReason,
		j.ErrorMessage, marshalJSON(j.Logs), j.UpdatedAt, j.ID,
	)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

func (s *Store) GetAutopilotJob(ctx context.Context, id string) (model.AutopilotJob, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT id, project_id, status, request_json, total, completed,
			current_chapter_id, current_chapter_number, current_stage,
			completed_ids_json, paused_chapter_id, pause_reason,
			error_message, logs_json, created_at, updated_at
		FROM autopilot_jobs WHERE id = ?`, id)
	j, err := scanAutopilotJob(row)
	if errors.Is(err, sql.ErrNoRows) {
		return j, ErrNotFound
	}
	return j, err
}

func (s *Store) ListAutopilotJobs(ctx context.Context, projectID string, limit int) ([]model.AutopilotJob, error) {
	if limit <= 0 {
		limit = 10
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, status, request_json, total, completed,
			current_chapter_id, current_chapter_number, current_stage,
			completed_ids_json, paused_chapter_id, pause_reason,
			error_message, logs_json, created_at, updated_at
		FROM autopilot_jobs
		WHERE project_id = ?
		ORDER BY created_at DESC
		LIMIT ?`, projectID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.AutopilotJob{}
	for rows.Next() {
		j, err := scanAutopilotJob(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, j)
	}
	return out, rows.Err()
}

func (s *Store) MarkStaleAutopilotJobsPaused(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `
		UPDATE autopilot_jobs
		SET status = 'paused',
			pause_reason = CASE WHEN pause_reason = '' THEN '服务曾重启，可点击断点续跑恢复' ELSE pause_reason END,
			updated_at = ?
		WHERE status = 'running'`, NowISO())
	return err
}
