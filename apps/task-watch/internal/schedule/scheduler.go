package schedule

import (
	"bufio"
	"database/sql"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	_ "modernc.org/sqlite"
	"palmagent/task-watch/internal/change"
)

// RPCs are serialized by the retained application owner. A wake requests a
// fresh due selection on that same queue, never a launch from stale timer data.
type request struct {
	Op, Kind, Instance    string
	Now, Revision, Active int64
	Updating              bool
	Command               command
}
type status struct {
	Instance string `json:"instance"`
	Revision int64  `json:"revision"`
	Active   int64  `json:"activeScripts"`
	Agent    bool   `json:"agent"`
}
type feed struct {
	mu        sync.Mutex
	latest    status
	listeners map[chan status]bool
}

func (f *feed) publish(s status) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.latest == s && !s.Agent {
		return
	}
	f.latest = s
	for ch := range f.listeners {
		select {
		case <-ch:
		default:
		}
		ch <- s
	}
}
func (f *feed) send(client net.Conn) {
	defer client.Close()
	ch := make(chan status, 1)
	f.mu.Lock()
	f.listeners[ch] = true
	if f.latest.Instance != "" {
		ch <- f.latest
	}
	f.mu.Unlock()
	defer func() { f.mu.Lock(); delete(f.listeners, ch); f.mu.Unlock() }()
	gone := make(chan struct{})
	go func() { var b [1]byte; client.Read(b[:]); close(gone) }()
	for {
		select {
		case <-gone:
			return
		case s := <-ch:
			client.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if json.NewEncoder(client).Encode(s) != nil {
				return
			}
		}
	}
}

const enabled = " FROM routines WHERE enabled=1 AND preset!='manual' AND schedule!='' "

func deadline(ms sql.NullInt64, delayed bool) <-chan time.Time {
	if !ms.Valid {
		return nil
	}
	delay := time.Until(time.UnixMilli(ms.Int64))
	if delayed && delay < 0 {
		delay = time.Second
	}
	return time.After(delay)
}

