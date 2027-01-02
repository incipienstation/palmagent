package owner

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"palmagent/task-watch/internal/login"
	"path/filepath"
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
	gateway := &gateway{owner: o, hub: o.hub, db: reader, file: file, dir: directory, identity: identity,
		prepared: prepareReads(reader), usage: usageCache{gate: make(chan struct{}, 1)}}
	gateway.readTasks(mux)
	mux.HandleFunc("POST /v1/github/identify", login.Identify)
	mux.HandleFunc("/v1/gateway", gateway.control)
	pulls := &pullMonitor{g: gateway, client: &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, due: map[string]time.Time{}}
	mux.Handle("POST /v1/pulls", pulls)
	mux.HandleFunc("GET /v1/reminders/due", gateway.waitForReminder)
	mux.HandleFunc("/v1/metadata", gateway.meta.serve)
	ctx, stop := context.WithCancel(context.Background())
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192, BaseContext: func(net.Listener) context.Context { return ctx }}
	go func() {
		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			stop()
			os.Stdin.Close()
		}
	}()
	return func() {
		stop()
		server.Close()
		gateway.close()
		gateway.prepared.close()
		reader.Close()
	}, nil
}
