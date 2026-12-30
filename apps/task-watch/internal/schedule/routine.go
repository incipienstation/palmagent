package schedule

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/google/uuid"
)

// The public shapes also describe existing rows from retained installations.
type scriptInput struct {
	Command string `json:"command"`
	Timeout int    `json:"timeoutSeconds"`
}
type routine struct {
	ID         string       `json:"id"`
	RepoID     string       `json:"repoId"`
	Kind       string       `json:"kind"`
	Script     *scriptInput `json:"script,omitempty"`
	Agent      string       `json:"agent"`
	Title      *string      `json:"title,omitempty"`
	Prompt     string       `json:"prompt"`
	Permission string       `json:"permission"`
	Model      *string      `json:"model,omitempty"`
	Effort     *string      `json:"effort,omitempty"`
	Preset     string       `json:"preset"`
	Schedule   string       `json:"schedule"`
	Enabled    bool         `json:"enabled"`
	Last       *int64       `json:"lastRunAt,omitempty"`
	Next       *int64       `json:"nextRunAt,omitempty"`
	Created    int64        `json:"createdAt"`
	Updated    int64        `json:"updatedAt"`
}
type input struct {
	RepoID     *string      `json:"repoId"`
	Kind       *string      `json:"kind"`
	Script     *scriptInput `json:"script"`
	Preset     *string      `json:"preset"`
	Schedule   *string      `json:"schedule"`
	Hour       *int         `json:"hour"`
	Day        *int         `json:"dayOfWeek"`
	Title      *string      `json:"title"`
	Enabled    *bool        `json:"enabled"`
	Agent      *string      `json:"agent"`
	Prompt     *string      `json:"prompt"`
	Permission *string      `json:"permission"`
	Model      *string      `json:"model"`
	Effort     *string      `json:"effort"`
}
type problem struct {
	Kind    string `json:"kind"`
	Message string `json:"message"`
}

func (p *problem) Error() string { return p.Message }
func bad(msg string) error       { return &problem{"invalidInput", msg} }
func conflict(msg string) error  { return &problem{"conflict", msg} }
func missing(id string) error    { return &problem{"notFound", "no such routine: " + id} }

var unavailable = &problem{"unavailable", "Application runtime is temporarily unavailable"}

func value[T any](p *T, fallback T) T {
	if p != nil {
		return *p
	}
	return fallback
}
func optional(v *string) *string {
	if v != nil && *v == "" {
		return nil
	}
	return v
}
func unique() string { return strings.ReplaceAll(uuid.NewString(), "-", "") }

