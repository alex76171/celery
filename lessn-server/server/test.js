// Self-test of the whole server in a temporary folder:  node server/test.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lessn-root-'));
fs.mkdirSync(path.join(root, 'server', 'config'), { recursive: true });
fs.writeFileSync(path.join(root, 'server', 'config', 'config.json'), JSON.stringify({ verifyUntis: false, minVersion: { android: '4.0.0' } }));
process.env.LESSN_ROOT = root;
process.env.LESSN_LOG_HTTP = '0';
const { server } = require('./server.js');

server.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, tok, headers = {}, raw } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Lessn-Platform': 'android', 'X-Lessn-Version': '5.0.0', ...(tok ? { Authorization: `Bearer ${tok}` } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; }
    return { status: r.status, j, headers: r.headers };
  };
  const ok = (name) => console.log(`  ✓ ${name}`);
  try {
    // folders
    for (const d of ['data', 'builds/android', 'builds/windows', 'public/design/themes', 'public/design/guis', 'server/db', 'server/logs']) assert.ok(fs.existsSync(path.join(root, d)), d);
    ok('folders created');
    const info = (await call('/api/info')).j;
    assert.equal(info.app, 'lessn-server'); ok('info');
    // accounts
    const reg = (username, name, klasse) => call('/api/account/register', { method: 'POST', body: { username, password: 'secret-pass', name, device: 'Test phone', untis: { server: 'demo.webuntis.com', school: 'gym-muster', schoolName: 'Gymnasium Muster', klasseId: 7, klasseName: klasse, token: 'a.b.c' } } });
    const lena = (await reg('lena', 'Lena Weber', '10a')).j; const max = (await reg('max', 'Max Muster', '10a')).j; const tom = (await reg('tom', 'Tom B', '10b')).j;
    assert.ok(lena.session && max.session && tom.session, JSON.stringify(lena));
    assert.ok(fs.existsSync(path.join(root, 'data', 'gym-muster', '10a', 'Lena Weber', 'profile.json'))); ok('register → data/gym-muster/10a/Lena Weber/');
    assert.equal((await reg('lena', 'X', '10a')).status, 409); ok('duplicate username refused');
    assert.equal((await call('/api/account/login', { method: 'POST', body: { username: 'lena', password: 'wrong-pass' } })).status, 401);
    const l2 = (await call('/api/account/login', { method: 'POST', body: { username: 'LENA', password: 'secret-pass', device: 'New phone' } })).j;
    assert.ok(l2.session); ok('login (wrong password refused)');
    // old app version
    assert.equal((await call('/api/account/me', { tok: lena.session, headers: { 'X-Lessn-Version': '3.9.0' } })).status, 426); ok('too old app → 426 update required');
    // sync
    const s1 = (await call('/api/sync', { method: 'POST', tok: lena.session, body: { since: 0, items: { settings: { t: 1000, v: { theme: 'neon' } }, myhw: { t: 1001, v: [{ id: 'h1', text: 'p. 42' }] } } } })).j;
    const s2 = (await call('/api/sync', { method: 'POST', tok: l2.session, body: { since: 0, items: {} } })).j;
    assert.equal(s2.items.settings.v.theme, 'neon'); assert.ok(fs.existsSync(path.join(root, 'data', 'gym-muster', '10a', 'Lena Weber', 'sync', 'myhw.json'))); assert.equal(s1.seq, 2); ok('sync between devices (files in sync/)');
    // class
    const hw = (await call('/api/class/items', { method: 'POST', tok: lena.session, body: { kind: 'homework', subject: 'M', text: 'S. 42', due: 20261204 } })).j;
    const seen = (await call('/api/class/items', { tok: max.session })).j;
    assert.equal(seen.items[0].by, 'Lena Weber'); assert.equal((await call('/api/class/items', { tok: tom.session })).j.items.length, 0);
    assert.equal((await call(`/api/class/items/${hw.id}`, { method: 'DELETE', tok: max.session })).status, 403);
    assert.equal((await call('/api/class', { tok: max.session })).j.members.length, 2); ok('class sharing (other class sees nothing, only author deletes)');
    // messenger
    const ev = []; await new Promise((resolve) => { http.get(`${base}/api/events?t=${max.session}`, (res) => { res.on('data', (c) => { for (const l of String(c).split('\n')) if (l.startsWith('data: ')) ev.push(JSON.parse(l.slice(6))); }); resolve(); }); });
    const convs = (await call('/api/convs', { tok: lena.session })).j.convs;
    assert.equal(convs.find((c) => c.kind === 'class')?.name, '10a'); ok('class group chat made automatically');
    const dm = (await call('/api/convs', { method: 'POST', tok: lena.session, body: { kind: 'dm', with: 'max' } })).j.conv;
    const m1 = (await call(`/api/convs/${dm.id}/messages`, { method: 'POST', tok: lena.session, body: { text: 'Hi Max!' } })).j.message;
    await call(`/api/messages/${m1.id}/react`, { method: 'POST', tok: max.session, body: { emoji: '👍' } });
    const up = await call('/api/files', { method: 'POST', tok: lena.session, raw: Buffer.from('hello file'), headers: { 'Content-Type': 'text/plain', 'X-Name': 'notes.txt' } });
    await call(`/api/convs/${dm.id}/messages`, { method: 'POST', tok: lena.session, body: { text: '', file: { id: up.j.id } } });
    const dl = await fetch(`${base}/api/files/${up.j.id}?t=${max.session}`); assert.equal(await dl.text(), 'hello file');
    assert.equal((await fetch(`${base}/api/files/${up.j.id}?t=${tom.session}`)).status, 403);
    const g = (await call('/api/convs', { method: 'POST', tok: max.session, body: { kind: 'group', name: 'Physik Projekt', members: ['lena'] } })).j.conv;
    const poll = (await call(`/api/convs/${g.id}/messages`, { method: 'POST', tok: max.session, body: { poll: { question: 'When?', options: ['Mon', 'Tue'] } } })).j.message;
    const voted = (await call(`/api/messages/${poll.id}/vote`, { method: 'POST', tok: lena.session, body: { option: 1 } })).j.message;
    assert.deepEqual(voted.meta.options[1].votes.length, 1);
    const msgs = (await call(`/api/convs/${dm.id}/messages`, { tok: max.session })).j.messages;
    assert.equal(msgs[0].reactions['👍'].length, 1); assert.equal(msgs[1].kind, 'file');
    // calls
    const c1 = (await call(`/api/convs/${dm.id}/call`, { method: 'POST', tok: lena.session, body: { action: 'start', video: true } })).j;
    const c2 = (await call(`/api/convs/${dm.id}/call`, { method: 'POST', tok: max.session, body: { action: 'join' } })).j;
    assert.deepEqual(c2.others, [c1.call.by]);
    assert.equal((await call(`/api/convs/${dm.id}/call`, { method: 'POST', tok: max.session, body: { action: 'signal', to: c1.call.by, data: { sdp: 'x' } } })).status, 200);
    await call(`/api/convs/${dm.id}/call`, { method: 'POST', tok: max.session, body: { action: 'leave' } });
    await call(`/api/convs/${dm.id}/call`, { method: 'POST', tok: lena.session, body: { action: 'leave' } });
    await new Promise((r) => setTimeout(r, 200));
    const types = ev.map((e) => e.type);
    assert.ok(types.includes('msg') && types.includes('msg-update') && types.includes('call-ring') && types.includes('call-end'), types.join(','));
    ok('messenger: dm, group, file, reaction, poll, live events, call ring/join/signal/end');
    // gallery
    const pub = (await call('/api/gallery', { method: 'POST', tok: lena.session, body: { kind: 'theme', name: 'Lena Blue', gui: { type: 'lessn-gui', theme: { accent: '#3355ff' } }, preview: { accent: '#3355ff' } } })).j;
    assert.ok(pub.item && fs.existsSync(path.join(root, 'public', 'design', 'themes', `${pub.item.id}.gui`)));
    assert.equal((await call('/api/gallery', { method: 'POST', tok: lena.session, body: { kind: 'gui', name: 'Bad', gui: { type: 'lessn-gui', theme: { x: '<script>alert(1)</script>' } } } })).status, 400);
    assert.ok((await call('/api/gallery')).j.items.length >= 5); ok('gallery publish/list (scripts refused)');
    // long chats: the newest page first, older pages with ?before=
    const longDm = (await call("/api/convs", { method: "POST", tok: tom.session, body: { kind: "dm", with: "lena" } })).j.conv;
    for (let i = 1; i <= 45; i++) await call(`/api/convs/${longDm.id}/messages`, { method: 'POST', tok: tom.session, body: { text: `t${i}` } });
    for (let i = 46; i <= 90; i++) await call(`/api/convs/${longDm.id}/messages`, { method: 'POST', tok: lena.session, body: { text: `t${i}` } });
    const page1 = (await call(`/api/convs/${longDm.id}/messages`, { tok: tom.session })).j.messages;
    assert.equal(page1.length, 60); assert.equal(page1[59].text, 't90', 'newest message comes last'); assert.equal(page1[0].text, 't31');
    const page2 = (await call(`/api/convs/${longDm.id}/messages?before=${page1[0].id}`, { tok: tom.session })).j.messages;
    assert.equal(page2.length, 30); assert.equal(page2[0].text, 't1');
    ok('long chats: newest 60 first, older ones page by page');
    // phone <-> PC through the server (same account)
    const lp = await call('/api/account/login', { method: 'POST', body: { username: 'lena', password: 'secret-pass', device: 'PC' } });
    const pcTok = (lp.j.session) || lena.session;
    await new Promise((resolve) => {
      http.get(`${base}/api/events?t=${pcTok}&dev=pc-1&role=pc&name=Lena%27s%20PC`, (res) => {
        res.on('data', (c) => { for (const l of String(c).split('\n')) if (l.startsWith('data: ')) { const e = JSON.parse(l.slice(6)); if (e.type === 'link-call') call('/api/link/reply', { method: 'POST', tok: pcTok, body: { id: e.id, result: { echo: e.payload.x } } }); } });
        resolve();
      });
    });
    await new Promise((r) => setTimeout(r, 150));
    const devs = (await call('/api/link/devices', { tok: lena.session })).j.devices;
    assert.ok(devs.some((d) => d.id === 'pc-1' && d.role === 'pc'), JSON.stringify(devs));
    assert.equal((await call('/api/link/devices', { tok: max.session })).j.devices.some((d) => d.id === 'pc-1'), false);
    const lc = await call('/api/link/call', { method: 'POST', tok: lena.session, body: { to: 'pc-1', payload: { x: 42 }, timeout: 5000 } });
    assert.equal(lc.j.result.echo, 42, JSON.stringify(lc));
    assert.equal((await call('/api/link/call', { method: 'POST', tok: max.session, body: { to: 'pc-1', payload: {} } })).status, 404);
    ok('device link: same account finds the PC and gets answers, other accounts cannot');
    // updates
    fs.writeFileSync(path.join(root, 'builds', 'android', 'Lessn-5.1.0.apk'), Buffer.concat([Buffer.from('PK'), Buffer.alloc(3000)]));
    const u = (await call('/api/updates?platform=android&version=5.0.0')).j;
    assert.equal(u.latest, '5.1.0'); assert.equal(u.update, true);
    assert.equal((await fetch(`${base}${u.url}`)).status, 200); ok('updates: newest build found and downloadable');
    // admin
    const code = /\n\n(\S+)\n\n/.exec(fs.readFileSync(path.join(root, 'server', 'config', 'ADMIN-CODE.txt'), 'utf8'))[1];
    const adm = (p, o = {}) => fetch(`${base}/admin/api/${p}`, { ...o, headers: { 'X-Admin-Request': '1', 'Content-Type': 'application/json', ...(o.headers || {}) } });
    assert.equal((await adm('overview')).status, 401);
    assert.equal((await adm('login', { method: 'POST', body: JSON.stringify({ code: 'wrong' }) })).status, 401);
    const li = await adm('login', { method: 'POST', body: JSON.stringify({ code }) });
    const cookie = li.headers.get('set-cookie').split(';')[0];
    assert.match(li.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    assert.equal((await fetch(`${base}/admin/api/overview`, { headers: { Cookie: cookie } })).status, 403, 'header required');
    const ov = await (await adm('overview', { headers: { Cookie: cookie } })).json();
    assert.equal(ov.accounts, 3);
    const accs = await (await adm('accounts?q=lena', { headers: { Cookie: cookie } })).json();
    const det = await (await adm(`accounts/${accs.accounts[0].id}`, { headers: { Cookie: cookie } })).json();
    assert.ok(det.files.some((f) => f.path === 'sync/myhw.json'));
    const fsl = await (await adm('fs?root=data&path=/gym-muster/', { headers: { Cookie: cookie } })).json();
    assert.deepEqual(fsl.items.map((x) => x.name).sort(), ['10a', '10b']);
    await adm('config', { method: 'PUT', headers: { Cookie: cookie }, body: JSON.stringify({ features: { gallery: false } }) });
    assert.equal((await call('/api/gallery')).status, 403);
    ok('admin: code login, secure cookie, header check, overview, accounts, data browser, settings');
    console.log('\nall server tests passed');
  } catch (e) { console.error('\nTEST FAILED:', e); process.exitCode = 1; }
  server.close(); setTimeout(() => process.exit(), 100);
});
