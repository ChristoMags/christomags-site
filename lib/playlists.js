// YouTube playlists: the data lives in each account's userdata, this file has the rules and the page pieces.
import { view } from './view.js';
import crypto from 'node:crypto';
import * as ud from './userdata.js';
import { esc } from './util.js';

const MAX_LISTS = 30, MAX_VIDEOS = 200;
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
export const listsOf = (name) => ud.peek(name)?.playlists || [];
export const listOf = (name, lid) => listsOf(name).find((l) => l.id === lid) || null;

// one entry point for every change; returns { error } or { ok, ... }
export function playlistAction(name, j) {
  const u = ud.get(name), act = String(j.act || ''), v = String(j.v || '');
  if (act === 'create') {
    const title = clean(j.name, 60); if (!title) return { error: 'Give the playlist a name' };
    if (u.playlists.length >= MAX_LISTS) return { error: `You can have ${MAX_LISTS} playlists` };
    const l = { id: crypto.randomBytes(6).toString('hex'), name: title, videos: [] };
    u.playlists.push(l); ud.touch(); return { ok: true, id: l.id };
  }
  const l = u.playlists.find((x) => x.id === j.l); if (!l) return { error: 'That playlist no longer exists' };
  const i = l.videos.findIndex((x) => x.id === v);
  if (act === 'rename') { const title = clean(j.name, 60); if (!title) return { error: 'Give the playlist a name' }; l.name = title; }
  else if (act === 'delete') u.playlists = u.playlists.filter((x) => x !== l);
  else if (act === 'add') {
    if (!/^[\w-]{11}$/.test(v)) return { error: 'Bad video' };
    if (i < 0) { if (l.videos.length >= MAX_VIDEOS) return { error: `A playlist holds ${MAX_VIDEOS} videos` }; l.videos.push({ id: v, title: clean(j.title, 120) || 'Video' }); }
  } else if (act === 'remove') { if (i >= 0) l.videos.splice(i, 1); }
  else if (act === 'move') { const k = i + (j.dir === 'up' ? -1 : 1); if (i >= 0 && k >= 0 && k < l.videos.length) [l.videos[i], l.videos[k]] = [l.videos[k], l.videos[i]]; }
  else return { error: 'Unknown action' };
  ud.touch(); return { ok: true };
}

const POST_JS = `function pl(b){return fetch('/api/me/playlist',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json()}).then(function(j){if(j.error)siteAlert(j.error);return j})}`;
const thumb = (enc, vid) => enc('https://i.ytimg.com/vi/' + vid + '/mqdefault.jpg');

// the favorite button that sits on a video thumbnail (guests have no favorites)
export function favStar(name, guest) {
  const favs = new Set(guest ? [] : ud.get(name).favVideos.map((v) => v.id));
  return (vid, title) => (guest ? '' : `<button type="button" class="yfav${favs.has(vid) ? ' on' : ''}" data-yfav="${esc(vid)}" data-t="${esc(title)}" title="Favorite">${favs.has(vid) ? '★' : '☆'}</button>`);
}

// the "Your playlists" block on the YouTube home page
export function playlistSection(name, enc) {
  const cards = listsOf(name).map((l) => `<a href="/yt/playlist?l=${l.id}">${l.videos.length ? `<img loading="lazy" src="${thumb(enc, l.videos[0].id)}">` : '<div style="aspect-ratio:16/9;border-radius:10px;background:var(--p);display:grid;place-items:center;font-size:34px"><i class="ph ph-folder-open"></i></div>'}<div>${esc(l.name)}</div><small>${l.videos.length} video${l.videos.length === 1 ? '' : 's'}</small></a>`).join('');
  return view('playlists-home.html', {
  cards: cards ? `<div class="g" style="margin-bottom:24px">${cards}</div>` : '<p class="mu" style="margin-bottom:24px">No playlists yet. Make one here, or press "Add to playlist" under any video.</p>',
  postScript: POST_JS
});
}

