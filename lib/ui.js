// Shared look + page builders. Static gradients only (no blur / animation) so it stays light on a Chromebook.
import { view } from './view.js';
import { esc, fmtUntil } from './util.js';
import { PING_JS } from './ping.js';

export const CSS = view('site.css');

export const YT_LOGO = (w = 22) => `<svg class="yt" width="${w}" height="${Math.round(w * 0.72)}" viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5.5" fill="#f03"/><path d="M11 5.2v9.6l8.3-4.8z" fill="#fff"/></svg>`;

const BADGE_JS = '<script>' + view('chat-badge.js') + '</script>';

export const ACCENTS = { blue: ['#6d8dff', '#5a78f0', '#a78bfa', '109,141,255'], purple: ['#a78bfa', '#8b5cf6', '#f0abfc', '167,139,250'], pink: ['#f783ac', '#e64980', '#fcc2d7', '247,131,172'], green: ['#4ade80', '#22b45a', '#38d9a9', '74,222,128'], orange: ['#ffa94d', '#f08c1a', '#ffd43b', '255,169,77'], teal: ['#3bc9db', '#15aabf', '#69db7c', '59,201,219'], red: ['#ff6b6b', '#e03131', '#ffa94d', '255,107,107'] };
export const MODES = {
  dark: '',
  black: ':root{--bg:#000;--p:#0b0b0e;--p2:#14141a;--line:#23232c;--glass:rgba(8,8,11,.94);--glass2:rgba(8,8,11,.85);--card1:rgba(18,18,24,.95);--card2:rgba(10,10,14,.95);--inp:#07070a}body{background:#000!important}',
  light: ':root{color-scheme:light;--bg:#f2f4fa;--p:#ffffff;--p2:#e9edf7;--line:#d3d9e8;--tx:#182036;--mu:#5b6580;--ok:#15803d;--bad:#c62828;--warn:#b45309;--glass:rgba(255,255,255,.94);--glass2:rgba(255,255,255,.9);--card1:rgba(255,255,255,.98);--card2:rgba(247,249,254,.98);--inp:#ffffff;--sh:rgba(40,55,100,.12)}body{background:radial-gradient(800px 420px at 12% -8%,rgba(var(--acg),.14),transparent 70%),var(--bg)!important}.at{color:#3550c0!important}.btn.bad{color:#fff}.m:hover{background:rgba(0,0,0,.04)!important}.acts button:hover{background:rgba(0,0,0,.08)!important}',
};
let themeSrc = () => null;
export const setThemeSource = (f) => { themeSrc = f; };
const themeStyle = (id) => { const t = id && !id.guest ? themeSrc(id.name) : null; if (!t) return ''; const a = ACCENTS[t.accent]; let css = ''; if (a && t.accent !== 'blue') css += `:root{--ac:${a[0]};--ac3:${a[1]};--ac2:${a[2]};--acg:${a[3]}}`; css += MODES[t.mode] || ''; return css ? `<style id="theme">${css}</style>` : ''; };
let bannerSrc = () => '';
export const setBannerSource = (f) => { bannerSrc = f; };
const annHash = (t) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
export const announcement = () => { const t = String(bannerSrc() || ''); return { t, h: t ? annHash(t) : 0 }; };
// keeps the banner current without a page reload: checks every few seconds (and the moment you come back to the tab)
const ANN_JS = '<script>' + view('announcement.js') + '</script>';
const banner = (id) => {
  const t = id ? String(bannerSrc() || '') : ''; if (!t) return '';
  let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) | 0;
  return view('banner.html', {
  hash: annHash(t),
  text: t,
  extra: h
});
};
import { DIALOG_JS } from './dialog.js';
import * as udAv from './userdata.js';
export const avatarImg = (name, size = 28, extra = '') => { const f = udAv.avatarOf(name); return f ? `<img src="/avatar/${esc(f)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;flex:none;vertical-align:middle;${extra}">` : ''; };
export const ICON_LINKS = '<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" href="/icon-64.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">';
export function nav(id, active) {
  const can = (f) => id.admin || id.perms[f];
  const a = (href, key, label) => `<a href="${href}" class="${active === key ? 'on' : ''}">${label}</a>`;
  return view('top-bar.html', {
  homeLink: a('/', 'home', 'Home'),
  youtubeLink: can('youtube') ? a('/yt', 'yt', YT_LOGO(18) + ' YouTube') : '',
  gamesLink: can('games') ? a('/games', 'games', '🎮 Games') : '',
  chatLink: can('chat') ? a('/chat', 'chat', '💬 Chat <span class="badge" id="chatBadge"></span>') : '',
  peopleLink: id.guest ? '' : a('/people', 'people', '👥 People'),
  notesLink: id.guest || !can('notes') ? '' : a('/notes', 'notes', '📝 Notes'),
  adminLink: id.admin ? a('/admin', 'admin', '🛠 Admin') : '',
  helpLink: id.guest ? '' : '<a class="chip" href="/help" title="Message the site owner for help" style="color:var(--mu);font-size:12.5px">❓ Help</a>',
  profileHref: id.guest ? '#' : '/profile',
  profileTitle: id.guest ? '' : 'Your profile',
  profileAvatar: id.guest ? '' : avatarImg(id.name, 20),
  displayName: id.display || id.name,
  roleLabel: id.guest ? ' · guest' : id.admin && id.name !== 'admin' ? ' · admin' : ''
});
}

