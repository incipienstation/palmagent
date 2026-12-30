//! Revalidate retained script descriptors before executing a process.
use serde::{Deserialize, Serialize};

pub const DEFAULT_TIMEOUT: u64 = 300;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Script {
    pub command: String,
    #[serde(default = "default_timeout")]
    pub timeout_seconds: u64,
}
fn default_timeout() -> u64 {
    DEFAULT_TIMEOUT
}
impl Script {
    pub fn validate(&mut self) -> Result<(), String> {
        self.command = self.command.trim().to_owned();
        if self.command.is_empty() || self.command.encode_utf16().count() > 16_000 {
            return Err("Script command must contain 1-16000 characters".into());
        }
        if !(1..=3600).contains(&self.timeout_seconds) {
            return Err("Timeout must be 1-3600 seconds".into());
        }
        Ok(())
    }
}
