// Package control speaks to private local control sockets without the Task reader client.
package control

import (
	"bufio"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

func RuntimeDirectory(data string) (string, error) {
	dir, err := filepath.EvalSymlinks(data)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256([]byte(dir))
	path := fmt.Sprintf("/tmp/palmagentd-%d-%x", os.Getuid(), digest[:10])
	return path, Check(path, os.ModeDir)
}

// Do not replay a control request when its acknowledgement was lost.
func Control(data string, request any, timeout time.Duration) (json.RawMessage, error) {
	dir, err := RuntimeDirectory(data)
	if err != nil {
		return nil, err
	}
	socket := filepath.Join(dir, "control.sock")
	if err := Check(socket, os.ModeSocket); err != nil {
		return nil, err
	}
	conn, err := net.DialTimeout("unix", socket, timeout)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(timeout))
	if err = json.NewEncoder(conn).Encode(map[string]any{"protocol": 1, "request": request}); err != nil {
		return nil, err
	}
	var reply struct {
		Protocol int
		OK       bool
		Result   json.RawMessage
	}
	if json.NewDecoder(bufio.NewReader(io.LimitReader(conn, 65536))).Decode(&reply) != nil || reply.Protocol != 1 || !reply.OK {
		return nil, errors.New("unconfirmed daemon response")
	}
	return reply.Result, nil
}

func Check(name string, kind os.FileMode) error {
	info, err := os.Lstat(name)
	if err != nil {
		return err
	}
	if info.Mode().Type() != kind || info.Mode().Perm()&0077 != 0 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		return errors.New("expected private, owner-only Task socket and directory")
	}
	return nil
}
