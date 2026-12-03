// Phone <-> PC link through the Lessn Hub that runs in Lessn for Windows.
// Phone: find and pair the PC, browse/upload the PC's files, share a phone folder with the PC, sync, use the PC's AI.
// PC: pairing code, linked phones, the phone's shared folder, the PC's shared folder, local AI (Ollama), autostart.
import { S, t, $, esc, icon, toast, openSheet, closeSheet, uiPrompt, uiConfirm, emptyState, skeleton, stagger, store, toggle, fmt } from './core.js';
import { native, hasNative } from './native.js';
import { openViewer } from './viewer.js';
import { syncOnce, markAllForSync, onLocalChange, lastSync } from './sync.js';
import { render, setView } from './app.js';
import { photosToPdf, scanPhoto, bytesToB64 } from './docs.js';
import { RelayLink, pairOverInternet, b64 as toB64, unb64 } from './relay.js';
import { linkDevices, linkCall, onLinkCall, signedIn as srvSignedIn } from './srv.js';

export const isDesktop = () => !!window.Capacitor?.isDesktop;
const D = () => window.lessnDesktop;
const CONF = 'lessn:pc';
const conf = () => { try { return JSON.parse(localStorage.getItem(CONF) || 'null'); } catch { return null; } };
const setConf = (c) => { if (c) localStorage.setItem(CONF, JSON.stringify(c)); else localStorage.removeItem(CONF); };
const L = { srvDevs: null, via: '', fw: null, inbox: [], status: null, online: false, files: null, path: '/', error: '', found: null, searching: false, phone: null, phonePath: '/', phoneFiles: null, phoneError: '', ai: null, pull: null, code: null, syncing: false };

// ---------------------------------------------------------------- talking to the hub
export const linked = () => !!conf()?.token || !!conf()?.server;
// Third way, when Wi-Fi and the internet link both fail: the Lessn server (both devices signed in to the same Lessn account).
const srvReady = () => { try { return srvSignedIn(); } catch { return false; } };
let srvPcCache = { t: 0, id: '' };
async function serverPc() {
  const c = conf();
  if (!srvReady()) return '';
  if (c?.server && c.to) return c.to;
  if (Date.now() - srvPcCache.t < 30000) return srvPcCache.id;
  const pcs = (await linkDevices()).filter((d) => d.role === 'pc');
  const pc = pcs.find((d) => d.id === c?.srvTo) || pcs.find((d) => c?.name && d.name === c.name) || (pcs.length === 1 ? pcs[0] : null);
  srvPcCache = { t: Date.now(), id: pc?.id || '' };
  if (pc && c && !c.self) setConf({ ...conf(), srvTo: pc.id });
  return srvPcCache.id;
}
async function callServer(to, path, { method = 'GET', headers = {}, body, bodyB64, timeout } = {}) {
  const c = conf();
  const r = await linkCall(to, { op: 'http', m: method, p: path, h: { ...(c?.token ? { Authorization: `Bearer ${c.token}` } : {}), 'Content-Type': 'application/json', ...headers }, b: bodyB64 || (body ? utf8B64(body) : '') }, Math.min(Math.max(timeout || 45000, 20000), 280000));
  if (!r || r.error) throw new Error(r?.error || t('The PC did not answer.'));
  L.via = 'server';
  return { status: r.s, headers: r.h || {}, bytes: unb64(r.b || '') };
}
// Wi-Fi first (fast, big files); if the PC is not on this network, the encrypted internet link takes over.
let relayLink = null;
let lanDownUntil = 0;
function relay() {
  const c = conf();
  if (!c?.rid || !c.rkey || !c.id || c.self || c.server) return null;
  if (!relayLink || relayLink.c.token !== c.token || relayLink.c.rid !== c.rid) {
    relayLink?.stop();
    relayLink = new RelayLink(c);
    relayLink.onJob = (job) => handleJob(job, readShare(), true);
  }
  return relayLink;
}
const utf8B64 = (str) => toB64(new TextEncoder().encode(str));
/** Low-level request to the PC: { status, headers, bytes, via }. */
async function call(path, { method = 'GET', headers = {}, body, bodyB64, timeout, lanOnly = false } = {}) {
  const c = conf();
  if (!c) throw new Error(t('Not connected to a PC'));
  if (c.server) return callServer(c.to, path, { method, headers, body, bodyB64, timeout });
  const canRelay = !lanOnly && !!relay();
  const tryLan = c.base && (lanOnly || !canRelay || Date.now() > lanDownUntil);
  if (tryLan) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout || (canRelay ? (bodyB64 ? 120000 : 6000) : 20000));
    try {
      let r;
      if (bodyB64 && hasNative()) {
        const x = await native.raw({ url: c.base + path, method, headers: { Authorization: `Bearer ${c.token}`, ...headers }, bodyBase64: bodyB64, base64: true });
        r = { status: x.status, headers: { 'content-type': x.contentType || '' }, bytes: unb64(x.data || '') };
      } else {
        const f = await fetch(c.base + path, { method, signal: ctl.signal, body: bodyB64 ? unb64(bodyB64) : body, headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json', ...headers } });
        const h = {}; f.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
        r = { status: f.status, headers: h, bytes: new Uint8Array(await f.arrayBuffer()) };
      }
      L.via = 'wifi';
      return r;
    } catch {
      lanDownUntil = Date.now() + 60000;
      rediscover();
      if (!canRelay) {
        const pc = await serverPc().catch(() => '');
        if (pc) return callServer(pc, path, { method, headers, body, bodyB64, timeout });
        throw new Error(t('PC not reachable. Is Lessn running on the PC? On another network, connect again with the internet code.'));
      }
    } finally { clearTimeout(timer); }
  }
  try {
    const r = await relay().request(path, { method, headers: { 'Content-Type': 'application/json', ...headers }, bodyB64: bodyB64 || (body ? utf8B64(body) : ''), timeout: timeout && timeout > 45000 ? timeout : 45000, sharing: !!readShare() });
    L.via = 'internet';
    return r;
  } catch (e) {
    const pc = await serverPc().catch(() => '');
    if (pc) return callServer(pc, path, { method, headers, body, bodyB64, timeout });
    throw e;
  }
}
async function api(path, opts = {}) {
  const r = await call(path, opts);
  if (r.status === 401 && conf()?.self && !opts.retried) { await ensureDesktopLink(); return api(path, { ...opts, retried: true }); }
  if (r.status === 401) { throw new Error(t('This device is no longer linked. Connect again.')); }
  let j = {};
  try { j = JSON.parse(new TextDecoder().decode(r.bytes)); } catch { /* not json */ }
  if (r.status >= 400) throw new Error(j.error?.message || j.error || `HTTP ${r.status}`);
  if (L.via === 'wifi') upgradeLink();
  if (L.via === 'server') L.online = true;
  return j;
}
/** fetch() replacement for the PC's AI (works over Wi-Fi and the internet link). */
export async function pcFetch(url, init = {}) {
  const c = conf();
  const path = String(url).replace(c?.base || '', '');
  const r = await call(path, { method: init.method || 'GET', body: init.body, headers: Object.fromEntries(Object.entries(init.headers || {}).filter(([k]) => k.toLowerCase() !== 'authorization')), timeout: 180000 });
  return new Response(r.bytes, { status: r.status, headers: { 'content-type': r.headers['content-type'] || 'application/json' } });
}
/** Pairings made before the internet link existed get its keys the next time Wi-Fi works. */
let upgrading = false;
async function upgradeLink() {
  const c = conf();
  if (upgrading || !c || c.self || c.server || (c.rid && c.pid)) return;
  upgrading = true;
  try { const j = await api('/api/remote-info'); setConf({ ...conf(), rid: j.rid, rkey: j.rkey, relay: j.relay, pid: j.pid, id: c.id || j.id }); } catch { /* old PC version */ } finally { upgrading = false; }
}
/** The PC got a new address (router restart, other Wi-Fi): find it again. */
let discovering = 0;
async function rediscover() {
  const c = conf();
  if (!hasNative() || !c || c.self || c.server || Date.now() - discovering < 60000) return;
  discovering = Date.now();
  try {
    const pcs = (await native.discoverPcs({ timeout: 2000 })).pcs || [];
    const pc = pcs.find((x) => c.pid && x.pid === c.pid) || (pcs.length === 1 && pcs[0].name === c.name ? pcs[0] : null);
    if (pc) { setConf({ ...conf(), base: `http://${pc.address}:${pc.port}` }); lanDownUntil = 0; }
  } catch { /* no Wi-Fi */ }
}
/** Requests that come in through the Lessn server from my other devices. */
async function answerServer(payload, from) {
  if (payload.op === 'text') { gotText({ text: String(payload.text || ''), t: payload.t || Date.now(), from: payload.name || (isDesktop() ? t('Phone') : 'PC') }); return { ok: true }; }
  if (isDesktop() && payload.op === 'http') {
    // the phone uses this PC's hub through the server (same Lessn account, so it is trusted like the PC itself)
    let c = conf();
    if (!c?.self) { await ensureDesktopLink(); c = conf(); }
    const h = { ...(payload.h || {}) };
    if (!/^Bearer \w+/.test(h.Authorization || '')) h.Authorization = `Bearer ${c.token}`;
    const r = await fetch(c.base + String(payload.p || '/'), { method: payload.m || 'GET', headers: h, body: payload.b && !/^(GET|HEAD)$/i.test(payload.m || 'GET') ? unb64(payload.b) : undefined });
    if (r.status === 401 && h.Authorization !== `Bearer ${c.token}`) return answerServer({ ...payload, h: { ...h, Authorization: `Bearer ${c.token}` } }, from);
    const hh = {}; r.headers.forEach((v, k) => { hh[k.toLowerCase()] = v; });
    return { s: r.status, h: { 'content-type': hh['content-type'] || '' }, b: toB64(new Uint8Array(await r.arrayBuffer())) };
  }
  if (!isDesktop() && payload.op === 'job') return runJob(payload.job || {}, readShare());
  if (payload.op === 'hello') return { ok: true, sharing: !!readShare() };
  return { error: 'Unknown request' };
}
onLinkCall(answerServer);

