package owner

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
	"palmagent/task-watch/internal/change"
)

type gateway struct {
	owner               *Owner
	prepared            readStatements
	db                  *sql.DB
	hub                 *Hub
	usage               usageCache
	file, dir, identity string
	mu                  sync.Mutex
	stop                func()
}
type ingress struct {
	Host, Database, Handoff, CookieName string
	Version, ContentPolicy              string
	Port                                int
	AuthEnabled, ReusePort              bool
	SessionTTLms                        int64
}

func (g *gateway) close() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.stop != nil {
		g.stop()
		g.stop = nil
	}
}

// Only the owner-only API socket can bind a public listener. Route handlers
// run on a different Unix socket which cannot reach any control endpoints.
func (g *gateway) control(w http.ResponseWriter, r *http.Request) {
	if r.Method == "DELETE" {
		g.close()
		fmt.Fprint(w, "{}")
		return
	}
	var cfg ingress
	if r.Method != "POST" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&cfg) != nil ||
		cfg.Database != g.identity || !net.ParseIP(cfg.Host).IsLoopback() || cfg.AuthEnabled && (cfg.CookieName == "" || cfg.SessionTTLms <= 0) {
		http.Error(w, "{}", 400)
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.stop != nil {
		http.Error(w, "{}", 409)
		return
	}
	port, err := g.start(cfg)
	if err != nil {
		http.Error(w, "{}", 503)
		return
	}
	json.NewEncoder(w).Encode(object{"port": port})
}

func reusePort(_, _ string, c syscall.RawConn) error {
	var err error
	if e := c.Control(func(fd uintptr) { err = unix.SetsockoptInt(int(fd), unix.SOL_SOCKET, unix.SO_REUSEPORT, 1) }); e != nil {
		return e
	}
	return err
}

func (g *gateway) start(cfg ingress) (int, error) {
	ctx, cancel := context.WithCancel(context.Background())
	var lc net.ListenConfig
	if cfg.ReusePort {
		lc.Control = reusePort
	}
	ln, err := lc.Listen(ctx, "tcp", net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port)))
	if err != nil {
		cancel()
		return 0, err
	}
	transport := &http.Transport{DisableCompression: true, MaxIdleConnsPerHost: 32, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", filepath.Join(g.dir, "routes.sock"))
	}}
	sessions := NewHub()
	proxy := &httputil.ReverseProxy{Transport: transport, Rewrite: func(p *httputil.ProxyRequest) {
		p.Out.Header.Del("X-Palmagent-Observe")
		if observe, ok := p.In.Context().Value(observerKey{}).(string); ok {
			p.Out.Header.Set("X-Palmagent-Observe", observe)
		}
		p.Out.URL.Scheme = "http"
		p.Out.URL.Host = "localhost"
		p.Out.Host = p.In.Host
		p.Out.URL.RawQuery = p.In.URL.RawQuery
	}, ModifyResponse: func(res *http.Response) error {
		for {
			initial := res.Header.Get("X-Palmagent-Snapshot")
			res.Header.Del("X-Palmagent-Snapshot")
			history := res.Header.Get("X-Palmagent-History")
			res.Header.Del("X-Palmagent-History")
			if res.StatusCode != 200 || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/event-stream") {
				return nil
			}
			if initial == "" {
				return g.stream(res, cfg, sessions, history, nil)
			}
			if initial != res.Request.Header.Get("X-Palmagent-Observe") {
				return errors.New("unexpected snapshot request")
			}
			first, fence := g.initialFrame(res.Request, cfg, initial)
			if first != nil {
				return g.stream(res, cfg, sessions, fence, first)
			}
			// The metadata feed hasn't been exposed yet. Reopen the same
			// bodyless GET once with the full adapter for legacy records.
			res.Body.Close()
			retry := res.Request.Clone(res.Request.Context())
			retry.Header.Del("X-Palmagent-Observe")
			fallback, err := transport.RoundTrip(retry)
			if err != nil {
				return err
			}
			*res = *fallback
		}
	}}
	server := &http.Server{Handler: directReads(cfg, g, proxy), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	var handoff net.Listener
	if cfg.Handoff != "" {
		handoff, err = openHandoff(cfg.Handoff)
		if err != nil {
			ln.Close()
			cancel()
			return 0, err
		}
	}
	stop := func() {
		cancel()
		server.Close()
		ln.Close()
		if handoff != nil {
			handoff.Close()
		}
		transport.CloseIdleConnections()
	}
	if cfg.AuthEnabled {
		file, changes, err := change.Watch(g.file)
		if err != nil {
			stop()
			return 0, err
		}
		go func() {
			defer file.Close()
			for {
				select {
				case <-ctx.Done():
					return
				case _, ok := <-changes:
					if !ok {
						if ctx.Err() == nil {
							os.Stdin.Close()
						}
						return
					}
				}
				// Coalesce a burst of external CLI writes, including WAL publication.
				select {
				case <-ctx.Done():
					return
				case <-time.After(20 * time.Millisecond):
				}
				sessions.Publish("auth", 1)
			}
		}()
	}
	g.stop = stop
	serve := func(listener net.Listener) {
		if err := server.Serve(listener); !errors.Is(err, http.ErrServerClosed) && ctx.Err() == nil {
			os.Stdin.Close()
		}
	}
	if handoff != nil {
		go serve(handoff)
	}
	go serve(ln)
	return ln.Addr().(*net.TCPAddr).Port, nil
}

func openHandoff(path string) (net.Listener, error) {
	if info, err := os.Lstat(path); err == nil {
		if info.Mode()&os.ModeSocket == 0 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
			return nil, errors.New("unexpected handoff owner")
		}
		if err = os.Remove(path); err != nil {
			return nil, err
		}
	}
	ln, err := net.Listen("unix", path)
	if err != nil {
		return nil, err
	}
	if err = os.Chmod(path, 0600); err != nil {
		ln.Close()
		return nil, err
	}
	return ln, nil
}

