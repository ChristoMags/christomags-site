// Page layouts, styles and browser scripts live in the views/ folder. This reads them and fills in the blanks:
//   {{name}}    text from a person or the database: made safe automatically
//   {{{name}}}  a ready-made piece of HTML or script built by the server: put in as it is
//   {{@file}}   the contents of another file in views/
// Files are read once, so press "Reload site" after editing one.
import fs from 'node:fs';
import { esc } from './util.js';

const DIR = new URL('../views/', import.meta.url), cache = new Map();
function load(file) {
  let t = cache.get(file);
  if (t === undefined) {
    t = fs.readFileSync(new URL(file, DIR), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\{\{@([\w.-]+)\}\}/g, (m, f) => load(f));
    cache.set(file, t);
  }
  return t;
}
export function view(file, vars) {
  const t = load(file);
  if (!vars) return t;
  return t.replace(/\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}/g, (m, raw, safe) => {
    const k = raw || safe;
    return Object.hasOwn(vars, k) ? (raw ? String(vars[k]) : esc(vars[k])) : m;
  });
}
