package pinky

import (
	"os"
	"testing"
)

// Exercise the JSON boundary with two independent owners. A host can keep
// writing while the web process is being replaced.
func openTestStore(t *testing.T, dir string) func(string, string, obj) any {
	t.Helper()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	s := New(dir)
	t.Cleanup(s.Close)
	return func(name, op string, req obj) any {
		t.Helper()
		req["store"], req["op"] = name, op
		result, err := s.Handle(parse(jsonText(req)), false)
		if err != nil {
			t.Fatalf("%s.%s: %v", name, op, err)
		}
		return result
	}
}

func TestDecisionOwnershipAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	host, app := openTestStore(t, dir), openTestStore(t, dir)
	request := func() obj { return obj{"id": "request", "room": "room"} }
	turn := request()
	turn["event"] = obj{"type": "message", "text": "test"}
	host("brain", "admit", turn)
	app("brain", "admit", turn)
	reject := func(op string, fields obj) {
		t.Helper()
		s := New(dir)
		defer s.Close()
		r := request()
		r["store"], r["op"] = "brain", op
		for k, v := range fields {
			r[k] = v
		}
		if _, err := s.Handle(parse(jsonText(r)), false); err == nil {
			t.Fatalf("unexpected acceptance of %s", op)
		}
	}
	reject("admit", obj{"event": obj{"type": "wakeup"}})
	call := obj{"type": "tool_call", "name": "lookup", "args": obj{}}
	reject("decide", obj{"step": 0, "decision": call, "tools": []string{"other"}})
	first := request()
	first["step"], first["decision"], first["tools"] = 0, call, []string{"lookup"}
	host("brain", "decide", first)
	reject("decide", first)
	reject("decide", obj{"step": 1, "decision": obj{"type": "reply", "message": "too early"}})
	for _, text := range []string{"first", "replayed"} {
		r := request()
		r["step"], r["result"] = 0, text
		if host("brain", "observe", r) != "first" {
			t.Fatal("observation replay overwrote committed result")
		}
	}
	last := request()
	last["step"], last["decision"] = 1, obj{"type": "delegate", "assignment": "test", "acknowledgment": "starting"}
	app("brain", "decide", last)
	reject("ack", nil)
	host("brain", "enqueued", request())
	app("brain", "ack", request())
	if len(host("brain", "pending", obj{}).([]obj)) != 0 {
		t.Fatal("delivered turn remained pending")
	}
}

func TestWorkerAnswersUseOnlyTheWaitingRoomAndPrompt(t *testing.T) {
	dir := t.TempDir()
	host, app := openTestStore(t, dir), openTestStore(t, dir)
	host("jobs", "enqueue", obj{"room": "a", "id": "job", "input": obj{"brain": obj{"requestKey": 8}, "images": []string{"private"}}})
	if app("jobs", "claim", obj{"id": "job"}) != true || host("jobs", "claim", obj{"id": "job"}) != false {
		t.Fatal("job must be claimed once")
	}
	q := obj{"id": "source", "question": "Choose", "options": []obj{{"label": "x"}, {"label": "y"}}}
	host("jobs", "ask", obj{"id": "job", "request": "provider", "prompt": obj{"kind": "question", "id": "public", "questions": []obj{q}}})
	target := func(room string, selected ...string) obj {
		return data(app("jobs", "target", obj{"id": "public", "room": room, "action": "answer", "answers": []obj{{"selected": selected, "questionId": "forged"}}}))
	}
	if target("b", "x") != nil || target("a", "unknown") != nil || target("a", "x", "y") != nil {
		t.Fatal("invalid room or selection reached the provider")
	}
	r := target("a", "x")
	if r["id"] != "job" || r["requestKey"] != int64(8) || data(r["match"])["request"] != "provider" || r["input"] != nil ||
		data(items(r["answers"])[0])["questionId"] != "source" {
		t.Fatalf("wrong worker decision: %v", r)
	}
	host("jobs", "resolve", obj{"id": "job", "request": "provider"})
	if target("a", "x") != nil {
		t.Fatal("resolved decision reopened")
	}
}

func TestMemoryReceiptAndDisableBarrier(t *testing.T) {
	dir := t.TempDir()
	host, app := openTestStore(t, dir), openTestStore(t, dir)
	enable := func() { app("memory", "configure", obj{"now": 1, "change": obj{"type": "enable", "brain": "chat"}}) }
	enable()
	change := obj{"at": 10, "source": "user", "receipt": "a", "note": obj{"kind": "general", "topic": "local", "text": "saved"}}
	write := func() any { return host("memory", "apply", obj{"change": change}) }
	if write() != "Saved." {
		t.Fatal("initial save")
	}
	app("memory", "configure", obj{"now": 20, "change": obj{"type": "disable"}})
	enable()
	if write() != "Saved." {
		t.Fatal("lost receipt after a configuration change")
	}
	change["receipt"] = "b"
	if write() != "Memory disabled or changed since this request." {
		t.Fatal("stale memory request passed barrier")
	}
	change["source"], change["at"] = "worker", 30
	if write() != "Keep the user’s note." {
		t.Fatal("worker replaced the user's note")
	}
}

