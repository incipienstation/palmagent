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
func (o *Owner) usage() []object {
	require(o.scalar("SELECT revision FROM task_usage_revision WHERE id=1") != nil, "Missing usage revision")
	agents := o.rows("SELECT agent,count(*) taskCount FROM tasks GROUP BY agent ORDER BY agent")
	for _, a := range agents {
		checkAgent(a["agent"])
		reported := []string{}
		for _, key := range []string{"totalCostUsd", "durationMs", "inputTokens", "cachedInputTokens", "outputTokens", "reasoningOutputTokens"} {
			a[key] = 0.0
		}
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
			if !slices.Contains(reported, key) {
				reported = append(reported, key)
			}
		}
		rows, err := o.conn.QueryContext(o.ctx, "SELECT e.payload_json FROM events e JOIN tasks t ON t.id=e.task_id WHERE e.kind='result' AND t.agent=? ORDER BY e.id", a["agent"])
		check(err)
		count := 0
		for rows.Next() {
			count++
			var raw string
			check(rows.Scan(&raw))
			var p, g map[string]json.RawMessage
			if json.Unmarshal([]byte(raw), &p) != nil {
				continue
			}
			add("totalCostUsd", p["total_cost_usd"])
			add("durationMs", p["duration_ms"])
			if json.Unmarshal(p["usage"], &g) != nil {
				continue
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
		check(rows.Err())
		check(rows.Close())
		for key, value := range a {
			if n, ok := value.(float64); ok && math.IsInf(n, 0) {
				a[key] = nil
			}
		}
		a["turnCount"] = count
		a["reported"] = reported
	}
	return agents
}
