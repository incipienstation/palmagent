package owner

import (
	"context"
	"errors"
	"os"
	"testing"
)

func TestOnlyOutermostCommitPublishes(t *testing.T) {
	path := t.TempDir() + "/test.db"
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	db, err := database(path, false)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := context.Background()
	// SQLite mode=rw requires an existing product database.
	conn, err := db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	o := Owner{ctx: ctx, conn: conn, hub: NewHub()}
	slow, cancel := o.hub.Subscribe("task")
	defer cancel()
	other, cancelOther := o.hub.Subscribe("other")
	defer cancelOther()
	o.begin(false)
	o.atomic(func() any { o.pending[1]["task"] = 1; return nil })
	if len(slow) != 0 {
		t.Fatal("nested savepoint published before commit")
	}
	o.finish(false)
	if len(slow) != 0 {
		t.Fatal("rollback published")
	}
	for i := int64(1); i <= 128; i++ {
		o.atomic(func() any {
			o.pending[0]["task"] = i
			o.begin(false)
			o.pending[1]["task"] = i + 1
			o.finish(false)
			return nil
		})
	}
	if len(other) != 0 || len(slow) != 1 || <-slow != 128 {
		t.Fatal("expected a single latest head for the selected task")
	}
}

func TestFollowCoalescesAndCancels(t *testing.T) {
	h := NewHub()
	ch, unsubscribe := h.Subscribe("task")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	h.Publish("task", 1)
	calls := 0
	err := follow(ctx, ch, 0, func(head int64) error {
		calls++
		switch calls {
		case 1:
			if head != 1 {
				t.Fatalf("initial head %d", head)
			}
			h.Publish("task", 2)
			h.Publish("task", 3)
		case 2:
			if head != 3 {
				t.Fatalf("final head %d", head)
			}
			cancel()
		default:
			t.Fatal("unexpected publication")
		}
		return nil
	})
	unsubscribe()
	if !errors.Is(err, context.Canceled) || calls != 2 || len(h.tasks) != 0 {
		t.Fatal("subscriber outlived cancellation")
	}
}
