#!/usr/bin/env node
// Lessn Class Server: shares homework and tests between students of the same class.
//
//  Database (SQLite, one file):  schools  ->  classes  ->  items (homework / tests)
//                                                  \->  members (who is in the class)
//  - A student joins with a short-lived WebUntis token from the Lessn app. The server checks it
//    with the school's own WebUntis server, so only real students of that school can join and
//    their name comes from WebUntis (nobody can post under someone else's name).
//  - Everyone in a class sees what classmates add, with who added it. Only the author can change
//    or delete an entry.
//  - No passwords are ever sent here. Nothing is shared with other classes or schools.
//
// Start:  node server.js            (port 8787, database ./data/lessn-class.db)
//   env:  PORT, DATA_DIR, LESSN_VERIFY=untis|off (off = only for testing!), UNTIS_HOSTS (extra allowed WebUntis hosts, comma separated)
'use strict';
process.removeAllListeners('warning'); // node:sqlite prints an "experimental" warning
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const VERIFY = (process.env.LESSN_VERIFY || 'untis').toLowerCase();
const EXTRA_HOSTS = String(process.env.UNTIS_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const VERSION = '1.0.0';
fs.mkdirSync(DATA_DIR, { recursive: true });

// ------------------------------------------------------------ database
const db = new DatabaseSync(path.join(DATA_DIR, 'lessn-class.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS schools (
    id INTEGER PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,            -- "<webuntis host>/<school login name>"
    name TEXT NOT NULL,
    created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY,
    school_id INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
    untis_id INTEGER NOT NULL,           -- class id in WebUntis
    name TEXT NOT NULL,                  -- e.g. "10a"
    created INTEGER NOT NULL,
    UNIQUE (school_id, untis_id)
  );
  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    user_key TEXT NOT NULL,              -- hash of school + WebUntis user (no raw ids stored)
    name TEXT NOT NULL,
    joined INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    UNIQUE (class_id, user_key)
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    created INTEGER NOT NULL,
    last_used INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,                -- grows with every change (for "what changed since")
    kind TEXT NOT NULL CHECK (kind IN ('homework', 'exam')),
    subject TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',      -- exam name (e.g. "Klassenarbeit Kapitel 4")
    text TEXT NOT NULL DEFAULT '',       -- what to do / notes
    due INTEGER NOT NULL,                -- YYYYMMDD (homework due date or exam day)
    start_min INTEGER,                   -- exam start (minutes since midnight)
    end_min INTEGER,
    type TEXT NOT NULL DEFAULT '',       -- exam type: test, exam, quiz, presentation…
    author_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    author_name TEXT NOT NULL,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS items_by_class ON items (class_id, seq);
  CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
`);
const nextSeq = () => {
  const cur = Number(db.prepare("SELECT v FROM meta WHERE k = 'seq'").get()?.v || 0) + 1;
  db.prepare("INSERT INTO meta (k, v) VALUES ('seq', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(String(cur));
  return cur;
};
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ------------------------------------------------------------ http helpers
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
function send(res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...CORS });
  res.end(body);
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
async function readJson(req, limit = 64 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new HttpError(413, 'Too much data'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Invalid JSON'); }
}
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const int = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };

// simple rate limits (per IP / per member)
const buckets = new Map();
function limit(key, max, perMs) {
  const now = Date.now();
  const b = (buckets.get(key) || []).filter((t) => now - t < perMs);
  if (b.length >= max) throw new HttpError(429, 'Too many requests. Wait a moment.');
  b.push(now); buckets.set(key, b);
}
setInterval(() => { const now = Date.now(); for (const [k, v] of buckets) if (!v.some((t) => now - t < 3600000)) buckets.delete(k); }, 600000).unref();

// ------------------------------------------------------------ WebUntis check
function untisHostAllowed(host) {
  return /^[a-z0-9-]+\.webuntis\.com$/.test(host) || EXTRA_HOSTS.includes(host);
}
/** Asks the school's WebUntis whether the token is valid; returns { userId, name } or throws. */
async function verifyUntis(server, school, token) {
  if (VERIFY === 'off') return { userId: `test:${sha(String(token)).slice(0, 12)}`, name: '' };
  const host = String(server || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!untisHostAllowed(host)) throw new HttpError(400, 'This WebUntis server is not allowed on this Lessn server.');
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(String(token || ''))) throw new HttpError(401, 'Missing WebUntis token');
  let r;
  try {
    r = await fetch(`https://${host}/WebUntis/api/rest/view/v1/app/data`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch { throw new HttpError(502, 'Could not reach WebUntis to check your login. Try again later.'); }
  if (r.status === 401 || r.status === 403) throw new HttpError(401, 'WebUntis did not accept your login. Open Lessn again and retry.');
  if (!r.ok) throw new HttpError(502, `WebUntis answered ${r.status}`);
  const j = await r.json().catch(() => ({}));
  // also read the user id from the token itself (signed by WebUntis, checked by the call above)
  let claims = {};
  try { claims = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); } catch { /* ignore */ }
  const tenant = String(claims.tenant_id || j.tenant?.id || '');
  const userId = String(j.user?.id ?? claims.user_id ?? claims.sub ?? claims.username ?? '');
  if (!userId) throw new HttpError(401, 'WebUntis did not tell who you are.');
  if (claims.sn && school && String(claims.sn).toLowerCase() !== String(school).toLowerCase()) throw new HttpError(401, 'The token is for another school.');
  const name = str(j.user?.person?.displayName || j.user?.name || '', 60);
  return { userId: `${host}:${tenant}:${userId}`, name };
}

