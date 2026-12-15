package llm

import (
	"context"
	"errors"
	"fmt"

	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

type Router struct {
	store  *store.Store
	client *Client
}

func NewRouter(s *store.Store, c *Client) *Router {
	if c == nil {
		c = NewClient()
	}
	return &Router{store: s, client: c}
}

func (r *Router) Client() *Client {
	return r.client
}

type ResolvedRoute struct {
	Provider model.LLMProvider
	Route    model.RoleRoute
}

func (r *Router) Resolve(ctx context.Context, role string) (ResolvedRoute, error) {
	route, err := r.store.GetRoleRoute(ctx, role)
	if err != nil {
		return ResolvedRoute{}, err
	}

	var provider model.LLMProvider
	if route.ProviderID != "" {
		provider, err = r.store.GetProvider(ctx, route.ProviderID)
		if err != nil {
			if errors.Is(err, store.ErrNotFound) {
				provider, err = r.store.GetDefaultProvider(ctx)
			}
			if err != nil {
				return ResolvedRoute{}, fmt.Errorf("未找到可用模型服务商，请先在设置中配置并测试连接: %w", err)
			}
		}
	} else {
		provider, err = r.store.GetDefaultProvider(ctx)
		if err != nil {
			return ResolvedRoute{}, fmt.Errorf("尚未配置模型服务商，请先在「系统设置」中添加 API Key")
		}
	}

	if route.Model == "" {
		if len(provider.Models) > 0 {
			route.Model = provider.Models[0]
		} else {
			return ResolvedRoute{}, fmt.Errorf("角色 %s 未指定模型且服务商 %s 未配置模型列表", role, provider.Name)
		}
	}
	minTokens := 16384
	switch role {
	case "writer", "reviser":
		minTokens = 12288
	}
	if route.MaxTokens < minTokens {
		route.MaxTokens = minTokens
	}
	return ResolvedRoute{Provider: provider, Route: route}, nil
}

func (r *Router) CompleteRole(ctx context.Context, projectID, chapterID, role, system string, messages []Message, jsonMode bool) (CompletionResult, error) {
	resolved, err := r.Resolve(ctx, role)
	if err != nil {
		return CompletionResult{}, err
	}
	res, err := r.client.Complete(ctx, resolved.Provider, CompletionRequest{
		Model:       resolved.Route.Model,
		System:      system,
		Messages:    messages,
		Temperature: resolved.Route.Temperature,
		MaxTokens:   resolved.Route.MaxTokens,
		JSONMode:    jsonMode,
	})
	if err != nil {
		return res, err
	}
	r.recordUsage(ctx, projectID, chapterID, role, resolved, res.Usage)
	return res, nil
}

func (r *Router) StreamRole(ctx context.Context, projectID, chapterID, role, system string, messages []Message, onDelta func(string) error) (CompletionResult, error) {
	return r.StreamRoleWithCallbacks(ctx, projectID, chapterID, role, system, messages, StreamCallbacks{OnDelta: onDelta})
}

func (r *Router) StreamRoleWithCallbacks(ctx context.Context, projectID, chapterID, role, system string, messages []Message, cb StreamCallbacks) (CompletionResult, error) {
	resolved, err := r.Resolve(ctx, role)
	if err != nil {
		return CompletionResult{}, err
	}
	res, err := r.client.StreamWithCallbacks(ctx, resolved.Provider, CompletionRequest{
		Model:       resolved.Route.Model,
		System:      system,
		Messages:    messages,
		Temperature: resolved.Route.Temperature,
		MaxTokens:   resolved.Route.MaxTokens,
	}, cb)
	if err != nil {
		return res, err
	}
	r.recordUsage(ctx, projectID, chapterID, role, resolved, res.Usage)
	return res, nil
}

func (r *Router) recordUsage(ctx context.Context, projectID, chapterID, role string, resolved ResolvedRoute, usage Usage) {
	cost := (float64(usage.PromptTokens)/1_000_000)*resolved.Route.InputPricePer1M +
		(float64(usage.CompletionTokens)/1_000_000)*resolved.Route.OutputPricePer1M
	_ = r.store.RecordUsage(ctx, model.TokenUsageRecord{
		ProjectID:        projectID,
		ChapterID:        chapterID,
		Role:             role,
		ProviderID:       resolved.Provider.ID,
		Model:            resolved.Route.Model,
		PromptTokens:     usage.PromptTokens,
		CompletionTokens: usage.CompletionTokens,
		EstimatedCost:    cost,
	})
}
