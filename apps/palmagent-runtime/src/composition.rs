pub mod read_http;
pub mod standalone_update;
use crate::modules::routines::{
    adapters::{inbound::http::Message, outbound::hosts::Hosts},
    api::Action,
    application::{Completion, Decision, Error, Job},
};
use crate::platform::telemetry::Measurements;
use crate::platform::{self, scheduler::Scheduler};
use serde_json::{Value, json};
use std::{path::PathBuf, sync::Arc};
use tokio::sync::mpsc;

pub struct ObservationContext {
    pub completions: tokio::sync::watch::Sender<()>,
    pub instance: String,
    pub measurements: Measurements,
}

/// Last matched receipt from the child. This cache is only for observation
/// and dispatch. All business transitions run on the scheduler connection.
pub struct RoutineOwner {
    db: PathBuf,
    scheduler: Arc<Scheduler>,
    measurements: Measurements,
    pub revision: u64,
    active: usize,
    retry: bool,
    stopping: bool,
}
impl RoutineOwner {
    pub fn start(
        db: PathBuf,
        scheduler: Arc<Scheduler>,
        measurements: Measurements,
    ) -> anyhow::Result<Self> {
        let mut owner = Self {
            db,
            scheduler,
            measurements,
            revision: 0,
            active: 0,
            retry: false,
            stopping: false,
        };
        let mut jobs = Vec::new();
        owner
            .command(json!({"op":"startup"}), &mut jobs)
            .map_err(|_| anyhow::anyhow!("Routine recovery failed"))?;
        anyhow::ensure!(jobs.is_empty(), "Unexpected launch during routine recovery");
        Ok(owner)
    }
    pub fn active(&self) -> usize {
        self.active
    }
    fn command(&mut self, command: Value, jobs: &mut Vec<Job>) -> Result<Value, Error> {
        let updating = matches!(command["op"].as_str(), Some("tick" | "agentTick" | "run"))
            && platform::maintenance(&self.db);
        let sample = self.measurements.begin("routine.storage.write");
        let reply: Decision = self
            .scheduler
            .request(
                json!({"op":"policy","command":command,"now":platform::now(),"updating":updating}),
            )
            .map_err(|_| Error::busy())?;
        self.measurements.child_writes(
            sample,
            reply.writes.into_iter().map(|w| (w.micros, w.success)),
        );
        self.revision = reply.revision;
        self.active = reply.active;
        self.retry = reply.retry;
        if let Some(error) = reply.error {
            return Err(error);
        }
        jobs.extend(reply.jobs);
        Ok(reply.value)
    }
}

pub fn run_owner(
    mut service: RoutineOwner,
    mut receiver: mpsc::Receiver<Message>,
    sender: mpsc::Sender<Message>,
    hosts: Hosts,
    runtime: tokio::runtime::Handle,
    observations: ObservationContext,
) {
    let ObservationContext {
        instance,
        completions,
        measurements,
    } = observations;
    let mut workers = 0usize;
    while let Some(message) = receiver.blocking_recv() {
        measurements.set_active(service.active());
        let mut jobs = Vec::new();
        let before = (service.revision, service.active());
        let rearm = matches!(
            &message,
            Message::Tick | Message::Request(Action::AgentTick { .. }, ..) | Message::Completed(_)
        );
        let reason = match &message {
            Message::Completed(Completion::Launched(_)) => "inspect",
            Message::Completed(Completion::InspectionFailed(_)) => "retry",
            _ => "",
        };
        match message {
            Message::Shutdown => service.stopping = true,
            Message::Completed(completion) => {
                workers -= 1;
                if !service.stopping {
                    let timing = measurements.begin("routine.poll");
                    let outcome = service.command(completion.command(), &mut jobs);
                    measurements.finish(timing, outcome.is_ok());
                }
                completions.send_replace(());
            }
            Message::Tick => {
                if !service.stopping {
                    let timing = measurements.begin("routine.poll");
                    let outcome = service.command(json!({"op":"tick"}), &mut jobs);
                    measurements.finish(timing, outcome.is_ok());
                }
            }
            Message::Request(action, response, queue) => {
                measurements.finish(queue, !service.stopping);
                let timing = action.operation().and_then(|name| measurements.begin(name));
                if service.stopping {
                    measurements.finish(timing, false);
                    let _ = response.send(Err(Error::busy()));
                    continue;
                }
                let result = match action {
                    Action::Status => Ok(
                        json!({"protocol":1,"agentRoutines":1,"taskUsage":1,"taskActivityDetails":1,"taskTranscript":1,"taskTranscriptSteps":1,"taskReadHttp":1,"routineWriteHttp":1,"version":env!("PALMAGENT_PRODUCT_VERSION"),"sourceCommit":env!("PALMAGENT_SOURCE_COMMIT"),"instance":instance,"revision":service.revision,"activeScripts":service.active(),"stopping":service.stopping}),
                    ),
                    Action::Telemetry => Ok(
                        json!({"version":env!("PALMAGENT_PRODUCT_VERSION"),"instance":instance,"telemetry":measurements.snapshot()}),
                    ),
                    action => {
                        let settle = matches!(action, Action::SettleDispatch { .. });
                        service.command(action.command(),&mut jobs).map(|mut value| {
                            if settle {
                                value["status"]=json!({"instance":instance,"revision":service.revision,"activeScripts":service.active()});
                            }
                            value
                        })
                    }
                };
                measurements.finish(timing, result.is_ok());
                let _ = response.send(result);
            }
        }
        measurements.set_active(service.active());
        if !service.stopping && (rearm || before != (service.revision, service.active())) {
            let reason = if service.retry { "retry" } else { reason };
            // The transport terminates this owner if the scheduler disappears.
            let _ = service
                .scheduler
                .arm(&instance, service.revision, service.active(), reason);
        }
        // Hold the owner lock until every launched worker settles. Otherwise an
        // old launch could race the next owner's retained-admission inspection.
        if service.stopping && workers == 0 {
            break;
        }
        for job in jobs {
            workers += 1;
            let host = hosts.clone();
            let send = sender.clone();
            runtime.spawn_blocking(move || {
                let result = host.execute(job);
                let _ = send.blocking_send(Message::Completed(result));
            });
        }
    }
}
