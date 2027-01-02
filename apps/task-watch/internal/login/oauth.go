package login

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

func Authorize(clientID, callback, state, verifier string) string {
	digest := sha256.Sum256([]byte(verifier))
	q := url.Values{"client_id": {clientID}, "redirect_uri": {callback}, "state": {state}, "scope": {""}, "prompt": {"select_account"}, "code_challenge_method": {"S256"}, "code_challenge": {encoding.EncodeToString(digest[:])}}
	return "https://github.com/login/oauth/authorize?" + q.Encode()
}

type exchange struct{ ClientID, ClientSecret, Callback, Code, Verifier string }

func exchangeCode(ctx context.Context, transport http.RoundTripper, in exchange) (map[string]string, error) {
	client := http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	send := func(req *http.Request, out any) bool {
		req.Header.Set("User-Agent", "palmagent")
		result, err := client.Do(req)
		if err != nil {
			return false
		}
		defer result.Body.Close()
		return result.StatusCode == 200 && json.NewDecoder(io.LimitReader(result.Body, 1<<20)).Decode(out) == nil
	}
	form := url.Values{"client_id": {in.ClientID}, "client_secret": {in.ClientSecret}, "redirect_uri": {in.Callback}, "code": {in.Code}, "code_verifier": {in.Verifier}}
	tokenRequest, err := http.NewRequestWithContext(ctx, "POST", "https://github.com/login/oauth/access_token", strings.NewReader(form.Encode()))
	if err != nil {
		return nil, invalid
	}
	tokenRequest.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	tokenRequest.Header.Set("Accept", "application/json")
	token := map[string]any{}
	if !send(tokenRequest, &token) {
		return nil, invalid
	}
	bearer, _ := token["access_token"].(string)
	if bearer == "" {
		return nil, invalid
	}
	profile, err := http.NewRequestWithContext(ctx, "GET", "https://api.github.com/user", nil)
	if err != nil {
		return nil, invalid
	}
	profile.Header.Set("Authorization", "Bearer "+bearer)
	profile.Header.Set("Accept", "application/vnd.github+json")
	var user struct {
		ID    int64
		Login string
	}
	if !send(profile, &user) || user.ID <= 0 || user.Login == "" || len(user.Login) > 100 {
		return nil, invalid
	}
	return map[string]string{"id": strconv.FormatInt(user.ID, 10), "login": user.Login}, nil
}
func Identify(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()
	var input exchange
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&input) != nil {
		http.Error(w, "invalid exchange", 400)
		return
	}
	identity, err := exchangeCode(ctx, nil, input)
	if err != nil {
		http.Error(w, "could not verify sign in", 503)
		return
	}
	json.NewEncoder(w).Encode(identity)
}
