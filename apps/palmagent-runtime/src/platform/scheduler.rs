//! The scheduler shares the application lifetime. Its only unsolicited output
//! is a wake request. Never wait for queue capacity on the RPC reader thread.
use anyhow::{Context, Result, ensure};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    os::{fd::AsRawFd, unix::process::CommandExt},
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::Duration,
};

pub struct Scheduler {
    child: Child,
    channel: Mutex<(ChildStdin, mpsc::Receiver<Value>)>,
    closed: Arc<AtomicBool>,
}
impl Scheduler {
    pub fn start(
        release: &Path,
        data: &Path,
        db: &Path,
        lease: &fs::File,
        wake: impl Fn() + Send + 'static,
    ) -> Result<Self> {
        let target = match std::env::consts::ARCH {
            "aarch64" => "linux-arm64",
            "x86_64" => "linux-x64",
            _ => anyhow::bail!("Unsupported scheduler platform"),
        };
        let root = release.join("daemon");
        let binary = root.join(target).join("palmagent-api");
        let manifest: Value = serde_json::from_slice(&fs::read(root.join("manifest.json"))?)?;
        let digest = format!("{:x}", Sha256::digest(fs::read(&binary)?));
        ensure!(
            manifest["apiArtifacts"][target] == digest,
            "Scheduler artifact integrity mismatch"
        );
        let socket = super::socket(data)?.with_file_name("scheduler.sock");
        let fd = lease.as_raw_fd();
        ensure!(fd >= 3, "Invalid application lock descriptor");
        let mut command = Command::new(binary);
        // Clear close-on-exec only in this child. The original locked open file
        // description fences writes until both sides of the pipe have exited.
        unsafe {
            command.pre_exec(move || {
                if libc::fcntl(fd, libc::F_SETFD, 0) == -1 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let mut child = command
            .arg("routine-scheduler")
            .arg(db)
            .arg(data)
            .arg(socket)
            .arg(fd.to_string())
            .env_remove("PALMAGENT_HOST_READY")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        let input = child.stdin.take().unwrap();
        let output = child.stdout.take().unwrap();
        let (tx, rx) = mpsc::channel();
        let closed = Arc::new(AtomicBool::new(false));
        let stopping = closed.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                if matches!(line.as_str(), r#""script""# | r#""inspect""#) {
                    wake();
                    continue;
                }
                let Ok(reply) = serde_json::from_str(&line) else {
                    break;
                };
                if tx.send(reply).is_err() {
                    break;
                }
            }
            if !stopping.load(Ordering::Acquire) {
                // The launcher will restart the whole owner, including recovery of any
                // in-flight admission. Never continue accepting work with a dead clock.
                unsafe {
                    libc::raise(libc::SIGTERM);
                }
            }
        });
        Ok(Self {
            child,
            channel: Mutex::new((input, rx)),
            closed,
        })
    }
    pub fn arm(&self, instance: &str, revision: u64, active: usize, reason: &str) -> Result<()> {
        self.request::<Value>(json!({"op":"arm","instance":instance,"revision":revision,"active":active,"kind":reason}))?;
        Ok(())
    }
    pub fn request<T: DeserializeOwned>(&self, command: Value) -> Result<T> {
        ensure!(
            !self.closed.load(Ordering::Acquire),
            "Scheduler channel is closed"
        );
        let result = self
            .exchange(command)
            .and_then(|reply| Ok(serde_json::from_value(reply)?));
        if result.is_err() && !self.closed.swap(true, Ordering::AcqRel) {
            // A late reply cannot safely be matched to another request.
            unsafe {
                libc::raise(libc::SIGTERM);
            }
        }
        result
    }
    fn exchange(&self, command: Value) -> Result<Value> {
        let mut channel = self.channel.lock().unwrap();
        writeln!(channel.0, "{command}")?;
        channel
            .1
            .recv_timeout(Duration::from_secs(10))
            .context("Scheduler did not acknowledge the request")
    }
}
impl Drop for Scheduler {
    fn drop(&mut self) {
        self.closed.store(true, Ordering::Release);
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