// Fail closed on misspelled settings. The standard JSON decoder alone
// would accept aliases with different capitalization.
func parseInput(raw json.RawMessage, previous *routine) (input, error) {
	var in input
	var fields map[string]json.RawMessage
	invalid := bad("Invalid routine input")
	if json.Unmarshal(raw, &fields) != nil || fields == nil {
		return in, invalid
	}
	for name := range fields {
		switch name {
		case "repoId", "kind", "script", "preset", "schedule", "hour", "dayOfWeek", "title", "enabled", "agent", "prompt", "permission", "model", "effort":
		default:
			return in, invalid
		}
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if dec.Decode(&in) != nil {
		return in, invalid
	}
	kind := value(in.Kind, "agent")
	if previous != nil {
		kind = previous.Kind
	}
	if kind == "script" && (in.Agent != nil || in.Prompt != nil || in.Permission != nil || in.Model != nil || in.Effort != nil) {
		return in, bad("Script routines do not accept agent settings")
	}
	if kind == "agent" && in.Script != nil {
		return in, bad("Only script routines accept script settings")
	}
	if script := in.Script; script != nil {
		var m map[string]json.RawMessage
		if json.Unmarshal(fields["script"], &m) != nil || m["command"] == nil {
			return in, invalid
		}
		for key := range m {
			if key != "command" && key != "timeoutSeconds" {
				return in, invalid
			}
		}
		if m["timeoutSeconds"] == nil {
			script.Timeout = 300
			if previous != nil && previous.Script != nil {
				script.Timeout = previous.Script.Timeout
			}
		}
		script.Command = strings.TrimSpace(script.Command)
		if script.Command == "" || len(utf16.Encode([]rune(script.Command))) > 16000 {
			return in, bad("Script command must contain 1-16000 characters")
		}
		if script.Timeout < 1 || script.Timeout > 3600 {
			return in, bad("Timeout must be 1-3600 seconds")
		}
	}
	if h, day := value(in.Hour, 9), value(in.Day, 1); h < 0 || h > 23 || day < 0 || day > 6 {
		return in, bad("Invalid cadence time")
	}
	return in, nil
}

func (r *routine) cadence(in input, create bool) error {
	if !create && in.Preset == nil && in.Schedule == nil && in.Hour == nil && in.Day == nil {
		return nil
	}
	fields := strings.Fields(r.Schedule)
	existing := func(i, fallback int) int {
		if i < len(fields) {
			if n, e := strconv.Atoi(fields[i]); e == nil {
				return n
			}
		}
		return fallback
	}
	hour, day := value(in.Hour, existing(1, 9)), value(in.Day, existing(4, 1))
	if hour < 0 || hour > 23 || day < 0 || day > 6 {
		return bad("Invalid cadence time")
	}
	r.Preset = value(in.Preset, r.Preset)
	switch r.Preset {
	case "manual":
		r.Schedule = ""
	case "custom":
		if create && in.Schedule == nil {
			return bad("Schedule is required")
		}
		r.Schedule = value(in.Schedule, r.Schedule)
	case "hourly":
		r.Schedule = "0 * * * *"
	case "daily":
		r.Schedule = fmt.Sprintf("0 %d * * *", hour)
	case "weekly":
		r.Schedule = fmt.Sprintf("0 %d * * %d", hour, day)
	case "weekdays":
		r.Schedule = fmt.Sprintf("0 %d * * 1-5", hour)
	default:
		return bad("Unknown cadence preset")
	}
	return nil
}
func (r *routine) advance(now int64) error {
	r.Updated = now
	if r.Preset == "manual" {
		r.Next = nil
		return nil
	}
	ms, err := next(r.Schedule, now, time.Local)
	if err != nil {
		return bad(err.Error())
	}
	r.Next = ms
	if !r.Enabled {
		r.Next = nil
	}
	return nil
}
func (s *service) create(raw json.RawMessage) (*routine, error) {
	in, err := parseInput(raw, nil)
	if err != nil {
		return nil, err
	}
	r := &routine{ID: "rt" + unique(), Kind: value(in.Kind, "agent"), RepoID: value(in.RepoID, ""), Agent: value(in.Agent, "claude"), Script: in.Script,
		Prompt: value(in.Prompt, ""), Title: in.Title, Model: in.Model, Effort: in.Effort, Preset: "custom", Enabled: value(in.Enabled, true), Created: s.now}
	switch r.Kind {
	case "script":
		if r.Script == nil {
			return nil, bad("Script is required")
		}
	case "agent":
		if in.Agent == nil || (r.Agent != "codex" && r.Agent != "claude" && r.Agent != "antigravity") || strings.TrimSpace(r.Prompt) == "" {
			return nil, bad("Agent and prompt are required")
		}
	default:
		return nil, bad("Unknown routine kind")
	}
	if r.RepoID == "" {
		return nil, bad("Space is required")
	}
	space, err := s.repo(r.RepoID)
	if err != nil {
		return nil, err
	}
	if space == nil {
		return nil, bad("No such space")
	}
	r.Permission = value(in.Permission, map[string]string{"codex": "workspace-write", "antigravity": "cli-default", "claude": "acceptEdits"}[r.Agent])
	if err = r.cadence(in, true); err != nil {
		return nil, err
	}
	if err = r.advance(s.now); err != nil {
		return nil, err
	}
	return r, s.save(r, true)
}
func (s *service) patch(r *routine, raw json.RawMessage) error {
	in, err := parseInput(raw, r)
	if err != nil {
		return err
	}
	if in.Kind != nil || in.RepoID != nil || in.Agent != nil {
		return bad("Routine kind and space are fixed")
	}
	if in.Script != nil {
		r.Script = in.Script
	}
	if err = r.cadence(in, false); err != nil {
		return err
	}
	if in.Prompt != nil && *in.Prompt == "" {
		return bad("prompt cannot be empty")
	}
	r.Prompt = value(in.Prompt, r.Prompt)
	r.Permission = value(in.Permission, r.Permission)
	r.Enabled = value(in.Enabled, r.Enabled)
	if in.Model != nil {
		r.Model = optional(in.Model)
	}
	if in.Effort != nil {
		r.Effort = optional(in.Effort)
	}
	if in.Title != nil {
		r.Title = optional(in.Title)
	}
	if err = r.advance(s.now); err != nil {
		return err
	}
	return s.save(r, false)
}
func publicError(err error) *problem {
	if err == nil {
		return nil
	}
	var p *problem
	if errors.As(err, &p) {
		return p
	}
	return unavailable
}
