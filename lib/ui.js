// Shared look + page builders. Static gradients only (no blur / animation) so it stays light on a Chromebook.
import { view } from './view.js';
import { esc, fmtUntil } from './util.js';
import { PING_JS } from './ping.js';

export const CSS = view('site.css') + view('icons.css');

export const YT_LOGO = (w = 22) => `<svg class="yt" width="${w}" height="${Math.round(w * 0.72)}" viewBox="0 0 28 20" aria-hidden="true"><rect width="28" height="20" rx="5.5" fill="#f03"/><path d="M11 5.2v9.6l8.3-4.8z" fill="#fff"/></svg>`;

const BADGE_JS = '<script>' + view('chat-badge.js') + '</script>';

export const ACCENTS = { blue: ['#e0a46b', '#c98f57', '#6f9fc4', '224,164,107'], purple: ['#a99bd6', '#8f80c4', '#d2b4de', '169,155,214'], pink: ['#d98fa5', '#c47790', '#edc0cc', '217,143,165'], green: ['#8bbf9f', '#6fa886', '#a9d0b8', '139,191,159'], orange: ['#d9895a', '#c4743f', '#e8b48e', '217,137,90'], teal: ['#6fb5b0', '#559e99', '#94cdc9', '111,181,176'], red: ['#d4807a', '#bf6862', '#e8aaa5', '212,128,122'] };
export const MODES = {
  dark: '',
  black: ':root{--bg:#06080b;--p:#0c1015;--p2:#131821;--line:#202734;--glass:rgba(6,8,11,.88);--glass2:rgba(6,8,11,.75);--card1:rgba(13,17,23,.95);--card2:rgba(10,13,18,.95);--inp:#05070a}body{background:radial-gradient(1000px 560px at 10% -12%,rgba(111,159,196,.12),transparent 70%),radial-gradient(820px 520px at 100% 108%,rgba(var(--acg),.08),transparent 70%),#06080b!important}',
  light: ':root{color-scheme:light;--bg:#e9e7e2;--p:#f3f1ec;--p2:#e2dfd8;--line:#cfcbc1;--tx:#2a2f3a;--mu:#5a606d;--ok:#2f7d4e;--bad:#b3443f;--warn:#8a6414;--glass:rgba(233,231,226,.9);--glass2:rgba(233,231,226,.8);--card1:rgba(246,244,240,.98);--card2:rgba(240,238,233,.98);--inp:#f7f6f2;--sh:rgba(60,55,45,.12);--lit:inset 0 1px 0 rgba(255,255,255,.7);--glow:0 0 24px rgba(var(--acg),.18)}body{background:radial-gradient(900px 520px at 8% -10%,rgba(111,159,196,.14),transparent 70%),var(--bg)!important}.at{color:#8a5a2b!important}.btn{color:#5a3a17!important}.btn.bad{color:#7a2a26!important}.top nav a.on{color:#2a2f3a}.bgfx{opacity:.5}.bgfx b{display:none}.m:hover{background:rgba(0,0,0,.04)!important}.acts button:hover{background:rgba(0,0,0,.08)!important}',
};
let themeSrc = () => null;
export const setThemeSource = (f) => { themeSrc = f; };
let panicSrc = () => null; // the account's hide key and site: set by server.js
export const setPanicSource = (f) => { panicSrc = f; };
export const hideKeyJs = (id) => { const c = id && panicSrc(id); return c ? '<script>' + view('hide-key.js', { cfgJs: JSON.stringify(c).replace(/</g, '\\u003c') }) + '</script>' : ''; };
export const accentOf = (id) => { const t = id && !id.guest ? themeSrc(id.name) : null; return (ACCENTS[t?.accent] || ACCENTS.blue)[0]; };
const themeStyle = (id) => { const t = id && !id.guest ? themeSrc(id.name) : null; if (!t) return ''; const a = ACCENTS[t.accent]; let css = ''; if (a && t.accent !== 'blue') css += `:root{--ac:${a[0]};--ac3:${a[1]};--ac2:${a[2]};--acg:${a[3]}}`; css += MODES[t.mode] || ''; return css ? `<style id="theme">${css}</style>` : ''; };
let bannerSrc = () => '';
export const setBannerSource = (f) => { bannerSrc = f; };
const annHash = (t) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
export const announcement = () => { const t = String(bannerSrc() || ''); return { t, h: t ? annHash(t) : 0 }; };
// keeps the banner current without a page reload: checks every few seconds (and the moment you come back to the tab)
const TOPBAR_JS = '<script>' + view('top-bar.js') + '</script>';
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
  gamesLink: can('games') ? a('/games', 'games', '<i class="ph ph-game-controller"></i> Games') : '',
  chatLink: can('chat') ? a('/chat', 'chat', '<i class="ph ph-chat-circle"></i> Chat <span class="badge" id="chatBadge"></span>') : '',
  peopleLink: id.guest ? '' : a('/people', 'people', '<i class="ph ph-users"></i> People'),
  notesLink: id.guest || !can('notes') ? '' : a('/notes', 'notes', '<i class="ph ph-note-pencil"></i> Notes'),
  adminLink: id.admin ? a('/admin', 'admin', '<i class="ph ph-wrench"></i> Admin') : '',
  helpLink: id.guest ? '' : '<a class="chip" href="/help" title="Message the site owner for help" style="color:var(--mu);font-size:12.5px"><i class="ph ph-question"></i> Help</a>',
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
  scripts: id ? TOPBAR_JS + ANN_JS + JUMP_JS(!!id.admin, !!id.guest, !id.guest && (id.admin || !!id.perms.notes)) + hideKeyJs(id) : '',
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
  aboutCard: (() => { const li = (ic, t, d) => `<li style="display:flex;align-items:flex-start;gap:10px;margin:7px 0"><span style="flex:none;width:26px;text-align:center;font-size:18px;line-height:1.35">${ic}</span><span style="padding-top:1px"><b>${t}</b> <span class="mu">${d}</span></span></li>`;
  const items = [can('proxy') ? li('<i class="ph ph-globe"></i>', 'Browse the web', 'Type a search or address in the bar above and the site opens it for you.') : '', can('youtube') ? li('<i class="ph ph-play-circle"></i>', 'YouTube', 'Search and watch videos. It remembers where you stopped so you can resume.') : '', can('games') ? li('<i class="ph ph-game-controller"></i>', 'Games', 'Play games right in your browser, nothing to install. Accounts can keep save files.') : '', can('chat') ? li('<i class="ph ph-chat-circle"></i>', 'Chat', 'Talk with everyone, send direct messages, share pictures and GIFs.') : '', id.guest ? '' : li('<i class="ph ph-user"></i>', 'Your profile', 'Pick a picture, color and theme, and see your favorites and history.'), li('<i class="ph ph-magnifying-glass"></i>', 'Quick jump', 'Press Ctrl + K to get anywhere fast.'), id.guest || !can('notes') ? '' : li('<i class="ph ph-note-pencil"></i>', 'Notes', 'Keep private notes to yourself. They save as you type.'), id.guest ? '' : li('<i class="ph ph-lightbulb"></i>', 'Suggestions', 'Have an idea for the site? Send it from the box at the bottom of this page.'), id.guest ? '' : li('<i class="ph ph-question"></i>', 'Help', 'Stuck? The Help link in the top bar opens a message to the site owner.')].join('');
  return view('home-about.html', {
  items: items,
  guestNote: id.guest ? '<p class="mu" style="font-size:13px;margin:10px 0 0">You are a guest. Make an account to unlock chat, saves and a profile.</p>' : ''
}); })(),
  youtubeTile: can('youtube') ? tile('/yt', 'YouTube', meter, YT_LOGO(26)) : '',
  gamesTile: can('games') ? tile('/games', 'Games', 'Play in your browser', '<i class="ph ph-game-controller"></i>') : '',
  chatTile: can('chat') ? tile('/chat', 'Chat', 'Talk and DM friends', '<i class="ph ph-chat-circle"></i>') : '',
  siteTiles: can('proxy') ? sites.map((s) => tile('/go?url=' + encodeURIComponent(s.url), s.name, s.url.replace(/^https?:\/\//, ''), '<i class="ph ph-globe"></i>')).join('') : ''
});
  let extra = '';
  if (mine && can('proxy')) {
    const fav = mine.favSites.map((f) => `<span class="tile" style="position:relative"><a href="/go?url=${encodeURIComponent(f.url)}" style="color:inherit;text-decoration:none;display:block"><span style="font-size:22px"><i class="ph ph-star"></i></span><br><b>${esc(f.name)}</b><br><small>${esc(f.url.replace(/^https?:\/\//, '').slice(0, 40))}</small></a><button type="button" data-rm="${esc(f.url)}" title="Remove" style="position:absolute;top:6px;right:8px;background:none;border:0;color:var(--mu);cursor:pointer">✕</button></span>`).join('');
    const hist = mine.history.slice(0, 12).map((h) => `<div style="padding:4px 0;display:flex;gap:8px;align-items:center"><a href="/go?url=${encodeURIComponent(h.url)}" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(h.url.replace(/^https?:\/\//, ''))}</a><button type="button" class="btn sec sm" data-star="${esc(h.url)}" title="Add to favorites"><i class="ph ph-star"></i></button></div>`).join('');
    extra = view('home-favorites.html', {
  favorites: fav || '<p class="mu" style="margin:0">None yet. Add one below, or press <i class="ph ph-star"></i> on a page you visited.</p>',
  keep: mine.keepHistory ? 'checked' : '',
  panicKey: mine.panic.key,
  panicUrl: mine.panic.url,
  panicDirect: mine.panic.direct ? 'checked' : '',
  history: hist || (mine.keepHistory ? '<span class="mu">Pages you open through the proxy show up here. Only you can see this.</span>' : '<span class="mu">Off: pages you visit are not remembered. Tick the box above to turn it on.</span>')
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
  moviesButton: id.guest ? '<span></span>' : '<a class="btn sec sm" href="/yt/movies"><i class="ph ph-film-slate"></i> Movies</a>',
  content: body
}) });
}