// Ctrl+K (or Cmd+K): type to jump to a page, game or person, or to search.
const JUMP_JS = (admin, guest, notes) => '<script>' + view('quick-jump.js', {
  isAdmin: admin,
  isGuest: guest,
  hasNotes: notes
}) + '</script>';
export function page({ title, id, active, body, head = '', full = false }) {
  return view('page.html', {
  title: title,
  iconLinks: ICON_LINKS,
  siteCss: CSS,
  themeStyle: themeStyle(id),
  dialogScript: DIALOG_JS,
  extraHead: head,
  topBar: id ? nav(id, active) + banner(id) : '',
  scripts: id ? ANN_JS + JUMP_JS(!!id.admin, !!id.guest, !id.guest && (id.admin || !!id.perms.notes)) : '',
  content: full ? body : `<main class="wrap">${body}</main>`,
  chatBadge: id && (id.admin || id.perms.chat) ? BADGE_JS : '',
  popups: id && active !== 'chat' && (id.admin || id.perms.chat) ? `<script>${PING_JS}</script>` : ''
});
}

export function blockedPage(id, r, feature) {
  const what = r.why === 'perm' ? `Your account doesn't have access to ${feature === 'all' ? 'this site' : 'this feature'}.` :
    r.scope === 'all' ? `Your account is blocked ${fmtUntil(r.until)}.` : `Access to this feature is blocked ${fmtUntil(r.until)}.`;
  return page({ title: 'Blocked', id: r.scope === 'all' ? null : id, body: view('blocked.html', {
  what: what,
  backHref: r.scope === 'all' ? '/logout' : '/',
  backLabel: r.scope === 'all' ? 'Log out' : 'Home'
}) });
}

export const privacyPage = () => page({ title: 'Privacy policy', id: null, full: true, body: view('privacy.html') });
export function loginPage(msg = '', tab = 'in', S = {}, code = '', origin = '') {
  const tabs = [['in', 'Sign in'], ...(S.allowSignup !== false ? [['up', 'Create account']] : []), ...(S.allowGuests !== false ? [['guest', 'Guest']] : [])];
  const agree = (lead) => `<p class="mu" style="margin:8px 0 0;font-size:11.5px;text-align:center">${lead}, you agree to the <a href="/privacy" style="color:inherit;text-decoration:underline">privacy policy</a>.</p>`;
  const form = (mode, inner, btn, after = '') => `<form method="post" action="/login" data-m="${mode}" ${tab === mode ? '' : 'hidden'}><input type="hidden" name="mode" value="${mode}">${inner}<button class="btn" style="width:100%">${btn}</button>${after}</form>`;
  const f = (n, ph, type = 'text', extra = '') => `<input class="inp" style="margin-bottom:10px" name="${n}" type="${type}" placeholder="${ph}" ${extra} required>`;
  const body = view('sign-in.html', {
  tabs: tabs.map(([k, l]) => `<button type="button" class="btn sec sm" data-t="${k}" style="flex:1;${tab === k ? 'box-shadow:0 0 0 1px var(--ac)' : ''}">${l}</button>`).join(''),
  message: msg,
  signInForm: form('in', f('username', 'Username', 'text', 'autocomplete="username" autocapitalize="none"') + f('password', 'Password', 'password', 'autocomplete="current-password"'), 'Sign in'),
  signUpForm: S.allowSignup !== false ? form('up', f('username', 'Pick a username (no email needed)', 'text', 'autocomplete="username" autocapitalize="none" maxlength="16"') + f('password', 'Pick a password (6+ characters)', 'password', 'autocomplete="new-password"') + f('invite', 'Invite password or invite code', code ? 'text' : 'password', code ? 'value="' + esc(code) + '"' : ''), 'Create account', agree('By signing up')) : '',
  guestForm: S.allowGuests !== false ? form('guest', '<p class="mu" style="margin:0 0 10px;font-size:14px">Guests use the shared invite password. Some features may be limited.</p>' + f('invite', 'Invite password', 'password'), 'Continue as guest', agree('By continuing')) : '',
  tab: tab
});
  // link preview (the little card Discord and other apps show when the address is pasted). It says nothing about who uses the site.
  const o = String(origin || '').replace(/\/+$/, ''), invited = tab === 'up' && code;
  const desc = invited ? "You've been invited to christomags: games, videos and chat. Open the link to make an account." : 'Games, videos and chat. Invite only.';
  const meta = view('link-preview.html', {
  previewTitle: invited ? "You're invited to christomags" : 'christomags',
  previewText: desc,
  previewImage: o ? `<meta property="og:image" content="${esc(o)}/icon-192.png"><meta name="twitter:image" content="${esc(o)}/icon-192.png">` : ''
});
  return page({ title: 'Sign in', id: null, body, full: true, head: meta });
}

