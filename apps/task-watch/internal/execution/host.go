package execution

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	process "os/exec"
	"os/signal"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/google/uuid"
	"palmagent/task-watch/internal/control"
)

const localNotifications = ^uintptr(0)

type host struct {
	*Journal
	id, task, agent, home, session, identity, ready string
}

// Only journal writes may retry. A provider write is issued once after a
// committed claim, and a lost adapter leaves its receipt uncertain.
func (h *host) apply(r request) (any, error) {
	r.ID = h.id
	started := time.Now()
	retries := 0
	until := started.Add(time.Minute)
	for delay := 10 * time.Millisecond; ; delay = min(500*time.Millisecond, delay*2) {
		result := h.execute(r)
		if result.OK {
			if retries > 0 {
				json.NewEncoder(os.Stderr).Encode(map[string]any{"event": "execution_store_recovered", "operation": r.Op, "retries": retries, "elapsedMs": time.Since(started).Milliseconds()})
			}
			return result.Value, nil
		}
		if result.Code != "SQLITE_BUSY" || time.Now().After(until) {
			return nil, errors.New("execution journal operation failed: " + r.Op)
		}
		if retries == 0 {
			json.NewEncoder(os.Stderr).Encode(map[string]any{"event": "execution_store_busy", "operation": r.Op})
		}
		retries++
		time.Sleep(delay)
	}
}
func processIdentity() (string, error) {
	stat, err := os.ReadFile("/proc/self/stat")
	if err != nil {
		return "", err
	}
	boot, err := os.ReadFile("/proc/sys/kernel/random/boot_id")
	if err != nil {
		return "", err
	}
	fields := strings.Fields(string(stat[strings.LastIndexByte(string(stat), ')')+1:]))
	if len(fields) < 20 {
		return "", errors.New("missing process identity")
	}
	return strings.TrimSpace(string(boot)) + ":" + fields[19], nil
}
func (h *host) reportReady() error {
	if h.ready == "" {
		return nil
	}
	f, err := os.CreateTemp(filepath.Dir(h.ready), ".ready-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(map[string]any{"pid": os.Getpid(), "start": h.identity, "readyAt": time.Now().UnixMilli()})
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), h.ready)
}
func (h *host) claim(d descriptor) (bool, error) {
	var protocol int
	var node, release, body string
	if err := h.db.QueryRow("SELECT protocol,taskId,node,release,args FROM executions WHERE id=?", h.id).Scan(&protocol, &h.task, &node, &release, &body); err != nil {
		return false, err
	}
	if protocol != 1 || d.Node != node || d.Release != release {
		return false, errors.New("execution launch identity mismatch")
	}
	var args struct {
		Agent, ProviderHome, ResumeID, Prompt string
		Images                                []json.RawMessage
	}
	if err := json.Unmarshal([]byte(body), &args); err != nil {
		return false, errors.New("invalid execution input")
	}
	h.agent, h.home, h.session = args.Agent, args.ProviderHome, args.ResumeID
	r := request{Op: "claim", PID: int64(os.Getpid()), Identity: h.identity}
	if len(args.Images) > 0 || len(args.Prompt) > 65536 {
		var input map[string]json.RawMessage
		if err := json.Unmarshal([]byte(body), &input); err != nil {
			return false, err
		}
		delete(input, "images")
		input["prompt"] = json.RawMessage{34, 34}
		compact := encode(input)
		r.Compact = &compact
	}
	result, err := h.apply(r)
	return result == true, err
}

type adapterFrame struct {
	Kind, Command, Result string
	Event                 json.RawMessage
	Pinky                 map[string]any
	Lost                  bool
}
type eventID struct{ TaskID, SessionID, Kind string }

