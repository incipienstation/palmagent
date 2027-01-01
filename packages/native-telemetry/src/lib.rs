//! Native measurements, aggregated in memory. The web process transports allowlisted deltas.
//! No network calls, identifiers, paths, command lines, or raw errors enter metric samples.
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    path::PathBuf,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const CONTRACT: &str = include_str!("../../shared/src/telemetry-contract.json");
fn millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn bucket(n: usize) -> &'static str {
    match n {
        0 => "0",
        1 => "1",
        2..=4 => "2-4",
        5..=8 => "5-8",
        9..=16 => "9-16",
        _ => "17+",
    }
}
#[derive(Clone, Serialize)]
pub struct Point {
    name: &'static str,
    attributes: BTreeMap<&'static str, &'static str>,
    count: u64,
    sum: f64,
    buckets: Vec<u64>,
}
/// Closed outcome taxonomy shared with the collector. Never attach raw errors or statuses.
#[derive(Clone, Copy)]
pub enum Outcome {
    Success,
    Error,
    Timeout,
    ClientError,
    Unavailable,
    Rejected,
    Cancelled,
}
impl Outcome {
    fn label(self) -> &'static str {
        match self {
            Self::Success => "success",
            Self::Error => "error",
            Self::Timeout => "timeout",
            Self::ClientError => "client_error",
            Self::Unavailable => "unavailable",
            Self::Rejected => "rejected",
            Self::Cancelled => "cancelled",
        }
    }
}
pub struct Measurement {
    start: Instant,
    operation: &'static str,
    concurrency: usize,
    epoch: u64,
}
pub struct Telemetry {
    preference: PathBuf,
    revision: Option<String>,
    checked: Instant,
    sampled: Instant,
    cpu: f64,
    epoch: u64,
    started: u64,
    bounds: Value,
    operations: Value,
    limit: usize,
    points: BTreeMap<String, Point>,
}
impl Telemetry {
    pub fn new(preference: PathBuf) -> Self {
        Self { preference, revision: None, checked: Instant::now() - Duration::from_secs(2),
            sampled: Instant::now(), cpu: cpu_seconds(), epoch: 0, started: millis(),
            bounds: serde_json::from_str::<Value>(CONTRACT).expect("checked telemetry contract")["bounds"].clone(),
            operations: serde_json::from_str::<Value>(CONTRACT).expect("checked telemetry contract")["operations"].clone(),
            limit: 32, points: BTreeMap::new() }
    }
    pub fn with_stream_limit(mut self, limit: usize) -> Self {
        self.limit = limit.clamp(1, 128);
        self
    }
    fn bounds_contract_operation(&self, operation: &str) -> bool {
        self.operations
            .as_array()
            .is_some_and(|values| values.iter().any(|value| value == operation))
    }
    fn choice(&self) -> Option<String> {
        let metadata = fs::symlink_metadata(&self.preference).ok()?;
        if !metadata.is_file() || metadata.len() > 4096 {
            return None;
        }
        let value: Value = serde_json::from_slice(&fs::read(&self.preference).ok()?).ok()?;
        if value["schemaVersion"] != 3 || value["enabled"] != true || value["disclosed"] != true {
            return None;
        }
        if value.as_object()?.len() != 4 {
            return None;
        }
        let revision = value["revision"].as_str()?;
        if revision.len() != 36
            || !revision.bytes().enumerate().all(|(i, c)| {
                if [8, 13, 18, 23].contains(&i) {
                    c == b'-'
                } else {
                    c.is_ascii_hexdigit()
                }
            })
        {
            return None;
        }
        Some(revision.into())
    }
    pub fn tick(&mut self, concurrency: usize) {
        if self.checked.elapsed() < Duration::from_secs(1) {
            return;
        }
        self.checked = Instant::now();
        let revision = self.choice();
        if revision != self.revision || millis().saturating_sub(self.started) > 600_000 {
            self.revision = revision;
            self.points.clear();
            self.epoch += 1;
            self.started = millis();
            self.cpu = cpu_seconds();
            self.sampled = Instant::now();
        }
        if self.revision.is_none() || self.sampled.elapsed() < Duration::from_secs(15) {
            return;
        }
        let cpu = cpu_seconds();
        self.observe(
            "palmagent.process.cpu.utilization",
            (cpu - self.cpu) / self.sampled.elapsed().as_secs_f64(),
            BTreeMap::from([("concurrency", bucket(concurrency))]),
            "cpu",
        );
        if let Some(rss) = current_rss() {
            self.observe(
                "palmagent.process.memory.usage",
                rss,
                BTreeMap::from([("concurrency", bucket(concurrency))]),
                "memory",
            );
        }
        self.cpu = cpu;
        self.sampled = Instant::now();
    }
    pub fn begin(&self, operation: &'static str, concurrency: usize) -> Option<Measurement> {
        self.revision.as_ref()?;
        if !self.bounds_contract_operation(operation) {
            return None;
        }
        Some(Measurement {
            start: Instant::now(),
            operation,
            concurrency,
            epoch: self.epoch,
        })
    }
    pub fn finish(&mut self, measurement: Option<Measurement>, success: bool) {
        self.finish_outcome(
            measurement,
            if success {
                Outcome::Success
            } else {
                Outcome::Error
            },
        );
    }
    pub fn finish_outcome(&mut self, measurement: Option<Measurement>, outcome: Outcome) {
        let Some(measurement) = measurement else {
            return;
        };
        self.finish_child(&measurement, measurement.start.elapsed(), outcome);
    }
    /// Attribute a child operation to the consent epoch and concurrency of
    /// the parent request. Child replies supply duration and outcome only.
    pub fn finish_child(&mut self, measurement: &Measurement, elapsed: Duration, outcome: Outcome) {
        if self.revision.is_none() || measurement.epoch != self.epoch {
            return;
        }
        self.observe(
            "palmagent.operation.duration",
            elapsed.as_secs_f64(),
            BTreeMap::from([
                ("concurrency", bucket(measurement.concurrency)),
                ("operation", measurement.operation),
                ("outcome", outcome.label()),
            ]),
            "duration",
        );
    }
    fn observe(
        &mut self,
        name: &'static str,
        value: f64,
        attributes: BTreeMap<&'static str, &'static str>,
        kind: &str,
    ) {
        let max = match kind {
            "duration" => 3600.0,
            "cpu" => 64.0,
            "memory" => 68719476736.0,
            _ => return,
        };
        if !value.is_finite() || value < 0.0 || value > max {
            return;
        }
        let bounds = self.bounds[kind].as_array().expect("checked histogram");
        let key = format!("{name}:{attributes:?}");
        if !self.points.contains_key(&key) && self.points.len() >= self.limit {
            return;
        }
        let point = self.points.entry(key).or_insert_with(|| Point {
            name,
            attributes,
            count: 0,
            sum: 0.0,
            buckets: vec![0; bounds.len() + 1],
        });
        if point.count >= 100_000 {
            return;
        }
        let index = bounds
            .iter()
            .position(|bound| value <= bound.as_f64().unwrap())
            .unwrap_or(bounds.len());
        point.buckets[index] += 1;
        point.count += 1;
        point.sum += value;
    }
    /// A short-lived host hands off each interval at most once. A new
    /// exporter must never replay measurements from a retained shell.
    pub fn drain(&mut self) -> Option<Value> {
        if self.points.is_empty() {
            return None;
        }
        let batch = self.snapshot();
        self.points.clear();
        self.started = millis();
        self.epoch += 1;
        (!batch.is_null()).then_some(batch)
    }
    pub fn snapshot(&self) -> Value {
        // Check again before releasing a snapshot, even inside the one-second collection poll.
        if self.revision.is_none() || self.choice() != self.revision {
            return Value::Null;
        }
        json!({ "schemaVersion": 1, "revision": self.revision, "epoch": self.epoch,
            "startedAt": self.started, "sampledAt": millis(), "points": self.points.values().collect::<Vec<_>>() })
    }
}
fn cpu_seconds() -> f64 {
    unsafe {
        let mut usage: libc::rusage = std::mem::zeroed();
        if libc::getrusage(libc::RUSAGE_SELF, &mut usage) != 0 {
            return 0.0;
        }
        (usage.ru_utime.tv_sec + usage.ru_stime.tv_sec) as f64
            + (usage.ru_utime.tv_usec + usage.ru_stime.tv_usec) as f64 / 1_000_000.0
    }
}
fn current_rss() -> Option<f64> {
    let data = fs::read_to_string("/proc/self/statm").ok()?;
    let pages: f64 = data.split_whitespace().nth(1)?.parse().ok()?;
    let size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    if size <= 0 {
        return None;
    }
    Some(pages * size as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_contract_has_the_same_boundaries_and_operations() {
        let contract: Value = serde_json::from_str(CONTRACT).unwrap();
        assert_eq!(contract["bounds"]["duration"][0], 0.001);
        assert!(
            contract["operations"]
                .as_array()
                .unwrap()
                .contains(&json!("daemon.launch"))
        );
        assert_eq!(
            [
                bucket(0),
                bucket(1),
                bucket(4),
                bucket(8),
                bucket(16),
                bucket(32)
            ],
            ["0", "1", "2-4", "5-8", "9-16", "17+"]
        );
    }
    #[test]
    fn resource_measurements_are_self_only_and_finite() {
        assert!(cpu_seconds().is_finite());
        assert!(current_rss().unwrap() > 0.0);
    }
}

#[cfg(test)]
mod consent_tests {
    use super::*;
    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "native-telemetry-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn path(&self) -> PathBuf {
            self.0.join("telemetry.json")
        }
        fn choice(&self, enabled: bool, revision: &str) {
            fs::write(
                self.path(),
                json!({"schemaVersion":3,"enabled":enabled,"disclosed":true,"revision":revision})
                    .to_string(),
            )
            .unwrap();
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    const REV: &str = "00000000-0000-4000-8000-000000000001";
    const NEXT: &str = "00000000-0000-4000-8000-000000000002";
    fn refresh(t: &mut Telemetry) {
        t.checked = Instant::now() - Duration::from_secs(2);
        t.tick(1);
    }
    #[test]
    fn consent_is_required_and_pending_measurements_cannot_cross_revisions() {
        let f = Fixture::new();
        let mut t = Telemetry::new(f.path());
        refresh(&mut t);
        assert!(t.begin("routine.run", 1).is_none());
        assert!(t.snapshot().is_null());
        f.choice(true, REV);
        refresh(&mut t);
        for outcome in [
            Outcome::Success,
            Outcome::Error,
            Outcome::Timeout,
            Outcome::ClientError,
            Outcome::Unavailable,
            Outcome::Rejected,
            Outcome::Cancelled,
        ] {
            let contract: Value = serde_json::from_str(CONTRACT).unwrap();
            assert!(
                contract["outcomes"]
                    .as_array()
                    .unwrap()
                    .contains(&json!(outcome.label()))
            );
            let measured = t.begin("http.read.transcript", 4);
            t.finish_outcome(measured, outcome);
            assert!(
                t.snapshot()["points"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|point| point["attributes"]["outcome"] == outcome.label())
            );
        }
        t.points.clear();
        let pending = t.begin("routine.run", 1);
        let completed = t.begin("routine.create", 1);
        t.finish(completed, true);
        assert_eq!(t.snapshot()["points"].as_array().unwrap().len(), 1);
        f.choice(false, NEXT);
        assert!(t.snapshot().is_null()); // Immediate release gate, before the periodic preference refresh.
        refresh(&mut t);
        assert!(t.points.is_empty());
        f.choice(true, NEXT);
        refresh(&mut t);
        t.finish(pending, true);
        assert!(t.points.is_empty());
        assert!(t.begin("private-command-or-path", 1).is_none());
        fs::write(f.path(), "malformed").unwrap();
        refresh(&mut t);
        assert!(t.snapshot().is_null());
    }
    #[test]
    fn resource_sampling_epochs_and_capacity_are_bounded() {
        let f = Fixture::new();
        f.choice(true, REV);
        let mut t = Telemetry::new(f.path()).with_stream_limit(3);
        refresh(&mut t);
        t.sampled = Instant::now() - Duration::from_secs(16);
        refresh(&mut t);
        assert!(
            t.points
                .values()
                .any(|p| p.name == "palmagent.process.cpu.utilization")
        );
        assert!(
            t.points
                .values()
                .any(|p| p.name == "palmagent.process.memory.usage")
        );
        // The two process metrics leave room for just the first operation stream.
        for operation in [
            "routine.read",
            "routine.create",
            "routine.update",
            "routine.remove",
            "routine.run",
            "routine.stop",
            "routine.queue",
            "routine.poll",
            "routine.storage.write",
        ] {
            let measurement = t
                .begin(operation, 1)
                .expect("allowlisted routine operation");
            t.finish(Some(measurement), true);
        }
        let repeat = t.begin("routine.read", 1);
        t.finish(repeat, true);
        let snapshot = t.snapshot();
        let points = snapshot["points"].as_array().unwrap();
        assert_eq!(points.len(), 3);
        let reads = points
            .iter()
            .find(|p| p["attributes"]["operation"] == "routine.read")
            .unwrap();
        assert_eq!(reads["count"], 2);
        let pending = t.begin("routine.run", 1);
        let epoch = t.epoch;
        t.started = millis() - 600_001;
        refresh(&mut t);
        t.finish(pending, true);
        assert!(t.epoch > epoch);
        assert!(t.points.is_empty());
    }
}
