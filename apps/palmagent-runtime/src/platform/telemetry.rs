//! Optional aggregate observations. No identifiers or network work enter this boundary.
pub use palmagent_telemetry::Outcome;
use palmagent_telemetry::{Measurement, Telemetry};
use serde_json::Value;
use std::{
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
};

#[derive(Clone)]
pub struct Measurements {
    aggregate: Arc<Mutex<Telemetry>>,
    active: Arc<AtomicUsize>,
    terminals: Arc<Mutex<Vec<Value>>>,
}
impl Measurements {
    pub fn new(preference: PathBuf) -> Self {
        Self {
            aggregate: Arc::new(Mutex::new(
                Telemetry::new(preference).with_stream_limit(128),
            )),
            active: Arc::new(AtomicUsize::new(0)),
            terminals: Arc::default(),
        }
    }
    pub fn tick(&self, active: usize) {
        self.set_active(active);
        self.refresh();
    }
    pub fn set_active(&self, active: usize) {
        self.active.store(active, Ordering::Relaxed);
    }
    pub fn refresh(&self) {
        if let Ok(mut aggregate) = self.aggregate.try_lock() {
            aggregate.tick(self.active.load(Ordering::Relaxed));
        }
    }
    pub fn begin(&self, operation: &'static str) -> Option<Measurement> {
        self.aggregate
            .try_lock()
            .ok()?
            .begin(operation, self.active.load(Ordering::Relaxed))
    }
    pub fn observe(&self, operation: &'static str, concurrency: usize) -> Observation {
        let measurement = self
            .aggregate
            .try_lock()
            .ok()
            .and_then(|aggregate| aggregate.begin(operation, concurrency));
        Observation {
            measurements: self.clone(),
            measurement,
        }
    }
    pub fn finish(&self, measurement: Option<Measurement>, success: bool) {
        if let Ok(mut aggregate) = self.aggregate.try_lock() {
            aggregate.finish(measurement, success);
        }
    }
    // Dedicated to the private application socket. The web exporter checks
    // the closed metric schema and consent revision again before upload.
    pub fn receive_terminal(&self, batch: Value) {
        let current = self.snapshot();
        if current.is_null() || batch["telemetry"]["revision"] != current["revision"] {
            return;
        }
        if let Ok(mut queue) = self.terminals.try_lock()
            && queue.len() < 16
        {
            queue.push(batch);
        }
    }
    pub fn export(&self, instance: &str) -> Value {
        let sample = self.snapshot();
        let mut terminals = self
            .terminals
            .lock()
            .map(|mut q| std::mem::take(&mut *q))
            .unwrap_or_default();
        terminals.retain(|b| !sample.is_null() && b["telemetry"]["revision"] == sample["revision"]);
        serde_json::json!({"version":env!("PALMAGENT_PRODUCT_VERSION"),
            "instance":instance, "telemetry":sample, "terminals":terminals})
    }
    pub fn snapshot(&self) -> Value {
        self.aggregate
            .try_lock()
            .map(|aggregate| aggregate.snapshot())
            .unwrap_or(Value::Null)
    }
    pub fn child_writes(
        &self,
        sample: Option<Measurement>,
        writes: impl Iterator<Item = (u64, bool)>,
    ) {
        if let Some(sample) = sample
            && let Ok(mut aggregate) = self.aggregate.try_lock()
        {
            for (micros, ok) in writes {
                aggregate.finish_child(
                    &sample,
                    std::time::Duration::from_micros(micros),
                    if ok { Outcome::Success } else { Outcome::Error },
                );
            }
        }
    }
}

/// A cancelled future contributes a terminal outcome without retaining request content.
pub struct Observation {
    measurements: Measurements,
    measurement: Option<Measurement>,
}
impl Observation {
    pub fn finish(mut self, outcome: Outcome) {
        self.record(outcome);
    }
    fn record(&mut self, outcome: Outcome) {
        let Some(measurement) = self.measurement.take() else {
            return;
        };
        if let Ok(mut aggregate) = self.measurements.aggregate.try_lock() {
            aggregate.finish_outcome(Some(measurement), outcome);
        }
    }
}
impl Drop for Observation {
    fn drop(&mut self) {
        self.record(Outcome::Cancelled);
    }
}
