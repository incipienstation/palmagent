//! Protocol 1 retained terminal. One event loop orders screen mutations,
//! snapshots, writes and writer transfer. IPC carries no shell credentials.
use super::{pty::Pty, screen::Screen};
use crate::{
    modules::terminals::domain::{Control, valid_size},
    platform,
};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, TransactionBehavior};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process,
    sync::Arc,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{UnixListener, UnixStream},
    signal::unix::{SignalKind, signal},
    sync::mpsc,
    time::sleep,
};

type Packet = Arc<Vec<u8>>;
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum ClientFrame {
    Ack {
        seq: u64,
    },
    ClaimControl {
        #[serde(default, rename = "ifAvailable")]
        if_available: bool,
    },
    ReleaseControl {},
    Input {
        epoch: u64,
        data: String,
    },
    Resize {
        epoch: u64,
        cols: u16,
        rows: u16,
    },
}
type Event = (u64, Option<ClientFrame>);
struct Viewer {
    tx: mpsc::Sender<Packet>,
    ack: u64,
}
struct Terminal {
    pty: Pty,
    screen: Screen,
    viewers: HashMap<u64, Viewer>,
    control: Control,
    seq: u64,
    input: Vec<u8>,
}

fn frame(value: Value) -> Packet {
    let mut data = value.to_string().into_bytes();
    data.push(b'\n');
    Arc::new(data)
}

