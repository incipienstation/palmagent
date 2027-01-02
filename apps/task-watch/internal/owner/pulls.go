package owner

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

// A single private consumer waits until work exists. New URLs wake it on
// commit. GitHub has no local change feed, so only live URLs have deadlines.
type pullMonitor struct {
	g      *gateway
	mu     sync.Mutex
	client *http.Client
	due    map[string]time.Time
}

func (p *pullMonitor) live(ctx context.Context) (map[string][]string, error) {
	rows, err := p.g.db.QueryContext(ctx, "SELECT id,pr_urls,pr_url FROM tasks WHERE status NOT IN ('archived','cancelled') AND (pr_urls IS NOT NULL OR pr_url IS NOT NULL)")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	refs := map[string][]string{}
	for rows.Next() {
		var task string
		var urls, url any
		if err := rows.Scan(&task, &urls, &url); err != nil {
			return nil, err
		}
		for _, pr := range pullRefs(object{"pr_urls": urls, "pr_url": url}) {
			link := str(pr["url"])
			if !oneOf(pr["status"], "merged", "closed") && pullURL.MatchString(link) {
				refs[link] = append(refs[link], task)
			}
		}
	}
	return refs, rows.Err()
}
func (p *pullMonitor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !p.mu.TryLock() {
		http.Error(w, "already watching", 409)
		return
	}
	defer p.mu.Unlock()
	var input struct{ Token string }
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&input) != nil {
		http.Error(w, "invalid request", 400)
		return
	}
	changes, off := p.g.owner.pulls.Subscribe("pulls")
	defer off()
	ctx := r.Context()
	for ctx.Err() == nil {
		live, err := p.live(ctx)
		if err != nil {
			http.Error(w, "unavailable", 503)
			return
		}
		for url := range p.due {
			if _, ok := live[url]; !ok {
				delete(p.due, url)
			}
		}
		var next time.Time
		work := []string{}
		for url := range live {
			at := p.due[url]
			if !at.After(time.Now()) {
				if len(work) < 4 {
					work = append(work, url)
				}
			} else if next.IsZero() || at.Before(next) {
				next = at
			}
		}
		if len(work) > 0 {
			if input.Token == "" {
				json.NewEncoder(w).Encode(object{"needsToken": true})
				return
			}
			result := make([]object, len(work))
			var wg sync.WaitGroup
			for i, url := range work {
				wg.Go(func() { result[i] = p.fetch(ctx, input.Token, url) })
			}
			wg.Wait()
			patches := map[string]object{}
			for i, url := range work {
				p.due[url] = time.Now().Add(time.Minute)
				if patch := result[i]; patch != nil {
					for _, id := range live[url] {
						if patches[id] == nil {
							patches[id] = object{}
						}
						patches[id][url] = patch
					}
				}
			}
			if len(patches) > 0 {
				json.NewEncoder(w).Encode(object{"patches": patches})
				return
			}
			continue
		}
		var deadline <-chan time.Time
		if !next.IsZero() {
			deadline = time.After(time.Until(next))
		}
		select {
		case <-ctx.Done():
			return
		case <-changes:
		case <-deadline:
		}
	}
}
func (p *pullMonitor) get(ctx context.Context, token, path string, value any) bool {
	req, err := http.NewRequestWithContext(ctx, "GET", "https://api.github.com/repos/"+path, nil)
	if err != nil {
		return false
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", "palmagent")
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	res, err := p.client.Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode == 200 && json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(value) == nil
}

var commitID = regexp.MustCompile("^[0-9a-fA-F]{40,64}$")

func (p *pullMonitor) fetch(ctx context.Context, token, url string) object {
	parts := pullURL.FindStringSubmatch(url)
	if parts == nil {
		return nil
	}
	for _, part := range strings.Split(parts[1], "/") {
		if part == "." || part == ".." {
			return nil
		}
	}
	var pr struct {
		Title, State  string
		Draft, Merged bool
		Head          struct{ Ref, SHA string }
	}
	if !p.get(ctx, token, parts[1]+"/pulls/"+parts[2], &pr) || !oneOf(pr.State, "open", "closed") {
		return nil
	}
	patch := object{"title": pr.Title, "status": pr.State, "branch": pr.Head.Ref, "fetchedAt": time.Now().UnixMilli()}
	if pr.Merged {
		patch["status"] = "merged"
		return patch
	}
	if pr.State == "closed" {
		return patch
	}
	if pr.Draft {
		patch["status"] = "draft"
	}
	patch["checks"] = "unknown"
	var checks struct {
		Runs []struct{ Status, Conclusion string } `json:"check_runs"`
	}
	if commitID.MatchString(pr.Head.SHA) && p.get(ctx, token, parts[1]+"/commits/"+pr.Head.SHA+"/check-runs", &checks) {
		patch["checks"] = "none"
		for _, run := range checks.Runs {
			if run.Status != "completed" {
				patch["checks"] = "pending"
			} else if oneOf(run.Conclusion, "failure", "timed_out", "cancelled", "action_required", "stale") {
				patch["checks"] = "failed"
				break
			} else if patch["checks"] == "none" {
				patch["checks"] = "passed"
			}
		}
	}
	return patch
}
