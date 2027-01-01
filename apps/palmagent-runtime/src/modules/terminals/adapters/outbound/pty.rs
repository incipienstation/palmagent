//! The login shell owns the slave and its controlling session. No daemon
//! settings or installation secrets cross the shell environment boundary.
use anyhow::{Context, Result, ensure};
use std::{
    ffi::CStr,
    fs::File,
    io::{self, Read, Write},
    os::unix::{
        io::{AsRawFd, FromRawFd},
        process::CommandExt,
    },
    path::Path,
    process::{Child, Command},
    ptr,
};
use tokio::io::unix::AsyncFd;

fn size(cols: u16, rows: u16) -> libc::winsize {
    libc::winsize {
        ws_col: cols,
        ws_row: rows,
        ws_xpixel: 0,
        ws_ypixel: 0,
    }
}
fn shell() -> Result<Command> {
    let mut user = std::mem::MaybeUninit::uninit();
    let mut buf = vec![0 as libc::c_char; 65536];
    let mut result = ptr::null_mut();
    // SAFETY: getpwuid_r fills user and points its strings into the live buffer.
    let (home, name, shell) = unsafe {
        let rc = libc::getpwuid_r(
            libc::geteuid(),
            user.as_mut_ptr(),
            buf.as_mut_ptr(),
            buf.len(),
            &mut result,
        );
        ensure!(rc == 0 && !result.is_null(), "Cannot resolve login user");
        let user = user.assume_init();
        (
            CStr::from_ptr(user.pw_dir).to_str()?,
            CStr::from_ptr(user.pw_name).to_str()?,
            CStr::from_ptr(user.pw_shell).to_str()?,
        )
    };
    let mut cmd = Command::new(if Path::new(shell).is_file() {
        shell
    } else {
        "/bin/sh"
    });
    cmd.env_clear()
        .env("HOME", home)
        .env("USER", name)
        .env("LOGNAME", name)
        .env(
            "PATH",
            std::env::var_os("PATH").unwrap_or_else(|| "/usr/local/bin:/usr/bin:/bin".into()),
        )
        .env("TERM", "xterm-256color")
        .env(
            "LANG",
            std::env::var_os("LANG").unwrap_or_else(|| "C.UTF-8".into()),
        )
        .arg("-l");
    Ok(cmd)
}

pub struct Pty {
    master: AsyncFd<File>,
    pub child: Child,
}
impl Pty {
    pub fn spawn(
        directory: &Path,
        id: &str,
        cwd: &str,
        claude: bool,
        cols: u16,
        rows: u16,
    ) -> Result<Self> {
        let mut cmd = shell()?;
        if claude {
            cmd.args(["-c", "exec claude"])
                .env("PALMAGENT_TERMINAL_ID", id)
                .env(
                    "DISPATCHER_DATA_DIR",
                    directory.parent().context("Missing data directory")?,
                );
        }
        let (mut a, mut b) = (-1, -1);
        // SAFETY: openpty returns two distinct owned descriptors on success.
        let (master, slave) = unsafe {
            if libc::openpty(
                &mut a,
                &mut b,
                ptr::null_mut(),
                ptr::null(),
                &size(cols, rows),
            ) < 0
            {
                return Err(io::Error::last_os_error().into());
            }
            (File::from_raw_fd(a), File::from_raw_fd(b))
        };
        for fd in [a, b] {
            if unsafe { libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC) } < 0 {
                return Err(io::Error::last_os_error().into());
            }
        }
        if unsafe { libc::fcntl(a, libc::F_SETFL, libc::O_NONBLOCK) } < 0 {
            return Err(io::Error::last_os_error().into());
        }
        // SAFETY: AsyncFd owns this File until deregistration. The master
        // descriptor is never replaced or closed separately.
        let master = unsafe { AsyncFd::register(master) }.map_err(|err| err.into_parts().1)?;
        cmd.current_dir(cwd)
            .stdin(slave.try_clone()?)
            .stdout(slave.try_clone()?)
            .stderr(slave);
        // SAFETY: only async-signal-safe operations between fork and exec.
        unsafe {
            cmd.pre_exec(|| {
                if libc::setsid() < 0 || libc::ioctl(0, libc::TIOCSCTTY, 0) < 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let child = cmd.spawn()?;
        Ok(Self { master, child })
    }
    pub fn resize(&self, cols: u16, rows: u16) -> Result<()> {
        if unsafe { libc::ioctl(self.master.as_raw_fd(), libc::TIOCSWINSZ, &size(cols, rows)) } < 0
        {
            return Err(io::Error::last_os_error().into());
        }
        Ok(())
    }
    pub async fn read(&self, data: &mut [u8]) -> io::Result<usize> {
        self.master
            .async_io(tokio::io::Interest::READABLE, |fd| (&*fd).read(data))
            .await
    }
    pub async fn write(&self, data: &[u8]) -> io::Result<usize> {
        self.master
            .async_io(tokio::io::Interest::WRITABLE, |fd| (&*fd).write(data))
            .await
    }
}
impl Drop for Pty {
    fn drop(&mut self) {
        if let Ok(None) = self.child.try_wait() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}
