// Package notify adapts committed Task notifications to Web Push. Delivery
// cannot hold the Task writer or block the coordinator on a push endpoint.
package notify

import (
	"context"
	"crypto/ecdh"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"
)

type keys struct {
	Public  string `json:"publicKey"`
	Private string `json:"privateKey"`
}

// Preserve the existing key material, even on a read or validation failure.
// A new pair would invalidate every browser subscription.
func load(path string) (keys, error) {
	var k keys
	info, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		k.Private, k.Public, err = webpush.GenerateVAPIDKeys()
		if err != nil {
			return k, err
		}
		dir := filepath.Dir(path)
		if err = os.MkdirAll(dir, 0700); err != nil {
			return k, err
		}
		tmp, err := os.CreateTemp(dir, ".vapid-*")
		if err != nil {
			return k, err
		}
		defer os.Remove(tmp.Name())
		if err = json.NewEncoder(tmp).Encode(k); err == nil {
			err = tmp.Sync()
		}
		if e := tmp.Close(); err == nil {
			err = e
		}
		if err == nil {
			err = os.Link(tmp.Name(), path)
		}
		if errors.Is(err, os.ErrExist) {
			return load(path)
		}
		return k, err
	}
	if err != nil {
		return k, err
	}
	if !info.Mode().IsRegular() || info.Size() > 4096 {
		return k, errors.New("invalid push key file")
	}
	if err = os.Chmod(path, 0600); err != nil {
		return k, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return k, err
	}
	if err = json.Unmarshal(data, &k); err != nil {
		return k, errors.New("unreadable push keys")
	}
	raw, err := base64.RawURLEncoding.DecodeString(k.Private)
	if err != nil {
		return k, errors.New("invalid push key")
	}
	private, err := ecdh.P256().NewPrivateKey(raw)
	if err != nil || base64.RawURLEncoding.EncodeToString(private.PublicKey().Bytes()) != k.Public {
		return k, errors.New("inconsistent push keys")
	}
	return k, nil
}

type Delivery struct {
	Endpoint, Subscription string
	Created                int64
	Payload                []byte
}
type Sender struct {
	options webpush.Options
	queue   chan Delivery
	cancel  context.CancelFunc
	group   sync.WaitGroup
}

func New(path, subject string, expired func(context.Context, Delivery)) (*Sender, error) {
	k, err := load(path)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	client := &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	s := &Sender{queue: make(chan Delivery, 256), cancel: cancel, options: webpush.Options{
		HTTPClient: client, TTL: 3600, VAPIDPrivateKey: k.Private, VAPIDPublicKey: k.Public, Subscriber: strings.TrimPrefix(subject, "mailto:")}}
	for range 4 {
		s.group.Go(func() {
			for {
				select {
				case <-ctx.Done():
					return
				case item := <-s.queue:
					status, err := s.deliver(ctx, item)
					if ctx.Err() != nil {
						return
					}
					if err != nil || status < 200 || status >= 300 {
						if status == 404 || status == 410 {
							expired(ctx, item)
						} else {
							log.Printf("push delivery failed (status %d)", status)
						}
					}
				}
			}
		})
	}
	return s, nil
}
func (s *Sender) Close() {
	if s != nil {
		s.cancel()
		s.group.Wait()
	}
}
func (s *Sender) Public() string { return s.options.VAPIDPublicKey }
func (s *Sender) Enqueue(item Delivery) bool {
	select {
	case s.queue <- item:
		return true
	default:
		return false
	}
}
func (s *Sender) deliver(ctx context.Context, item Delivery) (int, error) {
	var sub webpush.Subscription
	u, err := url.Parse(item.Endpoint)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || json.Unmarshal([]byte(item.Subscription), &sub) != nil || sub.Endpoint != item.Endpoint {
		return 0, fmt.Errorf("invalid push subscription")
	}
	options := s.options
	res, err := webpush.SendNotificationWithContext(ctx, item.Payload, &sub, &options)
	if err != nil {
		return 0, err
	}
	res.Body.Close()
	return res.StatusCode, nil
}
