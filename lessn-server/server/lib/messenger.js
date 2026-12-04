// Lessn messenger: direct chats, groups, an automatic group per class, files/photos/voice, replies, reactions,
// edits, deletes, pins, polls, read receipts, typing, online status, and calls / video calls / meetings
// (the server only relays the WebRTC connection setup; audio and video go directly between the devices).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { P, L, HttpError, ensureDir, str, int, send, readBody, readJsonBody, sendFile, limit, mimeOf } = require('./util');
const { one, all, run, tx } = require('./db');
const config = require('./config');
const A = require('./accounts');

// ------------------------------------------------------------ live events (Server-Sent Events)
const streams = new Map(); // account id -> Set(res)
function push(accountId, ev) {
  const set = streams.get(accountId);
  if (!set) return;
  const data = `data: ${JSON.stringify(ev)}\n\n`;
  for (const res of set) { try { res.write(data); } catch { /* closed */ } }
}
// the phone's background connection (for notifications) does not count as "online"
const foreground = (id) => [...(streams.get(id) || [])].some((r) => !r.lessnBg);
const online = (id) => foreground(id);
/** STUN/TURN servers for calls. With a TURN secret (coturn "use-auth-secret") every user gets credentials valid for a day. */
function iceFor(acc) {
  const c = config.get();
  const list = [...(c.iceServers || [])];
  const tu = c.turn;
  if (tu?.urls && tu.secret) {
    const username = `${Math.floor(Date.now() / 1000) + 86400}:${acc.id}`;
    list.push({ urls: tu.urls, username, credential: crypto.createHmac('sha1', tu.secret).update(username).digest('base64') });
  } else if (tu?.urls && tu.username) list.push({ urls: tu.urls, username: tu.username, credential: tu.credential });
  return list;
}
function pushConv(convId, ev, exceptId) { for (const m of all('SELECT account_id FROM members WHERE conv_id = ?', convId)) if (m.account_id !== exceptId) push(m.account_id, ev); }
function events(req, res, acc, url) {
  // who is listening: the app tells its device id, kind (pc / phone / web) and name (for the phone ↔ PC link)
  res.lessnDev = str(url?.searchParams.get('dev'), 40).replace(/[^\w-]/g, '') || crypto.randomBytes(6).toString('hex');
  res.lessnRole = ['pc', 'phone', 'web'].includes(url?.searchParams.get('role')) ? url.searchParams.get('role') : 'web';
  res.lessnName = str(url?.searchParams.get('name'), 60) || res.lessnRole;
  res.lessnSince = Date.now();
  res.lessnBg = url?.searchParams.get('bg') === '1';
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'Access-Control-Allow-Origin': '*' });
  res.write(`retry: 3000\ndata: ${JSON.stringify({ type: 'hello', me: acc.id, iceServers: iceFor(acc), motd: config.get().motd })}\n\n`);
  const wasOnline = foreground(acc.id);
  if (!streams.has(acc.id)) streams.set(acc.id, new Set());
  streams.get(acc.id).add(res);
  if (!wasOnline && !res.lessnBg) presence(acc, true);
  const ka = setInterval(() => { try { res.write(': keep-alive\n\n'); } catch { /* closed */ } }, 25000);
  req.on('close', () => {
    clearInterval(ka);
    const set = streams.get(acc.id);
    set?.delete(res);
    if (set && !set.size) streams.delete(acc.id);
    if (!res.lessnBg && !foreground(acc.id)) { presence(acc, false); leaveAllCalls(acc.id); }
  });
}
function presence(acc, on) {
  const ids = new Set(all('SELECT DISTINCT m2.account_id AS id FROM members m1 JOIN members m2 ON m1.conv_id = m2.conv_id WHERE m1.account_id = ?', acc.id).map((r) => r.id));
  ids.delete(acc.id);
  for (const id of ids) push(id, { type: 'presence', user: acc.id, online: on });
}
/** Sends an event to every connected app (admin announcements). */
function broadcast(ev) { for (const id of streams.keys()) push(id, ev); }

