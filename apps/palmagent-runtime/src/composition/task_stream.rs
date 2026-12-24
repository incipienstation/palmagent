//! Explicit, read-only process. No changes to the daemon's listener or writer lease.
use crate::{
    modules::tasks::{
        adapters::{inbound::task_stream, outbound::sqlite_committed_events::CommittedEvents},
        application::committed_events::Failure,
    },
    platform,
};
use anyhow::{Result, ensure};
use std::{
    fs,
    os::unix::fs::{MetadataExt, PermissionsExt},
    path::Path,
};
use tokio::{
    net::UnixListener,
    signal::unix::{SignalKind, signal},
};
use tokio_stream::wrappers::UnixListenerStream;

#[tokio::main(flavor = "current_thread")]
pub async fn serve(database: &Path, directory: &Path) -> Result<()> {
    platform::private(directory)?;
    ensure!(directory.is_dir(), "Expected a private socket directory");
    let path = directory.join("tasks.sock");
    let db = database.to_owned();
    CommittedEvents::open(&db)?;
    let service = task_stream::service(move |expected| {
        if let Some(identity) = expected {
            let file = fs::metadata(&db).map_err(|_| Failure::Unavailable)?;
            if identity != format!("{}:{}", file.dev(), file.ino()) {
                return Err(Failure::Unavailable);
            }
        }
        CommittedEvents::open(&db)
            .map(|reader| Box::new(reader) as _)
            .map_err(|_| Failure::Unavailable)
    });
    let mut terminate = signal(SignalKind::terminate())?;
    let mut interrupt = signal(SignalKind::interrupt())?;
    let socket = UnixListener::bind(&path)?;
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    let server = tonic::transport::Server::builder()
        .add_service(service)
        .serve_with_incoming(UnixListenerStream::new(socket));
    let result = tokio::select! {
        result = server => result,
        _ = terminate.recv() => Ok(()),
        _ = interrupt.recv() => Ok(()),
    };
    fs::remove_file(path)?;
    result?;
    Ok(())
}