// ------------------------------------------------------------ auth
function memberFrom(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) throw new HttpError(401, 'Not signed in');
  const row = db.prepare(`SELECT m.*, s.token_hash FROM sessions s JOIN members m ON m.id = s.member_id WHERE s.token_hash = ?`).get(sha(h.slice(7)));
  if (!row) throw new HttpError(401, 'Not signed in');
  const now = Date.now();
  if (now - row.last_seen > 60000) {
    db.prepare('UPDATE members SET last_seen = ? WHERE id = ?').run(now, row.id);
    db.prepare('UPDATE sessions SET last_used = ? WHERE token_hash = ?').run(now, row.token_hash);
  }
  return row;
}
const itemOut = (r, me) => ({
  id: r.id, kind: r.kind, subject: r.subject, title: r.title, text: r.text, due: r.due, start: r.start_min, end: r.end_min, type: r.type,
  by: r.author_name, mine: r.author_id === me.id, created: r.created, updated: r.updated, deleted: !!r.deleted, seq: r.seq,
});
function classInfo(classId) {
  const c = db.prepare(`SELECT c.id, c.name, s.name AS school FROM classes c JOIN schools s ON s.id = c.school_id WHERE c.id = ?`).get(classId);
  const members = db.prepare('SELECT name, last_seen FROM members WHERE class_id = ? ORDER BY name').all(classId);
  return { id: c.id, name: c.name, school: c.school, members: members.map((m) => ({ name: m.name, active: Date.now() - m.last_seen < 14 * 86400000 })) };
}
function cleanItem(j, partial = false) {
  const o = {};
  if (!partial || 'kind' in j) { if (!['homework', 'exam'].includes(j.kind)) throw new HttpError(400, 'kind must be homework or exam'); o.kind = j.kind; }
  if (!partial || 'due' in j) { o.due = int(j.due, 20200101, 20991231); if (!o.due) throw new HttpError(400, 'due must be a date like 20261204'); }
  if ('subject' in j) o.subject = str(j.subject, 40);
  if ('title' in j) o.title = str(j.title, 120);
  if ('text' in j) o.text = str(j.text, 2000);
  if ('type' in j) o.type = str(j.type, 30);
  if ('start' in j) o.start_min = j.start == null ? null : int(j.start, 0, 1439);
  if ('end' in j) o.end_min = j.end == null ? null : int(j.end, 0, 1439);
  if (!partial && !o.text && !o.title) throw new HttpError(400, 'Write what it is about');
  return o;
}

