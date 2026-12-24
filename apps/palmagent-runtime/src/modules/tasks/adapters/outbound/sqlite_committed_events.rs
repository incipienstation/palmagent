use crate::modules::tasks::application::committed_events::{
    Event, Failure, MAX_EVENT_BYTES, PAGE_BYTES, PAGE_ROWS, Page, Repository,
};
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use std::{path::Path, time::Duration};

pub struct CommittedEvents(Connection);

impl CommittedEvents {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NOFOLLOW,
        )?;
        db.busy_timeout(Duration::from_millis(100))?;
        db.prepare("SELECT t.origin,e.seq,e.kind,e.ts,e.payload_json FROM tasks t JOIN events e ON t.id=e.task_id LIMIT 0")?;
        Ok(Self(db))
    }

    // Release the snapshot before waiting for network capacity or another commit.
    fn snapshot(
        &mut self,
        task: &str,
        after: i64,
        fence: Option<i64>,
    ) -> rusqlite::Result<Result<Page, Failure>> {
        let tx = self.0.transaction()?;
        let Some(head) = project_head(&tx, task)? else {
            return Ok(Err(Failure::Missing));
        };
        let through = fence.unwrap_or(head);
        if through > head || after > through {
            return Ok(Err(Failure::Cursor));
        }
        let mut page = Page {
            through,
            events: Vec::new(),
        };
        if after == through {
            return Ok(Ok(page));
        }
        let mut stmt = tx.prepare_cached(
            "SELECT seq,kind,ts,CAST(payload_json AS BLOB) FROM events
             WHERE task_id=? AND seq>? AND seq<=? ORDER BY seq LIMIT ?",
        )?;
        let mut rows = stmt.query(params![task, after, through, PAGE_ROWS])?;
        let mut bytes = 0;
        while let Some(row) = rows.next()? {
            let payload = row.get_ref(3)?.as_blob()?;
            let kind = row.get_ref(1)?.as_str()?;
            let size = payload.len() + kind.len();
            if !page.events.is_empty() && bytes + size > PAGE_BYTES {
                break;
            }
            if size > MAX_EVENT_BYTES {
                return Ok(Err(Failure::Oversized));
            }
            bytes += size;
            page.events.push(Event {
                seq: row.get(0)?,
                kind: kind.to_owned(),
                timestamp_ms: row.get(2)?,
                payload_json: payload.to_vec(),
            });
        }
        Ok(Ok(page))
    }
}

fn project_head(db: &Connection, task: &str) -> rusqlite::Result<Option<i64>> {
    db.prepare_cached(
        "SELECT coalesce((SELECT max(seq) FROM events WHERE task_id=?1),0)
         FROM tasks WHERE id=?1 AND origin IS NULL",
    )?
    .query_row([task], |r| r.get(0))
    .optional()
}

impl Repository for CommittedEvents {
    fn head(&mut self, task: &str) -> Result<i64, Failure> {
        project_head(&self.0, task)
            .map_err(|_| Failure::Unavailable)?
            .ok_or(Failure::Missing)
    }

    fn read(&mut self, task: &str, after: i64, fence: Option<i64>) -> Result<Page, Failure> {
        self.snapshot(task, after, fence)
            .map_err(|_| Failure::Unavailable)?
    }
}
