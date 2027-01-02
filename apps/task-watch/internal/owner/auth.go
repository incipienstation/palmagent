package owner

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"palmagent/task-watch/internal/login"
	"regexp"
	"strings"
	"time"
)

// This protocol is only available through the inherited command pipe. Browser
// tokens and passkey material are never sent to the history socket.
func (o *Owner) auth(c object) any {
	const credentials = "SELECT credential_id credentialId,public_key publicKey,counter,transports,label,created_at createdAt,last_used_at lastUsedAt FROM webauthn_credentials"
	token, now := c["token"], c["now"]
	switch c["op"] {
	case "passkey":
		value, err := login.Passkey([]byte(encode(c)))
		if err != nil {
			return nil
		}
		return value
	case "authorize":
		return login.Authorize(str(c["clientId"]), str(c["callback"]), str(c["state"]), str(c["verifier"]))
	case "ceremony":
		return o.ceremony(c)
	case "authEpoch":
		return o.scalar("SELECT epoch FROM auth_policy WHERE id=1")
	case "countCredentials":
		return o.scalar("SELECT COUNT(*) FROM webauthn_credentials")
	case "insertCredential":
		m := obj(c["credential"])
		var transports any
		if m["transports"] != nil {
			transports = encode(m["transports"])
		}
		o.exec("INSERT INTO webauthn_credentials(credential_id,public_key,counter,transports,label,created_at,last_used_at) VALUES(?,?,?,?,?,?,?)", m["credentialId"], m["publicKey"], m["counter"], transports, m["label"], m["createdAt"], m["lastUsedAt"])
	case "listCredentials", "getCredential":
		query := credentials + " ORDER BY created_at"
		args := []any{}
		if c["op"] == "getCredential" {
			query = credentials + " WHERE credential_id=?"
			args = append(args, c["id"])
		}
		rows := o.rows(query, args...)
		for _, r := range rows {
			if r["transports"] != nil {
				r["transports"] = json.RawMessage(str(r["transports"]))
			} else {
				delete(r, "transports")
			}
		}
		if c["op"] == "listCredentials" {
			return rows
		}
		if len(rows) > 0 {
			return rows[0]
		}
	case "bumpCredentialCounter":
		o.exec("UPDATE webauthn_credentials SET counter=?,last_used_at=? WHERE credential_id=?", c["counter"], now, c["id"])
	case "deleteCredential":
		n, err := o.exec("DELETE FROM webauthn_credentials WHERE credential_id=?", c["id"]).RowsAffected()
		check(err)
		return n > 0
	case "createSession":
		method := "passkey"
		if c["method"] == "github" {
			method = "github"
		}
		o.exec("INSERT INTO auth_sessions(token,created_at,expires_at,label,login_method) VALUES(?,?,?,?,?)", token, now, c["expiresAt"], c["label"], method)
	case "getSession":
		return o.one("SELECT token,created_at createdAt,expires_at expiresAt,last_active_at lastActiveAt FROM auth_sessions WHERE token=?", token)
	case "sessionStatus":
		return o.atomic(func() any {
			c["op"] = "checkSession"
			valid := str(token) != "" && o.auth(c) == true
			if str(token) != "" && !valid {
				o.exec("DELETE FROM auth_sessions WHERE token=?", token)
			}
			return object{"authenticated": valid, "credentialCount": o.scalar("SELECT COUNT(*) FROM webauthn_credentials")}
		})
	case "checkSession":
		timestamp := time.Now().UnixMilli()
		r := o.one("SELECT last_active_at FROM auth_sessions WHERE token=? AND expires_at>? AND created_at>?", token, timestamp, timestamp-num(c["ttl"]))
		if r == nil {
			return false
		}
		if label := str(c["label"]); label != "" && (r["last_active_at"] == nil || num(r["last_active_at"]) <= timestamp-60000) {
			o.exec("UPDATE auth_sessions SET last_active_at=?,device_label=? WHERE token=?", timestamp, label, token)
		}
		return true
	case "recordActivity":
		o.exec("UPDATE auth_sessions SET last_active_at=?,device_label=? WHERE token=?", now, c["label"], token)
	case "devices":
		return o.atomic(func() any {
			return o.devices(str(token), num(c["ttl"]), str(c["action"]))
		})
	case "listSessions":
		rows := o.rows("SELECT token,created_at createdAt,last_active_at lastActiveAt,device_label label FROM auth_sessions WHERE expires_at>? AND created_at>? ORDER BY coalesce(last_active_at,created_at) DESC", now, c["createdAfter"])
		for _, r := range rows {
			digest := sha256.Sum256([]byte(str(r["token"])))
			r["id"] = hex.EncodeToString(digest[:])
		}
		return rows
	case "deleteSession":
		o.exec("DELETE FROM auth_sessions WHERE token=?", token)
	case "revokeSessions":
		o.atomic(func() any {
			if c["method"] != nil {
				o.exec("DELETE FROM auth_sessions WHERE login_method=?", c["method"])
			} else {
				o.exec("DELETE FROM auth_sessions")
			}
			o.exec("DELETE FROM enroll_tokens")
			o.exec("DELETE FROM auth_github WHERE slot='pending'")
			o.exec("UPDATE auth_policy SET epoch=epoch+1 WHERE id=1")
			return nil
		})
	case "createEnrollToken":
		o.exec("INSERT INTO enroll_tokens(token,expires_at,used_at,session_token) VALUES(?,?,NULL,?)", token, c["expiresAt"], c["sessionToken"])
	case "getEnrollToken":
		r := o.one("SELECT session_token sessionToken FROM enroll_tokens WHERE token=? AND used_at IS NULL AND expires_at>?", token, now)
		if r["sessionToken"] == nil {
			delete(r, "sessionToken")
		}
		return r
	case "consumeEnrollToken":
		n, err := o.exec("UPDATE enroll_tokens SET used_at=? WHERE token=? AND used_at IS NULL AND expires_at>?", now, token, now).RowsAffected()
		check(err)
		return n > 0
	case "read":
		r := o.one("SELECT client_id clientId,client_secret clientSecret,binding_key bindingKey,owner_id,login,expires_at expiresAt FROM auth_github WHERE slot=?", c["slot"])
		if r == nil {
			return nil
		}
		r["owner"] = nil
		if str(r["owner_id"]) != "" && str(r["login"]) != "" {
			r["owner"] = object{"id": r["owner_id"], "login": r["login"]}
		}
		delete(r, "owner_id")
		delete(r, "login")
		return r
	case "save":
		b := obj(c["binding"])
		user := obj(b["owner"])
		o.exec("INSERT OR REPLACE INTO auth_github(slot,client_id,client_secret,binding_key,owner_id,login,expires_at) VALUES(?,?,?,?,?,?,?)", c["slot"], b["clientId"], b["clientSecret"], b["bindingKey"], user["id"], user["login"], b["expiresAt"])
	case "clear":
		o.exec("DELETE FROM auth_github WHERE slot=?", c["slot"])
	default:
		check(errors.New("Unknown authentication command"))
	}
	return nil
}