const fileUrl = (p) => `${conf().base}/api/file?path=${encodeURIComponent(p)}`;
const auth = () => ({ Authorization: `Bearer ${conf().token}` });

/** On the PC the app links to its own hub automatically (for sync and the local AI). */
async function ensureDesktopLink() {
  if (!isDesktop()) return;
  const { token, base } = await D().invoke('hubLocalToken');
  const had = conf();
  // refresh every start: the hub's port can change (if 47900 is taken by another app)
  setConf({ base, token, name: t('This PC'), self: true });
  if (!had) markAllForSync(true);
}

// ---------------------------------------------------------------- background: sync + answering the PC (phone)
let started = false;
export async function startLink() {
  if (started) return;
  started = true;
  await ensureDesktopLink().catch(() => {});
  onLocalChange(() => syncNow(true));
  let ticks = 0;
  setInterval(() => { ticks++; if (L.via !== 'internet' || ticks % 13 === 0) { syncNow(true); if (!isDesktop()) checkInbox(); } }, 45000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { syncNow(true); if (!isDesktop()) { phoneLoop(); relay()?.ready().catch(() => {}); } } else relayLink?.stop();
  });
  if (isDesktop()) window.lessnHubEvents?.push(onHubEvent);
  setTimeout(() => syncNow(true), 1500);
  if (!isDesktop()) { phoneLoop(); setTimeout(() => { relay()?.ready().catch(() => {}); checkInbox(); }, 2500); }
}
function onHubEvent(ev) {
  if (ev.type === 'sync' || ev.type === 'resume') syncNow(true);
  if (['devices', 'paired'].includes(ev.type)) { if (S.view === 'pc') refreshPC(); }
  if (ev.type === 'files' && S.view === 'pc') loadPcFiles(L.path, false);
  if (ev.type === 'inbox') { L.inbox = [{ ...ev.data, mine: false }, ...L.inbox].slice(0, 30); saveInbox(); toast(t('New from {name}', { name: ev.data.from })); paintSoon(); }
  if (ev.type === 'ai-pull') { L.pull = ev.data; const el = $('#ai-pull'); if (el) el.innerHTML = pullHtml(); }
}

export async function syncNow(quiet = false) {
  if (!linked() || S.settings.pcSync === false || L.syncing) return;
  try { if (!(await import('./profiles.js')).isPrimaryProfile()) return; } catch { /* single account */ }
  L.syncing = true;
  try {
    const changed = await syncOnce(api, { secrets: S.settings.pcSyncSecrets !== false });
    L.online = true;
    if (changed.length) {
      // pick up the new data
      if (changed.includes('account') && !S.api) { location.reload(); return; }
      S.settings = store.settings();
      const { applyTheme } = await import('./core.js');
      applyTheme();
      if (S.api) render();
      if (!quiet) toast(t('Synced'));
    } else if (!quiet) toast(t('Everything is up to date'));
  } catch (e) {
    L.online = false;
    if (!quiet) toast(t(e.message), 'err');
  } finally { L.syncing = false; }
  if (S.view === 'pc') paintSoon();
}

