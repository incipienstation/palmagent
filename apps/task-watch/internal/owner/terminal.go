package owner

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

type terminalGrant struct {
	token, id, directory string
	expires              time.Time
}
type terminalGate struct {
	mu     sync.Mutex
	grants map[string]terminalGrant
	active int
}

func (t *terminalGate) issue(c object) object {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := time.Now()
	if t.grants == nil {
		t.grants = make(map[string]terminalGrant)
	}
	for k, v := range t.grants {
		if !now.Before(v.expires) {
			delete(t.grants, k)
		}
	}
	require(len(t.grants) < 128, "Too many terminal connection requests")
	var nonce [32]byte
	_, err := rand.Read(nonce[:])
	check(err)
	key := base64.RawURLEncoding.EncodeToString(nonce[:])
	t.grants[key] = terminalGrant{str(c["token"]), str(c["id"]), str(c["directory"]), now.Add(30 * time.Second)}
	return object{"ticket": key, "protocol": 1}
}
func (t *terminalGate) admit(token, id string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.active >= 32 {
		return false
	}
	for _, v := range t.grants {
		if v.token == token && v.id == id && time.Now().Before(v.expires) {
			t.active++
			return true
		}
	}
	return false
}
func (t *terminalGate) release() { t.mu.Lock(); t.active--; t.mu.Unlock() }
func (t *terminalGate) consume(key, token, id string) string {
	t.mu.Lock()
	defer t.mu.Unlock()
	v := t.grants[key]
	delete(t.grants, key)
	if v.token != token || v.id != id || !time.Now().Before(v.expires) {
		return ""
	}
	return v.directory
}
func terminalSocket(directory, id string) string {
	digest := sha256.Sum256([]byte(directory))
	root := fmt.Sprintf("/tmp/palmagent-term-%d-%x", os.Getuid(), digest[:6])
	st, err := os.Lstat(root)
	if err != nil || !st.IsDir() || st.Mode().Perm()&0077 != 0 || st.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) {
		return ""
	}
	socket := filepath.Join(root, id+".sock")
	st, err = os.Lstat(socket)
	if err != nil || st.Mode()&os.ModeSocket == 0 || st.Mode().Perm()&0077 != 0 || st.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) {
		return ""
	}
	return socket
}
func terminalLength(s string) int {
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}
func validTerminalInput(m object) bool {
	whole := func(k string, min, max int64) bool {
		n, ok := m[k].(float64)
		return ok && n >= float64(min) && n <= float64(max) && float64(int64(n)) == n
	}
	const safe = 1<<53 - 1
	switch m["type"] {
	case "input":
		data, ok := m["data"].(string)
		return len(m) == 3 && ok && terminalLength(data) <= 16384 && whole("epoch", 0, safe)
	case "resize":
		return len(m) == 4 && whole("cols", 2, 500) && whole("rows", 1, 200) && whole("epoch", 0, safe)
	case "ack":
		return len(m) == 2 && whole("seq", 0, safe)
	case "claim-control":
		_, ok := m["ifAvailable"].(bool)
		return len(m) == 1 || len(m) == 2 && ok
	case "release-control":
		return len(m) == 1
	}
	return false
}
func (g *gateway) terminalHandler(cfg ingress, sessions *Hub, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/terminals/") || r.Header.Get("Upgrade") == "" {
			next.ServeHTTP(w, r)
			return
		}
		id := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/terminals/"), "/stream")
		cookies := r.CookiesNamed(cfg.CookieName)
		gate := &g.owner.terminals
		denied := func() { http.Error(w, "Forbidden", http.StatusForbidden) }
		if !cfg.AuthEnabled || len(cookies) != 1 || cookies[0].Quoted || cookies[0].Value == "" || cfg.AuthOrigin == "" || len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != cfg.AuthOrigin || len(id) != 36 || uuid.Validate(id) != nil || r.RequestURI != "/api/terminals/"+id+"/stream" || !gate.admit(cookies[0].Value, id) {
			denied()
			return
		}
		defer gate.release()
		token := cookies[0].Value
		ctx, cancel := context.WithCancel(r.Context())
		defer cancel()
		expires := func() time.Duration {
			var until int64
			if g.db.QueryRowContext(ctx, "SELECT min(expires_at,created_at+?) FROM auth_sessions WHERE token=?", cfg.SessionTTLms, token).Scan(&until) != nil {
				return 0
			}
			return time.Until(time.UnixMilli(until))
		}
		changes, off := sessions.Subscribe("auth")
		defer off()
		ttl := expires()
		if ttl <= 0 {
			denied()
			return
		}
		up := websocket.Upgrader{HandshakeTimeout: 5 * time.Second, CheckOrigin: func(r *http.Request) bool { return r.Header.Get("Origin") == cfg.AuthOrigin }}
		ws, err := up.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		defer ws.Close()
		closeFrame := func(code int, text string) {
			ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, text), time.Now().Add(time.Second))
		}
		// Subscribe before checking the session. Idle connections expire even when
		// neither the browser nor the terminal sends a frame.
		go func() {
			defer cancel()
			defer ws.Close()
			expiry := time.NewTimer(ttl)
			defer expiry.Stop()
			ping := time.NewTicker(10 * time.Second)
			defer ping.Stop()
			for {
				select {
				case <-ctx.Done():
					closeFrame(1012, "Application restarting")
					return
				case <-changes:
				case <-expiry.C:
				case <-ping.C:
					if ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(time.Second)) != nil {
						return
					}
					continue
				}
				d := expires()
				if d <= 0 {
					closeFrame(1008, "Authentication required")
					return
				}
				expiry.Reset(d)
			}
		}()
		ws.SetReadLimit(70000)
		window := time.Now()
		size := 0
		read := func() object {
			kind, data, err := ws.ReadMessage()
			if err != nil || kind != websocket.TextMessage || !utf8.Valid(data) {
				return nil
			}
			if time.Since(window) >= 10*time.Second {
				size = 0
				window = time.Now()
			}
			size += terminalLength(string(data))
			var m object
			if size > 512000 || json.Unmarshal(data, &m) != nil || expires() <= 0 {
				return nil
			}
			return m
		}
		ws.SetReadDeadline(time.Now().Add(5 * time.Second))
		attach := read()
		if len(attach) != 3 || attach["type"] != "attach" || attach["protocol"] != float64(1) {
			closeFrame(1008, "Invalid attach")
			return
		}
		directory := gate.consume(str(attach["ticket"]), token, id)
		if directory == "" {
			closeFrame(1008, "Invalid attach")
			return
		}
		socket := terminalSocket(directory, id)
		if socket == "" {
			closeFrame(1013, "Terminal is not running")
			return
		}
		host, err := (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", socket)
		if err != nil {
			closeFrame(1013, "Terminal is not running")
			return
		}
		defer host.Close()
		stop := context.AfterFunc(ctx, func() { host.Close() })
		defer stop()
		pong := func(string) error { return ws.SetReadDeadline(time.Now().Add(21 * time.Second)) }
		ws.SetPongHandler(pong)
		pong("")
		go func() {
			defer host.Close()
			for {
				m := read()
				if !validTerminalInput(m) {
					closeFrame(1008, "Invalid terminal request")
					return
				}
				// Re-encode validated JSON so embedded newlines cannot inject host commands.
				host.SetWriteDeadline(time.Now().Add(5 * time.Second))
				if json.NewEncoder(host).Encode(m) != nil {
					return
				}
			}
		}()
		lines := bufio.NewScanner(host)
		lines.Buffer(make([]byte, 32768), 4000000)
		for lines.Scan() {
			if !json.Valid(lines.Bytes()) {
				break
			}
			ws.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if ws.WriteMessage(websocket.TextMessage, lines.Bytes()) != nil {
				return
			}
		}
		closeFrame(1000, "Terminal disconnected")
	})
}
