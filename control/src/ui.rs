//! The window: Overview, Traffic, Health and Log tabs.
use crate::stats::{Hour, Stats};
use crate::svc::{self, Cmd, Manager, Src};
use crate::theme::{self, alpha, AMBER, BAD, LINE, MUTED, OK, PANEL, PANEL2, STEEL, TEXT, WARN};
use chrono::{DateTime, Duration as CDur, Local, TimeZone};
use eframe::egui::{self, Color32, CornerRadius, Frame, Margin, RichText, Stroke, vec2};
use egui_plot::{Bar, BarChart, Line, Plot, PlotPoints};
use std::{
    collections::BTreeMap,
    os::windows::process::CommandExt,
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

#[derive(Clone, Copy, PartialEq)]
enum Tab {
    Overview,
    Traffic,
    Health,
    Log,
}

#[derive(Clone, Copy, PartialEq)]
enum Range {
    Day,
    Week,
    Month,
    Year,
}

pub struct App {
    mgr: Arc<Manager>,
    stats: Arc<Mutex<Stats>>,
    visible: Arc<AtomicBool>,
    _tray: tray_icon::TrayIcon,
    tab: Tab,
    range: Range,
    show_site: bool,
    show_tunnel: bool,
    show_app: bool,
    quitting: bool,
    t0: Instant,
}

impl App {
    pub fn new(mgr: Arc<Manager>, stats: Arc<Mutex<Stats>>, visible: Arc<AtomicBool>, tray: tray_icon::TrayIcon) -> Self {
        App { mgr, stats, visible, _tray: tray, tab: Tab::Overview, range: Range::Day, show_site: true, show_tunnel: true, show_app: true, quitting: false, t0: Instant::now() }
    }
}

// ---------- small helpers ----------

fn bytes(n: u64) -> String {
    let n = n as f64;
    if n >= 1e9 {
        format!("{:.1} GB", n / 1e9)
    } else if n >= 1e6 {
        format!("{:.0} MB", n / 1e6)
    } else if n >= 1e3 {
        format!("{:.0} KB", n / 1e3)
    } else {
        format!("{n:.0} B")
    }
}

fn dur(secs: i64) -> String {
    let secs = secs.max(0);
    let (d, h, m) = (secs / 86400, secs % 86400 / 3600, secs % 3600 / 60);
    if d > 0 {
        format!("{d}d {h}h {m}m")
    } else if h > 0 {
        format!("{h}h {m}m")
    } else {
        format!("{m}m {}s", secs % 60)
    }
}

fn num(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}

fn card<R>(ui: &mut egui::Ui, add: impl FnOnce(&mut egui::Ui) -> R) -> R {
    Frame::new()
        .fill(alpha(PANEL, 208))
        .stroke(Stroke::new(1.0, LINE))
        .corner_radius(CornerRadius::same(14))
        .inner_margin(Margin::same(16))
        .shadow(egui::epaint::Shadow { offset: [0, 8], blur: 24, spread: 0, color: Color32::from_black_alpha(90) })
        .show(ui, |ui| {
            ui.set_min_width(ui.available_width());
            add(ui)
        })
        .inner
}

fn heading(ui: &mut egui::Ui, s: &str) {
    ui.label(RichText::new(s.to_uppercase()).size(12.0).color(MUTED).extra_letter_spacing(1.2));
}

fn stat(ui: &mut egui::Ui, label: &str, value: &str, sub: &str, color: Color32) {
    card(ui, |ui| {
        heading(ui, label);
        ui.label(RichText::new(value).font(egui::FontId::new(27.0, theme::serif())).color(color));
        ui.label(RichText::new(sub).small().color(MUTED));
    });
}

fn pill(ui: &mut egui::Ui, text: &str, color: Color32) {
    Frame::new().fill(alpha(color, 28)).stroke(Stroke::new(1.0, alpha(color, 90))).corner_radius(CornerRadius::same(99)).inner_margin(Margin::symmetric(10, 4)).show(ui, |ui| {
        ui.label(RichText::new(format!("●  {text}")).small().color(color));
    });
}

fn bar_list(ui: &mut egui::Ui, items: &[(String, u64)], color: Color32) {
    let max = items.iter().map(|i| i.1).max().unwrap_or(1).max(1) as f32;
    for (name, n) in items {
        ui.horizontal(|ui| {
            ui.add_sized([96.0, 18.0], egui::Label::new(RichText::new(name).color(TEXT)).truncate());
            let w = (ui.available_width() - 80.0).max(40.0);
            let (rect, _) = ui.allocate_exact_size(vec2(w, 14.0), egui::Sense::hover());
            ui.painter().rect_filled(rect, CornerRadius::same(7), PANEL2);
            let mut fill = rect;
            fill.set_width((rect.width() * (*n as f32 / max)).max(6.0));
            ui.painter().rect_filled(fill, CornerRadius::same(7), alpha(color, 170));
            ui.label(RichText::new(num(*n)).color(MUTED).monospace());
        });
    }
}

fn open(target: &str) {
    let _ = Command::new("cmd").args(["/c", "start", "", target]).creation_flags(0x0800_0000).spawn();
}

fn minute_label(m: f64) -> String {
    Local.timestamp_opt(m as i64 * 60, 0).single().map(|d| d.format("%H:%M").to_string()).unwrap_or_default()
}

// ---------- traffic ranges ----------

struct Bucket {
    label: String,
    h: Hour,
}

fn hour_key(d: DateTime<Local>) -> String {
    d.format("%Y-%m-%dT%H").to_string()
}

fn buckets(hist: &BTreeMap<String, Hour>, r: Range) -> Vec<Bucket> {
    let now = Local::now();
    match r {
        Range::Day | Range::Week => {
            let n = if r == Range::Day { 24 } else { 168 };
            (0..n)
                .rev()
                .map(|i| {
                    let d = now - CDur::hours(i);
                    Bucket { label: if r == Range::Day { d.format("%H:00").to_string() } else { d.format("%a %H:00").to_string() }, h: hist.get(&hour_key(d)).cloned().unwrap_or_default() }
                })
                .collect()
        }
        Range::Month | Range::Year => {
            let n = if r == Range::Month { 30 } else { 365 };
            let mut days: BTreeMap<String, Hour> = BTreeMap::new();
            for (k, h) in hist.range(hour_key(now - CDur::days(n))..) {
                let e = days.entry(k[..10].to_string()).or_default();
                add(e, h);
            }
            (0..n)
                .rev()
                .map(|i| {
                    let d = now - CDur::days(i);
                    let key = d.format("%Y-%m-%d").to_string();
                    Bucket { label: d.format("%b %d").to_string(), h: days.get(&key).cloned().unwrap_or_default() }
                })
                .collect()
        }
    }
}

fn add(a: &mut Hour, b: &Hour) {
    a.req += b.req;
    a.auth += b.auth;
    a.anon += b.anon;
    a.rl += b.rl;
    a.s4 += b.s4;
    a.s5 += b.s5;
    a.uniq += b.uniq;
    a.peak = a.peak.max(b.peak);
    for (k, v) in &b.paths {
        *a.paths.entry(k.clone()).or_default() += v;
    }
}

// ---------- the app ----------

impl App {
    fn site_state(&self, st: &Stats) -> (String, Color32) {
        let alive = self.mgr.shared.site_alive.load(Ordering::Relaxed);
        let fresh = st.status_age.is_some_and(|a| a < Duration::from_secs(15)) && st.status.as_ref().is_some_and(|s| !s.stopped);
        if alive && fresh {
            ("Site running".into(), OK)
        } else if alive {
            ("Site starting".into(), WARN)
        } else {
            ("Site stopped".into(), BAD)
        }
    }

    fn tunnel_state(&self) -> (String, Color32) {
        let alive = self.mgr.shared.tunnel_alive.load(Ordering::Relaxed);
        let n = self.mgr.shared.tunnel_conns.load(Ordering::Relaxed);
        if alive && n > 0 {
            (format!("Tunnel connected ({n})"), OK)
        } else if alive {
            ("Tunnel connecting".into(), WARN)
        } else {
            ("Tunnel stopped".into(), BAD)
        }
    }

    fn background(&self, ctx: &egui::Context) {
        let rect = ctx.content_rect();
        let p = ctx.layer_painter(egui::LayerId::background());
        p.rect_filled(rect, 0.0, theme::BG);
        let t = self.t0.elapsed().as_secs_f32();
        let (w, h) = (rect.width(), rect.height());
        let tau = std::f32::consts::TAU;
        let osc = |period: f32, phase: f32| ((t / period) * tau + phase).sin() * 0.5 + 0.5;
        let base = w.max(h) * 0.55;
        // a lava-lamp cloud: a soft ellipse that drifts, stretches, squashes and breathes
        let cloud = |center: egui::Pos2, rx: f32, ry: f32, c: [u8; 4], breath: f32| {
            let a = (c[3] as f32 * (0.6 + 0.4 * breath)) as u8;
            let mut m = egui::Mesh::default();
            m.colored_vertex(center, Color32::from_rgba_unmultiplied(c[0], c[1], c[2], a));
            let n = 56;
            for i in 0..=n {
                let ang = i as f32 / n as f32 * tau;
                m.colored_vertex(center + vec2(ang.cos() * rx, ang.sin() * ry), Color32::TRANSPARENT);
            }
            for i in 0..n {
                m.add_triangle(0, i + 1, i + 2);
            }
            p.add(egui::Shape::mesh(m));
        };
        let at = |fx: f32, fy: f32| egui::pos2(rect.left() + w * fx, rect.top() + h * fy);
        let s1 = osc(26.0, 0.4);
        cloud(at(0.02 + 0.5 * osc(31.0, 0.0), -0.12 + 1.0 * osc(23.0, 1.0)), base * (0.9 + 0.35 * s1), base * (1.3 - 0.5 * s1), [111, 159, 196, 56], osc(11.0, 0.0));
        let s2 = osc(29.0, 2.0);
        cloud(at(0.98 - 0.5 * osc(37.0, 1.0), 1.12 - 1.0 * osc(25.0, 0.3)), base * (0.85 + 0.35 * s2), base * (1.25 - 0.45 * s2), [224, 164, 107, 44], osc(13.0, 2.0));
        let s3 = osc(33.0, 4.0);
        cloud(at(0.3 + 0.45 * osc(41.0, 2.0), 0.25 + 0.55 * osc(28.0, 5.0)), base * (0.7 + 0.4 * s3), base * (1.0 - 0.4 * s3), [125, 135, 190, 36], osc(15.0, 4.0));
        let s4 = osc(35.0, 1.5);
        cloud(at(0.55 + 0.35 * osc(33.0, 3.0), -0.1 + 0.8 * osc(31.0, 2.5)), base * (0.55 + 0.3 * s4), base * (0.75 - 0.25 * s4), [205, 125, 118, 31], osc(12.0, 1.0));
        let s5 = osc(32.0, 0.8);
        cloud(at(0.05 + 0.55 * osc(30.0, 3.5), 1.05 - 0.9 * osc(36.0, 1.2)), base * (0.5 + 0.3 * s5), base * (0.72 - 0.25 * s5), [111, 190, 175, 28], osc(14.0, 3.0));
        let s6 = osc(27.0, 2.2);
        cloud(at(0.7 - 0.4 * osc(34.0, 0.5), 1.0 - 0.8 * osc(24.0, 2.0)), base * (0.45 + 0.3 * s6), base * (0.65 - 0.25 * s6), [224, 184, 92, 25], osc(10.0, 5.0));
        // stars that twinkle
        let mut seed: u32 = 11;
        let mut next = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 8) as f32 / 16_777_216.0
        };
        for i in 0..90 {
            let (x, y, a) = (next(), next(), 0.2 + next() * 0.3);
            let tw = 0.15 + 0.85 * osc(3.0 + (i % 5) as f32 * 1.5, i as f32);
            p.circle_filled(at(x, y), 0.95, Color32::from_rgba_unmultiplied(222, 226, 236, (a * tw * 255.0) as u8));
        }
        // a shooting star every so often
        for (period, offset, y0) in [(17.0f32, 3.0f32, 0.12f32), (23.0, 11.0, 0.38)] {
            let ph = ((t + offset) % period) / period;
            if ph < 0.09 {
                let k = ph / 0.09;
                let head = at(-0.04 + 0.78 * k, y0 + 0.28 * k);
                let fade = (1.0 - (k - 0.3).abs().min(1.0)).clamp(0.0, 1.0);
                let dir = vec2(0.94, 0.34);
                for j in 0..14 {
                    let f = j as f32 / 14.0;
                    let a = (fade * (1.0 - f) * 210.0) as u8;
                    p.circle_filled(head - dir * (f * 90.0), 1.3 * (1.0 - f * 0.6), Color32::from_rgba_unmultiplied(222, 226, 236, a));
                }
            }
        }
    }

    fn top_bar(&mut self, root: &mut egui::Ui, st: &Stats) {
        egui::Panel::top("bar")
            .frame(Frame::new().fill(Color32::from_rgba_unmultiplied(15, 18, 24, 215)).stroke(Stroke::new(1.0, LINE)).inner_margin(Margin::symmetric(20, 10)))
            .show(root, |ui| {
                ui.horizontal(|ui| {
                    ui.label(RichText::new("christomags").font(egui::FontId::new(21.0, theme::serif())).color(TEXT));
                    ui.add_space(14.0);
                    for (tab, name) in [(Tab::Overview, "Overview"), (Tab::Traffic, "Traffic"), (Tab::Health, "Health"), (Tab::Log, "Log")] {
                        let on = self.tab == tab;
                        let b = egui::Button::new(RichText::new(name).color(if on { TEXT } else { MUTED }).size(14.5))
                            .fill(if on { Color32::from_black_alpha(95) } else { Color32::TRANSPARENT })
                            .stroke(Stroke::new(1.0, if on { Color32::from_white_alpha(10) } else { Color32::TRANSPARENT }))
                            .corner_radius(CornerRadius::same(10));
                        let r = ui.add(b);
                        if on {
                            let y = r.rect.bottom() - 3.0;
                            let c = r.rect.center().x;
                            ui.painter().line_segment([egui::pos2(c - 14.0, y), egui::pos2(c + 14.0, y)], Stroke::new(2.0, alpha(AMBER, 150)));
                        }
                        if r.clicked() {
                            self.tab = tab;
                        }
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        let (t, tc) = self.tunnel_state();
                        pill(ui, &t, tc);
                        let (s, sc) = self.site_state(st);
                        pill(ui, &s, sc);
                    });
                });
            });
    }

    fn controls(&self, ui: &mut egui::Ui) {
        let sh = &self.mgr.shared;
        ui.horizontal_wrapped(|ui| {
            if sh.site_alive.load(Ordering::Relaxed) {
                if ui.button("Restart site").clicked() {
                    self.mgr.site.send(Cmd::Restart);
                }
                if ui.button("Stop site").clicked() {
                    self.mgr.site.send(Cmd::Stop);
                }
            } else if ui.button("Start site").clicked() {
                self.mgr.site.send(Cmd::Start);
            }
            if sh.tunnel_alive.load(Ordering::Relaxed) {
                if ui.button("Restart tunnel").clicked() {
                    self.mgr.tunnel.send(Cmd::Restart);
                }
                if ui.button("Stop tunnel").clicked() {
                    self.mgr.tunnel.send(Cmd::Stop);
                }
            } else if ui.button("Start tunnel").clicked() {
                self.mgr.tunnel.send(Cmd::Start);
            }
            if ui.button("Open site").clicked() {
                let url = if self.mgr.info.public_url.is_empty() { format!("http://127.0.0.1:{}", self.mgr.info.port) } else { self.mgr.info.public_url.clone() };
                open(&url);
            }
            if ui.button("Open folder").clicked() {
                open(&self.mgr.info.dir.to_string_lossy());
            }
        });
    }

    fn overview(&mut self, ui: &mut egui::Ui, st: &Stats) {
        let s = st.status.clone().unwrap_or_default();
        let live = st.status_age.is_some_and(|a| a < Duration::from_secs(15)) && !s.stopped;
        let up = if live && s.started_at > 0 { dur((Local::now().timestamp_millis() - s.started_at) / 1000) } else { "–".into() };
        let (ss, sc) = self.site_state(st);
        let (ts, tc) = self.tunnel_state();
        ui.columns(4, |c| {
            stat(&mut c[0], "Site", ss.trim_start_matches("Site "), &format!("up {up}"), sc);
            stat(&mut c[1], "Tunnel", ts.trim_start_matches("Tunnel "), &self.mgr.info.public_url.trim_start_matches("https://").to_string(), tc);
            stat(&mut c[2], "Online now", &(s.online.len() as u64 + s.guests).to_string(), &format!("{} signed in · {} guests", s.online.len(), s.guests), STEEL);
            stat(&mut c[3], "Requests / min", &num(if live { s.rpm } else { 0 }), "last 60 seconds", AMBER);
        });
        card(ui, |ui| {
            ui.horizontal(|ui| {
                heading(ui, "Requests · last 3 hours");
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(RichText::new("━ requests").small().color(AMBER));
                    ui.label(RichText::new("━ rate-limited").small().color(BAD));
                });
            });
            let req: Vec<[f64; 2]> = s.minutes.iter().map(|m| [m.0, m.1]).collect();
            let rl: Vec<[f64; 2]> = s.minutes.iter().map(|m| [m.0, m.2]).collect();
            Plot::new("rpm")
                .height(190.0)
                .allow_zoom(false)
                .allow_drag(false)
                .allow_scroll(false)
                .allow_boxed_zoom(false)
                .include_y(0.0)
                .show_grid([false, true])
                .x_grid_spacer(egui_plot::uniform_grid_spacer(|i| { let span = i.bounds.1 - i.bounds.0; let b = if span <= 12.0 { 1.0 } else if span <= 40.0 { 5.0 } else if span <= 100.0 { 10.0 } else { 30.0 }; [b, b * 5.0, b * 10.0] }))
                .x_axis_formatter(|m, _| if (m.value - m.value.round()).abs() < 1e-6 { minute_label(m.value) } else { String::new() })
                .y_axis_min_width(34.0)
                .show(ui, |p| {
                    p.line(Line::new("requests", PlotPoints::from(req)).color(AMBER).width(2.0).fill(0.0));
                    p.line(Line::new("rate-limited", PlotPoints::from(rl)).color(BAD).width(1.5));
                });
        });
        ui.columns(2, |c| {
            card(&mut c[0], |ui| {
                heading(ui, "Online now");
                if s.online.is_empty() && s.guests == 0 {
                    ui.label(RichText::new("Nobody right now.").color(MUTED));
                }
                for n in &s.online {
                    ui.label(RichText::new(format!("●  {n}")).color(OK));
                }
                if s.guests > 0 {
                    ui.label(RichText::new(format!("●  {} guest{}", s.guests, if s.guests == 1 { "" } else { "s" })).color(STEEL));
                }
                ui.add_space(4.0);
            });
            card(&mut c[1], |ui| {
                heading(ui, "Busiest pages · 24 h");
                if s.top.is_empty() {
                    ui.label(RichText::new("No traffic yet.").color(MUTED));
                }
                bar_list(ui, &s.top, STEEL);
            });
        });
        card(ui, |ui| {
            heading(ui, "Controls");
            self.controls(ui);
            ui.add_space(2.0);
            ui.horizontal(|ui| {
                if ui.button(RichText::new("Stop site and quit").color(BAD)).clicked() {
                    self.quit();
                }
                ui.label(RichText::new("Closing the window keeps everything running in the tray.").small().color(MUTED));
            });
        });
    }

    fn quit(&mut self) {
        self.quitting = true;
        let m = self.mgr.clone();
        std::thread::spawn(move || {
            m.shutdown_blocking();
            std::process::exit(0);
        });
    }

    fn traffic(&mut self, ui: &mut egui::Ui, st: &Stats) {
        ui.horizontal(|ui| {
            for (r, n) in [(Range::Day, "24 hours"), (Range::Week, "7 days"), (Range::Month, "30 days"), (Range::Year, "1 year")] {
                if ui.selectable_label(self.range == r, n).clicked() {
                    self.range = r;
                }
            }
            ui.label(RichText::new(format!("{} hours recorded", num(st.history.len() as u64))).small().color(MUTED));
        });
        let bs = buckets(&st.history, self.range);
        let mut tot = Hour::default();
        for b in &bs {
            add(&mut tot, &b.h);
        }
        let busiest = bs.iter().max_by_key(|b| b.h.req).filter(|b| b.h.req > 0);
        ui.columns(4, |c| {
            stat(&mut c[0], "Requests", &num(tot.req), &format!("{} signed in · {} signed out", num(tot.auth), num(tot.anon)), AMBER);
            stat(&mut c[1], "Visitor-hours", &num(tot.uniq), "distinct visitors, counted per hour", STEEL);
            stat(&mut c[2], "Problems", &num(tot.s5), &format!("{} server errors · {} not found/denied", num(tot.s5), num(tot.s4)), if tot.s5 > 0 { BAD } else { OK });
            stat(&mut c[3], "Rate-limited", &num(tot.rl), &format!("peak {} requests in a minute", num(tot.peak)), if tot.rl > 0 { WARN } else { OK });
        });
        let day_mode = matches!(self.range, Range::Month | Range::Year);
        card(ui, |ui| {
            ui.horizontal(|ui| {
                heading(ui, if day_mode { "Requests per day" } else { "Requests per hour" });
                if let Some(b) = busiest {
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        ui.label(RichText::new(format!("busiest: {} ({})", b.label, num(b.h.req))).small().color(MUTED));
                    });
                }
            });
            let labels: Vec<String> = bs.iter().map(|b| b.label.clone()).collect();
            let bars: Vec<Bar> = bs.iter().enumerate().map(|(i, b)| Bar::new(i as f64, b.h.req as f64).width(0.8).fill(AMBER)).collect();
            let rl: Vec<[f64; 2]> = bs.iter().enumerate().map(|(i, b)| [i as f64, b.h.rl as f64]).collect();
            let n = bs.len();
            let step = ((n as f64) / 8.0).ceil().max(1.0);
            Plot::new(("traffic", self.range as u8))
                .height(260.0)
                .allow_zoom(false)
                .allow_drag(false)
                .allow_scroll(false)
                .allow_boxed_zoom(false)
                .include_y(0.0)
                .show_grid([false, true])
                .y_axis_min_width(40.0)
                .x_grid_spacer(egui_plot::uniform_grid_spacer(move |_| [step, step * 2.0, step * 4.0]))
                .x_axis_formatter(move |m, _| {
                    let i = m.value.round();
                    if (m.value - i).abs() < 0.01 && i >= 0.0 && (i as usize) < n && (i as usize) % (step as usize) == 0 { labels[i as usize].clone() } else { String::new() }
                })
                .show(ui, |p| {
                    p.bar_chart(BarChart::new("requests", bars).color(AMBER));
                    p.line(Line::new("rate-limited", PlotPoints::from(rl)).color(BAD).width(1.5));
                });
        });
        ui.columns(2, |c| {
            card(&mut c[0], |ui| {
                heading(ui, "Where the traffic goes");
                let mut v: Vec<(String, u64)> = tot.paths.iter().map(|(k, v)| (k.clone(), *v)).collect();
                v.sort_by(|a, b| b.1.cmp(&a.1));
                v.truncate(10);
                if v.is_empty() {
                    ui.label(RichText::new("No traffic in this range.").color(MUTED));
                }
                bar_list(ui, &v, STEEL);
            });
            card(&mut c[1], |ui| {
                heading(ui, "Signed in vs signed out");
                let total = (tot.auth + tot.anon).max(1) as f32;
                let (rect, _) = ui.allocate_exact_size(vec2(ui.available_width(), 18.0), egui::Sense::hover());
                ui.painter().rect_filled(rect, CornerRadius::same(9), alpha(MUTED, 60));
                let mut left = rect;
                left.set_width(rect.width() * tot.auth as f32 / total);
                ui.painter().rect_filled(left, CornerRadius::same(9), alpha(OK, 190));
                ui.label(RichText::new(format!("{:.0}% of requests came from signed-in accounts", tot.auth as f32 / total * 100.0)).color(TEXT));
                ui.label(RichText::new("Signed-out requests include sign-in pages, scanners and anything blocked.").small().color(MUTED));
            });
        });
    }

    fn health(&mut self, ui: &mut egui::Ui, st: &Stats) {
        let s = st.status.clone().unwrap_or_default();
        let d = &st.disk;
        let used_pct = if d.total > 0 { 100.0 - d.free as f64 / d.total as f64 * 100.0 } else { 0.0 };
        ui.columns(4, |c| {
            stat(&mut c[0], "Memory", &bytes(s.rss), &format!("{} in use by the program", bytes(s.heap)), STEEL);
            stat(&mut c[1], "Disk free", &bytes(d.free), &format!("of {} · {used_pct:.0}% used", bytes(d.total)), if used_pct > 90.0 { BAD } else { OK });
            stat(&mut c[2], "Node", s.node.trim_start_matches('v'), "site runtime", MUTED);
            stat(&mut c[3], "Recent errors", &s.errors.len().to_string(), "kept by the site", if s.errors.is_empty() { OK } else { WARN });
        });
        ui.columns(2, |c| {
            card(&mut c[0], |ui| {
                heading(ui, "Storage used by the site");
                let mut v = d.dirs.clone();
                v.sort_by(|a, b| b.1.cmp(&a.1));
                let max = v.first().map(|x| x.1).unwrap_or(1).max(1) as f32;
                for (name, n) in v {
                    ui.horizontal(|ui| {
                        ui.add_sized([96.0, 18.0], egui::Label::new(name));
                        let w = (ui.available_width() - 90.0).max(40.0);
                        let (rect, _) = ui.allocate_exact_size(vec2(w, 14.0), egui::Sense::hover());
                        ui.painter().rect_filled(rect, CornerRadius::same(7), PANEL2);
                        let mut f = rect;
                        f.set_width((rect.width() * n as f32 / max).max(4.0));
                        ui.painter().rect_filled(f, CornerRadius::same(7), alpha(AMBER, 160));
                        ui.label(RichText::new(bytes(n)).monospace().color(MUTED));
                    });
                }
            });
            card(&mut c[1], |ui| {
                heading(ui, "Latest backups");
                if d.backups.is_empty() {
                    ui.label(RichText::new("No backups found.").color(MUTED));
                }
                for (name, size, when) in &d.backups {
                    let t: DateTime<Local> = (*when).into();
                    ui.horizontal(|ui| {
                        ui.label(RichText::new(t.format("%b %d  %H:%M").to_string()).color(TEXT));
                        ui.label(RichText::new(format!("{}  ·  {}", bytes(*size), name)).small().color(MUTED));
                    });
                }
            });
        });
        card(ui, |ui| {
            heading(ui, "Recent errors");
            if s.errors.is_empty() {
                ui.label(RichText::new("Nothing has gone wrong since the site started.").color(OK));
            }
            for (t, msg) in s.errors.iter().take(12) {
                let when = Local.timestamp_millis_opt(*t).single().map(|d| d.format("%H:%M:%S").to_string()).unwrap_or_default();
                ui.horizontal_wrapped(|ui| {
                    ui.label(RichText::new(when).monospace().color(MUTED));
                    ui.label(RichText::new(msg).color(WARN));
                });
            }
        });
    }

    fn log(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.checkbox(&mut self.show_site, "Site");
            ui.checkbox(&mut self.show_tunnel, "Tunnel");
            ui.checkbox(&mut self.show_app, "App");
            if ui.button("Clear").clicked() {
                self.mgr.shared.log.lock().unwrap().clear();
            }
        });
        card(ui, |ui| {
            egui::ScrollArea::vertical().stick_to_bottom(true).auto_shrink([false, false]).max_height(ui.available_height() - 8.0).show(ui, |ui| {
                let log = self.mgr.shared.log.lock().unwrap();
                for l in log.iter() {
                    let (tag, col, on) = match l.src {
                        Src::Site => ("site  ", AMBER, self.show_site),
                        Src::Tunnel => ("tunnel", STEEL, self.show_tunnel),
                        Src::App => ("app   ", MUTED, self.show_app),
                    };
                    if !on {
                        continue;
                    }
                    ui.horizontal_wrapped(|ui| {
                        ui.spacing_mut().item_spacing.x = 8.0;
                        ui.label(RichText::new(l.at.format("%H:%M:%S").to_string()).monospace().color(alpha(MUTED, 170)));
                        ui.label(RichText::new(tag).monospace().color(col));
                        ui.label(RichText::new(&l.text).monospace().color(TEXT));
                    });
                }
            });
        });
    }
}

