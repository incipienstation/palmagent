package owner

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type pullTransport func(*http.Request) (*http.Response, error)

func (p pullTransport) RoundTrip(r *http.Request) (*http.Response, error) { return p(r) }

func TestPullLifecycleChecksOnlyForActiveHeads(t *testing.T) {
	for _, closed := range []bool{false, true} {
		calls := 0
		p := pullMonitor{client: &http.Client{Transport: pullTransport(func(r *http.Request) (*http.Response, error) {
			calls++
			if r.URL.Host != "api.github.com" || r.Header.Get("Authorization") != "Bearer fixture" {
				t.Fatal("wrong API origin")
			}
			body := encode(object{"title": "change", "head": object{"sha": strings.Repeat("a", 40)}, "state": "open", "merged": closed})
			if calls == 2 {
				body = encode(object{"check_runs": []object{{"status": "queued"}, {"status": "completed", "conclusion": "failure"}}})
			}
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
		})}}
		if p.fetch(context.Background(), "fixture", "https://example.com/a/b/pull/1") != nil || calls != 0 {
			t.Fatal("sent a request outside the allowed origin")
		}
		patch := p.fetch(context.Background(), "fixture", "https://github.com/a/b/pull/1")
		if closed {
			if patch["status"] != "merged" || calls != 1 {
				t.Fatal("unexpected terminal refresh")
			}
		} else if calls != 2 || patch["checks"] != "failed" {
			t.Fatal("failure was hidden by a pending check")
		}
	}
}
