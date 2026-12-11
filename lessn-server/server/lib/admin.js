// Admin panel API (/admin). Sign in with the admin code; everything else needs that session.
// Security: code stored only as a scrypt hash, strict rate limits and lockout, HttpOnly + SameSite=Strict cookie
// limited to /admin, a custom header on every API call (blocks cross-site requests), sessions expire after 8 hours,
// every action is logged, and the panel page sends a strict Content-Security-Policy.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { viaLocalProxy, P, L, HttpError, send, sendFile, readBody, readJsonBody, inside, str, int, token, sha, clientIp, limit, checkSecret, hashSecret, readJson, safeName } = require('./util');
const { one, all, run } = require('./db');
const config = require('./config');
const A = require('./accounts');
const M = require('./messenger');
const G = require('./gallery');
const U = require('./updates');

const sessions = new Map(); // token hash -> { until, ip }
const TTL = 8 * 3600000;
const started = Date.now();
const fails = new Map(); // ip -> count (lockout grows)

function isHttps(req) { return req.socket.encrypted || (viaLocalProxy(req) && req.headers['x-forwarded-proto'] === 'https'); }
function adminFrom(req) {
  const m = /(?:^|;\s*)lessn_admin=([\w-]{20,})/.exec(req.headers.cookie || '');
  const s = m && sessions.get(sha(m[1]));
  if (!s || s.until < Date.now()) return null;
  s.until = Date.now() + TTL; // sliding expiry while you work
  return s;
}
const PAGE_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
};