// Phone: while the app is open, answer the PC's requests for files in the shared folder.
let looping = false;
async function phoneLoop() {
  if (looping || isDesktop() || !hasNative()) return;
  looping = true;
  while (linked() && !conf()?.server && !document.hidden) {
    try {
      const share = readShare();
      if (!conf()?.base || (relay() && Date.now() < lanDownUntil)) { await new Promise((r) => setTimeout(r, 20000)); continue; }
      const j = await api(`/api/phone/poll?sharing=${share ? 1 : 0}`, { timeout: 35000, lanOnly: true });
      L.online = true;
      for (const job of j.jobs || []) handleJob(job, share);
    } catch {
      L.online = false;
      await new Promise((r) => setTimeout(r, 8000));
    }
  }
  looping = false;
}
const readShare = () => { try { return JSON.parse(localStorage.getItem('lessn:phoneShare') || 'null'); } catch { return null; } };
async function reply(id, status, meta, body, viaRelay = false) {
  if (viaRelay) {
    let data = body?.base64 || '';
    if (body?.path) { const r = await native.readFile(body.path); data = r.data; }
    await relay().replyJob(id, status, meta, data);
    return;
  }
  const c = conf();
  const headers = { Authorization: `Bearer ${c.token}`, 'X-Status': String(status), 'X-Meta': btoa(unescape(encodeURIComponent(JSON.stringify(meta || {})))) };
  await native.raw({ url: `${c.base}/api/phone/reply/${id}`, method: 'POST', headers, ...(body?.path ? { bodyPath: body.path } : { bodyBase64: body?.base64 || '' }) });
}
/** The same jobs, answered through the Lessn server: { s, meta, b }. */
async function runJob(job, share) {
  if (job.op === 'text') { gotText(job); return { s: 200, meta: { ok: true } }; }
  if (!share) return { s: 400, meta: { error: t('Nothing shared on the phone. Choose a folder in Lessn on the phone (Menu → PC).') } };
  const tree = share.uri;
  try {
    if (job.op === 'list') { const r = await native.treeList({ uri: tree, path: job.path || '/' }); return { s: 200, meta: { items: r.items } }; }
    if (job.op === 'read') { const r = await native.treeRead({ uri: tree, path: job.path }); const d = await native.readFile(r.path); native.deleteFile(r.path); return { s: 200, meta: { name: r.name, mime: r.mime }, b: d.data }; }
    if (job.op === 'write') { const f = await native.writeCache(job.name, job.blobB64 || ''); await native.treeWrite({ uri: tree, path: job.path || '/', name: job.name, source: f.path }); native.deleteFile(f.path); return { s: 200, meta: { ok: true } }; }
    if (job.op === 'delete') { await native.treeDelete({ uri: tree, path: job.path }); return { s: 200, meta: { ok: true } }; }
    if (job.op === 'mkdir') { await native.treeMkdir({ uri: tree, path: job.path, name: job.name }); return { s: 200, meta: { ok: true } }; }
    return { s: 400, meta: { error: 'Unknown request' } };
  } catch (e) { return { s: 400, meta: { error: e.message } }; }
}
async function handleJob(job, share, viaRelay = false) {
  const reply2 = (id, st, meta, body) => reply(id, st, meta, body, viaRelay);
  try {
    if (job.op === 'text') { gotText(job); if (!viaRelay) return; return; }
    if (!share) throw new Error(t('Nothing shared on the phone. Choose a folder in Lessn on the phone (Menu → PC).'));
    const tree = share.uri;
    if (job.op === 'list') { const r = await native.treeList({ uri: tree, path: job.path || '/' }); await reply2(job.id, 200, { items: r.items }); return; }
    if (job.op === 'read') { const r = await native.treeRead({ uri: tree, path: job.path }); await reply2(job.id, 200, { name: r.name, mime: r.mime }, { path: r.path }); native.deleteFile(r.path); return; }
    if (job.op === 'write') {
      const c = conf();
      const f = job.blobB64 ? await native.writeCache(job.name, job.blobB64) : await native.fetchFile({ url: c.base + job.blob, headers: { Authorization: `Bearer ${c.token}` }, name: job.name });
      await native.treeWrite({ uri: tree, path: job.path || '/', name: job.name, source: f.path });
      native.deleteFile(f.path);
      await reply2(job.id, 200, { ok: true });
      return;
    }
    if (job.op === 'delete') { await native.treeDelete({ uri: tree, path: job.path }); await reply2(job.id, 200, { ok: true }); return; }
    if (job.op === 'mkdir') { await native.treeMkdir({ uri: tree, path: job.path, name: job.name }); await reply2(job.id, 200, { ok: true }); return; }
    throw new Error('Unknown request');
  } catch (e) {
    reply2(job.id, 400, { error: e.message }).catch(() => {});
  }
}

// ---------------------------------------------------------------- phone: find and pair
async function discover() {
  L.searching = true; L.found = null; paint();
  try { L.found = (await native.discoverPcs({ timeout: 2500 })).pcs || []; } catch (e) { L.found = []; toast(t(e.message), 'err'); }
  L.searching = false; paint();
}
export async function pairWith(address) {
  const base = /^https?:/.test(address) ? address.replace(/\/+$/, '') : `http://${address.replace(/\/+$/, '')}${/:\d+$/.test(address) ? '' : ':47900'}`;
  const code = await uiPrompt(t('Enter the 6-digit code shown in Lessn on your PC (Phone page).'), '', { placeholder: '123456' });
  if (!code) return;
  try {
    const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.replace(/\D/g, ''), device: S.account?.username ? `${t('Phone')} (${S.account.username})` : t('Phone'), platform: 'android' }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    setConf({ base, token: j.token, name: j.name, id: j.id, rid: j.rid, rkey: j.rkey, relay: j.relay, pid: j.pid });
    markAllForSync();
    toast(t('Connected to {name}', { name: j.name }));
    L.online = true;
    syncNow(true);
    phoneLoop();
    refreshPC();
  } catch (e) { toast(t(e.message === 'Failed to fetch' ? 'PC not reachable. Is Lessn running on the PC and are both on the same Wi-Fi?' : e.message), 'err'); }
}
/** Pairing when the phone is NOT on the PC's Wi-Fi: uses the longer internet code shown on the PC. */
/** Connect to a PC through the Lessn server (works on any network, both signed in to the same Lessn account). */
export async function pairServer(id) {
  const d = (L.srvDevs || []).find((x) => x.id === id);
  setConf({ server: true, to: id, name: d?.name || 'PC' });
  markAllForSync();
  try { await linkCall(id, { op: 'hello' }, 15000); L.online = true; L.via = 'server'; toast(t('Connected to {name}', { name: d?.name || 'PC' })); syncNow(true); } catch (e) { L.online = false; toast(t(e.message), 'err'); }
  L.files = null; refreshPC();
}
export async function pairInternet() {
  const code = await uiPrompt(t('Enter the internet code shown in Lessn on your PC (Phone page), e.g. K7QD-M2X-P9FA.'), '', { placeholder: 'XXXX-XXX-XXX' });
  if (!code) return;
  L.pairing = true; paint();
  try {
    const j = await pairOverInternet(code, S.account?.username ? `${t('Phone')} (${S.account.username})` : t('Phone'), hasNative() ? 'android' : 'web', localStorage.getItem('lessn:relayServer') || 'https://ntfy.sh');
    const base = j.addresses?.[0] ? `http://${j.addresses[0]}:${j.port || 47900}` : '';
    setConf({ base, token: j.token, name: j.name, id: j.id, rid: j.rid, rkey: j.rkey, relay: j.relay, pid: j.pid });
    lanDownUntil = Date.now() + 60000;
    markAllForSync();
    toast(t('Connected to {name}', { name: j.name }));
    L.online = true;
    syncNow(true);
    relay()?.ready().catch(() => {});
    refreshPC();
  } catch (e) { toast(t(e.message), 'err'); } finally { L.pairing = false; paint(); }
}

// ---------------------------------------------------------------- send texts and links between phone and PC
const INBOX = 'lessn:pcInbox';
try { L.inbox = JSON.parse(localStorage.getItem(INBOX) || '[]'); } catch { L.inbox = []; }
function saveInbox() { try { localStorage.setItem(INBOX, JSON.stringify(L.inbox.slice(0, 30))); } catch { /* full */ } }
function gotText(item) {
  if (L.inbox.some((x) => x.t === item.t && x.text === item.text)) return;
  L.inbox = [{ text: item.text, t: item.t || Date.now(), from: item.from || conf()?.name || 'PC', mine: false }, ...L.inbox].slice(0, 30);
  saveInbox();
  toast(t('New from {name}', { name: item.from || 'PC' }));
  if (hasNative() && document.hidden) native.notify?.({ title: t('From {name}', { name: item.from || 'PC' }), body: item.text.slice(0, 200) }).catch?.(() => {});
  paintSoon();
}
async function checkInbox() {
  if (!linked() || isDesktop()) return;
  try { const j = await api('/api/inbox'); for (const it of j.items || []) gotText(it); } catch { /* offline */ }
}
/** Phone -> PC: the PC shows it as a notification and keeps it on the Phone page. */
export async function sendText(prefill = '', toPhone = '') {
  const text = await uiPrompt(isDesktop() ? t('Text or link for the phone') : t('Text or link for the PC'), prefill, { multiline: true });
  if (!text?.trim()) return;
  try {
    if (isDesktop()) {
      const srvTo = toPhone || srvPhoneId() || (!(L.status?.devices || []).length ? (L.srvDevs || []).find((d) => d.role === 'phone')?.id : '');
      if (srvTo) await linkCall(srvTo, { op: 'text', text, t: Date.now(), name: t('PC') }, 20000);
      else {
        if (!L.phone && !(L.status?.devices || []).length) throw new Error(t('No phone linked yet.'));
        const dev = L.phone || L.status.devices.find((d) => d.online)?.id || L.status.devices[0].id;
        await D().invoke('hubSendText', { id: dev, text });
      }
    } else await api('/api/inbox', { method: 'POST', body: JSON.stringify({ text }) });
    L.inbox = [{ text, t: Date.now(), mine: true }, ...L.inbox].slice(0, 30);
    saveInbox();
    toast(t('Sent'));
    paintSoon();
  } catch (e) { toast(cleanErr(e), 'err'); }
}
/** "14:32" today, otherwise "28 Nov, 14:32". */
const when = (ts) => { const d = new Date(ts); const tm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); return new Date().toDateString() === d.toDateString() ? tm : `${fmt(d, { day: 'numeric', month: 'short' })}, ${tm}`; };
function inboxCard() {
  const items = L.inbox.slice(0, 8);
  return `<div class="section-title">${icon('send')}${esc(isDesktop() ? t('Texts with your phone') : t('Texts with your PC'))}<button class="link" data-act="pc-text">${icon('plus', 'mini')}${esc(t('Send'))}</button></div>
    <div class="card">${items.length ? items.map((x, i) => `<div class="row inbox-row ${x.mine ? 'mine' : ''}"><span class="row-ic">${icon(x.mine ? 'arrow-up-right' : 'arrow-down-left')}</span><span class="row-text"><b class="sel">${esc(x.text.slice(0, 300))}</b><small>${esc(x.mine ? t('Sent') : t('From {name}', { name: x.from || '' }))} · ${esc(when(x.t))}</small></span>
      ${/^https?:\/\/\S+$/.test(x.text.trim()) ? `<button class="icon-btn" data-act="pc-text-open" data-i="${i}" aria-label="${esc(t('Open'))}">${icon('external-link')}</button>` : ''}
      <button class="icon-btn" data-act="pc-text-copy" data-i="${i}" aria-label="${esc(t('Copy'))}">${icon('copy')}</button></div>`).join('')
    : `<button class="row" data-act="pc-text"><span class="row-ic">${icon('send')}</span><span class="row-text"><b>${esc(t('Send a text or link'))}</b><small>${esc(t('Shows up right away on the other device, also over the internet.'))}</small></span></button>`}</div>`;
}