// A gateway refresh must never join a coordinator transaction. If the writer
// is busy, the application will check the session through its ordered pipe.
func (o *Owner) refreshSession(token string, ttl int64, ua string) (ok bool) {
	if o == nil || !o.writer.TryLock() {
		return false
	}
	defer o.writer.Unlock()
	if !o.ready || len(o.pending) != 0 {
		return false
	}
	defer func() {
		if p := recover(); p != nil {
			if _, expected := p.(commandError); !expected {
				panic(p)
			}
			ok = false
		}
	}()
	return o.auth(object{"op": "checkSession", "token": token, "ttl": ttl, "label": deviceLabel(ua)}) == true
}

// Coarse labels only. User agent text is neither persisted nor trusted.
func deviceLabel(ua string) string {
	labels := []string{}
	for _, group := range deviceLabels {
		for _, rule := range group {
			if rule.match.MatchString(ua) {
				labels = append(labels, rule.label)
				break
			}
		}
	}
	if len(labels) == 0 {
		return "Unknown device"
	}
	return strings.Join(labels, " · ")
}

var deviceLabels = [][]struct {
	match *regexp.Regexp
	label string
}{
	{
		{regexp.MustCompile("Android"), "Android"}, {regexp.MustCompile("iPhone|iPod"), "iPhone"},
		{regexp.MustCompile("iPad|Macintosh.*Mobile"), "iPad"}, {regexp.MustCompile("Windows"), "Windows"},
		{regexp.MustCompile("Macintosh"), "macOS"}, {regexp.MustCompile("CrOS"), "ChromeOS"}, {regexp.MustCompile("Linux"), "Linux"},
	}, {
		{regexp.MustCompile("Edg(e|A|iOS)?/"), "Edge"}, {regexp.MustCompile("SamsungBrowser/"), "Samsung Internet"},
		{regexp.MustCompile("OPR/"), "Opera"}, {regexp.MustCompile("Firefox/|FxiOS/"), "Firefox"},
		{regexp.MustCompile("Chrome/|CriOS/"), "Chrome"}, {regexp.MustCompile("Safari/"), "Safari"},
	},
}

