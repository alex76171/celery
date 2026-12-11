// Small helpers shared by every part of the server: logging, paths, JSON files, HTTP bits, rate limits.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// ------------------------------------------------------------ folders (root = the folder that holds data/, builds/, server/, public/)
const ROOT = path.resolve(process.env.LESSN_ROOT || path.join(__dirname, '..', '..'));
const P = {
  root: ROOT,
  data: path.join(ROOT, 'data'),
  builds: path.join(ROOT, 'builds'),
  android: path.join(ROOT, 'builds', 'android'),
  windows: path.join(ROOT, 'builds', 'windows'),
  ios: path.join(ROOT, 'builds', 'ios'),
  server: path.join(ROOT, 'server'),
  // the program's own files (website, web app, admin panel) always come from next to server.js
  web: path.join(__dirname, '..', 'web'),
  admin: path.join(__dirname, '..', 'admin'),
  config: path.join(ROOT, 'server', 'config'),
  db: path.join(ROOT, 'server', 'db'),
  logs: path.join(ROOT, 'server', 'logs'),
  public: path.join(ROOT, 'public'),
  design: path.join(ROOT, 'public', 'design'),
};
const DESIGN_KINDS = ['themes', 'layouts', 'guis', 'wallpapers', 'icons', 'fonts'];

// ------------------------------------------------------------ logging: console (colored) + one file per day + last 2000 lines for the admin panel
const COLORS = { info: '\x1b[36m', ok: '\x1b[32m', warn: '\x1b[33m', error: '\x1b[31m', http: '\x1b[90m', admin: '\x1b[35m' };
const recent = [];
let logStream = null; let logDay = '';
function log(level, area, msg, extra) {
  const now = new Date();
  const line = `${now.toISOString()} ${level.toUpperCase().padEnd(5)} [${area}] ${msg}${extra ? ` ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`;
  if (level !== 'http' || process.env.LESSN_LOG_HTTP !== '0') console.log(`${COLORS[level] || ''}${line}\x1b[0m`);
  recent.push({ t: now.getTime(), level, area, msg: line });
  if (recent.length > 2000) recent.splice(0, recent.length - 2000);
  try {
    const day = now.toISOString().slice(0, 10);
    if (day !== logDay) { logStream?.end(); fs.mkdirSync(P.logs, { recursive: true }); logStream = fs.createWriteStream(path.join(P.logs, `${day}.log`), { flags: 'a' }); logDay = day; }
    logStream.write(`${line}\n`);
  } catch { /* disk full: console only */ }
}
const L = {
  info: (a, m, x) => log('info', a, m, x), ok: (a, m, x) => log('ok', a, m, x), warn: (a, m, x) => log('warn', a, m, x),
  error: (a, m, x) => log('error', a, m, x), http: (a, m, x) => log('http', a, m, x), admin: (a, m, x) => log('admin', a, m, x), recent,
};

// ------------------------------------------------------------ files
function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }
function readJson(f, fallback) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } }
/** Writes atomically (temp file + rename) so a crash never leaves half a file. */
function writeJson(f, v) {
  ensureDir(path.dirname(f));
  const tmp = `${f}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 1));
  fs.renameSync(tmp, f);
}
/** Folder-safe name: keeps letters (also ä, ö, é…), digits, space, dot, dash, underscore. */
function safeName(s, fallback = 'unknown') {
  const x = String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\.+$/, '').replace(/^\.+/, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return x || fallback;
}
/** Resolves a path inside a root folder; never lets "../" escape it. */
function inside(root, rel) {
  const f = path.resolve(root, `.${path.posix.normalize(`/${String(rel || '').replace(/\\/g, '/')}`)}`);
  if (f !== root && !f.startsWith(root + path.sep)) throw new HttpError(400, 'Invalid path');
  return f;
}

// ------------------------------------------------------------ http
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf',
  txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', webm: 'audio/webm', mp4: 'video/mp4', wav: 'audio/wav',
  apk: 'application/vnd.android.package-archive', exe: 'application/vnd.microsoft.portable-executable', zip: 'application/zip', ipa: 'application/octet-stream', gui: 'application/json; charset=utf-8',
};
const mimeOf = (f) => MIME[String(f).split('.').pop().toLowerCase()] || 'application/octet-stream';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Lessn-Version, X-Lessn-Platform, X-Name', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'Access-Control-Expose-Headers': 'X-Lessn-Update' };
function send(res, code, obj, headers = {}) {
  if (res.headersSent) return;
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...CORS, ...headers });
  res.end(body);
}
async function readBody(req, limit = 256 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new HttpError(413, `Too much data (max ${Math.round(limit / 1024)} KB)`); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readJsonBody(req, limit) {
  const b = await readBody(req, limit);
  try { return JSON.parse(b.toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Invalid JSON'); }
}
function sendFile(req, res, file, { download = false, cache = 'public, max-age=300', name } = {}) {
  let st;
  try { st = fs.statSync(file); } catch { return send(res, 404, { error: 'Not found' }); }
  if (!st.isFile()) return send(res, 404, { error: 'Not found' });
  const headers = { 'Content-Type': mimeOf(file), 'Cache-Control': cache, 'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), ...CORS };
  if (download) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(name || path.basename(file))}`;
  if (/\.html$/.test(file)) Object.assign(headers, { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
    return undefined;
  }
  res.writeHead(200, { ...headers, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
  return undefined;
}
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const int = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const token = (n = 32) => crypto.randomBytes(n).toString('base64url');
/** Requests that come through a tunnel/proxy on this machine (cloudflared, Caddy…) carry the real address in a header. */
const viaLocalProxy = (req) => process.env.LESSN_TRUST_PROXY === '1' || /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '');
const clientIp = (req) => (viaLocalProxy(req) ? String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress || '?';

// ------------------------------------------------------------ rate limits
const buckets = new Map();
function limit(key, max, perMs, msg = 'Too many requests. Wait a moment.') {
  const now = Date.now();
  const b = (buckets.get(key) || []).filter((x) => now - x < perMs);
  if (b.length >= max) throw new HttpError(429, msg);
  b.push(now); buckets.set(key, b);
}
setInterval(() => { const now = Date.now(); for (const [k, v] of buckets) if (!v.some((x) => now - x < 3600000)) buckets.delete(k); }, 600000).unref();

// ------------------------------------------------------------ passwords (scrypt) and versions
function hashSecret(secret, salt = crypto.randomBytes(16).toString('hex')) {
  const h = crypto.scryptSync(String(secret), salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${h}`;
}
function checkSecret(secret, stored) {
  const [kind, salt, h] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !h) return false;
  const got = crypto.scryptSync(String(secret), salt, 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(h, 'hex');
  return want.length === got.length && crypto.timingSafeEqual(got, want);
}
/** "4.10.2" > "4.9.9" */
function cmpVersion(a, b) {
  const x = String(a || '0').split(/[.-]/).map((n) => parseInt(n, 10) || 0); const y = String(b || '0').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

module.exports = { viaLocalProxy, P, DESIGN_KINDS, L, ensureDir, readJson, writeJson, safeName, inside, HttpError, MIME, mimeOf, CORS, send, readBody, readJsonBody, sendFile, str, int, sha, token, clientIp, limit, hashSecret, checkSecret, cmpVersion };