func (h *host) persist(meta eventID, rows []string) error {
	if meta.TaskID != h.task {
		return errors.New("wrong provider task")
	}
	var key bytes.Buffer
	enc := json.NewEncoder(&key)
	enc.SetEscapeHTML(false)
	if err := enc.Encode([]string{h.agent, h.home, meta.SessionID}); err != nil {
		return err
	}
	ownerKey := fmt.Sprintf("%x", sha256.Sum256(bytes.TrimSuffix(key.Bytes(), []byte{10})))
	changed, err := h.apply(request{Op: "provider", TaskID: h.task, Session: meta.SessionID, Expected: h.session, OwnerKey: ownerKey, Events: rows})
	if err != nil {
		return err
	}
	if changed == true {
		return errors.New("provider identity changed")
	}
	if h.session == "" {
		h.session = meta.SessionID
	}
	return nil
}
func scanProvider(ctx context.Context, in io.Reader, frames chan<- adapterFrame) {
	defer close(frames)
	reader := bufio.NewScanner(in)
	reader.Buffer(make([]byte, 65536), 64<<20)
	for reader.Scan() {
		var f adapterFrame
		if json.Unmarshal(reader.Bytes(), &f) != nil {
			return
		}
		select {
		case <-ctx.Done():
			return
		case frames <- f:
		}
	}
}

// Start immediately, then consume only text already waiting behind a commit.
// Non-text, receipt and session boundaries always seal a batch.
func (h *host) runAdapter(ctx context.Context, frames <-chan adapterFrame, commands io.Writer, replies io.Writer) (bool, error) {
	var pending []string
	var saved *adapterFrame
	var ready, sending bool
	for {
		if ready && !sending && len(pending) > 0 {
			if err := json.NewEncoder(commands).Encode(pending[0]); err != nil {
				return true, err
			}
			sending = true
		}
		var f adapterFrame
		if saved != nil {
			f = *saved
			saved = nil
		} else {
			select {
			case <-ctx.Done():
				return true, ctx.Err()
			case <-h.signals.stopped:
				return true, errors.New("execution watch disconnected")
			case <-h.signals.pending:
				if ready {
					ids, err := h.apply(request{Op: "pending"})
					if err != nil {
						return true, err
					}
					pending = append(pending, ids.([]string)...)
				}
				continue
			case next, ok := <-frames:
				if !ok {
					return true, errors.New("provider adapter disconnected")
				}
				f = next
			}
		}
		switch f.Kind {
		case "ready":
			if ready {
				return true, errors.New("duplicate readiness")
			}
			if err := h.reportReady(); err != nil {
				return true, err
			}
			ready = true
			h.signals.notify()
		case "event":
			var meta eventID
			if json.Unmarshal(f.Event, &meta) != nil {
				return true, errors.New("invalid provider event")
			}
			rows := []string{string(f.Event)}
		more:
			for meta.Kind == "assistant_text" && len(rows) < 64 {
				select {
				case next, ok := <-frames:
					if !ok {
						break more
					}
					var other eventID
					if next.Kind != "event" || json.Unmarshal(next.Event, &other) != nil || other != meta {
						saved = &next
						break more
					}
					rows = append(rows, string(next.Event))
				default:
					break more
				}
			}
			if err := h.persist(meta, rows); err != nil {
				return true, err
			}
		case "receipt":
			if !sending || f.Command != pending[0] {
				return true, errors.New("unexpected execution receipt")
			}
			if _, err := h.apply(request{Op: "settle", CommandID: f.Command, Result: f.Result}); err != nil {
				return true, err
			}
			pending = pending[1:]
			sending = false
		case "assistant":
			val, err := h.apply(request{Op: "assistant", Pinky: f.Pinky})
			data := []byte(encode(map[string]any{"ok": err == nil, "value": val}))
			if err := binary.Write(replies, binary.BigEndian, uint32(len(data))); err != nil {
				return true, err
			}
			if _, err := replies.Write(data); err != nil {
				return true, err
			}
		case "exit":
			return f.Lost, nil
		default:
			return true, errors.New("invalid provider frame")
		}
	}
}

