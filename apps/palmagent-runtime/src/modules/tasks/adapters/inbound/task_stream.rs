use crate::modules::tasks::application::committed_events::{
    Failure, Page, Repository, Subscription,
};
use std::{sync::Arc, time::Duration};
use tokio::sync::{Semaphore, mpsc};
use tokio_stream::wrappers::ReceiverStream;
use tonic::{Request, Response, Status};

mod wire {
    tonic::include_proto!("palmagent.tasks.v1");
}
use wire::task_events_server::{TaskEvents, TaskEventsServer};
use wire::{CommittedEvent, EventBatch, HistoryCursor};

type Open = dyn Fn(Option<&str>) -> Result<Box<dyn Repository>, Failure> + Send + Sync;
const POLL: Duration = Duration::from_millis(25);
const HEARTBEAT: Duration = Duration::from_secs(5);

pub struct Service {
    open: Arc<Open>,
    capacity: Arc<Semaphore>,
}

pub fn service(
    open: impl Fn(Option<&str>) -> Result<Box<dyn Repository>, Failure> + Send + Sync + 'static,
) -> TaskEventsServer<Service> {
    TaskEventsServer::new(Service {
        open: Arc::new(open),
        capacity: Arc::new(Semaphore::new(8)),
    })
    .max_decoding_message_size(4096)
}

fn batch(page: Page) -> EventBatch {
    EventBatch {
        through: page.through,
        events: page
            .events
            .into_iter()
            .map(|e| CommittedEvent {
                seq: e.seq,
                kind: e.kind,
                timestamp_ms: e.timestamp_ms,
                payload_json: e.payload_json,
            })
            .collect(),
    }
}

fn status(error: Failure) -> Status {
    match error {
        Failure::Missing => Status::not_found("project Task not found"),
        Failure::Cursor => Status::out_of_range("cursor outside committed history"),
        Failure::Gap => Status::data_loss("non-contiguous Task history"),
        Failure::Oversized => Status::resource_exhausted("event exceeds stream limit"),
        Failure::Unavailable => Status::unavailable("cannot read Task history"),
    }
}

#[tonic::async_trait]
impl TaskEvents for Service {
    type SubscribeStream = ReceiverStream<Result<EventBatch, Status>>;

    async fn subscribe(
        &self,
        request: Request<wire::Subscription>,
    ) -> Result<Response<Self::SubscribeStream>, Status> {
        let wire::Subscription {
            task_id,
            after_seq,
            follow,
        } = request.into_inner();
        if task_id.is_empty() || after_seq < 0 {
            return Err(Status::invalid_argument("invalid Task subscription"));
        }
        self.run(move |open, send| {
            let subscription = Subscription {
                task: task_id,
                after: after_seq,
                follow,
            };
            open(None).and_then(|mut reader| {
                subscription.run(
                    reader.as_mut(),
                    |page| send.blocking_send(Ok(batch(page))).is_ok(),
                    || {
                        std::thread::sleep(POLL);
                        !send.is_closed()
                    },
                )
            })
        })
    }

    type WatchHistoryStream = ReceiverStream<Result<HistoryCursor, Status>>;

    async fn watch_history(
        &self,
        request: Request<wire::HistoryRequest>,
    ) -> Result<Response<Self::WatchHistoryStream>, Status> {
        let wire::HistoryRequest {
            task_id,
            after_seq,
            database_id,
        } = request.into_inner();
        if task_id.is_empty() || after_seq < 0 || database_id.is_empty() {
            return Err(Status::invalid_argument("invalid history subscription"));
        }
        self.run(move |open, send| {
            let mut reader = open(Some(&database_id))?;
            let mut previous = after_seq;
            let mut sent_at = None;
            while !send.is_closed() {
                let through = reader.head(&task_id)?;
                if through < previous {
                    return Err(Failure::Cursor);
                }
                if through > previous
                    || sent_at.is_none_or(|at: std::time::Instant| at.elapsed() >= HEARTBEAT)
                {
                    if send.blocking_send(Ok(HistoryCursor { through })).is_err() {
                        break;
                    }
                    previous = through;
                    sent_at = Some(std::time::Instant::now());
                }
                std::thread::sleep(POLL);
            }
            Ok(())
        })
    }
}

impl Service {
    fn run<T: Send + 'static>(
        &self,
        work: impl FnOnce(&Open, &mpsc::Sender<Result<T, Status>>) -> Result<(), Failure>
        + Send
        + 'static,
    ) -> Result<Response<ReceiverStream<Result<T, Status>>>, Status> {
        let permit = self
            .capacity
            .clone()
            .try_acquire_owned()
            .map_err(|_| Status::resource_exhausted("too many Task streams"))?;
        let open = self.open.clone();
        let (send, receive) = mpsc::channel(1);
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            let result = work(open.as_ref(), &send);
            if let Err(error) = result {
                let _ = send.blocking_send(Err(status(error)));
            }
        });
        Ok(Response::new(ReceiverStream::new(receive)))
    }
}
