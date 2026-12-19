// Small shared helpers
export const send = (res, code, body, type = 'text/html; charset=utf-8', extra = {}) => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow', ...extra });
  res.end(body);
};
export const redirect = (res, to, extra = {}) => send(res, 302, '', 'text/plain', { location: to, ...extra });
export const json = (res, obj, code = 200) => send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8');
export const readBody = (req, max = 1e6) => new Promise((ok, no) => {
  const c = []; let n = 0;
  req.on('data', (d) => { n += d.length; if (n > max) { no(new Error('too large')); req.destroy(); } else c.push(d); });
  req.on('end', () => ok(Buffer.concat(c))); req.on('error', no);
});
export const readJson = async (req, max = 20000) => { try { return JSON.parse((await readBody(req, max)).toString() || '{}'); } catch { return null; } };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
export const fmtUntil = (u) => (u === -1 ? 'until the admin unblocks it' : 'until ' + new Date(u).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }));
