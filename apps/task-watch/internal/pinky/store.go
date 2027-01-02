// Package pinky owns the independent Brain journal, job outbox and assistant
// memory. The foreground host and application share only durable receipts.
package pinky

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"syscall"
	"time"

	_ "modernc.org/sqlite"
	"palmagent/task-watch/internal/change"
)

type obj = map[string]any
type failure struct{ error }

func check(err error) {
	if err != nil {
		panic(failure{err})
	}
}
func require(ok bool, msg string) {
	if !ok {
		check(errors.New(msg))
	}
}
func jsonText(v any) string { raw, err := json.Marshal(v); check(err); return string(raw) }
func parse(v any) obj {
	var m obj
	check(json.Unmarshal([]byte(text(v)), &m))
	require(m != nil, "Expected object")
	return m
}
func text(v any) string { s, _ := v.(string); return s }
func data(v any) obj    { m, _ := v.(obj); return m }
func items(v any) []any { a, _ := v.([]any); return a }
func integer(v any) int64 {
	switch n := v.(type) {
	case int64:
		return n
	case float64:
		if float64(int64(n)) == n {
			return int64(n)
		}
	}
	return 0
}

// Store is used by a single serialized command loop. A foreground host opens
// it only when running a Brain. It has no job notification descriptor.
type Store struct {
	deadline       *time.Timer
	dir            string
	db             map[string]*sql.DB
	stop           context.CancelFunc
	watcher, hints *os.File
}

func New(dir string) *Store { return &Store{dir: dir, db: map[string]*sql.DB{}} }
func (s *Store) Close() {
	if s == nil {
		return
	}
	if s.deadline != nil {
		s.deadline.Stop()
	}
	if s.stop != nil {
		s.stop()
		s.watcher.Close()
		s.hints.Close()
	}
	for _, db := range s.db {
		db.Close()
	}
}

func (s *Store) database(name string) *sql.DB {
	if db := s.db[name]; db != nil {
		return db
	}
	schema, ok := schemas[name]
	require(ok && filepath.IsAbs(s.dir), "Invalid Pinky database")
	info, err := os.Lstat(s.dir)
	check(err)
	require(info.IsDir() && info.Mode().Perm()&0077 == 0 && info.Sys().(*syscall.Stat_t).Uid == uint32(os.Geteuid()), "Expected private Pinky directory")
	path := filepath.Join(s.dir, name+".sqlite")
	f, err := os.OpenFile(path, os.O_RDWR|os.O_CREATE|syscall.O_NOFOLLOW, 0600)
	check(err)
	defer f.Close()
	info, err = f.Stat()
	check(err)
	require(info.Mode().IsRegular() && info.Sys().(*syscall.Stat_t).Uid == uint32(os.Geteuid()), "Expected a private Pinky database")
	check(f.Chmod(0600))
	dsn := url.URL{Scheme: "file", Path: path, RawQuery: url.Values{"mode": {"rw"}, "_pragma": {"busy_timeout(5000)", "foreign_keys(1)", "synchronous(FULL)"}, "_txlock": {"immediate"}}.Encode()}
	db, err := sql.Open("sqlite", dsn.String())
	check(err)
	db.SetMaxOpenConns(2)
	if _, err = db.Exec("PRAGMA journal_mode=WAL;" + schema); err != nil {
		db.Close()
		check(err)
	}
	s.db[name] = db
	return db
}

// Register before the first drain. An inotify event can precede the WAL
// commit. Crossing the writer lock covers old hosts which publish no hints.
func (s *Store) watch(db *sql.DB) {
	require(s.stop == nil, "Worker watch already active")
	file, changes, err := change.Watch(filepath.Join(s.dir, "jobs.sqlite"))
	check(err)
	ctx, cancel := context.WithCancel(context.Background())
	out := os.NewFile(4, "worker-changes")
	s.stop, s.watcher, s.hints = cancel, file, out
	go func() {
		defer out.Close()
		for change.Committed(ctx, db, changes) {
			if _, err := out.Write([]byte{1}); err != nil {
				return
			}
		}
	}()
}

type query interface {
	Query(string, ...any) (*sql.Rows, error)
	Exec(string, ...any) (sql.Result, error)
}
type stmt struct{ query }

func (d stmt) exec(q string, args ...any) bool {
	r, e := d.Exec(q, args...)
	check(e)
	n, e := r.RowsAffected()
	check(e)
	return n > 0
}
func (d stmt) rows(q string, args ...any) []obj {
	rows, err := d.Query(q, args...)
	check(err)
	defer rows.Close()
	columns, err := rows.Columns()
	check(err)
	out := []obj{}
	for rows.Next() {
		values := make([]any, len(columns))
		refs := make([]any, len(columns))
		for i := range values {
			refs[i] = &values[i]
		}
		check(rows.Scan(refs...))
		m := obj{}
		for i, k := range columns {
			m[k] = values[i]
		}
		out = append(out, m)
	}
	check(rows.Err())
	return out
}
func (d stmt) one(q string, args ...any) obj {
	rows := d.rows(q, args...)
	if len(rows) == 0 {
		return nil
	}
	return rows[0]
}
func (s *Store) Handle(c obj, canWatch bool) (result any, err error) {
	defer func() {
		if p := recover(); p != nil {
			if e, ok := p.(failure); ok {
				err = e.error
			} else {
				panic(p)
			}
		}
	}()
	name, op := text(c["store"]), text(c["op"])
	db := s.database(name)
	if name == "jobs" && op == "watch" {
		require(canWatch, "Only the application can drain jobs")
		s.watch(db)
		return nil, nil
	}
	// Statements that only need one snapshot avoid the writer lock.
	d := stmt{db}
	switch name + "." + op {
	case "jobs.result", "jobs.expired", "jobs.deliveries", "jobs.target", "jobs.pending", "jobs.review", "jobs.hasWork", "jobs.prompts", "jobs.earlier":
		return d.jobs(op, c), nil
	case "memory.settings", "memory.assistant":
		return d.memory(op, c), nil
	case "brain.pending", "brain.currentTool":
		return d.brain(op, c), nil
	}
	tx, e := db.Begin()
	check(e)
	defer tx.Rollback()
	d = stmt{tx}
	switch name {
	case "jobs":
		if op == "drain" {
			require(canWatch, "Only the application can drain jobs")
			result = s.drain(d, c)
		} else {
			result = d.jobs(op, c)
		}
	case "memory":
		result = d.memory(op, c)
	case "brain":
		result = d.brain(op, c)
	}
	check(tx.Commit())
	return result, nil
}
