package llm

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"storyforge/backend/internal/model"
)

type Message struct {
	Role    string `json:"role"` // system, user, assistant
	Content string `json:"content"`
}

type CompletionRequest struct {
	Model           string
	System          string
	Messages        []Message
	Temperature     float64
	MaxTokens       int
	JSONMode        bool
	DisableThinking bool
}

type Usage struct {
	PromptTokens     int
	CompletionTokens int
}

type CompletionResult struct {
	Content string
	Usage   Usage
}

type StreamCallbacks struct {
	OnDelta    func(string) error
	OnThinking func(string) error
}

type Client struct {
	httpClient *http.Client
}

func NewClient() *Client {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.ResponseHeaderTimeout = 3 * time.Minute
	return &Client{
		httpClient: &http.Client{
			Timeout:   10 * time.Minute,
			Transport: tr,
		},
	}
}

func normalizeBaseURL(base string) string {
	return strings.TrimRight(strings.TrimSpace(base), "/")
}

func (c *Client) Complete(ctx context.Context, p model.LLMProvider, req CompletionRequest) (CompletionResult, error) {
	return c.CompleteWithCallbacks(ctx, p, req, StreamCallbacks{})
}

func (c *Client) CompleteWithCallbacks(ctx context.Context, p model.LLMProvider, req CompletionRequest, cb StreamCallbacks) (CompletionResult, error) {
	switch p.APIFormat {
	case "anthropic_messages":
		return c.completeAnthropic(ctx, p, req)
	default:
		return c.completeOpenAIWithCallbacks(ctx, p, req, cb)
	}
}

func (c *Client) Stream(ctx context.Context, p model.LLMProvider, req CompletionRequest, onDelta func(string) error) (CompletionResult, error) {
	return c.StreamWithCallbacks(ctx, p, req, StreamCallbacks{OnDelta: onDelta})
}

func (c *Client) StreamWithCallbacks(ctx context.Context, p model.LLMProvider, req CompletionRequest, cb StreamCallbacks) (CompletionResult, error) {
	switch p.APIFormat {
	case "anthropic_messages":
		return c.streamAnthropic(ctx, p, req, cb.OnDelta)
	default:
		return c.streamOpenAI(ctx, p, req, cb)
	}
}

func (c *Client) TestConnection(ctx context.Context, p model.LLMProvider, modelName string) (string, error) {
	if modelName == "" && len(p.Models) > 0 {
		modelName = p.Models[0]
	}
	if modelName == "" {
		return "", errors.New("no model specified to test")
	}
	res, err := c.Complete(ctx, p, CompletionRequest{
		Model:       modelName,
		Messages:    []Message{{Role: "user", Content: "Reply with OK."}},
		Temperature: 0,
		MaxTokens:   512,
	})
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(res.Content), nil
}

func (c *Client) ListModels(ctx context.Context, p model.LLMProvider) ([]string, error) {
	if p.APIFormat == "anthropic_messages" {
		if len(p.Models) > 0 {
			return p.Models, nil
		}
		return []string{"claude-sonnet-4-20250514", "claude-3-5-haiku-20241022"}, nil
	}
	b := normalizeBaseURL(p.BaseURL)
	b = strings.TrimSuffix(b, "/chat/completions")
	endpoint := b + "/models"

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	if p.APIKey != "" {
		httpReq.Header.Set("Authorization", "Bearer "+p.APIKey)
	}
	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("list models http %d: %s", resp.StatusCode, truncateErr(raw))
	}
	var parsed struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, fmt.Errorf("decode models list: %w", err)
	}
	out := make([]string, 0, len(parsed.Data))
	for _, item := range parsed.Data {
		if strings.TrimSpace(item.ID) != "" {
			out = append(out, item.ID)
		}
	}
	return out, nil
}

// --- OpenAI Chat Completions ---

func buildOpenAIMessages(req CompletionRequest) []Message {
	msgs := make([]Message, 0, len(req.Messages)+1)
	if strings.TrimSpace(req.System) != "" {
		msgs = append(msgs, Message{Role: "system", Content: req.System})
	}
	msgs = append(msgs, req.Messages...)
	return msgs
}

