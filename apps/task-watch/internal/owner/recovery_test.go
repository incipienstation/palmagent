package owner

import (
	"os"
	"path/filepath"
	"testing"
)

func emptyOwner(t *testing.T) *Owner {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "tasks.db")
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	lease, err := os.Create(filepath.Join(dir, "runtime.lock"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { lease.Close() })
	o, err := Open(path, lease, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(o.Close)
	return o
}

func fixture(t *testing.T) *Owner {
	t.Helper()
	o := emptyOwner(t)
	o.exec(`CREATE TABLE tasks(id TEXT PRIMARY KEY, status TEXT, origin TEXT, interrupted INTEGER DEFAULT 0, last_raw_seq INTEGER DEFAULT 9, session_control TEXT, pending_input TEXT, pending_approval TEXT, updated_at INTEGER);
 CREATE TABLE task_message_state(task_id TEXT PRIMARY KEY,state TEXT);
 INSERT INTO tasks(id,status) VALUES('task','queued')`)
	return o
}

func TestLegacyUpgradeRollsBackAndCanBeRetried(t *testing.T) {
	o := emptyOwner(t)
	o.exec(`CREATE TABLE enroll_tokens(token TEXT PRIMARY KEY,expires_at INTEGER,used_at INTEGER);
INSERT INTO enroll_tokens VALUES('old',42,NULL);
CREATE TABLE task_message_state(task_id TEXT PRIMARY KEY,state TEXT);
INSERT INTO task_message_state VALUES('task','invalid')`)
	upgrade := func() bool { return o.reply(`{"kind":"bootstrap"}`)["ok"] == true }
	if upgrade() || o.scalar("SELECT count(*) FROM enroll_tokens") != int64(1) ||
		o.scalar("SELECT 1 FROM pragma_table_info('enroll_tokens') WHERE name='session_token'") != nil ||
		o.scalar("SELECT 1 FROM sqlite_schema WHERE name='ready_message_queues'") != nil {
		t.Fatal("partial migration after a failed queue backfill")
	}
	o.exec(`UPDATE task_message_state SET state='{"messages":[{"status":"queued"}]}'`)
	if !upgrade() || o.scalar("SELECT 1 FROM enroll_tokens") != nil ||
		o.scalar("SELECT task_id FROM ready_message_queues") != "task" {
		t.Fatal("legacy grants or queue index were not migrated")
	}
	o.exec("INSERT INTO enroll_tokens VALUES('current',42,NULL,'issuer')")
	o.exec(`UPDATE task_message_state SET state='{"paused":true,"messages":[{"status":"queued"}]}'`)
	if !upgrade() || o.scalar("SELECT session_token FROM enroll_tokens") != "issuer" ||
		o.scalar("SELECT 1 FROM ready_message_queues") != nil {
		t.Fatal("retry lost an issued grant or a queue trigger update")
	}
}

func TestOwnerRequiresTheCoordinatorLease(t *testing.T) {
	o := fixture(t)
	path := str(o.one("PRAGMA database_list")["file"])
	for _, name := range []string{"runtime.lock", "unrelated"} {
		file, err := os.OpenFile(filepath.Join(filepath.Dir(path), name), os.O_RDWR|os.O_CREATE, 0600)
		if err != nil {
			t.Fatal(err)
		}
		if other, err := Open(path, file, nil, nil); err == nil {
			other.Close()
			t.Fatal("accepted a different open file description", name)
		}
		file.Close()
	}
}

const waiting = `{"revision":7,"paused":false,"runId":null,"messages":[
 {"id":"first","version":1,"mode":"queue","text":"a","fingerprint":"a","status":"queued","attachments":[{"id":"image"}],"newField":true},
 {"id":"second","version":1,"mode":"queue","text":"b","fingerprint":"b","status":"queued"}]}`

func TestQueueEditClaimAndFailedDispatch(t *testing.T) {
	o := fixture(t)
	o.ready = true
	o.exec("INSERT INTO task_message_state VALUES('task',?)", waiting)
	apply := func(op string) object {
		t.Helper()
		reply := o.reply(encode(object{"kind": "queue", "taskId": "task", "operation": op}))
		if reply["ok"] != true {
			t.Fatalf("transition failed: %v", reply)
		}
		return obj(reply["value"])
	}
	apply(`{"kind":"act","id":"first","action":{"action":"edit","version":1,"token":"editor"},"now":1000,"canStart":true}`)
	if apply(`{"kind":"claimNext","now":60999,"canStart":true}`)["changed"] != false {
		t.Fatal("early claim")
	}
	if apply(`{"kind":"act","id":"first","action":{"action":"renew","version":1,"token":"editor"},"now":61000,"canStart":true}`)["conflict"] == nil {
		t.Fatal("renewed expired edit")
	}
	o.exec("CREATE TRIGGER fail BEFORE UPDATE ON task_message_state BEGIN SELECT raise(ABORT,'rejected'); END")
	expectFailure := func(command object) {
		t.Helper()
		if r := o.reply(encode(command)); r["ok"] != false || r["value"] != nil {
			t.Fatal("failed storage produced a receipt", r)
		}
	}
	const claim = `{"kind":"claimNext","now":61000,"canStart":true}`
	expectFailure(object{"kind": "queue", "taskId": "task", "operation": claim})
	o.exec("DROP TRIGGER fail")
	first := decode(str(apply(claim)["claimed"]))
	if first["id"] != "first" || first["newField"] != true || encode(first["attachments"]) != `[{"id":"image"}]` {
		t.Fatal("lost FIFO or persisted fields")
	}
	if apply(`{"kind":"submit","message":{"id":"first","fingerprint":"a"},"canStart":false}`)["changed"] != false {
		t.Fatal("repeated submission changed queue")
	}
	if apply(`{"kind":"submit","message":{"id":"first","fingerprint":"different"}}`)["conflict"] == nil {
		t.Fatal("reused ID")
	}
	apply(`{"kind":"beginRun","id":"run","initialMessage":"first","retained":true}`)
	o.exec("CREATE TRIGGER fail BEFORE UPDATE ON task_message_state BEGIN SELECT raise(ABORT,'rejected'); END")
	start := object{"kind": "start", "taskId": "task", "runId": "run", "now": 62000}
	expectFailure(start)
	if o.scalar("SELECT last_raw_seq FROM tasks") != int64(9) || o.scalar("SELECT status FROM tasks") != "queued" {
		t.Fatal("partial dispatch")
	}
	o.exec("DROP TRIGGER fail")
	expectFailure(object{"kind": "start", "taskId": "task", "runId": "stale"})
	if o.reply(encode(start))["ok"] != true || o.scalar("SELECT last_raw_seq FROM tasks") != int64(0) || o.scalar("SELECT status FROM tasks") != "running" {
		t.Fatal("missing dispatch receipt")
	}
	expectFailure(start)
}

func TestRecoveryRollsBackAndRespectsReceipts(t *testing.T) {
	o := fixture(t)
	q := loadQueue(waiting)
	q.state["runId"] = "run"
	q.state["executionId"] = "run"
	q.state["initialMessageId"] = "first"
	q.state["runtimeStarted"] = false
	q.state["compaction"] = object{"status": "running"}
	for _, m := range q.items {
		m["status"] = "sending"
	}
	o.exec("INSERT INTO task_message_state VALUES('task',?)", queueJSON(q.state))
	o.exec("INSERT INTO tasks(id,status) VALUES('z','idle'); INSERT INTO task_message_state VALUES('z','{}')")
	o.prepare(nil, false)
	const recoverCommand = `{"kind":"recover","attached":[],"now":1}`
	if o.reply(recoverCommand)["ok"] != false || o.scalar("SELECT status FROM tasks WHERE id='task'") != "queued" || o.scalar("SELECT state FROM task_message_state WHERE task_id='task'") != queueJSON(q.state) {
		t.Fatal("partial recovery")
	}
	o.exec("DELETE FROM task_message_state WHERE task_id='z'")
	if o.reply(recoverCommand)["ok"] != true {
		t.Fatal("recovery failed")
	}
	read := func() queue { return loadQueue(o.scalar("SELECT state FROM task_message_state")) }
	recovered := read()
	if recovered.items[0]["status"] != "queued" || recovered.items[1]["status"] != "unknown" || recovered.state["paused"] != true || obj(recovered.state["compaction"])["status"] != "failed" {
		t.Fatal("unconfirmed delivery was lost")
	}
	o.queue("task", object{"kind": "delivered", "id": "second"})
	o.queue("task", object{"kind": "settleSteer", "id": "second", "delivery": "receiptLost"})
	if read().items[1]["status"] != "delivered" {
		t.Fatal("late failure erased receipt")
	}
}

func TestReplayAndStaleTurnCallbacks(t *testing.T) {
	o := fixture(t)
	o.ready = true
	track := func() any { return o.turn(object{"kind": "track", "taskId": "task", "baseline": 8}) }
	old, current := track(), track()
	if o.turn(object{"kind": "end", "ticket": old}) != nil {
		t.Fatal("stale completion")
	}
	if o.turn(object{"kind": "observe", "ticket": current, "rawSeq": 8, "event": object{"kind": "result", "failed": true}}) != "replay" || obj(o.turn(object{"kind": "end", "ticket": current}))["failed"] != true {
		t.Fatal("lost replay evidence")
	}
	next := track()
	if o.turn(object{"kind": "observe", "ticket": next, "expectedSession": "a", "observedSession": "b"}) != "stopForSessionMismatch" || o.turn(object{"kind": "observe", "ticket": next}) != "ignore" || obj(o.turn(object{"kind": "end", "ticket": next}))["failed"] != true {
		t.Fatal("session mismatch did not stop the turn")
	}
}