// The coordinator consumes the action-bound WebAuthn grant first. Recheck
// membership in this transaction before changing any other session. Only
// invalidated tokens go back for disposal of outstanding challenges.
func (o *Owner) devices(current string, ttl int64, action string) any {
	now := time.Now().UnixMilli()
	if current == "" || o.scalar("SELECT 1 FROM auth_sessions WHERE token=? AND expires_at>? AND created_at>?", current, now, now-ttl) == nil {
		return nil
	}
	rows := o.rows("SELECT token,created_at createdAt,last_active_at lastActiveAt,coalesce(device_label,'Unknown device') label FROM auth_sessions WHERE expires_at>? AND created_at>? ORDER BY token=? DESC, coalesce(last_active_at,created_at) DESC", now, now-ttl, current)
	devices := []object{}
	revoked := []string{}
	for _, r := range rows {
		token := str(r["token"])
		digest := sha256.Sum256([]byte(token))
		id := hex.EncodeToString(digest[:])
		if token != current && (action == "revoke-others" || action == "revoke-device:"+id) {
			o.exec("DELETE FROM auth_sessions WHERE token=?", token)
			revoked = append(revoked, token)
			continue
		}
		delete(r, "token")
		r["id"], r["current"] = id, token == current
		devices = append(devices, r)
	}
	return object{"devices": devices, "revoked": revoked}
}

// In-memory grants are generation-bound and single-use even on a rolled-back
// SQLite transaction. Loss of the owner deliberately discards every attempt.
func (o *Owner) ceremony(c object) any {
	if o.challenges == nil {
		o.challenges = make(map[string]object)
		o.attempts = make(map[string]object)
	}
	table := o.challenges
	oauth := c["scope"] == "github"
	if oauth {
		table = o.attempts
	}
	key := str(c["key"])
	now := time.Now().UnixMilli()
	switch c["action"] {
	case "put":
		oldest := ""
		for k, v := range table {
			if num(v["expiresAt"]) <= now {
				delete(table, k)
				continue
			}
			if oldest == "" || num(v["expiresAt"]) < num(table[oldest]["expiresAt"]) {
				oldest = k
			}
		}
		if len(table) >= 2000 {
			if oauth {
				return false
			}
			delete(table, oldest)
		}
		table[key] = obj(c["entry"])
		return true
	case "take":
		entry := table[key]
		if oauth && entry["state"] != c["state"] {
			return nil
		}
		delete(table, key)
		if entry == nil || num(entry["expiresAt"]) <= now || num(entry["epoch"]) != num(o.scalar("SELECT epoch FROM auth_policy WHERE id=1")) {
			return nil
		}
		return entry
	case "clear":
		if c["tokens"] == nil {
			clear(table)
			return nil
		}
		revoke := map[string]bool{}
		for _, token := range list(c["tokens"]) {
			revoke[str(token)] = true
		}
		for k, v := range table {
			if revoke[str(v["sessionToken"])] {
				delete(table, k)
			}
		}
	}
	return nil
}
