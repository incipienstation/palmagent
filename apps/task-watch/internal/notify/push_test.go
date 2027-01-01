package notify

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

type service struct {
	t    *testing.T
	code int
}

func (s service) Do(r *http.Request) (*http.Response, error) {
	if r.Method != "POST" || r.Header.Get("TTL") != "3600" || r.Header.Get("Content-Encoding") != "aes128gcm" || r.Header.Get("Authorization") == "" {
		s.t.Error("missing push delivery headers")
	}
	return &http.Response{StatusCode: s.code, Body: io.NopCloser(http.NoBody)}, nil
}

func TestDeliveryWithExistingBrowserKeys(t *testing.T) {
	path := filepath.Join(t.TempDir(), "vapid.json")
	k, err := load(path)
	if err != nil {
		t.Fatal(err)
	}
	expired := make(chan string, 1)
	sender, err := New(path, "mailto:alerts@example.org", func(_ context.Context, d Delivery) { expired <- d.Endpoint })
	if err != nil {
		t.Fatal(err)
	}
	defer sender.Close()
	if sender.Public() != k.Public {
		t.Fatal("rotated keys on restart")
	}
	client, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	endpoint := "https://example.org/subscription"
	raw, _ := json.Marshal(map[string]any{"endpoint": endpoint, "keys": map[string]any{"p256dh": base64.RawURLEncoding.EncodeToString(client.PublicKey().Bytes()), "auth": base64.RawURLEncoding.EncodeToString(make([]byte, 16))}})
	sender.options.HTTPClient = service{t, 410}
	item := Delivery{Endpoint: endpoint, Subscription: string(raw), Payload: []byte("message")}
	if code, err := sender.deliver(t.Context(), item); err != nil || code != 410 {
		t.Fatalf("%d: %v", code, err)
	}
	if !sender.Enqueue(item) {
		t.Fatal("rejected first notification")
	}
	select {
	case removed := <-expired:
		if removed != endpoint {
			t.Fatal("wrong subscription")
		}
	case <-time.After(5 * time.Second):
		t.Fatal("expiration not reported")
	}
	if err = os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = load(path); err == nil {
		t.Fatal("silently rotated unreadable keys")
	}
}
