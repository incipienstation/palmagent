package owner

import (
	"context"
	"sync"
	"time"
)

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

// The first change after an idle window is immediate. Only a second change
// inside the window arms a trailing timer. No database reads on the idle path.
func follow(ctx context.Context, heads <-chan int64, through int64, send func(int64) error) error {
	var next time.Time
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case head := <-heads:
			if head <= through {
				continue
			}
			if delay := time.Until(next); delay > 0 {
				timer := time.NewTimer(delay)
				select {
				case <-ctx.Done():
					timer.Stop()
					return ctx.Err()
				case <-timer.C:
				}
				select {
				case current := <-heads:
					head = max(head, current)
				default:
				}
			}
			next = time.Now().Add(25 * time.Millisecond)
			if err := send(head); err != nil {
				return err
			}
			through = head
		}
	}
}