const fmtPlay = (ms) => { const m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? `${h}h ${m % 60}m` : `${m}m`; };
export function gamesList(id, games, mine, reqs = []) {
  const pt = mine?.playtime || {};
  const favs = new Set(mine?.favGames || []), star = !id.guest && mine;
  const card = (g) => `<a class="tile" data-t="${esc(g.title.toLowerCase())}" href="/games/play/${encodeURIComponent(g.id)}"><span style="font-size:22px"><i class="ph ph-game-controller"></i></span><b>${esc(g.title)}</b>${pt[g.id] >= 60e3 ? `<small class="mu"><i class="ph ph-timer"></i> ${fmtPlay(pt[g.id])}</small>` : ''}${star ? `<button type="button" data-fav="${esc(g.id)}" title="Favorite" style="position:absolute;top:8px;right:10px;background:none;border:0;font-size:18px;cursor:pointer;color:${favs.has(g.id) ? '#ffd43b' : 'var(--mu)'}">${favs.has(g.id) ? '★' : '☆'}</button>` : ''}</a>`;
  const by = new Map(games.map((g) => [g.id, g]));
  const row = (title, ids) => { const l = ids.map((i) => by.get(i)).filter(Boolean); return l.length ? `<h2 style="margin:18px 0 8px">${title}</h2><div class="grid">${l.map(card).join('')}</div>` : ''; };
  const sorted = [...games].sort((a, b) => (favs.has(b.id) - favs.has(a.id)) || a.title.localeCompare(b.title));
  const all = sorted.map(card).join('') || '<p class="mu">No games yet. Put .html files in the games folder.</p>';
  return page({ title: 'Games', id, active: 'games', head: '<style>.tile{position:relative}</style>', body: view('games.html', {
  myRows: star ? row('<i class="ph ph-star"></i> Favorites', [...favs]) + row('<i class="ph ph-clock"></i> Recently played', mine.recentGames) + row('<i class="ph ph-trophy"></i> Most played', Object.entries(pt).filter(([, v]) => v >= 300e3).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k)) : '',
  allGames: all,
  requestBox: id.guest ? '' : view('games-request.html', {
  myRequests: reqs.length ? '<div style="margin-top:6px;font-size:13.5px">' + reqs.map((r) => `<div style="padding:3px 0"><b>${esc(r.title)}</b> <span class="${r.status === 'added' ? 'ok' : r.status === 'declined' ? 'bad' : 'mu'}">${r.status === 'new' ? 'waiting' : esc(r.status)}</span></div>`).join('') + '</div>' : ''
})
}) });
}

export const GAME_WRAP_CSS = view('game-wrapper.css') + view('icons.css');
export { PING_JS };
