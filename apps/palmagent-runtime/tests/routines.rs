use palmagent_runtime::modules::routines::{
    adapters::outbound::sqlite::SqliteRepository,
    application::{Completion, Environment, ErrorKind, Job, Prepared, Repository, Service},
};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering},
    },
};

struct Clock {
    database: PathBuf,
    now: Arc<AtomicI64>,
    updating: Arc<AtomicBool>,
    ids: AtomicU64,
}
impl Environment for Clock {
    fn now(&self) -> i64 {
        self.now.load(Ordering::SeqCst)
    }
    fn id(&self) -> anyhow::Result<String> {
        Ok(format!("{:032x}", self.ids.fetch_add(1, Ordering::SeqCst)))
    }
    fn due(&self, kind: &str, now: i64, startup: bool) -> anyhow::Result<Vec<String>> {
        let db = Connection::open(&self.database)?;
        Ok(db.prepare("SELECT id FROM routines WHERE kind=? AND enabled=1 AND preset!='manual' AND (next_run_at<=? OR (? AND next_run_at IS NULL)) ORDER BY created_at,rowid")?.query_map(rusqlite::params![kind,now,startup],|r|r.get(0))?.collect::<rusqlite::Result<_>>()?)
    }
    fn next_run(&self, _schedule: &str, from: i64) -> Result<Option<i64>, String> {
        Ok(Some((from / 60_000 + 1) * 60_000))
    }
    fn updating(&self) -> bool {
        self.updating.load(Ordering::SeqCst)
    }
}
struct Fixture {
    directory: PathBuf,
    clock: Arc<AtomicI64>,
    updating: Arc<AtomicBool>,
}
impl Fixture {
    fn new() -> Self {
        let directory = std::env::temp_dir().join(format!(
            "palmagent-runtime-test-{}-{}",
            std::process::id(),
            palmagent_runtime::platform::unique_id().unwrap()
        ));
        std::fs::create_dir(&directory).unwrap();
        let connection = Connection::open(directory.join("db")).unwrap();
        connection.execute_batch("PRAGMA journal_mode=WAL;
            CREATE TABLE repos (id TEXT PRIMARY KEY,path TEXT NOT NULL,default_base_ref TEXT NOT NULL,vcs TEXT NOT NULL);
            INSERT INTO repos VALUES ('space','/fixture','HEAD','none');
            CREATE TABLE routines (id TEXT PRIMARY KEY,repo_id TEXT NOT NULL REFERENCES repos(id),kind TEXT NOT NULL,script_json TEXT,
                agent TEXT NOT NULL,title TEXT,prompt TEXT NOT NULL,permission TEXT NOT NULL,model TEXT,effort TEXT,preset TEXT NOT NULL,schedule TEXT NOT NULL,
                enabled INTEGER NOT NULL,last_run_at INTEGER,next_run_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
            CREATE TABLE routine_runs (id INTEGER PRIMARY KEY AUTOINCREMENT,routine_id TEXT NOT NULL,fired_at INTEGER NOT NULL,status TEXT NOT NULL,task_id TEXT,note TEXT,result_json TEXT,dispatch_json TEXT);").unwrap();
        Self {
            directory,
            clock: Arc::new(AtomicI64::new(1_800_000)),
            updating: Arc::new(AtomicBool::new(false)),
        }
    }
    fn repository(&self) -> SqliteRepository {
        SqliteRepository::open(&self.directory.join("db")).unwrap()
    }
    fn environment(&self) -> Clock {
        Clock {
            database: self.directory.join("db"),
            now: self.clock.clone(),
            updating: self.updating.clone(),
            ids: AtomicU64::new(1),
        }
    }
    fn service(&self) -> Service {
        Service::new(Box::new(self.repository()), Box::new(self.environment())).unwrap()
    }
    fn connection(&self) -> Connection {
        Connection::open(self.directory.join("db")).unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.directory);
    }
}
fn create(service: &mut Service, preset: &str) -> String {
    service.create(json!({"repoId":"space","kind":"script","script":{"command":"true","timeoutSeconds":99},"preset":preset})).unwrap()["routine"]["id"].as_str().unwrap().to_owned()
}
fn launch(service: &mut Service, routine: &str) -> i64 {
    let (_, jobs) = service.run(routine).unwrap();
    let [Job::Prepare { id, .. }] = jobs.as_slice() else {
        panic!("expected one preparation")
    };
    let id = *id;
    service.complete(Completion::Prepared(
        id,
        Ok(Prepared {
            cwd: "/fixture".into(),
            worktree: None,
        }),
    ));
    let jobs = service.reconcile(false);
    assert!(matches!(jobs.as_slice(), [Job::Launch { id: launched, .. }] if *launched == id));
    service.complete(Completion::Launched(id));
    id
}

#[test]
fn preserves_script_validation_cadence_and_patch_defaults() {
    let fixture = Fixture::new();
    let mut service = fixture.service();
    let id = create(&mut service, "hourly");
    let before = service.get(&id).unwrap();
    assert_eq!(before.schedule, "0 * * * *");
    assert_eq!(before.next_run_at, Some(1_860_000));
    let patched = service
        .update(
            &id,
            json!({"script":{"command":"  printf ok  "},"title":""}),
        )
        .unwrap();
    assert_eq!(
        patched["routine"]["script"],
        json!({"command":"printf ok","timeoutSeconds":99})
    );
    assert!(patched["routine"].get("title").is_none());
    for input in [
        json!({"agent":"claude"}),
        json!({"prompt":"hello"}),
        json!({"repoId":"other"}),
        json!({"script":{"command":" "}}),
        json!({"hour":24}),
    ] {
        assert_eq!(
            service.update(&id, input).unwrap_err().kind,
            ErrorKind::InvalidInput
        );
    }
    service
        .update(&id, json!({"preset":"weekly","hour":10,"dayOfWeek":2}))
        .unwrap();
    assert_eq!(service.get(&id).unwrap().schedule, "0 10 * * 2");
    service.update(&id, json!({"hour":12})).unwrap();
    assert_eq!(service.get(&id).unwrap().schedule, "0 12 * * 2");
    service.update(&id, json!({"enabled":false})).unwrap();
    assert!(service.get(&id).unwrap().next_run_at.is_none());
    service
        .update(&id, json!({"enabled":true,"preset":"manual"}))
        .unwrap();
    assert!(service.get(&id).unwrap().next_run_at.is_none());
}

#[test]
fn uncertain_launch_is_only_inspected_and_completed_results_survive_sqlite_contention() {
    let fixture = Fixture::new();
    let mut service = fixture.service();
    let id = create(&mut service, "hourly");
    let cadence = service.get(&id).unwrap().next_run_at;
    let run = launch(&mut service, &id);
    assert_eq!(
        service.get(&id).unwrap().next_run_at,
        cadence,
        "manual runs preserve cadence"
    );
    for _ in 0..3 {
        assert!(
            matches!(service.reconcile(true).as_slice(), [Job::Inspect { id, .. }] if *id == run)
        );
        service.complete(Completion::Inspected(run, None));
        assert!(
            service.reconcile(false).is_empty(),
            "no hot-loop inspection or replay"
        );
    }
    assert_eq!(service.run(&id).unwrap_err().kind, ErrorKind::Conflict);
    assert_eq!(service.remove(&id).unwrap_err().kind, ErrorKind::Conflict);
    let connection = fixture.connection();
    connection.execute_batch("BEGIN IMMEDIATE").unwrap();
    service.complete(Completion::Inspected(
        run,
        Some(json!({"status":"succeeded","finishedAt":1_800_010,"output":"ok","exitCode":0})),
    ));
    assert!(service.reconcile(true).is_empty());
    assert_eq!(
        service.active(),
        1,
        "a result awaiting persistence retains its slot"
    );
    connection.execute_batch("ROLLBACK").unwrap();
    assert!(matches!(service.reconcile(true).as_slice(), [Job::Acknowledge { id }] if *id == run));
    service.complete(Completion::Acknowledged(run, false));
    assert!(matches!(
        service.reconcile(true).as_slice(),
        [Job::Acknowledge { .. }]
    ));
    service.complete(Completion::Acknowledged(run, true));
    assert_eq!(service.active(), 0);
    assert_eq!(service.runs(&id).unwrap()["runs"][0]["output"], "ok");
    assert!(service.run(&id).is_ok());
}

#[test]
fn admission_and_cadence_rollback_together_before_any_launch() {
    let fixture = Fixture::new();
    let mut service = fixture.service();
    let id = create(&mut service, "hourly");
    let original = serde_json::to_value(service.get(&id).unwrap()).unwrap();
    fixture.connection().execute_batch("CREATE TRIGGER reject_run BEFORE INSERT ON routine_runs BEGIN SELECT RAISE(ABORT,'unavailable'); END;").unwrap();
    fixture.clock.store(1_900_000, Ordering::SeqCst);
    assert_eq!(service.run(&id).unwrap_err().kind, ErrorKind::Unavailable);
    assert_eq!(
        serde_json::to_value(service.get(&id).unwrap()).unwrap(),
        original
    );
    assert_eq!(service.active(), 0);
    assert!(service.reconcile(true).is_empty());
    assert_eq!(service.runs(&id).unwrap()["runs"], json!([]));
}

#[test]
fn scheduled_capacity_and_maintenance_preserve_admission_rules() {
    let fixture = Fixture::new();
    let mut service = fixture.service();
    let ids: Vec<_> = (0..5).map(|_| create(&mut service, "hourly")).collect();
    fixture.clock.store(1_860_000, Ordering::SeqCst);
    fixture.updating.store(true, Ordering::SeqCst);
    assert!(service.reconcile(true).is_empty());
    assert_eq!(
        service.run(&ids[0]).unwrap_err().kind,
        ErrorKind::Unavailable
    );
    fixture.updating.store(false, Ordering::SeqCst);
    assert_eq!(service.reconcile(true).len(), 4);
    assert_eq!(service.active(), 4);
    let runs: Vec<Value> = ids
        .iter()
        .map(|id| service.runs(id).unwrap()["runs"][0].clone())
        .collect();
    assert_eq!(runs.iter().filter(|r| r["status"] == "running").count(), 4);
    assert_eq!(runs.iter().filter(|r| r["status"] == "skipped").count(), 1);
    for id in ids {
        assert_eq!(service.get(&id).unwrap().next_run_at, Some(1_920_000));
    }
}

#[test]
fn runtime_restart_skips_script_backlog_and_coordinator_restart_skips_agent_backlog() {
    let fixture = Fixture::new();
    let mut service = fixture.service();
    let id = create(&mut service, "hourly");
    let run = launch(&mut service, &id);
    fixture.connection().execute_batch("INSERT INTO routines SELECT 'agent-routine',repo_id,'agent',NULL,agent,title,'prompt',permission,model,effort,preset,schedule,enabled,last_run_at,next_run_at,created_at,updated_at FROM routines LIMIT 1;").unwrap();
    drop(service);
    fixture.clock.store(2_000_000, Ordering::SeqCst);
    let mut restarted = fixture.service();
    assert_eq!(restarted.active(), 1);
    assert!(
        matches!(restarted.reconcile(true).as_slice(), [Job::Inspect { id, .. }] if *id == run)
    );
    let history = restarted.runs(&id).unwrap();
    assert_eq!(history["runs"][0]["status"], "skipped");
    assert_eq!(history["runs"][0]["reason"], "missed_while_down");
    let agent_next: i64 = fixture
        .connection()
        .query_row(
            "SELECT next_run_at FROM routines WHERE id='agent-routine'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(agent_next, 1_860_000);
    restarted.agent_tick(false).unwrap(); // Runtime replacement with a surviving API coordinator.
    assert_eq!(
        restarted.runs("agent-routine").unwrap()["runs"][0]["reason"],
        "missed_while_down"
    );
    assert!(restarted.pending_dispatch().unwrap().is_none());
    assert_eq!(fixture.repository().list().unwrap().len(), 2);
}

#[test]
fn agent_schedule_admits_one_immutable_task_request_across_restart_and_edit() {
    let fixture = Fixture::new();
    let mut service = fixture.service();
    service.agent_tick(true).unwrap();
    let created = service.create(json!({"repoId":"space","agent":"codex","prompt":"first","preset":"hourly","title":"Report","model":"chosen","effort":"low"})).unwrap();
    let id = created["routine"]["id"].as_str().unwrap();
    assert_eq!(created["routine"]["permission"], "workspace-write");
    assert!(created["routine"].get("script").is_none());
    fixture.clock.store(1_860_000, Ordering::SeqCst);
    fixture.updating.store(true, Ordering::SeqCst);
    service.agent_tick(false).unwrap();
    assert!(service.pending_dispatch().unwrap().is_none());
    fixture.updating.store(false, Ordering::SeqCst);
    fixture.connection().execute_batch("CREATE TRIGGER reject_run BEFORE INSERT ON routine_runs BEGIN SELECT RAISE(ABORT,'unavailable'); END;").unwrap();
    assert!(service.agent_tick(false).is_err());
    assert_eq!(service.get(id).unwrap().next_run_at, Some(1_860_000));
    fixture
        .connection()
        .execute_batch("DROP TRIGGER reject_run")
        .unwrap();
    service.agent_tick(false).unwrap();
    service.agent_tick(false).unwrap();
    let dispatch = service.pending_dispatch().unwrap().unwrap();
    assert_eq!(dispatch.task.prompt, "first");
    assert_eq!(dispatch.task.title, "⏱ Report");
    assert!(dispatch.task.isolate);
    assert_eq!(dispatch.task.model.as_deref(), Some("chosen"));
    assert_eq!(dispatch.task.effort.as_deref(), Some("low"));
    service
        .update(id, json!({"prompt":"edited","enabled":false}))
        .unwrap();
    assert_eq!(service.remove(id).unwrap_err().kind, ErrorKind::Conflict);
    assert_eq!(service.stop(id).unwrap_err().kind, ErrorKind::InvalidInput);
    drop(service);
    let mut service = fixture.service();
    service.agent_tick(true).unwrap();
    let recovered = service.pending_dispatch().unwrap().unwrap();
    assert_eq!(
        serde_json::to_value(&dispatch).unwrap(),
        serde_json::to_value(&recovered).unwrap()
    );
    let task_id = format!("t_{}", recovered.task.client_request_id);
    service
        .settle_dispatch(dispatch.id, Some(&task_id), None)
        .unwrap();
    service
        .settle_dispatch(dispatch.id, None, Some("stale receipt"))
        .unwrap();
    assert!(service.pending_dispatch().unwrap().is_none());
    let history = service.runs(id).unwrap();
    assert_eq!(history["runs"].as_array().unwrap().len(), 1);
    assert_eq!(history["runs"][0]["taskId"], task_id);
    assert_eq!(history["runs"][0]["status"], "fired");
    assert!(history["runs"][0].get("note").is_none());
    let (manual, _) = service.run(id).unwrap();
    assert_eq!(manual["dispatch"]["task"]["prompt"], "edited");
    assert!(manual["routine"].get("nextRunAt").is_none());
    service
        .settle_dispatch(
            manual["dispatch"]["id"].as_i64().unwrap(),
            None,
            Some("could not create worktree"),
        )
        .unwrap();
    assert_eq!(
        service.runs(id).unwrap()["runs"][0]["note"],
        "could not create worktree"
    );
    service.remove(id).unwrap();
}

#[test]
fn telemetry_records_success_and_failed_transaction_without_changing_rollback() {
    let fixture = Fixture::new();
    let preference = fixture.directory.join("telemetry.json");
    std::fs::write(&preference, json!({"schemaVersion":3,"enabled":true,"disclosed":true,"revision":"00000000-0000-4000-8000-000000000001"}).to_string()).unwrap();
    let measurements = palmagent_runtime::platform::telemetry::Measurements::new(preference);
    measurements.tick(0);
    let mut service = Service::new(
        Box::new(fixture.repository().measured(measurements.clone())),
        Box::new(fixture.environment()),
    )
    .unwrap();
    let id = create(&mut service, "manual");
    fixture.connection().execute_batch("CREATE TRIGGER reject_run BEFORE INSERT ON routine_runs BEGIN SELECT RAISE(ABORT,'private failure'); END;").unwrap();
    assert_eq!(service.run(&id).unwrap_err().kind, ErrorKind::Unavailable);
    assert!(
        service.runs(&id).unwrap()["runs"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    let snapshot = measurements.snapshot();
    for outcome in ["success", "error"] {
        assert!(snapshot["points"].as_array().unwrap().iter().any(
            |p| p["attributes"]["operation"] == "routine.storage.write"
                && p["attributes"]["outcome"] == outcome
                && p["count"].as_u64().unwrap() > 0
        ));
    }
    assert!(!snapshot.to_string().contains("private failure"));
    assert!(!snapshot.to_string().contains(&id));
}

#[test]
fn application_outcomes_preserve_http_error_contract() {
    use axum::response::IntoResponse;
    use palmagent_runtime::modules::routines::application::Error;
    for (kind, status) in [
        (ErrorKind::InvalidInput, 400),
        (ErrorKind::NotFound, 404),
        (ErrorKind::Conflict, 409),
        (ErrorKind::Unavailable, 503),
    ] {
        let response = Error {
            kind,
            message: "unchanged diagnostic".into(),
        }
        .into_response();
        assert_eq!(response.status().as_u16(), status);
    }
}
