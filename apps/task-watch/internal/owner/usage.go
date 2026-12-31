package owner

import (
	"encoding/json"
	"math"
	"slices"
	"strconv"
)

func metric(raw json.RawMessage) (float64, bool) {
	n, err := strconv.ParseFloat(string(raw), 64)
	return n, err == nil && n >= 0
}

// One immutable response per database. Both HTTP and private readers enter
// through the same gate. Authorization still runs before every public hit.
type usageCache struct {
	gate     chan struct{}
	revision int64
	body     []byte
}

func (c *usageCache) read(o *Owner) []byte {
	revision := num(o.scalar("SELECT revision FROM task_usage_revision WHERE id=1"))
	if c.body == nil || c.revision != revision {
		body := encodeSnapshot(object{"usage": o.usage()})
		c.body, c.revision = body, revision
	}
	return c.body
}

func (o *Owner) usage() []object {
	agents := o.rows("SELECT agent,count(*) taskCount FROM tasks GROUP BY agent ORDER BY agent")
	byAgent := make(map[string]object, len(agents))
	for _, a := range agents {
		checkAgent(a["agent"])
		byAgent[str(a["agent"])] = a
		a["turnCount"] = 0
		a["reported"] = []string{}
		for _, key := range []string{"totalCostUsd", "durationMs", "inputTokens", "cachedInputTokens", "outputTokens", "reasoningOutputTokens"} {
			a[key] = 0.0
		}
	}
	// Preserve each agent's accumulation order in a single pass over results.
	rows, err := o.conn.QueryContext(o.ctx, "SELECT t.agent,e.payload_json FROM events e JOIN tasks t ON t.id=e.task_id WHERE e.kind='result' ORDER BY e.id")
	check(err)
	defer rows.Close()
	for rows.Next() {
		var agent string
		var raw []byte
		check(rows.Scan(&agent, &raw))
		a := byAgent[agent]
		a["turnCount"] = a["turnCount"].(int) + 1
		addUsage(a, raw)
	}
	check(rows.Err())
	check(rows.Close())
	for _, a := range agents {
		for key, value := range a {
			if n, ok := value.(float64); ok && math.IsInf(n, 0) {
				a[key] = nil
			}
		}
	}
	return agents
}

func addUsage(a object, raw []byte) {
	add := func(key string, raw json.RawMessage, extras ...json.RawMessage) {
		n, ok := metric(raw)
		if !ok {
			return
		}
		for _, other := range extras {
			if v, ok := metric(other); ok {
				n += v
			}
		}
		if math.IsInf(n, 0) {
			return
		}
		a[key] = a[key].(float64) + n
		reported := a["reported"].([]string)
		if !slices.Contains(reported, key) {
			a["reported"] = append(reported, key)
		}
	}
	var p, g map[string]json.RawMessage
	if json.Unmarshal(raw, &p) != nil {
		return
	}
	add("totalCostUsd", p["total_cost_usd"])
	add("durationMs", p["duration_ms"])
	if json.Unmarshal(p["usage"], &g) != nil {
		return
	}
	if a["agent"] == "claude" {
		add("inputTokens", g["input_tokens"], g["cache_read_input_tokens"], g["cache_creation_input_tokens"])
		add("cachedInputTokens", g["cache_read_input_tokens"])
	} else {
		add("inputTokens", g["input_tokens"])
		add("cachedInputTokens", g["cached_input_tokens"])
	}
	add("outputTokens", g["output_tokens"])
	add("reasoningOutputTokens", g["reasoning_output_tokens"])
}
