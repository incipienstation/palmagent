package owner

import (
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// publicRead is deliberately smaller than the private reader API. Internal
// parameters are reconstructed from the public route. Unknown formats and
// malformed values take the shared validation and error path.
func publicRead(r *http.Request) (string, url.Values) {
	if r.Method != "GET" || r.ContentLength != 0 || len(r.TransferEncoding) != 0 || r.URL.RawPath != "" || r.Header.Get("Upgrade") != "" {
		return "", nil
	}
	if r.URL.Path == "/api/routines" {
		return "routines", nil
	}
	if raw, ok := strings.CutPrefix(r.URL.Path, "/api/routines/"); ok {
		id, tail, runs := strings.Cut(raw, "/")
		if !taskKey.MatchString(id) || id == "context" || runs && tail != "runs" {
			return "", nil
		}
		q := url.Values{"routineId": {id}}
		if runs {
			return "runs", q
		}
		return "routine", q
	}
	if r.URL.Path == "/api/usage" {
		return "usage", nil
	}
	if r.URL.Path != "/api/tasks" && !strings.HasPrefix(r.URL.Path, "/api/tasks/") {
		return "", nil
	}
	src, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return "", nil
	}
	for _, values := range src {
		if len(values) > 1 {
			return "", nil
		}
	}
	if r.URL.Path == "/api/tasks" {
		if src.Has("status") && !taskStatus(src.Get("status")) {
			return "", nil
		}
		return "tasks", url.Values{"status": {src.Get("status")}}
	}
	id, tail, history := strings.Cut(strings.TrimPrefix(r.URL.Path, "/api/tasks/"), "/history")
	if !taskKey.MatchString(id) || strings.HasPrefix(id, "p_") || shortPinkyID.MatchString(id) {
		return "", nil
	}
	q := url.Values{"taskId": {id}}
	if !history {
		return "task", q
	}
	field := func(key string, lo int64, required bool) bool {
		if !src.Has(key) {
			return !required
		}
		raw := src.Get(key)
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n < lo || n > maxCursor || raw[0] == '+' || raw[0] == '-' {
			return false
		}
		q.Set(key, strconv.FormatInt(n, 10))
		return true
	}
	switch tail {
	case "", "/changes":
		details := src.Get("details")
		if src.Get("format") != "transcript" || src.Has("details") && details != "full" && details != "summary" {
			return "", nil
		}
		if tail == "" && field("before", 1, false) {
			return "transcript/page", q
		}
		if tail == "/changes" && field("after", 0, true) && field("afterKey", 0, false) && field("through", 0, false) && param(q, "after", 0) <= param(q, "through", maxCursor) {
			return "transcript/changes", q
		}
	case "/steps":
		if field("key", 1, true) && field("after", 0, false) {
			return "transcript/steps", q
		}
	case "/details":
		if field("from", 1, true) && field("through", 1, true) && param(q, "from", 0) <= param(q, "through", 0) {
			return "activity-details", q
		}
	}
	return "", nil
}

var taskKey = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
var shortPinkyID = regexp.MustCompile(`^p[0-9a-f]{8}$`)

// Resolve only unambiguous, recently active sessions. The coordinator handles
// activity writes, expired-cookie cleanup and noncanonical cookie syntax.
// Read authorization, task scope and content in one SQLite snapshot.
func directReads(cfg ingress, g *gateway, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path, q := publicRead(r)
		if path == "" || cfg.ContentPolicy == "" {
			next.ServeHTTP(w, r)
			return
		}
		var token string
		if cfg.AuthEnabled {
			cookies := r.CookiesNamed(cfg.CookieName)
			if len(cookies) != 1 || cookies[0].Quoted || !taskKey.MatchString(cookies[0].Value) {
				next.ServeHTTP(w, r)
				return
			}
			token = cookies[0].Value
		}
		missing := false
		body, err := g.readSnapshot(r.Context(), path, q, func(o *snapshot) bool {
			if cfg.AuthEnabled {
				now := time.Now().UnixMilli()
				if o.scalar(activeSessionSQL, token, now, now-cfg.SessionTTLms, now-60000) == nil {
					return false
				}
			}
			if path == "tasks" || path == "usage" || path == "routine" || path == "routines" || path == "runs" {
				return true
			}
			// Only an absent row proves a miss. A different origin still needs
			// the coordinator's scope rules.
			project := o.scalar(projectScopeSQL, q.Get("taskId"))
			missing = project == nil
			return project == int64(1)
		})
		// An older dirty projection needs the coordinator's repair adapter. It
		// reauthorizes the request before attempting any repair or returning data.
		if err != nil || body == nil && !missing {
			next.ServeHTTP(w, r)
			return
		}
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Content-Security-Policy", cfg.ContentPolicy)
		h.Set("Cache-Control", "no-store")
		h.Set("Content-Type", "application/json")
		if cfg.Version != "" {
			h.Set("X-Palmagent-Version", cfg.Version)
		}
		if missing {
			body = encodeSnapshot(object{"error": "no such task: " + q.Get("taskId"), "code": "not_found"})
			w.WriteHeader(http.StatusNotFound)
		}
		w.Write(body)
	})
}
