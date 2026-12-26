//! Starts, watches and stops the site (node) and the Cloudflare tunnel.
use chrono::{DateTime, Local};
use sha2::{Digest, Sha256};
use std::{
    collections::VecDeque,
    io::{BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpStream},
    os::windows::{io::AsRawHandle, process::CommandExt},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const RELOAD_CODE: i32 = 75; // the admin panel's "Reload site" button exits with this

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Src {
    Site,
    Tunnel,
    App,
}

pub struct Line {
    pub src: Src,
    pub text: String,
    pub at: DateTime<Local>,
}

#[derive(Default)]
pub struct Shared {
    pub log: Mutex<VecDeque<Line>>,
    pub site_alive: AtomicBool,
    pub tunnel_alive: AtomicBool,
    pub tunnel_conns: AtomicUsize,
    pub ctx: Mutex<Option<eframe::egui::Context>>,
}

impl Shared {
    pub fn push(&self, src: Src, text: impl Into<String>) {
        let mut log = self.log.lock().unwrap();
        log.push_back(Line { src, text: text.into(), at: Local::now() });
        while log.len() > 3000 {
            log.pop_front();
        }
    }
}

#[derive(Clone, Copy)]
pub enum Cmd {
    Start,
    Stop,
    Restart,
}

pub struct Service {
    tx: mpsc::Sender<Cmd>,
}

impl Service {
    pub fn send(&self, c: Cmd) {
        let _ = self.tx.send(c);
    }
}

/// Everything the app needs to know about where the site lives.
#[derive(Clone)]
pub struct SiteInfo {
    pub dir: PathBuf,
    pub port: u16,
    pub key: String,
    pub public_url: String,
}

/// A data file of the site. They live in data/; older sites kept them loose next to server.js.
pub fn data_path(dir: &Path, name: &str) -> PathBuf {
    let p = dir.join("data").join(name);
    if p.exists() { p } else { dir.join(name) }
}

/// Find the site folder: next to the exe, up to three levels above it, or the working folder.
pub fn find_site_dir() -> Option<PathBuf> {
    let mut starts: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        let mut d = exe.parent().map(Path::to_path_buf);
        for _ in 0..4 {
            if let Some(p) = d {
                starts.push(p.clone());
                d = p.parent().map(Path::to_path_buf);
            } else {
                break;
            }
        }
    }
    if let Ok(c) = std::env::current_dir() {
        starts.push(c);
    }
    starts.into_iter().find(|p| p.join("server.js").is_file() && data_path(p, "config.json").is_file())
}

pub fn read_site_info(dir: &Path) -> SiteInfo {
    let cfg: serde_json::Value = std::fs::read_to_string(data_path(dir, "config.json"))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let port = cfg["port"].as_u64().unwrap_or(8080) as u16;
    let secret = cfg["sessionSecret"].as_str().unwrap_or("");
    let mut h = Sha256::new();
    h.update(format!("{secret}:ctl"));
    let key: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
    SiteInfo { dir: dir.to_path_buf(), port, key, public_url: cfg["publicUrl"].as_str().unwrap_or("").to_string() }
}

