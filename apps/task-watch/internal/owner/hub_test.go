package owner

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"testing/synctest"
	"time"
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

func TestStreamConflatesOnlyWhileBlocked(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		db, err := sql.Open("sqlite", ":memory:")
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		_, err = db.Exec("CREATE TABLE tasks(id,origin); INSERT INTO tasks VALUES('task',NULL); CREATE TABLE events(task_id,seq); INSERT INTO events VALUES('task',1)")
		if err != nil {
			t.Fatal(err)
		}
		g := gateway{db: db, hub: NewHub()}
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		src, route := io.Pipe()
		defer route.Close()
		res := &http.Response{Request: (&http.Request{}).WithContext(ctx), Body: src}
		const snapshot = ": connected\n\ndata: {\"type\":\"tasks\",\"historyThrough\":0}\n\n"
		if err := g.stream(res, ingress{}, nil, "0/task", []byte(snapshot), nil); err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		expect := func(want string) {
			t.Helper()
			buf := make([]byte, len(want))
			if _, err := io.ReadFull(res.Body, buf); err != nil || string(buf) != want {
				t.Fatalf("got %q, %v, want %q", buf, err, want)
			}
		}
		change := func(n int) string {
			return fmt.Sprintf("data: {\"type\":\"history-change\",\"taskId\":\"task\",\"through\":%d}\n\n", n)
		}
		expect(snapshot)
		expect(change(1)) // Commit between route snapshot and subscription.
		start := time.Now()
		g.hub.Publish("task", 2)
		synctest.Wait() // The write of 2 blocks until the reader resumes.
		g.hub.Publish("task", 3)
		synctest.Wait()
		g.hub.Publish("task", 4)
		expect(change(2))
		expect(change(4))
		if !time.Now().Equal(start) {
			t.Fatal("a ready stream waited for a timer")
		}
		cancel()
		synctest.Wait()
		if len(g.hub.tasks) != 0 {
			t.Fatal("subscriber outlived cancellation")
		}
	})
}

func TestEarlierReminderReplacesSleepingDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		db, err := sql.Open("sqlite", ":memory:")
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		db.SetMaxOpenConns(1)
		_, err = db.Exec("CREATE TABLE pinky_active_reminders(due_at); INSERT INTO pinky_active_reminders VALUES(?)", time.Now().Add(time.Hour).UnixMilli())
		if err != nil {
			t.Fatal(err)
		}
		o := &Owner{reminders: NewHub()}
		g := gateway{owner: o, db: db}
		done := make(chan int, 1)
		go func() {
			w := httptest.NewRecorder()
			g.waitForReminder(w, httptest.NewRequestWithContext(t.Context(), "GET", "/v1/reminders/due", nil))
			done <- w.Code
		}()
		synctest.Wait()
		_, err = db.Exec("UPDATE pinky_active_reminders SET due_at=?", time.Now().Add(time.Minute).UnixMilli())
		if err != nil {
			t.Fatal(err)
		}
		o.reminders.Publish("deadline", 1)
		synctest.Wait()
		if len(done) != 0 {
			t.Fatal("change delivered early")
		}
		select {
		case status := <-done:
			if status != 200 {
				t.Fatal(status)
			}
		case <-time.After(2 * time.Minute):
			t.Fatal("earlier deadline was missed")
		}
	})
}
