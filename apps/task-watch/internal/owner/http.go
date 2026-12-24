package owner

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

func (o *Owner) Listen(file, directory string) (func(), error) {
	info, err := os.Lstat(directory)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() || info.Mode().Perm()&0077 != 0 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		return nil, errors.New("expected private owner-only directory")
	}
	stat, err := os.Stat(file)
	if err != nil {
		return nil, err
	}
	identity := fmt.Sprintf("%d:%d", stat.Sys().(*syscall.Stat_t).Dev, stat.Sys().(*syscall.Stat_t).Ino)
	reader, err := database(file, true)
	if err != nil {
		return nil, err
	}
	path := filepath.Join(directory, "api.sock")
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: path, Net: "unix"})
	if err != nil {
		reader.Close()
		return nil, err
	}
	if err = os.Chmod(path, 0600); err != nil {
		reader.Close()
		listener.Close()
		return nil, err
	}
	mux := http.NewServeMux()
	readTasks(reader, mux)
	mux.HandleFunc("GET /v1/history", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		task := q.Get("task")
		after, err := strconv.ParseInt(q.Get("after"), 10, 64)
		if r.Method != "GET" || task == "" || err != nil || after < 0 || identity != q.Get("database") {
			http.Error(w, "invalid history request", 400)
			return
		}
		// Subscribe before the snapshot. Concurrent commits can be redundant, never lost.
		changes, cancel := o.hub.Subscribe(task)
		defer cancel()
		var through int64
		err = reader.QueryRowContext(r.Context(), `SELECT coalesce((SELECT max(seq) FROM events WHERE task_id=?1),0)
  FROM tasks WHERE id=?1 AND origin IS NULL`, task).Scan(&through)
		if err != nil || through < after {
			http.Error(w, "history unavailable", 503)
			return
		}
		controller := http.NewResponseController(w)
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		send := func(cursor int64) error {
			if err := controller.SetWriteDeadline(time.Now().Add(5 * time.Second)); err != nil {
				return err
			}
			if _, err := fmt.Fprintf(w, "data: %d\n\n", cursor); err != nil {
				return err
			}
			if err := controller.Flush(); err != nil {
				return err
			}
			return controller.SetWriteDeadline(time.Time{})
		}
		if send(through) == nil {
			follow(r.Context(), changes, through, send)
		}
	})
	ctx, stop := context.WithCancel(context.Background())
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192, BaseContext: func(net.Listener) context.Context { return ctx }}
	go func() {
		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			stop()
			os.Stdin.Close()
		}
	}()
	return func() { stop(); server.Close(); reader.Close() }, nil
}