export async function pairManual() {
  const a = await uiPrompt(t('Address of the PC (shown in Lessn on the PC)'), '', { placeholder: '192.168.178.20' });
  if (a) pairWith(a.trim());
}
export async function unlinkPC() {
  if (!await uiConfirm(t('Disconnect from {name}?', { name: conf()?.name || 'PC' }), { danger: true, ok: t('Disconnect') })) return;
  setConf(null);
  Object.assign(L, { files: null, status: null, online: false, ai: null, loaded: false });
  render();
}

// ---------------------------------------------------------------- PC files (used on the phone, and on the PC for its own folder)
export async function loadPcFiles(path = '/', paint2 = true) {
  L.path = path; L.error = '';
  if (paint2) { L.files = null; paint(); }
  try { L.files = (await api(`/api/files?path=${encodeURIComponent(path)}`)).items; L.online = true; } catch (e) { L.error = e.message; L.files = []; }
  paint();
}
export async function openPcFile(p) {
  const f = L.files?.find((x) => x.path === p);
  if (!f) return;
  const remote = L.via === 'internet' || L.via === 'server' || conf()?.server;
  if (!remote || !hasNative()) { openViewer({ name: f.name, size: f.size, request: { url: fileUrl(p), headers: auth() } }); return; }
  // over the internet the file comes through the encrypted link
  if (f.size > (L.via === 'server' || conf()?.server ? 25e6 : 14e6)) { toast(t('File is too big for the internet link (max 14 MB). Use the same Wi-Fi for big files.'), 'err'); return; }
  toast(t('Loading {name}', { name: f.name }));
  try {
    const r = await call(`/api/file?path=${encodeURIComponent(p)}`, { timeout: 120000 });
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    const tmp = await native.writeCache(f.name, toB64(r.bytes));
    openViewer({ name: f.name, size: f.size, path: tmp.path, mime: tmp.mime });
  } catch (e) { toast(t(e.message), 'err'); }
}
export async function pcFileMenu(p) {
  const f = L.files?.find((x) => x.path === p);
  if (!f) return;
  openSheet(() => `<h2 class="sheet-title">${icon(f.isDir ? 'folder' : 'file')}${esc(f.name)}</h2><div class="card">
    ${f.isDir ? '' : `<button class="row" data-act="pc-open" data-p="${esc(p)}"><span class="row-ic">${icon('eye')}</span><span class="row-text"><b>${esc(t('Open'))}</b></span></button>`}
    <button class="row" data-act="pc-rename" data-p="${esc(p)}"><span class="row-ic">${icon('pencil')}</span><span class="row-text"><b>${esc(t('Rename'))}</b></span></button>
    <button class="row danger" data-act="pc-delete" data-p="${esc(p)}"><span class="row-ic">${icon('trash-2')}</span><span class="row-text"><b>${esc(t('Delete'))}</b></span></button></div>`);
}
export async function pcRename(p) {
  closeSheet(true);
  const f = L.files?.find((x) => x.path === p);
  const name = await uiPrompt(t('New name'), f?.name || '');
  if (!name || /[\\/]/.test(name)) return;
  const parent = p.replace(/\/$/, '').split('/').slice(0, -1).join('/') || '';
  try { await api(`/api/move?path=${encodeURIComponent(p)}&to=${encodeURIComponent(`${parent}/${name}`)}`, { method: 'POST' }); loadPcFiles(L.path, false); } catch (e) { toast(t(e.message), 'err'); }
}
export async function pcDelete(p) {
  closeSheet(true);
  const f = L.files?.find((x) => x.path === p);
  if (!await uiConfirm(t('Delete {name}?', { name: f?.name || p }), { ok: t('Delete'), danger: true })) return;
  try { await api(`/api/file?path=${encodeURIComponent(p)}`, { method: 'DELETE' }); loadPcFiles(L.path, false); } catch (e) { toast(t(e.message), 'err'); }
}
export async function pcMkdir() {
  const name = await uiPrompt(t('Folder name'));
  if (!name || /[\\/]/.test(name)) return;
  try { await api(`/api/mkdir?path=${encodeURIComponent(`${L.path.replace(/\/?$/, '/')}${name}`)}`, { method: 'POST' }); loadPcFiles(L.path, false); } catch (e) { toast(t(e.message), 'err'); }
}
const fileB64 = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
async function putBytes(name, base64) {
  if ((L.via === 'internet' && base64.length > 18e6) || ((L.via === 'server' || conf()?.server) && base64.length > 34e6)) throw new Error(t('File is too big for the internet link (max 14 MB). Use the same Wi-Fi for big files.'));
  const r = await call(`/api/file?path=${encodeURIComponent(`${L.path.replace(/\/?$/, '/')}${name}`)}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, bodyB64: base64, timeout: 300000 });
  if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
}
export async function pcUpload(files) {
  const list = [...files];
  for (const [i, f] of list.entries()) {
    if (f.size > 200e6) { toast(t('{name} is too big (max 200 MB)', { name: f.name }), 'err'); continue; }
    toast(`${t('Uploading {name}', { name: f.name })}${list.length > 1 ? ` (${i + 1}/${list.length})` : ''}`);
    try { await putBytes(f.name, await fileB64(f)); } catch (e) { toast(t(e.message), 'err'); }
  }
  loadPcFiles(L.path, false);
  toast(t('Uploaded'));
}
export async function pcScan(files) {
  const pages = [];
  for (const f of files) pages.push(await scanPhoto(f));
  const name = await uiPrompt(t('File name'), `Scan ${new Date().toLocaleDateString().replace(/[\\/:.]/g, '-')}`);
  if (!name) return;
  try { await putBytes(/\.pdf$/i.test(name) ? name : `${name}.pdf`, bytesToB64(photosToPdf(pages))); loadPcFiles(L.path, false); toast(t('Uploaded')); } catch (e) { toast(t(e.message), 'err'); }
}
export function pcUploadMenu() {
  openSheet(() => `<h2 class="sheet-title">${icon('upload')}${esc(t('Send to PC'))}</h2>
    <div class="attach-grid">
      <button data-act="pick" data-input="pc-up-photo"><span style="--c:#8e4ec6">${icon('image')}</span>${esc(t('Photos'))}</button>
      <button data-act="pick" data-input="pc-up-cam"><span style="--c:#e5484d">${icon('camera')}</span>${esc(t('Camera'))}</button>
      <button data-act="pick" data-input="pc-up"><span style="--c:#0090ff">${icon('file')}</span>${esc(t('Files'))}</button>
      <button data-act="pick" data-input="pc-scan"><span style="--c:#f76b15">${icon('file-text')}</span>${esc(t('Scan to PDF'))}</button>
    </div>`);
}

// ---------------------------------------------------------------- phone: share a folder with the PC
export async function chooseShare() {
  try {
    const r = await native.pickFolder();
    if (!r?.uri) return;
    localStorage.setItem('lessn:phoneShare', JSON.stringify({ uri: r.uri, name: r.name }));
    toast(t('The PC can now see "{name}" while Lessn is open', { name: r.name }));
    paint();
  } catch (e) { toast(t(e.message), 'err'); }
}
export function stopShare() { localStorage.removeItem('lessn:phoneShare'); paint(); }

// ---------------------------------------------------------------- PC: the phone's files
export async function openPhone(id) { L.phone = id; L.phonePath = '/'; await loadPhone('/'); }
const srvPhoneId = () => (String(L.phone || '').startsWith('srv:') ? L.phone.slice(4) : '');
async function phoneJob(job, timeout = 60000) {
  const r = await linkCall(srvPhoneId(), { op: 'job', job }, timeout);
  if (!r || r.error || r.s >= 400) throw new Error(r?.meta?.error || r?.error || t('The phone did not answer.'));
  return r;
}
async function phoneOp(o) {
  if (!srvPhoneId()) return D().invoke('phone', { device: L.phone, ...o });
  if (o.op === 'list') return (await phoneJob({ op: 'list', path: o.path })).meta;
  if (o.op === 'read') { const r = await phoneJob({ op: 'read', path: o.path }, 180000); const f = await native.writeCache(r.meta.name || 'file', r.b || ''); return { name: r.meta.name, mime: r.meta.mime, path: f.path, size: Math.floor(((r.b || '').length * 3) / 4) }; }
  if (o.op === 'write') return (await phoneJob({ op: 'write', path: o.path, name: o.name, blobB64: await D().invoke('readLocal', { path: o.filePath }) }, 180000)).meta;
  return (await phoneJob(o)).meta;
}
export async function loadPhone(path) {
  L.phonePath = path; L.phoneFiles = null; L.phoneError = ''; paint();
  try { L.phoneFiles = (await phoneOp({ op: 'list', path })).items || []; } catch (e) { L.phoneError = cleanErr(e); L.phoneFiles = []; }
  paint();
}
const cleanErr = (e) => String(e.message || e).replace(/^Error invoking remote method '\w+': (Error: )?/, '');
export async function openPhoneFile(p) {
  const f = L.phoneFiles?.find((x) => x.path === p);
  toast(t('Loading {name}', { name: f?.name || '' }));
  try { const r = await phoneOp({ op: 'read', path: p }); openViewer({ name: r.name, size: r.size, path: r.path, mime: r.mime }); } catch (e) { toast(cleanErr(e), 'err'); }
}
export async function sendToPhone() {
  const files = await D().invoke('pickFiles', { multi: true });
  for (const f of files) {
    toast(t('Uploading {name}', { name: f.name }));
    try { await phoneOp({ op: 'write', path: L.phonePath, name: f.name, filePath: f.path }); } catch (e) { toast(cleanErr(e), 'err'); }
  }
  if (files.length) loadPhone(L.phonePath);
}
export async function deletePhoneFile(p) {
  const f = L.phoneFiles?.find((x) => x.path === p);
  if (!await uiConfirm(t('Delete {name}?', { name: f?.name || p }), { ok: t('Delete'), danger: true })) return;
  try { await phoneOp({ op: 'delete', path: p }); loadPhone(L.phonePath); } catch (e) { toast(cleanErr(e), 'err'); }
}

// ---------------------------------------------------------------- local AI
export async function loadAI() {
  try { L.ai = isDesktop() ? await D().invoke('aiStatus') : await api('/api/ai/status'); } catch { L.ai = { available: false, models: [] }; }
  paint();
}
export const SUGGESTED_MODELS = [
  ['gemma3:4b', 'Gemma 3 4B', '3.3 GB', 'Good all-rounder, understands photos'],
  ['qwen3:8b', 'Qwen 3 8B', '5.2 GB', 'Strong at maths and German'],
  ['llama3.2:3b', 'Llama 3.2 3B', '2.0 GB', 'Fast, for older PCs'],
  ['qwen2.5vl:7b', 'Qwen 2.5 VL 7B', '6.0 GB', 'Reads photos of worksheets'],
];
export async function pullModel(model) {
  if (!model) { model = await uiPrompt(t('Model name (from ollama.com/library)'), '', { placeholder: 'mistral-small3.2' }); if (!model) return; }
  L.pull = { model, status: t('Starting…') }; paint();
  try { await D().invoke('aiPull', { model }); toast(t('{name} is ready', { name: model })); } catch (e) { toast(cleanErr(e), 'err'); }
  L.pull = null; loadAI();
}
export async function deleteModel(model) {
  if (!await uiConfirm(t('Delete {name}?', { name: model }), { danger: true, ok: t('Delete') })) return;
  await D().invoke('aiDelete', { model }); loadAI();
}
/** Adds the PC's AI as an AI helper (free, private, works without internet). */
export function usePcAI() {
  const c = conf();
  if (!c) return;
  const models = L.ai?.models || [];
  if (!models.length) { toast(t('Download a model on the PC first.'), 'err'); return; }
  const keys = store.aiKeys(); keys.pc = c.token; localStorage.setItem('lessn:aikeys', JSON.stringify(keys));
  S.settings.aiModels = { ...(S.settings.aiModels || {}), pc: S.settings.aiModels?.pc && models.includes(S.settings.aiModels.pc) ? S.settings.aiModels.pc : models[0] };
  if (!store.aiKey(S.settings.aiProvider)) S.settings.aiProvider = 'pc';
  store.saveSettings(S.settings);
  toast(t('The PC\'s AI is now one of your AI helpers'));
  paint();
}
function pullHtml() {
  const p = L.pull;
  if (!p) return '';
  const pct = p.total ? Math.round((p.completed || 0) / p.total * 100) : null;
  return `<div class="pull"><b>${esc(p.model)}</b><small>${esc(p.status || '')}${pct != null ? ` · ${pct}%` : ''}</small><i style="--p:${pct ?? 0}%"></i></div>`;
}

// ---------------------------------------------------------------- screen
let paintTimer = null;
const paintSoon = () => { clearTimeout(paintTimer); paintTimer = setTimeout(paint, 120); };
function paint() { if (S.view === 'pc') render(); }
export async function refreshPC() {
  if (isDesktop()) { try { L.status = await D().invoke('hubStatus'); L.code = await D().invoke('hubPairCode'); L.auto = await D().invoke('autostart', {}); } catch { /* ignore */ } if (!L.fw) checkFirewall(); }
  if (linked()) { loadAI(); if (!L.files) loadPcFiles(L.path); }
  if (srvReady()) { linkDevices().then((d) => { L.srvDevs = d; paint(); }); } else L.srvDevs = [];
  paint();
}

const fileRow = (f, open, menu) => `<div class="file-row">
  <button class="file-main" data-act="${f.isDir ? open[0] : open[1]}" data-p="${esc(f.path)}"><span class="file-ic ${f.isDir ? 'dir' : ''}">${icon(f.isDir ? 'folder' : /image/.test(f.type) ? 'image' : /pdf|text|word/.test(f.type) ? 'file-text' : /video/.test(f.type) ? 'video' : /audio/.test(f.type) ? 'music' : 'file')}</span>
  <span class="row-text"><b>${esc(f.name)}</b><small>${esc([f.isDir ? '' : size(f.size), f.modified ? fmt(new Date(f.modified), { day: 'numeric', month: 'short' }) : ''].filter(Boolean).join(' · '))}</small></span></button>
  ${menu ? `<button class="icon-btn" data-act="${menu}" data-p="${esc(f.path)}" aria-label="${esc(t('More'))}">${icon('ellipsis-vertical')}</button>` : ''}</div>`;
const size = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
const crumbs = (p, act) => {
  const parts = p.split('/').filter(Boolean);
  return `<div class="crumbs inline">${[`<button data-act="${act}" data-p="/">${icon('house')}</button>`, ...parts.map((x, i) => `<button data-act="${act}" data-p="/${parts.slice(0, i + 1).join('/')}/">${esc(x)}</button>`)].join(icon('chevron-right', 'crumb-sep'))}</div>`;
};
function filesCard(title, ic) {
  return `<div class="section-title">${icon(ic)}${esc(title)}</div>
    ${crumbs(L.path, 'pc-go')}
    <div class="file-tools">
      <button class="btn small ghost" data-act="pc-upload">${icon('upload')}${esc(t('Upload'))}</button>
      <button class="btn small ghost" data-act="pc-mkdir">${icon('folder-plus')}${esc(t('New folder'))}</button>
      ${isDesktop() ? `<button class="btn small ghost" data-act="pc-open-folder">${icon('external-link')}${esc(t('Open in Explorer'))}</button>` : ''}
      <input type="file" id="pc-up" multiple hidden><input type="file" id="pc-up-photo" accept="image/*,video/*" multiple hidden><input type="file" id="pc-up-cam" accept="image/*" capture="environment" hidden><input type="file" id="pc-scan" accept="image/*" capture="environment" multiple hidden>
    </div>
    ${L.error ? `<div class="notice warn">${icon('circle-alert')}<span>${esc(t(L.error))}</span></div>` : ''}
    ${!L.files ? skeleton(3) : L.files.length ? `<div class="card">${L.files.slice().sort((a, b) => (b.isDir - a.isDir) || a.name.localeCompare(b.name)).map((f) => fileRow(f, ['pc-go', 'pc-open'], 'pc-menu')).join('')}</div>` : emptyState('folder', t('This folder is empty'))}`;
}

function aiCard() {
  const ai = L.ai;
  const models = ai?.models || [];
  const usingPc = !!store.aiKeys().pc;
  if (!isDesktop()) {
    return `<div class="section-title">${icon('cpu')}${esc(t('AI on your PC'))}</div>
      <div class="card pad-card"><p class="hint">${esc(ai?.available ? t('Your PC runs {n} AI models. They are free, private and work without internet.', { n: models.length }) : t('No local AI on the PC yet. Set it up in Lessn on the PC (Phone page → AI on this PC).'))}</p>
      ${ai?.available && models.length ? `<button class="btn" data-act="pc-use-ai">${icon('sparkles')}${esc(usingPc ? t('Using the PC\'s AI') : t('Use the PC\'s AI'))}</button>` : ''}</div>`;
  }
  return `<div class="section-title">${icon('cpu')}${esc(t('AI on this PC'))}</div>
    <div class="card pad-card">
      ${ai == null ? skeleton(1) : ai.available ? `<p class="hint">${esc(t('Ollama is running. Your phone and this PC can use these models for free, privately and without internet.'))}</p>
        ${models.length ? `<div class="card">${models.map((m) => `<div class="row"><span class="row-ic">${icon('cpu')}</span><span class="row-text"><b>${esc(m)}</b></span><button class="icon-btn" data-act="pc-ai-del" data-m="${esc(m)}" aria-label="${esc(t('Delete'))}">${icon('trash-2')}</button></div>`).join('')}</div>` : ''}
        <div class="section-title small">${esc(t('Download a model'))}</div>
        <div class="model-grid">${SUGGESTED_MODELS.map(([id, name, sz, why]) => `<button class="model-card ${models.some((m) => m.startsWith(id)) ? 'have' : ''}" data-act="pc-ai-pull" data-m="${id}"><b>${esc(name)}</b><small>${esc(t(why))}</small><em>${esc(sz)}</em></button>`).join('')}
          <button class="model-card" data-act="pc-ai-pull" data-m=""><b>${esc(t('Other model…'))}</b><small>ollama.com/library</small></button></div>
        <div id="ai-pull">${pullHtml()}</div>
        ${models.length ? `<button class="btn" data-act="pc-use-ai">${icon('sparkles')}${esc(usingPc ? t('Using the PC\'s AI') : t('Use it as an AI helper'))}</button>` : ''}`
      : `<p class="hint">${esc(t('Run AI on this PC for free and without internet: install Ollama, then download a model here. Your phone can use it too.'))}</p>
        <button class="btn" data-act="pc-ollama">${icon('download')}${esc(t('Get Ollama (free)'))}</button>
        <button class="btn small ghost center-btn" data-act="pc-ai-refresh">${icon('refresh-cw')}${esc(t('Check again'))}</button>`}
    </div>`;
}

export function viewPC() {
  if (!started) startLink();
  if (!L.loaded) { L.loaded = true; setTimeout(refreshPC, 0); }
  return isDesktop() ? viewDesktop() : viewPhone();
}

function viewPhone() {
  const c = conf();
  const share = readShare();
  if (!c) {
    return `<div class="pad">
      <div class="link-hero"${stagger(0)}><span class="link-ic">${icon('monitor')}${icon('arrow-left-right')}${icon('smartphone')}</span>
        <h2>${esc(t('Connect your PC'))}</h2><p>${esc(t('Open your PC\'s files on the phone, show the phone\'s files on the PC, sync homework, notes and chats, and use AI running on your PC.'))}</p></div>
      <div class="card pad-card steps"${stagger(1)}><p><b>1.</b> ${esc(t('Install Lessn on your Windows PC and open the "Phone" page there.'))}</p><p><b>2.</b> ${esc(t('Same Wi-Fi: search for your PC and type the 6-digit code.'))}</p><p><b>3.</b> ${esc(t('Different networks (e.g. mobile data): tap "Connect over the internet" and type the longer internet code.'))}</p></div>
      ${hasNative() ? `<button class="btn"${stagger(2)} data-act="pc-search" ${L.searching ? 'disabled' : ''}>${icon(L.searching ? 'refresh-cw' : 'search', L.searching ? 'spin-ic' : '')}${esc(L.searching ? t('Searching…') : t('Search for my PC'))}</button>` : ''}
      <button class="btn ${hasNative() ? 'ghost' : ''}"${stagger(2)} data-act="pc-internet" ${L.pairing ? 'disabled' : ''}>${icon(L.pairing ? 'refresh-cw' : 'globe', L.pairing ? 'spin-ic' : '')}${esc(L.pairing ? t('Connecting…') : t('Connect over the internet'))}</button>
      ${L.found ? (L.found.length ? `<div class="card"${stagger(3)}>${L.found.map((p) => `<button class="row" data-act="pc-pair" data-a="${esc(`${p.address}:${p.port}`)}"><span class="row-ic">${icon('monitor')}</span><span class="row-text"><b>${esc(p.name)}</b><small>${esc(p.address)}</small></span>${icon('chevron-right', 'row-chev')}</button>`).join('')}</div>`
        : `<p class="hint center">${esc(t('No PC found. Is Lessn open on the PC? You can also type its address.'))}</p>`) : ''}
      ${srvReady() ? `<div class="section-title"${stagger(3)}>${icon('server')}${esc(t('PCs on your Lessn account'))}</div>
        <div class="card"${stagger(3)}>${(L.srvDevs || []).filter((x) => x.role === 'pc').map((p) => `<button class="row" data-act="pc-srv" data-id="${esc(p.id)}"><span class="row-ic tint" style="--c:#30a46c">${icon('monitor')}</span><span class="row-text"><b>${esc(p.name)}</b><small>${esc(t('Online · connects through the Lessn server, on any network'))}</small></span>${icon('chevron-right', 'row-chev')}</button>`).join('') || `<div class="row"><span class="row-text"><small>${esc(L.srvDevs ? t('No PC online. Open Lessn on the PC and sign in there with the same Lessn account.') : t('Searching…'))}</small></span></div>`}</div>`
        : `<p class="hint center"${stagger(3)}>${esc(t('Tip: sign in to the same Lessn account on the phone and the PC, then they always find each other through the Lessn server.'))}</p>`}
      ${hasNative() ? `<button class="link center" data-act="pc-manual">${esc(t('Enter the address myself'))}</button>` : ''}
    </div>`;
  }
  const last = lastSync();
  return `<div class="pad">
    <div class="card pc-card"${stagger(0)}><span class="pc-ic ${L.online ? 'on' : ''}">${icon('monitor')}</span><div><b>${esc(c.name || 'PC')}</b><small>${esc(L.online ? (L.via === 'server' ? t('Connected through the Lessn server') : L.via === 'internet' ? t('Connected over the internet') : t('Connected over Wi-Fi')) : t('Not reachable right now'))}${c.base && L.via === 'wifi' ? ` · ${esc(c.base.replace(/^https?:\/\//, ''))}` : ''}</small>
      ${!c.rid && !c.server ? `<small class="warn-text">${esc(t('Open Lessn on the PC once while on the same Wi-Fi to turn on the internet link.'))}</small>` : ''}</div>
      <button class="icon-btn" data-act="pc-sync" aria-label="${esc(t('Sync now'))}">${icon('refresh-cw', L.syncing ? 'spin-ic' : '')}</button></div>
    <div class="card"${stagger(1)}>
      ${toggle('pcSync', t('Sync with this PC'), last ? t('Last synced {time}', { time: when(last) }) : t('Homework, notes, chats, summaries, grades and settings'))}
      ${toggle('pcSyncSecrets', t('Also sync logins and AI keys'), t('So Lessn on the PC signs in by itself'))}
    </div>
    ${inboxCard()}
    ${hasNative() ? `<div class="section-title">${icon('smartphone')}${esc(t('Phone files on the PC'))}</div>
    <div class="card"${stagger(2)}>${share ? `<div class="row"><span class="row-ic">${icon('folder')}</span><span class="row-text"><b>${esc(share.name)}</b><small>${esc(t('The PC can open, add and delete files here while Lessn is open.'))}</small></span><button class="btn small ghost" data-act="pc-share-stop">${esc(t('Stop'))}</button></div>`
      : `<button class="row" data-act="pc-share"><span class="row-ic">${icon('folder-plus')}</span><span class="row-text"><b>${esc(t('Share a folder with the PC'))}</b><small>${esc(t('e.g. Download, Documents or DCIM (photos)'))}</small></span>${icon('chevron-right', 'row-chev')}</button>`}</div>` : ''}
    ${filesCard(t('Files on {name}', { name: c.name || 'PC' }), 'monitor')}
    ${aiCard()}
    <button class="btn small ghost center-btn danger-text" data-act="pc-unlink">${icon('log-out')}${esc(t('Disconnect'))}</button>
  </div>`;
}

function viewDesktop() {
  const st = L.status;
  const code = L.code;
  const dev = st?.devices || [];
  const srvPhone = String(L.phone || '').startsWith('srv:') ? (L.srvDevs || []).find((d) => `srv:${d.id}` === L.phone) || { id: L.phone, name: t('Phone') } : null;
  const cur = srvPhone || dev.find((d) => d.id === L.phone);
  return `<div class="pad desk-grid">
    <div class="col">
      <div class="section-title">${icon('smartphone')}${esc(t('Connect a phone'))}</div>
      <div class="card pad-card pair-card">
        <p class="hint">${esc(t('In Lessn on your phone: Menu → PC → Search for my PC, then type this code:'))}</p>
        <div class="pair-code">${esc(code ? `${code.code.slice(0, 3)} ${code.code.slice(3)}` : '··· ···')}</div>
        <small class="hint">${esc(code ? t('Address: {a}', { a: (code.addresses || []).map((a) => `${a}:${code.port}`).join(' · ') || '–' }) : '')}</small>
        ${code?.internet ? `<div class="net-code"><small>${icon('globe', 'mini')}${esc(t('Phone on another network? In Lessn on the phone: Connect over the internet, then type:'))}</small><b class="sel">${esc(code.internet)}</b></div>` : ''}
        <button class="btn small ghost" data-act="pc-newcode">${icon('refresh-cw')}${esc(t('New code'))}</button>
      </div>
      ${fwCard()}
      <div class="section-title">${icon('smartphone')}${esc(t('Linked phones'))}</div>
      <div class="card">${dev.length ? dev.map((d) => `<div class="row"><span class="row-ic ${d.online ? 'tint' : ''}" style="--c:#30a46c">${icon('smartphone')}</span><span class="row-text"><b>${esc(d.name)}</b><small>${esc(d.online ? [d.via === 'internet' ? t('Online over the internet') : t('Online over Wi-Fi'), d.sharing ? t('shares a folder') : ''].filter(Boolean).join(' · ') : t('Offline (open Lessn on the phone)'))}</small></span>
        ${d.sharing ? `<button class="btn small ghost" data-act="ph-open" data-id="${d.id}">${icon('folder')}${esc(t('Files'))}</button>` : ''}
        <button class="icon-btn" data-act="ph-unpair" data-id="${d.id}" aria-label="${esc(t('Remove'))}">${icon('x')}</button></div>`).join('') : `<div class="row"><span class="row-text"><small>${esc(t('No phone linked yet.'))}</small></span></div>`}</div>
      ${srvReady() ? `<div class="section-title">${icon('server')}${esc(t('Phones on your Lessn account'))}</div>
      <div class="card">${(L.srvDevs || []).filter((x) => x.role === 'phone').map((d) => `<div class="row"><span class="row-ic tint" style="--c:#30a46c">${icon('smartphone')}</span><span class="row-text"><b>${esc(d.name)}</b><small>${esc(t('Online through the Lessn server'))}</small></span>
        <button class="btn small ghost" data-act="ph-open" data-id="srv:${esc(d.id)}">${icon('folder')}${esc(t('Files'))}</button><button class="icon-btn" data-act="ph-text" data-id="${esc(d.id)}" aria-label="${esc(t('Send text'))}">${icon('send')}</button></div>`).join('') || `<div class="row"><span class="row-text"><small>${esc(t('No phone online. Open Lessn on the phone and sign in with the same Lessn account; it connects through the server, on any network.'))}</small></span></div>`}</div>` : ''}
      ${cur ? `<div class="section-title">${icon('folder')}${esc(t('Files on {name}', { name: cur.name }))}</div>
        ${crumbs(L.phonePath, 'ph-go')}
        <div class="file-tools"><button class="btn small ghost" data-act="ph-send">${icon('upload')}${esc(t('Send files to the phone'))}</button></div>
        ${L.phoneError ? `<div class="notice warn">${icon('circle-alert')}<span>${esc(L.phoneError)}</span></div>` : ''}
        ${!L.phoneFiles ? skeleton(3) : L.phoneFiles.length ? `<div class="card">${L.phoneFiles.map((f) => fileRow(f, ['ph-go', 'ph-file'], 'ph-del')).join('')}</div>` : emptyState('folder', t('This folder is empty'))}` : ''}
      ${dev.length || L.inbox.length || (L.srvDevs || []).some((x) => x.role === 'phone') ? inboxCard() : ''}
      <div class="section-title">${icon('settings-2')}${esc(t('This PC'))}</div>
      <div class="card">
        <button class="row toggle-row" data-act="pc-relay"><span class="row-text"><b>${esc(t('Internet link'))}</b><small>${esc(st?.relay?.on === false ? t('Off: phones only connect on the same Wi-Fi') : st?.relay?.status === 'on' ? t('Ready: phones can connect from any network (end-to-end encrypted)') : st?.relay?.status === 'error' ? t('No connection to the relay ({e}). Check the internet.', { e: st.relay.error || '?' }) : t('Connecting…'))}</small></span><span class="switch ${st?.relay?.on !== false ? 'on' : ''}"><i></i></span></button>
        ${st?.relay?.on !== false ? `<button class="row" data-act="pc-relay-server"><span class="row-ic">${icon('server')}</span><span class="row-text"><b>${esc(t('Relay server'))}</b><small>${esc(st?.relay?.server || 'https://ntfy.sh')}</small></span>${icon('chevron-right', 'row-chev')}</button>` : ''}
        <button class="row toggle-row" data-act="pc-autostart"><span class="row-text"><b>${esc(t('Start with Windows'))}</b><small>${esc(t('Lessn starts in the tray, so your phone can always reach the PC'))}</small></span><span class="switch ${L.auto ? 'on' : ''}"><i></i></span></button>
        <div class="row"><span class="row-text"><b>${esc(t('Closing the window'))}</b><small>${esc(t('Lessn keeps running in the hidden icons of the taskbar. Right-click the icon → Quit Lessn to close it completely.'))}</small></span></div>
        <button class="row" data-act="pc-quit"><span class="row-ic">${icon('log-out')}</span><span class="row-text"><b>${esc(t('Quit Lessn'))}</b></span></button>
      </div>
    </div>
    <div class="col">
      ${filesCard(t('Shared folder on this PC'), 'folder')}
      <p class="hint">${esc(st?.sharedDir || '')} · <button class="link" data-act="pc-choose-dir">${esc(t('Change'))}</button></p>
      ${aiCard()}
    </div>
  </div>`;
}

function fwCard() {
  const fw = L.fw;
  if (!fw || fw.ok !== false) return '';
  return `<div class="notice warn fw-card">${icon('shield-alert')}<span><b>${esc(t('Windows Firewall blocks your phone'))}</b><br>${esc(fw.blocked ? t('Lessn was blocked in the firewall (probably the Windows question was cancelled).') : t('Your network is set to "Public", so Windows blocks phones on the Wi-Fi.'))}
    <button class="btn small" data-act="pc-fw-fix">${icon('shield-check')}${esc(t('Fix it (asks for admin rights)'))}</button></span></div>`;
}
async function checkFirewall() { try { L.fw = await D().invoke('firewallCheck'); paint(); } catch { /* not windows */ } }

/** Click handler for everything on this screen. Returns true when it handled the action. */
export function linkAction(act, d, el) {
  const A = {
    'pc-search': discover, 'pc-srv': () => pairServer(d.id), 'ph-text': () => sendText('', d.id), 'pc-internet': pairInternet, 'pc-text': () => sendText(),
    'pc-text-copy': () => { const x = L.inbox[Number(d.i)]; if (x) navigator.clipboard?.writeText(x.text).then(() => toast(t('Copied')), () => {}); },
    'pc-text-open': () => { const x = L.inbox[Number(d.i)]; if (x) native.openUrl(x.text.trim()); },
    'pc-fw-fix': async () => { toast(t('Confirm the Windows question (admin rights)…')); L.fw = await D().invoke('firewallFix'); toast(L.fw?.ok ? t('Firewall fixed. Try connecting the phone again.') : t('Not fixed. Did you allow the Windows question?'), L.fw?.ok ? '' : 'err'); paint(); },
    'pc-relay-server': async () => {
      const v = await uiPrompt(t('Relay server for the internet link (an ntfy server). Leave empty for ntfy.sh. Phones that use another server must be connected on the same Wi-Fi once.'), L.status?.relay?.server || 'https://ntfy.sh', { placeholder: 'https://ntfy.sh' });
      if (v == null) return;
      await D().invoke('hubRelay', { server: v.trim() || 'https://ntfy.sh' }); refreshPC();
    },
    'pc-relay': async () => { await D().invoke('hubRelay', { on: L.status?.relay?.on === false }); refreshPC(); }, 'pc-pair': () => pairWith(d.a), 'pc-manual': pairManual, 'pc-unlink': unlinkPC, 'pc-sync': () => syncNow(false),
    'pc-go': () => loadPcFiles(d.p), 'pc-open': () => { closeSheet(true); openPcFile(d.p); }, 'pc-menu': () => pcFileMenu(d.p), 'pc-rename': () => pcRename(d.p), 'pc-delete': () => pcDelete(d.p),
    'pc-mkdir': pcMkdir, 'pc-upload': () => (isDesktop() ? desktopUpload() : pcUploadMenu()), 'pc-share': chooseShare, 'pc-share-stop': stopShare,
    'pc-use-ai': usePcAI, 'pc-ai-pull': () => pullModel(d.m), 'pc-ai-del': () => deleteModel(d.m), 'pc-ai-refresh': loadAI,
    'pc-ollama': () => native.openUrl('https://ollama.com/download/windows'),
    'pc-newcode': async () => { L.code = await D().invoke('hubNewCode'); paint(); },
    'pc-open-folder': () => D().invoke('openSharedDir'), 'pc-choose-dir': async () => { L.status = await D().invoke('chooseSharedDir'); loadPcFiles('/'); },
    'pc-autostart': async () => { L.auto = await D().invoke('autostart', { on: !L.auto }); paint(); },
    'pc-quit': () => D().invoke('quit'),
    'ph-open': () => openPhone(d.id), 'ph-go': () => loadPhone(d.p), 'ph-file': () => openPhoneFile(d.p), 'ph-del': () => deletePhoneFile(d.p), 'ph-send': sendToPhone,
    'ph-unpair': async () => { if (await uiConfirm(t('Remove this phone?'), { danger: true, ok: t('Remove') })) { await D().invoke('hubUnpair', { id: d.id }); if (L.phone === d.id) L.phone = null; refreshPC(); } },
  };
  if (!A[act]) return false;
  Promise.resolve(A[act]()).catch((e) => toast(cleanErr(e), 'err'));
  return true;
}
/** File inputs on this screen. */
export function linkInput(el) {
  if (['pc-up', 'pc-up-photo', 'pc-up-cam'].includes(el.id)) { pcUpload(el.files); el.value = ''; return true; }
  if (el.id === 'pc-scan') { pcScan([...el.files]); el.value = ''; return true; }
  return false;
}
async function desktopUpload() {
  // on the PC the shared folder is local: copy chosen files in through the hub
  const files = await D().invoke('pickFiles', { multi: true });
  for (const f of files) {
    try { await putBytes(f.name, await D().invoke('readLocal', { path: f.path })); } catch (e) { toast(cleanErr(e), 'err'); }
  }
  if (files.length) { loadPcFiles(L.path, false); toast(t('Uploaded')); }
}
export const pcConf = conf;
