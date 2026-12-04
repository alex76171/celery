// Lessn accounts: sign up (confirmed with WebUntis), sign in, sessions, profile, the student's folder
// data/<school>/<class>/<student>/ with everything that can't be kept on the school server (synced app data,
// customization, encrypted backups of logins/AI keys, uploaded files), and class sharing (homework/tests).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { P, L, HttpError, readJson, writeJson, ensureDir, safeName, str, int, sha, token, clientIp, limit, hashSecret, checkSecret, readJsonBody, send } = require('./util');
const { one, all, run, tx } = require('./db');
const config = require('./config');
const untis = require('./untis');

const hooks = { onAccount: [] }; // e.g. the messenger adds the class group chat
const USERNAME = /^[a-z0-9_.]{3,24}$/i;

// ------------------------------------------------------------ folders
const absFolder = (acc) => path.join(P.root, acc.folder);
function makeFolder(schoolNo, className, name) {
  const base = path.join('data', safeName(schoolNo, 'school'), safeName(className, 'no-class'));
  let rel = path.join(base, safeName(name, 'student'));
  for (let i = 2; fs.existsSync(path.join(P.root, rel)); i++) rel = path.join(base, `${safeName(name, 'student')} (${i})`);
  ensureDir(path.join(P.root, rel, 'sync'));
  ensureDir(path.join(P.root, rel, 'files'));
  return rel.split(path.sep).join('/');
}
function writeProfile(acc) {
  writeJson(path.join(absFolder(acc), 'profile.json'), {
    username: acc.username, name: acc.name, school: acc.school_name, schoolNumber: acc.school_no, class: acc.class_name,
    bio: acc.bio, color: acc.color, status: acc.status, created: new Date(acc.created).toISOString(), lastSeen: new Date(acc.last_seen).toISOString(),
  });
}
const classDir = (acc) => path.join(P.root, 'data', safeName(acc.school_no, 'school'), safeName(acc.class_name, 'no-class'));

// ------------------------------------------------------------ sessions
function newSession(acc, req, body = {}) {
  const t = token(32);
  const now = Date.now();
  run('INSERT INTO sessions (token_hash, account_id, device, platform, version, created, last_used, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    sha(t), acc.id, str(body.device, 60), str(req.headers['x-lessn-platform'] || body.platform, 20), str(req.headers['x-lessn-version'], 20), now, now, clientIp(req));
  return t;
}
/** The signed-in account for a request (Authorization: Bearer … or ?t=… for downloads and live events). */
function authFrom(req, url, { optional = false } = {}) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : url?.searchParams.get('t');
  if (!t) { if (optional) return null; throw new HttpError(401, 'Not signed in'); }
  const s = one('SELECT * FROM sessions WHERE token_hash = ?', sha(t));
  if (!s) { if (optional) return null; throw new HttpError(401, 'Not signed in'); }
  const acc = one('SELECT * FROM accounts WHERE id = ?', s.account_id);
  if (!acc) throw new HttpError(401, 'Not signed in');
  if (acc.banned) throw new HttpError(403, 'This account is blocked. Contact the admin of this server.');
  const now = Date.now();
  if (now - s.last_used > 60000) {
    run('UPDATE sessions SET last_used = ?, ip = ?, version = COALESCE(NULLIF(?, \'\'), version) WHERE token_hash = ?', now, clientIp(req), str(req.headers['x-lessn-version'], 20), s.token_hash);
    run('UPDATE accounts SET last_seen = ?, last_ip = ? WHERE id = ?', now, clientIp(req), acc.id);
  }
  acc.session = s;
  return acc;
}
const publicUser = (a) => ({ id: a.id, username: a.username, name: a.name, class: a.class_name, school: a.school_name, bio: a.bio, color: a.color, status: a.status, online: Date.now() - a.last_seen < 5 * 60000 });
const me = (a) => ({ ...publicUser(a), schoolNumber: a.school_no, created: a.created, role: a.role, folder: a.folder });

