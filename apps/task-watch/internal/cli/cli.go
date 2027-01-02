// Package cli owns the packaged command entry. Only commands whose effects
// require the compatibility adapters load Node. The pinned release entry must
// never resolve back to another installed version.
package cli

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/google/uuid"
	"palmagent/task-watch/internal/control"
)

type contract struct {
	Version, StateDirName, Help string
	Agents                      json.RawMessage
}

func option(args []string, name string) string {
	value := ""
	for i, k := range args {
		if k == name && i+1 < len(args) && !strings.HasPrefix(args[i+1], "--") {
			value = args[i+1]
		}
		if v, ok := strings.CutPrefix(k, name+"="); ok {
			value = v
		}
	}
	return value
}
func dataDir(name string, args []string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	path := option(args, "--data-dir")
	if path == "" {
		path = os.Getenv("DISPATCHER_DATA_DIR")
	}
	if path == "" {
		base := os.Getenv("XDG_STATE_HOME")
		if base == "" {
			base = filepath.Join(home, ".local", "state")
		}
		path = filepath.Join(base, name)
	}
	if path == "~" || strings.HasPrefix(path, "~/") {
		path = filepath.Join(home, path[1:])
	}
	return filepath.Abs(path)
}
func installed(dir string) map[string]string {
	b, err := os.ReadFile(filepath.Join(dir, "install.env"))
	if err != nil {
		return nil
	}
	out := map[string]string{}
	for _, line := range strings.Split(string(b), "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if ok && strings.TrimSpace(v) != "" {
			out[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	if out["DOMAIN"] == "" {
		return nil
	}
	return out
}
func delegate(dir, node string, args []string) error {
	if !filepath.IsAbs(node) || !filepath.IsAbs(dir) {
		return errors.New("invalid retained CLI path")
	}
	os.Unsetenv("PALMAGENT_CLI_FORWARDED")
	return syscall.Exec(node, append([]string{node, filepath.Join(dir, "cli.js")}, args...), os.Environ())
}
func forward(dir, node, platform string, args []string) error {
	if !filepath.IsAbs(dir) || !filepath.IsAbs(node) {
		return errors.New("invalid installed CLI path")
	}
	raw, err := os.ReadFile(filepath.Join(dir, "daemon", "manifest.json"))
	if errors.Is(err, os.ErrNotExist) {
		return delegate(dir, node, args)
	}
	var manifest struct {
		CLI          int
		APIArtifacts map[string]string
	}
	if err != nil || json.Unmarshal(raw, &manifest) != nil {
		return errors.New("invalid retained CLI manifest")
	}
	if manifest.CLI == 0 {
		return delegate(dir, node, args)
	}
	path := filepath.Join(dir, "daemon", platform, "palmagent-api")
	content, err := os.ReadFile(path)
	if manifest.CLI != 1 || err != nil || fmt.Sprintf("%x", sha256.Sum256(content)) != manifest.APIArtifacts[platform] {
		return errors.New("retained CLI artifact integrity mismatch")
	}
	return syscall.Exec(path, append([]string{path, "cli", "release", node}, args...), os.Environ())
}

var productVersion = regexp.MustCompile("^((0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*))(-(alpha|beta|rc)[.](0|[1-9][0-9]*))?$")

func compatibility(c contract, plugin string) (int, error) {
	if plugin == "" {
		fmt.Printf("{\"version\":%q,\"agents\":%s}\n", c.Version, c.Agents)
		return 0, nil
	}
	a, b := productVersion.FindStringSubmatch(c.Version), productVersion.FindStringSubmatch(plugin)
	if a == nil || b == nil {
		return 1, fmt.Errorf("unsupported Palmagent version: %s", plugin)
	}
	fmt.Printf("CLI %s / plugin %s: ", c.Version, plugin)
	if a[1] == b[1] {
		fmt.Println("compatible")
		return 0, nil
	}
	fmt.Println("incompatible (different x.x.x); install a matching plugin release")
	return 1, nil
}
func Run(mode, node string, args []string) (int, error) {
	exe, err := os.Executable()
	if err != nil || mode != "auto" && mode != "release" {
		return 1, errors.New("invalid CLI entry")
	}
	platform := filepath.Base(filepath.Dir(exe))
	dir := filepath.Dir(filepath.Dir(filepath.Dir(exe)))
	b, err := os.ReadFile(filepath.Join(dir, "cli-contract.json"))
	var c contract
	if err != nil || json.Unmarshal(b, &c) != nil || c.Version == "" || c.StateDirName == "" {
		return 1, errors.New("missing CLI contract")
	}
	for i, arg := range args {
		if arg == "--data-dir=" || arg == "--data-dir" && (i+1 == len(args) || args[i+1] == "" || strings.HasPrefix(args[i+1], "--")) {
			return 1, errors.New("missing --data-dir path")
		}
	}
	data, err := dataDir(c.StateDirName, args)
	if err != nil {
		return 1, err
	}
	cfg := installed(data)
	if mode == "auto" && cfg["PKG_DIR"] != "" && cfg["EXECUTION_NODE"] != "" && cfg["PKG_DIR"] != dir {
		return 1, forward(cfg["PKG_DIR"], cfg["EXECUTION_NODE"], platform, args)
	}
	if len(args) == 0 || len(args) == 1 && (args[0] == "--help" || args[0] == "-h") {
		fmt.Println(c.Help)
		return 0, nil
	}
	if len(args) == 1 && (args[0] == "--version" || args[0] == "-v") {
		fmt.Println(c.Version)
		return 0, nil
	}
	if args[0] == "compatibility" {
		plugin := option(args, "--plugin-version")
		if len(args) == 1 || len(args) == 3 && args[1] == "--plugin-version" && plugin != "" || len(args) == 2 && strings.HasPrefix(args[1], "--plugin-version=") {
			return compatibility(c, plugin)
		}
	}
	// View control also works for a running local installation without
	// install.env. A malformed file still goes to the schema adapter.
	_, configErr := os.Stat(filepath.Join(data, "install.env"))
	if cfg != nil || (args[0] == "view" && errors.Is(configErr, os.ErrNotExist)) {
		if handled, err := controlCommand(data, cfg, args); handled {
			return 0, err
		}
	}
	return 1, delegate(dir, node, args)
}
func controlCommand(dir string, cfg map[string]string, args []string) (bool, error) {
	// Only consume exact shapes. Unknown or validation-heavy forms use the
	// release's schema adapter before any operation can be attempted.
	positional := []string{}
	after := ""
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--data-dir" || arg == "--after" {
			i++
			if i == len(args) || strings.HasPrefix(args[i], "-") {
				return false, nil
			}
			if arg == "--after" {
				after = args[i]
			}
		} else if strings.HasPrefix(arg, "--data-dir=") && arg != "--data-dir=" {
			continue
		} else if strings.HasPrefix(arg, "-") {
			return false, nil
		} else {
			positional = append(positional, arg)
		}
	}
	if len(positional) < 2 || len(positional) > 3 {
		return false, nil
	}
	kind, action := positional[0], positional[1]
	id := ""
	if len(positional) == 3 {
		id = positional[2]
		if id == "" || id == "." || id == ".." {
			return false, nil
		}
	}
	if after != "" && (kind != "daemon" || action != "hosts") {
		return false, nil
	}
	if kind == "daemon" && id == "" && cfg["SUPERVISOR"] == "palmagentd" && slices.Contains([]string{"status", "restart", "hosts"}, action) {
		request := map[string]string{"action": "status"}
		if action == "restart" {
			request["action"] = "replace"
		}
		if action == "hosts" {
			status, err := control.Control(dir, request, 40*time.Second)
			if err != nil {
				return true, err
			}
			var result map[string]any
			if json.Unmarshal(status, &result) != nil || result["inventory"] == nil {
				return true, errors.New("This daemon does not support host inventory; update the runtime first")
			}
			request["action"] = "list"
			if after != "" {
				request["after"] = after
			}
		}
		result, err := control.Control(dir, request, 40*time.Second)
		if err == nil {
			fmt.Println(string(result))
		}
		return true, err
	}
	method, path, body := "GET", "", ""
	limit := int64(2000000)
	switch kind {
	case "view":
		if id != "" || (action != "status" && action != "restart") {
			return false, nil
		}
		path = "/view"
		limit = 16384
		if action == "restart" {
			method, path = "POST", "/view/restart"
		}
	case "terminal":
		path = "/terminals"
		limit = 1000000
		if action == "terminate" && len(id) == 36 && uuid.Validate(id) == nil {
			path += "/" + id + "/terminate"
			method, body = "POST", "{}"
		} else if action != "list" || id != "" {
			return false, nil
		}
	case "routine":
		if action == "spaces" && id == "" {
			path = "/routine-spaces"
		} else if action == "list" && id == "" {
			path = "/routines"
		} else if len(id) == 36 && uuid.Validate(id) == nil {
			path = "/routines/" + id
			switch action {
			case "get":
			case "enable", "disable":
				method = "PATCH"
				body = fmt.Sprintf("{\"enabled\":%t}", action == "enable")
			case "run", "stop":
				method = "POST"
				path += "/" + action
			case "runs":
				path += "/runs"
			case "delete":
				method = "DELETE"
			default:
				return false, nil
			}
		} else {
			return false, nil
		}
	default:
		return false, nil
	}
	if cfg["DISPATCHER_DB"] != "" {
		dir = filepath.Dir(cfg["DISPATCHER_DB"])
	}
	return true, session(filepath.Join(dir, "session-control.sock"), method, path, body, limit, kind == "view")
}
func session(socket, method, path, body string, limit int64, view bool) error {
	if err := control.Check(socket, os.ModeSocket); err != nil {
		return err
	}
	t := &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", socket)
	}}
	defer t.CloseIdleConnections()
	client := http.Client{Transport: t, Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	req, err := http.NewRequest(method, "http://localhost"+path, strings.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || int64(len(b)) > limit || !json.Valid(b) {
		return errors.New("invalid control response")
	}
	var status struct {
		Error    string
		Protocol int
	}
	json.Unmarshal(b, &status)
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		if view && res.StatusCode == 404 {
			return errors.New("This runtime does not support separate view hosting; update it first")
		}
		if status.Error != "" {
			return errors.New(status.Error)
		}
		return errors.New("control request failed")
	}
	var out bytes.Buffer
	if view {
		if status.Protocol != 1 {
			return errors.New("Unsupported view control protocol")
		}
		json.Compact(&out, b)
	} else {
		json.Indent(&out, b, "", "  ")
	}
	fmt.Println(out.String())
	return nil
}
