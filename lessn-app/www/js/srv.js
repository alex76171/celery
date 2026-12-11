// Connection to the Lessn server: address (build option + setting), online check, app updates,
// Lessn accounts (restore everything on a new phone), account sync with encrypted secrets, live events.
// Features that need the server are hidden or greyed out when it is not set, offline or turned off.
import { S, t, esc, icon, toast, openSheet, closeSheet, rerenderSheet, uiConfirm, uiPrompt, store, toggle, fmt, emptyState, openMenu } from './core.js';
import { native, hasNative } from './native.js';
import { SERVER_URL } from './config.js';
import { syncOnce, markAllForSync } from './sync.js';
import { render } from './app.js';

const APP_VERSION = () => import('./core.js').then((m) => m.VERSION);
const isDesktop = () => !!window.Capacitor?.isDesktop;
export const isIOSApp = () => window.Capacitor?.getPlatform?.() === 'ios';
export const platform = () => (isDesktop() ? 'windows' : isIOSApp() ? 'ios' : hasNative() ? 'android' : 'web');
const ACC = 'lessn:srv';                     // device-only: { session, me, key, server }
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

// There is one Lessn server for everyone; its address is built into the app (lessn.config.json), not set by users.
export const serverUrl = () => String(window.__LESSN_SERVER || SERVER_URL || '').trim().replace(/\/+$/, '');
const ST = { checked: false, online: false, info: null, outdated: false, update: null, checking: null, lastCheck: 0 };
export const srvState = () => ST;
/** Server set, reachable and not blocked by an old app version. */
export const srvOn = () => !!serverUrl() && ST.online && !ST.outdated;
/** A server feature is usable (messenger, gallery, classes, accounts, calls, sync). */
export const has = (f) => srvOn() && ST.info?.features?.[f] !== false;
/** Why a feature can't be used right now (for greyed-out buttons). */
export function whyNot(f) {
  if (!serverUrl()) return t('Not available in this version of Lessn.');
  if (!ST.checked || ST.checking) return t('Connecting to the server…');
  if (ST.outdated) return t('Update Lessn to use this.');
  if (!ST.online) return t('The Lessn server is not reachable right now.');
  if (ST.info?.features?.[f] === false) return t('Turned off on this server.');
  return '';
}
export const account = () => read(ACC, null);
export const signedIn = () => !!account()?.session && account()?.server === serverUrl();

// ------------------------------------------------------------ requests
export async function api(path, { method = 'GET', body, raw, headers = {}, auth = true, timeout = 30000 } = {}) {
  const base = serverUrl();
  if (!base) throw new Error(t('Not available in this version of Lessn.'));
  const a = account();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  let r;
  try {
    r = await fetch(base + path, {
      method, signal: ctl.signal, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), 'X-Lessn-Version': await APP_VERSION(), 'X-Lessn-Platform': platform(), ...(auth && a?.session && a.server === base ? { Authorization: `Bearer ${a.session}` } : {}), ...headers },
    });
  } catch { ST.online = false; throw new Error(t('The Lessn server is not reachable right now.')); } finally { clearTimeout(timer); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 426) { ST.outdated = true; ST.update = j.update || ST.update; showUpdate(true); throw new Error(t('Update Lessn to use this.')); }
  if (r.status === 401 && auth && a?.session) { write(ACC, { ...a, session: '' }); throw new Error(t('Please sign in to your Lessn account again.')); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  ST.online = true;
  return j;
}
/** URL for files (images in chats…) — the session goes in the address because <img> can't send headers. */
export const fileUrl = (id) => `${serverUrl()}/api/files/${id}?t=${encodeURIComponent(account()?.session || '')}`;

