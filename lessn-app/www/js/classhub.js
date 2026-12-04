// Class sharing: homework and tests that classmates add show up for everyone in the class, with who added them.
// Runs on the Lessn server with your Lessn account (the server keeps data/<school>/<class>/class.json).
import { S, t, esc, icon, toast, openSheet, closeSheet, rerenderSheet, toggle, subjLabel, toUntisDate, fromUntisDate, fmt, emptyState } from './core.js';
import { api, signedIn, has, whyNot, account, openAccount, onLive } from './srv.js';

const CACHE = 'lessn:classItems';   // device-only: { seq, items: { id: item }, cls, user }
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
export const inClass = () => signedIn() && has('classes');
const me = () => account()?.me?.username || '';
const cache = () => { const c = read(CACHE, null); return c && c.user === me() ? c : { seq: 0, items: {}, cls: null, user: me() }; };
export const classConf = () => ({ cls: cache().cls || { name: account()?.me?.class, school: account()?.me?.school, members: [] } });
const H = { syncing: false, lastSync: 0 };
const call = (path, o = {}) => api(path.replace(/^\/api\/items/, '/api/class/items'), o);

// ------------------------------------------------------------ sync
const rerender = () => import('./app.js').then((m) => m.render()).catch(() => {});
/** Fetches what changed in the class since the last time. */
export async function syncClass(quiet = true) {
  if (!inClass() || H.syncing) return;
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
      const when = f.due ? ` · ${fmt(fromUntisDate(f.due), { weekday: 'short', day: 'numeric', month: 'short' })}` : '';
      toast(fresh.length === 1 ? `${t('{name} added {what}', { name: f.by, what: `${subjLabel(f.subject) || ''} ${f.kind === 'exam' ? t('Test') : t('Homework')}`.trim() })}${when}` : t('{n} new entries from your class', { n: fresh.length }));
    }
    retryShares();
    if (fresh.length || (j.items || []).length) rerender();
    api('/api/class').then((cls) => { const cc = cache(); cc.cls = cls; write(CACHE, cc); }).catch(() => {});
  } catch (e) { if (!quiet) toast(t(e.message), 'err'); } finally { H.syncing = false; }
}
let started = false;
export function startClassSync() {
  if (started) return;
  started = true;
  setTimeout(() => syncClass(), 3000);
  // a classmate shared something: get it right away
  onLive((ev) => { if (ev.type === 'class-item' && ev.byUser !== me()) syncClass(); if (ev.type === 'reconnect') syncClass(); });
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
  write('lessn:myhw', read('lessn:myhw', []).map((x) => (x.id === localId ? { ...x, wantShare: true } : x)));
  try {
    const cid = await push('homework', h);
    write('lessn:myhw', read('lessn:myhw', []).map((x) => (x.id === localId ? { ...x, cid, wantShare: undefined } : x)));
    if (!quiet) toast(t('Shared with {c}', { c: classConf().cls?.name || t('your class') }));
    rerender();
  } catch (e) { toast(`${t('Not shared yet')}: ${t(e.message)}. ${t('Lessn tries again by itself.')}`, 'err'); }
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
  write('lessn:events', read('lessn:events', []).map((x) => (x.id === evId ? { ...x, wantShare: true } : x)));
  try {
    const cid = await push('exam', { subject: e.subject, name: e.title, text: e.notes || '', date: e.date, start: hm(e.start), end: hm(e.end), type: e.type });
    write('lessn:events', read('lessn:events', []).map((x) => (x.id === evId ? { ...x, cid, wantShare: undefined } : x)));
    toast(t('Shared with {c}', { c: classConf().cls?.name || t('your class') }));
    rerender();
  } catch (e2) { toast(`${t('Not shared yet')}: ${t(e2.message)}. ${t('Lessn tries again by itself.')}`, 'err'); }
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
/** Shares that failed (offline) are tried again with the next sync. */
let retrying = false;
async function retryShares() {
  if (retrying || !inClass()) return;
  retrying = true;
  try {
    for (const h of read('lessn:myhw', [])) if (h.wantShare && !h.cid) await shareHomework(h.id, { quiet: true });
    for (const e of read('lessn:events', [])) if (e.wantShare && !e.cid) await shareEvent(e.id, { quiet: true });
  } finally { retrying = false; }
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
  if (inClass()) syncClass();
  openSheet(() => {
    if (!inClass()) {
      return `<h2 class="sheet-title">${icon('users')}${esc(t('Class sharing'))}</h2>
        <div class="link-hero small"><span class="link-ic">${icon('users')}</span><p>${esc(t('Homework and tests that someone in your class adds show up for everyone, with who added them.'))}</p></div>
        ${has('accounts') ? `<p class="hint center">${esc(t('Sign in to your Lessn account to share with your class.'))}</p><button class="btn" data-act="account">${icon('user')}${esc(t('Lessn account'))}</button>` : emptyState('server', t('Not available'), whyNot('classes'))}`;
    }
    const cls = classConf().cls || {};
    const mem = cls.members || [];
    const n = Object.values(cache().items).filter((x) => !x.mine).length;
    return `<h2 class="sheet-title">${icon('users')}${esc(t('Class {c}', { c: cls.name || '' }))}</h2>
      <div class="card pc-card"><span class="pc-ic on">${icon('users')}</span><div><b>${esc(cls.school || '')}</b><small>${esc(mem.length === 1 ? t('1 member') : t('{n} members', { n: mem.length }))} · ${esc(t('{n} shared entries', { n }))}</small></div>
        <button class="icon-btn" data-act="cls-sync" aria-label="${esc(t('Sync now'))}">${icon('refresh-cw', H.syncing ? 'spin-ic' : '')}</button></div>
      <div class="card">${toggle('classAutoShare', t('Share what I add automatically'), t('Homework and tests you add go to your class (you can still untick it each time)'))}</div>
      <div class="section-title">${icon('users')}${esc(t('In this class'))}</div>
      <div class="card cls-members">${mem.map((m) => `<span class="cls-member ${m.active ? '' : 'idle'}">${esc(m.name)}</span>`).join('') || `<small>${esc(t('Loading…'))}</small>`}</div>
      <div class="card">
        <button class="row" data-act="cls-invite"><span class="row-ic">${icon('share-2')}</span><span class="row-text"><b>${esc(t('Invite classmates'))}</b><small>${esc(t('They install Lessn and create an account: they land in this class automatically'))}</small></span></button>
        <button class="row" data-act="lm-class"><span class="row-ic">${icon('messages-square')}</span><span class="row-text"><b>${esc(t('Class chat'))}</b></span>${icon('chevron-right', 'row-chev')}</button>
      </div>`;
  });
}
async function invite() {
  const { serverUrl } = await import('./srv.js');
  const text = t('Join our class in Lessn: install it from {s}, then Menu → Lessn account → Create account.', { s: serverUrl() });
  try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast(t('Copied')); } } catch { /* cancelled */ }
}
/** Click handler for this feature. */
export function classAction(act, d) {
  const A = {
    'cls-open': () => { closeSheet(true); openClassSheet(); },
    'cls-invite': invite, 'cls-account': openAccount,
    'cls-sync': async () => { await syncClass(false); rerenderSheet(); },
    'hw-share': () => shareHomework(d.id), 'hw-unshare': () => unshareHomework(d.id),
    'ev-share': () => shareEvent(d.id),
  };
  if (!A[act]) return false;
  Promise.resolve(A[act]()).catch((e) => toast(t(e.message), 'err'));
  return true;
}
/** Small "by Lena" label. */
export const byLabel = (name) => (name ? `<span class="by-label">${icon('users', 'mini')}${esc(t('by {name}', { name }))}</span>` : '');
/** Home block: what classmates added in the last days. */
export function classHomeBlock() {
  if (!inClass()) return '';
  const since = Date.now() - 3 * 86400000;
  const list = Object.values(cache().items).filter((x) => !x.mine && x.created > since).sort((a, b) => b.created - a.created).slice(0, 4);
  if (!list.length) return '';
  return `<div class="section-title">${icon('users')}${esc(t('New from your class'))}</div><div class="card">${list.map((x) => `<div class="d-row"><span class="dot-c" style="--c:var(--accent)"></span><div><span>${esc((x.title || x.text).slice(0, 70))}</span><small>${esc(subjLabel(x.subject) || (x.kind === 'exam' ? t('Test') : t('Homework')))} · ${byLabel(x.by)}</small></div></div>`).join('')}</div>`;
}
