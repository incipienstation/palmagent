// Package local connects to the installation owner's private Task reader.
package local

import (
	"context"
	"net"
	"os"
	"palmagent/task-watch/internal/control"
	"path/filepath"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
)

var Check = control.Check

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