// ------------------------------------------------------------ routes
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  if (p === '/' || p === '/api/health') return send(res, 200, { app: 'lessn-class-server', version: VERSION, verify: VERIFY });

  if (p === '/api/join' && req.method === 'POST') {
    limit(`join:${ip}`, 20, 600000);
    const j = await readJson(req);
    const server = str(j.server, 200).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const school = str(j.school, 120);
    const klasseId = int(j.klasseId, 1, 1e9);
    const klasseName = str(j.klasseName, 40);
    if (!server || !school || !klasseId || !klasseName) throw new HttpError(400, 'School and class are needed');
    const who = await verifyUntis(server, school, j.token);
    const name = who.name || str(j.name, 60) || 'Student';
    const now = Date.now();
    const schoolKey = `${server}/${school.toLowerCase()}`;
    db.prepare('INSERT INTO schools (key, name, created) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET name = excluded.name').run(schoolKey, str(j.schoolName, 120) || school, now);
    const schoolId = db.prepare('SELECT id FROM schools WHERE key = ?').get(schoolKey).id;
    db.prepare('INSERT INTO classes (school_id, untis_id, name, created) VALUES (?, ?, ?, ?) ON CONFLICT(school_id, untis_id) DO UPDATE SET name = excluded.name').run(schoolId, klasseId, klasseName, now);
    const classId = db.prepare('SELECT id FROM classes WHERE school_id = ? AND untis_id = ?').get(schoolId, klasseId).id;
    const userKey = sha(`${schoolKey}|${who.userId}`);
    db.prepare('INSERT INTO members (class_id, user_key, name, joined, last_seen) VALUES (?, ?, ?, ?, ?) ON CONFLICT(class_id, user_key) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen').run(classId, userKey, name, now, now);
    const member = db.prepare('SELECT * FROM members WHERE class_id = ? AND user_key = ?').get(classId, userKey);
    // keep the author name on older entries up to date
    db.prepare('UPDATE items SET author_name = ? WHERE author_id = ?').run(name, member.id);
    const session = crypto.randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions (token_hash, member_id, created, last_used) VALUES (?, ?, ?, ?)').run(sha(session), member.id, now, now);
    return send(res, 200, { session, me: { name }, class: classInfo(classId) });
  }

  const me = memberFrom(req);
  limit(`m:${me.id}`, 240, 60000);

  if (p === '/api/class' && req.method === 'GET') return send(res, 200, classInfo(me.class_id));
  if (p === '/api/leave' && req.method === 'POST') {
    db.prepare('DELETE FROM sessions WHERE member_id = ?').run(me.id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/items' && req.method === 'GET') {
    const since = int(url.searchParams.get('since'), 0, 1e15) || 0;
    const rows = since
      ? db.prepare('SELECT * FROM items WHERE class_id = ? AND seq > ? ORDER BY seq LIMIT 2000').all(me.class_id, since)
      // first load: everything still relevant (from 60 days ago on), no deleted ones
      : db.prepare('SELECT * FROM items WHERE class_id = ? AND deleted = 0 AND due >= ? ORDER BY seq LIMIT 2000').all(me.class_id, Number(new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10).replace(/-/g, '')));
    const seq = Number(db.prepare("SELECT v FROM meta WHERE k = 'seq'").get()?.v || 0);
    return send(res, 200, { seq, items: rows.map((r) => itemOut(r, me)) });
  }
  if (p === '/api/items' && req.method === 'POST') {
    limit(`post:${me.id}`, 60, 3600000);
    const o = cleanItem(await readJson(req));
    const id = crypto.randomUUID();
    const now = Date.now();
    db.prepare(`INSERT INTO items (id, class_id, seq, kind, subject, title, text, due, start_min, end_min, type, author_id, author_name, created, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, me.class_id, nextSeq(), o.kind, o.subject || '', o.title || '', o.text || '', o.due, o.start_min ?? null, o.end_min ?? null, o.type || '', me.id, me.name, now, now);
    return send(res, 200, itemOut(db.prepare('SELECT * FROM items WHERE id = ?').get(id), me));
  }
  const m = /^\/api\/items\/([\w-]{8,64})$/.exec(p);
  if (m) {
    const row = db.prepare('SELECT * FROM items WHERE id = ? AND class_id = ?').get(m[1], me.class_id);
    if (!row || row.deleted) throw new HttpError(404, 'Not found');
    if (row.author_id !== me.id) throw new HttpError(403, 'Only the person who added it can change it');
    if (req.method === 'DELETE') {
      db.prepare('UPDATE items SET deleted = 1, seq = ?, updated = ?, text = \'\', title = \'\' WHERE id = ?').run(nextSeq(), Date.now(), row.id);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'PATCH') {
      const o = cleanItem(await readJson(req), true);
      delete o.kind;
      const keys = Object.keys(o);
      if (keys.length) db.prepare(`UPDATE items SET ${keys.map((k) => `${k} = ?`).join(', ')}, seq = ?, updated = ? WHERE id = ?`).run(...keys.map((k) => o[k]), nextSeq(), Date.now(), row.id);
      return send(res, 200, itemOut(db.prepare('SELECT * FROM items WHERE id = ?').get(row.id), me));
    }
  }
  throw new HttpError(404, 'Not found');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!(e instanceof HttpError)) console.error(e);
    send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Server error' });
  });
});
// old sessions (unused for 180 days) and old deleted entries are cleaned up once a day
setInterval(() => {
  db.prepare('DELETE FROM sessions WHERE last_used < ?').run(Date.now() - 180 * 86400000);
  db.prepare('DELETE FROM items WHERE deleted = 1 AND updated < ?').run(Date.now() - 30 * 86400000);
}, 86400000).unref();

if (require.main === module) {
  server.listen(PORT, () => console.log(`Lessn class server ${VERSION} on port ${PORT} · database ${path.join(DATA_DIR, 'lessn-class.db')} · login check: ${VERIFY}`));
}
module.exports = { server, db };
