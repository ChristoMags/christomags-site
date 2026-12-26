// Run: npm run setup  — sets the password (and optional upstream proxy) in config.json
import fs from 'node:fs';
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import { dataFile } from '../lib/paths.js';

const FILE = dataFile('config.json');
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const pw = await rl.question('New password (min 8 chars): ');
if (pw.length < 8) { console.error('Too short.'); process.exit(1); }
const upstream = await rl.question(`Upstream proxy URL (blank = none) [${cfg.upstreamProxy || ''}]: `);
const port = await rl.question(`Port [${cfg.port || 8080}]: `);
const host = await rl.question(`Listen host [${cfg.host || '127.0.0.1'}] (use 0.0.0.0 for LAN access): `);
rl.close();

const salt = crypto.randomBytes(16);
cfg.passwordSalt = salt.toString('hex');
cfg.passwordHash = crypto.scryptSync(pw, salt, 64).toString('hex');
cfg.sessionSecret = crypto.randomBytes(32).toString('hex'); // also logs out old sessions
if (upstream.trim()) cfg.upstreamProxy = upstream.trim();
else if (upstream === '' && !cfg.upstreamProxy) cfg.upstreamProxy = '';
cfg.port = Number(port) || cfg.port || 8080;
cfg.host = host.trim() || cfg.host || '127.0.0.1';
cfg.allowPrivateTargets ??= false;
cfg.sessionHours ??= 12;

fs.writeFileSync(FILE, JSON.stringify(cfg, null, 2));
console.log('\nSaved data/config.json. Start with: npm start');