// ------------------------------------------------------------ sign up / sign in
async function register(req, res, web = false) {
  const cfg = config.get();
  if (!cfg.features.accounts || !cfg.registration) throw new HttpError(403, 'New accounts are closed on this server.');
  limit(`reg:${clientIp(req)}`, 5, 3600000, 'Too many new accounts from your network. Try later.');
  const j = await readJsonBody(req);
  // website: sign in to WebUntis here (the password is not kept), the app sends a token instead
  if (web) { const w = j.webuntis || {}; j.untis = await untis.loginForSignup({ server: w.server, school: w.school, user: w.user, password: w.password }); j.device = 'Website'; }
  const username = str(j.username, 24);
  if (!USERNAME.test(username)) throw new HttpError(400, 'Username: 3–24 letters, digits, dot or underscore.');
  if (String(j.password || '').length < 8) throw new HttpError(400, 'The password needs at least 8 characters.');
  if (one('SELECT 1 FROM accounts WHERE username = ?', username)) throw new HttpError(409, 'This username is taken.');
  const u = j.untis || {};
  const who = await untis.verify({ server: u.server, school: u.school, token: u.token, name: j.name || u.name });
  if (one('SELECT 1 FROM accounts WHERE untis_key = ?', who.userKey)) throw new HttpError(409, 'There already is a Lessn account for your WebUntis login. Sign in instead (or reset it in the admin panel).');
  const name = who.name || str(j.name, 60) || username;
  const schoolNo = who.schoolNo || str(u.school, 80).toLowerCase() || 'school';
  const className = str(u.klasseName, 30) || 'no-class';
  const now = Date.now();
  const folder = makeFolder(schoolNo, className, name);
  const r = run(`INSERT INTO accounts (username, pass, name, school_no, school_name, untis_host, class_name, class_untis, folder, untis_key, created, last_seen, last_ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, username, hashSecret(j.password), name, schoolNo, str(u.schoolName, 120), who.host, className, int(u.klasseId, 1, 1e9), folder, who.userKey, now, now, clientIp(req));
  const acc = one('SELECT * FROM accounts WHERE id = ?', Number(r.lastInsertRowid));
  writeProfile(acc);
  for (const fn of hooks.onAccount) fn(acc);
  L.ok('account', `new account ${username} → ${folder}`);
  return send(res, 200, { session: newSession(acc, req, j), me: me(acc) });
}
async function login(req, res) {
  const ip = clientIp(req);
  limit(`login:${ip}`, 10, 900000, 'Too many sign-in attempts. Wait 15 minutes.');
  const j = await readJsonBody(req);
  const acc = one('SELECT * FROM accounts WHERE username = ?', str(j.username, 24));
  // same work whether or not the user exists (no timing hints)
  const ok = checkSecret(String(j.password || ''), acc?.pass || 'scrypt$00$00');
  if (!acc || !ok) { L.warn('account', `failed sign-in for "${str(j.username, 24)}" from ${ip}`); throw new HttpError(401, 'Wrong username or password.'); }
  if (acc.banned) throw new HttpError(403, 'This account is blocked. Contact the admin of this server.');
  run('UPDATE accounts SET last_seen = ?, last_ip = ? WHERE id = ?', Date.now(), ip, acc.id);
  for (const fn of hooks.onAccount) fn(acc);
  L.info('account', `${acc.username} signed in (${str(j.device, 40) || 'device'})`);
  return send(res, 200, { session: newSession(acc, req, j), me: me(acc) });
}

// ------------------------------------------------------------ the student's synced data: <folder>/sync/<name>.json
const SYNC_NAME = /^[a-z0-9_.:-]{1,60}$/i;
function syncState(acc) { return readJson(path.join(absFolder(acc), 'sync', '_meta.json'), { seq: 0, keys: {} }); }
async function sync(req, res, acc) {
  if (!config.get().features.sync) throw new HttpError(403, 'Sync is turned off on this server.');
  const j = await readJsonBody(req, 30 * 1024 * 1024);
  const dir = ensureDir(path.join(absFolder(acc), 'sync'));
  const st = syncState(acc);
  const changed = [];
  for (const [name, it] of Object.entries(j.items || {})) {
    if (!SYNC_NAME.test(name) || typeof it?.t !== 'number') continue;
    const cur = st.keys[name];
    if (cur && cur.t >= it.t) continue;
    const json = JSON.stringify(it.v ?? null);
    if (json.length > 8 * 1024 * 1024) continue;
    st.seq += 1;
    st.keys[name] = { t: it.t, seq: st.seq, size: json.length, by: str(acc.session?.device, 40) };
    if (it.v == null) fs.rmSync(path.join(dir, `${name}.json`), { force: true });
    else fs.writeFileSync(path.join(dir, `${name}.json`), json);
    changed.push(name);
  }
  if (changed.length) writeJson(path.join(dir, '_meta.json'), st);
  const since = Number(j.since) || 0;
  const out = {};
  for (const [name, k] of Object.entries(st.keys)) {
    if (k.seq <= since || changed.includes(name)) continue;
    out[name] = { t: k.t, v: readJson(path.join(dir, `${name}.json`), null) };
  }
  return send(res, 200, { seq: st.seq, items: out });
}

// ------------------------------------------------------------ class sharing: data/<school>/<class>/class.json
function classData(acc) { return readJson(path.join(classDir(acc), 'class.json'), { seq: 0, items: {} }); }
function saveClass(acc, d) { writeJson(path.join(classDir(acc), 'class.json'), d); }
const itemOut = (x, acc) => ({ ...x, mine: x.authorId === acc.id, authorId: undefined });
function cleanItem(j, partial = false) {
  const o = {};
  if (!partial || 'kind' in j) { if (!['homework', 'exam'].includes(j.kind)) throw new HttpError(400, 'kind must be homework or exam'); o.kind = j.kind; }
  if (!partial || 'due' in j) { o.due = int(j.due, 20200101, 20991231); if (!o.due) throw new HttpError(400, 'due must be a date like 20261204'); }
  for (const [k, max] of [['subject', 40], ['title', 120], ['text', 2000], ['type', 30]]) if (k in j) o[k] = str(j[k], max);
  if ('start' in j) o.start = j.start == null ? null : int(j.start, 0, 1439);
  if ('end' in j) o.end = j.end == null ? null : int(j.end, 0, 1439);
  if (!partial && !o.text && !o.title) throw new HttpError(400, 'Write what it is about');
  return o;
}
/** Everyone in the class gets the change at once (live), not only on their next sync. */
function tellClass(acc, item) {
  try {
    const { push } = require('./messenger');
    const mem = all('SELECT id FROM accounts WHERE school_no = ? AND class_name = ? AND banned = 0', acc.school_no, acc.class_name);
    for (const m of mem) push(m.id, { type: 'class-item', id: item.id, kind: item.kind, by: item.by, byUser: item.byUser, deleted: !!item.deleted });
  } catch { /* the others get it on their next sync */ }
}
async function classRoute(req, res, url, acc) {
  if (!config.get().features.classes) throw new HttpError(403, 'Class sharing is turned off on this server.');
  const p = url.pathname;
  if (p === '/api/class' && req.method === 'GET') {
    const mem = all('SELECT * FROM accounts WHERE school_no = ? AND class_name = ? AND banned = 0 ORDER BY name', acc.school_no, acc.class_name);
    return send(res, 200, { name: acc.class_name, school: acc.school_name, members: mem.map((m) => ({ username: m.username, name: m.name, active: Date.now() - m.last_seen < 14 * 86400000 })) });
  }
  if (p === '/api/class/items' && req.method === 'GET') {
    const d = classData(acc);
    const since = Number(url.searchParams.get('since')) || 0;
    const items = Object.values(d.items).filter((x) => x.seq > since && (since || !x.deleted)).map((x) => itemOut(x, acc));
    return send(res, 200, { seq: d.seq, items });
  }
  if (p === '/api/class/items' && req.method === 'POST') {
    limit(`post:${acc.id}`, 60, 3600000);
    const o = cleanItem(await readJsonBody(req));
    const d = classData(acc);
    const now = Date.now();
    d.seq += 1;
    const id = crypto.randomUUID();
    d.items[id] = { id, ...o, by: acc.name, byUser: acc.username, authorId: acc.id, created: now, updated: now, deleted: false, seq: d.seq };
    saveClass(acc, d);
    tellClass(acc, d.items[id]);
    return send(res, 200, itemOut(d.items[id], acc));
  }
  const m = /^\/api\/class\/items\/([\w-]{8,64})$/.exec(p);
  if (m) {
    const d = classData(acc);
    const x = d.items[m[1]];
    if (!x || x.deleted) throw new HttpError(404, 'Not found');
    if (x.authorId !== acc.id && acc.role !== 'moderator') throw new HttpError(403, 'Only the person who added it can change it');
    d.seq += 1;
    if (req.method === 'DELETE') Object.assign(x, { deleted: true, text: '', title: '', seq: d.seq, updated: Date.now() });
    else if (req.method === 'PATCH') { const o = cleanItem(await readJsonBody(req), true); delete o.kind; Object.assign(x, o, { seq: d.seq, updated: Date.now() }); } else throw new HttpError(405, 'Method not allowed');
    saveClass(acc, d);
    tellClass(acc, x);
    return send(res, 200, itemOut(x, acc));
  }
  throw new HttpError(404, 'Not found');
}

// ------------------------------------------------------------ account routes
async function route(req, res, url) {
  const p = url.pathname;
  if (p === '/api/account/register' && req.method === 'POST') return register(req, res);
  if (p === '/api/account/register-web' && req.method === 'POST') return register(req, res, true);
  if (p === '/api/schools' && req.method === 'GET') { limit(`schools:${clientIp(req)}`, 60, 600000); const q = str(url.searchParams.get('q'), 60); return send(res, 200, { schools: q.length < 3 ? [] : await untis.searchSchools(q) }); }
  if (p === '/api/account/login' && req.method === 'POST') return login(req, res);
  if (p === '/api/account/available' && req.method === 'GET') {
    const u = str(url.searchParams.get('username'), 24);
    return send(res, 200, { ok: USERNAME.test(u) && !one('SELECT 1 FROM accounts WHERE username = ?', u) });
  }
  const acc = authFrom(req, url);
  if (p === '/api/account/me' && req.method === 'GET') return send(res, 200, { me: me(acc), sessions: all('SELECT device, platform, version, created, last_used, token_hash FROM sessions WHERE account_id = ? ORDER BY last_used DESC', acc.id).map((s) => ({ ...s, id: s.token_hash.slice(0, 12), current: s.token_hash === acc.session.token_hash, token_hash: undefined })) });
  if (p === '/api/account/me' && req.method === 'PATCH') {
    const j = await readJsonBody(req);
    const set = {};
    if ('name' in j && str(j.name, 60)) set.name = str(j.name, 60);
    if ('bio' in j) set.bio = str(j.bio, 200);
    if ('color' in j) set.color = /^#[0-9a-f]{6}$/i.test(j.color) ? j.color : '';
    if ('status' in j) set.status = str(j.status, 80);
    if ('username' in j && j.username !== acc.username) {
      if (!USERNAME.test(String(j.username))) throw new HttpError(400, 'Username: 3–24 letters, digits, dot or underscore.');
      if (one('SELECT 1 FROM accounts WHERE username = ? AND id != ?', j.username, acc.id)) throw new HttpError(409, 'This username is taken.');
      set.username = j.username;
    }
    const keys = Object.keys(set);
    if (keys.length) run(`UPDATE accounts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => set[k]), acc.id);
    const now = one('SELECT * FROM accounts WHERE id = ?', acc.id);
    writeProfile(now);
    return send(res, 200, { me: me(now) });
  }
  if (p === '/api/account/password' && req.method === 'POST') {
    limit(`pw:${acc.id}`, 5, 900000);
    const j = await readJsonBody(req);
    if (!checkSecret(String(j.old || ''), acc.pass)) throw new HttpError(401, 'The current password is wrong.');
    if (String(j.new || '').length < 8) throw new HttpError(400, 'The password needs at least 8 characters.');
    run('UPDATE accounts SET pass = ? WHERE id = ?', hashSecret(j.new), acc.id);
    run('DELETE FROM sessions WHERE account_id = ? AND token_hash != ?', acc.id, acc.session.token_hash);
    L.info('account', `${acc.username} changed the password`);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/account/logout' && req.method === 'POST') {
    const j = await readJsonBody(req).catch(() => ({}));
    if (j.all) run('DELETE FROM sessions WHERE account_id = ?', acc.id);
    else if (j.id) run('DELETE FROM sessions WHERE account_id = ? AND substr(token_hash, 1, 12) = ?', acc.id, str(j.id, 12));
    else run('DELETE FROM sessions WHERE token_hash = ?', acc.session.token_hash);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/account/class' && req.method === 'POST') {
    // new school year: move to the new class (confirmed with WebUntis)
    const j = await readJsonBody(req);
    const who = await untis.verify({ server: j.server, school: j.school, token: j.token, name: acc.name });
    if (who.userKey !== acc.untis_key && config.get().verifyUntis) throw new HttpError(403, 'This WebUntis login belongs to another account.');
    const className = str(j.klasseName, 30);
    if (!className || className === acc.class_name) return send(res, 200, { me: me(acc) });
    const dest = makeFolder(acc.school_no, className, acc.name);
    fs.rmSync(path.join(P.root, dest), { recursive: true, force: true });
    fs.renameSync(absFolder(acc), path.join(P.root, dest));
    run('UPDATE accounts SET class_name = ?, class_untis = ?, folder = ? WHERE id = ?', className, int(j.klasseId, 1, 1e9), dest, acc.id);
    const now = one('SELECT * FROM accounts WHERE id = ?', acc.id);
    writeProfile(now);
    for (const fn of hooks.onAccount) fn(now);
    L.info('account', `${acc.username} moved to class ${className}`);
    return send(res, 200, { me: me(now) });
  }
  if (p === '/api/account' && req.method === 'DELETE') {
    const j = await readJsonBody(req);
    if (!checkSecret(String(j.password || ''), acc.pass)) throw new HttpError(401, 'The password is wrong.');
    deleteAccount(acc);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/account/export' && req.method === 'GET') {
    // everything stored for this account (secrets stay encrypted)
    const st = syncState(acc); const dir = path.join(absFolder(acc), 'sync');
    const data = Object.fromEntries(Object.keys(st.keys).map((k) => [k, readJson(path.join(dir, `${k}.json`), null)]));
    return send(res, 200, { exported: new Date().toISOString(), profile: me(acc), data }, { 'Content-Disposition': `attachment; filename="lessn-${acc.username}.json"` });
  }
  if (p === '/api/sync' && req.method === 'POST') return sync(req, res, acc);
  if (p.startsWith('/api/class')) return classRoute(req, res, url, acc);
  if (p === '/api/users' && req.method === 'GET') {
    const q = str(url.searchParams.get('q'), 40);
    const rows = q.length < 2 ? all('SELECT * FROM accounts WHERE school_no = ? AND class_name = ? AND id != ? AND banned = 0 ORDER BY name LIMIT 60', acc.school_no, acc.class_name, acc.id)
      : all("SELECT * FROM accounts WHERE banned = 0 AND id != ? AND (username LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\') ORDER BY (school_no = ?) DESC, name LIMIT 40", acc.id, `%${q.replace(/[\\%_]/g, '\\$&')}%`, `%${q.replace(/[\\%_]/g, '\\$&')}%`, acc.school_no);
    return send(res, 200, { users: rows.map(publicUser) });
  }
  throw new HttpError(404, 'Not found');
}