async fn client(
    id: u64,
    socket: UnixStream,
    events: mpsc::Sender<Event>,
    mut frames: mpsc::Receiver<Packet>,
) {
    let (read, mut write) = socket.into_split();
    let mut stream = BufReader::new(read);
    let read_loop = async {
        loop {
            let mut line = Vec::new();
            if (&mut stream)
                .take(128 * 1024)
                .read_until(b'\n', &mut line)
                .await
                .is_err()
                || line.last() != Some(&b'\n')
            {
                break;
            }
            let Ok(input) = serde_json::from_slice::<ClientFrame>(&line) else {
                break;
            };
            if events.send((id, Some(input))).await.is_err() {
                break;
            }
        }
    };
    let write_loop = async {
        while let Some(data) = frames.recv().await {
            if !matches!(
                tokio::time::timeout(Duration::from_secs(10), write.write_all(&data)).await,
                Ok(Ok(()))
            ) {
                break;
            }
        }
    };
    tokio::select! {_=read_loop=>(),_=write_loop=>()}
    let _ = events.send((id, None)).await;
}
impl Terminal {
    fn attach(&mut self, id: u64, socket: UnixStream, events: mpsc::Sender<Event>) {
        if self.viewers.len() >= 8 {
            return;
        }
        let (tx, rx) = mpsc::channel(128);
        let (rows, cols) = self.screen.size();
        let snapshot = frame(
            json!({"type":"snapshot","seq":self.seq,"data":self.screen.snapshot(),"cols":cols,"rows":rows}),
        );
        if snapshot.len() > 4_000_000 || tx.try_send(snapshot).is_err() {
            return;
        }
        self.viewers.insert(id, Viewer { tx, ack: self.seq });
        tokio::spawn(client(id, socket, events, rx));
        self.controls();
    }
    fn controls(&mut self) {
        loop {
            let mut released = false;
            self.viewers.retain(|id, v| {
                let message = frame(json!({
                    "type": "control",
                    "writable": self.control.writable(*id),
                    "available": self.control.available(),
                    "epoch": self.control.epoch
                }));
                let ok = v.tx.try_send(message).is_ok();
                if !ok {
                    released |= self.control.release(*id);
                }
                ok
            });
            if !released {
                break;
            }
        }
    }
    fn broadcast(&mut self, data: Packet) {
        let mut released = false;
        self.viewers.retain(|id, v| {
            let ok = self.seq.saturating_sub(v.ack) <= 512 && v.tx.try_send(data.clone()).is_ok();
            if !ok {
                released |= self.control.release(*id)
            }
            ok
        });
        if released {
            self.controls()
        }
    }
    fn receive(&mut self, (id, input): Event) -> Result<()> {
        let Some(v) = self.viewers.get_mut(&id) else {
            return Ok(());
        };
        match input {
            Some(ClientFrame::Ack { seq }) => {
                if seq <= self.seq {
                    v.ack = v.ack.max(seq)
                }
            }
            Some(ClientFrame::ClaimControl { if_available }) => {
                self.control.claim(id, if_available);
                self.controls()
            }
            Some(ClientFrame::ReleaseControl {}) => {
                if self.control.release(id) {
                    self.controls()
                }
            }
            Some(ClientFrame::Input { data, epoch })
                if data.encode_utf16().count() <= 16384 && self.input.len() < 1 << 20 =>
            {
                if self.control.owns(id, epoch) {
                    self.input.extend_from_slice(data.as_bytes())
                }
            }
            Some(ClientFrame::Resize { cols, rows, epoch }) if valid_size(cols, rows) => {
                if self.control.owns(id, epoch) {
                    self.pty.resize(cols, rows)?;
                    self.screen.resize(cols, rows);
                    self.seq += 1;
                    self.broadcast(frame(
                        json!({"type":"resize","cols":cols,"rows":rows,"seq":self.seq}),
                    ))
                }
            }
            _ => {
                self.viewers.remove(&id);
                if self.control.release(id) {
                    self.controls()
                }
            }
        }
        Ok(())
    }
    async fn serve(mut self, listener: UnixListener, diagnostic: Option<Duration>) -> Result<i32> {
        let mut term = signal(SignalKind::terminate())?;
        let mut interrupt = signal(SignalKind::interrupt())?;
        let mut exited = signal(SignalKind::child())?;
        let deadline = sleep(diagnostic.unwrap_or_default());
        tokio::pin!(deadline);
        let (tx, mut rx) = mpsc::channel(128);
        let mut id = 0;
        let mut data = [0; 16384];
        let mut eof = false;
        let mut status = self.pty.child.try_wait()?;
        let mut drain = None;
        let code = loop {
            if let Some(exit) = status {
                if eof {
                    break exit.code().unwrap_or(1);
                }
                drain.get_or_insert_with(|| Box::pin(sleep(Duration::from_millis(100))));
            }
            tokio::select! {
                _ = term.recv() => break 143,
                _ = interrupt.recv() => break 130,
                _ = &mut deadline, if diagnostic.is_some() => break 124,
                _ = exited.recv(), if status.is_none() => status = self.pty.child.try_wait()?,
                _ = async { drain.as_mut().unwrap().await }, if drain.is_some() => {
                    break status.unwrap().code().unwrap_or(1);
                }
                next = listener.accept() => {
                    id += 1;
                    self.attach(id, next?.0, tx.clone());
                }
                Some(event) = rx.recv() => self.receive(event)?,
                received = self.pty.read(&mut data), if !eof => match received {
                    Ok(0) => eof = true,
                    Err(err) if err.raw_os_error() == Some(libc::EIO) => eof = true,
                    Err(err) => return Err(err.into()),
                    Ok(n) => {
                        let text = self.screen.process(&data[..n], &mut self.input);
                        ensure!(self.input.len() < 2 << 20, "Terminal input backlog exceeded");
                        if !text.is_empty() {
                            self.seq += 1;
                            self.broadcast(frame(json!({"type":"output", "seq":self.seq, "data":text})));
                        }
                    }
                },
                written = self.pty.write(&self.input), if !self.input.is_empty() && !eof => match written {
                    Ok(0) => anyhow::bail!("Terminal input closed"),
                    Ok(n) => { self.input.drain(..n); },
                    Err(err) if err.raw_os_error() == Some(libc::EIO) => self.input.clear(),
                    Err(err) => return Err(err.into()),
                }
            }
        };
        self.broadcast(frame(json!({"type":"exit","exitCode":code})));
        self.viewers.clear();
        sleep(Duration::from_millis(50)).await;
        Ok(code)
    }
}

