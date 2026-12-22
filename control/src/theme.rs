//! The "Dusk" look, matching the website: cold dark surfaces, one muted warm accent.
use eframe::egui::{self, Color32, FontData, FontDefinitions, FontFamily, FontId, Stroke, TextStyle};
use std::sync::Arc;

pub const BG: Color32 = Color32::from_rgb(0x0f, 0x12, 0x18);
pub const PANEL: Color32 = Color32::from_rgb(0x16, 0x1b, 0x24);
pub const PANEL2: Color32 = Color32::from_rgb(0x1d, 0x23, 0x30);
pub const LINE: Color32 = Color32::from_rgb(0x2a, 0x31, 0x40);
pub const TEXT: Color32 = Color32::from_rgb(0xd6, 0xda, 0xe3);
pub const MUTED: Color32 = Color32::from_rgb(0x8a, 0x93, 0xa6);
pub const AMBER: Color32 = Color32::from_rgb(0xe0, 0xa4, 0x6b);
pub const STEEL: Color32 = Color32::from_rgb(0x6f, 0x9f, 0xc4);
pub const OK: Color32 = Color32::from_rgb(0x7f, 0xc7, 0x9a);
pub const BAD: Color32 = Color32::from_rgb(0xe0, 0x7a, 0x76);
pub const WARN: Color32 = Color32::from_rgb(0xe0, 0xb8, 0x5c);

pub fn serif() -> FontFamily {
    FontFamily::Name("serif".into())
}

fn load(name: &str) -> Option<Vec<u8>> {
    std::fs::read(format!("C:\\Windows\\Fonts\\{name}")).ok()
}

pub fn apply(ctx: &egui::Context) {
    // Georgia (the site's fallback for Fraunces) for titles, Segoe UI for the rest; both ship with Windows
    let mut fonts = FontDefinitions::default();
    if let Some(b) = load("segoeui.ttf") {
        fonts.font_data.insert("segoe".into(), Arc::new(FontData::from_owned(b)));
        fonts.families.get_mut(&FontFamily::Proportional).unwrap().insert(0, "segoe".into());
    }
    if let Some(b) = load("georgiab.ttf").or_else(|| load("georgia.ttf")) {
        fonts.font_data.insert("georgia".into(), Arc::new(FontData::from_owned(b)));
        let mut fam = vec!["georgia".to_string()];
        fam.extend(fonts.families[&FontFamily::Proportional].clone());
        fonts.families.insert(serif(), fam);
    } else {
        let fam = fonts.families[&FontFamily::Proportional].clone();
        fonts.families.insert(serif(), fam);
    }
    if let Some(b) = load("consola.ttf") {
        fonts.font_data.insert("consola".into(), Arc::new(FontData::from_owned(b)));
        fonts.families.get_mut(&FontFamily::Monospace).unwrap().insert(0, "consola".into());
    }
    ctx.set_fonts(fonts);

    let mut v = egui::Visuals::dark();
    v.panel_fill = Color32::TRANSPARENT; // the drifting background shows through
    v.window_fill = PANEL;
    v.extreme_bg_color = Color32::from_rgb(0x0d, 0x10, 0x16);
    v.faint_bg_color = Color32::from_rgb(0x13, 0x18, 0x21);
    v.override_text_color = Some(TEXT);
    v.hyperlink_color = AMBER;
    v.selection.bg_fill = Color32::from_rgba_unmultiplied(0xe0, 0xa4, 0x6b, 70);
    v.selection.stroke = Stroke::new(1.0, AMBER);
    v.widgets.noninteractive.bg_stroke = Stroke::new(1.0, LINE);
    v.widgets.noninteractive.fg_stroke = Stroke::new(1.0, TEXT);
    for w in [&mut v.widgets.inactive, &mut v.widgets.hovered, &mut v.widgets.active] {
        w.corner_radius = egui::CornerRadius::same(10);
    }
    v.widgets.inactive.bg_fill = PANEL2;
    v.widgets.inactive.weak_bg_fill = PANEL2;
    v.widgets.inactive.bg_stroke = Stroke::new(1.0, LINE);
    v.widgets.inactive.fg_stroke = Stroke::new(1.0, TEXT);
    v.widgets.hovered.bg_fill = Color32::from_rgb(0x26, 0x2d, 0x3d);
    v.widgets.hovered.weak_bg_fill = Color32::from_rgb(0x26, 0x2d, 0x3d);
    v.widgets.hovered.bg_stroke = Stroke::new(1.0, Color32::from_rgba_unmultiplied(0xe0, 0xa4, 0x6b, 130));
    v.widgets.hovered.fg_stroke = Stroke::new(1.0, TEXT);
    v.widgets.active.bg_fill = Color32::from_rgba_unmultiplied(0xe0, 0xa4, 0x6b, 60);
    v.widgets.active.weak_bg_fill = Color32::from_rgba_unmultiplied(0xe0, 0xa4, 0x6b, 60);
    v.widgets.active.bg_stroke = Stroke::new(1.0, AMBER);
    v.window_corner_radius = egui::CornerRadius::same(14);
    v.window_stroke = Stroke::new(1.0, LINE);
    ctx.set_visuals(v);

    ctx.global_style_mut(|s| {
        s.spacing.item_spacing = egui::vec2(10.0, 10.0);
        s.spacing.button_padding = egui::vec2(14.0, 7.0);
        s.text_styles.insert(TextStyle::Body, FontId::new(15.0, FontFamily::Proportional));
        s.text_styles.insert(TextStyle::Button, FontId::new(14.5, FontFamily::Proportional));
        s.text_styles.insert(TextStyle::Heading, FontId::new(26.0, serif()));
        s.text_styles.insert(TextStyle::Small, FontId::new(12.5, FontFamily::Proportional));
        s.text_styles.insert(TextStyle::Monospace, FontId::new(13.0, FontFamily::Monospace));
    });
}

pub fn alpha(c: Color32, a: u8) -> Color32 {
    Color32::from_rgba_unmultiplied(c.r(), c.g(), c.b(), a)
}
