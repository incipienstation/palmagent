package owner

import "sync"

// Hub holds at most one pending head per subscriber. Writers never wait for
// consumers, including while a socket is flow controlled.
type Hub struct {
	mu    sync.Mutex
	tasks map[string]map[chan int64]struct{}
}

func NewHub() *Hub { return &Hub{tasks: make(map[string]map[chan int64]struct{})} }
func (h *Hub) Subscribe(task string) (<-chan int64, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	ch := make(chan int64, 1)
	if h.tasks[task] == nil {
		h.tasks[task] = make(map[chan int64]struct{})
	}
	h.tasks[task][ch] = struct{}{}
	return ch, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.tasks[task], ch)
		if len(h.tasks[task]) == 0 {
			delete(h.tasks, task)
		}
	}
}
func (h *Hub) Publish(task string, head int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.tasks[task] {
		select {
		case <-ch:
		default:
		}
		ch <- head
	}
}