struct Endpoint(PathBuf);
impl Drop for Endpoint {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
fn listen(directory: &Path, id: &str) -> Result<(UnixListener, Endpoint)> {
    let hash = format!(
        "{:x}",
        Sha256::digest(directory.as_os_str().as_encoded_bytes())
    );
    let root = PathBuf::from(format!(
        "/tmp/palmagent-term-{}-{}",
        unsafe { libc::geteuid() },
        &hash[..12]
    ));
    platform::directory(&root)?;
    let path = root.join(format!("{id}.sock"));
    let listener = UnixListener::bind(&path)?;
    let endpoint = Endpoint(path);
    fs::set_permissions(&endpoint.0, fs::Permissions::from_mode(0o600))?;
    Ok((listener, endpoint))
}

// Merge into the current record so concurrent rename and diagnostic state
// changes survive a claim, readiness transition or exit.
fn change(
    db: &mut Connection,
    id: &str,
    update: impl FnOnce(&mut Value) -> Result<()>,
) -> Result<Value> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let raw: String = tx.query_row("SELECT record FROM terminals WHERE id=?", [id], |r| {
        r.get(0)
    })?;
    let mut row: Value = serde_json::from_str(&raw)?;
    update(&mut row)?;
    tx.execute(
        "UPDATE terminals SET record=? WHERE id=?",
        [row.to_string(), id.to_string()],
    )?;
    tx.commit()?;
    Ok(row)
}
fn startup(row: &Value) -> Result<()> {
    ensure!(
        row["state"] == "starting" && row["startErrorCode"] != "startup_timeout",
        "Stale terminal reservation"
    );
    Ok(())
}
fn start(
    directory: &Path,
    id: &str,
    row: &Value,
    db: &mut Connection,
    identity: &str,
) -> Result<()> {
    let metrics = super::metrics::Startup::begin();
    let cols = u16::try_from(row["cols"].as_u64().context("No columns")?)?;
    let rows = u16::try_from(row["rows"].as_u64().context("No rows")?)?;
    ensure!(valid_size(cols, rows), "Invalid terminal dimensions");
    let created = row["createdAt"].as_i64().context("Missing creation time")?;
    let cwd = row["initialCwd"]
        .as_str()
        .context("Missing working directory")?;
    ensure!(Path::new(cwd).is_absolute(), "Invalid working directory");
    let deadline = created.saturating_add(30_000);
    ensure!(platform::now() < deadline, "Startup expired");
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()?;
    let code = rt.block_on(async {
        let (listener, _socket) = listen(directory, id)?;
        let mut pty = Pty::spawn(directory, id, cwd, row["agent"] == "claude", cols, rows)?;
        ensure!(
            pty.child.try_wait()?.is_none(),
            "Shell exited before readiness"
        );
        change(db, id, |record| {
            startup(record)?;
            ensure!(
                record["pid"] == process::id()
                    && record["identity"] == identity
                    && platform::now() < deadline,
                "Terminal claim expired"
            );
            record["state"] = json!("running");
            let fields = record.as_object_mut().unwrap();
            fields.remove("startError");
            fields.remove("startErrorCode");
            Ok(())
        })?;
        platform::ready()?;
        metrics.ready(directory);
        let host = Terminal {
            pty,
            screen: Screen::new(cols, rows),
            viewers: HashMap::new(),
            control: Control::default(),
            seq: 0,
            input: vec![],
        };
        let timeout = (row["diagnostic"] == true).then(|| {
            Duration::from_millis((created.saturating_add(120_000) - platform::now()).max(1) as u64)
        });
        host.serve(listener, timeout).await
    })?;
    change(db, id, |record| {
        record["state"] = json!("closing");
        record["exitCode"] = json!(code);
        if row["agent"] == "claude" && matches!(code, 126 | 127) {
            record["startError"] = json!(
                "Could not run Claude Code. Check that claude is executable in the installation owner’s login shell."
            );
        }
        Ok(())
    })?;
    Ok(())
}
pub fn run(directory: &Path, id: &str) -> Result<()> {
    ensure!(
        id.len() == 36 && id.bytes().all(|v| v.is_ascii_hexdigit() || v == b'-'),
        "Invalid terminal ID"
    );
    platform::private(directory)?;
    let path = directory.join("registry.sqlite");
    platform::private(&path)?;
    let mut db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    db.busy_timeout(Duration::from_secs(5))?;
    let identity = platform::identity(process::id())?;
    let row = change(&mut db, id, |row| {
        startup(row)?;
        ensure!(
            row["id"] == id
                && row["directory"].as_str().map(Path::new) == Some(directory)
                && row["protocol"] == 1
                && row["pid"].is_null(),
            "Invalid terminal descriptor"
        );
        row["pid"] = json!(process::id());
        row["identity"] = json!(identity);
        Ok(())
    })?;
    let result = start(directory, id, &row, &mut db, &identity);
    if result.is_err() {
        change(&mut db, id, |record| {
            if record["pid"] == process::id() && record["identity"] == identity {
                if record["startErrorCode"].is_null() {
                    record["startErrorCode"] = json!("initialization_failed");
                    record["startError"] =
                        json!("Shell initialization failed. Check the terminal service log.");
                }
                record["state"] = json!("closing");
            }
            Ok(())
        })?;
    }
    result
}