// ------------------------------------------------------------ online check, notices, defaults, updates
export async function checkServer(force = false) {
  if (!serverUrl()) { Object.assign(ST, { checked: true, online: false, info: null }); return ST; }
  if (ST.checking) return ST.checking;
  if (!force && Date.now() - ST.lastCheck < 60000) return ST;
  ST.checking = (async () => {
    try {
      const info = await api('/api/info', { auth: false, timeout: 9000 });
      Object.assign(ST, { online: true, info });
      applyDefaults(info.defaults);
      if (info.motd && localStorage.getItem('lessn:motd') !== info.motd) { localStorage.setItem('lessn:motd', info.motd); notice(info.motd); }
    } catch { ST.online = false; }
    ST.checked = true; ST.lastCheck = Date.now(); ST.checking = null;
    return ST;
  })();
  const r = await ST.checking;
  if (S.api) render();
  return r;
}
/** The admin's default settings: used once, for things this device never changed. */
function applyDefaults(d) {
  if (!d || typeof d !== 'object' || !Object.keys(d).length) return;
  const key = JSON.stringify(d);
  if (localStorage.getItem('lessn:srvDefaults') === key) return;
  localStorage.setItem('lessn:srvDefaults', key);
  // a fresh install takes all defaults; otherwise only settings this device never saved
  const fresh = !S.settings.onboarded;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('lessn:settings') || '{}'); } catch { /* none */ }
  for (const [k, v] of Object.entries(d)) if (fresh || !(k in saved)) S.settings[k] = v;
  store.saveSettings(S.settings);
  import('./core.js').then((m) => m.applyTheme());
}
export function notice(text) {
  if (!text) return;
  const el = document.createElement('div');
  el.className = 'srv-notice';
  el.innerHTML = `${icon('megaphone')}<span>${esc(text)}</span><button aria-label="${esc(t('Close'))}">${icon('x')}</button>`;
  el.querySelector('button').onclick = () => el.remove();
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 30);
}
export async function checkUpdates({ quiet = true } = {}) {
  if (!serverUrl() || platform() === 'web') return null;
  try {
    const v = await APP_VERSION();
    const u = await api(`/api/updates?platform=${platform()}&version=${encodeURIComponent(v)}`, { auth: false });
    ST.update = u;
    if (u.blocked) ST.outdated = true;
    if (u.update) {
      const seen = localStorage.getItem('lessn:updSeen');
      if (!quiet || u.required || u.blocked || seen !== u.latest) showUpdate(u.required || u.blocked);
    } else if (!quiet) toast(t('Lessn is up to date ({v})', { v }));
    return u;
  } catch (e) { if (!quiet) toast(t(e.message), 'err'); return null; }
}
let updOpen = false;
export function showUpdate(required = false) {
  const u = ST.update;
  if (!u?.latest || updOpen) return;
  updOpen = true;
  localStorage.setItem('lessn:updSeen', u.latest);
  openSheet(() => `<div class="upd">
      <span class="upd-ic">${icon('download')}</span>
      <h2>${esc(t('Update available'))}</h2>
      <p>${esc(t('Lessn {v} is ready.', { v: u.latest }))}${u.size ? ` <small>${(u.size / 1e6).toFixed(0)} MB</small>` : ''}</p>
      ${required ? `<div class="notice warn">${icon('triangle-alert')}<span>${esc(t('This update is needed: until you install it, your account, messenger, class sharing and the design gallery are paused.'))}</span></div>` : ''}
      ${u.notes ? `<div class="card upd-notes"><b>${esc(t("What's new"))}</b><p>${esc(u.notes)}</p></div>` : ''}
      <div id="upd-prog" class="upd-prog hidden"><i></i><small></small></div>
      <button class="btn" data-act="srv-update">${icon('download')}${esc(t('Update now'))}</button>
      <button class="btn ghost" data-act="close-sheet">${esc(required ? t('Later (online features stay paused)') : t('Later'))}</button>
    </div>`, { onClose: () => { updOpen = false; } });
}
export async function installUpdate() {
  const u = ST.update;
  if (!u?.url) return;
  const url = /^https?:/.test(u.url) ? u.url : serverUrl() + u.url;
  const prog = (done, total) => { const el = document.getElementById('upd-prog'); if (!el) return; el.classList.remove('hidden'); el.querySelector('i').style.setProperty('--p', `${Math.round(done / total * 100)}%`); el.querySelector('small').textContent = `${Math.round(done / total * 100)} %`; };
  try {
    if (platform() === 'android') {
      const sub = window.Capacitor?.Plugins?.LessnNative?.addListener?.('updateProgress', (p) => prog(p.done, p.total));
      toast(t('Downloading the update…'));
      await native.installUpdate({ url });
      (await sub)?.remove?.();
      toast(t('Tap "Install" to finish the update.'));
    } else if (platform() === 'ios') {
      // iPhone apps can't install themselves: the .ipa opens in Safari for AltStore / Sideloadly
      window.open(url, '_blank');
      toast(t('Install the new version with the app you used to install Lessn (AltStore, SideStore, Sideloadly).'));
    } else if (platform() === 'windows') {
      window.lessnHubEvents?.push((ev) => { if (ev.type === 'update-progress') prog(ev.data.done, ev.data.total); });
      toast(t('Downloading the update…'));
      await window.lessnDesktop.invoke('installUpdate', { url });
    } else location.reload();
  } catch (e) {
    if (e.message === 'permission') toast(t('Allow "Install unknown apps" for Lessn, then tap Update again.'), 'err');
    else toast(t(e.message), 'err');
  }
}