// The private feed is already observing metadata. Select the initial Task
// data, authorization and history fence in a single committed snapshot.
func (g *gateway) initialFrame(r *http.Request, cfg ingress, initial string) ([]byte, string) {
	var task, token, fence string
	if initial == "detail" {
		task = r.URL.Query().Get("task")
		if !projectTaskKey(task) {
			return nil, ""
		}
	} else if initial != "inbox" {
		return nil, ""
	}
	if cfg.AuthEnabled {
		cookie, err := r.Cookie(cfg.CookieName)
		if err != nil {
			return nil, ""
		}
		token = cookie.Value
	}
	q := url.Values{"taskId": {task}, "version": {cfg.Version}}
	body, err := g.readSnapshot(r.Context(), "stream", q, func(o *snapshot) bool {
		now := time.Now().UnixMilli()
		if cfg.AuthEnabled && o.scalar("SELECT 1 FROM auth_sessions WHERE token=? AND expires_at>? AND created_at>?", token, now, now-cfg.SessionTTLms) == nil {
			return false
		}
		if task != "" {
			fence = fmt.Sprintf("%d/%s", num(o.scalar(eventHeadSQL, task)), url.PathEscape(task))
		}
		return true
	})
	if err != nil || body == nil {
		return nil, ""
	}
	return append(append([]byte(": connected\n\ndata: "), body...), '\n'), fence
}

// The route adapter authenticates the initial request and identifies the
// selected project Task. Subscribe before rereading the committed head to
// cover commits between the route's snapshot and response header delivery.
func (g *gateway) stream(res *http.Response, cfg ingress, sessions *Hub, history string, first []byte) error {
	ctx, cancel := context.WithCancel(res.Request.Context())
	source := res.Body
	in, out := io.Pipe()
	res.Body = in
	res.ContentLength = -1
	res.Header.Del("Content-Length")
	var token string
	if cfg.AuthEnabled {
		cookie, err := res.Request.Cookie(cfg.CookieName)
		if err != nil {
			cancel()
			source.Close()
			return err
		}
		token, err = url.PathUnescape(cookie.Value)
		if err != nil || token == "" {
			cancel()
			source.Close()
			return errors.New("missing stream session")
		}
	}
	go func() {
		defer cancel()
		defer source.Close()
		defer out.Close()
		var changed <-chan int64
		var expiry <-chan time.Time
		var timer *time.Timer
		valid := func() bool {
			if !cfg.AuthEnabled {
				return true
			}
			var until int64
			if g.db.QueryRowContext(ctx, "SELECT min(expires_at,created_at+?) FROM auth_sessions WHERE token=?", cfg.SessionTTLms, token).Scan(&until) != nil {
				return false
			}
			delay := time.Until(time.UnixMilli(until))
			if delay <= 0 {
				return false
			}
			if timer == nil {
				timer = time.NewTimer(delay)
				expiry = timer.C
			} else {
				timer.Reset(delay)
			}
			return true
		}
		if cfg.AuthEnabled {
			events, off := sessions.Subscribe("auth")
			defer off()
			changed = events
			if !valid() {
				return
			}
			defer timer.Stop()
		}
		var heads <-chan int64
		var task string
		var through, current int64
		if history != "" {
			fence, id, ok := strings.Cut(history, "/")
			var err error
			through, err = strconv.ParseInt(fence, 10, 64)
			if err != nil || !ok {
				return
			}
			task, err = url.PathUnescape(id)
			if err != nil {
				return
			}
			events, off := g.hub.Subscribe(task)
			defer off()
			heads = events
			if g.db.QueryRowContext(ctx, `SELECT coalesce((SELECT max(seq) FROM events WHERE task_id=?1),0) FROM tasks WHERE id=?1 AND origin IS NULL`, task).Scan(&current) != nil || current < through {
				return
			}
		}
		send := func(data []byte) bool {
			if !valid() {
				return false
			}
			_, err := out.Write(data)
			return err == nil
		}
		frames := make(chan []byte)
		go readFrames(ctx, source, frames)
		// The subscription and head reread above cover changes since the
		// snapshot, including the last commit of a quiet turn.
		sent := 0
		if first != nil {
			if !send(first) {
				return
			}
			sent = 2
		}
		for {
			var ready <-chan int64
			if sent >= 2 {
				// Also bridge the snapshot gap when no further commit arrives.
				if current > through {
					if !send(fmt.Appendf(nil, "data: {\"type\":\"history-change\",\"taskId\":%s,\"through\":%d}\n\n", encode(task), current)) {
						return
					}
					through = current
				}
				ready = heads
			}
			select {
			case <-ctx.Done():
				return
			case <-expiry:
				return
			case <-changed:
				if !valid() {
					return
				}
				continue
			case current = <-ready:
				// Read directly from the hub so a blocked write leaves only
				// the latest pending commit in the subscriber's single slot.
			case frame, ok := <-frames:
				if !ok || !send(frame) {
					return
				}
				sent++
			}
		}
	}()
	return nil
}

func readFrames(ctx context.Context, r io.Reader, out chan<- []byte) {
	defer close(out)
	scan := bufio.NewScanner(r)
	scan.Buffer(make([]byte, 4096), 64<<20)
	var frame []byte
	for scan.Scan() {
		line := scan.Bytes()
		if len(frame)+len(line) > 64<<20 {
			return
		}
		frame = append(append(frame, line...), '\n')
		if len(line) == 0 {
			select {
			case <-ctx.Done():
				return
			case out <- frame:
				frame = nil
			}
		}
	}
}
