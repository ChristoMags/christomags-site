//! Reads the numbers the site writes (status.json, traffic-history.json) and a little disk information.
use serde_json::Value;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant, SystemTime},
};

#[derive(Default, Clone)]
pub struct Status {
    pub t: i64,
    pub started_at: i64,
    pub stopped: bool,
    pub node: String,
    pub rss: u64,
    pub heap: u64,
    pub rpm: u64,
    pub online: Vec<String>,
    pub guests: u64,
    pub errors: Vec<(i64, String)>,
    /// (minute index, requests, rate limited, 5xx)
    pub minutes: Vec<(f64, f64, f64, f64)>,
    pub top: Vec<(String, u64)>,
}

#[derive(Default, Clone)]
pub struct Hour {
    pub req: u64,
    pub auth: u64,
    pub anon: u64,
    pub rl: u64,
    pub s4: u64,
    pub s5: u64,
    pub uniq: u64,
    pub peak: u64,
    pub paths: BTreeMap<String, u64>,
}

#[derive(Default, Clone)]
pub struct Disk {
    pub free: u64,
    pub total: u64,
    pub dirs: Vec<(String, u64)>,
    pub backups: Vec<(String, u64, SystemTime)>,
}

#[derive(Default)]
pub struct Stats {
    pub status: Option<Status>,
    pub status_age: Option<Duration>,
    pub history: BTreeMap<String, Hour>,
    pub disk: Disk,
}

fn u(v: &Value) -> u64 {
    v.as_u64().unwrap_or(0)
}

fn read_status(dir: &Path) -> Option<(Status, Duration)> {
    let p = crate::svc::data_path(dir, "status.json");
    let age = std::fs::metadata(&p).and_then(|m| m.modified()).ok().and_then(|m| m.elapsed().ok()).unwrap_or_default();
    let v: Value = serde_json::from_str(&std::fs::read_to_string(&p).ok()?).ok()?;
    let mut s = Status { t: v["t"].as_i64().unwrap_or(0), stopped: v["stopped"].as_bool().unwrap_or(false), ..Default::default() };
    s.started_at = v["startedAt"].as_i64().unwrap_or(0);
    s.node = v["node"].as_str().unwrap_or("").to_string();
    s.rss = u(&v["rss"]);
    s.heap = u(&v["heap"]);
    s.rpm = u(&v["rpm"]);
    s.guests = u(&v["guests"]);
    s.online = v["online"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    s.errors = v["errors"]
        .as_array()
        .map(|a| a.iter().map(|e| (e["t"].as_i64().unwrap_or(0), e["msg"].as_str().unwrap_or("").to_string())).collect())
        .unwrap_or_default();
    s.minutes = v["minutes"]
        .as_array()
        .map(|a| a.iter().map(|m| (m[0].as_f64().unwrap_or(0.0), m[1].as_f64().unwrap_or(0.0), m[2].as_f64().unwrap_or(0.0), m[3].as_f64().unwrap_or(0.0))).collect())
        .unwrap_or_default();
    s.top = v["topToday"].as_array().map(|a| a.iter().map(|x| (x[0].as_str().unwrap_or("").to_string(), u(&x[1]))).collect()).unwrap_or_default();
    Some((s, age))
}

fn read_history(dir: &Path) -> Option<BTreeMap<String, Hour>> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(crate::svc::data_path(dir, "traffic-history.json")).ok()?).ok()?;
    let mut out = BTreeMap::new();
    for (k, h) in v["hours"].as_object()? {
        let mut hr = Hour { req: u(&h["req"]), auth: u(&h["auth"]), anon: u(&h["anon"]), rl: u(&h["rl"]), s4: u(&h["s4"]), s5: u(&h["s5"]), uniq: u(&h["uniq"]), peak: u(&h["peak"]), ..Default::default() };
        if let Some(p) = h["paths"].as_object() {
            for (name, n) in p {
                hr.paths.insert(name.clone(), u(n));
            }
        }
        out.insert(k.clone(), hr);
    }
    Some(out)
}

fn dir_size(p: &Path, depth: u32) -> u64 {
    let Ok(rd) = std::fs::read_dir(p) else { return std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) };
    let mut n = 0;
    for e in rd.flatten() {
        let Ok(m) = e.metadata() else { continue };
        if m.is_dir() {
            if depth < 8 {
                n += dir_size(&e.path(), depth + 1);
            }
        } else {
            n += m.len();
        }
    }
    n
}

fn free_space(p: &Path) -> (u64, u64) {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let w: Vec<u16> = p.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let (mut avail, mut total, mut free) = (0u64, 0u64, 0u64);
    // SAFETY: valid NUL-terminated path and valid out pointers
    let ok = unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut avail, &mut total, &mut free) };
    if ok != 0 { (avail, total) } else { (0, 0) }
}

fn read_disk(dir: &Path) -> Disk {
    let (free, total) = free_space(dir);
    let mut dirs: Vec<(String, u64)> = ["movies", "games", "saves", "uploads", "avatars", "backups"]
        .iter()
        .map(|d| (d.to_string(), dir_size(&dir.join(d), 0)))
        .collect();
    let json_bytes = |d: std::path::PathBuf| -> u64 {
        std::fs::read_dir(d)
            .map(|rd| rd.flatten().filter(|e| e.path().extension().is_some_and(|x| x == "json")).filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum())
            .unwrap_or(0)
    };
    let data: u64 = json_bytes(dir.join("data")) + json_bytes(dir.to_path_buf());
    dirs.push(("data files".into(), data));
    let mut backups = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir.join("backups")) {
        for e in rd.flatten() {
            if let Ok(m) = e.metadata() {
                backups.push((e.file_name().to_string_lossy().to_string(), if m.is_dir() { dir_size(&e.path(), 0) } else { m.len() }, m.modified().unwrap_or(SystemTime::UNIX_EPOCH)));
            }
        }
    }
    backups.sort_by(|a, b| b.2.cmp(&a.2));
    backups.truncate(8);
    Disk { free, total, dirs, backups }
}

pub fn start(dir: PathBuf) -> Arc<Mutex<Stats>> {
    let stats = Arc::new(Mutex::new(Stats::default()));
    let s2 = stats.clone();
    thread::spawn(move || {
        let (mut last_hist, mut last_disk): (Option<Instant>, Option<Instant>) = (None, None);
        loop {
            let st = read_status(&dir);
            let hist = if last_hist.is_none_or(|t| t.elapsed() > Duration::from_secs(20)) {
                last_hist = Some(Instant::now());
                read_history(&dir)
            } else {
                None
            };
            let disk = if last_disk.is_none_or(|t| t.elapsed() > Duration::from_secs(90)) {
                last_disk = Some(Instant::now());
                Some(read_disk(&dir))
            } else {
                None
            };
            {
                let mut g = s2.lock().unwrap();
                match st {
                    Some((s, age)) => {
                        g.status = Some(s);
                        g.status_age = Some(age);
                    }
                    None => {
                        g.status = None;
                        g.status_age = None;
                    }
                }
                if let Some(h) = hist {
                    g.history = h;
                }
                if let Some(d) = disk {
                    g.disk = d;
                }
            }
            thread::sleep(Duration::from_secs(2));
        }
    });
    stats
}
