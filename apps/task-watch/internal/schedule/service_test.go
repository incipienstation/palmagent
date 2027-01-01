package schedule

import (
	"database/sql"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
)

const initial int64 = 1800000

type fixture struct {
	*testing.T
	path  string
	db    *sql.DB
	owner *service
	now   int64
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	path := filepath.Join(t.TempDir(), "db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	f := &fixture{t, path, db, nil, initial}
	t.Cleanup(func() {
		if f.owner != nil {
			f.owner.db.Close()
		}
		db.Close()
	})
	f.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE repos (id TEXT PRIMARY KEY,path TEXT NOT NULL,default_base_ref TEXT NOT NULL,vcs TEXT NOT NULL);
 INSERT INTO repos VALUES ('space','/fixture','HEAD','none');
 CREATE TABLE tasks(id TEXT PRIMARY KEY, repo_id TEXT, agent TEXT, prompt TEXT, origin TEXT);
 CREATE TABLE routines (id TEXT PRIMARY KEY,repo_id TEXT NOT NULL REFERENCES repos(id),kind TEXT NOT NULL,script_json TEXT,
 agent TEXT NOT NULL,title TEXT,prompt TEXT NOT NULL,permission TEXT NOT NULL,model TEXT,effort TEXT,preset TEXT NOT NULL,schedule TEXT NOT NULL,
 enabled INTEGER NOT NULL,last_run_at INTEGER,next_run_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE routine_runs (id INTEGER PRIMARY KEY AUTOINCREMENT,routine_id TEXT NOT NULL,fired_at INTEGER NOT NULL,status TEXT NOT NULL,task_id TEXT,note TEXT,result_json TEXT,dispatch_json TEXT);`)
	f.restart()
	return f
}
func (f *fixture) exec(stmt string) {
	f.Helper()
	if _, err := f.db.Exec(stmt); err != nil {
		f.Fatal(err)
	}
}
func (f *fixture) restart() {
	f.Helper()
	if f.owner != nil {
		f.owner.db.Close()
	}
	s, err := openService(f.path)
	if err != nil {
		f.Fatal(err)
	}
	f.owner = s
	f.call(command{Op: "startup"})
}
func (f *fixture) call(c command) receipt {
	f.Helper()
	r := f.owner.apply(c, f.now, false)
	if r.Error != nil {
		f.Fatalf("%s: %v", c.Op, r.Error)
	}
	return r
}
func (f *fixture) reject(c command, kind string) receipt {
	f.Helper()
	r := f.owner.apply(c, f.now, false)
	if r.Error == nil || r.Error.Kind != kind || len(r.Jobs) != 0 {
		f.Fatalf("%s expected %s, got %#v", c.Op, kind, r)
	}
	return r
}
func (f *fixture) script() string {
	f.Helper()
	response := f.call(command{Op: "create", Input: json.RawMessage(`{"kind":"script","repoId":"space","preset":"custom","schedule":"* * * * *","script":{"command":"true","timeoutSeconds":99}}`)})
	return response.Value.(object)["routine"].(*routine).ID
}
func (f *fixture) routine(id string) *routine {
	f.Helper()
	return f.call(command{Op: "get", ID: id}).Value.(object)["routine"].(*routine)
}
func (f *fixture) runs(id string) []object {
	f.Helper()
	return f.call(command{Op: "runs", ID: id}).Value.(object)["runs"].([]object)
}
func (f *fixture) job(c command, kind string) int64 {
	f.Helper()
	reply := f.call(c)
	if len(reply.Jobs) != 1 || reply.Jobs[0]["kind"] != kind {
		f.Fatalf("expected one %s, got %#v", kind, reply.Jobs)
	}
	return reply.Jobs[0]["id"].(int64)
}
func (f *fixture) launch(id string) int64 {
	f.Helper()
	run := f.job(command{Op: "run", ID: id}, "prepare")
	if f.job(command{Op: "complete", Run: run, Phase: "prepared", Prepared: &prepared{CWD: "/fixture"}}, "launch") != run {
		f.Fatal("different launch identity")
	}
	f.call(command{Op: "complete", Run: run, Phase: "launched"})
	return run
}

func TestApplicationLease(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "application"), 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "application", "owner.lock")
	lease, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	if syscall.Flock(int(lease.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil || checkLease(dir, lease) != nil {
		t.Fatal("lost inherited lease")
	}
	other, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	if checkLease(dir, other) == nil || checkLease(dir, nil) == nil {
		t.Fatal("accepted unleased scheduler")
	}
}
func TestScriptValidationAndPatchDefaults(t *testing.T) {
	f := newFixture(t)
	id := f.script()
	patch := func(raw string) command { return command{Op: "update", ID: id, Input: json.RawMessage(raw)} }
	f.call(patch(`{"script":{"command":"  printf ok  "},"title":""}`))
	r := f.routine(id)
	if r.Title != nil || r.Script.Command != "printf ok" || r.Script.Timeout != 99 {
		t.Fatal(r)
	}
	for _, input := range []string{`{"agent":"claude"}`, `{"prompt":"hi"}`, `{"repoId":"other"}`, `{"script":{"command":" "}}`, `{"script":{"command":"a","timeoutSeconds":0}}`, `{"hour":24}`, `{"Hour":4}`, `{"unexpected":true}`} {
		f.reject(patch(input), "invalidInput")
	}
	f.call(patch(`{"preset":"weekly","hour":10,"dayOfWeek":2}`))
	if f.routine(id).Schedule != "0 10 * * 2" {
		t.Fatal("weekly schedule")
	}
	f.call(patch(`{"hour":12}`))
	if f.routine(id).Schedule != "0 12 * * 2" {
		t.Fatal("weekday not preserved")
	}
	f.call(patch(`{"enabled":false}`))
	if f.routine(id).Next != nil {
		t.Fatal("disabled clock")
	}
	f.call(patch(`{"enabled":true,"preset":"manual"}`))
	if f.routine(id).Next != nil {
		t.Fatal("manual clock")
	}
	f.reject(command{Op: "get", ID: "absent"}, "notFound")
}

func TestUncertainLaunchAndStorageRetry(t *testing.T) {
	f := newFixture(t)
	id := f.script()
	before := *f.routine(id).Next
	run := f.launch(id)
	if *f.routine(id).Next != before {
		t.Fatal("manual run moved cadence")
	}
	tick := command{Op: "tick"}
	for range 3 {
		if f.job(tick, "inspect") != run {
			t.Fatal("unexpected run")
		}
		if r := f.call(command{Op: "complete", Run: run, Phase: "inspected"}); len(r.Jobs) != 0 || r.Retry {
			t.Fatal("idle inspection spun or relaunched")
		}
	}
	f.reject(command{Op: "run", ID: id}, "conflict")
	f.reject(command{Op: "remove", ID: id}, "conflict")
	f.job(tick, "inspect")
	f.exec("BEGIN IMMEDIATE")
	r := f.call(command{Op: "complete", Run: run, Phase: "inspected", Result: object{"status": "succeeded", "finishedAt": initial + 10, "output": "ok", "exitCode": 0}})
	if len(r.Jobs) != 0 || !r.Retry || r.Active != 1 {
		t.Fatal("released slot before persistence")
	}
	f.exec("ROLLBACK")
	if f.job(tick, "acknowledge") != run {
		t.Fatal("wrong acknowledgement")
	}
	retry := command{Op: "complete", Run: run, Phase: "acknowledged"}
	if r := f.call(retry); !r.Retry || len(r.Jobs) != 0 || r.Active != 1 {
		t.Fatal("failed acknowledgement must wait for the retry deadline")
	}
	if f.job(tick, "acknowledge") != run {
		t.Fatal("lost final receipt")
	}
	retry.Success = true
	if f.call(retry).Active != 0 || f.runs(id)[0]["output"] != "ok" {
		t.Fatal("completion lost")
	}
	f.job(command{Op: "run", ID: id}, "prepare")
}

const rejectRun = "CREATE TRIGGER reject_run BEFORE INSERT ON routine_runs BEGIN SELECT RAISE(ABORT,'private failure'); END;"

func TestAdmissionRollbackAndCapacity(t *testing.T) {
	f := newFixture(t)
	var ids []string
	for range 5 {
		ids = append(ids, f.script())
	}
	id := ids[0]
	before := f.routine(id)
	f.now += 60000
	f.exec(rejectRun)
	run := command{Op: "run", ID: id}
	r := f.reject(run, "unavailable")
	raw, _ := json.Marshal(r)
	if strings.Contains(string(raw), "private failure") || len(r.Writes) != 1 || r.Writes[0].Success {
		t.Fatal("failed write telemetry")
	}
	if !reflect.DeepEqual(before, f.routine(id)) || r.Active != 0 || len(f.runs(id)) != 0 {
		t.Fatal("partial admission")
	}
	tick := command{Op: "tick"}
	if len(f.call(tick).Jobs) != 0 {
		t.Fatal("launch on rollback")
	}
	f.exec("DROP TRIGGER reject_run")
	if len(f.owner.apply(tick, f.now, true).Jobs) != 0 || f.owner.apply(run, f.now, true).Error != unavailable {
		t.Fatal("admitted during maintenance")
	}
	r = f.call(tick)
	if len(r.Jobs) != 4 || r.Active != 4 || len(r.Writes) != 5 || !r.Writes[0].Success {
		t.Fatal("capacity or storage observations")
	}
	counts := map[string]int{}
	for _, id := range ids {
		rows := f.runs(id)
		counts[rows[0]["status"].(string)]++
		if *f.routine(id).Next != initial+120000 {
			t.Fatal("cadence did not advance")
		}
	}
	if counts["running"] != 4 || counts["skipped"] != 1 {
		t.Fatal(counts)
	}
}

const agentInput = `{"repoId":"space","agent":"codex","prompt":"first","preset":"custom","schedule":"* * * * *","title":"Report","model":"chosen","effort":"low"}`

func TestIndependentMissedDeadlines(t *testing.T) {
	f := newFixture(t)
	script := f.script()
	run := f.launch(script)
	agent := f.call(command{Op: "create", Input: json.RawMessage(agentInput)}).Value.(object)["routine"].(*routine).ID
	f.now += 200000
	f.restart()
	if f.job(command{Op: "tick"}, "inspect") != run || f.runs(script)[0]["reason"] != "missed_while_down" {
		t.Fatal("script replay after restart")
	}
	if len(f.runs(agent)) != 0 || *f.routine(agent).Next != initial+60000 {
		t.Fatal("advanced without coordinator")
	}
	f.call(command{Op: "agentTick"})
	if f.runs(agent)[0]["reason"] != "missed_while_down" || f.call(command{Op: "nextDispatch"}).Value.(*dispatch) != nil {
		t.Fatal("dispatched missed schedule")
	}
}

func TestImmutableAgentRequestSurvivesRestartAndEdit(t *testing.T) {
	f := newFixture(t)
	tick := command{Op: "agentTick"}
	f.call(tick)
	r := f.call(command{Op: "create", Input: json.RawMessage(agentInput)}).Value.(object)["routine"].(*routine)
	if r.Permission != "workspace-write" || r.Script != nil {
		t.Fatal(r)
	}
	id := r.ID
	f.now += 60000
	if f.owner.apply(tick, f.now, true).Value.(*dispatch) != nil {
		t.Fatal("agent started in maintenance")
	}
	f.exec(rejectRun)
	f.reject(tick, "unavailable")
	if *f.routine(id).Next != f.now {
		t.Fatal("agent admission advanced on failure")
	}
	f.exec("DROP TRIGGER reject_run")
	d := f.call(tick).Value.(*dispatch)
	f.call(tick)
	if d.Task.Prompt != "first" || d.Task.Title != "⏱ Report" || !d.Task.Isolate || *d.Task.Model != "chosen" || *d.Task.Effort != "low" {
		t.Fatal(d)
	}
	f.call(command{Op: "update", ID: id, Input: json.RawMessage(`{"prompt":"edited","enabled":false}`)})
	f.reject(command{Op: "remove", ID: id}, "conflict")
	f.reject(command{Op: "stop", ID: id}, "invalidInput")
	f.restart()
	if !reflect.DeepEqual(f.call(command{Op: "agentTick", Startup: true}).Value, d) {
		t.Fatal("dispatch identity changed")
	}
	task := "wrong"
	settle := command{Op: "settleDispatch", Run: d.ID, TaskID: &task}
	f.reject(settle, "unavailable")
	task = "t_" + d.Task.ClientRequestID
	f.reject(settle, "unavailable")
	if _, err := f.db.Exec("INSERT INTO tasks VALUES(?,?,?,?,NULL)", task, d.Task.RepoID, d.Task.Agent, d.Task.Prompt); err != nil {
		t.Fatal(err)
	}
	lost := "lost response after Task commit"
	f.call(command{Op: "settleDispatch", Run: d.ID, Note: &lost})
	note := "stale receipt"
	f.call(command{Op: "settleDispatch", Run: d.ID, Note: &note})
	runs := f.runs(id)
	if len(runs) != 1 || runs[0]["taskId"] != task || runs[0]["status"] != "fired" || runs[0]["note"] != nil {
		t.Fatal(runs)
	}
	manual := f.call(command{Op: "run", ID: id}).Value.(object)["dispatch"].(*dispatch)
	if manual.Task.Prompt != "edited" || f.routine(id).Next != nil {
		t.Fatal(manual)
	}
	note = "could not create worktree"
	f.call(command{Op: "settleDispatch", Run: manual.ID, Note: &note})
	if f.runs(id)[0]["note"] != note {
		t.Fatal("failure note missing")
	}
	f.call(command{Op: "remove", ID: id})
}