// ------------------------------------------------------------ encrypted backup of logins and AI keys (only this account's password can open it)
const SECRET_KEYS = ['account', 'iserv', 'aikeys'];
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function deriveKey(password, accountId) {
  // pages served over plain http (the web app on the server) have no WebCrypto: then logins/AI keys are not backed up
  if (!globalThis.crypto?.subtle) return null;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(`lessn-backup:${accountId}`), iterations: 210000 }, base, 256);
  return b64(bits);
}
const aesKey = async () => crypto.subtle.importKey('raw', unb64(account().key), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function seal(v) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), new TextEncoder().encode(JSON.stringify(v)));
  return { lessnEnc: 1, iv: b64(iv), d: b64(ct) };
}
async function unseal(v) {
  if (!v?.lessnEnc) return v;
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(v.iv) }, await aesKey(), unb64(v.d));
  return JSON.parse(new TextDecoder().decode(pt));
}

// ------------------------------------------------------------ account sync (settings, homework, notes, chats, customization… and encrypted secrets)
const SY = { busy: false, last: Number(localStorage.getItem('lessn:srvsync:last') || 0) };
export async function syncAccount(quiet = true) {
  if (!signedIn() || !has('sync') || SY.busy) return [];
  SY.busy = true;
  try {
    const backup = S.settings.backupSecrets !== false && !!account().key;
    const changed = await syncOnce((p, o) => api(p, { method: o.method, body: JSON.parse(o.body) }), {
      secrets: backup, ns: 'srvsync',
      encode: async (name, v) => (SECRET_KEYS.includes(name) && v != null ? seal(v) : v),
      decode: async (name, v) => (SECRET_KEYS.includes(name) ? unseal(v) : v),
    });
    SY.last = Date.now();
    if (changed.length) {
      S.settings = store.settings();
      (await import('./core.js')).applyTheme();
      if (S.api) render();
      if (!quiet) toast(t('Synced'));
    } else if (!quiet) toast(t('Everything is up to date'));
    return changed;
  } catch (e) { if (!quiet) toast(t(e.message), 'err'); return []; } finally { SY.busy = false; }
}

