package main

import (
	"context"
	"database/sql"
	"errors"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	_ "modernc.org/sqlite"
	"palmagent/task-watch/internal/change"
	"palmagent/task-watch/internal/local"
	pb "palmagent/task-watch/internal/tasksv1"
)

type reader struct {
	pb.UnimplementedTaskEventsServer
	db    *sql.DB
	path  string
	slots chan struct{}
}

func serve(ctx context.Context, path, dir string) error {
	if err := local.Check(dir, os.ModeDir); err != nil {
		return err
	}
	path, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	if info, err := os.Lstat(path); err != nil || !info.Mode().IsRegular() {
		return errors.New("expected regular database")
	}
	u := url.URL{Scheme: "file", Path: path, RawQuery: "mode=ro&_pragma=busy_timeout(100)"}
	db, err := sql.Open("sqlite", u.String())
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err = db.ExecContext(ctx, "SELECT origin,seq,kind,ts,payload_json FROM tasks JOIN events ON tasks.id=events.task_id LIMIT 0"); err != nil {
		return err
	}
	socket := filepath.Join(dir, "tasks.sock")
	ln, err := net.Listen("unix", socket)
	if err != nil {
		return err
	}
	defer ln.Close()
	if err = os.Chmod(socket, 0600); err != nil {
		return err
	}
	server := grpc.NewServer(grpc.MaxRecvMsgSize(4096))
	pb.RegisterTaskEventsServer(server, &reader{db: db, path: path, slots: make(chan struct{}, 8)})
	stop := context.AfterFunc(ctx, server.Stop)
	defer stop()
	err = server.Serve(ln)
	if ctx.Err() != nil {
		return nil
	}
	return err
}

var unavailable = status.Error(codes.Unavailable, "committed events unavailable")
var gap = status.Error(codes.DataLoss, "event sequence gap")

// Release the snapshot before waiting for transport capacity.
func (s *reader) page(ctx context.Context, id string, after, fence int64) (*pb.EventBatch, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, unavailable
	}
	defer tx.Rollback()
	page := new(pb.EventBatch)
	err = tx.QueryRowContext(ctx, `SELECT coalesce((SELECT max(seq) FROM events WHERE task_id=?1),0)
 FROM tasks WHERE id=?1 AND origin IS NULL`, id).Scan(&page.Through)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, status.Error(codes.NotFound, "unknown task")
	}
	if err != nil {
		return nil, unavailable
	}
	if fence > page.Through || after > page.Through {
		return nil, status.Error(codes.OutOfRange, "cursor beyond head")
	}
	if fence >= 0 {
		page.Through = fence
	}
	if after == page.Through {
		return page, nil
	}
	rows, err := tx.QueryContext(ctx, `SELECT seq,kind,ts,cast(payload_json AS BLOB) FROM events
 WHERE task_id=? AND seq>? AND seq<=? ORDER BY seq LIMIT 128`, id, after, page.Through)
	if err != nil {
		return nil, unavailable
	}
	defer rows.Close()
	size := 0
	for rows.Next() {
		e := new(pb.CommittedEvent)
		if rows.Scan(&e.Seq, &e.Kind, &e.TimestampMs, &e.PayloadJson) != nil {
			return nil, unavailable
		}
		size += len(e.Kind) + len(e.PayloadJson)
		if len(page.Events) > 0 && size > 256<<10 {
			break
		}
		if size > 3<<20 {
			return nil, status.Error(codes.ResourceExhausted, "event too large")
		}
		after++
		if e.Seq != after {
			return nil, gap
		}
		page.Events = append(page.Events, e)
	}
	if rows.Err() != nil {
		return nil, unavailable
	}
	if len(page.Events) == 0 {
		return nil, gap
	}
	return page, nil
}

func (s *reader) Subscribe(q *pb.Subscription, stream grpc.ServerStreamingServer[pb.EventBatch]) error {
	if strings.TrimSpace(q.TaskId) == "" || len(q.TaskId) > 256 || q.AfterSeq < 0 {
		return status.Error(codes.InvalidArgument, "invalid subscription")
	}
	select {
	case s.slots <- struct{}{}:
		defer func() { <-s.slots }()
	default:
		return status.Error(codes.ResourceExhausted, "subscription capacity reached")
	}
	ctx := stream.Context()
	var changes <-chan struct{}
	if q.Follow {
		file, ch, err := change.Watch(s.path)
		if err != nil {
			return unavailable
		}
		defer file.Close()
		changes = ch
	}
	after, fence := q.AfterSeq, int64(-1)
	for {
		page, err := s.page(ctx, q.TaskId, after, fence)
		if err != nil {
			return err
		}
		if !q.Follow {
			fence = page.Through
		}
		if n := len(page.Events); n > 0 {
			if err := stream.Send(page); err != nil {
				return err
			}
			after = page.Events[n-1].Seq
			if after < page.Through {
				continue
			}
		}
		if !q.Follow {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case _, ok := <-changes:
			if !ok {
				return unavailable
			}
		}
		// WAL writes can precede publication of the commit in the shared index.
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(10 * time.Millisecond):
		}
	}
}
