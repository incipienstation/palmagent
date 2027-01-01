//! Live output remains byte-for-byte UTF-8. Reconnection renders the
//! retained screen rather than replaying shell commands or escape queries.
use std::io::Write;

#[derive(Default)]
struct Replies(Vec<u8>);
impl vt100::Callbacks for Replies {
    fn unhandled_csi(
        &mut self,
        s: &mut vt100::Screen,
        i: Option<u8>,
        _: Option<u8>,
        p: &[&[u16]],
        c: char,
    ) {
        let arg = p.first().and_then(|a| a.first()).copied().unwrap_or(0);
        match (i, arg, c) {
            (None, 0, 'c') => self.0.extend_from_slice(b"\x1b[?1;2c"),
            (Some(b'>'), 0, 'c') => self.0.extend_from_slice(b"\x1b[>0;276;0c"),
            (None, 5, 'n') => self.0.extend_from_slice(b"\x1b[0n"),
            (None | Some(b'?'), 6, 'n') => {
                let (row, col) = s.cursor_position();
                let prefix = if i.is_some() { "?" } else { "" };
                let _ = write!(
                    self.0,
                    "\x1b[{prefix}{};{}R",
                    row + 1,
                    col.saturating_add(1).min(s.size().1)
                );
            }
            _ => {}
        }
    }
}

pub struct Screen {
    parser: vt100::Parser<Replies>,
    partial: Vec<u8>,
}
impl Screen {
    pub fn new(cols: u16, rows: u16) -> Self {
        Self {
            parser: vt100::Parser::new_with_callbacks(rows, cols, 2000, Replies::default()),
            partial: vec![],
        }
    }
    pub fn size(&self) -> (u16, u16) {
        self.parser.screen().size()
    }
    pub fn resize(&mut self, cols: u16, rows: u16) {
        self.parser.screen_mut().set_size(rows, cols);
    }
    pub fn process(&mut self, bytes: &[u8], replies: &mut Vec<u8>) -> String {
        self.partial.extend_from_slice(bytes);
        let mut pos = 0;
        // Keep only an incomplete trailing codepoint across PTY reads.
        while let Err(err) = std::str::from_utf8(&self.partial[pos..]) {
            pos += err.valid_up_to();
            match err.error_len() {
                Some(len) => pos += len,
                None => break,
            }
        }
        if std::str::from_utf8(&self.partial[pos..]).is_ok() {
            pos = self.partial.len()
        }
        let text = String::from_utf8_lossy(&self.partial[..pos]).into_owned();
        self.partial.drain(..pos);
        self.parser.process(text.as_bytes());
        replies.append(&mut self.parser.callbacks_mut().0);
        text
    }
    pub fn snapshot(&self) -> String {
        let s = self.parser.screen();
        let mut bytes = vec![];
        if s.alternate_screen() {
            // Restore the primary buffer too, so exiting a full-screen program
            // after reconnect reveals the shell that launched it.
            let mut primary = vt100::Parser::default();
            *primary.screen_mut() = s.clone();
            primary.process(b"\x1b[?1049l");
            render_primary(primary.screen_mut(), &mut bytes);
            bytes.extend_from_slice(b"\x1b[?1049h");
            bytes.extend(s.state_formatted());
        } else {
            render_primary(&mut s.clone(), &mut bytes)
        }
        String::from_utf8_lossy(&bytes).into_owned()
    }
}
fn render_primary(s: &mut vt100::Screen, bytes: &mut Vec<u8>) {
    s.set_scrollback(2000);
    let history = s.scrollback();
    if history > 0 {
        let (rows, cols) = s.size();
        let mut remaining = history;
        while remaining > 0 {
            s.set_scrollback(remaining);
            let count = remaining.min(rows.into());
            for line in s.rows_formatted(0, cols).take(count) {
                bytes.extend(line);
                bytes.extend_from_slice(b"\x1b[0m\r\n");
            }
            remaining -= count;
        }
        // Scroll the last history line past the top before drawing the viewport.
        for _ in 1..rows {
            bytes.extend_from_slice(b"\r\n")
        }
        s.set_scrollback(0);
    }
    bytes.extend(s.state_formatted());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restores_scrollback_and_split_text_without_repeating_queries() {
        let mut s = Screen::new(24, 3);
        let mut replies = vec![];
        let bytes = "history\r\none\r\ntwo\r\n한글 🌱".as_bytes();
        let n = bytes.len() - 2;
        let mut output = s.process(&bytes[..n], &mut replies);
        output.push_str(&s.process(&bytes[n..], &mut replies));
        assert_eq!(output.as_bytes(), bytes);
        s.process(b"\x1b[6n", &mut replies);
        assert_eq!(replies, b"\x1b[3;8R");
        let mut restored = Screen::new(24, 3);
        let mut ignored = vec![];
        restored.process(s.snapshot().as_bytes(), &mut ignored);
        assert!(ignored.is_empty());
        assert_eq!(
            restored.parser.screen().contents(),
            s.parser.screen().contents()
        );
        restored.parser.screen_mut().set_scrollback(1);
        assert!(restored.parser.screen().contents().starts_with("history"));
        s.process(b"\x1b[?1049h\x1b[2J\x1b[Heditor", &mut replies);
        let mut again = Screen::new(24, 3);
        again.process(s.snapshot().as_bytes(), &mut ignored);
        assert!(again.parser.screen().contents().starts_with("editor"));
        again.process(b"\x1b[?1049l", &mut ignored);
        assert!(again.parser.screen().contents().contains("한글 🌱"));
    }
}
