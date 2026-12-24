// Command task-watch consumes committed project Task events on a private Unix socket.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	pb "palmagent/task-watch/internal/tasksv1"
)

func dial(path string) func(context.Context, string) (net.Conn, error) {
	return func(ctx context.Context, _ string) (net.Conn, error) {
		for name, kind := range map[string]os.FileMode{filepath.Dir(path): os.ModeDir, path: os.ModeSocket} {
			info, err := os.Lstat(name)
			if err != nil {
				return nil, err
			}
			if info.Mode().Type() != kind || info.Mode().Perm()&0077 != 0 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
				return nil, errors.New("expected private, owner-only Task socket and directory")
			}
		}
		return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", path)
	}
}

func watch(ctx context.Context, directory string, request *pb.Subscription, payload bool, output io.Writer) error {
	if directory == "" || request.TaskId == "" || request.AfterSeq < 0 {
		return errors.New("provide -dir and -task and a nonnegative -after cursor")
	}
	conn, err := grpc.NewClient("passthrough:///task-stream",
		grpc.WithTransportCredentials(insecure.NewCredentials()),
		grpc.WithContextDialer(dial(filepath.Join(directory, "tasks.sock"))))
	if err != nil {
		return err
	}
	defer conn.Close()
	stream, err := pb.NewTaskEventsClient(conn).Subscribe(ctx, request)
	if err != nil {
		return err
	}
	cursor := request.AfterSeq
	through := cursor
	enc := json.NewEncoder(output)
	for {
		batch, err := stream.Recv()
		if err == io.EOF {
			if request.Follow || cursor != through {
				return io.ErrUnexpectedEOF
			}
			return nil
		}
		if err != nil {
			return err
		}
		if len(batch.Events) == 0 || batch.Through < through {
			return errors.New("invalid committed event batch")
		}
		through = batch.Through
		for _, event := range batch.Events {
			if event.Seq != cursor+1 || event.Seq > through {
				return errors.New("invalid committed event sequence")
			}
			row := struct {
				Seq       int64  `json:"seq"`
				Kind      string `json:"kind"`
				Timestamp int64  `json:"timestampMs"`
				Size      int    `json:"bytes"`
				Payload   []byte `json:"payloadBase64,omitempty"`
			}{event.Seq, event.Kind, event.TimestampMs, len(event.PayloadJson), nil}
			if payload {
				row.Payload = event.PayloadJson
			}
			if err := enc.Encode(row); err != nil {
				return err
			}
			cursor = event.Seq
		}
	}
}

func main() {
	directory := flag.String("dir", "", "private socket directory")
	task := flag.String("task", "", "project Task ID")
	after := flag.Int64("after", 0, "last successfully consumed Task sequence")
	follow := flag.Bool("follow", false, "keep watching after replay")
	payload := flag.Bool("payload", false, "include sensitive payload bytes as base64")
	flag.Parse()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if !*follow {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
	}
	err := watch(ctx, *directory, &pb.Subscription{TaskId: *task, AfterSeq: *after, Follow: *follow}, *payload, os.Stdout)
	if err != nil && !errors.Is(ctx.Err(), context.Canceled) {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