impl eframe::App for App {
    fn ui(&mut self, root: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = &root.ctx().clone();
        if ctx.input(|i| i.viewport().close_requested()) && !self.quitting {
            ctx.send_viewport_cmd(egui::ViewportCommand::CancelClose);
            ctx.send_viewport_cmd(egui::ViewportCommand::Visible(false));
            self.visible.store(false, Ordering::Relaxed);
        }
        if self.visible.load(Ordering::Relaxed) {
            ctx.request_repaint_after(Duration::from_millis(33));
        }
        self.background(ctx);
        let stats = self.stats.clone();
        let st = stats.lock().unwrap();
        self.top_bar(root, &st);
        egui::CentralPanel::default().frame(Frame::new().inner_margin(Margin::symmetric(24, 18))).show(root, |ui| {
            if self.quitting {
                ui.vertical_centered(|ui| {
                    ui.add_space(120.0);
                    ui.label(RichText::new("Stopping the site and saving everything…").font(egui::FontId::new(24.0, theme::serif())));
                });
                return;
            }
            if self.tab == Tab::Log {
                self.log(ui);
            } else {
                egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
                    ui.spacing_mut().item_spacing = vec2(14.0, 14.0);
                    match self.tab {
                        Tab::Overview => self.overview(ui, &st),
                        Tab::Traffic => self.traffic(ui, &st),
                        Tab::Health => self.health(ui, &st),
                        Tab::Log => {}
                    }
                });
            }
        });
    }
}

#[allow(dead_code)]
fn _unused(_: &svc::Manager) {}
