//! The retained host executes one-shot jobs issued by the leased Go owner.
//! Keep the descriptor and completion contracts independent of the transport.
pub mod commands;
pub mod retained;
use super::domain::Script;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Debug, Deserialize)]
pub struct Repo {
    pub path: String,
    pub base: String,
    pub vcs: String,
}
#[derive(Clone, Copy, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    InvalidInput,
    NotFound,
    Conflict,
    Unavailable,
}

#[derive(Debug, Deserialize)]
pub struct Error {
    pub kind: ErrorKind,
    pub message: String,
}
impl Error {
    pub fn bad(message: impl Into<String>) -> Self {
        Self {
            kind: ErrorKind::InvalidInput,
            message: message.into(),
        }
    }
    pub fn busy() -> Self {
        Self {
            kind: ErrorKind::Unavailable,
            message: "Application runtime is temporarily unavailable".into(),
        }
    }
}
#[derive(Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Job {
    Prepare {
        id: i64,
        repo: Repo,
        worktree_id: String,
    },
    Launch {
        id: i64,
        routine_id: String,
        cwd: String,
        worktree: Option<String>,
        script: Script,
    },
    Inspect {
        id: i64,
        routine_id: String,
        worktree: Option<String>,
    },
    Stop {
        id: i64,
    },
    Acknowledge {
        id: i64,
    },
}
#[derive(Debug, Serialize)]
pub struct Prepared {
    pub cwd: String,
    pub worktree: Option<String>,
}
#[derive(Debug)]
pub enum Completion {
    Prepared(i64, std::result::Result<Prepared, String>),
    Launched(i64),
    Inspected(i64, Option<Value>),
    InspectionFailed(i64),
    Acknowledged(i64, bool),
    Stopped(i64, bool),
}

impl Completion {
    pub fn command(self) -> Value {
        match self {
            Self::Prepared(id, Ok(prepared)) => {
                json!({"op":"complete","phase":"prepared","run":id,"prepared":prepared})
            }
            Self::Prepared(id, Err(note)) => {
                json!({"op":"complete","phase":"prepared","run":id,"note":note})
            }
            Self::Launched(id) => json!({"op":"complete","phase":"launched","run":id}),
            Self::Inspected(id, result) => {
                json!({"op":"complete","phase":"inspected","run":id,"result":result})
            }
            Self::InspectionFailed(id) => {
                json!({"op":"complete","phase":"inspectionFailed","run":id})
            }
            Self::Acknowledged(id, success) => {
                json!({"op":"complete","phase":"acknowledged","run":id,"success":success})
            }
            Self::Stopped(id, success) => {
                json!({"op":"complete","phase":"stopped","run":id,"success":success})
            }
        }
    }
}

#[derive(Deserialize)]
pub struct Decision {
    pub revision: u64,
    pub active: usize,
    pub retry: bool,
    pub value: Value,
    pub error: Option<Error>,
    #[serde(default)]
    pub jobs: Vec<Job>,
    #[serde(default)]
    pub writes: Vec<StorageObservation>,
}
#[derive(Deserialize)]
pub struct StorageObservation {
    pub micros: u64,
    pub success: bool,
}