func TestWorkerOutboxSurvivesReplacementAndAsyncInboxSuppressesReplay(t *testing.T) {
	dir := t.TempDir()
	app := openTestStore(t, dir)
	app("jobs", "enqueue", obj{"id": "job", "room": "a", "input": obj{"request": "test"}})
	app("jobs", "claim", obj{"id": "job"})
	ask := func(id string) obj {
		return obj{"id": "job", "request": "async:ask", "prompt": obj{"id": id, "kind": "question"}}
	}
	app("jobs", "ask", ask("job:1"))
	app("jobs", "resolve", obj{"id": "job", "request": "async:ask"})
	command := func() obj {
		return obj{"id": "job", "key": "guide:one", "command": "command", "body": obj{"action": obj{"type": "guide", "text": "private"}}}
	}
	if app("jobs", "queueDelivery", command()) != true || app("jobs", "queueDelivery", command()) != false {
		t.Fatal("duplicate command accepted")
	}
	next := openTestStore(t, dir)
	next("jobs", "ask", ask("job:2"))
	if len(next("jobs", "prompts", obj{"id": "job"}).([]obj)) != 0 {
		t.Fatal("answer reopened")
	}
	rows := next("jobs", "deliveries", obj{}).([]obj)
	if len(rows) != 1 || rows[0]["command"] != "command" || rows[0]["room"] != "a" {
		t.Fatal("lost delivery")
	}
	change := func(state string) any {
		return next("jobs", "deliveryState", obj{"command": "command", "state": state, "due": 0})
	}
	if change("sending") != true || change("sending") != false || change("confirmed") != true || len(next("jobs", "deliveries", obj{}).([]obj)) != 0 {
		t.Fatal("claim or settlement lost")
	}
	activity := next("jobs", "activity", obj{"room": "a"}).(obj)
	status := activity["jobs"].([]obj)[0]["deliveries"].([]obj)[0]
	if status["state"] != "confirmed" || status["body"] != nil || status["attempts"] != int64(1) {
		t.Fatal("incorrect delivery status")
	}
}

func TestWorkerReconciliationObservesReceiptsAndRetryDeadlines(t *testing.T) {
	dir := t.TempDir()
	app := openTestStore(t, dir)
	app("jobs", "enqueue", obj{"id": "job", "room": "a", "input": obj{"request": "test"}})
	app("jobs", "claim", obj{"id": "job"})
	for _, id := range []string{"one", "two"} {
		app("jobs", "queueDelivery", obj{"id": "job", "key": id, "command": id, "body": obj{"action": obj{"id": "job", "type": "guide", "text": "test"}}})
	}
	step := func(command string, attempt, now int, receipt, want string) {
		t.Helper()
		got := app("jobs", "reconcile", obj{"command": command, "attempt": attempt, "now": now, "receipt": receipt, "roomActive": true, "active": true, "durable": true})
		if got != want {
			t.Fatalf("%s %d %s: got %v, want %s", command, attempt, receipt, got, want)
		}
	}
	step("two", 1, 1000, "", "conflict")
	step("one", 1, 1000, "", "send")
	step("one", 1, 1000, "rejected", "wait")
	step("one", 2, 1499, "", "conflict")
	step("one", 2, 1500, "", "send")
	step("one", 2, 1500, "accepted", "wait")
	app = openTestStore(t, dir)
	step("one", 2, 3000, "accepted", "wait")
	step("one", 2, 3000, "", "conflict")
	step("two", 1, 3000, "", "send")
	step("two", 1, 3000, "rejected", "wait")
	step("two", 2, 3500, "", "send")
	step("two", 2, 3500, "rejected", "wait")
	step("two", 3, 4500, "", "send")
	step("two", 3, 4500, "rejected", "conflict")
	if rows := app("jobs", "deliveries", obj{}).([]obj); len(rows) != 0 {
		t.Fatal("terminal attempts remained actionable")
	}
}

func TestResultCommitAndDeliveryReceiptSurviveRestart(t *testing.T) {
	dir := t.TempDir()
	host := openTestStore(t, dir)
	host("jobs", "enqueue", obj{"id": "j", "room": "a", "input": obj{"request": "check"}})
	host("jobs", "claim", obj{"id": "j"})
	record := obj{"jobId": "j", "outcome": "incomplete", "execution": "succeeded", "delivery": "pending",
		"required": "remaining work", "original": "remaining work and detail", "quality": "repaired"}
	host("jobs", "settle", obj{"id": "j", "record": record, "expires": 10})
	app := openTestStore(t, dir)
	job := app("jobs", "pending", obj{}).([]obj)[0]
	if job["state"] != "report" || data(job["input"])["report"] != nil || app("jobs", "claim", obj{"id": "j"}) != false {
		t.Fatal("result did not replace launch")
	}
	app("jobs", "delivered", obj{"id": "j", "messageKey": 9, "summary": "short"})
	app("jobs", "delivered", obj{"id": "j", "messageKey": 10, "summary": "repeat"})
	got := data(host("jobs", "result", obj{"room": "a", "messageKey": 9}))
	if got["delivery"] != "delivered" || got["original"] != record["original"] || got["messageId"] != "pinky-note:worker:j" {
		t.Fatal("lost original result or delivery receipt")
	}
	if host("jobs", "result", obj{"room": "b", "id": "j"}) != nil || host("jobs", "result", obj{"room": "a", "messageKey": 10}) != nil {
		t.Fatal("result available outside original room or receipt")
	}
	if len(app("jobs", "expired", obj{"now": 9}).([]obj)) != 0 || len(app("jobs", "expired", obj{"now": 10}).([]obj)) != 1 {
		t.Fatal("incorrect expiry")
	}
	app("jobs", "erased", obj{"id": "j"})
	if len(host("jobs", "expired", obj{"now": 11}).([]obj)) != 0 || host("jobs", "result", obj{"room": "a", "id": "j"}) == nil {
		t.Fatal("expiration must preserve the validated result")
	}
}
