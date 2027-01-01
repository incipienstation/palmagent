//! Optional host measurements. Only fixed aggregates go to the installation's
//! private exporter. No terminal ID, shell output or network endpoint is used.
use crate::platform;
use palmagent_telemetry::{Measurement, Telemetry};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::UnixStream,
    time,
};

pub struct Startup(Telemetry, Option<Measurement>);

impl Startup {
    pub fn begin() -> Self {
        let path = std::env::var_os("PALMAGENT_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("/nonexistent"))
            .join("telemetry.json");
        let mut metrics = Telemetry::new(path);
        metrics.tick(1);
        let start = metrics.begin("terminal.start", 1);
        Self(metrics, start)
    }

    pub fn ready(self, directory: &Path) {
        let Self(mut metrics, start) = self;
        metrics.finish(start, true);
        let Some(data) = directory.parent().map(PathBuf::from) else {
            return;
        };
        tokio::spawn(async move {
            let mut sample = time::interval(Duration::from_secs(15));
            sample.set_missed_tick_behavior(time::MissedTickBehavior::Skip);
            let mut ticks = 0;
            loop {
                sample.tick().await;
                metrics.tick(1);
                if ticks == 0
                    && let Some(batch) = metrics.drain()
                {
                    let _ = time::timeout(Duration::from_secs(1), send(&data, batch)).await;
                }
                ticks = (ticks + 1) % 4;
            }
        });
    }
}

async fn send(data: &Path, batch: serde_json::Value) -> anyhow::Result<()> {
    let path = platform::socket(data)?;
    platform::private(&path)?;
    let mut stream = UnixStream::connect(path).await?;
    let payload = serde_json::json!({
        "version":env!("PALMAGENT_PRODUCT_VERSION"),"telemetry":batch
    })
    .to_string();
    let message = format!(
        "POST /telemetry/terminal HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{payload}",
        payload.len()
    );
    stream.write_all(message.as_bytes()).await?;
    stream.read_u8().await?;
    Ok(())
}
