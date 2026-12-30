// Seek-bar preview pictures for YouTube. YouTube publishes "storyboards": sheets holding a grid of small frames
// taken at even steps through the video. yt-dlp lists them next to the video formats (sb0, sb1, ...).
const LONG_SIDE = 160; // how big the preview is drawn, in pixels (the long side, so Shorts work too)

const num = (x) => Number.isFinite(x) && x > 0;
const usable = (f) => f && /^sb\d+$/.test(f.format_id) && [f.width, f.height, f.rows, f.columns, f.fps].every(num)
  && Array.isArray(f.fragments) && f.fragments.length > 0 && f.fragments.every((x) => /^https:\/\/([\w-]+\.)*ytimg\.com\//.test(x?.url));

// Which size to use, out of the ones this video has. Bigger frames are sharper but fit fewer to a sheet, so more downloads.
// TODO(human): decide the trade-off. For now: the smallest size that fills the preview box, or else the biggest there is.
export function pickBoard(boards) {
  const side = (f) => Math.max(f.width, f.height);
  const sorted = [...boards].sort((a, b) => side(a) - side(b));
  return sorted.find((f) => side(f) >= LONG_SIDE) || sorted.at(-1);
}

// What the player needs, or null when the video has no storyboard. toUrl turns a YouTube picture address into one on this site.
export function storyboardOf(info, toUrl = (u) => u) {
  const boards = (Array.isArray(info?.formats) ? info.formats : []).filter(usable);
  if (!boards.length) return null;
  const f = pickBoard(boards), room = f.rows * f.columns * f.fragments.length;
  const seconds = num(info.duration) ? info.duration : f.fragments.reduce((t, x) => t + (x.duration || 0), 0);
  return {
    w: f.width, h: f.height, cols: f.columns, rows: f.rows,
    every: 1 / f.fps, // seconds between two frames
    count: Math.min(room, Math.max(1, Math.round(seconds * f.fps)) || room), // the last sheet is usually not full
    size: LONG_SIDE,
    sheets: f.fragments.map((x) => toUrl(x.url)),
  };
}
