package login

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (r roundTrip) RoundTrip(req *http.Request) (*http.Response, error) { return r(req) }

func TestOAuthOnlyReturnsVerifiedIdentity(t *testing.T) {
	input := exchange{"client", "secret", "https://example.org/api/auth/github/callback", "code", "verifier"}
	u, err := url.Parse(Authorize(input.ClientID, input.Callback, "state", input.Verifier))
	if err != nil || u.Query().Get("code_challenge_method") != "S256" || u.Query().Get("state") != "state" || u.Query().Get("code_challenge") == "" || strings.Contains(u.String(), "verifier") {
		t.Fatal("invalid authorization")
	}
	for _, redirect := range []bool{false, true} {
		calls := 0
		transport := roundTrip(func(req *http.Request) (*http.Response, error) {
			calls++
			response := &http.Response{StatusCode: 200, Header: http.Header{}}
			switch calls {
			case 1:
				if req.URL.String() != "https://github.com/login/oauth/access_token" || req.Method != "POST" || req.FormValue("code_verifier") != input.Verifier || req.FormValue("client_secret") != input.ClientSecret {
					t.Fatal("wrong token exchange")
				}
				response.Body = io.NopCloser(strings.NewReader("{\"access_token\":\"fixture\"}"))
				if redirect {
					response.StatusCode = 307
					response.Header.Set("Location", "https://example.org")
				}
			case 2:
				if req.URL.String() != "https://api.github.com/user" || req.Header.Get("Authorization") != "Bearer fixture" {
					t.Fatal("unexpected profile request")
				}
				response.Body = io.NopCloser(strings.NewReader("{\"id\":42,\"login\":\"user\"}"))
			default:
				t.Fatal("unexpected request")
			}
			return response, nil
		})
		user, err := exchangeCode(context.Background(), transport, input)
		if redirect {
			if err == nil || calls != 1 {
				t.Fatal("followed redirect")
			}
		} else if err != nil || user["id"] != "42" || user["login"] != "user" || len(user) != 2 {
			t.Fatal("unexpected profile")
		}
	}
}
