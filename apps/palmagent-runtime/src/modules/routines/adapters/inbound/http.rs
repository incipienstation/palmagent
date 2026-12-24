//! Axum is an inbound adapter. Requests enqueue use cases; disconnecting does not revoke admission.
use crate::modules::routines::{
    api::{Action, Error, ErrorKind},
    application::Completion,
};
use crate::platform::telemetry::Measurements;
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use palmagent_telemetry::Measurement;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};

pub enum Message {
    Request(
        Action,
        oneshot::Sender<Result<Value, Error>>,
        Option<Measurement>,
    ),
    Completed(Completion),
    Tick,
    Shutdown,
}

#[derive(Clone)]
pub struct Client {
    pub completions: tokio::sync::watch::Sender<()>,
    sender: mpsc::Sender<Message>,
    measurements: Measurements,
}
impl Client {
    pub fn new(sender: mpsc::Sender<Message>, measurements: Measurements) -> Self {
        Self {
            completions: tokio::sync::watch::channel(()).0,
            sender,
            measurements,
        }
    }
    pub async fn request(&self, action: Action) -> Result<Value, Error> {
        let (send, receive) = oneshot::channel();
        let queue = action
            .operation()
            .and_then(|_| self.measurements.begin("routine.queue"));
        if let Err(error) = self.sender.try_send(Message::Request(action, send, queue)) {
            if let Message::Request(_, _, queue) = error.into_inner() {
                self.measurements.finish(queue, false);
            }
            return Err(Error::busy());
        }
        tokio::time::timeout(std::time::Duration::from_secs(10), receive)
            .await
            .map_err(|_| Error::busy())?
            .map_err(|_| Error::busy())?
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (
            match self.kind {
                ErrorKind::InvalidInput => StatusCode::BAD_REQUEST,
                ErrorKind::NotFound => StatusCode::NOT_FOUND,
                ErrorKind::Conflict => StatusCode::CONFLICT,
                ErrorKind::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
            },
            Json(json!({"error":self.message})),
        )
            .into_response()
    }
}

fn body(value: Result<Json<Value>, JsonRejection>) -> Result<Value, Error> {
    value
        .map(|Json(value)| value)
        .map_err(|_| Error::bad("Invalid JSON request"))
}
#[derive(serde::Deserialize)]
struct Tick {
    startup: bool,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct DispatchReceipt {
    #[serde(default)]
    include_next: bool,
    task_id: Option<String>,
    note: Option<String>,
}
pub fn router(client: Client) -> Router {
    Router::new()
        .route("/health", get(|State(client): State<Client>| async move { client.request(Action::Status).await.map(Json) }))
        .route("/telemetry", get(|State(client): State<Client>| async move { client.request(Action::Telemetry).await.map(Json) }))
        .route("/v1/agent-dispatch", get(|State(client): State<Client>| async move {
            client.request(Action::NextDispatch).await.map(Json)
        }).post(|State(client): State<Client>, Json(tick): Json<Tick>| async move {
            client.request(Action::AgentTick { startup: tick.startup }).await.map(Json)
        }))
        .route("/v1/agent-dispatch/{id}", post(|State(client): State<Client>, Path(id): Path<i64>, Json(receipt): Json<DispatchReceipt>| async move {
            client.request(Action::SettleDispatch { id, task_id: receipt.task_id, note: receipt.note, include_next: receipt.include_next }).await.map(Json)
        }))
        .route("/v1/routines", get(|State(client): State<Client>| async move { client.request(Action::List).await.map(Json) })
            .post(|State(client): State<Client>, input: Result<Json<Value>, JsonRejection>| async move {
                client.request(Action::Create(body(input)?)).await.map(|value| (StatusCode::CREATED, Json(value)))
            }))
        .route("/v1/routines/{id}", get(|State(client): State<Client>, Path(id): Path<String>| async move { client.request(Action::Get(id)).await.map(Json) })
            .patch(|State(client): State<Client>, Path(id): Path<String>, input: Result<Json<Value>, JsonRejection>| async move { client.request(Action::Update(id, body(input)?)).await.map(Json) })
            .delete(|State(client): State<Client>, Path(id): Path<String>| async move { client.request(Action::Remove(id)).await.map(Json) }))
        .route("/v1/routines/{id}/runs", get(|State(client): State<Client>, Path(id): Path<String>| async move { client.request(Action::Runs(id)).await.map(Json) }))
        .route("/v1/routines/{id}/run", post(|State(client): State<Client>, Path(id): Path<String>| async move { client.request(Action::Run(id)).await.map(Json) }))
        .route("/v1/routines/{id}/stop", post(|State(client): State<Client>, Path(id): Path<String>| async move {
            let mut completions=client.completions.subscribe();
            client.request(Action::Stop(id.clone())).await?;
            let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(10);
            loop {
                let state = client.request(Action::Pending(id.clone())).await?;
                if state["pending"] == false { return Ok::<_, Error>(Json(json!({"routine":state["routine"]}))); }
                tokio::time::timeout_at(deadline, completions.changed()).await
                    .map_err(|_| Error::busy())?.map_err(|_| Error::busy())?;
                client.request(Action::Stop(id.clone())).await?;
            }
        }))
        .layer(DefaultBodyLimit::max(1_048_576)).with_state(client)
}