function dirSize(d) {
  let n = 0;
  try { for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? dirSize(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size; } catch { /* gone */ }
  return n;
}
const ROOTS = { data: () => P.data, builds: () => P.builds, public: () => P.public, logs: () => P.logs };

async function route(req, res, url) {
  const p = url.pathname;
  // ------------------------------------------------------------ the panel itself (static files, strict CSP)
  if (!p.startsWith('/admin/api/')) {
    const f = p === '/admin' || p === '/admin/' ? 'index.html' : p.slice('/admin/'.length);
    if (!/^[\w.-]+$/.test(f)) throw new HttpError(404, 'Not found');
    for (const [k, v] of Object.entries(PAGE_HEADERS)) res.setHeader(k, v);
    return sendFile(req, res, path.join(P.admin, f), { cache: 'no-store' });
  }
  for (const [k, v] of Object.entries(PAGE_HEADERS)) res.setHeader(k, v);
  // downloads are plain links (GET only; the SameSite=Strict cookie is never sent from other sites)
  if (req.headers['x-admin-request'] !== '1' && !(req.method === 'GET' && url.searchParams.get('download'))) throw new HttpError(403, 'Missing admin header');
  const ip = clientIp(req);

  if (p === '/admin/api/login' && req.method === 'POST') {
    const f = fails.get(ip) || 0;
    limit(`admin-login:${ip}`, 5, 15 * 60000, 'Too many tries. Wait 15 minutes.');
    limit('admin-login:all', 30, 3600000, 'Too many tries on this server. Wait an hour.');
    if (f >= 10) throw new HttpError(429, 'Locked after too many wrong codes. Restart the server to unlock.');
    const j = await readJsonBody(req, 4096);
    await new Promise((r) => setTimeout(r, 400)); // slow down guessing
    if (!checkSecret(String(j.code || ''), config.adminHash())) {
      fails.set(ip, f + 1);
      L.warn('admin', `wrong admin code from ${ip} (${f + 1})`);
      throw new HttpError(401, 'Wrong code');
    }
    fails.delete(ip);
    const t = token(32);
    sessions.set(sha(t), { until: Date.now() + TTL, ip });
    res.setHeader('Set-Cookie', `lessn_admin=${t}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${TTL / 1000}${isHttps(req) ? '; Secure' : ''}`);
    L.admin('admin', `signed in from ${ip}`);
    return send(res, 200, { ok: true });
  }
  const s = adminFrom(req);
  if (!s) throw new HttpError(401, 'Sign in first');
  const act = (what, x) => L.admin('admin', what, x);

  if (p === '/admin/api/logout' && req.method === 'POST') {
    const m = /(?:^|;\s*)lessn_admin=([\w-]{20,})/.exec(req.headers.cookie || '');
    if (m) sessions.delete(sha(m[1]));
    res.setHeader('Set-Cookie', 'lessn_admin=; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=0');
    return send(res, 200, { ok: true });
  }
  if (p === '/admin/api/code' && req.method === 'POST') {
    const j = await readJsonBody(req, 4096);
    if (!checkSecret(String(j.current || ''), config.adminHash())) throw new HttpError(401, 'The current code is wrong');
    if (String(j.code || '').length < 16) throw new HttpError(400, 'The new code needs at least 16 characters');
    config.setAdminCode(String(j.code));
    sessions.clear();
    act('admin code changed');
    return send(res, 200, { ok: true });
  }

  // ------------------------------------------------------------ overview
  if (p === '/admin/api/overview') {
    const count = (sql, ...a) => one(sql, ...a).n;
    return send(res, 200, {
      server: { name: config.get().name, uptime: Date.now() - started, node: process.version, memory: process.memoryUsage().rss, host: os.hostname(), platform: `${os.type()} ${os.release()}`, root: P.root },
      accounts: count('SELECT COUNT(*) AS n FROM accounts'), active7: count('SELECT COUNT(*) AS n FROM accounts WHERE last_seen > ?', Date.now() - 7 * 86400000),
      banned: count('SELECT COUNT(*) AS n FROM accounts WHERE banned = 1'), sessions: count('SELECT COUNT(*) AS n FROM sessions'), online: M.streams.size,
      schools: count('SELECT COUNT(DISTINCT school_no) AS n FROM accounts'), classes: count("SELECT COUNT(*) AS n FROM (SELECT DISTINCT school_no, class_name FROM accounts)"),
      convs: count('SELECT COUNT(*) AS n FROM convs'), messages: count('SELECT COUNT(*) AS n FROM messages'), calls: M.calls.size,
      gallery: count('SELECT COUNT(*) AS n FROM gallery'), reports: count('SELECT COUNT(*) AS n FROM reports WHERE done = 0'),
      disk: { data: dirSize(P.data), builds: dirSize(P.builds), design: dirSize(P.design), logs: dirSize(P.logs) },
      builds: { android: U.builds('android')[0] || null, windows: U.builds('windows')[0] || null, ios: U.builds('ios')[0] || null },
      newest: all('SELECT username, name, class_name, school_name, created FROM accounts ORDER BY created DESC LIMIT 8'),
    });
  }
  // ------------------------------------------------------------ settings
  if (p === '/admin/api/config' && req.method === 'GET') return send(res, 200, { config: config.get(), defaults: config.DEFAULTS });
  if (p === '/admin/api/config' && req.method === 'PUT') {
    const j = await readJsonBody(req, 512 * 1024);
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new HttpError(400, 'Send the settings as an object');
    const next = config.update(j);
    act('settings changed', Object.keys(j).join(', '));
    return send(res, 200, { config: next });
  }
  if (p === '/admin/api/broadcast' && req.method === 'POST') {
    const j = await readJsonBody(req);
    const text = str(j.text, 500);
    if (j.motd) config.update({ motd: text });
    M.broadcast({ type: 'notice', text, level: str(j.level, 10) || 'info' });
    act('announcement sent', text);
    return send(res, 200, { ok: true, reached: M.streams.size });
  }

  // ------------------------------------------------------------ accounts
  if (p === '/admin/api/accounts' && req.method === 'GET') {
    const q = str(url.searchParams.get('q'), 60);
    const page = int(url.searchParams.get('page'), 0, 1e6) || 0;
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const where = q ? "WHERE username LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' OR class_name LIKE ? ESCAPE '\\' OR school_name LIKE ? ESCAPE '\\' OR school_no LIKE ? ESCAPE '\\'" : '';
    const args = q ? [like, like, like, like, like] : [];
    const rows = all(`SELECT * FROM accounts ${where} ORDER BY school_no, class_name, name LIMIT 100 OFFSET ?`, ...args, page * 100);
    const total = one(`SELECT COUNT(*) AS n FROM accounts ${where}`, ...args).n;
    return send(res, 200, { total, accounts: rows.map((a) => ({ ...A.me(a), banned: !!a.banned, lastSeen: a.last_seen, lastIp: a.last_ip, online: M.online(a.id) })) });
  }
  if (p === '/admin/api/accounts' && req.method === 'POST') {
    const a = A.createByAdmin(await readJsonBody(req));
    act(`created account ${a.username}`);
    return send(res, 200, { account: A.me(a) });
  }
  let m = /^\/admin\/api\/accounts\/(\d+)(\/[a-z]+)?$/.exec(p);
  if (m) {
    const a = one('SELECT * FROM accounts WHERE id = ?', Number(m[1]));
    if (!a) throw new HttpError(404, 'Account not found');
    const sub = m[2] || '';
    if (sub === '' && req.method === 'GET') {
      const folder = A.absFolder(a);
      const files = [];
      const walk = (d, rel = '') => { try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = path.posix.join(rel, e.name); if (e.isDirectory()) walk(path.join(d, e.name), r); else files.push({ path: r, size: fs.statSync(path.join(d, e.name)).size }); } } catch { /* none */ } };
      walk(folder);
      return send(res, 200, {
        account: { ...A.me(a), banned: !!a.banned, lastSeen: a.last_seen, lastIp: a.last_ip, untisHost: a.untis_host, online: M.online(a.id) },
        sessions: all('SELECT device, platform, version, created, last_used, ip FROM sessions WHERE account_id = ? ORDER BY last_used DESC', a.id),
        sync: A.syncState(a).keys, files,
        convs: all('SELECT c.id, c.kind, c.name, m.role FROM convs c JOIN members m ON m.conv_id = c.id WHERE m.account_id = ?', a.id),
        messages: one('SELECT COUNT(*) AS n FROM messages WHERE sender_id = ?', a.id).n,
      });
    }
    if (sub === '/file' && req.method === 'GET') {
      const f = inside(A.absFolder(a), url.searchParams.get('path'));
      const st = fs.statSync(f);
      if (st.size > 2 * 1024 * 1024) return sendFile(req, res, f, { download: true, cache: 'no-store' });
      const txt = fs.readFileSync(f);
      act(`opened ${a.username}/${url.searchParams.get('path')}`);
      return send(res, 200, { path: url.searchParams.get('path'), size: st.size, text: /\.(json|txt|md|gui)$/i.test(f) ? txt.toString('utf8') : null, base64: /\.(png|jpe?g|gif|webp)$/i.test(f) ? txt.toString('base64') : null });
    }
    if (sub === '' && req.method === 'PATCH') {
      const j = await readJsonBody(req);
      if ('banned' in j) { run('UPDATE accounts SET banned = ? WHERE id = ?', j.banned ? 1 : 0, a.id); if (j.banned) run('DELETE FROM sessions WHERE account_id = ?', a.id); }
      if ('role' in j && ['user', 'moderator'].includes(j.role)) run('UPDATE accounts SET role = ? WHERE id = ?', j.role, a.id);
      if ('name' in j && str(j.name, 60)) run('UPDATE accounts SET name = ? WHERE id = ?', str(j.name, 60), a.id);
      if ('username' in j && /^[a-z0-9_.]{3,24}$/i.test(j.username)) { if (one('SELECT 1 FROM accounts WHERE username = ? AND id != ?', j.username, a.id)) throw new HttpError(409, 'Username taken'); run('UPDATE accounts SET username = ? WHERE id = ?', j.username, a.id); }
      if ('className' in j && str(j.className, 30)) run('UPDATE accounts SET class_name = ? WHERE id = ?', str(j.className, 30), a.id);
      let temp = null;
      if (j.resetPassword) { temp = token(9); run('UPDATE accounts SET pass = ? WHERE id = ?', hashSecret(temp), a.id); run('DELETE FROM sessions WHERE account_id = ?', a.id); }
      if (j.resetUntis) run("UPDATE accounts SET untis_key = '' WHERE id = ?", a.id);
      const now = one('SELECT * FROM accounts WHERE id = ?', a.id);
      A.writeProfile(now);
      act(`changed account ${a.username}`, Object.keys(j).join(', '));
      return send(res, 200, { ok: true, tempPassword: temp });
    }
    if (sub === '/logout' && req.method === 'POST') { run('DELETE FROM sessions WHERE account_id = ?', a.id); act(`signed out ${a.username} everywhere`); return send(res, 200, { ok: true }); }
    if (sub === '' && req.method === 'DELETE') { A.deleteAccount(a); act(`deleted account ${a.username}`); return send(res, 200, { ok: true }); }
  }
  // ------------------------------------------------------------ files (data/, builds/, public/, logs/)
  if (p === '/admin/api/fs' && req.method === 'GET') {
    const root = ROOTS[url.searchParams.get('root')] ? url.searchParams.get('root') : 'data';
    const f = inside(ROOTS[root](), url.searchParams.get('path') || '/');
    const st = fs.statSync(f);
    if (st.isDirectory()) {
      const items = fs.readdirSync(f, { withFileTypes: true }).map((e) => { const s2 = fs.statSync(path.join(f, e.name)); return { name: e.name, dir: e.isDirectory(), size: e.isDirectory() ? null : s2.size, modified: s2.mtime.getTime() }; }).sort((x, y) => (y.dir - x.dir) || x.name.localeCompare(y.name));
      return send(res, 200, { root, path: url.searchParams.get('path') || '/', items });
    }
    if (url.searchParams.get('download')) return sendFile(req, res, f, { download: true, cache: 'no-store' });
    return send(res, 200, { root, path: url.searchParams.get('path'), size: st.size, text: st.size < 2 * 1024 * 1024 && /\.(json|txt|md|gui|log|csv)$/i.test(f) ? fs.readFileSync(f, 'utf8') : null });
  }
  if (p === '/admin/api/fs' && req.method === 'PUT') {
    const root = ROOTS[url.searchParams.get('root')] ? url.searchParams.get('root') : 'data';
    const f = inside(ROOTS[root](), url.searchParams.get('path'));
    if (!/\.(json|txt|md|gui)$/i.test(f)) throw new HttpError(400, 'Only text files can be edited here');
    const j = await readJsonBody(req, 8 * 1024 * 1024);
    if (/\.json$|\.gui$/i.test(f)) { try { JSON.parse(j.text); } catch { throw new HttpError(400, 'That is not valid JSON'); } }
    fs.writeFileSync(f, String(j.text));
    act(`edited ${root}${url.searchParams.get('path')}`);
    return send(res, 200, { ok: true });
  }
  if (p === '/admin/api/fs' && req.method === 'DELETE') {
    const root = ROOTS[url.searchParams.get('root')] ? url.searchParams.get('root') : 'data';
    const f = inside(ROOTS[root](), url.searchParams.get('path'));
    if (f === ROOTS[root]()) throw new HttpError(400, 'Not the whole folder');
    fs.rmSync(f, { recursive: true, force: true });
    act(`deleted ${root}${url.searchParams.get('path')}`);
    return send(res, 200, { ok: true });
  }
  // ------------------------------------------------------------ builds / updates
  if (p === '/admin/api/builds' && req.method === 'GET') return send(res, 200, { android: U.builds('android'), windows: U.builds('windows'), ios: U.builds('ios'), minVersion: config.get().minVersion });
  m = /^\/admin\/api\/builds\/(android|windows|ios)$/.exec(p);
  if (m && req.method === 'PUT') {
    const name = safeName(url.searchParams.get('name'), '');
    const ext = U.PLATFORMS[m[1]].ext;
    if (!name.toLowerCase().endsWith(ext) || !U.versionOf(name)) throw new HttpError(400, `Name it like ${{ android: 'Lessn-5.0.0.apk', windows: 'Lessn-Setup-5.0.0.exe', ios: 'Lessn-5.0.0.ipa' }[m[1]]} (with the version number)`);
    const body = await readBody(req, 400 * 1024 * 1024);
    if (body.length < 1024) throw new HttpError(400, 'That file is too small to be an app');
    if ((m[1] === 'android' || m[1] === 'ios') && body.subarray(0, 2).toString() !== 'PK') throw new HttpError(400, m[1] === 'ios' ? 'That is not an IPA file' : 'That is not an APK file');
    if (m[1] === 'windows' && body.subarray(0, 2).toString() !== 'MZ') throw new HttpError(400, 'That is not a Windows .exe file');
    fs.writeFileSync(path.join(U.PLATFORMS[m[1]].dir(), name), body);
    const v = U.versionOf(name);
    U.setRelease(m[1], v, { notes: str(url.searchParams.get('notes'), 4000), required: url.searchParams.get('required') === '1' });
    act(`published ${m[1]} ${v} (${Math.round(body.length / 1e6)} MB)`);
    return send(res, 200, { builds: U.builds(m[1]) });
  }
  if (m && req.method === 'PATCH') {
    const j = await readJsonBody(req);
    U.setRelease(m[1], str(j.version, 20), { notes: j.notes, required: j.required });
    act(`changed ${m[1]} ${j.version} notes/required`);
    return send(res, 200, { builds: U.builds(m[1]) });
  }
  if (m && req.method === 'DELETE') {
    const f = String(url.searchParams.get('file') || '');
    if (!U.builds(m[1]).some((b) => b.file === f)) throw new HttpError(404, 'Build not found');
    fs.rmSync(path.join(U.PLATFORMS[m[1]].dir(), f), { force: true });
    act(`deleted build ${m[1]}/${f}`);
    return send(res, 200, { builds: U.builds(m[1]) });
  }
  // ------------------------------------------------------------ gallery, reports, messenger
  if (p === '/admin/api/gallery' && req.method === 'GET') return send(res, 200, { items: all('SELECT * FROM gallery ORDER BY created DESC LIMIT 500').map((r) => ({ ...G.itemOut(r), hidden: !!r.hidden, file: r.file })) });
  m = /^\/admin\/api\/gallery\/([\w-]{36})$/.exec(p);
  if (m) {
    const r = one('SELECT * FROM gallery WHERE id = ?', m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    if (req.method === 'PATCH') { const j = await readJsonBody(req); for (const k of ['hidden', 'featured']) if (k in j) run(`UPDATE gallery SET ${k} = ? WHERE id = ?`, j[k] ? 1 : 0, r.id); act(`gallery "${r.name}"`, j); return send(res, 200, { ok: true }); }
    if (req.method === 'DELETE') { G.removeItem(r); act(`deleted gallery item "${r.name}"`); return send(res, 200, { ok: true }); }
  }
  if (p === '/admin/api/reports' && req.method === 'GET') {
    return send(res, 200, { reports: all('SELECT r.*, a.username FROM reports r LEFT JOIN accounts a ON a.id = r.by_id ORDER BY done, created DESC LIMIT 300').map((r) => ({ ...r, message: r.kind === 'message' ? one('SELECT m.id, m.text, m.kind, m.deleted, a.username FROM messages m LEFT JOIN accounts a ON a.id = m.sender_id WHERE m.id = ?', Number(r.target)) : null })) });
  }
  m = /^\/admin\/api\/reports\/(\d+)$/.exec(p);
  if (m && req.method === 'PATCH') { run('UPDATE reports SET done = 1 WHERE id = ?', Number(m[1])); return send(res, 200, { ok: true }); }
  if (p === '/admin/api/convs' && req.method === 'GET') {
    return send(res, 200, { convs: all('SELECT c.*, (SELECT COUNT(*) FROM members WHERE conv_id = c.id) AS members, (SELECT COUNT(*) FROM messages WHERE conv_id = c.id) AS messages FROM convs c ORDER BY updated DESC LIMIT 300') });
  }
  m = /^\/admin\/api\/messages\/(\d+)$/.exec(p);
  if (m && req.method === 'DELETE') { run("UPDATE messages SET deleted = 1, text = '', file = NULL WHERE id = ?", Number(m[1])); act(`deleted message ${m[1]}`); return send(res, 200, { ok: true }); }
  // ------------------------------------------------------------ logs
  if (p === '/admin/api/logs' && req.method === 'GET') {
    const lvl = str(url.searchParams.get('level'), 10); const q = str(url.searchParams.get('q'), 80).toLowerCase();
    const lines = L.recent.filter((x) => (!lvl || x.level === lvl) && (!q || x.msg.toLowerCase().includes(q))).slice(-800);
    let files = []; try { files = fs.readdirSync(P.logs).filter((f) => f.endsWith('.log')).sort().reverse(); } catch { /* none */ }
    return send(res, 200, { lines, files });
  }
  throw new HttpError(404, 'Not found');
}

module.exports = { route, readJson };
