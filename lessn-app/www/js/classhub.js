// Class sharing: homework and tests that classmates add show up for everyone in the class, with who added them.
// Talks to a Lessn class server (lessn-server/), which keeps one database sorted by school -> class.
// Joining uses a short-lived WebUntis token (never the password); the server checks it with WebUntis.
import { S, t, esc, icon, toast, openSheet, closeSheet, rerenderSheet, uiConfirm, uiPrompt, store, toggle, subjLabel, toUntisDate } from './core.js';

/** Built-in server address (empty: each user enters one; set it here when your class server is online). */
export const DEFAULT_CLASS_SERVER = '';
const CONF = 'lessn:classhub';      // device-only: session for this device
const CACHE = 'lessn:classItems';   // device-only: { seq, items: { id: item } }
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
export const classConf = () => read(CONF, null);
export const inClass = () => !!classConf()?.session;
const cache = () => read(CACHE, { seq: 0, items: {} });
const H = { busy: false, error: '', syncing: false, lastSync: 0 };

async function call(path, { method = 'GET', body, conf = classConf() } = {}) {
  const base = String(conf?.server || '').replace(/\/+$/, '');
  if (!base) throw new Error(t('Enter the address of your class server first.'));
  let r;
  try {
    r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(conf?.session ? { Authorization: `Bearer ${conf.session}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error(t('Class server not reachable. Check the address and your internet.')); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && conf?.session) { write(CONF, { ...conf, session: '' }); throw new Error(t('Your class login expired. Join your class again.')); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// ------------------------------------------------------------ join / leave
async function classOfUser() {
  const api = S.api;
  if (!api.sessionId) await api.login();
  let id = api.klasseId || S.account?.klasseId;
  let list = [];
  try { list = await api.elements('classes'); } catch { /* teachers only */ }
  if (!id || id < 0) {
    // no class in the login (some schools): let the student pick it
    if (!list.length) throw new Error(t('WebUntis did not tell your class.'));
    id = await pickClass(list);
    if (!id) return null;
  }
  const k = list.find((x) => x.id === id);
  return { id, name: k?.name || S.account?.element?.label || String(id) };
}
function pickClass(list) {
  return new Promise((resolve) => {
    H.pick = (v) => { H.pick = null; resolve(v); };
    openSheet(() => `<h2 class="sheet-title">${icon('users')}${esc(t('Which class are you in?'))}</h2>
      <div class="card">${list.slice(0, 200).map((k) => `<button class="row" data-act="cls-pick" data-id="${k.id}"><span class="row-text"><b>${esc(k.name)}</b><small>${esc(k.long || '')}</small></span></button>`).join('')}</div>`, { onClose: () => H.pick?.(null) });
  });
}
export async function joinClass() {
  const server = normServer(document.getElementById('cls-server')?.value || classConf()?.server || S.settings.classServer || DEFAULT_CLASS_SERVER || '');
  if (!/^https?:\/\/[^\s]+$/.test(server)) { toast(t('Enter the address of your class server first.'), 'err'); return; }
  H.busy = true; H.error = ''; rerenderSheet();
  try {
    await checkServer(server);
    const k = await classOfUser();
    if (!k) { H.busy = false; openClassSheet(); return; }
    const token = await S.api.getToken();
    if (!token) throw new Error(t('WebUntis did not give a login token. Try again later.'));
    const a = S.account;
    const host = String(a.server).replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const j = await call('/api/join', { method: 'POST', conf: { server }, body: { server: host, school: a.school, schoolName: a.schoolName, klasseId: k.id, klasseName: k.name, token, name: a.username } });
    write(CONF, { server, session: j.session, me: j.me, cls: j.class, account: `${a.school}/${a.username}` });
    S.settings.classServer = server; store.saveSettings(S.settings);
    write(CACHE, { seq: 0, items: {} });
    toast(t('You joined {c}', { c: j.class.name }));
    await syncClass(true);
    shareExisting();
  } catch (e) { H.error = e.message; toast(t(e.message), 'err'); }
  H.busy = false;
  openClassSheet();
}
export async function leaveClass() {
  if (!await uiConfirm(t('Leave the class? You will no longer see what classmates add. What you shared stays for them.'), { danger: true, ok: t('Leave') })) return;
  try { await call('/api/leave', { method: 'POST' }); } catch { /* offline: forget it locally anyway */ }
  localStorage.removeItem(CONF); localStorage.removeItem(CACHE);
  closeSheet(true); rerender();
}

// ------------------------------------------------------------ sync
const rerender = () => import('./app.js').then((m) => m.render()).catch(() => {});
/** Fetches what changed in the class since the last time. */
export async function syncClass(quiet = true) {
  const c = classConf();
  if (!c?.session || H.syncing) return;
  // signed in with another account (multi accounts): don't mix classes
  if (S.account && c.account && c.account !== `${S.account.school}/${S.account.username}`) return;
  H.syncing = true;
  try {
    const ca = cache();
    const j = await call(`/api/items?since=${ca.seq || 0}`);
    const fresh = [];
    for (const it of j.items || []) {
      if (it.deleted) delete ca.items[it.id];
      else { if (!ca.items[it.id] && !it.mine && ca.seq) fresh.push(it); ca.items[it.id] = it; }
    }
    ca.seq = j.seq;
    write(CACHE, ca);
    H.lastSync = Date.now();
    if (fresh.length) {
      const f = fresh[0];
      toast(fresh.length === 1 ? t('{name} added {what}', { name: f.by, what: `${subjLabel(f.subject) || ''} ${f.kind === 'exam' ? t('Test') : t('Homework')}`.trim() }) : t('{n} new entries from your class', { n: fresh.length }));
    }
    if (fresh.length || (j.items || []).length) rerender();
    call('/api/class').then((cls) => { const cc = classConf(); if (cc) write(CONF, { ...cc, cls }); }).catch(() => {});
  } catch (e) { if (!quiet) toast(t(e.message), 'err'); } finally { H.syncing = false; }
}
let started = false;
export function startClassSync() {
  if (started) return;
  started = true;
  setTimeout(() => syncClass(), 3000);
  setInterval(() => { if (!document.hidden) syncClass(); }, 5 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - H.lastSync > 60000) syncClass(); });
}

// ------------------------------------------------------------ what classmates added (merged into homework, exams, calendar, AI)
const classItems = () => (inClass() ? Object.values(cache().items) : []);
/** Classmates' homework (own shared items are already in "my homework"). */
export function classHomework() {
  return classItems().filter((x) => x.kind === 'homework' && !x.mine).map((x) => ({
    id: x.id, key: `c${x.id}`, source: 'class', subject: x.subject, text: x.text || x.title, due: x.due, date: toUntisDate(new Date(x.created)), by: x.by, attachments: [], teacher: '', remark: '', completed: false,
  }));
}
export function classExams() {
  return classItems().filter((x) => x.kind === 'exam' && !x.mine).map((x) => ({
    id: `c-${x.id}`, classId: x.id, date: x.due, subject: x.subject, name: x.title || x.text, text: x.title ? x.text : '', start: x.start || 0, end: x.end || 0, type: x.type, by: x.by, fromClass: true,
  }));
}

// ------------------------------------------------------------ sharing my own entries
const autoShare = () => inClass() && S.settings.classAutoShare !== false;
/** Homework/exam -> class server. Returns the server id. */
async function push(kind, o) {
  const body = kind === 'homework'
    ? { kind, subject: o.subject || '', text: o.text, due: o.due }
    : { kind, subject: o.subject || '', title: o.name || o.title || '', text: o.text || '', due: o.date, start: o.start || null, end: o.end || null, type: o.type || '' };
  const j = await call('/api/items', { method: 'POST', body });
  const ca = cache(); ca.items[j.id] = j; write(CACHE, ca);
  return j.id;
}
export async function unshare(cid) {
  if (!cid || !inClass()) return;
  try { await call(`/api/items/${cid}`, { method: 'DELETE' }); const ca = cache(); delete ca.items[cid]; write(CACHE, ca); } catch (e) { toast(t(e.message), 'err'); }
}
/** Shares one of my homework entries (by its local id). */
export async function shareHomework(localId, { quiet = false } = {}) {
  const list = read('lessn:myhw', []);
  const h = list.find((x) => x.id === localId);
  if (!h || h.cid || !inClass()) return;
  try {
    const cid = await push('homework', h);
    write('lessn:myhw', read('lessn:myhw', []).map((x) => (x.id === localId ? { ...x, cid } : x)));
    if (!quiet) toast(t('Shared with {c}', { c: classConf().cls?.name || t('your class') }));
    rerender();
  } catch (e) { if (!quiet) toast(t(e.message), 'err'); }
}
export async function unshareHomework(localId) {
  const h = read('lessn:myhw', []).find((x) => x.id === localId);
  if (!h?.cid) return;
  await unshare(h.cid);
  write('lessn:myhw', read('lessn:myhw', []).map((x) => (x.id === localId ? { ...x, cid: undefined } : x)));
  toast(t('No longer shared'));
  rerender();
}
/** Shares one of my calendar tests/exams (by event id). */
export async function shareEvent(evId, { quiet = false } = {}) {
  const evs = read('lessn:events', []);
  const e = evs.find((x) => x.id === evId);
  if (!e || e.cid || !inClass()) return;
  const hm = (s) => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  try {
    const cid = await push('exam', { subject: e.subject, name: e.title, text: e.notes || '', date: e.date, start: hm(e.start), end: hm(e.end), type: e.type });
    write('lessn:events', read('lessn:events', []).map((x) => (x.id === evId ? { ...x, cid } : x)));
    if (!quiet) toast(t('Shared with {c}', { c: classConf().cls?.name || t('your class') }));
    rerender();
  } catch (e2) { if (!quiet) toast(t(e2.message), 'err'); }
}
/** My shared test was edited: update it for the class too. */
export async function updateSharedEvent(evId) {
  const e = read('lessn:events', []).find((x) => x.id === evId);
  if (!e?.cid || !inClass()) return;
  const hm = (s) => { const m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  try {
    const j = await call(`/api/items/${e.cid}`, { method: 'PATCH', body: { subject: e.subject || '', title: e.title, text: e.notes || '', due: e.date, start: hm(e.start), end: hm(e.end), type: e.type } });
    const ca = cache(); ca.items[j.id] = j; write(CACHE, ca);
  } catch { /* offline: stays as it was for the class */ }
}
/** Called after I add homework or a test: shares it when "share automatically" is on. */
export function afterAddHomework(localId, share) { if (share ?? autoShare()) shareHomework(localId, { quiet: true }); }
export function afterAddEvent(evId, share) { if (share ?? autoShare()) shareEvent(evId, { quiet: true }); }
/** After joining: share my upcoming entries once (if auto share is on). */
function shareExisting() {
  if (!autoShare()) return;
  const today = toUntisDate(new Date());
  for (const h of read('lessn:myhw', [])) if (!h.cid && h.due >= today) shareHomework(h.id, { quiet: true });
  for (const e of read('lessn:events', [])) if (!e.cid && e.date >= today && ['test', 'exam', 'quiz', 'presentation'].includes(e.type)) shareEvent(e.id, { quiet: true });
}
/** Checkbox for forms (homework, tests). */
export function shareCheckbox(id) {
  if (!inClass()) return '';
  return `<label class="share-check"><input type="checkbox" id="${id}" ${autoShare() ? 'checked' : ''}><span>${icon('users')}${esc(t('Share with {c}', { c: classConf().cls?.name || t('my class') }))}</span></label>`;
}

// ------------------------------------------------------------ screen
export function openClassSheet() {
  startClassSync();
  openSheet(() => {
    const c = classConf();
    if (!c?.session) {
      return `<h2 class="sheet-title">${icon('users')}${esc(t('Class sharing'))}</h2>
        <div class="link-hero small"><span class="link-ic">${icon('users')}</span><p>${esc(t('Homework and tests that someone in your class adds show up for everyone, with who added them. Your password is never sent: WebUntis confirms that you are in the class.'))}</p></div>
        <label class="lbl">${esc(t('Class server'))}</label>
        <input class="field" id="cls-server" inputmode="url" placeholder="https://lessn.example.org" value="${esc(c?.server || S.settings.classServer || DEFAULT_CLASS_SERVER)}">
        <p class="hint">${esc(t('Ask a classmate for the address, or run your own server (see lessn-server in the Lessn download).'))}</p>
        ${H.error ? `<div class="notice warn">${icon('circle-alert')}<span>${esc(t(H.error))}</span></div>` : ''}
        <button class="btn" data-act="cls-join" ${H.busy ? 'disabled' : ''}>${icon(H.busy ? 'refresh-cw' : 'users', H.busy ? 'spin-ic' : '')}${esc(H.busy ? t('Joining…') : t('Join my class'))}</button>`;
    }
    const cls = c.cls || {};
    const mem = cls.members || [];
    const n = classItems().filter((x) => !x.mine).length;
    return `<h2 class="sheet-title">${icon('users')}${esc(t('Class {c}', { c: cls.name || '' }))}</h2>
      <div class="card pc-card"><span class="pc-ic on">${icon('users')}</span><div><b>${esc(cls.school || '')}</b><small>${esc(mem.length === 1 ? t('1 member') : t('{n} members', { n: mem.length }))} · ${esc(t('{n} shared entries', { n }))}</small></div>
        <button class="icon-btn" data-act="cls-sync" aria-label="${esc(t('Sync now'))}">${icon('refresh-cw', H.syncing ? 'spin-ic' : '')}</button></div>
      <div class="card">${toggle('classAutoShare', t('Share what I add automatically'), t('Homework and tests you add go to your class (you can still untick it each time)'))}</div>
      <div class="section-title">${icon('users')}${esc(t('In this class'))}</div>
      <div class="card cls-members">${mem.map((m) => `<span class="cls-member ${m.active ? '' : 'idle'}">${esc(m.name)}</span>`).join('')}</div>
      <div class="card">
        <button class="row" data-act="cls-invite"><span class="row-ic">${icon('share-2')}</span><span class="row-text"><b>${esc(t('Invite classmates'))}</b><small>${esc(t('Send them the server address'))}</small></span></button>
        <button class="row danger" data-act="cls-leave"><span class="row-ic">${icon('log-out')}</span><span class="row-text"><b>${esc(t('Leave class'))}</b></span></button>
      </div>
      <div class="card"><button class="row" data-act="cls-server"><span class="row-ic">${icon('server')}</span><span class="row-text"><b>${esc(t('Class server'))}</b><small>${esc(c.server.replace(/^https?:\/\//, ''))}</small></span><span class="link">${esc(t('Change'))}</span></button></div>`;
  });
}
/** Checks that an address really is a Lessn class server. */
async function checkServer(server) {
  let j;
  try { const r = await fetch(`${server}/api/health`); j = await r.json(); } catch { throw new Error(t('Class server not reachable. Check the address and your internet.')); }
  if (j?.app !== 'lessn-class-server') throw new Error(t('This is not a Lessn class server.'));
}
const normServer = (v) => { let x = String(v || '').trim().replace(/\/+$/, ''); if (x && !/^https?:\/\//i.test(x)) x = `https://${x}`; return x; };
/** Set or change the class server address (Menu → Settings, or in Class sharing). */
export async function setServer() {
  const c = classConf();
  const cur = c?.server || S.settings.classServer || DEFAULT_CLASS_SERVER || '';
  const v = await uiPrompt(t('Address of your class server'), cur, { placeholder: 'https://lessn-class.fly.dev' });
  if (v == null) return;
  const server = normServer(v);
  if (server === cur) return;
  if (server) {
    try { await checkServer(server); } catch (e) { toast(t(e.message), 'err'); return; }
  }
  S.settings.classServer = server; store.saveSettings(S.settings);
  if (c?.session) {
    // joined on the old server: leave it there and join on the new one
    try { await call('/api/leave', { method: 'POST' }); } catch { /* old server gone */ }
    localStorage.removeItem(CONF); localStorage.removeItem(CACHE);
    if (server) { toast(t('Server changed. Joining your class there…')); openClassSheet(); await joinClass(); return; }
  }
  toast(server ? t('Class server saved') : t('Class server removed'));
  rerender();
  if (document.getElementById('cls-server')) { document.getElementById('cls-server').value = server; }
}
async function invite() {
  const c = classConf();
  const text = t('Join our class in Lessn: Menu → Class sharing, then enter this server: {s}', { s: c.server });
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast(t('Copied')); } } catch { /* cancelled */ }
}
/** Click handler for this feature. */
export function classAction(act, d) {
  const A = {
    'cls-open': () => { closeSheet(true); openClassSheet(); },
    'cls-join': joinClass, 'cls-server': setServer, 'cls-leave': leaveClass, 'cls-invite': invite,
    'cls-sync': async () => { await syncClass(false); rerenderSheet(); },
    'cls-pick': () => { const f = H.pick; H.pick = null; closeSheet(true); f?.(Number(d.id)); },
    'hw-share': () => shareHomework(d.id), 'hw-unshare': () => unshareHomework(d.id),
    'ev-share': () => shareEvent(d.id),
  };
  if (!A[act]) return false;
  Promise.resolve(A[act]()).catch((e) => toast(t(e.message), 'err'));
  return true;
}
/** Small "by Lena" label. */
export const byLabel = (name) => (name ? `<span class="by-label">${icon('users', 'mini')}${esc(t('by {name}', { name }))}</span>` : '');