// ------------------------------------------------------------ conversations
const isMember = (convId, accId) => one('SELECT * FROM members WHERE conv_id = ? AND account_id = ?', convId, accId);
function mustMember(convId, accId) { const m = isMember(convId, accId); if (!m) throw new HttpError(404, 'Chat not found'); return m; }
function convOut(c, accId) {
  const mem = all('SELECT a.id, a.username, a.name, a.color, a.status, a.last_seen, m.role FROM members m JOIN accounts a ON a.id = m.account_id WHERE m.conv_id = ? ORDER BY a.name', c.id);
  const mine = mem.length ? one('SELECT * FROM members WHERE conv_id = ? AND account_id = ?', c.id, accId) : null;
  const last = one('SELECT * FROM messages WHERE conv_id = ? ORDER BY id DESC LIMIT 1', c.id);
  const unread = mine ? one('SELECT COUNT(*) AS n FROM messages WHERE conv_id = ? AND id > ? AND (sender_id IS NULL OR sender_id != ?) AND deleted = 0', c.id, mine.last_read, accId).n : 0;
  const other = c.kind === 'dm' ? mem.find((m) => m.id !== accId) : null;
  return {
    id: c.id, kind: c.kind, name: c.kind === 'dm' ? (other?.name || 'Chat') : c.name, description: c.description, color: c.kind === 'dm' ? other?.color : c.color,
    members: mem.map((m) => ({ id: m.id, username: m.username, name: m.name, color: m.color, status: m.status, role: m.role, online: online(m.id) })),
    me: mine ? { role: mine.role, muted: !!mine.muted, pinned: !!mine.pinned, archived: !!mine.archived, lastRead: mine.last_read } : null,
    last: last ? msgOut(last) : null, unread, updated: c.updated, call: calls.get(c.id) ? callOut(calls.get(c.id)) : null,
  };
}
function msgOut(m) {
  const sender = m.sender_id ? one('SELECT id, username, name, color FROM accounts WHERE id = ?', m.sender_id) : null;
  return {
    id: m.id, conv: m.conv_id, kind: m.kind, text: m.deleted ? '' : m.text, file: m.deleted || !m.file ? null : JSON.parse(m.file), replyTo: m.reply_to,
    reactions: JSON.parse(m.reactions || '{}'), meta: m.deleted ? {} : JSON.parse(m.meta || '{}'), pinned: !!m.pinned, edited: !!m.edited, deleted: !!m.deleted, created: m.created,
    from: sender ? { id: sender.id, username: sender.username, name: sender.name, color: sender.color } : null,
  };
}
function addMessage(convId, senderId, o) {
  const now = Date.now();
  const r = run('INSERT INTO messages (conv_id, sender_id, kind, text, file, reply_to, meta, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    convId, senderId, o.kind || 'text', o.text || '', o.file ? JSON.stringify(o.file) : null, o.replyTo || null, JSON.stringify(o.meta || {}), now);
  run('UPDATE convs SET updated = ? WHERE id = ?', now, convId);
  // archived chats come back to the list when a new message arrives
  if (senderId) run('UPDATE members SET archived = 0 WHERE conv_id = ? AND account_id != ? AND archived = 1', convId, senderId);
  const m = msgOut(one('SELECT * FROM messages WHERE id = ?', Number(r.lastInsertRowid)));
  if (senderId) run('UPDATE members SET last_read = ? WHERE conv_id = ? AND account_id = ?', m.id, convId, senderId);
  // every member gets the chat's name (for notifications) and whether they muted it
  const c = one('SELECT kind, name FROM convs WHERE id = ?', convId);
  const delivered = [];
  for (const mem of all('SELECT account_id, muted FROM members WHERE conv_id = ?', convId)) {
    push(mem.account_id, { type: 'msg', message: m, convKind: c?.kind, convName: c?.kind === 'dm' ? '' : c?.name || '', muted: !!mem.muted });
    // reached a device of that person right now: "delivered" (two grey ticks)
    if (mem.account_id !== senderId && streams.has(mem.account_id)) delivered.push(mem.account_id);
  }
  for (const id of delivered) {
    run('UPDATE members SET last_delivered = ? WHERE conv_id = ? AND account_id = ? AND last_delivered < ?', m.id, convId, id, m.id);
    pushConv(convId, { type: 'delivered', conv: convId, user: id, upto: m.id }, id);
  }
  return m;
}
const system = (convId, text, meta) => addMessage(convId, null, { kind: 'system', text, meta });

/** Every class gets a group chat; students join it automatically. */
function ensureClassConv(acc) {
  if (!acc.class_name || acc.class_name === 'no-class') return;
  const key = `${acc.school_no}/${acc.class_name}`;
  let c = one('SELECT * FROM convs WHERE class_key = ?', key);
  if (!c) {
    const id = crypto.randomUUID();
    run('INSERT INTO convs (id, kind, name, description, class_key, created, updated) VALUES (?, \'class\', ?, ?, ?, ?, ?)', id, `${acc.class_name}`, acc.school_name || '', key, Date.now(), Date.now());
    c = one('SELECT * FROM convs WHERE id = ?', id);
  }
  if (!isMember(c.id, acc.id)) {
    // left an old class: leave its class chat
    for (const old of all("SELECT c.id FROM convs c JOIN members m ON m.conv_id = c.id WHERE c.kind = 'class' AND m.account_id = ? AND c.id != ?", acc.id, c.id)) run('DELETE FROM members WHERE conv_id = ? AND account_id = ?', old.id, acc.id);
    run('INSERT INTO members (conv_id, account_id, role, joined) VALUES (?, ?, \'member\', ?)', c.id, acc.id, Date.now());
    system(c.id, `${acc.name} joined`, { event: 'join', user: acc.id });
  }
}
A.hooks.onAccount.push((acc) => { try { if (config.get().features.messenger) ensureClassConv(acc); } catch (e) { L.error('messenger', e.message); } });

// ------------------------------------------------------------ files (stored in the uploader's folder: data/…/<student>/files/)
async function upload(req, res, acc) {
  const max = (config.get().limits.uploadMb || 25) * 1024 * 1024;
  limit(`up:${acc.id}`, 60, 3600000);
  const body = await readBody(req, max);
  const name = str(decodeURIComponent(String(req.headers['x-name'] || 'file')), 120).replace(/[\\/:*?"<>|]/g, '_') || 'file';
  const id = crypto.randomUUID();
  const rel = path.join(acc.folder, 'files', `${id}${path.extname(name).slice(0, 10)}`);
  ensureDir(path.dirname(path.join(P.root, rel)));
  fs.writeFileSync(path.join(P.root, rel), body);
  const mime = String(req.headers['content-type'] || '').split(';')[0] || mimeOf(name);
  run('INSERT INTO files (id, owner_id, name, mime, size, path, created) VALUES (?, ?, ?, ?, ?, ?, ?)', id, acc.id, name, mime, body.length, rel.split(path.sep).join('/'), Date.now());
  return send(res, 200, { id, name, mime, size: body.length });
}
function download(req, res, acc, id) {
  const f = one('SELECT * FROM files WHERE id = ?', id);
  if (!f) throw new HttpError(404, 'File not found');
  // allowed: the owner, or anyone in a chat where the file was sent, or anyone if it is a profile/design file
  const shared = f.owner_id === acc.id || one("SELECT 1 FROM messages m JOIN members mm ON mm.conv_id = m.conv_id WHERE mm.account_id = ? AND m.file LIKE ? AND m.deleted = 0 LIMIT 1", acc.id, `%"id":"${id}"%`);
  if (!shared) throw new HttpError(403, 'No access to this file');
  return sendFile(req, res, path.join(P.root, f.path), { cache: 'private, max-age=86400', name: f.name });
}

// ------------------------------------------------------------ calls (WebRTC signaling; media goes peer to peer)
const calls = new Map(); // conv id -> { id, conv, video, by, started, people: Map(accountId -> joinedAt) }
const callOut = (c) => ({ id: c.id, video: c.video, by: c.by, started: c.started, people: [...c.people.keys()] });
function endCall(c) {
  calls.delete(c.conv);
  const mins = Math.max(1, Math.round((Date.now() - c.started) / 60000));
  addMessage(c.conv, c.by, { kind: 'call', text: '', meta: { video: c.video, minutes: c.everJoined > 1 ? mins : 0, missed: c.everJoined <= 1 } });
  pushConv(c.conv, { type: 'call-end', conv: c.conv, call: c.id });
}
function leaveCall(accId, c) {
  if (!c.people.delete(accId)) return;
  pushConv(c.conv, { type: 'call-leave', conv: c.conv, call: c.id, user: accId });
  if (!c.people.size) endCall(c);
}
function leaveAllCalls(accId) { for (const c of [...calls.values()]) leaveCall(accId, c); }
async function callRoute(req, res, acc, convId) {
  if (!config.get().features.calls) throw new HttpError(403, 'Calls are turned off on this server.');
  mustMember(convId, acc.id);
  const j = await readJsonBody(req, 128 * 1024);
  let c = calls.get(convId);
  switch (j.action) {
    case 'start': {
      if (!c) {
        c = { id: crypto.randomUUID(), conv: convId, video: !!j.video, by: acc.id, started: Date.now(), people: new Map(), everJoined: 0 };
        calls.set(convId, c);
        pushConv(convId, { type: 'call-ring', conv: convId, call: c.id, video: c.video, from: { id: acc.id, name: acc.name } }, acc.id);
        L.info('call', `${acc.username} started a ${c.video ? 'video ' : ''}call in ${convId}`);
      }
    } // falls through: the caller joins right away
    // eslint-disable-next-line no-fallthrough
    case 'join': {
      if (!c) throw new HttpError(404, 'The call has ended');
      const others = [...c.people.keys()];
      c.people.set(acc.id, Date.now());
      c.everJoined += 1;
      pushConv(convId, { type: 'call-join', conv: convId, call: c.id, user: acc.id, name: acc.name }, acc.id);
      return send(res, 200, { call: callOut(c), others, iceServers: iceFor(acc) });
    }
    case 'leave': if (c) leaveCall(acc.id, c); return send(res, 200, { ok: true });
    case 'decline': if (c) push(c.by, { type: 'call-decline', conv: convId, call: c.id, user: acc.id, name: acc.name }); return send(res, 200, { ok: true });
    case 'signal': {
      if (!c || !c.people.has(acc.id) || !c.people.has(Number(j.to))) throw new HttpError(409, 'Not in this call');
      push(Number(j.to), { type: 'call-signal', conv: convId, call: c.id, from: acc.id, data: j.data });
      return send(res, 200, { ok: true });
    }
    case 'state': pushConv(convId, { type: 'call-state', conv: convId, user: acc.id, state: { muted: !!j.muted, camera: !!j.camera, screen: !!j.screen, hand: !!j.hand } }, acc.id); return send(res, 200, { ok: true });
    default: throw new HttpError(400, 'Unknown call action');
  }
}

// ------------------------------------------------------------ phone ↔ PC through the server (devices of the same Lessn account)
// When Wi-Fi and the direct link don't work, the phone sends its request here; the server hands it to the PC over the
// PC's live connection and returns the PC's answer (and the other way round for the phone's shared folder).
const linkWait = new Map(); // call id -> { res, acc, timer }
function linkDevices(acc) {
  const out = [];
  for (const r of streams.get(acc.id) || []) if (!r.lessnBg && !out.some((d) => d.id === r.lessnDev)) out.push({ id: r.lessnDev, role: r.lessnRole, name: r.lessnName, since: r.lessnSince });
  return out;
}
async function linkRoute(req, res, url, acc) {
  const p = url.pathname;
  if (p === '/api/link/devices' && req.method === 'GET') return send(res, 200, { devices: linkDevices(acc) });
  if (p === '/api/link/call' && req.method === 'POST') {
    limit(`link:${acc.id}`, 600, 60000, 'Too many requests between your devices.');
    const j = await readJsonBody(req, 40 * 1024 * 1024);
    const target = [...(streams.get(acc.id) || [])].find((r) => r.lessnDev === String(j.to || ''));
    if (!target) throw new HttpError(404, 'That device is not online. Open Lessn on it (on the PC it can stay in the tray).');
    const id = crypto.randomUUID();
    const timeout = Math.min(Math.max(Number(j.timeout) || 60000, 5000), 300000);
    const timer = setTimeout(() => { linkWait.delete(id); send(res, 504, { error: 'The other device did not answer in time.' }); }, timeout);
    linkWait.set(id, { res, acc: acc.id, timer });
    res.on('close', () => { if (!res.writableEnded) { clearTimeout(timer); linkWait.delete(id); } }); // the asking app gave up
    try { target.write(`data: ${JSON.stringify({ type: 'link-call', id, from: str(j.from, 40), payload: j.payload })}\n\n`); } catch { clearTimeout(timer); linkWait.delete(id); throw new HttpError(502, 'Could not reach the other device.'); }
    return undefined;
  }
  if (p === '/api/link/reply' && req.method === 'POST') {
    const j = await readJsonBody(req, 40 * 1024 * 1024);
    const w = linkWait.get(String(j.id || ''));
    if (!w || w.acc !== acc.id) throw new HttpError(410, 'Request expired');
    linkWait.delete(String(j.id)); clearTimeout(w.timer);
    send(w.res, 200, { result: j.result ?? null });
    return send(res, 200, { ok: true });
  }
  throw new HttpError(404, 'Not found');
}

// ------------------------------------------------------------ routes
async function route(req, res, url) {
  if (!config.get().features.messenger) throw new HttpError(403, 'The messenger is turned off on this server.');
  const acc = A.authFrom(req, url);
  const p = url.pathname;
  if (p === '/api/events') return events(req, res, acc, url);
  if (p.startsWith('/api/link/')) return linkRoute(req, res, url, acc);
  if (p === '/api/files' && req.method === 'POST') return upload(req, res, acc);
  let m = /^\/api\/files\/([\w-]{36})$/.exec(p);
  if (m) return download(req, res, acc, m[1]);

  if (p === '/api/calls' && req.method === 'GET') {
    // call history (like the phone app): newest first
    const rows = all("SELECT m.* FROM messages m JOIN members mb ON mb.conv_id = m.conv_id AND mb.account_id = ? WHERE m.kind = 'call' ORDER BY m.id DESC LIMIT 80", acc.id);
    const convCache = new Map();
    const convName = (id) => { if (!convCache.has(id)) { const c = one('SELECT * FROM convs WHERE id = ?', id); convCache.set(id, c ? convOut(c, acc.id) : null); } return convCache.get(id); };
    return send(res, 200, { calls: rows.map((r) => { const m = msgOut(r); const c = convName(r.conv_id); return { id: m.id, conv: m.conv, name: c?.name || '', color: c?.color || '', kind: c?.kind || 'dm', video: !!m.meta.video, missed: !!m.meta.missed, minutes: m.meta.minutes || 0, created: m.created, outgoing: m.from?.id === acc.id, from: m.from }; }) });
  }
  if (p === '/api/convs' && req.method === 'GET') {
    const rows = all('SELECT c.* FROM convs c JOIN members m ON m.conv_id = c.id WHERE m.account_id = ? ORDER BY m.pinned DESC, c.updated DESC', acc.id);
    return send(res, 200, { convs: rows.map((c) => convOut(c, acc.id)), me: acc.id });
  }
  if (p === '/api/convs' && req.method === 'POST') {
    limit(`conv:${acc.id}`, 30, 3600000);
    const j = await readJsonBody(req);
    if (j.kind === 'dm') {
      const other = one('SELECT * FROM accounts WHERE (username = ? OR id = ?) AND banned = 0', String(j.with || ''), Number(j.with) || -1);
      if (!other || other.id === acc.id) throw new HttpError(404, 'User not found');
      const key = [acc.id, other.id].sort((a, b) => a - b).join(':');
      let c = one('SELECT * FROM convs WHERE dm_key = ?', key);
      if (!c) {
        const id = crypto.randomUUID();
        tx(() => {
          run('INSERT INTO convs (id, kind, dm_key, created_by, created, updated) VALUES (?, \'dm\', ?, ?, ?, ?)', id, key, acc.id, Date.now(), Date.now());
          for (const u of [acc.id, other.id]) run('INSERT INTO members (conv_id, account_id, role, joined) VALUES (?, ?, \'member\', ?)', id, u, Date.now());
        });
        c = one('SELECT * FROM convs WHERE id = ?', id);
      }
      return send(res, 200, { conv: convOut(c, acc.id) });
    }
    if (j.kind === 'group') {
      const name = str(j.name, 60);
      if (!name) throw new HttpError(400, 'Give the group a name');
      const users = (Array.isArray(j.members) ? j.members : []).slice(0, config.get().limits.groupSize || 256).map((u) => one('SELECT id FROM accounts WHERE (username = ? OR id = ?) AND banned = 0', String(u), Number(u) || -1)).filter(Boolean);
      const id = crypto.randomUUID();
      tx(() => {
        run('INSERT INTO convs (id, kind, name, description, color, created_by, created, updated) VALUES (?, \'group\', ?, ?, ?, ?, ?, ?)', id, name, str(j.description, 200), /^#[0-9a-f]{6}$/i.test(j.color) ? j.color : '', acc.id, Date.now(), Date.now());
        run('INSERT INTO members (conv_id, account_id, role, joined) VALUES (?, ?, \'owner\', ?)', id, acc.id, Date.now());
        for (const u of users) if (u.id !== acc.id) run('INSERT OR IGNORE INTO members (conv_id, account_id, role, joined) VALUES (?, ?, \'member\', ?)', id, u.id, Date.now());
      });
      system(id, `${acc.name} created the group "${name}"`, { event: 'create' });
      const c = one('SELECT * FROM convs WHERE id = ?', id);
      pushConv(id, { type: 'conv', conv: id });
      return send(res, 200, { conv: convOut(c, acc.id) });
    }
    throw new HttpError(400, 'kind must be dm or group');
  }
  m = /^\/api\/convs\/([\w-]{36})(\/[a-z]+)?$/.exec(p);
  if (m) {
    const convId = m[1]; const sub = m[2] || '';
    const mem = mustMember(convId, acc.id);
    const conv = one('SELECT * FROM convs WHERE id = ?', convId);
    if (sub === '' && req.method === 'GET') return send(res, 200, { conv: convOut(conv, acc.id) });
    if (sub === '/call' && req.method === 'POST') return callRoute(req, res, acc, convId);
    if (sub === '/messages' && req.method === 'GET') {
      const before = int(url.searchParams.get('before'), 1, 1e15) || 1e15;
      // no "after" means the newest page (int(null) would be 0 and return the oldest messages)
      const after = url.searchParams.has('after') ? int(url.searchParams.get('after'), 0, 1e15) : null;
      const q = str(url.searchParams.get('q'), 80);
      const rows = after != null ? all('SELECT * FROM messages WHERE conv_id = ? AND id > ? ORDER BY id LIMIT 200', convId, after)
        : q ? all("SELECT * FROM messages WHERE conv_id = ? AND deleted = 0 AND text LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 50", convId, `%${q.replace(/[\\%_]/g, '\\$&')}%`)
          : all('SELECT * FROM messages WHERE conv_id = ? AND id < ? ORDER BY id DESC LIMIT 60', convId, before).reverse();
      // fetching the newest messages counts as "delivered" for them
      const newest = rows.length ? rows[rows.length - 1].id : 0;
      const mine2 = one('SELECT last_delivered FROM members WHERE conv_id = ? AND account_id = ?', convId, acc.id);
      if (newest && mine2 && mine2.last_delivered < newest && after == null) {
        run('UPDATE members SET last_delivered = ? WHERE conv_id = ? AND account_id = ?', newest, convId, acc.id);
        pushConv(convId, { type: 'delivered', conv: convId, user: acc.id, upto: newest }, acc.id);
      }
      const reads = all('SELECT account_id, last_read, last_delivered FROM members WHERE conv_id = ?', convId);
      return send(res, 200, { messages: rows.map(msgOut), reads });
    }
    if (sub === '/messages' && req.method === 'POST') {
      limit(`msg:${acc.id}`, config.get().limits.messagesPerMinute || 60, 60000, 'You are sending messages too fast.');
      const j = await readJsonBody(req, 64 * 1024);
      const text = str(j.text, 8000);
      let file = null;
      if (j.file?.id) {
        const f = one('SELECT * FROM files WHERE id = ? AND owner_id = ?', String(j.file.id), acc.id);
        if (!f) throw new HttpError(400, 'Upload the file first');
        file = { id: f.id, name: f.name, mime: f.mime, size: f.size, duration: int(j.file.duration, 0, 36000) || undefined, w: int(j.file.w, 1, 20000) || undefined, h: int(j.file.h, 1, 20000) || undefined };
      }
      let kind = file ? (/^image\//.test(file.mime) ? 'image' : /^audio\//.test(file.mime) && j.voice ? 'voice' : /^video\//.test(file.mime) ? 'video' : 'file') : 'text';
      let meta = {};
      if (j.poll && Array.isArray(j.poll.options)) {
        kind = 'poll';
        meta = { question: str(j.poll.question, 200), options: j.poll.options.slice(0, 10).map((o) => ({ text: str(o, 100), votes: [] })).filter((o) => o.text), multi: !!j.poll.multi };
        if (meta.options.length < 2) throw new HttpError(400, 'A poll needs at least 2 options');
      }
      if (j.forwarded) meta.forwarded = true;
      if (!text && !file && kind !== 'poll') throw new HttpError(400, 'Empty message');
      const replyTo = j.replyTo && one('SELECT id FROM messages WHERE id = ? AND conv_id = ?', Number(j.replyTo), convId) ? Number(j.replyTo) : null;
      return send(res, 200, { message: addMessage(convId, acc.id, { kind, text, file, replyTo, meta }) });
    }
    if (sub === '/read' && req.method === 'POST') {
      const j = await readJsonBody(req);
      const upto = int(j.upto, 0, 1e15) || 0;
      if (upto > mem.last_read) { run('UPDATE members SET last_read = ? WHERE conv_id = ? AND account_id = ?', upto, convId, acc.id); pushConv(convId, { type: 'read', conv: convId, user: acc.id, upto }, acc.id); push(acc.id, { type: 'read-self', conv: convId, upto }); }
      return send(res, 200, { ok: true });
    }
    if (sub === '/typing' && req.method === 'POST') { pushConv(convId, { type: 'typing', conv: convId, user: acc.id, name: acc.name }, acc.id); return send(res, 200, { ok: true }); }
    if (sub === '/settings' && req.method === 'POST') {
      const j = await readJsonBody(req);
      for (const k of ['muted', 'pinned', 'archived']) if (k in j) run(`UPDATE members SET ${k} = ? WHERE conv_id = ? AND account_id = ?`, j[k] ? 1 : 0, convId, acc.id);
      return send(res, 200, { conv: convOut(conv, acc.id) });
    }
    if (sub === '/leave' && req.method === 'POST') {
      if (conv.kind === 'class') throw new HttpError(400, 'You can mute the class chat, but not leave it.');
      run('DELETE FROM members WHERE conv_id = ? AND account_id = ?', convId, acc.id);
      if (conv.kind === 'group') system(convId, `${acc.name} left`, { event: 'leave' });
      if (!one('SELECT 1 FROM members WHERE conv_id = ?', convId)) run('DELETE FROM convs WHERE id = ?', convId);
      else if (mem.role === 'owner' && !one("SELECT 1 FROM members WHERE conv_id = ? AND role IN ('owner','admin')", convId)) run('UPDATE members SET role = \'owner\' WHERE conv_id = ? AND account_id = (SELECT account_id FROM members WHERE conv_id = ? ORDER BY joined LIMIT 1)', convId, convId);
      return send(res, 200, { ok: true });
    }
    if (sub === '' && req.method === 'PATCH') {
      if (conv.kind !== 'group') throw new HttpError(400, 'Only groups can be changed');
      if (!['owner', 'admin'].includes(mem.role)) throw new HttpError(403, 'Only group admins can change the group');
      const j = await readJsonBody(req);
      if ('name' in j && str(j.name, 60)) { run('UPDATE convs SET name = ? WHERE id = ?', str(j.name, 60), convId); system(convId, `${acc.name} renamed the group to "${str(j.name, 60)}"`, { event: 'rename' }); }
      if ('description' in j) run('UPDATE convs SET description = ? WHERE id = ?', str(j.description, 200), convId);
      if ('color' in j && /^#[0-9a-f]{6}$/i.test(j.color)) run('UPDATE convs SET color = ? WHERE id = ?', j.color, convId);
      for (const u of (j.add || []).slice(0, 100)) {
        const a = one('SELECT * FROM accounts WHERE (username = ? OR id = ?) AND banned = 0', String(u), Number(u) || -1);
        if (a && !isMember(convId, a.id)) { run('INSERT INTO members (conv_id, account_id, role, joined) VALUES (?, ?, \'member\', ?)', convId, a.id, Date.now()); system(convId, `${acc.name} added ${a.name}`, { event: 'add' }); }
      }
      for (const u of (j.remove || []).slice(0, 100)) {
        const t = one('SELECT * FROM members WHERE conv_id = ? AND account_id = ?', convId, Number(u));
        if (t && t.role !== 'owner') { const a = one('SELECT name FROM accounts WHERE id = ?', t.account_id); run('DELETE FROM members WHERE conv_id = ? AND account_id = ?', convId, t.account_id); system(convId, `${acc.name} removed ${a?.name || ''}`, { event: 'remove' }); push(t.account_id, { type: 'conv-removed', conv: convId }); }
      }
      for (const [u, role] of Object.entries(j.roles || {})) if (['admin', 'member'].includes(role) && mem.role === 'owner') run('UPDATE members SET role = ? WHERE conv_id = ? AND account_id = ? AND role != \'owner\'', role, convId, Number(u));
      run('UPDATE convs SET updated = ? WHERE id = ?', Date.now(), convId);
      pushConv(convId, { type: 'conv', conv: convId });
      return send(res, 200, { conv: convOut(one('SELECT * FROM convs WHERE id = ?', convId), acc.id) });
    }
  }
  m = /^\/api\/messages\/(\d+)(\/[a-z]+)?$/.exec(p);
  if (m) {
    const msg = one('SELECT * FROM messages WHERE id = ?', Number(m[1]));
    if (!msg) throw new HttpError(404, 'Message not found');
    const mem = mustMember(msg.conv_id, acc.id);
    const sub = m[2] || '';
    if (sub === '/react' && req.method === 'POST') {
      const j = await readJsonBody(req);
      const emoji = str(j.emoji, 16);
      if (!emoji) throw new HttpError(400, 'Pick an emoji');
      const r = JSON.parse(msg.reactions || '{}');
      const list = new Set(r[emoji] || []);
      if (list.has(acc.id)) list.delete(acc.id); else list.add(acc.id);
      if (list.size) r[emoji] = [...list]; else delete r[emoji];
      run('UPDATE messages SET reactions = ? WHERE id = ?', JSON.stringify(r), msg.id);
      const out = msgOut(one('SELECT * FROM messages WHERE id = ?', msg.id));
      pushConv(msg.conv_id, { type: 'msg-update', message: out });
      return send(res, 200, { message: out });
    }
    if (sub === '/vote' && req.method === 'POST') {
      const j = await readJsonBody(req);
      const meta = JSON.parse(msg.meta || '{}');
      if (msg.kind !== 'poll' || !meta.options) throw new HttpError(400, 'Not a poll');
      const i = int(j.option, 0, meta.options.length - 1);
      if (i == null) throw new HttpError(400, 'Unknown option');
      meta.options.forEach((o, k) => { const has = o.votes.includes(acc.id); if (k === i) o.votes = has ? o.votes.filter((x) => x !== acc.id) : [...o.votes, acc.id]; else if (!meta.multi && has) o.votes = o.votes.filter((x) => x !== acc.id); });
      run('UPDATE messages SET meta = ? WHERE id = ?', JSON.stringify(meta), msg.id);
      const out = msgOut(one('SELECT * FROM messages WHERE id = ?', msg.id));
      pushConv(msg.conv_id, { type: 'msg-update', message: out });
      return send(res, 200, { message: out });
    }
    if (sub === '/pin' && req.method === 'POST') {
      run('UPDATE messages SET pinned = 1 - pinned WHERE id = ?', msg.id);
      const out = msgOut(one('SELECT * FROM messages WHERE id = ?', msg.id));
      pushConv(msg.conv_id, { type: 'msg-update', message: out });
      return send(res, 200, { message: out });
    }
    if (sub === '/report' && req.method === 'POST') {
      const j = await readJsonBody(req);
      run('INSERT INTO reports (by_id, kind, target, reason, created) VALUES (?, \'message\', ?, ?, ?)', acc.id, String(msg.id), str(j.reason, 300), Date.now());
      L.warn('report', `${acc.username} reported message ${msg.id}`);
      return send(res, 200, { ok: true });
    }
    const canModerate = msg.sender_id === acc.id || (['owner', 'admin'].includes(mem.role) && req.method === 'DELETE') || acc.role === 'moderator';
    if (!canModerate) throw new HttpError(403, 'Only the sender can change this message');
    if (sub === '' && req.method === 'PATCH') {
      const j = await readJsonBody(req);
      run('UPDATE messages SET text = ?, edited = 1 WHERE id = ? AND deleted = 0', str(j.text, 8000), msg.id);
    } else if (sub === '' && req.method === 'DELETE') run('UPDATE messages SET deleted = 1, text = \'\', file = NULL, reactions = \'{}\' WHERE id = ?', msg.id);
    else throw new HttpError(405, 'Method not allowed');
    const out = msgOut(one('SELECT * FROM messages WHERE id = ?', msg.id));
    pushConv(msg.conv_id, { type: 'msg-update', message: out });
    return send(res, 200, { message: out });
  }
  throw new HttpError(404, 'Not found');
}

module.exports = { route, broadcast, push, online, streams, calls, ensureClassConv };
