// Package local connects to the installation owner's private Task reader.
package local

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
)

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

func Connect(directory string) (*grpc.ClientConn, error) {
	path := filepath.Join(directory, "tasks.sock")
	return grpc.NewClient("passthrough:///task-stream",
		grpc.WithTransportCredentials(insecure.NewCredentials()),
		grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) {
			if err := Check(directory, os.ModeDir); err != nil {
				return nil, err
			}
			if err := Check(path, os.ModeSocket); err != nil {
				return nil, err
			}
			return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", path)
		}))
}
