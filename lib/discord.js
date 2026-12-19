// Discord status webhook. Every message is sent SILENT (flag 4096 = no push/sound) and can't ping anyone.
// One "status" embed is posted when the server starts and edited every few minutes; changes (shut down, back online,
// stopping) are posted as small extra embeds. The webhook URL lives in config.json ("discordWebhook") and is never shown on the page.
const SILENT = 1 << 12;
const COLORS = { online: 0x3ba55d, shutdown: 0xe67e22, offline: 0xed4245, test: 0x5865f2 };
const OK_URL = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
export const validWebhook = (u) => OK_URL.test(String(u || ''));

export function createStatus({ getUrl, getPublicUrl, counts, isShutdown }) {
  const startedAt = Date.now(); let msgId = null, timer = null;
  const hhmm = (ms) => { const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m}m`; };
  async function probe() {
    const u = getPublicUrl(); if (!u) return null;
    try { const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000) }); return r.status < 500 ? `✅ reachable (HTTP ${r.status})` : `⚠️ error (HTTP ${r.status})`; }
    catch { return '❌ not reachable'; }
  }
  async function embed(kind, title, note) {
    const c = counts(), pub = await probe();
    const fields = [
      { name: 'Server', value: kind === 'offline' ? 'stopped' : isShutdown() ? 'shut down (visitors sent to Google)' : 'running', inline: true },
      { name: 'Up for', value: kind === 'offline' ? '—' : hhmm(Date.now() - startedAt), inline: true },
      { name: 'Online now', value: `${c.accounts} account${c.accounts === 1 ? '' : 's'}, ${c.guests} guest${c.guests === 1 ? '' : 's'}`, inline: true },
    ];
    if (pub && kind !== 'offline') fields.push({ name: 'Public site', value: pub, inline: true });
    return { title, description: note || undefined, color: COLORS[kind], fields, timestamp: new Date().toISOString(), footer: { text: 'christomags status' } };
  }
  async function call(method, path, body) {
    const url = getUrl(); if (!validWebhook(url)) return null;
    try {
      const r = await fetch(url + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
      if (r.status === 429) return null; // rate limited: skip, the next tick catches up
      return r;
    } catch { return null; }
  }
  const payload = (e) => ({ embeds: [e], flags: SILENT, allowed_mentions: { parse: [] }, username: 'Site status' });
  async function post(e) { const r = await call('POST', '?wait=true', payload(e)); if (r && r.ok) { try { return (await r.json()).id; } catch {} } return null; }
  async function refresh() { // edit the status message in place (or post a fresh one if it was deleted)
    const kind = isShutdown() ? 'shutdown' : 'online', e = await embed(kind, kind === 'online' ? '🟢 Site online' : '🟠 Site shut down');
    if (msgId) { const r = await call('PATCH', '/messages/' + msgId, { embeds: [e], allowed_mentions: { parse: [] } }); if (r && (r.ok || r.status !== 404)) return; }
    msgId = await post(e);
  }
  return {
    async start() { msgId = await post(await embed(isShutdown() ? 'shutdown' : 'online', '🟢 Site started', 'The server just started (or restarted).')); clearInterval(timer); timer = setInterval(refresh, 5 * 60e3); timer.unref?.(); },
    async changed(shut) { await post(await embed(shut ? 'shutdown' : 'online', shut ? '🟠 Site shut down by admin' : '🟢 Site back online')); await refresh(); },
    async stop() { clearInterval(timer); await Promise.race([post(await embed('offline', '🔴 Site stopping', 'The server was stopped.')), new Promise((r) => setTimeout(r, 4000))]); },
    async summary(st) { // daily roundup: counts only, no usernames
      const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} (${v})`).join(', ') || '—';
      const e = { title: '📊 Daily summary', description: 'Last 24 hours', color: COLORS.test, timestamp: new Date().toISOString(), footer: { text: 'christomags status' }, fields: [
        { name: 'Active accounts', value: String(st.active), inline: true }, { name: 'Sign-ins', value: String(st.logins), inline: true }, { name: 'New accounts', value: String(st.created), inline: true },
        { name: 'Pages opened', value: String(st.pages), inline: true }, { name: 'YouTube actions', value: String(st.yt), inline: true }, { name: 'Chat messages', value: String(st.chat), inline: true },
        { name: 'Top games', value: top(st.games) }] };
      const r = await call('POST', '?wait=true', payload(e)); return !!(r && r.ok);
    },
    async notice(title, text) { const e = { title, description: text, color: COLORS.shutdown, timestamp: new Date().toISOString(), footer: { text: 'christomags status' } }; await post(e); },
    async test() { const r = await call('POST', '?wait=true', payload(await embed('test', '🔔 Test message', 'The webhook works. This was sent silently.'))); return !!(r && r.ok); },
  };
}