// The inherited file description fences the writer even if the parent exits
// just after sending an admission. A replacement must acquire the same lease.
func checkLease(data string, lease *os.File) error {
	if lease == nil || !filepath.IsAbs(data) {
		return errors.New("missing application lease")
	}
	held, err := lease.Stat()
	if err != nil {
		return err
	}
	path, err := os.Lstat(filepath.Join(data, "application", "owner.lock"))
	if err != nil {
		return err
	}
	if !path.Mode().IsRegular() || path.Mode().Perm()&0077 != 0 || !os.SameFile(path, held) || held.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		return errors.New("invalid application lease")
	}
	return syscall.Flock(int(lease.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
}

func openService(file string) (*service, error) {
	uri := url.URL{Scheme: "file", Path: file, RawQuery: url.Values{"mode": {"rw"}, "_txlock": {"immediate"}, "_pragma": {"foreign_keys(1)", "busy_timeout(100)"}}.Encode()}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	// The web composition remains responsible for product schema changes.
	for _, q := range []string{"SELECT " + columns + " FROM routines LIMIT 0", "SELECT result_json,dispatch_json FROM routine_runs LIMIT 0"} {
		if _, err = db.Exec(q); err != nil {
			db.Close()
			return nil, err
		}
	}
	return &service{db: db}, nil
}

// Run shares the retained application lifetime. Only commands on its private
// pipe can mutate state. Socket subscribers receive coalesced status only.
func Run(file, data, socket string, lease *os.File) error {
	if err := checkLease(data, lease); err != nil {
		return err
	}
	policy, err := openService(file)
	if err != nil {
		return err
	}
	defer policy.db.Close()
	uri := url.URL{Scheme: "file", Path: file, RawQuery: "mode=ro&_pragma=busy_timeout(5000)"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return err
	}
	defer db.Close()
	if info, err := os.Lstat(socket); err == nil {
		if info.Mode()&os.ModeSocket == 0 {
			return errors.New("invalid scheduler endpoint")
		}
		if err = os.Remove(socket); err != nil {
			return err
		}
	}
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Net: "unix", Name: socket})
	if err != nil {
		return err
	}
	// A successor can take over the path after an unclean parent exit.
	listener.SetUnlinkOnClose(false)
	defer listener.Close()
	if err = os.Chmod(socket, 0600); err != nil {
		return err
	}
	clients := feed{listeners: map[chan status]bool{}}
	go func() {
		for {
			client, err := listener.Accept()
			if err != nil {
				return
			}
			go clients.send(client)
		}
	}()

	hosts, events, err := change.Directory(filepath.Join(data, "daemon", "hosts"), func(name string, _ uint32) (bool, bool) {
		return strings.HasPrefix(name, "routine-") && strings.HasSuffix(name, ".json"), false
	})
	if err != nil {
		return err
	}
	defer hosts.Close()
	commands := make(chan request)
	go func() {
		defer close(commands)
		input := bufio.NewReader(os.Stdin)
		for {
			var q request
			line, err := input.ReadBytes('\n')
			if err != nil || json.Unmarshal(line, &q) != nil {
				return
			}
			commands <- q
		}
	}()
	encoder := json.NewEncoder(os.Stdout)
	var script, agent, inspect <-chan time.Time
	var state status
	var scriptPending, agentPending bool
	for {
		select {
		case _, ok := <-events:
			if !ok {
				return errors.New("routine host watch lost")
			}
			if inspect == nil {
				inspect = time.After(40 * time.Millisecond)
			}
		case <-inspect:
			inspect = nil
			if state.Active > 0 {
				if err = encoder.Encode("inspect"); err != nil {
					return err
				}
			}
		case <-script:
			script = nil
			scriptPending = true
			if err = encoder.Encode("script"); err != nil {
				return err
			}
		case <-agent:
			agent = nil
			agentPending = true
			state.Agent = true
			clients.publish(state)
		case q, ok := <-commands:
			if !ok {
				return nil
			}
			var result any
			switch q.Op {
			case "policy":
				result = policy.apply(q.Command, q.Now, q.Updating)
			case "arm":
				if q.Active != int64(len(policy.pending)) || q.Revision != int64(policy.revision) {
					return errors.New("routine state receipt mismatch")
				}
				result = struct{}{}
				var scripts, agents sql.NullInt64
				if err = db.QueryRow("SELECT min(CASE WHEN kind='script' THEN next_run_at END),min(CASE WHEN kind='agent' THEN next_run_at END)"+enabled).Scan(&scripts, &agents); err != nil {
					return err
				}
				var dispatch bool
				if err = db.QueryRow("SELECT EXISTS(SELECT 1 FROM routine_runs WHERE dispatch_json IS NOT NULL)").Scan(&dispatch); err != nil {
					return err
				}
				if dispatch {
					agents = sql.NullInt64{Int64: time.Now().Add(2 * time.Second).UnixMilli(), Valid: true}
				}
				script = deadline(scripts, scriptPending)
				agent = deadline(agents, agentPending)
				scriptPending = scripts.Valid && scripts.Int64 <= time.Now().UnixMilli()
				agentPending = agents.Valid && agents.Int64 <= time.Now().UnixMilli()
				if q.Active > 0 && (state.Instance == "" || state.Active < q.Active || q.Kind == "inspect") {
					inspect = time.After(60 * time.Millisecond)
				} else if q.Kind == "retry" && inspect == nil {
					inspect = time.After(time.Second)
				}
				state = status{Instance: q.Instance, Revision: q.Revision, Active: q.Active}
				clients.publish(state)
			default:
				return errors.New("unknown scheduler request")
			}
			if err = encoder.Encode(result); err != nil {
				return err
			}
		}
	}
}