// ------------------------------------------------------------ sign up / sign in
/** The student's class from WebUntis (asks when WebUntis doesn't say). */
export async function classOfUser() {
  const api2 = S.api;
  if (!api2.sessionId) await api2.login();
  const id = api2.klasseId || S.account?.klasseId;
  let list = [];
  try { list = await api2.elements('classes'); } catch { /* teachers only */ }
  if (id && id > 0) { const k = list.find((x) => x.id === id); return { id, name: k?.name || S.account?.element?.label || String(id) }; }
  if (!list.length) return { id: null, name: '' };
  const pick = await new Promise((resolve) => openMenu(document.body, list.map((k) => [String(k.id), k.name]), '', (v) => resolve(Number(v)), t('Which class are you in?')));
  const k = list.find((x) => x.id === pick);
  return k ? { id: k.id, name: k.name } : { id: null, name: '' };
}
async function untisInfo() {
  const a = S.account;
  const k = await classOfUser();
  const token = await S.api.getToken().catch(() => null);
  return { server: String(a.server).replace(/^https?:\/\//, '').replace(/\/.*$/, ''), school: a.school, schoolName: a.schoolName, klasseId: k.id, klasseName: k.name, token: token || '', name: a.username };
}
const deviceName = () => (platform() === 'windows' ? 'Windows PC' : platform() === 'android' ? 'Android phone' : platform() === 'ios' || /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : 'Browser');
/** A stable id for this device (so the phone finds "its" PC again through the server). */
export function deviceId() {
  let id = localStorage.getItem('lessn:devId');
  if (!id) { id = `${platform()}-${crypto.getRandomValues(new Uint32Array(2)).join('')}`; localStorage.setItem('lessn:devId', id); }
  return id;
}
const keepLiveHidden = () => platform() === 'windows' || window.__lessnInCall; // the PC stays reachable from the tray
async function afterSignIn(j, password) {
  // class sharing starts right away (not only on the next app start)
  setTimeout(() => import('./classhub.js').then((m) => { m.startClassSync(); m.syncClass(); }).catch(() => {}), 500);
  setTimeout(() => import('./messenger.js').then((m) => m.configureChatNotifications()).catch(() => {}), 800);
  const key = await deriveKey(password, j.me.id);
  write(ACC, { session: j.session, me: j.me, key, server: serverUrl() });
  localStorage.removeItem('lessn:srvsync:seq'); localStorage.removeItem('lessn:srvsync:pushed');
}
export async function register(username, password) {
  const j = await api('/api/account/register', { method: 'POST', auth: false, body: { username, password, device: deviceName(), untis: await untisInfo() } });
  await afterSignIn(j, password);
  markAllForSync();
  await syncAccount(true);
  startLive();
  return j.me;
}
export async function login(username, password) {
  const j = await api('/api/account/login', { method: 'POST', auth: false, body: { username, password, device: deviceName() } });
  await afterSignIn(j, password);
  markAllForSync(true); // what is only on this device is uploaded; for everything else the account wins
  const changed = await syncAccount(true);
  startLive();
  return { me: j.me, changed };
}
export async function logout(all = false) {
  try { await api('/api/account/logout', { method: 'POST', body: all ? { all: true } : {} }); } catch { /* offline */ }
  write(ACC, null);
  stopLive();
  import('./messenger.js').then((m) => m.configureChatNotifications()).catch(() => {});
}

// ------------------------------------------------------------ live events (messenger, calls, notices)
const listeners = new Set();
export const onLive = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
let es = null;
export function startLive() {
  if (es || !signedIn() || !has('messenger') || (document.hidden && !keepLiveHidden())) return;
  const role = platform() === 'windows' ? 'pc' : platform() === 'android' || platform() === 'ios' ? 'phone' : 'web';
  const name = deviceName();
  es = new EventSource(`${serverUrl()}/api/events?t=${encodeURIComponent(account().session)}&dev=${encodeURIComponent(deviceId())}&role=${role}&name=${encodeURIComponent(name)}`);
  // (re)connected: anything missed while the app was in the background is loaded again
  es.onopen = () => { for (const fn of listeners) { try { fn({ type: 'reconnect' }); } catch { /* ignore */ } } };
  es.onmessage = (e) => {
    let ev; try { ev = JSON.parse(e.data); } catch { return; }
    if (ev.type === 'notice') notice(ev.text);
    if (ev.type === 'link-call') { answerLink(ev); return; }
    for (const fn of listeners) { try { fn(ev); } catch (err) { console.warn(err); } }
  };
  es.onerror = () => { if (es?.readyState === 2) { es = null; setTimeout(startLive, 5000); } };
}
export function stopLive() { es?.close(); es = null; }
window.__lessnLive = () => ({ es: es ? es.readyState : null, listeners: listeners.size, hidden: document.hidden });
document.addEventListener('visibilitychange', () => {
  // keep the line open while a call runs; otherwise only while the app is visible
  if (document.hidden) { if (!keepLiveHidden()) stopLive(); } else { startLive(); checkServer(); syncAccount(true); }
});

// ------------------------------------------------------------ phone ↔ PC through the server (same Lessn account)
/** Devices of this account that are online right now: [{ id, role: pc|phone|web, name }] (without this one). */
export async function linkDevices() {
  if (!signedIn() || !has('messenger')) return [];
  try { return (await api('/api/link/devices')).devices.filter((d) => d.id !== deviceId()); } catch { return []; }
}
/** Sends a request to another of my devices and waits for its answer. */
export async function linkCall(to, payload, timeout = 60000) {
  const j = await api('/api/link/call', { method: 'POST', body: { to, from: deviceId(), payload, timeout }, timeout: timeout + 5000 });
  return j.result;
}
// a function declaration (hoisted), because link.js registers itself while the modules are still loading
export function onLinkCall(fn) { window.__lessnLinkHandler = fn; }
async function answerLink(ev) {
  let result;
  try { result = window.__lessnLinkHandler ? await window.__lessnLinkHandler(ev.payload || {}, ev.from) : { error: 'Not ready' }; } catch (e) { result = { error: e.message || 'Error' }; }
  api('/api/link/reply', { method: 'POST', body: { id: ev.id, result }, timeout: 120000 }).catch(() => {});
}

// ------------------------------------------------------------ start
let started = false;
export async function startServer() {
  if (started) return;
  started = true;
  await checkServer(true);
  if (!srvOn()) { setInterval(() => checkServer(true), 5 * 60000); return; }
  checkUpdates();
  startLive();
  syncAccount(true);
  setInterval(() => { checkServer(); syncAccount(true); }, 3 * 60000);
  // the live line can drop (sleep, network change): open it again while the app is visible
  setInterval(() => { if (!es && (!document.hidden || keepLiveHidden())) startLive(); }, 15000);
  setInterval(() => checkUpdates(), 6 * 3600000);
  // push local changes soon after they happen
  import('./sync.js').then((m) => m.onLocalChange(() => syncAccount(true)));
}

// ------------------------------------------------------------ the account screen
const A = { busy: false, mode: 'signin', me: null, sessions: null, error: '' };
export function openAccount() {
  checkServer();
  if (signedIn()) loadMe();
  openSheet(accountSheet, { full: true });
}
async function loadMe() { try { const j = await api('/api/account/me'); A.me = j.me; A.sessions = j.sessions; write(ACC, { ...account(), me: j.me }); } catch (e) { A.error = e.message; } rerenderSheet(); }
function accountSheet() {
  if (!serverUrl() || !srvOn() || !has('accounts')) {
    return `<h2 class="sheet-title">${icon('user')}${esc(t('Lessn account'))}</h2>${emptyState('server', t('Not available'), whyNot('accounts'))}`;
  }
  if (!signedIn()) {
    const up = A.mode === 'signup';
    return `<h2 class="sheet-title">${icon('user')}${esc(t('Lessn account'))}</h2>
      <div class="acc-hero"><span class="acc-orb">${icon('user')}</span><p>${esc(t('With a Lessn account your settings, homework, notes, chats and designs are saved. On a new phone or after a reinstall you just sign in and skip the setup. You also get the messenger, class sharing and the design gallery.'))}</p></div>
      <div class="seg2"><button class="${up ? '' : 'on'}" data-act="acc-mode" data-m="signin">${esc(t('Sign in'))}</button><button class="${up ? 'on' : ''}" data-act="acc-mode" data-m="signup">${esc(t('Create account'))}</button></div>
      <div class="form">
        <label class="lbl">${esc(t('Username'))}</label><label class="input">${icon('user')}<input id="acc-user" autocomplete="username" autocapitalize="none" placeholder="max.muster" value="${esc(A.user || '')}"></label>
        <label class="lbl">${esc(t('Password'))}</label><label class="input">${icon('lock')}<input id="acc-pass" type="password" autocomplete="${up ? 'new-password' : 'current-password'}"></label>
        ${up ? `<label class="lbl">${esc(t('Repeat password'))}</label><label class="input">${icon('lock')}<input id="acc-pass2" type="password" autocomplete="new-password"></label>
          <p class="hint">${esc(t('Your name and class come from WebUntis. Your WebUntis password is never sent; logins and AI keys are backed up encrypted with your Lessn password.'))}</p>` : ''}
        ${A.error ? `<div class="notice warn">${icon('circle-alert')}<span>${esc(t(A.error))}</span></div>` : ''}
        <button class="btn" data-act="acc-submit" ${A.busy ? 'disabled' : ''}>${icon(A.busy ? 'refresh-cw' : up ? 'user-plus' : 'log-in', A.busy ? 'spin-ic' : '')}${esc(up ? t('Create account') : t('Sign in'))}</button>
      </div>
`;
  }
  const me = A.me || account().me;
  return `<h2 class="sheet-title">${icon('user')}${esc(t('Lessn account'))}</h2>
    <div class="acc-card" style="--c:${esc(me.color || 'var(--accent)')}"><span class="acc-av">${esc((me.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>
      <div><b>${esc(me.name)}</b><small>@${esc(me.username)} · ${esc(me.class || '')} · ${esc(me.school || '')}</small>${me.status ? `<em>${esc(me.status)}</em>` : ''}</div></div>
    <div class="card">
      <button class="row" data-act="acc-edit" data-k="name"><span class="row-ic">${icon('pencil')}</span><span class="row-text"><b>${esc(t('Name'))}</b><small>${esc(me.name)}</small></span></button>
      <button class="row" data-act="acc-edit" data-k="username"><span class="row-ic">${icon('user')}</span><span class="row-text"><b>${esc(t('Username'))}</b><small>@${esc(me.username)}</small></span></button>
      <button class="row" data-act="acc-edit" data-k="status"><span class="row-ic">${icon('message-square')}</span><span class="row-text"><b>${esc(t('Status'))}</b><small>${esc(me.status || t('e.g. Studying for the maths test'))}</small></span></button>
      <button class="row" data-act="acc-edit" data-k="bio"><span class="row-ic">${icon('info')}</span><span class="row-text"><b>${esc(t('About me'))}</b><small>${esc(me.bio || '–')}</small></span></button>
      <label class="row"><span class="row-ic">${icon('palette')}</span><span class="row-text"><b>${esc(t('Profile color'))}</b></span><input type="color" id="acc-color" value="${esc(me.color || '#5b6cff')}"></label>
    </div>
    <div class="section-title">${icon('refresh-cw')}${esc(t('Sync & backup'))}</div>
    <div class="card">
      <button class="row" data-act="acc-sync"><span class="row-ic">${icon('refresh-cw', SY.busy ? 'spin-ic' : '')}</span><span class="row-text"><b>${esc(t('Sync now'))}</b><small>${esc(SY.last ? t('Last synced {time}', { time: fmt(new Date(SY.last), { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' }) }) : t('Not synced yet'))}</small></span></button>
      ${toggle('backupSecrets', t('Back up logins and AI keys (encrypted)'), t('So a new phone signs in to WebUntis, IServ and AI by itself'))}
    </div>
    <div class="section-title">${icon('smartphone')}${esc(t('Devices'))}</div>
    <div class="card">${(A.sessions || []).map((s) => `<div class="row"><span class="row-ic">${icon(s.platform === 'windows' ? 'monitor' : s.platform === 'web' ? 'globe' : 'smartphone')}</span><span class="row-text"><b>${esc(s.device || s.platform)}${s.current ? ` · ${esc(t('this device'))}` : ''}</b><small>${esc(s.platform)} ${esc(s.version)} · ${esc(fmt(new Date(s.last_used), { day: 'numeric', month: 'short' }))}</small></span>${s.current ? '' : `<button class="icon-btn" data-act="acc-kick" data-id="${esc(s.id)}" aria-label="${esc(t('Sign out'))}">${icon('log-out')}</button>`}</div>`).join('') || `<div class="row"><small>${esc(t('Loading…'))}</small></div>`}</div>
    <div class="card">
      <button class="row" data-act="acc-password"><span class="row-ic">${icon('key-round')}</span><span class="row-text"><b>${esc(t('Change password'))}</b></span></button>
      <button class="row" data-act="acc-logout"><span class="row-ic">${icon('log-out')}</span><span class="row-text"><b>${esc(t('Sign out'))}</b></span></button>
      <button class="row danger" data-act="acc-delete"><span class="row-ic">${icon('trash-2')}</span><span class="row-text"><b>${esc(t('Delete account'))}</b><small>${esc(t('Deletes everything on the server'))}</small></span></button>
    </div>
`;
}
async function submitAccount() {
  const user = document.getElementById('acc-user')?.value.trim();
  const pass = document.getElementById('acc-pass')?.value || '';
  A.user = user || '';
  if (!user || !pass) { A.error = 'Enter username and password.'; rerenderSheet(); return; }
  if (A.mode === 'signup' && pass !== document.getElementById('acc-pass2')?.value) { A.error = 'The passwords are not the same.'; rerenderSheet(); return; }
  A.busy = true; A.error = ''; rerenderSheet();
  try {
    if (A.mode === 'signup') { await register(user, pass); toast(t('Account created. Welcome!')); } else { const r = await login(user, pass); toast(t('Signed in')); if (r.changed.includes('account') && !S.api) { location.reload(); return; } }
    loadMe();
  } catch (e) { A.error = e.message; }
  A.busy = false; rerenderSheet(); render();
}
/** Clicks on the account and server screens. */
export function srvAction(act, d, el) {
  const X = {
    'srv-update': installUpdate, 'srv-check-update': () => checkUpdates({ quiet: false }),
    'account': () => { closeSheet(true); openAccount(); },
    'acc-mode': () => { A.mode = d.m; A.error = ''; rerenderSheet(); },
    'acc-submit': submitAccount,
    'acc-sync': async () => { await syncAccount(false); rerenderSheet(); },
    'acc-logout': async () => { if (await uiConfirm(t('Sign out of your Lessn account on this device?'), { ok: t('Sign out') })) { await logout(); A.me = null; rerenderSheet(); render(); } },
    'acc-kick': async () => { await api('/api/account/logout', { method: 'POST', body: { id: d.id } }); loadMe(); },
    'acc-edit': async () => {
      const me = A.me || account().me;
      const v = await uiPrompt({ name: t('Name'), username: t('Username'), status: t('Status'), bio: t('About me') }[d.k], me[d.k] || '', { multiline: d.k === 'bio' });
      if (v == null) return;
      try { const j = await api('/api/account/me', { method: 'PATCH', body: { [d.k]: v.trim() } }); A.me = j.me; write(ACC, { ...account(), me: j.me }); rerenderSheet(); } catch (e) { toast(t(e.message), 'err'); }
    },
    'acc-password': async () => {
      const old = await uiPrompt(t('Current password'), '', { type: 'password' }); if (!old) return;
      const nw = await uiPrompt(t('New password (at least 8 characters)'), '', { type: 'password' }); if (!nw) return;
      try {
        await api('/api/account/password', { method: 'POST', body: { old, new: nw } });
        // re-encrypt the backup with the new password
        write(ACC, { ...account(), key: await deriveKey(nw, account().me.id) });
        markAllForSync(); await syncAccount(true);
        toast(t('Password changed. Other devices are signed out.'));
      } catch (e) { toast(t(e.message), 'err'); }
    },
    'acc-delete': async () => {
      if (!await uiConfirm(t('Delete your Lessn account and everything saved on the server? This cannot be undone.'), { danger: true, ok: t('Delete') })) return;
      const pw = await uiPrompt(t('Enter your password to confirm'), '', { type: 'password' }); if (!pw) return;
      try { await api('/api/account', { method: 'DELETE', body: { password: pw } }); write(ACC, null); stopLive(); import('./messenger.js').then((m) => m.configureChatNotifications()).catch(() => {}); toast(t('Account deleted')); closeSheet(); render(); } catch (e) { toast(t(e.message), 'err'); }
    },
  };
  if (!X[act]) return false;
  Promise.resolve(X[act](el)).catch((e) => toast(t(e.message), 'err'));
  return true;
}
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'acc-color') return;
  try { const j = await api('/api/account/me', { method: 'PATCH', body: { color: e.target.value } }); A.me = j.me; write(ACC, { ...account(), me: j.me }); rerenderSheet(); } catch (err) { toast(t(err.message), 'err'); }
});

/** Login screen: restore everything from a Lessn account (skips the setup). */
export async function restoreFromAccount(username, password) {
  await checkServer(true);
  if (!srvOn()) throw new Error(whyNot('accounts'));
  const r = await login(username, password);
  if (!localStorage.getItem('lessn:account')) throw new Error(t('Signed in, but this account has no WebUntis login saved yet. Sign in to WebUntis once; it is saved for next time.'));
  const s = store.settings(); s.onboarded = true; store.saveSettings(s);
  return r;
}
