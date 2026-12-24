// Command palmagent-api serves private Task history invalidations to the HTTP gateway.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"palmagent/task-watch/internal/local"
	pb "palmagent/task-watch/internal/tasksv1"
)

func history(client pb.TaskEventsClient) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		after, err := strconv.ParseInt(q.Get("after"), 10, 64)
		task, database := q.Get("task"), q.Get("database")
		if r.Method != http.MethodGet || task == "" || database == "" || err != nil || after < 0 {
			http.Error(w, "invalid subscription", http.StatusBadRequest)
			return
		}

		ctx, cancel := context.WithCancel(r.Context())
		defer cancel()
		// Bound time to the first committed head and every subsequent heartbeat.
		watchdog := time.AfterFunc(12*time.Second, cancel)
		defer watchdog.Stop()
		stream, err := client.WatchHistory(ctx, &pb.HistoryRequest{TaskId: task, AfterSeq: after, DatabaseId: database})
		if err != nil {
			http.Error(w, "history unavailable", http.StatusServiceUnavailable)
			return
		}
		controller := http.NewResponseController(w)
		first := true
		for {
			cursor, err := stream.Recv()
			if err != nil || cursor.Through < after {
				if first {
					http.Error(w, "history unavailable", http.StatusServiceUnavailable)
				}
				return
			}
			watchdog.Reset(12 * time.Second)
			if first {
				w.Header().Set("Content-Type", "text/event-stream")
				w.Header().Set("Cache-Control", "no-store")
				first = false
			}
			if controller.SetWriteDeadline(time.Now().Add(5*time.Second)) != nil {
				return
			}
			// Repeated cursors are heartbeats. No provider payload crosses this endpoint.
			if _, err := fmt.Fprintf(w, "data: %d\n\n", cursor.Through); err != nil || controller.Flush() != nil {
				return
			}
			after = cursor.Through
		}
	}
}

func serve(ctx context.Context, directory string) error {
	if err := local.Check(directory, os.ModeDir); err != nil {
		return err
	}
	conn, err := local.Connect(directory)
	if err != nil {
		return err
	}
	defer conn.Close()
	path := filepath.Join(directory, "api.sock")
	listener, err := net.ListenUnix("unix", &net.UnixAddr{Name: path, Net: "unix"})
	if err != nil {
		return err
	}
	defer listener.Close()
	if err := os.Chmod(path, 0600); err != nil {
		return err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/history", history(pb.NewTaskEventsClient(conn)))
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192,
		BaseContext: func(net.Listener) context.Context { return ctx }}
	stop := context.AfterFunc(ctx, func() { server.Close() })
	defer stop()
	err = server.Serve(listener)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

func main() {
	directory := flag.String("dir", "", "private socket directory")
	flag.Parse()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := serve(ctx, *directory); err != nil {
		log.Fatal(err)
	}
}
