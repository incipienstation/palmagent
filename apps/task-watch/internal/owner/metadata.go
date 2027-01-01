package owner

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"
)

// One full-duplex private connection per coordinator. Changes are sent once.
// In the opposite direction only distinct active Task IDs require a limits
// observer. A lost connection forces a fresh snapshot, never a silent gap.
type metadata struct {
	mu       sync.Mutex
	active   bool
	version  string
	watching map[string]int
	demand   chan struct{}
	clients  map[string]map[*subscriber]struct{}
}
type subscriber struct {
	frames      chan []byte
	done        chan struct{}
	bytes       int
	authorized  bool
	limitsReady bool
}

func (m *metadata) signal() {
	select {
	case m.demand <- struct{}{}:
	default:
	}
}
func (m *metadata) subscribe(task string) *subscriber {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.active {
		return nil
	}
	sub := &subscriber{frames: make(chan []byte, 128), done: make(chan struct{})}
	if m.clients[task] == nil {
		m.clients[task] = map[*subscriber]struct{}{}
	}
	m.clients[task][sub] = struct{}{}
	return sub
}
func (m *metadata) remove(task string, s *subscriber) {
	if _, ok := m.clients[task][s]; !ok {
		return
	}
	close(s.done)
	delete(m.clients[task], s)
	if len(m.clients[task]) == 0 {
		delete(m.clients, task)
	}
	if s.authorized {
		m.watching[task]--
		if m.watching[task] == 0 {
			delete(m.watching, task)
			m.signal()
		}
	}
}
func (m *metadata) unsubscribe(task string, s *subscriber) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.remove(task, s)
}
func (m *metadata) publish(task string, b []byte) {
	for sub := range m.clients[task] {
		m.enqueue(task, sub, b)
	}
}
func (m *metadata) enqueue(task string, sub *subscriber, b []byte) {
	if sub.bytes+len(b) <= 64<<20 {
		select {
		case sub.frames <- b:
			sub.bytes += len(b)
			return
		default:
		}
	}
	m.remove(task, sub)
}

func (m *metadata) dispatch(line []byte) bool {
	var event struct {
		Type       string
		Tasks      []json.RawMessage
		Removed    []string
		TaskLimits string
	}
	if json.Unmarshal(line, &event) != nil {
		return false
	}
	frame := func(raw []byte) []byte { return fmt.Appendf(nil, "data: %s\n\n", raw) }
	m.mu.Lock()
	defer m.mu.Unlock()
	switch event.Type {
	case "updates", "read-change", "limits-ready":
		if event.TaskLimits == "" {
			m.publish("", frame(line))
			break
		}
		value := fmt.Appendf(nil, "data: {\"type\":\"read-change\",\"taskLimits\":%s}\n\n", encode(event.TaskLimits))
		for s := range m.clients[event.TaskLimits] {
			if !s.authorized || (s.limitsReady && event.Type == "limits-ready") {
				continue
			}
			s.limitsReady = true
			m.enqueue(event.TaskLimits, s, value)
		}
	case "tasks", "task-changes":
		// Coordinator filters the private Pinky rooms before sending either shape.
		m.publish("", frame(line))
		tasks := make(map[string]json.RawMessage, len(event.Tasks))
		for _, data := range event.Tasks {
			var task struct{ TaskID string }
			if json.Unmarshal(data, &task) != nil || task.TaskID == "" {
				return false
			}
			tasks[task.TaskID] = data
		}
		for _, id := range event.Removed {
			tasks[id] = nil
		}
		for id := range m.clients {
			if id == "" {
				continue
			}
			data, ok := tasks[id]
			if !ok && event.Type != "tasks" {
				continue
			}
			m.publish(id, fmt.Appendf(nil, "data: {\"type\":\"tasks\",\"tasks\":[%s]%s}\n\n", data, m.version))
		}
	default:
		return false
	}
	return true
}
func (m *metadata) serve(w http.ResponseWriter, r *http.Request) {
	ctrl := http.NewResponseController(w)
	if r.Method != "POST" || ctrl.EnableFullDuplex() != nil {
		http.Error(w, "{}", 400)
		return
	}
	m.mu.Lock()
	if m.active {
		m.mu.Unlock()
		http.Error(w, "{}", 409)
		return
	}
	m.active = true
	m.watching = map[string]int{}
	m.clients = map[string]map[*subscriber]struct{}{}
	m.demand = make(chan struct{}, 1)
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		for _, group := range m.clients {
			for s := range group {
				close(s.done)
			}
		}
		m.clients = nil
		m.active = false
	}()
	w.Header().Set("Content-Type", "application/x-ndjson")
	if ctrl.Flush() != nil {
		return
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		scan := bufio.NewScanner(r.Body)
		scan.Buffer(make([]byte, 4096), 64<<20)
		for scan.Scan() {
			if !m.dispatch(scan.Bytes()) {
				return
			}
		}
	}()
	defer func() { ctrl.SetReadDeadline(time.Now()); <-done }()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-done:
			return
		case <-m.demand:
			m.mu.Lock()
			ids := []string{}
			for id := range m.watching {
				ids = append(ids, id)
			}
			m.mu.Unlock()
			if json.NewEncoder(w).Encode(ids) != nil || ctrl.Flush() != nil {
				return
			}
		}
	}
}

// Register before the snapshot. Only ask for provider limits after admission.
func (g *gateway) live(w http.ResponseWriter, r *http.Request, cfg ingress, sessions *Hub, path, token string) bool {
	task := r.URL.Query().Get("task")
	m := &g.meta
	sub := m.subscribe(task)
	if sub == nil {
		return false
	}
	defer m.unsubscribe(task, sub)
	first, fence := g.initialFrame(r, cfg, path)
	if first == nil && cfg.AuthEnabled && g.owner.refreshSession(token, cfg.SessionTTLms, r.UserAgent()) {
		first, fence = g.initialFrame(r, cfg, path)
	}
	if first == nil {
		return false
	}
	if task != "" {
		m.mu.Lock()
		if _, ok := m.clients[task][sub]; !ok {
			m.mu.Unlock()
			return false
		}
		sub.authorized = true
		m.watching[task]++
		if m.watching[task] == 1 {
			m.signal()
		} else {
			sub.limitsReady = true
			m.enqueue(task, sub, fmt.Appendf(nil, "data: {\"type\":\"read-change\",\"taskLimits\":%s}\n\n", encode(task)))
		}
		m.mu.Unlock()
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	res := &http.Response{Request: r.WithContext(ctx), Header: make(http.Header)}
	if g.stream(res, cfg, sessions, fence, first, sub) != nil {
		return false
	}
	defer res.Body.Close()
	headers(w, cfg)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("X-Accel-Buffering", "no")
	ctrl := http.NewResponseController(w)
	buffer := make([]byte, 32<<10)
	for {
		n, err := res.Body.Read(buffer)
		if n > 0 {
			ctrl.SetWriteDeadline(time.Now().Add(30 * time.Second))
			if _, e := w.Write(buffer[:n]); e != nil || ctrl.Flush() != nil {
				return true
			}
			ctrl.SetWriteDeadline(time.Time{})
		}
		if err != nil {
			return true
		}
	}
}
