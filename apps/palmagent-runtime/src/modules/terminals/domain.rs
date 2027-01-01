//! Terminal control policy shared by all attachments to one retained shell.
#[derive(Default)]
pub struct Control {
    writer: Option<u64>,
    pub epoch: u64,
}
impl Control {
    pub fn available(&self) -> bool {
        self.writer.is_none()
    }
    pub fn writable(&self, id: u64) -> bool {
        self.writer == Some(id)
    }
    pub fn claim(&mut self, id: u64, if_available: bool) {
        if !self.writable(id) && (!if_available || self.available()) {
            self.writer = Some(id);
            self.epoch += 1;
        }
    }
    pub fn release(&mut self, id: u64) -> bool {
        if !self.writable(id) {
            return false;
        }
        self.writer = None;
        self.epoch += 1;
        true
    }
    pub fn owns(&self, id: u64, epoch: u64) -> bool {
        self.writable(id) && epoch == self.epoch
    }
}

// Wire limits from packages/shared/src/terminals.ts.
pub fn valid_size(cols: u16, rows: u16) -> bool {
    (2..=500).contains(&cols) && (1..=200).contains(&rows)
}