func (c *Client) openAIEndpoint(base string) string {
	b := normalizeBaseURL(base)
	if strings.HasSuffix(b, "/chat/completions") {
		return b
	}
	return b + "/chat/completions"
}

func (c *Client) completeOpenAIWithCallbacks(ctx context.Context, p model.LLMProvider, req CompletionRequest, cb StreamCallbacks) (CompletionResult, error) {
	useJSON, noThink := req.JSONMode, req.DisableThinking
	res, statusCode, err := c.doCompleteOpenAI(ctx, p, req, useJSON, noThink, cb)
	if err != nil && noThink && (statusCode == http.StatusBadRequest || statusCode == http.StatusUnprocessableEntity) {
		noThink = false
		res, statusCode, err = c.doCompleteOpenAI(ctx, p, req, useJSON, false, cb)
	}
	if err != nil && useJSON && (statusCode == http.StatusBadRequest || statusCode == http.StatusUnprocessableEntity) {
		// Some OpenAI-compatible gateways reject response_format: json_object; retry without it.
		res, _, err = c.doCompleteOpenAI(ctx, p, req, false, noThink, cb)
	}
	return res, err
}

func (c *Client) doCompleteOpenAI(ctx context.Context, p model.LLMProvider, req CompletionRequest, useJSONFormat, disableThinking bool, cb StreamCallbacks) (CompletionResult, int, error) {
	payload := map[string]any{
		"model":          req.Model,
		"messages":       buildOpenAIMessages(req),
		"temperature":    req.Temperature,
		"stream":         true,
		"stream_options": map[string]bool{"include_usage": true},
	}
	if req.MaxTokens > 0 {
		payload["max_tokens"] = req.MaxTokens
	}
	if useJSONFormat {
		payload["response_format"] = map[string]string{"type": "json_object"}
	}
	if disableThinking {
		payload["chat_template_kwargs"] = map[string]bool{"enable_thinking": false}
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return CompletionResult{}, 0, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.openAIEndpoint(p.BaseURL), bytes.NewReader(body))
	if err != nil {
		return CompletionResult{}, 0, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if p.APIKey != "" {
		httpReq.Header.Set("Authorization", "Bearer "+p.APIKey)
	}

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return CompletionResult{}, 0, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(resp.Body)
		return CompletionResult{}, resp.StatusCode, fmt.Errorf("openai http %d: %s", resp.StatusCode, truncateErr(raw))
	}

	ct := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.Contains(ct, "text/event-stream") {
		res, finishReason, err := c.consumeOpenAISSE(resp.Body, cb)
		if err != nil {
			return res, resp.StatusCode, err
		}
		if finishReason == "length" && (req.JSONMode || strings.TrimSpace(res.Content) == "") {
			return res, resp.StatusCode, errors.New("模型输出达到该模型自身最大输出长度被截断，请精简上下文或更换更长输出模型")
		}
		return res, resp.StatusCode, nil
	}

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return CompletionResult{}, resp.StatusCode, err
	}

	var parsed struct {
		Choices []struct {
			FinishReason string `json:"finish_reason"`
			Message      struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			PromptTokens     int `json:"prompt_tokens"`
			CompletionTokens int `json:"completion_tokens"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return CompletionResult{}, resp.StatusCode, fmt.Errorf("decode openai response: %w", err)
	}
	if len(parsed.Choices) == 0 {
		return CompletionResult{}, resp.StatusCode, errors.New("openai returned empty choices")
	}
	content := parsed.Choices[0].Message.Content
	if parsed.Choices[0].FinishReason == "length" && (req.JSONMode || strings.TrimSpace(content) == "") {
		return CompletionResult{}, resp.StatusCode, errors.New("模型输出达到该模型自身最大输出长度被截断，请精简上下文或更换更长输出模型")
	}
	return CompletionResult{
		Content: content,
		Usage: Usage{
			PromptTokens:     parsed.Usage.PromptTokens,
			CompletionTokens: parsed.Usage.CompletionTokens,
		},
	}, resp.StatusCode, nil
}

func (c *Client) streamOpenAI(ctx context.Context, p model.LLMProvider, req CompletionRequest, cb StreamCallbacks) (CompletionResult, error) {
	res, statusCode, err := c.doStreamOpenAI(ctx, p, req, req.DisableThinking, cb)
	if err != nil && req.DisableThinking && (statusCode == http.StatusBadRequest || statusCode == http.StatusUnprocessableEntity) {
		res, _, err = c.doStreamOpenAI(ctx, p, req, false, cb)
	}
	return res, err
}

func (c *Client) doStreamOpenAI(ctx context.Context, p model.LLMProvider, req CompletionRequest, disableThinking bool, cb StreamCallbacks) (CompletionResult, int, error) {
	payload := map[string]any{
		"model":          req.Model,
		"messages":       buildOpenAIMessages(req),
		"temperature":    req.Temperature,
		"stream":         true,
		"stream_options": map[string]bool{"include_usage": true},
	}
	if req.MaxTokens > 0 {
		payload["max_tokens"] = req.MaxTokens
	}
	if disableThinking {
		payload["chat_template_kwargs"] = map[string]bool{"enable_thinking": false}
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return CompletionResult{}, 0, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.openAIEndpoint(p.BaseURL), bytes.NewReader(body))
	if err != nil {
		return CompletionResult{}, 0, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	if p.APIKey != "" {
		httpReq.Header.Set("Authorization", "Bearer "+p.APIKey)
	}

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return CompletionResult{}, 0, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(resp.Body)
		return CompletionResult{}, resp.StatusCode, fmt.Errorf("openai stream http %d: %s", resp.StatusCode, truncateErr(raw))
	}

	res, _, err := c.consumeOpenAISSE(resp.Body, cb)
	return res, resp.StatusCode, err
}

func (c *Client) consumeOpenAISSE(r io.Reader, cb StreamCallbacks) (CompletionResult, string, error) {
	var full strings.Builder
	var usage Usage
	var finishReason string
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			break
		}
		var chunk struct {
			Choices []struct {
				FinishReason string `json:"finish_reason"`
				Delta        struct {
					Content          string `json:"content"`
					Reasoning        string `json:"reasoning"`
					ReasoningContent string `json:"reasoning_content"`
				} `json:"delta"`
			} `json:"choices"`
			Usage *struct {
				PromptTokens     int `json:"prompt_tokens"`
				CompletionTokens int `json:"completion_tokens"`
			} `json:"usage"`
		}
		if json.Unmarshal([]byte(data), &chunk) != nil {
			continue
		}
		if chunk.Usage != nil {
			usage.PromptTokens = chunk.Usage.PromptTokens
			usage.CompletionTokens = chunk.Usage.CompletionTokens
		}
		if len(chunk.Choices) > 0 {
			if chunk.Choices[0].FinishReason != "" {
				finishReason = chunk.Choices[0].FinishReason
			}
			d := chunk.Choices[0].Delta
			think := d.Reasoning
			if think == "" {
				think = d.ReasoningContent
			}
			if think != "" && cb.OnThinking != nil {
				if err := cb.OnThinking(think); err != nil {
					return CompletionResult{Content: full.String(), Usage: usage}, finishReason, err
				}
			}
			if d.Content != "" {
				full.WriteString(d.Content)
				if cb.OnDelta != nil {
					if err := cb.OnDelta(d.Content); err != nil {
						return CompletionResult{Content: full.String(), Usage: usage}, finishReason, err
					}
				}
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return CompletionResult{Content: full.String(), Usage: usage}, finishReason, err
	}
	return CompletionResult{Content: full.String(), Usage: usage}, finishReason, nil
}

// --- Anthropic Messages ---

func (c *Client) anthropicEndpoint(base string) string {
	b := normalizeBaseURL(base)
	if strings.HasSuffix(b, "/messages") {
		return b
	}
	if strings.HasSuffix(b, "/v1") {
		return b + "/messages"
	}
	return b + "/v1/messages"
}

func (c *Client) completeAnthropic(ctx context.Context, p model.LLMProvider, req CompletionRequest) (CompletionResult, error) {
	maxTokens := req.MaxTokens
	if maxTokens <= 0 {
		maxTokens = 16384
	}
	payload := map[string]any{
		"model":       req.Model,
		"max_tokens":  maxTokens,
		"temperature": req.Temperature,
		"messages":    req.Messages,
		"stream":      false,
	}
	if strings.TrimSpace(req.System) != "" {
		payload["system"] = req.System
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return CompletionResult{}, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.anthropicEndpoint(p.BaseURL), bytes.NewReader(body))
	if err != nil {
		return CompletionResult{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-api-key", p.APIKey)
	httpReq.Header.Set("anthropic-version", "2023-06-01")

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return CompletionResult{}, err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return CompletionResult{}, err
	}
	if resp.StatusCode >= 400 {
		return CompletionResult{}, fmt.Errorf("anthropic http %d: %s", resp.StatusCode, truncateErr(raw))
	}

	var parsed struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		Usage struct {
			InputTokens  int `json:"input_tokens"`
			OutputTokens int `json:"output_tokens"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return CompletionResult{}, fmt.Errorf("decode anthropic response: %w", err)
	}
	var text strings.Builder
	for _, b := range parsed.Content {
		if b.Type == "text" {
			text.WriteString(b.Text)
		}
	}
	return CompletionResult{
		Content: text.String(),
		Usage: Usage{
			PromptTokens:     parsed.Usage.InputTokens,
			CompletionTokens: parsed.Usage.OutputTokens,
		},
	}, nil
}

