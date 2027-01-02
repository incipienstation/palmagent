package execution

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/sys/unix"
	"palmagent/task-watch/internal/change"
)

// Only the journal is authoritative. A shared inotify subscription covers
// independent and retained v1 hosts, even if a client dies after committing
// and before it can publish a hint. No idle reads are scheduled.
type signals struct {
	stopped chan struct{}
	file    *os.File
	out     *os.File
	pending chan struct{}
	mu      sync.Mutex
	pids    map[int]string
}

func watch(ctx context.Context, db *sql.DB, path, host string, fd uintptr) (*signals, error) {
	// The coordinator must be able to observe retained host exit without
	// polling. Refuse unsupported kernels before accepting any traffic.
	if host == "" {
		fd, err := unix.PidfdOpen(os.Getpid(), 0)
		if err != nil {
			return nil, fmt.Errorf("cannot monitor retained hosts: %w", err)
		}
		unix.Close(fd)
	}
	file, events, err := change.Watch(path)
	if err != nil {
		return nil, err
	}
	s := &signals{file: file, stopped: make(chan struct{}), pending: make(chan struct{}, 1), pids: map[int]string{}}
	if host == "" {
		events = s.withProgress(ctx, events)
	}
	if fd != localNotifications {
		s.out = os.NewFile(fd, "journal-changes")
		go func() {
			for {
				select {
				case <-ctx.Done():
					return
				case <-s.pending:
					if _, err := s.out.Write([]byte{1}); err != nil {
						return
					}
				}
			}
		}()
	}
	go func() {
		defer close(s.stopped)
		// EOF makes the parent retire this channel. Closing stdin from a
		// second goroutine cannot reliably interrupt a blocking FIFO read.
		if s.out != nil {
			defer s.out.Close()
		}
		for change.Committed(ctx, db, events) {
			if host != "" {
				var ready bool
				if err := db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM commands WHERE execution=? AND result='accepted' AND claimed=0)", host).Scan(&ready); err != nil {
					return
				}
				if !ready {
					continue
				}
			}
			s.notify()
		}
	}()
	return s, nil
}

// An unbroken sequence of FULL-sync writes can starve BEGIN IMMEDIATE.
// Keep a trailing commit barrier for the last WAL write, but let the
// coordinator read the committed prefix while that barrier is blocked.
// This is driven only by real file changes. No timer reads an idle journal.
func (s *signals) withProgress(ctx context.Context, events <-chan struct{}) <-chan struct{} {
	pending := make(chan struct{}, 1)
	go func() {
		defer close(pending)
		var queued time.Time
		for {
			select {
			case <-ctx.Done():
				return
			case _, ok := <-events:
				if !ok {
					return
				}
				select {
				case pending <- struct{}{}:
					queued = time.Now()
				default:
					if time.Since(queued) >= 32*time.Millisecond {
						s.notify()
						queued = time.Now()
					}
				}
			}
		}
	}()
	return pending
}

func (s *signals) close() {
	s.file.Close()
	if s.out != nil {
		s.out.Close()
	}
}
func (s *signals) notify() {
	select {
	case s.pending <- struct{}{}:
	default:
	}
}

// Register before checking the identity. A PID recycled during registration
// cannot silently become the new owner of a retained turn.
func (s *signals) alive(pid int, identity string) bool {
	require(pid > 1 && identity != "", "invalid host identity")
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.pids[pid] == identity {
		return true
	}
	fd, err := unix.PidfdOpen(pid, 0)
	if errors.Is(err, unix.ESRCH) {
		return false
	}
	check(err)
	keep := false
	defer func() {
		if !keep {
			unix.Close(fd)
		}
	}()
	stat, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if errors.Is(err, os.ErrNotExist) {
		return false
	}
	check(err)
	fields := strings.Fields(string(stat[strings.LastIndexByte(string(stat), ')')+1:]))
	require(len(fields) > 19, "invalid process identity")
	boot, err := os.ReadFile("/proc/sys/kernel/random/boot_id")
	check(err)
	if fields[0] == "Z" || strings.TrimSpace(string(boot))+":"+fields[19] != identity {
		return false
	}
	keep = true
	s.pids[pid] = identity
	go func() {
		defer unix.Close(fd)
		for {
			_, e := unix.Poll([]unix.PollFd{{Fd: int32(fd), Events: unix.POLLIN}}, -1)
			if !errors.Is(e, unix.EINTR) {
				break
			}
		}
		s.mu.Lock()
		if s.pids[pid] == identity {
			delete(s.pids, pid)
		}
		s.mu.Unlock()
		s.notify()
	}()
	return true
}

type Entry struct {
	Seq  int64  `json:"seq"`
	Body string `json:"body"`
}

// Page is a bounded, contiguous journal snapshot. TaskID stays internal to the coordinator.
type Page struct {
	TaskID   string            `json:"-"`
	State    string            `json:"state"`
	LastSeq  int64             `json:"lastSeq"`
	Rows     []Entry           `json:"rows"`
	Receipts map[string]string `json:"receipts"`
}

func (j *Journal) page(r request) Page {
	for {
		p, pid, identity := j.read(r)
		if p.State != "running" || pid == 0 || identity == "" || j.signals.alive(pid, identity) {
			return p
		}
		// Recheck under the write lock. Completion can win between the snapshot
		// and pidfd delivery. In that case never manufacture a second exit.
		j.run(request{Op: "lost", ID: r.ID, PID: int64(pid), Identity: identity})
	}
}
func (j *Journal) read(r request) (Page, int, string) {
	// A deferred snapshot gives commands and their associated events the
	// same high-water mark. No write lock is held while waiting for a client.
	ctx := context.Background()
	conn, err := j.db.Conn(ctx)
	check(err)
	defer conn.Close()
	_, err = conn.ExecContext(ctx, "BEGIN")
	check(err)
	defer conn.ExecContext(ctx, "ROLLBACK")
	p := Page{Rows: []Entry{}, Receipts: map[string]string{}}
	var pid int
	var identity string
	check(conn.QueryRowContext(ctx, "SELECT taskId,state,coalesce(pid,0),coalesce(identity,''),lastSeq FROM executions WHERE id=?", r.ID).Scan(&p.TaskID, &p.State, &pid, &identity, &p.LastSeq))
	require(p.LastSeq >= r.After, "journal cursor beyond head")
	if p.LastSeq > r.After {
		rows, err := conn.QueryContext(ctx, "SELECT seq,body FROM events WHERE execution=? AND seq>? ORDER BY seq LIMIT 256", r.ID, r.After)
		check(err)
		defer rows.Close()
		size := 0
		for rows.Next() {
			var row Entry
			check(rows.Scan(&row.Seq, &row.Body))
			require(row.Seq == r.After+int64(len(p.Rows))+1, "missing journal sequence "+strconv.FormatInt(row.Seq, 10))
			p.Rows = append(p.Rows, row)
			size += len(row.Body)
			if size >= 256*1024 {
				break
			}
		}
		check(rows.Err())
		check(rows.Close())
		require(len(p.Rows) > 0, "journal gap")
	}
	if r.After+int64(len(p.Rows)) == p.LastSeq {
		for _, id := range r.Receipts {
			var result string
			err := conn.QueryRowContext(ctx, "SELECT result FROM commands WHERE execution=? AND id=?", r.ID, id).Scan(&result)
			if !errors.Is(err, sql.ErrNoRows) {
				check(err)
				if result != "accepted" {
					p.Receipts[id] = result
				}
			}
		}
	}
	return p, pid, identity
}
