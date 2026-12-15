package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"storyforge/backend/internal/model"
)

func NormalizeWalkState(st model.WalkSessionState) model.WalkSessionState {
	if st.MaxOOC <= 0 {
		st.MaxOOC = 5
	}
	if st.OOCCount < 0 {
		st.OOCCount = 0
	}
	if st.OOCCount > st.MaxOOC {
		st.OOCCount = st.MaxOOC
	}
	if st.OOCLogs == nil {
		st.OOCLogs = []model.WalkOOCLogEntry{}
	}
	if st.ItemDeltas == nil {
		st.ItemDeltas = map[string]int{}
	}
	if st.QuestOverrides == nil {
		st.QuestOverrides = map[string]model.WalkQuestOverride{}
	}
	if st.NPCAwakenings == nil {
		st.NPCAwakenings = []model.WalkNPCAwakening{}
	}
	return st
}

func scanWalkSession(scanner interface{ Scan(...any) error }) (model.WalkSession, error) {
	var ws model.WalkSession
	var msgRaw, harvRaw, stateRaw string
	err := scanner.Scan(
		&ws.ID, &ws.ProjectID, &ws.ChapterID, &ws.Mode, &ws.RuleMode, &ws.Persona,
		&ws.AnchorTimelineID, &ws.Title, &msgRaw, &harvRaw, &stateRaw, &ws.CreatedAt, &ws.UpdatedAt,
	)
	if err != nil {
		return ws, err
	}
	if ws.RuleMode != "free" {
		ws.RuleMode = "strict_ooc"
	}
	ws.Messages = []model.WalkMessage{}
	if strings.TrimSpace(msgRaw) != "" {
		_ = json.Unmarshal([]byte(msgRaw), &ws.Messages)
	}
	if strings.TrimSpace(harvRaw) != "" {
		var h model.WalkHarvestResult
		if json.Unmarshal([]byte(harvRaw), &h) == nil {
			ws.Harvest = &h
		}
	}
	if strings.TrimSpace(stateRaw) != "" {
		_ = json.Unmarshal([]byte(stateRaw), &ws.State)
	}
	ws.State = NormalizeWalkState(ws.State)
	return ws, nil
}

func (s *Store) ListWalkSessions(ctx context.Context, projectID string) ([]model.WalkSession, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, chapter_id, mode, rule_mode, persona, anchor_timeline_id, title, messages_json, harvest_json, state_json, created_at, updated_at
		FROM walk_sessions WHERE project_id = ? ORDER BY updated_at DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.WalkSession{}
	for rows.Next() {
		ws, err := scanWalkSession(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, ws)
	}
	return out, rows.Err()
}

func (s *Store) GetWalkSession(ctx context.Context, id string) (model.WalkSession, error) {
	row := s.db.QueryRowContext(ctx, `
		SELECT id, project_id, chapter_id, mode, rule_mode, persona, anchor_timeline_id, title, messages_json, harvest_json, state_json, created_at, updated_at
		FROM walk_sessions WHERE id = ?`, id)
	ws, err := scanWalkSession(row)
	if errors.Is(err, sql.ErrNoRows) {
		return ws, ErrNotFound
	}
	return ws, err
}

func (s *Store) CreateWalkSession(ctx context.Context, ws model.WalkSession) (model.WalkSession, error) {
	if ws.ID == "" {
		ws.ID = NewID()
	}
	if ws.Mode == "" {
		ws.Mode = "roleplay"
	}
	if ws.RuleMode != "free" {
		ws.RuleMode = "strict_ooc"
	}
	if ws.Title == "" {
		ws.Title = "未命名推演"
	}
	if ws.Messages == nil {
		ws.Messages = []model.WalkMessage{}
	}
	ws.State = NormalizeWalkState(ws.State)
	now := NowISO()
	ws.CreatedAt = now
	ws.UpdatedAt = now
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO walk_sessions (id, project_id, chapter_id, mode, rule_mode, persona, anchor_timeline_id, title, messages_json, harvest_json, state_json, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`,
		ws.ID, ws.ProjectID, ws.ChapterID, ws.Mode, ws.RuleMode, ws.Persona, ws.AnchorTimelineID, ws.Title,
		marshalJSON(ws.Messages), marshalJSON(ws.State), ws.CreatedAt, ws.UpdatedAt)
	return ws, err
}

func (s *Store) UpdateWalkSession(ctx context.Context, ws model.WalkSession) (model.WalkSession, error) {
	if ws.Messages == nil {
		ws.Messages = []model.WalkMessage{}
	}
	if ws.RuleMode != "free" {
		ws.RuleMode = "strict_ooc"
	}
	ws.State = NormalizeWalkState(ws.State)
	ws.UpdatedAt = NowISO()
	harvRaw := ""
	if ws.Harvest != nil {
		harvRaw = marshalJSON(ws.Harvest)
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE walk_sessions
		SET chapter_id=?, mode=?, rule_mode=?, persona=?, anchor_timeline_id=?, title=?, messages_json=?, harvest_json=?, state_json=?, updated_at=?
		WHERE id=?`,
		ws.ChapterID, ws.Mode, ws.RuleMode, ws.Persona, ws.AnchorTimelineID, ws.Title,
		marshalJSON(ws.Messages), harvRaw, marshalJSON(ws.State), ws.UpdatedAt, ws.ID)
	if err != nil {
		return ws, err
	}
	if err := ensureAffected(res); err != nil {
		return ws, err
	}
	return s.GetWalkSession(ctx, ws.ID)
}

func (s *Store) DeleteWalkSession(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM walk_sessions WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}