func (c *Client) streamAnthropic(ctx context.Context, p model.LLMProvider, req CompletionRequest, onDelta func(string) error) (CompletionResult, error) {
	maxTokens := req.MaxTokens
	if maxTokens <= 0 {
		maxTokens = 16384
	}
	payload := map[string]any{
		"model":       req.Model,
		"max_tokens":  maxTokens,
		"temperature": req.Temperature,
		"messages":    req.Messages,
		"stream":      true,
	}
	if strings.TrimSpace(req.System) != "" {
		payload["system"] = req.System
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return CompletionResult{}, err
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, c.anthropicEndpoint(p.BaseURL), bytes.NewReader(body))
	if err != nil {
		return CompletionResult{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("x-api-key", p.APIKey)
	httpReq.Header.Set("anthropic-version", "2023-06-01")

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return CompletionResult{}, err
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		raw, _ := io.ReadAll(resp.Body)
		return CompletionResult{}, fmt.Errorf("anthropic stream http %d: %s", resp.StatusCode, truncateErr(raw))
	}

	var full strings.Builder
	var usage Usage
	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 0, 64*1024), 2*1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		var ev struct {
			Type  string `json:"type"`
			Delta *struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"delta"`
			Message *struct {
				Usage *struct {
					InputTokens int `json:"input_tokens"`
				} `json:"usage"`
			} `json:"message"`
			Usage *struct {
				OutputTokens int `json:"output_tokens"`
			} `json:"usage"`
		}
		if json.Unmarshal([]byte(data), &ev) != nil {
			continue
		}
		if ev.Type == "message_start" && ev.Message != nil && ev.Message.Usage != nil {
			usage.PromptTokens = ev.Message.Usage.InputTokens
		}
		if ev.Type == "message_delta" && ev.Usage != nil {
			usage.CompletionTokens = ev.Usage.OutputTokens
		}
		if ev.Type == "content_block_delta" && ev.Delta != nil && ev.Delta.Text != "" {
			full.WriteString(ev.Delta.Text)
			if err := onDelta(ev.Delta.Text); err != nil {
				return CompletionResult{Content: full.String(), Usage: usage}, err
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return CompletionResult{Content: full.String(), Usage: usage}, err
	}
	return CompletionResult{Content: full.String(), Usage: usage}, nil
}

func truncateErr(raw []byte) string {
	s := strings.TrimSpace(string(raw))
	if len(s) > 320 {
		return s[:320] + "..."
	}
	return s
}
