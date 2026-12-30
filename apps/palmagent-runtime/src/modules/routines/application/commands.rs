//! Inbound application commands, independent of HTTP and queue transport.
use serde_json::{Value, json};

pub enum Action {
    Status,
    AgentTick {
        startup: bool,
    },
    NextDispatch,
    SettleDispatch {
        id: i64,
        task_id: Option<String>,
        note: Option<String>,
        include_next: bool,
    },
    Telemetry,
    List,
    Get(String),
    Create(Value),
    Update(String, Value),
    Remove(String),
    Run(String),
    Stop(String),
    Runs(String),
    Pending(String),
}
impl Action {
    pub fn command(self) -> Value {
        match self {
            Self::Status | Self::Telemetry => unreachable!("local application request"),
            Self::AgentTick { startup } => json!({"op":"agentTick","startup":startup}),
            Self::NextDispatch => json!({"op":"nextDispatch"}),
            Self::SettleDispatch {
                id,
                task_id,
                note,
                include_next,
            } => {
                json!({"op":"settleDispatch","run":id,"taskId":task_id,"note":note,"includeNext":include_next})
            }
            Self::List => json!({"op":"list"}),
            Self::Get(id) => json!({"op":"get","id":id}),
            Self::Runs(id) => json!({"op":"runs","id":id}),
            Self::Create(input) => json!({"op":"create","input":input}),
            Self::Update(id, input) => json!({"op":"update","id":id,"input":input}),
            Self::Remove(id) => json!({"op":"remove","id":id}),
            Self::Run(id) => json!({"op":"run","id":id}),
            Self::Stop(id) => json!({"op":"stop","id":id}),
            Self::Pending(id) => json!({"op":"pending","id":id}),
        }
    }
    pub fn operation(&self) -> Option<&'static str> {
        match self {
            Self::Status
            | Self::Telemetry
            | Self::Pending(_)
            | Self::AgentTick { .. }
            | Self::NextDispatch
            | Self::SettleDispatch { .. } => None,
            Self::List | Self::Get(_) | Self::Runs(_) => Some("routine.read"),
            Self::Create(_) => Some("routine.create"),
            Self::Update(_, _) => Some("routine.update"),
            Self::Remove(_) => Some("routine.remove"),
            Self::Run(_) => Some("routine.run"),
            Self::Stop(_) => Some("routine.stop"),
        }
    }
}
