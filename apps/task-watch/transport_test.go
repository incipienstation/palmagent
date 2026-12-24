package main

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"path/filepath"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	pb "palmagent/task-watch/internal/tasksv1"
)

// Hold language, event content, page size and socket transport constant.
// No SQLite, scheduling, rendering or provider time enters this comparison.
type replay struct {
	pb.UnimplementedTaskEventsServer
	pages []*pb.EventBatch
}

func (r replay) Subscribe(_ *pb.Subscription, stream grpc.ServerStreamingServer[pb.EventBatch]) error {
	for _, page := range r.pages {
		if err := stream.Send(page); err != nil {
			return err
		}
	}
	return nil
}

func BenchmarkReplay(b *testing.B) {
	const count = 4096
	fixture := replay{}
	for i := 0; i < count; i++ {
		if i%128 == 0 {
			fixture.pages = append(fixture.pages, &pb.EventBatch{Through: count})
		}
		page := fixture.pages[i/128]
		page.Events = append(page.Events, &pb.CommittedEvent{
			Seq: int64(i + 1), TimestampMs: 1700000000000 + int64(i),
			Kind: "assistant_text", PayloadJson: []byte(`{"text":"streaming delta","messageId":"turn"}`),
		})
	}
	for _, mode := range []string{"grpc", "ndjson"} {
		b.Run(mode, func(b *testing.B) {
			path := filepath.Join(b.TempDir(), "events.sock")
			listener, err := net.Listen("unix", path)
			if err != nil {
				b.Fatal(err)
			}
			defer listener.Close()
			ctx := b.Context()
			var receive func() (int, error)
			if mode == "grpc" {
				server := grpc.NewServer()
				pb.RegisterTaskEventsServer(server, fixture)
				go server.Serve(listener)
				defer server.Stop()
				conn, err := grpc.NewClient("unix://"+path, grpc.WithTransportCredentials(insecure.NewCredentials()))
				if err != nil {
					b.Fatal(err)
				}
				defer conn.Close()
				client := pb.NewTaskEventsClient(conn)
				receive = func() (int, error) {
					stream, err := client.Subscribe(ctx, &pb.Subscription{TaskId: "one"})
					if err != nil {
						return 0, err
					}
					total := 0
					for {
						page, err := stream.Recv()
						if err != nil {
							return total, err
						}
						total += len(page.Events)
					}
				}
			} else {
				// Preserve the same opaque bytes using the standard JSON base64 mapping.
				server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
					enc := json.NewEncoder(w)
					for _, page := range fixture.pages {
						if enc.Encode(page) != nil {
							return
						}
						w.(http.Flusher).Flush()
					}
				})}
				go server.Serve(listener)
				defer server.Close()
				client := http.Client{Transport: &http.Transport{DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
					return (&net.Dialer{}).DialContext(ctx, "unix", path)
				}}}
				defer client.CloseIdleConnections()
				receive = func() (int, error) {
					res, err := client.Get("http://unix/events/one")
					if err != nil {
						return 0, err
					}
					defer res.Body.Close()
					dec := json.NewDecoder(res.Body)
					total := 0
					for {
						var page pb.EventBatch
						if err := dec.Decode(&page); err != nil {
							return total, err
						}
						total += len(page.Events)
					}
				}
			}
			check := func() {
				if n, err := receive(); n != count || err != io.EOF {
					b.Fatalf("events=%d error=%v", n, err)
				}
			}
			check()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				check()
			}
		})
	}
}