func (h *host) provider(ctx context.Context, d descriptor) (bool, error) {
	events, output, err := os.Pipe()
	if err != nil {
		return true, err
	}
	defer events.Close()
	defer output.Close()
	input, replies, err := os.Pipe()
	if err != nil {
		return true, err
	}
	defer input.Close()
	defer replies.Close()
	adapter := process.Command(d.Node, filepath.Join(d.Release, "provider.js"), d.Directory, h.id)
	adapter.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL, Setpgid: true}
	adapter.Stderr = os.Stderr
	adapter.ExtraFiles = []*os.File{output, input}
	commands, err := adapter.StdinPipe()
	if err != nil {
		return true, err
	}
	defer commands.Close()
	if err = adapter.Start(); err != nil {
		return true, errors.New("unable to start provider adapter")
	}
	output.Close()
	input.Close()
	frames := make(chan adapterFrame, 64)
	readerCtx, stop := context.WithCancel(ctx)
	defer stop()
	go scanProvider(readerCtx, events, frames)
	lost, err := h.runAdapter(ctx, frames, commands, replies)
	commands.Close()
	done := make(chan error, 1)
	go func() { done <- adapter.Wait() }()
	if err != nil {
		adapter.Process.Signal(syscall.SIGTERM)
	}
	select {
	case exit := <-done:
		if exit != nil {
			lost = true
		}
	case <-time.After(4 * time.Second):
		syscall.Kill(-adapter.Process.Pid, syscall.SIGKILL)
		<-done
		lost = true
	}
	return lost, err
}

var stagedInput = regexp.MustCompile("^[0-9a-f]{64}([.][0-9a-f-]{36}[.]tmp)?$")

func (h *host) cleanup() {
	dir := filepath.Join(h.directory, h.id+".files")
	if control.Check(dir, os.ModeDir) != nil {
		return
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, e := range entries {
		if stagedInput.MatchString(e.Name()) && !e.IsDir() {
			os.Remove(filepath.Join(dir, e.Name()))
		}
	}
	os.Remove(dir)
}
func (h *host) admit() error {
	limit, _ := strconv.ParseInt(os.Getenv("PALMAGENT_EXECUTION_CONCURRENCY"), 10, 64)
	if limit < 1 {
		limit = 8
	}
	result, err := h.apply(request{Op: "launches", Limit: limit})
	if err != nil {
		return err
	}
	for _, id := range result.(map[string]any)["ready"].([]string) {
		// The reservation remains durable if the daemon is being replaced.
		control.Control(os.Getenv("PALMAGENT_DAEMON_DATA"), map[string]string{"action": "launch", "kind": "execution", "id": id}, 4*time.Second)
	}
	return nil
}

func Host(dir, id string) error {
	if len(id) != 36 || uuid.Validate(id) != nil || !filepath.IsAbs(dir) {
		return errors.New("invalid execution identity")
	}
	path := filepath.Join(dir, id+".json")
	if err := control.Check(path, 0); err != nil {
		return err
	}
	body, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var d descriptor
	if json.Unmarshal(body, &d) != nil || d.Protocol != 1 || d.Directory != dir || d.ID != id || !filepath.IsAbs(d.Release) || !filepath.IsAbs(d.Node) {
		return errors.New("invalid execution descriptor")
	}
	cwd, err := os.Getwd()
	if err != nil || cwd != d.Release {
		return errors.New("unexpected execution release")
	}
	identity, err := processIdentity()
	if err != nil {
		return err
	}
	journal, err := Open(dir, id, localNotifications)
	if err != nil {
		return err
	}
	defer journal.Close()
	h := &host{Journal: journal, id: id, identity: identity, ready: os.Getenv("PALMAGENT_HOST_READY")}
	os.Unsetenv("PALMAGENT_HOST_READY")
	claimed, err := h.claim(d)
	if err != nil || !claimed {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()
	if _, err = h.apply(request{Op: "events", Events: []string{status(h.task, map[string]string{"subtype": "execution_started"})}}); err != nil {
		return err
	}
	lost, adapterErr := h.provider(ctx, d)
	if _, err = h.apply(request{Op: "finish", Lost: lost}); err != nil {
		return err
	}
	h.cleanup()
	if err := h.admit(); err != nil {
		return err
	}
	if adapterErr != nil {
		return adapterErr
	}
	if lost {
		return errors.New("provider exited without confirmation")
	}
	return nil
}
