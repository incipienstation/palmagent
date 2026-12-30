//! Product admission, cadence and rollback tests live with the Go scheduler.
//! Keep the native protocol, error mapping and telemetry boundary covered here.
use palmagent_runtime::modules::routines::application::{Decision, ErrorKind, Job};
use serde_json::json;

#[test]
fn storage_receipts_report_only_child_durations_and_outcomes() {
    let directory = std::env::temp_dir().join(format!(
        "palmagent-routine-{}",
        palmagent_runtime::platform::unique_id().unwrap()
    ));
    std::fs::create_dir(&directory).unwrap();
    let preference = directory.join("telemetry.json");
    std::fs::write(&preference, json!({"schemaVersion":3,"enabled":true,"disclosed":true,"revision":"00000000-0000-4000-8000-000000000001"}).to_string()).unwrap();
    let measurements = palmagent_runtime::platform::telemetry::Measurements::new(preference);
    measurements.tick(0);
    let sample = measurements.begin("routine.storage.write");
    let reply: Decision = serde_json::from_value(json!({
        "value":null,"active":1,"revision":3,"retry":false,
        "jobs":[{"kind":"launch","id":7,"routineId":"private-id","cwd":"/fixture",
                 "script":{"command":"private command","timeoutSeconds":60}}],
        "writes":[{"micros":932,"success":true},{"micros":7000,"success":false}]
    }))
    .unwrap();
    assert!(matches!(reply.jobs.as_slice(), [Job::Launch { id: 7, .. }]));
    measurements.child_writes(sample, reply.writes.iter().map(|w| (w.micros, w.success)));
    let snapshot = measurements.snapshot();
    for outcome in ["success", "error"] {
        assert!(snapshot["points"].as_array().unwrap().iter().any(
            |p| p["attributes"]["operation"] == "routine.storage.write"
                && p["attributes"]["outcome"] == outcome
                && p["count"].as_u64().unwrap() > 0
        ));
    }
    assert!(!snapshot.to_string().contains("private"));
    std::fs::remove_dir_all(directory).unwrap();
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
