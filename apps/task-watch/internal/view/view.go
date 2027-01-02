// Package view serves only the PWA over the API owner's private socket.
package view

import (
	"errors"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path"
	"regexp"
	"strings"
	"time"
)

var assetName = regexp.MustCompile("^assets/[a-zA-Z0-9_.-]+$")

func files(root, previous *os.Root) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "" {
			name = "index.html"
		}
		if r.Method != "GET" || root == nil || strings.HasPrefix(name, "api/") || !fs.ValidPath(strings.TrimSuffix(name, "/")) || strings.ContainsAny(name, "\\\x00") {
			http.NotFound(w, r)
			return
		}
		asset := strings.HasPrefix(name, "assets/")
		if strings.HasSuffix(name, "/") {
			name += "index.html"
		}
		file, err := root.Open(name)
		if err == nil {
			if st, e := file.Stat(); e == nil && st.IsDir() {
				file.Close()
				name = path.Join(name, "index.html")
				file, err = root.Open(name)
			}
		}
		if errors.Is(err, fs.ErrNotExist) && previous != nil && assetName.MatchString(name) {
			if st, e := previous.Lstat(name); e == nil && st.Mode().IsRegular() {
				file, err = previous.Open(name)
			}
		}
		if errors.Is(err, fs.ErrNotExist) {
			name = "index.html"
			asset = false
			file, err = root.Open(name)
		}
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		st, err := file.Stat()
		if err != nil || !st.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if asset {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		http.ServeContent(w, r, name, st.ModTime(), file)
	}
}

// A JSON readiness frame and EOF on the inherited IPC descriptor keep
// view generation, restart and parent-loss behavior identical across hosts.
func Run(socket, directory, retained string) error {
	lease := os.NewFile(3, "view-parent")
	if lease == nil {
		return errors.New("missing view lease")
	}
	defer lease.Close()
	root, err := os.OpenRoot(directory)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if root != nil {
		defer root.Close()
	}
	var previous *os.Root
	if retained != "" {
		previous, _ = os.OpenRoot(retained)
		if previous != nil {
			defer previous.Close()
		}
	}
	listener, err := net.Listen("unix", socket)
	if err != nil {
		return err
	}
	defer listener.Close()
	if err = os.Chmod(socket, 0600); err != nil {
		return err
	}
	if _, err = io.WriteString(lease, "{\"ready\":1}\n"); err != nil {
		return err
	}
	server := &http.Server{Handler: files(root, previous), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 10 * time.Second}
	go func() { io.Copy(io.Discard, lease); server.Close() }()
	if err = server.Serve(listener); errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