pub fn site_reachable(port: u16) -> bool {
    let addr: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

fn ask_site_to_stop(info: &SiteInfo) {
    let addr: SocketAddr = ([127, 0, 0, 1], info.port).into();
    if let Ok(mut s) = TcpStream::connect_timeout(&addr, Duration::from_secs(2)) {
        let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
        let req = format!(
            "POST /__ctl/stop?k={} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            info.key
        );
        let _ = s.write_all(req.as_bytes());
        let mut sink = String::new();
        let _ = s.read_to_string(&mut sink);
    }
}

fn strip_ansi(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c == '\u{1b}' {
            if it.peek() == Some(&'[') {
                it.next();
                for n in it.by_ref() {
                    if n.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
        } else if c != '\r' {
            out.push(c);
        }
    }
    out
}

fn pipe_lines<R: Read + Send + 'static>(r: R, shared: Arc<Shared>, src: Src) {
    thread::spawn(move || {
        for chunk in BufReader::new(r).split(b'\n').flatten() {
            let line = strip_ansi(&String::from_utf8_lossy(&chunk));
            if line.trim().is_empty() {
                continue;
            }
            if src == Src::Tunnel {
                if line.contains("Registered tunnel connection") {
                    shared.tunnel_conns.fetch_add(1, Ordering::Relaxed);
                } else if line.contains("Unregistered tunnel connection") {
                    let _ = shared.tunnel_conns.try_update(Ordering::Relaxed, Ordering::Relaxed, |v| Some(v.saturating_sub(1)));
                }
            }
            shared.push(src, line);
        }
    });
}

pub struct Spec {
    pub src: Src,
    pub make: Box<dyn Fn() -> Command + Send>,
    pub graceful: Option<Box<dyn Fn() + Send>>,
    pub reload_code: Option<i32>,
    pub alive: fn(&Shared) -> &AtomicBool,
}

pub fn spawn_service(spec: Spec, shared: Arc<Shared>, job: Arc<win32job::Job>, autostart: bool) -> Service {
    let (tx, rx) = mpsc::channel::<Cmd>();
    thread::spawn(move || {
        let mut child: Option<Child> = None;
        let mut want = autostart;
        let mut respawn_after_exit = false;
        let mut stop_since: Option<Instant> = None;
        loop {
            match rx.recv_timeout(Duration::from_millis(250)) {
                Ok(Cmd::Start) => want = true,
                Ok(Cmd::Stop) => {
                    want = false;
                    respawn_after_exit = false;
                    if child.is_some() && stop_since.is_none() {
                        stop_since = Some(Instant::now());
                        shared.push(Src::App, "Stopping…");
                        if let Some(g) = &spec.graceful {
                            g();
                        } else if let Some(c) = child.as_mut() {
                            let _ = c.kill();
                        }
                    }
                }
                Ok(Cmd::Restart) => {
                    want = true;
                    if child.is_some() {
                        respawn_after_exit = true;
                        if stop_since.is_none() {
                            stop_since = Some(Instant::now());
                            shared.push(Src::App, "Restarting…");
                            if let Some(g) = &spec.graceful {
                                g();
                            } else if let Some(c) = child.as_mut() {
                                let _ = c.kill();
                            }
                        }
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }

            if child.is_none() && want && !respawn_after_exit {
                let mut cmd = (spec.make)();
                cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).creation_flags(CREATE_NO_WINDOW);
                match cmd.spawn() {
                    Ok(mut c) => {
                        let _ = job.assign_process(c.as_raw_handle() as isize);
                        if let Some(o) = c.stdout.take() {
                            pipe_lines(o, shared.clone(), spec.src);
                        }
                        if let Some(e) = c.stderr.take() {
                            pipe_lines(e, shared.clone(), spec.src);
                        }
                        (spec.alive)(&shared).store(true, Ordering::Relaxed);
                        shared.push(Src::App, "Started.");
                        child = Some(c);
                        stop_since = None;
                    }
                    Err(e) => {
                        shared.push(Src::App, format!("Could not start: {e}"));
                        want = false;
                    }
                }
            }

            if let Some(c) = child.as_mut() {
                match c.try_wait() {
                    Ok(Some(status)) => {
                        let code = status.code().unwrap_or(-1);
                        child = None;
                        (spec.alive)(&shared).store(false, Ordering::Relaxed);
                        if spec.src == Src::Tunnel {
                            shared.tunnel_conns.store(0, Ordering::Relaxed);
                        }
                        stop_since = None;
                        if respawn_after_exit {
                            respawn_after_exit = false;
                            shared.push(Src::App, "Stopped, starting again.");
                        } else if want && Some(code) == spec.reload_code {
                            shared.push(Src::App, "Reloading the site…");
                            thread::sleep(Duration::from_millis(800));
                        } else {
                            if want {
                                shared.push(Src::App, format!("Exited unexpectedly (code {code})."));
                            } else {
                                shared.push(Src::App, "Stopped.");
                            }
                            want = false;
                        }
                    }
                    Ok(None) => {
                        if let Some(t) = stop_since {
                            if t.elapsed() > Duration::from_secs(12) {
                                shared.push(Src::App, "Did not stop in time, ending it.");
                                let _ = c.kill();
                                stop_since = Some(Instant::now());
                            }
                        }
                    }
                    Err(_) => {}
                }
            }
            if let Some(ctx) = shared.ctx.lock().unwrap().as_ref() {
                ctx.request_repaint();
            }
        }
    });
    Service { tx }
}

pub struct Manager {
    pub shared: Arc<Shared>,
    pub site: Service,
    pub tunnel: Service,
    pub info: SiteInfo,
    _job: Arc<win32job::Job>,
}

fn cloudflared_path() -> PathBuf {
    for p in ["C:\\Program Files (x86)\\cloudflared\\cloudflared.exe", "C:\\Program Files\\cloudflared\\cloudflared.exe"] {
        if Path::new(p).is_file() {
            return PathBuf::from(p);
        }
    }
    PathBuf::from("cloudflared")
}

impl Manager {
    pub fn new(info: SiteInfo, run_tunnel: bool) -> Manager {
        let shared = Arc::new(Shared::default());
        // every child process dies with this app, even if it crashes
        let job = win32job::Job::create().expect("job");
        if let Ok(mut l) = job.query_extended_limit_info() {
            l.limit_kill_on_job_close();
            let _ = job.set_extended_limit_info(&mut l);
        }
        let job = Arc::new(job);

        let dir = info.dir.clone();
        let i2 = info.clone();
        let site = spawn_service(
            Spec {
                src: Src::Site,
                make: Box::new(move || {
                    let mut c = Command::new("node");
                    c.arg("server.js").current_dir(&dir);
                    c
                }),
                graceful: Some(Box::new(move || ask_site_to_stop(&i2))),
                reload_code: Some(RELOAD_CODE),
                alive: |s| &s.site_alive,
            },
            shared.clone(),
            job.clone(),
            true,
        );
        let dir2 = info.dir.clone();
        let tunnel = spawn_service(
            Spec {
                src: Src::Tunnel,
                make: Box::new(move || {
                    let mut c = Command::new(cloudflared_path());
                    c.args(["tunnel", "run", "proxy"]).current_dir(&dir2);
                    c
                }),
                graceful: None,
                reload_code: None,
                alive: |s| &s.tunnel_alive,
            },
            shared.clone(),
            job.clone(),
            run_tunnel,
        );
        Manager { shared, site, tunnel, info, _job: job }
    }

    /// Stop the site (so it saves its data) and the tunnel, then return.
    pub fn shutdown_blocking(&self) {
        self.tunnel.send(Cmd::Stop);
        self.site.send(Cmd::Stop);
        let t = Instant::now();
        while t.elapsed() < Duration::from_secs(15)
            && (self.shared.site_alive.load(Ordering::Relaxed) || self.shared.tunnel_alive.load(Ordering::Relaxed))
        {
            thread::sleep(Duration::from_millis(150));
        }
    }
}
