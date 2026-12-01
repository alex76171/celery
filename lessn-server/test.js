// Self-test: two classmates and someone from another class (login check off, temporary database).
const assert = require('node:assert');
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lessn-class-'));
process.env.LESSN_VERIFY = 'off';
const { server } = require('./server.js');
server.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, { method = 'GET', body, token } = {}) => {
    const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, j: await r.json() };
  };
  const join = (name, klasseId, klasseName, tok) => call('/api/join', { method: 'POST', body: { server: 'demo.webuntis.com', school: 'gym-muster', schoolName: 'Gymnasium', klasseId, klasseName, token: tok, name } });
  const lena = (await join('Lena', 7, '10a', 'a.b.c')).j;
  const max = (await join('Max', 7, '10a', 'd.e.f')).j;
  const tom = (await join('Tom', 8, '10b', 'g.h.i')).j;
  assert.equal(lena.class.name, '10a'); assert.equal(max.class.members.length, 2);
  const hw = await call('/api/items', { method: 'POST', token: lena.session, body: { kind: 'homework', subject: 'M', text: 'S. 42 Nr. 3-7', due: 20261204 } });
  assert.equal(hw.status, 200);
  const ex = await call('/api/items', { method: 'POST', token: lena.session, body: { kind: 'exam', subject: 'E', title: 'Vocabulary test', due: 20261210, start: 480, end: 525 } });
  const seen = (await call('/api/items', { token: max.session })).j;
  assert.equal(seen.items.length, 2); assert.equal(seen.items[0].by, 'Lena'); assert.equal(seen.items[0].mine, false);
  assert.equal((await call('/api/items', { token: tom.session })).j.items.length, 0, 'other class sees nothing');
  assert.equal((await call(`/api/items/${hw.j.id}`, { method: 'DELETE', token: max.session })).status, 403, 'only the author may delete');
  assert.equal((await call(`/api/items/${ex.j.id}`, { method: 'PATCH', token: lena.session, body: { title: 'Vocab test unit 3' } })).j.title, 'Vocab test unit 3');
  assert.equal((await call(`/api/items/${hw.j.id}`, { method: 'DELETE', token: lena.session })).status, 200);
  const ch = (await call(`/api/items?since=${seen.seq}`, { token: max.session })).j;
  assert.deepEqual(ch.items.map((i) => [i.deleted, i.kind]).sort(), [[false, 'exam'], [true, 'homework']]);
  assert.equal((await call('/api/items', { token: 'nope' })).status, 401);
  assert.equal((await call('/api/items', { method: 'POST', token: max.session, body: { kind: 'x', due: 1 } })).status, 400);
  console.log('all class server tests passed');
  server.close(); process.exit(0);
});
