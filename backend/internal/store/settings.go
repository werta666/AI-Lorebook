package store

import (
	"context"
	"database/sql"
	"errors"

	"storyforge/backend/internal/model"
)

// --- LLM Providers ---

func (s *Store) ListProviders(ctx context.Context) ([]model.LLMProvider, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, name, api_format, base_url, api_key, models, is_default, created_at
		FROM llm_providers ORDER BY is_default DESC, created_at ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []model.LLMProvider{}
	for rows.Next() {
		var p model.LLMProvider
		var modelsRaw string
		var isDef int
		if err := rows.Scan(&p.ID, &p.Name, &p.APIFormat, &p.BaseURL, &p.APIKey, &modelsRaw, &isDef, &p.CreatedAt); err != nil {
			return nil, err
		}
		p.Models = unmarshalStringSlice(modelsRaw)
		p.IsDefault = isDef == 1
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) GetProvider(ctx context.Context, id string) (model.LLMProvider, error) {
	var p model.LLMProvider
	var modelsRaw string
	var isDef int
	err := s.db.QueryRowContext(ctx, `
		SELECT id, name, api_format, base_url, api_key, models, is_default, created_at
		FROM llm_providers WHERE id = ?`, id).Scan(
		&p.ID, &p.Name, &p.APIFormat, &p.BaseURL, &p.APIKey, &modelsRaw, &isDef, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	if err != nil {
		return p, err
	}
	p.Models = unmarshalStringSlice(modelsRaw)
	p.IsDefault = isDef == 1
	return p, nil
}

func (s *Store) GetDefaultProvider(ctx context.Context) (model.LLMProvider, error) {
	var p model.LLMProvider
	var modelsRaw string
	var isDef int
	err := s.db.QueryRowContext(ctx, `
		SELECT id, name, api_format, base_url, api_key, models, is_default, created_at
		FROM llm_providers ORDER BY is_default DESC, created_at ASC LIMIT 1`).Scan(
		&p.ID, &p.Name, &p.APIFormat, &p.BaseURL, &p.APIKey, &modelsRaw, &isDef, &p.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return p, ErrNotFound
	}
	if err != nil {
		return p, err
	}
	p.Models = unmarshalStringSlice(modelsRaw)
	p.IsDefault = isDef == 1
	return p, nil
}

func (s *Store) CreateProvider(ctx context.Context, p model.LLMProvider) (model.LLMProvider, error) {
	if p.ID == "" {
		p.ID = NewID()
	}
	if p.APIFormat == "" {
		p.APIFormat = "openai_chat"
	}
	if p.Models == nil {
		p.Models = []string{}
	}
	p.CreatedAt = NowISO()
	err := s.withTx(ctx, func(tx *sql.Tx) error {
		if p.IsDefault {
			if _, err := tx.ExecContext(ctx, `UPDATE llm_providers SET is_default = 0`); err != nil {
				return err
			}
		}
		isDef := 0
		if p.IsDefault {
			isDef = 1
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO llm_providers (id, name, api_format, base_url, api_key, models, is_default, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			p.ID, p.Name, p.APIFormat, p.BaseURL, p.APIKey, marshalStringSlice(p.Models), isDef, p.CreatedAt)
		return err
	})
	return p, err
}

func (s *Store) UpdateProvider(ctx context.Context, p model.LLMProvider) (model.LLMProvider, error) {
	if p.Models == nil {
		p.Models = []string{}
	}
	err := s.withTx(ctx, func(tx *sql.Tx) error {
		if p.IsDefault {
			if _, err := tx.ExecContext(ctx, `UPDATE llm_providers SET is_default = 0`); err != nil {
				return err
			}
		}
		isDef := 0
		if p.IsDefault {
			isDef = 1
		}
		res, err := tx.ExecContext(ctx, `
			UPDATE llm_providers SET name=?, api_format=?, base_url=?, api_key=?, models=?, is_default=? WHERE id=?`,
			p.Name, p.APIFormat, p.BaseURL, p.APIKey, marshalStringSlice(p.Models), isDef, p.ID)
		if err != nil {
			return err
		}
		return ensureAffected(res)
	})
	if err != nil {
		return p, err
	}
	return s.GetProvider(ctx, p.ID)
}

func (s *Store) DeleteProvider(ctx context.Context, id string) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM llm_providers WHERE id=?`, id)
	if err != nil {
		return err
	}
	return ensureAffected(res)
}

// --- Role Routes ---

var DefaultRoles = []string{"architect", "planner", "writer", "auditor", "reviser", "settler"}

func defaultRoleMaxTokens(role string) int {
	switch role {
	case "architect", "writer", "reviser":
		return 16384
	default:
		return 8192
	}
}

func (s *Store) ListRoleRoutes(ctx context.Context) ([]model.RoleRoute, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT role, provider_id, model, temperature, max_tokens, input_price_per_1m, output_price_per_1m
		FROM role_routes`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byRole := map[string]model.RoleRoute{}
	for rows.Next() {
		var r model.RoleRoute
		if err := rows.Scan(&r.Role, &r.ProviderID, &r.Model, &r.Temperature, &r.MaxTokens, &r.InputPricePer1M, &r.OutputPricePer1M); err != nil {
			return nil, err
		}
		byRole[r.Role] = r
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := make([]model.RoleRoute, 0, len(DefaultRoles))
	for _, role := range DefaultRoles {
		if r, ok := byRole[role]; ok {
			out = append(out, r)
		} else {
			temp := 0.7
			if role == "auditor" || role == "settler" {
				temp = 0.2
			}
			out = append(out, model.RoleRoute{
				Role:        role,
				Temperature: temp,
				MaxTokens:   defaultRoleMaxTokens(role),
			})
		}
	}
	return out, nil
}

func (s *Store) GetRoleRoute(ctx context.Context, role string) (model.RoleRoute, error) {
	var r model.RoleRoute
	err := s.db.QueryRowContext(ctx, `
		SELECT role, provider_id, model, temperature, max_tokens, input_price_per_1m, output_price_per_1m
		FROM role_routes WHERE role = ?`, role).Scan(
		&r.Role, &r.ProviderID, &r.Model, &r.Temperature, &r.MaxTokens, &r.InputPricePer1M, &r.OutputPricePer1M)
	if errors.Is(err, sql.ErrNoRows) {
		temp := 0.7
		if role == "auditor" || role == "settler" {
			temp = 0.2
		}
		return model.RoleRoute{Role: role, Temperature: temp, MaxTokens: defaultRoleMaxTokens(role)}, nil
	}
	return r, err
}

func (s *Store) SaveRoleRoutes(ctx context.Context, routes []model.RoleRoute) error {
	return s.withTx(ctx, func(tx *sql.Tx) error {
		for _, r := range routes {
			if r.MaxTokens <= 0 {
				r.MaxTokens = 4096
			}
			if _, err := tx.ExecContext(ctx, `
				INSERT INTO role_routes (role, provider_id, model, temperature, max_tokens, input_price_per_1m, output_price_per_1m)
				VALUES (?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT(role) DO UPDATE SET
					provider_id=excluded.provider_id,
					model=excluded.model,
					temperature=excluded.temperature,
					max_tokens=excluded.max_tokens,
					input_price_per_1m=excluded.input_price_per_1m,
					output_price_per_1m=excluded.output_price_per_1m`,
				r.Role, r.ProviderID, r.Model, r.Temperature, r.MaxTokens, r.InputPricePer1M, r.OutputPricePer1M); err != nil {
				return err
			}
		}
		return nil
	})
}

// --- Prompt Templates ---

func (s *Store) GetCustomPrompts(ctx context.Context) (map[string]struct {
	Text      string
	UpdatedAt string
}, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT role, custom_prompt, updated_at FROM prompt_templates`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]struct {
		Text      string
		UpdatedAt string
	}{}
	for rows.Next() {
		var role, text, ts string
		if err := rows.Scan(&role, &text, &ts); err != nil {
			return nil, err
		}
		out[role] = struct {
			Text      string
			UpdatedAt string
		}{Text: text, UpdatedAt: ts}
	}
	return out, rows.Err()
}

func (s *Store) SetCustomPrompt(ctx context.Context, role, customPrompt string) error {
	now := NowISO()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO prompt_templates (role, custom_prompt, updated_at) VALUES (?, ?, ?)
		ON CONFLICT(role) DO UPDATE SET custom_prompt=excluded.custom_prompt, updated_at=excluded.updated_at`,
		role, customPrompt, now)
	return err
}

func (s *Store) ResetCustomPrompt(ctx context.Context, role string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM prompt_templates WHERE role = ?`, role)
	return err
}

// --- Token Usage ---

func (s *Store) RecordUsage(ctx context.Context, u model.TokenUsageRecord) error {
	if u.ID == "" {
		u.ID = NewID()
	}
	if u.CreatedAt == "" {
		u.CreatedAt = NowISO()
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO token_usage (id, project_id, chapter_id, role, provider_id, model, prompt_tokens, completion_tokens, estimated_cost, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		u.ID, u.ProjectID, u.ChapterID, u.Role, u.ProviderID, u.Model,
		u.PromptTokens, u.CompletionTokens, u.EstimatedCost, u.CreatedAt)
	return err
}

func (s *Store) GetUsageStats(ctx context.Context, projectID string) (model.UsageStats, error) {
	stats := model.UsageStats{
		ByRole: []model.RoleUsageSummary{},
		Recent: []model.TokenUsageRecord{},
	}

	where := ""
	args := []any{}
	if projectID != "" {
		where = "WHERE project_id = ?"
		args = append(args, projectID)
	}

	roleRows, err := s.db.QueryContext(ctx, `
		SELECT role, COUNT(*), COALESCE(SUM(prompt_tokens),0), COALESCE(SUM(completion_tokens),0), COALESCE(SUM(estimated_cost),0)
		FROM token_usage `+where+` GROUP BY role ORDER BY role`, args...)
	if err != nil {
		return stats, err
	}
	defer roleRows.Close()
	for roleRows.Next() {
		var r model.RoleUsageSummary
		if err := roleRows.Scan(&r.Role, &r.Calls, &r.PromptTokens, &r.CompletionTokens, &r.EstimatedCost); err != nil {
			return stats, err
		}
		stats.TotalCalls += r.Calls
		stats.TotalPromptTokens += r.PromptTokens
		stats.TotalCompletionTokens += r.CompletionTokens
		stats.TotalEstimatedCost += r.EstimatedCost
		stats.ByRole = append(stats.ByRole, r)
	}
	if err := roleRows.Err(); err != nil {
		return stats, err
	}

	recRows, err := s.db.QueryContext(ctx, `
		SELECT id, project_id, chapter_id, role, provider_id, model, prompt_tokens, completion_tokens, estimated_cost, created_at
		FROM token_usage `+where+` ORDER BY created_at DESC LIMIT 30`, args...)
	if err != nil {
		return stats, err
	}
	defer recRows.Close()
	for recRows.Next() {
		var u model.TokenUsageRecord
		if err := recRows.Scan(&u.ID, &u.ProjectID, &u.ChapterID, &u.Role, &u.ProviderID, &u.Model,
			&u.PromptTokens, &u.CompletionTokens, &u.EstimatedCost, &u.CreatedAt); err != nil {
			return stats, err
		}
		stats.Recent = append(stats.Recent, u)
	}
	return stats, recRows.Err()
}
