// Where the site keeps its data: the data/ folder next to server.js (accounts, chat, settings, sessions, traffic numbers).
// Every module that reads or writes a data file imports this, so the one-time move below always runs before the first read.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const DATA = path.join(ROOT, 'data');
export const dataFile = (name) => path.join(DATA, name);

// Older versions kept these loose next to server.js. Move them across once; a file already in data/ is never overwritten.
const OLD = ['config', 'accounts', 'userdata', 'chat', 'dms', 'pins', 'activity', 'usage', 'extras', 'sessions', 'status', 'traffic-history'].map((n) => n + '.json');
fs.mkdirSync(DATA, { recursive: true });
for (const name of OLD) {
  const from = path.join(ROOT, name), to = dataFile(name);
  if (!fs.existsSync(from)) continue;
  if (fs.existsSync(to)) { console.warn(`Both ${name} and data/${name} exist. Using data/${name}; the old copy was left where it is.`); continue; }
  try { fs.renameSync(from, to); }
  catch { try { fs.copyFileSync(from, to); fs.unlinkSync(from); } catch (e) { console.error(`Could not move ${name} into data/: ${e.message}`); continue; } }
  console.log(`Moved ${name} into data/`);
}
