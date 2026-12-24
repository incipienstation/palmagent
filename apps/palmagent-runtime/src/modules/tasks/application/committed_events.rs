//! Subscribe at an exclusive per-Task cursor. Catch-up ends at the initial head
//! unless the subscriber explicitly follows subsequent commits.
pub const PAGE_ROWS: i64 = 128;
pub const PAGE_BYTES: usize = 256 * 1024;
pub const MAX_EVENT_BYTES: usize = 3 * 1024 * 1024;

pub struct Event {
    pub seq: i64,
    pub kind: String,
    pub timestamp_ms: i64,
    pub payload_json: Vec<u8>,
}

pub struct Page {
    pub events: Vec<Event>,
    pub through: i64,
}

pub enum Failure {
    Missing,
    Cursor,
    Gap,
    Oversized,
    Unavailable,
}

pub trait Repository: Send {
    fn head(&mut self, task: &str) -> Result<i64, Failure>;
    fn read(&mut self, task: &str, after: i64, fence: Option<i64>) -> Result<Page, Failure>;
}

pub struct Subscription {
    pub task: String,
    pub after: i64,
    pub follow: bool,
}

impl Subscription {
    pub fn run(
        mut self,
        reader: &mut dyn Repository,
        mut publish: impl FnMut(Page) -> bool,
        mut idle: impl FnMut() -> bool,
    ) -> Result<(), Failure> {
        let mut fence = None;
        loop {
            let page = reader.read(&self.task, self.after, fence)?;
            if page.through < self.after || fence.is_some_and(|head| head != page.through) {
                return Err(Failure::Cursor);
            }
            if !self.follow {
                fence = Some(page.through);
            }
            if page.events.is_empty() {
                if self.after != page.through {
                    return Err(Failure::Gap);
                }
                if !self.follow || !idle() {
                    return Ok(());
                }
                continue;
            }
            for event in &page.events {
                if self.after.checked_add(1) != Some(event.seq) || event.seq > page.through {
                    return Err(Failure::Gap);
                }
                self.after = event.seq;
            }
            if !publish(page) || fence == Some(self.after) {
                return Ok(());
            }
        }
    }
}