export function playlistPage(name, lid, enc) {
  const l = listOf(name, lid); if (!l) return null;
  const star = favStar(name);
  const rows = l.videos.map((x, i) => `<div class="card" style="display:flex;gap:12px;align-items:center;padding:8px 12px;margin-bottom:8px;flex-wrap:wrap" data-v="${x.id}"><span class="mu" style="width:22px">${i + 1}</span><a href="/yt/watch?v=${x.id}&l=${l.id}" style="display:flex;gap:12px;align-items:center;flex:1;min-width:220px;color:inherit;text-decoration:none"><span class="fw"><img loading="lazy" src="${thumb(enc, x.id)}" style="display:block;width:120px;aspect-ratio:16/9;object-fit:cover;border-radius:8px">${star(x.id, x.title)}</span><b style="font-weight:600">${esc(x.title)}</b></a><button class="btn sec sm" data-m="up" title="Move up">↑</button><button class="btn sec sm" data-m="down" title="Move down">↓</button><button class="btn sec sm" data-x>Remove</button></div>`).join('');
  return view('playlist.html', {
  name: l.name,
  playAllButton: l.videos.length ? `<a class="btn" href="/yt/watch?v=${l.videos[0].id}&l=${l.id}"><i class="ph ph-play"></i> Play all</a>` : '',
  playlistId: l.id,
  name2: l.name,
  rows: rows || '<p class="mu">This playlist is empty. Open a video and press "Add to playlist".</p>',
  postScript: POST_JS
});
}

// watch page: the "Add to playlist" button and, when playing from a playlist, the queue with auto-advance
export function watchExtras(name, vid, title, lid) {
  const lists = listsOf(name);
  const checks = lists.map((l) => `<label class="ck" style="display:flex;gap:8px;padding:4px 0"><input type="checkbox" data-l="${l.id}"${l.videos.some((x) => x.id === vid) ? ' checked' : ''}> ${esc(l.name)}</label>`).join('');
  const button = '<button class="btn sec sm" id="pb" type="button" style="margin-left:8px"><i class="ph ph-plus"></i> Add to playlist</button>';
  const panel = `<div class="card" id="pp2" data-v="${vid}" data-t="${esc(title)}" hidden style="max-width:360px;margin-top:8px">${checks || '<p class="mu" style="margin:0">No playlists yet.</p>'}<button class="btn sm" id="pnw" type="button" style="margin-top:8px"><i class="ph ph-plus"></i> New playlist</button></div>`;
  const l = lid ? listOf(name, lid) : null, at = l ? l.videos.findIndex((x) => x.id === vid) : -1;
  let queue = '', next = '';
  if (at >= 0) {
    const link = (x) => `/yt/watch?v=${x.id}&l=${l.id}`, prev = l.videos[at - 1], nx = l.videos[at + 1];
    next = nx ? link(nx) : '';
    queue = `<div class="card" style="margin-top:12px"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b style="margin-right:auto"><i class="ph ph-folder-open"></i> <a href="/yt/playlist?l=${l.id}" style="color:inherit">${esc(l.name)}</a> <span class="mu">${at + 1} / ${l.videos.length}</span></b>${prev ? `<a class="btn sec sm" href="${link(prev)}"><i class="ph ph-skip-back"></i> Previous</a>` : ''}${nx ? `<a class="btn sec sm" href="${next}">Next <i class="ph ph-skip-forward"></i></a><label class="mu" style="display:flex;gap:5px;align-items:center;font-size:13px"><input type="checkbox" id="ap" checked> Autoplay</label>` : ''}</div><div style="max-height:240px;overflow:auto;margin-top:8px">${l.videos.map((x, i) => `<a href="${link(x)}" style="display:block;padding:6px 8px;border-radius:8px;text-decoration:none;color:inherit;${i === at ? 'background:var(--p2);font-weight:700' : ''}">${i + 1}. ${esc(x.title)}</a>`).join('')}</div></div>`;
  }
  const script = '<script>' + view('playlist-watch.js', {
  postScript: POST_JS,
  nextJs: JSON.stringify(next)
}) + '</script>';
  return { button, after: panel + queue + script };
}