export function homePage(id, S, yt, mine) {
  const can = (f) => id.admin || id.perms[f];
  const sites = (S.sites || []).filter((s) => s && s.name && /^https?:\/\//.test(s.url));
  const meter = can('youtube') ? (yt.limit === null ? 'Unlimited today' : `${yt.used} / ${yt.limit} videos today`) : '';
  const tile = (href, title, sub, icon) => `<a class="tile" href="${href}"><span style="font-size:22px">${icon}</span><b>${esc(title)}</b><small>${esc(sub)}</small></a>`;
  const body = view('home.html', {
  name: id.display || id.name,
  aboutCard: (() => { const li = (ic, t, d) => `<li style="display:flex;gap:10px;margin:7px 0"><span style="font-size:18px">${ic}</span><span><b>${t}</b> <span class="mu">${d}</span></span></li>`;
  const items = [can('proxy') ? li('🌐', 'Browse the web', 'Type a search or address in the bar above and the site opens it for you.') : '', can('youtube') ? li('▶️', 'YouTube', 'Search and watch videos. It remembers where you stopped so you can resume.') : '', can('games') ? li('🎮', 'Games', 'Play games right in your browser, nothing to install. Accounts can keep save files.') : '', can('chat') ? li('💬', 'Chat', 'Talk with everyone, send direct messages, share pictures and GIFs.') : '', id.guest ? '' : li('👤', 'Your profile', 'Pick a picture, color and theme, and see your favorites and history.'), li('⌕', 'Quick jump', 'Press Ctrl + K to get anywhere fast.'), id.guest || !can('notes') ? '' : li('📝', 'Notes', 'Keep private notes to yourself. They save as you type.'), id.guest ? '' : li('💡', 'Suggestions', 'Have an idea for the site? Send it from the box at the bottom of this page.'), id.guest ? '' : li('❓', 'Help', 'Stuck? The Help link in the top bar opens a message to the site owner.')].join('');
  return view('home-about.html', {
  items: items,
  guestNote: id.guest ? '<p class="mu" style="font-size:13px;margin:10px 0 0">You are a guest. Make an account to unlock chat, saves and a profile.</p>' : ''
}); })(),
  youtubeTile: can('youtube') ? tile('/yt', 'YouTube', meter, YT_LOGO(26)) : '',
  gamesTile: can('games') ? tile('/games', 'Games', 'Play in your browser', '🎮') : '',
  chatTile: can('chat') ? tile('/chat', 'Chat', 'Talk and DM friends', '💬') : '',
  siteTiles: can('proxy') ? sites.map((s) => tile('/go?url=' + encodeURIComponent(s.url), s.name, s.url.replace(/^https?:\/\//, ''), '🌐')).join('') : ''
});
  let extra = '';
  if (mine && can('proxy')) {
    const fav = mine.favSites.map((f) => `<span class="tile" style="position:relative"><a href="/go?url=${encodeURIComponent(f.url)}" style="color:inherit;text-decoration:none;display:block"><span style="font-size:22px">⭐</span><br><b>${esc(f.name)}</b><br><small>${esc(f.url.replace(/^https?:\/\//, '').slice(0, 40))}</small></a><button type="button" data-rm="${esc(f.url)}" title="Remove" style="position:absolute;top:6px;right:8px;background:none;border:0;color:var(--mu);cursor:pointer">✕</button></span>`).join('');
    const hist = mine.history.slice(0, 12).map((h) => `<div style="padding:4px 0;display:flex;gap:8px;align-items:center"><a href="/go?url=${encodeURIComponent(h.url)}" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(h.url.replace(/^https?:\/\//, ''))}</a><button type="button" class="btn sec sm" data-star="${esc(h.url)}" title="Add to favorites">⭐</button></div>`).join('');
    extra = view('home-favorites.html', {
  favorites: fav || '<p class="mu" style="margin:0">None yet. Add one below, or press ⭐ on a page you visited.</p>',
  history: hist || '<span class="mu">Pages you open through the proxy show up here. Only you can see this.</span>'
});
  }
  extra += id.guest ? '' : view('home-suggestions.html', {
  mySuggestions: (mine?.sugs || []).length ? '<div style="margin-top:10px;font-size:13.5px">' + mine.sugs.map((s) => `<div style="padding:3px 0"><span class="${s.status === 'done' ? 'ok' : s.status === 'dismissed' ? 'bad' : 'mu'}">${s.status === 'new' ? 'sent' : esc(s.status)}</span> · ${esc(s.text.length > 80 ? s.text.slice(0, 80) + '…' : s.text)}</div>`).join('') + '</div>' : ''
});
  return page({ title: 'Home', id, active: 'home', head: '<style>.hc{text-align:center}.hc .grid{display:flex;flex-wrap:wrap;justify-content:center}.hc .tile{width:200px;align-items:center;text-align:center}.hc .row2{justify-content:center}.hc .card{text-align:left;max-width:640px;margin-left:auto;margin-right:auto}.hc input.inp{text-align:left}</style>', body: `<div class="hc">${body}${extra}</div>` });
}

export function ytShell(id, body) {
  return page({ title: 'YouTube', id, active: 'yt', head: '<style>' + view('youtube.css') + view('player.css') + '</style>',
    body: view('youtube.html', {
  logo: YT_LOGO(34),
  meter: id.ytMeter || '',
  moviesButton: id.guest ? '<span></span>' : '<a class="btn sec sm" href="/yt/movies">🎬 Movies</a>',
  content: body
}) });
}

const fmtPlay = (ms) => { const m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? `${h}h ${m % 60}m` : `${m}m`; };
export function gamesList(id, games, mine, reqs = []) {
  const pt = mine?.playtime || {};
  const favs = new Set(mine?.favGames || []), star = !id.guest && mine;
  const card = (g) => `<a class="tile" data-t="${esc(g.title.toLowerCase())}" href="/games/play/${encodeURIComponent(g.id)}"><span style="font-size:22px">🎮</span><b>${esc(g.title)}</b>${pt[g.id] >= 60e3 ? `<small class="mu">⏱ ${fmtPlay(pt[g.id])}</small>` : ''}${star ? `<button type="button" data-fav="${esc(g.id)}" title="Favorite" style="position:absolute;top:8px;right:10px;background:none;border:0;font-size:18px;cursor:pointer;color:${favs.has(g.id) ? '#ffd43b' : 'var(--mu)'}">${favs.has(g.id) ? '★' : '☆'}</button>` : ''}</a>`;
  const by = new Map(games.map((g) => [g.id, g]));
  const row = (title, ids) => { const l = ids.map((i) => by.get(i)).filter(Boolean); return l.length ? `<h2 style="margin:18px 0 8px">${title}</h2><div class="grid">${l.map(card).join('')}</div>` : ''; };
  const sorted = [...games].sort((a, b) => (favs.has(b.id) - favs.has(a.id)) || a.title.localeCompare(b.title));
  const all = sorted.map(card).join('') || '<p class="mu">No games yet. Put .html files in the games folder.</p>';
  return page({ title: 'Games', id, active: 'games', head: '<style>.tile{position:relative}</style>', body: view('games.html', {
  myRows: star ? row('⭐ Favorites', [...favs]) + row('🕑 Recently played', mine.recentGames) + row('🏆 Most played', Object.entries(pt).filter(([, v]) => v >= 300e3).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k)) : '',
  allGames: all,
  requestBox: id.guest ? '' : view('games-request.html', {
  myRequests: reqs.length ? '<div style="margin-top:6px;font-size:13.5px">' + reqs.map((r) => `<div style="padding:3px 0"><b>${esc(r.title)}</b> <span class="${r.status === 'added' ? 'ok' : r.status === 'declined' ? 'bad' : 'mu'}">${r.status === 'new' ? 'waiting' : esc(r.status)}</span></div>`).join('') + '</div>' : ''
})
}) });
}

export const GAME_WRAP_CSS = view('game-wrapper.css');
export { PING_JS };
