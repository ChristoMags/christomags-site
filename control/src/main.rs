#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Dusk Control: runs the site and the Cloudflare tunnel and shows how they are doing.
mod stats;
mod svc;
mod theme;
mod ui;

use eframe::egui;
use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
};
use svc::Manager;
use tray_icon::{
    menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
};

const DEFAULT_LOCK_PORT: u16 = 47931;

/// Testing a build next to a running copy: set DUSK_LOCK_PORT to another number.
fn lock_port() -> u16 {
    std::env::var("DUSK_LOCK_PORT").ok().and_then(|v| v.parse().ok()).unwrap_or(DEFAULT_LOCK_PORT)
}
const ICON_PNG: &[u8] = include_bytes!("../../public/icon-192.png");

fn load_icon() -> (Vec<u8>, u32, u32) {
    let img = image::load_from_memory(ICON_PNG).expect("icon").into_rgba8();
    let (w, h) = img.dimensions();
    (img.into_raw(), w, h)
}

fn show_window(ctx: &egui::Context, visible: &AtomicBool) {
    visible.store(true, Ordering::Relaxed);
    ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
    ctx.send_viewport_cmd(egui::ViewportCommand::Minimized(false));
    ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
    ctx.request_repaint();
}

fn main() -> eframe::Result {
    // only one copy: a second launch just brings the first one to the front
    let listener = match TcpListener::bind(("127.0.0.1", lock_port())) {
        Ok(l) => l,
        Err(_) => {
            if let Ok(mut s) = TcpStream::connect(("127.0.0.1", lock_port())) {
                let _ = s.write_all(b"show");
            }
            return Ok(());
        }
    };

    let Some(dir) = svc::find_site_dir() else {
        rfd_message("Dusk Control", "Could not find the site folder (server.js and config.json). Put this program inside the site folder.");
        return Ok(());
    };
    let info = svc::read_site_info(&dir);
    let manager = Arc::new(Manager::new(info.clone(), !std::env::args().any(|a| a == "--no-tunnel")));
    let stats = stats::start(dir.clone());
    let visible = Arc::new(AtomicBool::new(true));

    let (rgba, iw, ih) = load_icon();
    let viewport = egui::ViewportBuilder::default()
        .with_title("Dusk Control")
        .with_inner_size([1120.0, 740.0])
        .with_min_inner_size([860.0, 560.0])
        .with_icon(egui::IconData { rgba: rgba.clone(), width: iw, height: ih });
    let options = eframe::NativeOptions { viewport, ..Default::default() };

    let m2 = manager.clone();
    let vis2 = visible.clone();
    eframe::run_native(
        "Dusk Control",
        options,
        Box::new(move |cc| {
            theme::apply(&cc.egui_ctx);
            *manager.shared.ctx.lock().unwrap() = Some(cc.egui_ctx.clone());

            // tray icon and menu
            let menu = Menu::new();
            let open = MenuItem::new("Open Dusk Control", true, None);
            let restart = MenuItem::new("Restart site", true, None);
            let quit = MenuItem::new("Stop site and quit", true, None);
            let _ = menu.append_items(&[&open, &restart, &PredefinedMenuItem::separator(), &quit]);
            let icon = tray_icon::Icon::from_rgba(rgba, iw, ih).expect("tray icon");
            let tray = TrayIconBuilder::new().with_menu(Box::new(menu)).with_menu_on_left_click(false).with_tooltip("Dusk Control").with_icon(icon).build().expect("tray");

            let (open_id, restart_id, quit_id) = (open.id().clone(), restart.id().clone(), quit.id().clone());
            {
                let (ctx, vis, mgr) = (cc.egui_ctx.clone(), vis2.clone(), m2.clone());
                MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |e: MenuEvent| {
                    if e.id == open_id {
                        show_window(&ctx, &vis);
                    } else if e.id == restart_id {
                        mgr.site.send(svc::Cmd::Restart);
                    } else if e.id == quit_id {
                        mgr.shutdown_blocking();
                        std::process::exit(0);
                    }
                })));
            }
            {
                let (ctx, vis) = (cc.egui_ctx.clone(), vis2.clone());
                TrayIconEvent::set_event_handler(Some(move |e: TrayIconEvent| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_window(&ctx, &vis);
                    }
                }));
            }
            // a second launch asks the first one to show itself
            {
                let (ctx, vis) = (cc.egui_ctx.clone(), vis2.clone());
                thread::spawn(move || {
                    for s in listener.incoming().flatten() {
                        let mut s = s;
                        let mut b = [0u8; 8];
                        let _ = s.read(&mut b);
                        show_window(&ctx, &vis);
                    }
                });
            }
            Ok(Box::new(ui::App::new(m2.clone(), stats.clone(), vis2.clone(), tray)))
        }),
    )
}

fn rfd_message(title: &str, text: &str) {
    use std::os::windows::ffi::OsStrExt;
    let w = |s: &str| std::ffi::OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>();
    #[link(name = "user32")]
    unsafe extern "system" {
        fn MessageBoxW(h: isize, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    // SAFETY: both strings are NUL terminated
    unsafe { MessageBoxW(0, w(text).as_ptr(), w(title).as_ptr(), 0x10) };
}
