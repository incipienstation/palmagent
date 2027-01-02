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
	if r.URL.Path == pathStream {
		q, err := url.ParseQuery(r.URL.RawQuery)
		if err != nil {
			return "", nil
		}
		for field, values := range q {
			if len(values) != 1 || !oneOf(field, "task", "format", "details", "snapshots", "taskChanges") {
				return "", nil
			}
		}
		if len(q) == 2 && q.Get("snapshots") == "1" && q.Get("taskChanges") == "1" {
			return "inbox", nil
		}
		if projectTaskKey(q.Get("task")) && q.Get("format") == "transcript" && !q.Has("snapshots") && !q.Has("taskChanges") &&
			(!q.Has("details") || oneOf(q.Get("details"), "summary", "full")) {
			return "detail", url.Values{"taskId": {q.Get("task")}}
		}
		return "", nil
	}
	if r.URL.Path == pathRoutines {
		return "routines", nil
	}
	if raw, ok := strings.CutPrefix(r.URL.Path, pathRoutines+"/"); ok {
		id, tail, runs := strings.Cut(raw, "/")
		if !taskKey.MatchString(id) || id == "context" || runs && pathRoutine+"/"+tail != pathRuns {
			return "", nil
		}
		q := url.Values{"routineId": {id}}
		if runs {
			return "runs", q
		}
		return "routine", q
	}
	if r.URL.Path == pathUsage {
		return "usage", nil
	}
	if r.URL.Path != pathTasks && !strings.HasPrefix(r.URL.Path, pathTasks+"/") {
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
	if r.URL.Path == pathTasks {
		if src.Has("status") && !taskStatus(src.Get("status")) {
			return "", nil
		}
		return "tasks", url.Values{"status": {src.Get("status")}}
	}
	id, tail, nested := strings.Cut(strings.TrimPrefix(r.URL.Path, pathTasks+"/"), "/")
	if !projectTaskKey(id) {
		return "", nil
	}
	q := url.Values{"taskId": {id}}
	if file, ok := strings.CutPrefix(tail, "attachments/"); ok && validFileID(file) {
		q.Set("file", file)
		return "attachment", q
	}
	if !nested {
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
	route := pathTask + "/" + tail
	switch route {
	case pathHistory, pathChanges:
		details := src.Get("details")
		if src.Get("format") != "transcript" || src.Has("details") && details != "full" && details != "summary" {
			return "", nil
		}
		if route == pathHistory && field("before", 1, false) {
			return "transcript/page", q
		}
		if route == pathChanges && field("after", 0, true) && field("afterKey", 0, false) && field("through", 0, false) && param(q, "after", 0) <= param(q, "through", maxCursor) {
			return "transcript/changes", q
		}
	case pathSteps:
		if field("key", 1, true) && field("after", 0, false) {
			return "transcript/steps", q
		}
	case pathDetails:
		if field("from", 1, true) && field("through", 1, true) && param(q, "from", 0) <= param(q, "through", 0) {
			return "activity-details", q
		}
	}
	return "", nil
}

var taskKey = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
var shortPinkyID = regexp.MustCompile(`^p[0-9a-f]{8}$`)

func projectTaskKey(id string) bool {
	return taskKey.MatchString(id) && !strings.HasPrefix(id, "p_") && !shortPinkyID.MatchString(id)
}

func (o *snapshot) authorized(token string, ttl int64) bool {
	now := time.Now().UnixMilli()
	return o.scalar(activeSessionSQL, token, now, now-ttl, now-60000) != nil
}

// Delegate ambiguous cookies, expired sessions and repair work to the application.
// Read authorization, task scope and content in one SQLite snapshot.
func directReads(cfg ingress, g *gateway, sessions *Hub, next http.Handler) http.Handler {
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
		if path == "inbox" || path == "detail" {
			if !g.live(w, r, cfg, sessions, path, token) {
				next.ServeHTTP(w, r)
			}
			return
		}
		missing, inactive := false, false
		admit := func(o *snapshot) bool {
			inactive = cfg.AuthEnabled && !o.authorized(token, cfg.SessionTTLms)
			if inactive {
				return false
			}
			if path == "tasks" || path == "usage" || path == "routine" || path == "routines" || path == "runs" {
				return true
			}
			// Only an absent row proves a miss. A different origin still needs
			// the coordinator's scope rules.
			project := o.scalar(projectScopeSQL, q.Get("taskId"))
			missing = project == nil
			return project == int64(1)
		}
		body, err := g.readSnapshot(r.Context(), path, q, admit)
		if err == nil && inactive && g.owner.refreshSession(token, cfg.SessionTTLms, r.UserAgent()) {
			// A revocation may race the activity write. Reauthorize inside
			// the new read snapshot even after a successful refresh.
			body, err = g.readSnapshot(r.Context(), path, q, admit)
		}
		// An older dirty projection needs the coordinator's repair adapter. It
		// reauthorizes the request before attempting any repair or returning data.
		if err != nil || body == nil && !missing {
			next.ServeHTTP(w, r)
			return
		}
		headers(w, cfg)
		if path == "attachment" && !missing {
			g.sendFile(w, r, q.Get("file"), body)
			return
		}
		if missing {
			body = encodeSnapshot(object{"error": "no such task: " + q.Get("taskId"), "code": "not_found"})
			w.WriteHeader(http.StatusNotFound)
		}
		w.Write(body)
	})
}

func headers(w http.ResponseWriter, cfg ingress) {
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
}
