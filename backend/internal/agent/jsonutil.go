package agent

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

var thinkBlockRe = regexp.MustCompile(`(?is)<think>.*?</think>`)

// ExtractJSON tolerantly extracts a JSON object from raw LLM output (including
// <think> tags, markdown ```json fences, or leading/trailing prose) and unmarshals into out.
func ExtractJSON[T any](raw string) (T, error) {
	var zero T
	s := strings.TrimSpace(thinkBlockRe.ReplaceAllString(raw, ""))
	if s == "" {
		return zero, fmt.Errorf("empty model output")
	}

	// Try direct unmarshal first.
	if err := json.Unmarshal([]byte(s), &zero); err == nil {
		return zero, nil
	}

	// Strip markdown fence if present.
	if idx := strings.Index(s, "```"); idx >= 0 {
		rest := s[idx+3:]
		if nl := strings.IndexByte(rest, '\n'); nl >= 0 {
			rest = rest[nl+1:]
		}
		if end := strings.Index(rest, "```"); end >= 0 {
			candidate := strings.TrimSpace(rest[:end])
			var out T
			if err := json.Unmarshal([]byte(candidate), &out); err == nil {
				return out, nil
			}
		}
	}

	// Fallback: slice from first '{' to last '}'.
	start := strings.IndexByte(s, '{')
	end := strings.LastIndexByte(s, '}')
	if start >= 0 && end > start {
		candidate := s[start : end+1]
		var out T
		if err := json.Unmarshal([]byte(candidate), &out); err == nil {
			return out, nil
		} else {
			return zero, fmt.Errorf("parse extracted json: %w", err)
		}
	}

	return zero, fmt.Errorf("no valid json object found in output")
}