function deleteAccount(acc) {
  tx(() => {
    run('DELETE FROM sessions WHERE account_id = ?', acc.id);
    run('DELETE FROM accounts WHERE id = ?', acc.id);
  });
  fs.rmSync(absFolder(acc), { recursive: true, force: true });
  L.warn('account', `account ${acc.username} deleted (folder ${acc.folder})`);
}

/** Admin: make an account without WebUntis (e.g. for teachers or testing). */
function createByAdmin(j) {
  const username = str(j.username, 24);
  if (!USERNAME.test(username)) throw new HttpError(400, 'Username: 3–24 letters, digits, dot or underscore.');
  if (String(j.password || '').length < 8) throw new HttpError(400, 'The password needs at least 8 characters.');
  if (one('SELECT 1 FROM accounts WHERE username = ?', username)) throw new HttpError(409, 'This username is taken.');
  const name = str(j.name, 60) || username;
  const schoolNo = str(j.schoolNo, 80).toLowerCase() || 'school';
  const className = str(j.className, 30) || 'no-class';
  const now = Date.now();
  const folder = makeFolder(schoolNo, className, name);
  const r = run(`INSERT INTO accounts (username, pass, name, school_no, school_name, class_name, folder, role, created, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, username, hashSecret(j.password), name, schoolNo, str(j.schoolName, 120), className, folder, j.role === 'moderator' ? 'moderator' : 'user', now, now);
  const acc = one('SELECT * FROM accounts WHERE id = ?', Number(r.lastInsertRowid));
  writeProfile(acc);
  for (const fn of hooks.onAccount) fn(acc);
  L.ok('account', `admin created ${username} → ${folder}`);
  return acc;
}

module.exports = { createByAdmin, route, authFrom, publicUser, me, hooks, absFolder, deleteAccount, writeProfile, syncState };
