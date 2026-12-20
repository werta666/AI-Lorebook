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
	return r.resolveWithOverride(ctx, role, "", "")
}

func (r *Router) resolveWithOverride(ctx context.Context, role, overrideProviderID, overrideModel string) (ResolvedRoute, error) {
	route, err := r.store.GetRoleRoute(ctx, role)
	if err != nil {
		return ResolvedRoute{}, err
	}

	providerID := route.ProviderID
	if overrideProviderID != "" {
		providerID = overrideProviderID
	}

	var provider model.LLMProvider
	if providerID != "" {
		provider, err = r.store.GetProvider(ctx, providerID)
		if err != nil {
			if overrideProviderID == "" && errors.Is(err, store.ErrNotFound) {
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

	if overrideModel != "" {
		route.Model = overrideModel
	} else if overrideProviderID != "" {
		// Explicit provider selected without model: pick that provider's first model instead of stale route model.
		if len(provider.Models) > 0 {
			route.Model = provider.Models[0]
		} else {
			return ResolvedRoute{}, fmt.Errorf("服务商 %s 未配置模型列表", provider.Name)
		}
	}

	if route.Model == "" {
		if len(provider.Models) > 0 {
			route.Model = provider.Models[0]
		} else {
			return ResolvedRoute{}, fmt.Errorf("角色 %s 未指定模型且服务商 %s 未配置模型列表", role, provider.Name)
		}
	}
	// Do not cap output via max_tokens on role calls; let model + temperature govern generation.
	route.MaxTokens = 0
	return ResolvedRoute{Provider: provider, Route: route}, nil
}

func (r *Router) CompleteRole(ctx context.Context, projectID, chapterID, role, system string, messages []Message, jsonMode bool) (CompletionResult, error) {
	return r.completeRole(ctx, projectID, chapterID, role, "", "", system, messages, jsonMode, StreamCallbacks{})
}

func (r *Router) CompleteRoleWithCallbacks(ctx context.Context, projectID, chapterID, role, system string, messages []Message, jsonMode bool, cb StreamCallbacks) (CompletionResult, error) {
	return r.completeRole(ctx, projectID, chapterID, role, "", "", system, messages, jsonMode, cb)
}

func (r *Router) CompleteRoleWithOverride(ctx context.Context, projectID, chapterID, role, overrideProviderID, overrideModel, system string, messages []Message, jsonMode bool) (CompletionResult, error) {
	return r.completeRole(ctx, projectID, chapterID, role, overrideProviderID, overrideModel, system, messages, jsonMode, StreamCallbacks{})
}

func (r *Router) completeRole(ctx context.Context, projectID, chapterID, role, overrideProviderID, overrideModel, system string, messages []Message, jsonMode bool, cb StreamCallbacks) (CompletionResult, error) {
	resolved, err := r.resolveWithOverride(ctx, role, overrideProviderID, overrideModel)
	if err != nil {
		return CompletionResult{}, err
	}
	res, err := r.client.CompleteWithCallbacks(ctx, resolved.Provider, CompletionRequest{
		Model:           resolved.Route.Model,
		System:          system,
		Messages:        messages,
		Temperature:     resolved.Route.Temperature,
		MaxTokens:       resolved.Route.MaxTokens,
		JSONMode:        jsonMode,
		DisableThinking: role == "auditor" || role == "settler" || role == "planner",
	}, cb)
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
		Model:           resolved.Route.Model,
		System:          system,
		Messages:        messages,
		Temperature:     resolved.Route.Temperature,
		MaxTokens:       resolved.Route.MaxTokens,
		DisableThinking: role == "reviser" || role == "writer",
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
