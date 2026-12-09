// Lessn messenger (on the Lessn server, for everyone with a Lessn account):
// chats, groups, your class group, photos, files, voice messages, polls, replies, reactions, edit, delete, pin,
// read receipts, typing, online status, search, and calls / video calls / group meetings with screen sharing (WebRTC).
import { S, t, esc, icon, toast, openSheet, closeSheet, rerenderSheet, uiConfirm, uiPrompt, emptyState, skeleton, fmt, colorFor, $, openMenu } from './core.js';
import { render, setView } from './app.js';
import { api, signedIn, has, whyNot, account, fileUrl, onLive, startLive, openAccount, serverUrl } from './srv.js';
import { native, hasNative } from './native.js';
import { VERSION } from './core.js';

const M = { convs: null, cur: null, msgs: {}, reads: {}, deliv: {}, typing: {}, me: null, reply: null, edit: null, q: '', loading: false, more: {}, live: false, ice: null, tab: 'chats', calls: null, contacts: null };
const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉'];
const myId = () => M.me || account()?.me?.id;
const conv = (id = M.cur) => M.convs?.find((c) => c.id === id);
const initials = (n) => { const s = String(n || '?').trim(); if (/^\d{1,2}[a-z]?$/i.test(s) || /^(q\d|ef|k\d)$/i.test(s)) return s.toUpperCase(); return s.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'; };
const avatar = (name, color, online, cls = '') => `<span class="lm-av ${cls}" style="--c:${esc(color || colorFor(name || 'x'))}">${esc(initials(name))}${online ? '<i class="on"></i>' : ''}</span>`;
const timeOf = (ts) => { const d = new Date(ts); const today = new Date().toDateString() === d.toDateString(); return today ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : fmt(d, { day: 'numeric', month: 'short' }); };
const size = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

// ------------------------------------------------------------ data
async function loadConvs() {
  if (!signedIn() || !has('messenger') || M.loading) return;
  M.loading = true;
  try { const j = await api('/api/convs'); M.convs = j.convs; M.me = j.me; } catch (e) { if (!M.convs) M.convs = []; toast(t(e.message), 'err'); }
  M.loading = false;
  ensureLive();
  if (['msgs', 'msg-room', 'today'].includes(S.view)) render();
}
async function loadMessages(id, before) {
  const j = await api(`/api/convs/${id}/messages${before ? `?before=${before}` : ''}`);
  const cur = M.msgs[id] || [];
  M.msgs[id] = before ? [...j.messages.filter((m) => !cur.some((x) => x.id === m.id)), ...cur] : j.messages;
  M.more[id] = j.messages.length >= 60;
  M.reads[id] = Object.fromEntries(j.reads.map((r) => [r.account_id, r.last_read]));
  M.deliv[id] = Object.fromEntries(j.reads.map((r) => [r.account_id, Math.max(r.last_delivered || 0, r.last_read || 0)]));
}
/** Messages that came while the app was closed. */
async function catchUp(id) {
  const list = M.msgs[id] || [];
  const last = list[list.length - 1]?.id || 0;
  try { const j = await api(`/api/convs/${id}/messages?after=${last}`); if (!j.messages.length) return; for (const m of j.messages) upsertMsg(m); if (S.view === 'msg-room' && M.cur === id) { paintMsgs(); markRead(id); } } catch { /* offline */ }
}
function upsertMsg(m) {
  const list = M.msgs[m.conv];
  if (list) {
    const i = list.findIndex((x) => x.id === m.id);
    if (i >= 0) { m._k = list[i]._k; list[i] = m; } else {
      // my own message coming back from the server replaces its "sending…" copy in place (no jump)
      const tmp = m.from?.id === myId() ? list.findIndex((x) => x.pending && x.text === m.text && x.kind === m.kind) : -1;
      if (tmp >= 0) { m._k = list[tmp]._k; list[tmp] = m; } else list.push(m);
    }
  }
  const c = conv(m.conv);
  if (c && (!c.last || c.last.id <= m.id)) { c.last = m; c.updated = m.created; }
}
function ensureLive() {
  if (M.live) return;
  M.live = true;
  onLive(onEvent);
  startLive();
  // safety net: if the live line is down or a proxy holds the events back, look for new messages every few seconds
  setInterval(() => {
    if (document.hidden || !signedIn()) return;
    const st = window.__lessnLive?.().es;
    const open = st === 1;
    if (S.view === 'msg-room' && M.cur && M.msgs[M.cur] && (!open || Date.now() - (M.lastEv || 0) > 8000)) catchUp(M.cur);
    if (S.view === 'msgs' && (!open || Date.now() - (M.lastEv || 0) > 20000) && Date.now() - (M.convsAt || 0) > 15000) { M.convsAt = Date.now(); loadConvsQuiet(); }
    if (!open) startLive();
  }, 4000);
}
async function loadConvsQuiet() {
  if (M.loading) return;
  try {
    const j = await api('/api/convs');
    const sig = (l) => (l || []).map((c) => `${c.id}:${c.last?.id || 0}:${c.unread || 0}`).join(',');
    const changed = sig(j.convs) !== sig(M.convs);
    M.convs = j.convs; M.me = j.me;
    if (changed && S.view === 'msgs') render();
  } catch { /* offline */ }
}
function onEvent(ev) {
  M.lastEv = Date.now();
  switch (ev.type) {
    case 'hello': M.me = ev.me; M.ice = ev.iceServers; break;
    case 'reconnect': if (M.convs) { loadConvs(); if (M.cur && M.msgs[M.cur]) catchUp(M.cur); } flushOutbox(); break;
    case 'msg': {
      upsertMsg(ev.message);
      const c = conv(ev.message.conv);
      const mine = ev.message.from?.id === myId();
      if (!c) {
        // a new chat: load the list, then notify like for any other message
        M.loading = false;
        loadConvs().then(() => { const c2 = conv(ev.message.conv); if (c2 && !mine && !ev.muted && ev.message.kind !== 'system') { c2.unread = Math.max(c2.unread || 0, 1); notifyIncoming(c2, ev.message); } });
        return;
      }
      if (!mine) {
        if (M.cur === c.id && document.querySelector('.lm-room') && !atBottom()) { M.newBelow = (M.newBelow || 0) + 1; }
        if ((S.view === 'msg-room' || document.querySelector('.lm-split .lm-room')) && M.cur === c.id && !document.hidden) markRead(c.id);
        else { c.unread = (c.unread || 0) + 1; if (!c.me?.muted && !ev.muted && ev.message.kind !== 'system') notifyIncoming(c, ev.message); }
        delete M.typing[c.id];
      }
      M.convs.sort((a, b) => (b.me?.pinned - a.me?.pinned) || (b.updated - a.updated));
      paint(c.id);
      break;
    }
    case 'msg-update': upsertMsg(ev.message); paint(ev.message.conv); break;
    case 'read-self': { const c = conv(ev.conv); if (c) { c.unread = 0; paintList(); } break; }
    case 'delivered': { (M.deliv[ev.conv] ||= {})[ev.user] = ev.upto; if (M.cur === ev.conv) paintMsgs(); break; }
    case 'read': { (M.reads[ev.conv] ||= {})[ev.user] = ev.upto; if (M.cur === ev.conv) paintMsgs(); break; }
    case 'typing': {
      M.typing[ev.conv] = { name: ev.name, until: Date.now() + 4000 };
      paintTyping();
      setTimeout(paintTyping, 4200);
      break;
    }
    case 'presence': for (const c of M.convs || []) for (const m of c.members) if (m.id === ev.user) m.online = ev.online; paintList(); break;
    case 'conv': case 'conv-removed': loadConvs(); break;
    case 'call-ring': ring(ev); break;
    case 'call-join': case 'call-leave': case 'call-signal': case 'call-end': case 'call-decline': case 'call-state': callEvent(ev); break;
    default:
  }
}
const preview = (m) => (m.deleted ? t('Message deleted') : m.kind === 'image' ? `📷 ${t('Photo')}` : m.kind === 'voice' ? `🎤 ${t('Voice message')}` : m.kind === 'file' ? `📎 ${m.file?.name || t('File')}` : m.kind === 'video' ? `🎬 ${t('Video')}` : m.kind === 'poll' ? `📊 ${m.meta?.question || t('Poll')}` : m.kind === 'call' ? (m.meta?.missed ? `📞 ${t('Missed call')}` : `📞 ${m.meta?.video ? t('Video call') : t('Call')}`) : m.text);
let paintTimer = null;
const isDesk = () => document.documentElement.classList.contains('desktop');
/** PC: the chat list on the left is updated in place (the open chat and what you type stay). */
function paintList() {
  const box = document.querySelector('.lm-split .lm-list');
  if (box && M.convs) { box.innerHTML = listRows(); return; }
  if (S.view === 'msgs' && !document.querySelector('.lm-split')) render();
}
function paint(convId) {
  if (document.querySelector('.lm-split')) { clearTimeout(paintTimer); paintTimer = setTimeout(paintList, 60); if (M.cur === convId) paintMsgs(); return; }
  if (S.view === 'msgs' || (S.view === 'today')) { clearTimeout(paintTimer); paintTimer = setTimeout(render, 80); }
  if (S.view === 'msg-room' && M.cur === convId) paintMsgs();
}

// ------------------------------------------------------------ chat list
export function viewMsgs() {
  if (!serverUrl() || !has('messenger')) return `<div class="pad">${emptyState('messages-square', t('Messenger'), whyNot('messenger'))}</div>`;
  if (!signedIn()) {
    return `<div class="pad"><div class="link-hero"><span class="link-ic">${icon('messages-square')}</span><h2>${esc(t('Lessn Messenger'))}</h2>
      <p>${esc(t('Chat with your class and friends: groups, photos, voice messages, polls, calls, video calls and meetings. Your class group is ready as soon as you have an account.'))}</p></div>
      <button class="btn" data-act="account">${icon('user')}${esc(t('Sign in or create an account'))}</button></div>`;
  }
  if (!M.convs) { loadConvs(); return `<div class="pad">${skeleton(6)}</div>`; }
  const f = M.filter || 'all';
  const archived = M.convs.filter((c) => c.me?.archived).length;
  const list = filtered();
  const chip = (k, l, n) => `<button class="chip ${f === k ? 'on' : ''}" data-act="lm-filter" data-f="${k}">${esc(l)}${n ? ` <em>${n}</em>` : ''}</button>`;
  const tabs = `<div class="lm-tabs">${[['chats', t('Chats'), 'messages-square', M.convs.filter((c) => c.unread && !c.me?.muted && !c.me?.archived).length], ['calls', t('Calls'), 'phone', 0], ['contacts', t('Contacts'), 'users', 0]].map(([k, l, ic, n]) => `<button class="${M.tab === k ? 'on' : ''}" data-act="lm-tab" data-v="${k}">${icon(ic)}<span>${esc(l)}</span>${n ? `<em>${n}</em>` : ''}</button>`).join('')}</div>`;
  if (M.tab === 'calls' || M.tab === 'contacts') {
    const body = M.tab === 'calls' ? callsHtml() : contactsHtml();
    const page = `${tabs}${body}`;
    if (isDesk()) return `<div class="lm-split" ${designAttrs()}><div class="pad lm-wrap lm-side" ${designAttrs()}>${page}</div><div class="lm-main">${M.cur && conv() ? viewRoom() : `<div class="lm-pick">${icon('messages-square')}<h3>${esc(t('Lessn Messenger'))}</h3></div>`}</div></div>`;
    return `<div class="pad lm-wrap" ${designAttrs()}>${page}</div>`;
  }
  const side = `${tabs}
    <div class="lm-top"><label class="search">${icon('search')}<input id="lm-q" placeholder="${esc(t('Search chats'))}" value="${esc(M.q)}" autocomplete="off"></label>
      <button class="icon-btn" data-act="lm-design" aria-label="${esc(t('Chat design'))}">${icon('palette')}</button>${S.chatApp ? `<button class="icon-btn" data-act="chatapp-exit" aria-label="${esc(t('Open Lessn'))}">${icon('layout-grid')}</button>` : ''}</div>
    <div class="chips scroll lm-filters">${chip('all', t('All'))}${chip('unread', t('Unread'), M.convs.filter((c) => c.unread && !c.me?.archived).length)}${chip('groups', t('Groups'))}${archived ? chip('archived', t('Archived'), archived) : ''}</div>
    ${list.length || isDesk() ? `<div class="card chat-list lm-list">${listRows()}</div>` : emptyState('messages-square', f === 'all' ? t('No chats yet') : t('Nothing here'), f === 'all' ? t('Start one with the button below.') : '')}
    <button class="fab" data-act="lm-new" aria-label="${esc(t('New chat'))}">${icon('square-pen')}</button>`;
  // PC: list on the left, the open chat on the right (like WhatsApp Desktop)
  if (isDesk()) {
    return `<div class="lm-split" ${designAttrs()}><div class="pad lm-wrap lm-side" ${designAttrs()}>${side}</div>
      <div class="lm-main">${M.cur && conv() ? viewRoom() : `<div class="lm-pick">${icon('messages-square')}<h3>${esc(t('Lessn Messenger'))}</h3><p>${esc(t('Pick a chat on the left or start a new one.'))}</p></div>`}</div></div>`;
  }
  return `<div class="pad lm-wrap" ${designAttrs()}>${side}</div>`;
}
function filtered() {
  const q = M.q.toLowerCase();
  const f = M.filter || 'all';
  return (M.convs || []).filter((c) => (f === 'archived' ? c.me?.archived : !c.me?.archived)
    && (f !== 'unread' || c.unread) && (f !== 'groups' || c.kind !== 'dm')
    && (!q || c.name.toLowerCase().includes(q) || c.members.some((m) => m.name.toLowerCase().includes(q))));
}
// ---- calls tab (history like the phone app)
async function loadCalls() { try { M.calls = (await api('/api/calls')).calls; } catch { M.calls = []; } if (S.view === 'msgs') render(); }
function callsHtml() {
  if (!M.calls) { loadCalls(); return skeleton(5); }
  if (!M.calls.length) return emptyState('phone', t('No calls yet'), t('Call someone from a chat: tap the phone at the top.'));
  return `<div class="card chat-list lm-calls">${M.calls.map((x) => `<div class="chat-row lm-row lm-call-row ${x.missed && !x.outgoing ? 'missed' : ''}">
    <button class="lm-call-main" data-act="lm-open" data-id="${esc(x.conv)}">${avatar(x.name, x.color, false, x.kind === 'dm' ? '' : 'group')}
      <span class="chat-row-text"><b>${esc(x.name)}</b><small>${icon(x.missed ? 'phone-missed' : x.outgoing ? 'arrow-up-right' : 'phone-incoming', 'mini')}${esc(x.missed ? (x.outgoing ? t('Not answered') : t('Missed call')) : x.outgoing ? t('Outgoing') : t('Incoming'))}${x.minutes ? ` · ${x.minutes} min` : ''} · ${esc(timeOf(x.created))}</small></span></button>
    <button class="icon-btn lm-callback" data-act="lm-callback" data-id="${esc(x.conv)}" data-video="${x.video ? 1 : 0}" aria-label="${esc(t('Call'))}">${icon(x.video ? 'video' : 'phone')}</button></div>`).join('')}</div>`;
}
// ---- contacts tab (everyone in your class and your chats)
async function loadContacts() {
  try {
    const j = await api('/api/users?q=');
    const map = new Map((j.users || []).map((u) => [u.username, u]));
    for (const c of M.convs || []) for (const m of c.members) if (m.id !== myId() && !map.has(m.username)) map.set(m.username, m);
    M.contacts = [...map.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  } catch { M.contacts = []; }
  if (S.view === 'msgs') render();
}
function contactsHtml() {
  if (!M.contacts) { loadContacts(); return skeleton(6); }
  const q = (M.cq || '').toLowerCase();
  const list = M.contacts.filter((u) => !q || `${u.name} ${u.username}`.toLowerCase().includes(q));
  let letter = '';
  return `<label class="search">${icon('search')}<input id="lm-cq" placeholder="${esc(t('Search contacts'))}" value="${esc(M.cq || '')}" autocomplete="off"></label>
    <button class="row lm-newgroup" data-act="lm-new-group"><span class="row-ic tint" style="--c:var(--wa-accent, var(--accent))">${icon('users')}</span><span class="row-text"><b>${esc(t('New group'))}</b></span></button>
    ${list.length ? `<div class="card chat-list">${list.map((u) => { const L = (u.name || '?')[0].toUpperCase(); const sep = L !== letter ? `<div class="lm-letter">${esc((letter = L))}</div>` : ''; return `${sep}<div class="chat-row lm-row lm-contact">
      <button class="lm-call-main" data-act="lm-dm" data-u="${esc(u.username)}">${avatar(u.name, u.color, u.online, 'small')}<span class="chat-row-text"><b>${esc(u.name)}</b><small>@${esc(u.username)}${u.class ? ` · ${esc(u.class)}` : ''}${u.status ? ` · ${esc(u.status)}` : ''}</small></span></button>
      <button class="icon-btn" data-act="lm-dm-call" data-u="${esc(u.username)}" data-video="0" aria-label="${esc(t('Call'))}">${icon('phone')}</button><button class="icon-btn" data-act="lm-dm-call" data-u="${esc(u.username)}" data-video="1" aria-label="${esc(t('Video call'))}">${icon('video')}</button></div>`; }).join('')}</div>` : emptyState('users', t('No contacts found'))}`;
}
document.addEventListener('input', (e) => { if (e.target.id === 'lm-cq') { M.cq = e.target.value; const y = document.querySelector('#main')?.scrollTop; render(); const i = document.getElementById('lm-cq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } if (y != null) document.querySelector('#main').scrollTop = y; } });
// ---- long-press a chat in the list: pin, mute, archive, mark read
let rowHold = null;
document.addEventListener('touchstart', (e) => {
  const row = e.target.closest('.lm-list .lm-row[data-id]');
  if (!row) return;
  clearTimeout(rowHold);
  rowHold = setTimeout(() => { rowHold = 'fired'; chatRowMenu(row.dataset.id); }, 480);
}, { passive: true });
document.addEventListener('touchmove', () => { if (rowHold !== 'fired') clearTimeout(rowHold); }, { passive: true });
document.addEventListener('touchend', (e) => { if (rowHold === 'fired') { e.preventDefault(); rowHold = null; } else clearTimeout(rowHold); });
document.addEventListener('contextmenu', (e) => { const row = e.target.closest('.lm-list .lm-row[data-id]'); if (row) { e.preventDefault(); chatRowMenu(row.dataset.id); } });
function chatRowMenu(id) {
  const c = conv(id);
  if (!c) return;
  const r = (k, ic, l) => `<button class="row" data-act="lm-row-set" data-id="${esc(id)}" data-k="${k}"><span class="row-ic">${icon(ic)}</span><span class="row-text"><b>${esc(l)}</b></span></button>`;
  openSheet(() => `<h2 class="sheet-title">${avatar(c.name, c.color, false, 'small')}${esc(c.name)}</h2><div class="card">
    ${c.unread ? r('read', 'check-check', t('Mark as read')) : ''}
    ${r('pinned', 'star', c.me?.pinned ? t('Unpin') : t('Pin to the top'))}
    ${r('muted', c.me?.muted ? 'bell' : 'bell-off', c.me?.muted ? t('Unmute') : t('Mute'))}
    ${r('archived', 'archive', c.me?.archived ? t('Unarchive') : t('Archive'))}</div>`);
}
const listRows = () => filtered().map(convRow).join('') || `<div class="row"><small>${esc(t('Nothing here'))}</small></div>`;
function convRow(c) {
  const other = c.kind === 'dm' ? c.members.find((m) => m.id !== myId()) : null;
  const typing = M.typing[c.id]?.until > Date.now();
  const last = c.last;
  return `<button class="chat-row lm-row ${c.unread ? 'unread' : ''} ${isDesk() && c.id === M.cur ? 'on' : ''}" data-act="lm-open" data-id="${c.id}">
    ${avatar(c.name, c.color, other?.online, c.kind === 'dm' ? '' : 'group')}
    <span class="chat-row-text"><span class="chat-row-top"><b>${c.kind === 'class' ? icon('users', 'mini') : ''}${esc(c.name)}</b>${c.me?.pinned ? icon('star', 'mini') : ''}${c.me?.muted ? icon('bell-off', 'mini') : ''}<small>${last ? esc(timeOf(last.created)) : ''}</small></span>
      <span class="chat-row-bottom"><span>${c.call ? `<em class="lm-live">${icon('video', 'mini')}${esc(t('Call running'))}</em>` : typing ? `<em>${esc(t('typing…'))}</em>` : last ? esc(`${last.from && c.kind !== 'dm' && last.kind !== 'system' ? `${last.from.id === myId() ? t('You') : last.from.name.split(' ')[0]}: ` : ''}${preview(last)}`.slice(0, 80)) : esc(t('No messages yet'))}</span>${c.unread ? `<i class="badge-n">${c.unread > 99 ? '99+' : c.unread}</i>` : ''}</span></span>
  </button>`;
}
/** Home block: chats with unread messages. */
export function msgHomeBlock() {
  if (!signedIn() || !has('messenger')) return '';
  if (!M.convs) { setTimeout(loadConvs, 500); return ''; }
  const un = M.convs.filter((c) => c.unread && !c.me?.muted).slice(0, 3);
  if (!un.length) return '';
  return `<div class="section-title">${icon('messages-square')}${esc(t('New messages'))}</div><div class="card chat-list">${un.map(convRow).join('')}</div>`;
}

// ------------------------------------------------------------ one chat
async function openConv(id) {
  M.cur = id; M.reply = null; M.edit = null; M.newBelow = 0; painted.conv = null;
  if (isDesk()) { if (S.view === 'msgs') render(); else setView('msgs', 'left'); } else setView('msg-room', 'left');
  if (!M.msgs[id]) { try { await loadMessages(id); } catch (e) { toast(t(e.message), 'err'); } }
  paintMsgs(true);
  markRead(id);
}
export function refreshRoom() { paintMsgs(); }
export function roomTitle() { const c = conv(); return c ? c.name : t('Chat'); }
export function viewRoom() {
  const c = conv();
  if (!c) return emptyState('message-square', t('No chat selected'));
  painted.conv = null;
  setTimeout(() => paintMsgs(true), 0);
  const other = c.kind === 'dm' ? c.members.find((m) => m.id !== myId()) : null;
  const sub = c.kind === 'dm' ? (other?.online ? t('online') : other?.status || '') : t('{n} members', { n: c.members.length });
  return `<div class="chat-wrap lm-room" ${designAttrs()}><div class="lm-head"><button class="icon-btn lm-back" data-act="back" aria-label="${esc(t('Back'))}">${icon('chevron-left')}</button>
      <button class="lm-head-main" data-act="lm-info">${avatar(c.name, c.color, other?.online, c.kind === 'dm' ? '' : 'group')}<span><b>${esc(c.name)}</b><small id="lm-sub">${esc(sub)}</small></span></button>
      ${has('calls') ? `<button class="icon-btn" data-act="lm-call" data-video="0" aria-label="${esc(t('Call'))}">${icon('volume-2')}</button><button class="icon-btn" data-act="lm-call" data-video="1" aria-label="${esc(t('Video call'))}">${icon('video')}</button>` : ''}
    </div>
    ${c.call ? `<button class="lm-callbar" data-act="lm-join">${icon('video')}<span>${esc(t('A call is running'))}</span><b>${esc(t('Join'))}</b></button>` : ''}
    <div class="chat"><div id="lm-msgs" class="msgs">${skeleton(4)}</div><div id="lm-typing" class="lm-typing"></div></div>
    <div class="composer-dock">
      <button id="lm-jump" class="lm-jump" data-act="lm-jump" aria-label="${esc(t('Newest messages'))}" hidden>${icon('chevron-down')}<b id="lm-jump-n"></b></button>
      <div id="lm-reply" class="lm-reply" hidden></div>
      <div id="lm-voice" class="voice-bar" hidden><span class="rec-dot"></span><b id="lm-voice-time">0:00</b><span class="vb-hint">${esc(t('Recording voice message'))}</span>
        <button type="button" class="icon-btn" data-act="lm-voice-cancel" aria-label="${esc(t('Delete'))}">${icon('trash-2')}</button>
        <button type="button" class="send" data-act="lm-voice-send" aria-label="${esc(t('Send'))}">${icon('send')}</button></div>
      <form class="composer gem" id="lm-composer">
        <button type="button" class="attach" data-act="lm-attach" aria-label="${esc(t('Attach'))}">${icon('plus')}</button>
        <button type="button" class="attach emoji" data-act="lm-emoji" aria-label="${esc(t('Emoji'))}">😊</button>
        <textarea id="lm-input" rows="1" placeholder="${esc(t('Message'))}" enterkeyhint="send"></textarea>
        <div class="lm-rec-inline" aria-live="polite"><span class="rec-dot"></span><b id="lm-rec-time">0:00</b><span class="lm-slide">${icon('chevron-left')}${esc(t('Slide to cancel'))}</span></div>
        <span class="lm-lock" aria-hidden="true">${icon('lock')}${icon('chevron-up')}</span>
        <button type="button" class="send mic" id="lm-mic" aria-label="${esc(t('Hold to record a voice message'))}">${icon('mic')}</button>
        <button class="send txt-send" aria-label="${esc(t('Send'))}">${icon('send')}</button>
      </form>
      <input type="file" id="lm-photo" accept="image/*,video/*" multiple hidden><input type="file" id="lm-camera" accept="image/*" capture="environment" hidden><input type="file" id="lm-file" multiple hidden>
    </div></div>`;
}
function msgHtml(m, prev, c) {
  const me = m.from?.id === myId();
  const day = new Date(m.created).toDateString();
  const sep = !prev || new Date(prev.created).toDateString() !== day ? `<div class="lm-day"><span>${esc(fmt(new Date(m.created), { weekday: 'long', day: 'numeric', month: 'long' }))}</span></div>` : '';
  if (m.kind === 'system') return `${sep}<div class="lm-sys">${esc(m.text)}</div>`;
  if (m.kind === 'call') return `${sep}<div class="lm-sys call">${icon(m.meta?.video ? 'video' : 'volume-2')}${esc(m.meta?.missed ? t('Missed call') : `${m.meta?.video ? t('Video call') : t('Call')} · ${m.meta?.minutes} min`)} · ${esc(timeOf(m.created))}</div>`;
  const first = !prev || prev.from?.id !== m.from?.id || prev.kind === 'system' || m.created - prev.created > 300000 || sep;
  const reply = m.replyTo ? (M.msgs[c.id] || []).find((x) => x.id === m.replyTo) : null;
  let body = '';
  if (m.deleted) body = `<span class="txt deleted">${icon('ban', 'mini')}${esc(t('Message deleted'))}</span>`;
  else {
    if (m.kind === 'image' && m.file) body += `<button class="lm-img" data-act="lm-view" data-id="${m.id}"><img src="${esc(fileUrl(m.file.id))}" alt="" loading="lazy"></button>`;
    if (m.kind === 'video' && m.file) body += `<video class="lm-video" src="${esc(fileUrl(m.file.id))}" controls preload="metadata"></video>`;
    if (m.kind === 'voice' && m.file) body += voiceHtml(m);
    if (m.kind === 'file' && m.file) body += `<button class="lm-file" data-act="lm-view" data-id="${m.id}">${icon('file')}<span><b>${esc(m.file.name)}</b><small>${esc(size(m.file.size))}</small></span>${icon('download')}</button>`;
    if (m.kind === 'poll') {
      const total = (m.meta.options || []).reduce((n, o) => n + o.votes.length, 0) || 1;
      body += `<div class="lm-poll"><b>${icon('chart-bar', 'mini')}${esc(m.meta.question)}</b>${(m.meta.options || []).map((o, i) => `<button class="lm-opt ${o.votes.includes(myId()) ? 'on' : ''}" data-act="lm-vote" data-id="${m.id}" data-i="${i}" style="--p:${Math.round(o.votes.length / total * 100)}%"><span>${esc(o.text)}</span><em>${o.votes.length}</em></button>`).join('')}<small>${esc(m.meta.multi ? t('Several answers possible') : t('One answer'))}</small></div>`;
    }
    if (m.text) body += `<span class="txt">${linkify(m.text)}</span>`;
  }
  const reacts = Object.entries(m.reactions || {}).filter(([, ids]) => ids.length);
  const others = c.members.filter((x) => x.id !== myId());
  const readByAll = me && others.every((x) => (M.reads[c.id]?.[x.id] || 0) >= m.id);
  const deliveredAll = me && others.every((x) => Math.max(M.deliv[c.id]?.[x.id] || 0, M.reads[c.id]?.[x.id] || 0) >= m.id);
  return `${sep}<div class="msg ${me ? 'me' : 'them'} ${first ? 'first' : ''} ${m.pending ? 'pending' : ''}" data-mid="${m.id}"><span class="lm-swipe-ic">${icon('reply')}</span>
    ${!me && c.kind !== 'dm' ? (first ? avatar(m.from?.name, m.from?.color, false, 'small') : '<span class="lm-av small ghost"></span>') : ''}
    <div class="bubble ${m.kind}" data-act="${m.failed ? 'lm-retry' : 'lm-menu'}" data-id="${m.id}">
      ${!me && c.kind !== 'dm' && first ? `<span class="who" style="--c:${esc(m.from?.color || colorFor(m.from?.name || ''))}">${esc(m.from?.name || '')}</span>` : ''}
      ${m.meta?.forwarded ? `<span class="lm-fwd">${icon('reply', 'mini')}${esc(t('Forwarded'))}</span>` : ''}
      ${reply ? `<span class="lm-quote" data-act="lm-goto" data-id="${reply.id}"><b>${esc(reply.from?.name || '')}</b>${esc(preview(reply).slice(0, 90))}</span>` : ''}
      ${body}
      <small>${m.pinned ? icon('star', 'mini') : ''}${m.edited && !m.deleted ? `${esc(t('edited'))} · ` : ''}${esc(new Date(m.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}${me ? (m.failed ? `<i class="ticks failed">${icon('circle-alert', 'mini')}</i>` : m.pending ? `<i class="ticks">${icon('clock', 'mini')}</i>` : `<i class="ticks ${readByAll ? 'read' : ''}">${icon('check', 'mini')}${readByAll || deliveredAll ? icon('check', 'mini') : ''}</i>`) : ''}</small>
    </div>
    ${isDesk() && !m.pending ? `<button class="lm-hover-reply" data-act="lm-do" data-do="reply" data-id="${m.id}" aria-label="${esc(t('Reply'))}">${icon('reply')}</button>` : ''}
    ${reacts.length ? `<div class="lm-reacts">${reacts.map(([e, ids]) => `<button class="${ids.includes(myId()) ? 'on' : ''}" data-act="lm-react" data-id="${m.id}" data-e="${esc(e)}">${esc(e)}${ids.length > 1 ? ` ${ids.length}` : ''}</button>`).join('')}</div>` : ''}
  </div>`;
}
const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
const painted = { conv: null };
const keyOf = (m) => m._k || (m._k = `m${m.id}`);
const chatBox = () => document.querySelector('.lm-room .chat');
const atBottom = () => { const sc = chatBox(); return !sc || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 140; };
/** Draws the messages. Only messages that changed are redrawn, so images, voice players and the scroll position stay put. */
function paintMsgs(toBottom = false, keepFromBottom = null) {
  const box = $('#lm-msgs');
  const c = conv();
  if (!box || !c) return;
  const list = M.msgs[c.id];
  if (!list) return;
  const sc = box.closest('.chat') || box;
  const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 160;
  const fresh = painted.conv !== c.id || !box.querySelector(':scope > .lm-top');
  const top = `<div class="lm-top-load">${M.more[c.id] ? `<span class="spin-dot"></span>${esc(t('Loading earlier messages…'))}` : `<span class="lm-begin">${icon('lock', 'mini')}${esc(t('Only the people in this chat can read these messages.'))}</span>`}</div>`;
  if (fresh) {
    box.innerHTML = `<div class="lm-top">${top}</div>${list.map((m, i) => `<div class="lm-it" data-k="${keyOf(m)}">${msgHtml(m, list[i - 1], c)}</div>`).join('')}${list.length ? '' : `<div class="lm-empty">${icon('messages-square')}<p>${esc(t('Say hi! 👋'))}</p></div>`}`;
    box.querySelectorAll(':scope > .lm-it').forEach((el, i) => { el._h = msgHtml(list[i], list[i - 1], c); });
    painted.conv = c.id;
    sc.onscroll = onChatScroll;
  } else {
    box.querySelector(':scope > .lm-top').innerHTML = top;
    box.querySelector(':scope > .lm-empty')?.remove();
    const old = new Map([...box.querySelectorAll(':scope > .lm-it')].map((el) => [el.dataset.k, el]));
    let prev = box.querySelector(':scope > .lm-top');
    list.forEach((m, i) => {
      const h = msgHtml(m, list[i - 1], c);
      const k = keyOf(m);
      let el = old.get(k);
      if (el) { old.delete(k); if (el._h !== h) { el.innerHTML = h; el._h = h; } } else {
        el = document.createElement('div'); el.className = 'lm-it'; el.dataset.k = k; el.innerHTML = h; el._h = h;
        if (keepFromBottom == null) el.classList.add('new');
      }
      if (prev.nextElementSibling !== el) prev.after(el);
      prev = el;
    });
    old.forEach((el) => el.remove());
  }
  if (keepFromBottom != null) sc.scrollTop = sc.scrollHeight - keepFromBottom;
  else if (toBottom || near) { sc.scrollTop = sc.scrollHeight; M.newBelow = 0; }
  paintJump();
  const pinned = list.filter((m) => m.pinned && !m.deleted).pop();
  let pin = $('#lm-pin');
  if (pinned) {
    if (!pin) { pin = document.createElement('button'); pin.id = 'lm-pin'; pin.className = 'lm-pinbar'; box.parentElement.prepend(pin); }
    pin.dataset.act = 'lm-goto'; pin.dataset.id = pinned.id;
    pin.innerHTML = `${icon('star')}<span>${esc(preview(pinned).slice(0, 90))}</span>`;
  } else pin?.remove();
}
function paintJump() {
  const j = $('#lm-jump');
  if (!j) return;
  const show = !atBottom();
  j.hidden = !show;
  if (!show) M.newBelow = 0;
  const n = $('#lm-jump-n');
  if (n) n.textContent = M.newBelow ? String(M.newBelow) : '';
}
/** Scrolling up loads earlier messages by itself (no button); the view stays where it was. */
let olderBusy = false;
async function loadOlder() {
  const id = M.cur;
  if (olderBusy || !M.more[id]) return;
  olderBusy = true;
  const sc = chatBox();
  try {
    await loadMessages(id, M.msgs[id][0]?.id);
    if (M.cur === id && sc) paintMsgs(false, sc.scrollHeight - sc.scrollTop);
  } catch { /* offline: try again on the next scroll */ }
  setTimeout(() => { olderBusy = false; }, 250);
}
function onChatScroll() {
  const sc = chatBox();
  if (!sc) return;
  if (sc.scrollTop < 400) loadOlder();
  paintJump();
}
function paintTyping() {
  const el = $('#lm-typing');
  if (!el) return;
  const ty = M.typing[M.cur];
  el.innerHTML = ty && ty.until > Date.now() ? `<span class="dots"><i></i><i></i><i></i></span>${esc(t('{name} is typing…', { name: ty.name.split(' ')[0] }))}` : '';
  paintList();
}
async function markRead(id) {
  const list = M.msgs[id];
  const c = conv(id);
  if (!list?.length || !c) return;
  const last = list[list.length - 1].id;
  c.unread = 0;
  try { await api(`/api/convs/${id}/read`, { method: 'POST', body: { upto: last } }); } catch { /* offline */ }
}

// ------------------------------------------------------------ sending
let typingSent = 0;
export function msgInput(el) {
  if (el.id === 'lm-q') { M.q = el.value; const box = $('.lm-list'); if (box) box.innerHTML = listRows(); return true; }
  if (el.id === 'lm-input') {
    el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    if (Date.now() - typingSent > 3000 && el.value) { typingSent = Date.now(); api(`/api/convs/${M.cur}/typing`, { method: 'POST', body: {} }).catch(() => {}); }
    return true;
  }
  if (el.id === 'lm-photo' || el.id === 'lm-camera' || el.id === 'lm-file') { sendFiles([...el.files]); el.value = ''; return true; }
  if (el.id === 'lm-user-q') { searchUsers(el.value.trim()); return true; }
  return false;
}
// swipe a message to the right to reply (like WhatsApp)
const SW = { el: null };
document.addEventListener('pointerdown', (e) => { window.__lessnLastX = e.clientX; }, true);
document.addEventListener('touchstart', (e) => {
  const el = e.target.closest('.lm-room .msg[data-mid]');
  if (!el || e.touches.length !== 1 || el.classList.contains('pending') || e.target.closest('.vp-wave, a, video')) { SW.el = null; return; }
  Object.assign(SW, { el, x: e.touches[0].clientX, y: e.touches[0].clientY, dir: null, d: 0 });
  // hold a message for the menu (reactions, reply, copy, …)
  clearTimeout(SW.long);
  if (!e.target.closest('button, .lm-quote')) SW.long = setTimeout(() => { if (SW.el === el && !SW.dir) { SW.el = null; el.classList.add('held'); setTimeout(() => el.classList.remove('held'), 300); msgMenu(el.dataset.mid); } }, 430);
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!SW.el) return;
  const dx = e.touches[0].clientX - SW.x; const dy = e.touches[0].clientY - SW.y;
  if (!SW.dir && Math.abs(dx) + Math.abs(dy) > 10) { SW.dir = Math.abs(dx) > Math.abs(dy) * 1.3 && dx > 0 ? 'h' : 'v'; clearTimeout(SW.long); }
  if (SW.dir !== 'h') return;
  SW.d = Math.max(0, Math.min(84, dx * 0.62));
  SW.el.style.transition = 'none';
  SW.el.style.setProperty('--sw', `${SW.d}px`);
  SW.el.classList.toggle('sw-ready', SW.d > 54);
}, { passive: true });
const swipeEnd = () => {
  clearTimeout(SW.long);
  const el = SW.el;
  if (!el) return;
  SW.el = null;
  if (SW.dir !== 'h') return;
  el.style.transition = '';
  el.style.setProperty('--sw', '0px');
  const go = SW.d > 54;
  el.classList.remove('sw-ready');
  if (go) { M.reply = Number(el.dataset.mid); M.edit = null; paintReply(); $('#lm-input')?.focus(); }
};
document.addEventListener('touchend', swipeEnd);
document.addEventListener('touchcancel', swipeEnd);
document.addEventListener('contextmenu', (e) => { const b = e.target.closest('.lm-room .msg[data-mid]'); if (b) { e.preventDefault(); if (!matchMedia('(pointer: coarse)').matches) msgMenu(b.dataset.mid); } });
document.addEventListener('submit', (e) => { if (e.target.id === 'lm-composer') { e.preventDefault(); sendText(); } });
document.addEventListener('dblclick', (e) => { const b = e.target.closest('.lm-room .bubble[data-id]'); if (b && !getSelection()?.toString()) msgAction('lm-react', { id: b.dataset.id, e: '❤️' }); });
document.addEventListener('keydown', (e) => { if (e.target.id === 'lm-input' && e.key === 'Enter' && !e.shiftKey && (S.settings.msgEnter !== false) && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); sendText(); } });
async function sendText() {
  const el = $('#lm-input');
  const text = el?.value.trim();
  if (!text) return;
  el.value = ''; el.style.height = 'auto';
  try {
    if (M.edit) { const j = await api(`/api/messages/${M.edit}`, { method: 'PATCH', body: { text } }); upsertMsg(j.message); M.edit = null; M.reply = null; paintReply(); paintMsgs(true); return; }
  } catch (e) { el.value = text; toast(t(e.message), 'err'); return; }
  // shown right away with a clock; the server's copy replaces it in place
  const id = M.cur;
  const tmp = { id: Number.MAX_SAFE_INTEGER - Date.now(), conv: id, kind: 'text', text, pending: true, created: Date.now(), from: { id: myId(), name: account()?.me?.name || '' }, replyTo: M.reply || null, reactions: {} };
  const replyTo = M.reply;
  (M.msgs[id] ||= []).push(tmp);
  M.reply = null; paintReply(); paintMsgs(true);
  try {
    const j = await api(`/api/convs/${id}/messages`, { method: 'POST', body: { text, replyTo: replyTo || undefined } });
    const list = M.msgs[id];
    const i = list.indexOf(tmp);
    if (i >= 0) { if (list.some((x) => x.id === j.message.id)) list.splice(i, 1); else { j.message._k = tmp._k; list[i] = j.message; } }
    upsertMsg(j.message);
    if (M.cur === id) paintMsgs();
  } catch (e) {
    // no connection: the message waits (like SMS) and is sent as soon as the server is reachable again
    if (/fetch|network|timeout|abort|offline|not reachable|Failed/i.test(e.message || '') || !navigator.onLine) {
      tmp.failed = true; tmp.pending = false;
      saveOutbox();
      if (M.cur === id) paintMsgs();
      toast(t('No connection. The message is sent when you are online again.'));
    } else {
      M.msgs[id] = M.msgs[id].filter((x) => x !== tmp);
      if (M.cur === id) { paintMsgs(); if (!el.value) el.value = text; }
      toast(t(e.message), 'err');
    }
  }
}
async function uploadFile(file, extra = {}) {
  const r = await api('/api/files', { method: 'POST', raw: file, headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Name': encodeURIComponent(file.name || 'file') }, timeout: 300000 });
  return { ...r, ...extra };
}
async function sendFiles(files, opts = {}) {
  for (const f of files) {
    if (!opts.voice) toast(t('Sending {name}', { name: f.name || t('file') }));
    try {
      const up = await uploadFile(f, opts.duration ? { duration: opts.duration } : {});
      const j = await api(`/api/convs/${M.cur}/messages`, { method: 'POST', body: { text: '', file: up, voice: !!opts.voice, replyTo: M.reply || undefined } });
      upsertMsg(j.message); M.reply = null; paintReply(); paintMsgs(true);
    } catch (e) { toast(t(e.message), 'err'); }
  }
}
function paintReply() {
  const el = $('#lm-reply');
  if (!el) return;
  const m = (M.msgs[M.cur] || []).find((x) => x.id === (M.reply || M.edit));
  el.hidden = !m;
  if (m) el.innerHTML = `${icon(M.edit ? 'pencil' : 'reply')}<span><b>${esc(M.edit ? t('Edit message') : m.from?.name || '')}</b>${esc(preview(m).slice(0, 90))}</span><button class="icon-btn" data-act="lm-reply-x">${icon('x')}</button>`;
}

// ------------------------------------------------------------ outbox (messages written while offline)
function saveOutbox() {
  const out = [];
  for (const [conv, list] of Object.entries(M.msgs)) for (const m of list) if (m.failed) out.push({ conv, text: m.text, replyTo: m.replyTo, created: m.created, _k: m._k });
  try { localStorage.setItem('lessn:outbox', JSON.stringify(out)); } catch { /* full */ }
}
let flushing = false;
async function flushOutbox() {
  if (flushing) return;
  flushing = true;
  try {
    // messages from before a restart
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem('lessn:outbox') || '[]'); } catch { /* none */ }
    for (const o of saved) {
      const list = (M.msgs[o.conv] ||= []);
      if (!list.some((x) => x._k === o._k)) list.push({ id: Number.MAX_SAFE_INTEGER - o.created, conv: o.conv, kind: 'text', text: o.text, failed: true, created: o.created, from: { id: myId() }, replyTo: o.replyTo, reactions: {}, _k: o._k });
    }
    for (const [conv, list] of Object.entries(M.msgs)) {
      for (const m of list.filter((x) => x.failed)) {
        m.failed = false; m.pending = true;
        try {
          const j = await api(`/api/convs/${conv}/messages`, { method: 'POST', body: { text: m.text, replyTo: m.replyTo || undefined } });
          const i = list.indexOf(m);
          if (i >= 0) { j.message._k = m._k; list[i] = j.message; }
          upsertMsg(j.message);
        } catch { m.failed = true; m.pending = false; break; }
      }
      if (M.cur === conv) paintMsgs();
    }
    saveOutbox();
  } finally { flushing = false; }
}
window.addEventListener('online', () => setTimeout(flushOutbox, 1500));
setTimeout(() => { try { if (JSON.parse(localStorage.getItem('lessn:outbox') || '[]').length) setTimeout(flushOutbox, 4000); } catch { /* none */ } }, 0);

/** Sends a text to a chat by name or username (used by the AI helper). */
export async function sendTo(to, text) {
  if (!M.convs) { M.loading = false; await loadConvs(); }
  const q = String(to || '').toLowerCase().replace(/^@/, '');
  let c = (M.convs || []).find((x) => x.name.toLowerCase() === q) || (M.convs || []).find((x) => x.members.some((m) => m.username === q && x.kind === 'dm'))
    || (M.convs || []).find((x) => x.name.toLowerCase().includes(q));
  if (!c) { const j = await api('/api/convs', { method: 'POST', body: { kind: 'dm', with: q } }); c = j.conv; M.convs = [c, ...(M.convs || [])]; }
  const j = await api(`/api/convs/${c.id}/messages`, { method: 'POST', body: { text } });
  upsertMsg(j.message);
  return c;
}

// ------------------------------------------------------------ voice messages
// Phone: hold the mic to record, let go to send, slide left to cancel, slide up to lock (hands free).
// PC (mouse): a click starts a locked recording with send / delete buttons.
const V = { rec: null, chunks: [], start: 0, timer: null, stream: null, hold: null, locked: false };
const fmtSec = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
async function voiceStart() {
  if (V.rec || V.starting) return false;
  V.starting = true;
  try {
    V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((x) => window.MediaRecorder?.isTypeSupported?.(x)) || '';
    V.rec = new MediaRecorder(V.stream, mime ? { mimeType: mime } : {});
    V.chunks = [];
    V.rec.ondataavailable = (e) => { if (e.data.size) V.chunks.push(e.data); };
    V.rec.start(250);
    V.start = Date.now();
    clearInterval(V.timer);
    V.timer = setInterval(() => {
      const s = (Date.now() - V.start) / 1000;
      for (const id of ['lm-voice-time', 'lm-rec-time']) { const el = document.getElementById(id); if (el) el.textContent = fmtSec(s); }
      if (s >= 600) voiceStop(true);
    }, 250);
    return true;
  } catch { toast(t('Microphone permission is needed'), 'err'); return false; } finally { V.starting = false; }
}
function voiceLocked() {
  V.locked = true;
  $('#lm-composer')?.classList.remove('recording', 'cancel');
  const bar = $('#lm-voice'); if (bar) bar.hidden = false;
  const comp = $('#lm-composer'); if (comp) comp.hidden = true;
}
async function voiceStop(send) {
  clearInterval(V.timer);
  $('#lm-composer')?.classList.remove('recording', 'cancel', 'lock-near');
  if ($('#lm-voice')) { $('#lm-voice').hidden = true; $('#lm-composer').hidden = false; }
  V.locked = false;
  if (!V.rec) return;
  const done = new Promise((r) => { V.rec.onstop = r; });
  V.rec.stop(); await done;
  V.stream?.getTracks().forEach((x) => x.stop());
  const dur = Math.round((Date.now() - V.start) / 1000);
  const type = V.rec.mimeType || 'audio/webm';
  V.rec = null;
  if (!send) return;
  if (dur < 1) { toast(t('Hold the microphone to record, let go to send')); return; }
  const ext = /ogg/.test(type) ? 'ogg' : /mp4/.test(type) ? 'm4a' : 'webm';
  sendFiles([new File(V.chunks, `voice-${Date.now()}.${ext}`, { type: type.split(';')[0] })], { voice: true, duration: dur });
}
document.addEventListener('pointerdown', async (e) => {
  const mic = e.target.closest('#lm-mic');
  if (!mic || e.button > 0) return;
  e.preventDefault();
  if (e.pointerType === 'mouse') { if (await voiceStart()) voiceLocked(); return; }
  V.hold = { id: e.pointerId, x: e.clientX, y: e.clientY, up: false };
  try { mic.setPointerCapture(e.pointerId); } catch { /* old WebView */ }
  $('#lm-composer')?.classList.add('recording');
  const rec = document.getElementById('lm-rec-time'); if (rec) rec.textContent = '0:00';
  const ok = await voiceStart();
  if (!ok) { $('#lm-composer')?.classList.remove('recording'); V.hold = null; return; }
  if (V.hold?.up) { const h = V.hold; V.hold = null; voiceStop(!h.cancel); } // let go while the microphone was still starting
});
document.addEventListener('pointermove', (e) => {
  const h = V.hold;
  if (!h || e.pointerId !== h.id) return;
  const dx = e.clientX - h.x; const dy = e.clientY - h.y;
  const comp = $('#lm-composer');
  comp?.style.setProperty('--slide', `${Math.min(0, Math.max(-140, dx))}px`);
  comp?.classList.toggle('cancel', dx < -70);
  comp?.classList.toggle('lock-near', dy < -40);
  if (dx < -110) { h.cancel = true; h.up = true; V.hold = null; comp?.style.setProperty('--slide', '0px'); if (V.rec) voiceStop(false); else comp?.classList.remove('recording', 'cancel'); }
  else if (dy < -80) { V.hold = null; comp?.style.setProperty('--slide', '0px'); if (V.rec) voiceLocked(); else h.lock = true; }
});
const holdEnd = (e) => {
  const h = V.hold;
  if (!h || e.pointerId !== h.id) return;
  $('#lm-composer')?.style.setProperty('--slide', '0px');
  if (!V.rec) { h.up = true; return; }
  V.hold = null;
  voiceStop(e.type !== 'pointercancel');
};
document.addEventListener('pointerup', holdEnd);
document.addEventListener('pointercancel', holdEnd);

// one player for all voice messages (like WhatsApp: play, progress, speed)
const bars = (id) => { let x = Number(id) || 7; return Array.from({ length: 30 }, () => { x = (x * 9301 + 49297) % 233280; return 22 + Math.round((x / 233280) * 78); }); };
function voiceHtml(m) {
  const dur = Number(m.file?.duration || m.meta?.duration) || 0;
  return `<div class="lm-vp" data-vp="${m.id}" data-src="${esc(fileUrl(m.file.id))}">
    <button class="vp-btn" data-act="lm-play" data-id="${m.id}" aria-label="${esc(t('Play'))}">${icon('play')}</button>
    <div class="vp-wave" data-act="lm-seek" data-id="${m.id}">${bars(m.id).map((h) => `<i style="height:${h}%"></i>`).join('')}</div>
    <span class="vp-meta"><small class="vp-time">${dur ? fmtSec(dur) : '0:00'}</small><button class="vp-speed" data-act="lm-speed">1×</button></span></div>`;
}
const P = { audio: null, id: null, speed: 1 };
function vpPaint() {
  document.querySelectorAll('.lm-vp').forEach((el) => {
    const on = el.dataset.vp === String(P.id);
    const a = P.audio;
    el.classList.toggle('playing', on && a && !a.paused);
    const pct = on && a?.duration ? (a.currentTime / a.duration) * 100 : 0;
    el.style.setProperty('--p', `${pct}%`);
    const btn = el.querySelector('.vp-btn'); if (btn) btn.innerHTML = icon(on && a && !a.paused ? 'pause' : 'play');
    if (on && a) { const tm = el.querySelector('.vp-time'); if (tm) tm.textContent = fmtSec(a.paused && !a.currentTime ? a.duration || 0 : a.currentTime); }
    const sp = el.querySelector('.vp-speed'); if (sp) sp.textContent = `${P.speed}×`;
  });
}
function vpPlay(id) {
  const el = document.querySelector(`.lm-vp[data-vp="${id}"]`);
  if (!el) return;
  if (P.id === Number(id) && P.audio) { if (P.audio.paused) P.audio.play().catch(() => {}); else P.audio.pause(); vpPaint(); return; }
  P.audio?.pause();
  const a = new Audio(el.dataset.src);
  a.playbackRate = P.speed;
  P.audio = a; P.id = Number(id);
  a.ontimeupdate = vpPaint; a.onpause = vpPaint; a.onplay = vpPaint;
  a.onended = () => {
    // like WhatsApp: the next voice message from the same person plays by itself
    const list = M.msgs[M.cur] || [];
    const i = list.findIndex((x) => x.id === P.id);
    const next = list.slice(i + 1).find((x) => !x.deleted);
    P.audio = null; P.id = null; vpPaint();
    if (next?.kind === 'voice') vpPlay(next.id);
  };
  a.play().catch(() => toast(t('Could not play this voice message'), 'err'));
  vpPaint();
}

// ------------------------------------------------------------ menus and sheets
function attachMenu() {
  openSheet(() => `<h2 class="sheet-title">${icon('plus')}${esc(t('Send'))}</h2><div class="attach-grid">
    <button data-act="lm-pick" data-input="lm-photo"><span style="--c:#8e4ec6">${icon('image')}</span>${esc(t('Photos & videos'))}</button>
    <button data-act="lm-pick" data-input="lm-camera"><span style="--c:#e5484d">${icon('camera')}</span>${esc(t('Camera'))}</button>
    <button data-act="lm-pick" data-input="lm-file"><span style="--c:#0090ff">${icon('file')}</span>${esc(t('File'))}</button>
    <button data-act="lm-poll"><span style="--c:#30a46c">${icon('chart-bar')}</span>${esc(t('Poll'))}</button>
  </div>`);
}
async function newPoll() {
  closeSheet(true);
  const q = await uiPrompt(t('Question'), '', { placeholder: t('When do we meet?') });
  if (!q) return;
  const opts = await uiPrompt(t('Answers (one per line)'), '', { multiline: true, placeholder: 'Monday\nTuesday' });
  const options = String(opts || '').split('\n').map((x) => x.trim()).filter(Boolean);
  if (options.length < 2) { toast(t('A poll needs at least 2 answers'), 'err'); return; }
  const multi = await uiConfirm(t('Allow several answers?'), { ok: t('Yes'), cancel: t('No') });
  try { const j = await api(`/api/convs/${M.cur}/messages`, { method: 'POST', body: { poll: { question: q, options, multi } } }); upsertMsg(j.message); paintMsgs(true); } catch (e) { toast(t(e.message), 'err'); }
}
function msgMenu(id) {
  const m = (M.msgs[M.cur] || []).find((x) => x.id === Number(id));
  if (!m || m.deleted || m.kind === 'system' || m.kind === 'call') return;
  const mine = m.from?.id === myId();
  const c = conv();
  const admin = ['owner', 'admin'].includes(c?.me?.role);
  openSheet(() => `<div class="lm-react-bar">${REACTIONS.map((e) => `<button data-act="lm-react" data-id="${m.id}" data-e="${e}">${e}</button>`).join('')}</div>
    <div class="card">
      <button class="row" data-act="lm-do" data-do="reply" data-id="${m.id}"><span class="row-ic">${icon('reply')}</span><span class="row-text"><b>${esc(t('Reply'))}</b></span></button>
      ${m.text ? `<button class="row" data-act="lm-do" data-do="copy" data-id="${m.id}"><span class="row-ic">${icon('copy')}</span><span class="row-text"><b>${esc(t('Copy'))}</b></span></button>` : ''}
      <button class="row" data-act="lm-do" data-do="forward" data-id="${m.id}"><span class="row-ic">${icon('share-2')}</span><span class="row-text"><b>${esc(t('Forward'))}</b></span></button>
      <button class="row" data-act="lm-do" data-do="pin" data-id="${m.id}"><span class="row-ic">${icon('star')}</span><span class="row-text"><b>${esc(m.pinned ? t('Unpin') : t('Pin'))}</b></span></button>
      ${mine && m.text ? `<button class="row" data-act="lm-do" data-do="edit" data-id="${m.id}"><span class="row-ic">${icon('pencil')}</span><span class="row-text"><b>${esc(t('Edit'))}</b></span></button>` : ''}
      ${mine || admin ? `<button class="row danger" data-act="lm-do" data-do="delete" data-id="${m.id}"><span class="row-ic">${icon('trash-2')}</span><span class="row-text"><b>${esc(t('Delete for everyone'))}</b></span></button>` : ''}
      ${!mine ? `<button class="row danger" data-act="lm-do" data-do="report" data-id="${m.id}"><span class="row-ic">${icon('triangle-alert')}</span><span class="row-text"><b>${esc(t('Report'))}</b></span></button>` : ''}
    </div>`);
}
async function msgDo(what, id) {
  closeSheet(true);
  const m = (M.msgs[M.cur] || []).find((x) => x.id === Number(id));
  if (!m) return;
  try {
    if (what === 'reply') { M.reply = m.id; M.edit = null; paintReply(); $('#lm-input')?.focus(); }
    if (what === 'edit') { M.edit = m.id; M.reply = null; paintReply(); const el = $('#lm-input'); el.value = m.text; el.focus(); }
    if (what === 'copy') { await navigator.clipboard.writeText(m.text); toast(t('Copied')); }
    if (what === 'pin') upsertMsg((await api(`/api/messages/${m.id}/pin`, { method: 'POST', body: {} })).message);
    if (what === 'delete' && await uiConfirm(t('Delete this message for everyone?'), { danger: true, ok: t('Delete') })) upsertMsg((await api(`/api/messages/${m.id}`, { method: 'DELETE' })).message);
    if (what === 'report') { const r = await uiPrompt(t('Why do you report this message?'), ''); if (r != null) { await api(`/api/messages/${m.id}/report`, { method: 'POST', body: { reason: r } }); toast(t('Thanks. The admin will look at it.')); } }
    if (what === 'forward') {
      const opts = M.convs.filter((c) => c.id !== M.cur).map((c) => [c.id, c.name]);
      openMenu(document.body, opts, '', async (to) => {
        try { await api(`/api/convs/${to}/messages`, { method: 'POST', body: { text: m.text, file: m.file ? { id: m.file.id } : undefined, forwarded: true } }); toast(t('Forwarded')); } catch (e) { toast(t(e.message), 'err'); }
      }, t('Forward to'));
    }
    paintMsgs();
  } catch (e) { toast(t(e.message), 'err'); }
}

// ------------------------------------------------------------ new chat / group, chat info
const NU = { q: '', users: null, pick: new Set(), group: false };
async function searchUsers(q) {
  NU.q = q;
  try { NU.users = (await api(`/api/users?q=${encodeURIComponent(q)}`)).users; } catch (e) { NU.users = []; toast(t(e.message), 'err'); }
  const box = document.getElementById('lm-users');
  if (box) box.innerHTML = usersHtml();
}
const usersHtml = () => (NU.users === null ? skeleton(3) : NU.users.length ? NU.users.map((u) => `<button class="row" data-act="${NU.group ? 'lm-pickuser' : 'lm-dm'}" data-u="${esc(u.username)}">${avatar(u.name, u.color, u.online, 'small')}<span class="row-text"><b>${esc(u.name)}</b><small>@${esc(u.username)}${u.class ? ` · ${esc(u.class)}` : ''}</small></span>${NU.group ? `<span class="lm-check ${NU.pick.has(u.username) ? 'on' : ''}">${icon('check')}</span>` : ''}</button>`).join('') : `<div class="row"><small>${esc(t('Nobody found'))}</small></div>`);
function newChat(group = false) {
  NU.group = group; NU.pick = new Set(); NU.users = null;
  searchUsers('');
  openSheet(() => `<h2 class="sheet-title">${icon(group ? 'users' : 'square-pen')}${esc(group ? t('New group') : t('New chat'))}</h2>
    ${group ? `<label class="input">${icon('type')}<input id="lm-gname" placeholder="${esc(t('Group name'))}" maxlength="60"></label>` : `<button class="row card" data-act="lm-new-group"><span class="row-ic">${icon('users')}</span><span class="row-text"><b>${esc(t('New group'))}</b><small>${esc(t('Chat, call and meet with several people'))}</small></span></button>`}
    <label class="search">${icon('search')}<input id="lm-user-q" placeholder="${esc(t('Name or username'))}" autocomplete="off"></label>
    <p class="hint">${esc(t('Your class is shown first. Search to find anyone on this server.'))}</p>
    <div class="card" id="lm-users">${usersHtml()}</div>
    ${group ? `<button class="btn" data-act="lm-make-group">${icon('users')}${esc(t('Create group'))}</button>` : ''}`, { full: true });
}
/** Photos, files and pinned messages of a chat (from what is loaded). */
function mediaHtml(c) {
  const list = (M.msgs[c.id] || []).filter((m) => !m.deleted);
  const pics = list.filter((m) => m.kind === 'image' && m.file).slice(-12).reverse();
  const files = list.filter((m) => ['file', 'voice', 'video'].includes(m.kind) && m.file).slice(-6).reverse();
  const pins = list.filter((m) => m.pinned).slice(-5).reverse();
  return `${pics.length ? `<div class="section-title">${icon('image')}${esc(t('Photos'))}</div><div class="lm-media">${pics.map((m) => `<button data-act="lm-view" data-id="${m.id}"><img src="${esc(fileUrl(m.file.id))}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    ${files.length ? `<div class="section-title">${icon('file')}${esc(t('Files'))}</div><div class="card">${files.map((m) => `<button class="row" data-act="lm-view" data-id="${m.id}"><span class="row-ic">${icon(m.kind === 'voice' ? 'mic' : m.kind === 'video' ? 'video' : 'file')}</span><span class="row-text"><b>${esc(m.file.name)}</b><small>${esc(m.from?.name || '')} · ${esc(timeOf(m.created))}</small></span></button>`).join('')}</div>` : ''}
    ${pins.length ? `<div class="section-title">${icon('star')}${esc(t('Pinned'))}</div><div class="card">${pins.map((m) => `<button class="row" data-act="lm-goto" data-id="${m.id}"><span class="row-text"><b>${esc(m.from?.name || '')}</b><small>${esc(preview(m).slice(0, 100))}</small></span></button>`).join('')}</div>` : ''}`;
}

// ------------------------------------------------------------ chat design (WhatsApp-like by default)
const DESIGN = {
  msgTheme: [['whatsapp', 'Classic green'], ['lessn', 'App colors'], ['midnight', 'Midnight'], ['ocean', 'Ocean'], ['rose', 'Rose']],
  msgWallpaper: [['doodle', 'Doodles'], ['plain', 'Plain'], ['gradient', 'Gradient'], ['dots', 'Dots'], ['hearts', 'Hearts'], ['none', 'App background']],
  msgBubble: [['tail', 'With tail'], ['round', 'Round'], ['square', 'Square']],
  msgFont: [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']],
};
export const designAttrs = () => `data-mt="${esc(S.settings.msgTheme || 'whatsapp')}" data-mw="${esc(S.settings.msgWallpaper || 'doodle')}" data-mb="${esc(S.settings.msgBubble || 'tail')}" data-mf="${esc(S.settings.msgFont || 'normal')}"`;
function designSheet() {
  closeSheet(true);
  const s = S.settings;
  const seg = (key, label) => `<div class="section-title">${esc(label)}</div><div class="lm-opts">${DESIGN[key].map(([v, l]) => `<button class="lm-opt-b ${(s[key] || DESIGN[key][0][0]) === v ? 'on' : ''}" data-act="lm-design-set" data-k="${key}" data-v="${v}"><i class="sw-${key}-${v}"></i><span>${esc(t(l))}</span></button>`).join('')}</div>`;
  openSheet(() => `<h2 class="sheet-title">${icon('palette')}${esc(t('Chat design'))}</h2>
    <div class="lm-preview" ${designAttrs()}><div class="lm-pv-wall"><div class="msg them first"><div class="bubble"><span class="txt">${esc(t('Hey! Did you do the homework?'))}</span><small>08:40</small></div></div><div class="msg me first"><div class="bubble"><span class="txt">${esc(t('Yes, page 42 📐'))}</span><small>08:41<i class="ticks read">${icon('check', 'mini')}${icon('check', 'mini')}</i></small></div></div></div></div>
    ${seg('msgTheme', t('Colors'))}${seg('msgWallpaper', t('Wallpaper'))}${seg('msgBubble', t('Bubbles'))}${seg('msgFont', t('Text size'))}
    <div class="card"><button class="row toggle-row" data-act="lm-enter"><span class="row-text"><b>${esc(t('Enter sends the message'))}</b><small>${esc(t('On a keyboard; Shift+Enter makes a new line'))}</small></span><span class="switch ${s.msgEnter !== false ? 'on' : ''}"><i></i></span></button>
      <button class="row" data-act="notif-settings"><span class="row-ic">${icon('bell')}</span><span class="row-text"><b>${esc(t('Notifications'))}</b><small>${esc(t('Message notifications, banner and sound'))}</small></span>${icon('chevron-right', 'row-chev')}</button></div>`, { full: true });
}
function setDesign(k, v) {
  S.settings[k] = v;
  import('./core.js').then((m) => { m.store.saveSettings(S.settings); rerenderSheet(); if (['msgs', 'msg-room'].includes(S.view)) { render(); if (S.view === 'msg-room') setTimeout(() => paintMsgs(true), 0); } });
}
const EMOJI = '😀 😂 🥲 😊 😍 🥰 😘 😎 🤓 🤔 🙄 😴 😭 😡 🤯 🥳 😇 🤗 🤫 😬 👍 👎 👏 🙏 💪 👋 🤝 ✌️ 🤞 👀 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 🔥 ✨ 🎉 🎂 🎁 📚 📐 🧪 🎨 ⚽ 🎵 ☕ 🍕 ✅ ❌ ⏰ 📅 💯'.split(' ');
function emojiSheet() {
  openSheet(() => `<div class="lm-emoji">${EMOJI.map((e) => `<button data-act="lm-emoji-put" data-e="${e}">${e}</button>`).join('')}</div>`);
}
function infoSheet() {
  const c = conv();
  if (!c) return;
  const admin = ['owner', 'admin'].includes(c.me?.role);
  openSheet(() => `<div class="lm-info-head">${avatar(c.name, c.color, false, 'big')}<h2>${esc(c.name)}</h2>${c.description ? `<p>${esc(c.description)}</p>` : ''}<small>${esc(c.kind === 'class' ? t('Class chat') : c.kind === 'group' ? t('Group · {n} members', { n: c.members.length }) : t('Direct chat'))}</small></div>
    ${has('calls') ? `<div class="lm-info-acts"><button data-act="lm-call" data-video="0">${icon('volume-2')}<span>${esc(t('Call'))}</span></button><button data-act="lm-call" data-video="1">${icon('video')}<span>${esc(t('Video'))}</span></button><button data-act="lm-search">${icon('search')}<span>${esc(t('Search'))}</span></button></div>` : ''}
    <div class="card">
      <button class="row toggle-row" data-act="lm-set" data-k="muted"><span class="row-text"><b>${esc(t('Mute'))}</b></span><span class="switch ${c.me?.muted ? 'on' : ''}"><i></i></span></button>
      <button class="row toggle-row" data-act="lm-set" data-k="pinned"><span class="row-text"><b>${esc(t('Pin to the top'))}</b></span><span class="switch ${c.me?.pinned ? 'on' : ''}"><i></i></span></button>
      <button class="row toggle-row" data-act="lm-set" data-k="archived"><span class="row-text"><b>${esc(t('Archive'))}</b><small>${esc(t('Hidden from the chat list until a new message comes'))}</small></span><span class="switch ${c.me?.archived ? 'on' : ''}"><i></i></span></button>
      <button class="row" data-act="lm-design"><span class="row-ic">${icon('palette')}</span><span class="row-text"><b>${esc(t('Chat design'))}</b><small>${esc(t('Wallpaper, bubbles, colors, text size'))}</small></span>${icon('chevron-right', 'row-chev')}</button>
      ${c.kind === 'group' && admin ? `<button class="row" data-act="lm-rename"><span class="row-ic">${icon('pencil')}</span><span class="row-text"><b>${esc(t('Rename group'))}</b></span></button>
        <button class="row" data-act="lm-desc"><span class="row-ic">${icon('info')}</span><span class="row-text"><b>${esc(t('Description'))}</b></span></button>
        <button class="row" data-act="lm-add"><span class="row-ic">${icon('user-plus')}</span><span class="row-text"><b>${esc(t('Add people'))}</b></span></button>` : ''}
    </div>
    ${mediaHtml(c)}
    <div class="section-title">${icon('users')}${esc(t('Members'))} · ${c.members.length}</div>
    <div class="card">${c.members.map((m) => `<div class="row">${avatar(m.name, m.color, m.online, 'small')}<span class="row-text"><b>${esc(m.name)}${m.id === myId() ? ` (${esc(t('You'))})` : ''}</b><small>@${esc(m.username)}${m.status ? ` · ${esc(m.status)}` : ''}</small></span>${m.role !== 'member' ? `<em class="tag">${esc(m.role === 'owner' ? t('Owner') : t('Admin'))}</em>` : ''}
      ${m.id !== myId() ? `<button class="icon-btn" data-act="lm-dm" data-u="${esc(m.username)}" aria-label="${esc(t('Message'))}">${icon('message-square')}</button>` : ''}
      ${c.kind === 'group' && admin && m.id !== myId() && m.role !== 'owner' ? `<button class="icon-btn" data-act="lm-member" data-id="${m.id}" aria-label="${esc(t('More'))}">${icon('ellipsis-vertical')}</button>` : ''}</div>`).join('')}</div>
    ${c.kind === 'group' ? `<button class="btn ghost danger-text" data-act="lm-leave">${icon('log-out')}${esc(t('Leave group'))}</button>` : ''}`, { full: true });
}
async function convPatch(body) {
  try { const j = await api(`/api/convs/${M.cur}`, { method: 'PATCH', body }); M.convs = M.convs.map((c) => (c.id === j.conv.id ? j.conv : c)); rerenderSheet(); render(); } catch (e) { toast(t(e.message), 'err'); }
}

// ------------------------------------------------------------ calls (WebRTC mesh: everyone connects to everyone, fine for small groups)
const C = { conv: null, call: null, video: false, local: null, screen: null, peers: new Map(), muted: false, camOff: false, states: {}, started: 0, timer: null, ringing: null, phase: '', min: false, front: true };
const pcConfig = () => ({ iceServers: M.ice || [{ urls: 'stun:stun.l.google.com:19302' }] });
async function startCall(video, join = false) {
  const c = conv();
  if (!c) return;
  if (C.call) { toast(t('You are already in a call'), 'err'); return; }
  try {
    C.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false });
  } catch { toast(t('Camera or microphone permission is needed'), 'err'); return; }
  Object.assign(C, { conv: c.id, video, muted: false, camOff: !video, started: Date.now(), connectedAt: 0, phase: join ? 'connecting' : 'calling', min: false, front: true, hand: false, dm: c.kind === 'dm' });
  window.__lessnInCall = true;
  // phone call routing: earpiece for voice, loudspeaker for video
  C.speaker = !!video;
  if (androidApp()) native.callAudio?.({ on: true, speaker: C.speaker }).catch?.(() => {});
  callUi();
  if (!join) tone('back');
  try {
    const j = await api(`/api/convs/${c.id}/call`, { method: 'POST', body: { action: join ? 'join' : 'start', video } });
    C.call = j.call; M.ice = j.iceServers || M.ice;
    if (!j.others.length && !join) { C.phase = 'ringing'; paintCall(); }
    // the newcomer calls everyone who is already in the call
    for (const other of j.others) await connect(other, true);
    // nobody answers a direct call within 45 s: hang up like a phone
    clearTimeout(C.noAnswer);
    C.noAnswer = setTimeout(() => { if (C.conv === c.id && !C.peers.size) endCall(true, t('No answer')); }, 45000);
  } catch (e) { toast(t(e.message), 'err'); endCall(false); }
}
function peer(id) {
  let p = C.peers.get(id);
  if (p) return p;
  const pc = new RTCPeerConnection(pcConfig());
  p = { pc, stream: new MediaStream(), id };
  C.peers.set(id, p);
  for (const tr of (C.screen || C.local).getTracks()) pc.addTrack(tr, C.local);
  if (C.screen && C.local.getAudioTracks()[0]) { /* audio stays the mic */ }
  pc.onicecandidate = (e) => { if (e.candidate) signal(id, { ice: e.candidate }); };
  pc.ontrack = (e) => {
    for (const tr of e.streams[0]?.getTracks() || [e.track]) if (!p.stream.getTracks().includes(tr)) p.stream.addTrack(tr);
    // video starts "muted" until the first frames arrive: show it as soon as it really plays
    e.track.onunmute = () => tileState(id); e.track.onmute = () => tileState(id); e.track.onended = () => tileState(id);
    paintCall();
  };
  pc.onconnectionstatechange = () => {
    const st = pc.connectionState;
    if (st === 'connected') {
      p.restarts = 0; clearTimeout(p.dropTimer); C.reconnecting = false;
      if (C.phase !== 'live') { C.phase = 'live'; C.connectedAt = Date.now(); stopTone(); clearTimeout(C.noAnswer); }
    }
    // the network changed (Wi-Fi ↔ mobile data) or dropped for a moment: reconnect instead of hanging up
    if (st === 'disconnected') { clearTimeout(p.dropTimer); p.dropTimer = setTimeout(() => { if (pc.connectionState === 'disconnected') restartIce(p); }, 3500); C.reconnecting = true; }
    if (st === 'failed') {
      if ((p.restarts || 0) < 3) { C.reconnecting = true; restartIce(p); } else { C.peers.delete(id); C.reconnecting = false; if (C.dm && !C.peers.size && C.phase === 'live') { endCall(true, t('Connection lost')); return; } }
    }
    if (st === 'closed') { C.peers.delete(id); if (C.dm && !C.peers.size && C.phase === 'live') { endCall(true); return; } }
    paintCall();
  };
  return p;
}
/** New network path for a call (ICE restart). Only one side starts it, so the offers don't collide. */
async function restartIce(p) {
  p.restarts = (p.restarts || 0) + 1;
  if (myId() > p.id) return; // the other side restarts
  try { await p.pc.setLocalDescription(await p.pc.createOffer({ iceRestart: true })); signal(p.id, { sdp: p.pc.localDescription }); } catch (e) { console.warn('ice restart', e); }
}
async function connect(id, offer) {
  const p = peer(id);
  if (offer) { await p.pc.setLocalDescription(await p.pc.createOffer()); signal(id, { sdp: p.pc.localDescription }); }
}
const signal = (to, data) => api(`/api/convs/${C.conv}/call`, { method: 'POST', body: { action: 'signal', to, data } }).catch(() => {});
async function callEvent(ev) {
  const c = conv(ev.conv);
  if (ev.type === 'call-end') { if (c) c.call = null; if (C.conv === ev.conv) endCall(false); if (C.ringing?.conv === ev.conv) stopRing(); paint(ev.conv); if (S.view === 'msg-room') render(); return; }
  if (ev.type === 'call-decline') { if (C.conv === ev.conv) { if (C.dm && !C.peers.size) endCall(true, t('Declined')); else toast(t('{name} declined', { name: ev.name })); } return; }
  if (C.conv !== ev.conv) { if (c && ev.type === 'call-join') { c.call = c.call || { people: [] }; } return; }
  if (ev.type === 'call-join') { if (C.phase !== 'live') { C.phase = 'connecting'; stopTone(); } else if (!C.dm) toast(t('{name} joined', { name: ev.name })); paintCall(); }
  if (ev.type === 'call-leave') { const p = C.peers.get(ev.user); p?.pc.close(); C.peers.delete(ev.user); if (C.dm && !C.peers.size) { endCall(true); return; } paintCall(); }
  if (ev.type === 'call-state') { C.states[ev.user] = ev.state; paintCall(); }
  if (ev.type === 'call-signal') {
    const p = peer(ev.from);
    const d = ev.data || {};
    try {
      if (d.sdp) {
        await p.pc.setRemoteDescription(d.sdp);
        if (d.sdp.type === 'offer') { await p.pc.setLocalDescription(await p.pc.createAnswer()); signal(ev.from, { sdp: p.pc.localDescription }); }
        for (const ice of p.pending || []) await p.pc.addIceCandidate(ice).catch(() => {});
        p.pending = [];
      } else if (d.ice) {
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.ice).catch(() => {}); else (p.pending ||= []).push(d.ice);
      }
    } catch (e) { console.warn('call', e); }
  }
}
// tones made in the browser: ringback while calling (like a phone line) and the ringtone for incoming calls
const Tone = { ctx: null, timer: null };
function tone(kind) {
  stopTone();
  try {
    const ctx = Tone.ctx || (Tone.ctx = new (window.AudioContext || window.webkitAudioContext)());
    ctx.resume?.();
    const beep = (f, at, dur, vol) => {
      const g = ctx.createGain(); g.gain.value = 0; g.connect(ctx.destination);
      const t0 = ctx.currentTime + at;
      g.gain.setTargetAtTime(vol, t0, 0.015); g.gain.setTargetAtTime(0, t0 + dur, 0.03);
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(g); o.start(t0); o.stop(t0 + dur + 0.25);
    };
    const play = kind === 'ring'
      ? () => { [0, 0.2, 0.4, 0.6].forEach((at, i) => beep(i % 2 ? 784 : 1047, at, 0.16, 0.09)); [1.2, 1.4, 1.6, 1.8].forEach((at, i) => beep(i % 2 ? 784 : 1047, at, 0.16, 0.09)); }
      : () => beep(425, 0, 1, 0.05);
    play();
    Tone.timer = setInterval(play, kind === 'ring' ? 3200 : 4000);
  } catch { /* no audio */ }
}
function stopTone() { clearInterval(Tone.timer); Tone.timer = null; }

function endCall(tellServer = true, reason = '') {
  if (tellServer && C.conv) api(`/api/convs/${C.conv}/call`, { method: 'POST', body: { action: 'leave' } }).catch(() => {});
  stopTone(); clearTimeout(C.noAnswer); clearTimeout(C.uiTimer);
  for (const p of C.peers.values()) p.pc.close();
  C.peers.clear();
  C.local?.getTracks().forEach((x) => x.stop()); C.screen?.getTracks().forEach((x) => x.stop());
  const c = conv(C.conv);
  const secs = C.connectedAt ? Math.round((Date.now() - C.connectedAt) / 1000) : 0;
  Object.assign(C, { conv: null, call: null, local: null, screen: null, states: {}, phase: '', min: false });
  clearInterval(C.timer); clearInterval(C.levelTimer);
  window.__lessnInCall = false;
  if (androidApp()) native.callAudio?.({ on: false }).catch?.(() => {});
  document.documentElement.classList.remove('call-min');
  const root = document.getElementById('call-root');
  if (!root) return;
  // a short "call ended" screen like on a phone
  root.classList.remove('min');
  root.classList.add('ended');
  root.innerHTML = `<div class="cl-bg" style="--c:${esc(c?.color || colorFor(c?.name || 'x'))}"></div><div class="cl-end">${avatar(c?.name, c?.color, false, 'xl')}<b>${esc(c?.name || '')}</b><small>${esc(reason || t('Call ended'))}${secs ? ` · ${fmtSec(secs)}` : ''}</small></div>`;
  setTimeout(() => root.remove(), 1500);
}
function callUi() {
  let root = document.getElementById('call-root');
  if (!root) { root = document.createElement('div'); root.id = 'call-root'; root.className = 'call-root'; document.body.appendChild(root); }
  const c = conv(C.conv);
  root.className = 'call-root';
  root.innerHTML = `<div class="cl-bg" style="--c:${esc(c?.color || colorFor(c?.name || 'x'))}"></div>
    <div class="cl-stage" data-act="lm-c-ui"></div>
    <video id="call-self" class="call-self" autoplay playsinline muted></video>
    <div class="cl-top">
      <button class="cl-min" data-act="lm-c-min" aria-label="${esc(t('Back to the chat'))}">${icon('chevron-down')}</button>
      <div class="cl-title"><b>${esc(c?.name || t('Call'))}</b><small id="call-status"></small></div>
      <span class="cl-lock">${icon('lock', 'mini')}${esc(t('Lessn call'))}</span>
    </div>
    <div class="cl-pill" data-act="lm-c-max">${avatar(c?.name, c?.color, false, 'small')}<span><b>${esc(c?.name || '')}</b><small id="call-pill-time"></small></span>${icon('phone')}</div>
    <div class="cl-controls"></div>`;
  bindSelfDrag(root.querySelector('#call-self'));
  clearInterval(C.timer);
  C.timer = setInterval(paintStatus, 1000);
  watchLevels();
  paintCall();
}
function statusText() {
  if (C.reconnecting && C.phase === 'live') return t('Reconnecting…');
  if (C.phase === 'calling') return t('Calling…');
  if (C.phase === 'ringing') return t('Ringing…');
  if (C.phase === 'connecting') return t('Connecting…');
  const s = C.connectedAt ? (Date.now() - C.connectedAt) / 1000 : 0;
  return `${fmtSec(s)}${C.peers.size > 1 ? ` · ${t('{n} in the call', { n: C.peers.size + 1 })}` : ''}`;
}
function paintStatus() {
  const st = document.getElementById('call-status'); if (st) st.textContent = statusText();
  const pt = document.getElementById('call-pill-time'); if (pt) pt.textContent = statusText();
}
function paintCall() {
  const root = document.getElementById('call-root');
  if (!root || !C.conv || root.classList.contains('ended')) return;
  const c = conv(C.conv);
  const member = (id) => c?.members.find((m) => m.id === id) || {};
  const peers = [...C.peers.values()];
  const hasVid = (p) => p.stream.getVideoTracks().some((x) => x.readyState === 'live' && !x.muted) && C.states[p.id]?.camera !== false;
  const anyVideo = peers.some(hasVid);
  root.classList.toggle('waiting', !peers.length);
  root.classList.toggle('solo', peers.length === 1);
  root.classList.toggle('many', peers.length > 1);
  root.classList.toggle('video-mode', anyVideo || (!peers.length && !C.camOff));
  root.classList.toggle('cam', !C.camOff);
  root.classList.toggle('min', C.min);
  document.documentElement.classList.toggle('call-min', !!C.min);
  root.dataset.n = String(Math.min(peers.length, 6));
  // the stage: one tile per person, made once (so videos don't restart), updated in place
  const stage = root.querySelector('.cl-stage');
  if (!peers.length) {
    if (!stage.querySelector('.cl-wait')) stage.innerHTML = `<div class="cl-wait"><span class="cl-rings"><i></i><i></i><i></i>${avatar(c?.name, c?.color, false, 'xl')}</span></div>`;
  } else {
    stage.querySelector('.cl-wait')?.remove();
    const seen = new Set();
    for (const p of peers) {
      seen.add(String(p.id));
      let tile = stage.querySelector(`[data-peer="${p.id}"]`);
      const m = member(p.id);
      if (!tile) {
        tile = document.createElement('div');
        tile.className = 'call-tile'; tile.dataset.peer = p.id;
        tile.innerHTML = `<video autoplay playsinline></video><span class="cl-tav">${avatar(m.name, m.color, false, 'xl call-av')}</span><span class="call-name"></span>`;
        stage.appendChild(tile);
        tile.querySelector('video').srcObject = p.stream;
      }
      const v = tile.querySelector('video');
      if (v.srcObject !== p.stream) v.srcObject = p.stream;
      tile.classList.toggle('has-video', hasVid(p));
      const st = C.states[p.id] || {};
      tile.querySelector('.call-name').innerHTML = `${st.muted ? icon('mic-off', 'mini off') : ''}${st.hand ? '✋ ' : ''}${esc(m.name || '')}`;
    }
    stage.querySelectorAll('.call-tile').forEach((el) => { if (!seen.has(el.dataset.peer)) el.remove(); });
  }
  const self = document.getElementById('call-self');
  if (self && self.srcObject !== (C.screen || C.local)) self.srcObject = C.screen || C.local;
  self?.classList.toggle('off', C.camOff && !C.screen);
  self?.classList.toggle('mirror', !C.screen && C.front);
  // buttons with labels, like the phone app
  const btn = (act, ic, label, cls = '') => `<div class="cl-b ${cls}"><button data-act="${act}" aria-label="${esc(label)}">${ic}</button><span>${esc(label)}</span></div>`;
  const touch = matchMedia('(pointer: coarse)').matches;
  root.querySelector('.cl-controls').innerHTML = `<div class="cl-row">
      ${btn('lm-c-mute', icon(C.muted ? 'mic-off' : 'mic'), C.muted ? t('Unmute') : t('Mute'), C.muted ? 'on' : '')}
      ${androidApp() ? btn('lm-c-speaker', icon(C.speaker ? 'volume-2' : 'ear'), t('Speaker'), C.speaker ? 'on' : '') : ''}
      ${btn('lm-c-cam', icon(C.camOff ? 'video-off' : 'video'), t('Camera'), C.camOff ? '' : 'on')}
      ${!C.camOff && touch ? btn('lm-c-flip', icon('switch-camera'), t('Flip')) : ''}
      ${navigator.mediaDevices?.getDisplayMedia && !touch ? btn('lm-c-screen', icon('monitor'), t('Share screen'), C.screen ? 'on' : '') : ''}
      ${!C.dm ? btn('lm-c-hand', '✋', t('Raise hand'), C.hand ? 'on' : '') : ''}
      ${btn('lm-c-min', icon('message-square'), t('Chat'))}
    </div>
    <div class="cl-hang">${btn('lm-c-end', icon('phone-off'), t('End'), 'hang')}</div>`;
  paintStatus();
  uiSoon();
}
/** In a video call the buttons hide after a few seconds; a tap shows them again. */
function uiSoon() {
  const root = document.getElementById('call-root');
  clearTimeout(C.uiTimer);
  root?.classList.remove('ui-off');
  C.uiTimer = setTimeout(() => { const r = document.getElementById('call-root'); if (r?.classList.contains('video-mode') && !r.classList.contains('waiting')) r.classList.add('ui-off'); }, 4500);
}
/** A ring around the person who is talking. */
function watchLevels() {
  clearInterval(C.levelTimer);
  const meters = new Map();
  C.levelTimer = setInterval(() => {
    try {
      const ctx = Tone.ctx || (Tone.ctx = new (window.AudioContext || window.webkitAudioContext)());
      for (const p of C.peers.values()) {
        if (!meters.has(p.id) && p.stream.getAudioTracks().length) {
          const an = ctx.createAnalyser(); an.fftSize = 256;
          ctx.createMediaStreamSource(p.stream).connect(an);
          meters.set(p.id, { an, buf: new Uint8Array(an.fftSize) });
        }
        const m = meters.get(p.id);
        if (!m) continue;
        m.an.getByteTimeDomainData(m.buf);
        let sum = 0; for (const x of m.buf) sum += (x - 128) ** 2;
        const level = Math.sqrt(sum / m.buf.length);
        document.querySelector(`#call-root [data-peer="${p.id}"]`)?.classList.toggle('speaking', level > 6 && !C.states[p.id]?.muted);
      }
    } catch { clearInterval(C.levelTimer); }
  }, 150);
}
/** Drag your own picture into any corner. */
function bindSelfDrag(v) {
  if (!v) return;
  let d = null;
  v.addEventListener('pointerdown', (e) => { d = { x: e.clientX, y: e.clientY, r: v.getBoundingClientRect() }; v.setPointerCapture(e.pointerId); v.style.transition = 'none'; });
  v.addEventListener('pointermove', (e) => { if (!d) return; v.style.translate = `${e.clientX - d.x}px ${e.clientY - d.y}px`; });
  v.addEventListener('pointerup', (e) => {
    if (!d) return;
    const cx = d.r.left + d.r.width / 2 + (e.clientX - d.x); const cy = d.r.top + d.r.height / 2 + (e.clientY - d.y);
    d = null; v.style.transition = ''; v.style.translate = '';
    v.dataset.corner = `${cy < innerHeight / 2 ? 't' : 'b'}${cx < innerWidth / 2 ? 'l' : 'r'}`;
  });
}
function tileState(id) {
  const tile = document.querySelector(`#call-root [data-peer="${id}"]`);
  const p = C.peers.get(id);
  if (tile && p) tile.classList.toggle('has-video', p.stream.getVideoTracks().some((x) => x.readyState === 'live' && !x.muted));
  paintCall();
}
function sendState() { api(`/api/convs/${C.conv}/call`, { method: 'POST', body: { action: 'state', muted: C.muted, camera: !C.camOff, screen: !!C.screen, hand: !!C.hand } }).catch(() => {}); }
async function toggleCam() {
  C.camOff = !C.camOff;
  let track = C.local.getVideoTracks()[0];
  if (!track && !C.camOff) {
    try {
      const v = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      track = v.getVideoTracks()[0];
      C.local.addTrack(track);
      for (const p of C.peers.values()) { p.pc.addTrack(track, C.local); await connect(p.id, true); }
    } catch { C.camOff = true; toast(t('Camera permission is needed'), 'err'); }
  }
  if (track) track.enabled = !C.camOff;
  sendState(); paintCall();
}
/** Front / back camera on the phone. */
async function flipCam() {
  const old = C.local?.getVideoTracks()[0];
  if (!old) return;
  try {
    const v = await navigator.mediaDevices.getUserMedia({ video: { facingMode: C.front ? 'environment' : 'user' } });
    const track = v.getVideoTracks()[0];
    C.front = !C.front;
    C.local.removeTrack(old); old.stop(); C.local.addTrack(track);
    await replaceVideo(track);
    const self = document.getElementById('call-self'); if (self) { self.srcObject = null; self.srcObject = C.local; }
    paintCall();
  } catch { toast(t('Could not switch the camera'), 'err'); }
}
async function toggleScreen() {
  if (C.screen) { C.screen.getTracks().forEach((x) => x.stop()); C.screen = null; await replaceVideo(C.local.getVideoTracks()[0] || null); paintCall(); sendState(); return; }
  try {
    C.screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    const track = C.screen.getVideoTracks()[0];
    track.onended = () => { if (C.screen) toggleScreen(); };
    await replaceVideo(track);
    paintCall(); sendState();
  } catch { C.screen = null; }
}
async function replaceVideo(track) {
  for (const p of C.peers.values()) {
    const sender = p.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (sender) await sender.replaceTrack(track);
    else if (track) { p.pc.addTrack(track, C.local); await connect(p.id, true); }
  }
}
function ring(ev) {
  const c = conv(ev.conv);
  if (c) c.call = { id: ev.call };
  if (C.conv || c?.me?.muted) return;
  C.ringing = ev;
  const root = document.createElement('div');
  root.id = 'ring-root'; root.className = 'ring-root';
  const dm = c?.kind === 'dm';
  root.innerHTML = `<div class="cl-bg" style="--c:${esc(ev.from.color || colorFor(ev.from.name || 'x'))}"></div>
    <div class="ring-top"><small>${icon(ev.video ? 'video' : 'phone', 'mini')}${esc(ev.video ? t('Lessn video call') : t('Lessn call'))}</small>
      <b>${esc(dm ? ev.from.name : c?.name || ev.from.name)}</b>
      <span>${esc(dm ? t('is calling you…') : t('{name} started a call', { name: ev.from.name }))}</span></div>
    <span class="cl-rings ring-av"><i></i><i></i><i></i>${avatar(dm ? ev.from.name : c?.name, dm ? ev.from.color : c?.color, false, 'xl')}</span>
    <div class="ring-acts">
      <div class="cl-b hang"><button data-act="lm-decline" aria-label="${esc(t('Decline'))}">${icon('phone-off')}</button><span>${esc(t('Decline'))}</span></div>
      <div class="cl-b accept"><button data-act="lm-accept" data-video="${ev.video ? 1 : 0}" aria-label="${esc(t('Accept'))}">${icon(ev.video ? 'video' : 'phone')}</button><span>${esc(t('Accept'))}</span></div>
    </div>
    ${ev.video ? `<button class="ring-audio" data-act="lm-accept" data-video="0">${icon('video-off', 'mini')}${esc(t('Answer without video'))}</button>` : ''}`;
  document.getElementById('ring-root')?.remove();
  document.body.appendChild(root);
  tone('ring');
  C.ringTimer = setTimeout(stopRing, 45000);
}
function stopRing() { stopTone(); clearTimeout(C.ringTimer); C.ringing = null; const r = document.getElementById('ring-root'); if (r) { r.classList.add('out'); setTimeout(() => r.remove(), 250); } }

// ------------------------------------------------------------ notifications
// Android: a small service in the app (ChatService) shows them, also with Lessn closed; here only the session goes there.
// PC: Windows notifications while Lessn runs in the tray. Browser: system notifications when allowed.
// Inside the app: a banner at the top (like WhatsApp) when a message comes in another chat.
const androidApp = () => hasNative() && !window.Capacitor?.isDesktop;
export function configureChatNotifications() {
  if (!androidApp()) return;
  const a = account();
  const on = !!(signedIn() && has('messenger') && S.settings.msgNotify !== false);
  // Android 13+: ask once for the notification permission
  if (on && !localStorage.getItem('lessn:chatPerm')) { localStorage.setItem('lessn:chatPerm', '1'); native.request?.(['notifications']).catch?.(() => {}); }
  native.setChatConfig({
    enabled: on, instant: S.settings.msgInstant !== false, session: on ? a?.session : null, server: serverUrl(), me: a?.me?.id ?? -1, version: VERSION,
    labels: {
      chMessages: t('Messages'), chCalls: t('Calls'), chLive: t('Chat connection (can be hidden)'), you: t('You'), reply: t('Reply'), message: t('Message'),
      markRead: t('Mark as read'), photo: t('Photo'), video: t('Video'), voice: t('Voice message'), missedCall: t('Missed call'), deleted: t('Message deleted'),
      call: t('Lessn call'), videoCall: t('Lessn video call'), answer: t('Answer'), notSent: t('Not sent. Open Lessn to try again.'),
      liveTitle: t('Lessn chats are connected'), liveText: t('So messages arrive at once. Tap to hide this notice.'),
    },
  });
}
let activeSent;
/** Tells Android which chat is open (no notification for it, and its notification goes away). */
export function trackActiveChat() {
  if (!androidApp()) return;
  const open = S.view === 'msg-room' || (S.view === 'msgs' && document.querySelector('.lm-split .lm-room')) ? M.cur : null;
  if (open === activeSent) return;
  activeSent = open;
  native.setActiveChat(open);
}
function notifyIncoming(c, m) {
  if (S.settings.msgNotify === false) return;
  const viewing = !document.hidden && M.cur === c.id && document.querySelector('.lm-room');
  if (viewing) return;
  const who = c.kind === 'dm' ? m.from?.name || c.name : `${m.from?.name || ''} @ ${c.name}`;
  const text = preview(m).slice(0, 160);
  if (document.hidden) {
    if (window.Capacitor?.isDesktop) native.notify?.({ title: who, body: text, target: `chat:${c.id}` })?.catch?.(() => {});
    else if (!hasNative() && 'Notification' in window && Notification.permission === 'granted') {
      try { const n = new Notification(who, { body: text, icon: 'icon.png', tag: `lessn-${c.id}` }); n.onclick = () => { window.focus(); openChat(c.id); n.close(); }; } catch { /* not allowed */ }
    }
    return; // Android: the app's notification service shows it
  }
  if (S.settings.msgBanner !== false) banner(c, m, who, text);
  if (S.settings.msgSound !== false) pop();
}
let bannerTimer;
function banner(c, m, who, text) {
  let el = document.getElementById('lm-banner');
  if (!el) {
    el = document.createElement('button');
    el.id = 'lm-banner'; el.className = 'lm-banner';
    document.body.appendChild(el);
    let y0 = null;
    el.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchmove', (e) => { if (y0 == null) return; const dy = Math.min(0, e.touches[0].clientY - y0); el.style.transform = `translateY(${dy}px)`; }, { passive: true });
    el.addEventListener('touchend', (e) => { const dy = (e.changedTouches[0]?.clientY ?? 0) - (y0 ?? 0); el.style.transform = ''; y0 = null; if (dy < -30) hideBanner(); });
  }
  el.dataset.act = 'lm-banner'; el.dataset.id = c.id;
  el.innerHTML = `${avatar(c.kind === 'dm' ? m.from?.name : c.name, c.kind === 'dm' ? m.from?.color : c.color, false, '')}<span><b>${esc(who)}</b><small>${esc(text)}</small></span><em>${esc(t('now'))}</em>`;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, 4500);
}
function hideBanner() { const el = document.getElementById('lm-banner'); if (el) el.classList.remove('show'); }
/** A soft "pop" for a new message (made in the browser, no sound file). */
function pop() {
  try {
    const ctx = Tone.ctx || (Tone.ctx = new (window.AudioContext || window.webkitAudioContext)());
    ctx.resume?.();
    const g = ctx.createGain(); g.connect(ctx.destination);
    const o = ctx.createOscillator(); o.type = 'sine'; o.connect(g);
    const t0 = ctx.currentTime;
    o.frequency.setValueAtTime(660, t0); o.frequency.exponentialRampToValueAtTime(990, t0 + 0.09);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.08, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    o.start(t0); o.stop(t0 + 0.25);
  } catch { /* no audio */ }
}
/** Opens a chat from a notification. */
export async function openChat(id, { ringing = false } = {}) {
  M.loading = false; await loadConvs();
  const c = conv(id);
  if (!c) { setView('msgs', 'left'); return; }
  await openConv(id);
  // opened from a call notification: show the ringing screen if the call is still on
  if (ringing && c.call && !C.conv) ring({ conv: id, call: c.call.id, video: !!c.call.video, from: { name: c.kind === 'dm' ? c.name : (c.call.people?.[0]?.name || c.name), color: c.color } });
}

// ------------------------------------------------------------ clicks
export function msgAction(act, d, el) {
  const X = {
    'lm-open': () => openConv(d.id),
    'lm-banner': () => { hideBanner(); openConv(d.id); }, 'lm-new': () => newChat(false), 'lm-new-group': () => newChat(true),
    'lm-class': async () => { closeSheet(true); if (!M.convs) await loadConvs(); const c = M.convs?.find((x) => x.kind === 'class'); if (c) openConv(c.id); else toast(t('No class chat yet'), 'err'); },
    'lm-dm': async () => { closeSheet(true); try { const j = await api('/api/convs', { method: 'POST', body: { kind: 'dm', with: d.u } }); if (!conv(j.conv.id)) M.convs = [j.conv, ...(M.convs || [])]; openConv(j.conv.id); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-pickuser': () => { if (NU.pick.has(d.u)) NU.pick.delete(d.u); else NU.pick.add(d.u); el.querySelector('.lm-check')?.classList.toggle('on', NU.pick.has(d.u)); },
    'lm-make-group': async () => {
      const name = document.getElementById('lm-gname')?.value.trim();
      if (!name) { toast(t('Give the group a name'), 'err'); return; }
      try { const j = await api('/api/convs', { method: 'POST', body: { kind: 'group', name, members: [...NU.pick] } }); closeSheet(true); M.convs = [j.conv, ...(M.convs || [])]; openConv(j.conv.id); } catch (e) { toast(t(e.message), 'err'); }
    },
    'lm-attach': attachMenu, 'lm-pick': () => { closeSheet(true); document.getElementById(d.input)?.click(); }, 'lm-poll': newPoll,
    'lm-menu': () => { if (!getSelection()?.toString() && !matchMedia('(pointer: coarse)').matches) msgMenu(d.id); },
    'lm-do': () => msgDo(d.do, d.id),
    'lm-react': async () => { closeSheet(true); try { upsertMsg((await api(`/api/messages/${d.id}/react`, { method: 'POST', body: { emoji: d.e } })).message); paintMsgs(); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-vote': async () => { try { upsertMsg((await api(`/api/messages/${d.id}/vote`, { method: 'POST', body: { option: Number(d.i) } })).message); paintMsgs(); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-reply-x': () => { M.reply = null; if (M.edit) { M.edit = null; $('#lm-input').value = ''; } paintReply(); },
    'lm-more': loadOlder,
    'lm-goto': async () => {
      closeSheet(true);
      // older message: load until it is there, then jump to it and let it blink
      for (let i = 0; i < 20 && !document.querySelector(`.lm-room [data-mid="${d.id}"]`) && M.more[M.cur]; i++) { olderBusy = false; await loadOlder(); }
      const el2 = document.querySelector(`.lm-room [data-mid="${d.id}"]`);
      if (!el2) return;
      el2.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el2.classList.remove('flash'); void el2.offsetWidth; el2.classList.add('flash');
    },
    'lm-view': async () => {
      const m = (M.msgs[M.cur] || []).find((x) => x.id === Number(d.id));
      if (!m?.file) return;
      const { openViewer } = await import('./viewer.js');
      openViewer({ name: m.file.name, size: m.file.size, mime: m.file.mime, request: { url: fileUrl(m.file.id) } });
    },
    'lm-voice': async () => { if (await voiceStart()) voiceLocked(); }, 'lm-voice-cancel': () => voiceStop(false), 'lm-voice-send': () => voiceStop(true),
    'lm-play': () => vpPlay(d.id),
    'lm-seek': () => { if (P.id !== Number(d.id) || !P.audio?.duration) { vpPlay(d.id); return; } const r = el.getBoundingClientRect(); const x = (window.__lessnLastX ?? r.left) - r.left; P.audio.currentTime = Math.max(0, Math.min(1, x / r.width)) * P.audio.duration; vpPaint(); },
    'lm-speed': () => { P.speed = P.speed === 1 ? 1.5 : P.speed === 1.5 ? 2 : 1; if (P.audio) P.audio.playbackRate = P.speed; vpPaint(); },
    'lm-jump': () => { const sc = chatBox(); if (sc) sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' }); M.newBelow = 0; paintJump(); },
    'lm-info': infoSheet,
    'lm-filter': () => { M.filter = d.f; render(); },
    'chatapp-exit': () => import('./chatapp.js').then((m) => m.exitChatApp()),
    'lm-tab': () => { M.tab = d.v; if (d.v === 'calls') M.calls = null; if (d.v === 'contacts') M.contacts = null; render(); },
    'lm-callback': async () => { await openConv(d.id); startCall(d.video === '1'); },
    'lm-dm-call': async () => { const j = await api('/api/convs', { method: 'POST', body: { kind: 'dm', with: d.u } }); if (!conv(j.conv.id)) M.convs = [j.conv, ...(M.convs || [])]; await openConv(j.conv.id); startCall(d.video === '1'); },
    'lm-retry': () => flushOutbox(),
    'lm-row-set': async () => {
      closeSheet(true);
      const c = conv(d.id);
      if (!c) return;
      if (d.k === 'read') { const list = M.msgs[c.id]; const upto = list?.length ? list[list.length - 1].id : c.last?.id; c.unread = 0; if (upto) api(`/api/convs/${c.id}/read`, { method: 'POST', body: { upto } }).catch(() => {}); paintList(); render(); return; }
      try { const j = await api(`/api/convs/${c.id}/settings`, { method: 'POST', body: { [d.k]: !c.me?.[d.k] } }); M.convs = M.convs.map((x) => (x.id === j.conv.id ? j.conv : x)); M.convs.sort((a, b) => (b.me?.pinned - a.me?.pinned) || (b.updated - a.updated)); render(); } catch (e) { toast(t(e.message), 'err'); }
    },
    'lm-design': designSheet, 'lm-design-set': () => setDesign(d.k, d.v),
    'lm-enter': () => setDesign('msgEnter', S.settings.msgEnter === false),
    'lm-emoji': emojiSheet,
    'lm-emoji-put': () => { const el2 = $('#lm-input'); if (el2) { const p = el2.selectionStart ?? el2.value.length; el2.value = el2.value.slice(0, p) + d.e + el2.value.slice(p); } closeSheet(true); el2?.focus(); },
    'lm-set': async () => { const c = conv(); try { const j = await api(`/api/convs/${c.id}/settings`, { method: 'POST', body: { [d.k]: !c.me[d.k] } }); M.convs = M.convs.map((x) => (x.id === j.conv.id ? j.conv : x)); rerenderSheet(); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-rename': async () => { const v = await uiPrompt(t('Group name'), conv().name); if (v) convPatch({ name: v }); },
    'lm-desc': async () => { const v = await uiPrompt(t('Description'), conv().description || '', { multiline: true }); if (v != null) convPatch({ description: v }); },
    'lm-add': () => { closeSheet(true); NU.group = true; NU.pick = new Set(); NU.users = null; searchUsers(''); openSheet(() => `<h2 class="sheet-title">${icon('user-plus')}${esc(t('Add people'))}</h2><label class="search">${icon('search')}<input id="lm-user-q" placeholder="${esc(t('Name or username'))}"></label><div class="card" id="lm-users">${usersHtml()}</div><button class="btn" data-act="lm-add-go">${esc(t('Add'))}</button>`, { full: true }); },
    'lm-add-go': () => { closeSheet(true); convPatch({ add: [...NU.pick] }); },
    'lm-member': () => {
      const m = conv().members.find((x) => x.id === Number(d.id));
      openMenu(el, [['admin', m.role === 'admin' ? t('Remove admin') : t('Make admin')], ['remove', t('Remove from group')]], '', (v) => {
        if (v === 'admin') convPatch({ roles: { [m.id]: m.role === 'admin' ? 'member' : 'admin' } });
        if (v === 'remove') convPatch({ remove: [m.id] });
      });
    },
    'lm-leave': async () => { if (!await uiConfirm(t('Leave this group?'), { danger: true, ok: t('Leave') })) return; try { await api(`/api/convs/${M.cur}/leave`, { method: 'POST', body: {} }); closeSheet(true); M.convs = M.convs.filter((c) => c.id !== M.cur); setView('msgs', 'right'); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-search': async () => {
      closeSheet(true);
      const q = await uiPrompt(t('Search in this chat'), '');
      if (!q) return;
      try { const j = await api(`/api/convs/${M.cur}/messages?q=${encodeURIComponent(q)}`); openSheet(() => `<h2 class="sheet-title">${icon('search')}${esc(q)}</h2><div class="card">${j.messages.map((m) => `<button class="row" data-act="lm-goto" data-id="${m.id}"><span class="row-text"><b>${esc(m.from?.name || '')}</b><small>${esc(m.text.slice(0, 120))} · ${esc(timeOf(m.created))}</small></span></button>`).join('') || `<div class="row"><small>${esc(t('Nothing found'))}</small></div>`}</div>`); } catch (e) { toast(t(e.message), 'err'); }
    },
    'lm-call': () => { closeSheet(true); startCall(d.video === '1'); },
    'lm-join': () => startCall(false, true),
    'lm-accept': async () => { const ev = C.ringing; stopRing(); if (!ev) return; if (M.cur !== ev.conv) await openConv(ev.conv); startCall(d.video === '1', true); },
    'lm-decline': () => { const ev = C.ringing; stopRing(); if (ev) api(`/api/convs/${ev.conv}/call`, { method: 'POST', body: { action: 'decline' } }).catch(() => {}); },
    'lm-c-mute': () => { C.muted = !C.muted; C.local?.getAudioTracks().forEach((x) => { x.enabled = !C.muted; }); sendState(); paintCall(); },
    'lm-c-cam': toggleCam, 'lm-c-screen': toggleScreen,
    'lm-c-hand': () => { C.hand = !C.hand; sendState(); paintCall(); },
    'lm-c-flip': flipCam,
    'lm-c-speaker': () => { C.speaker = !C.speaker; native.callAudio?.({ on: true, speaker: C.speaker }).catch?.(() => {}); paintCall(); },
    'lm-c-min': () => { C.min = true; paintCall(); if (C.conv && M.cur !== C.conv) openConv(C.conv); },
    'lm-c-max': () => { C.min = false; paintCall(); },
    'lm-c-ui': () => { const r = document.getElementById('call-root'); if (r?.classList.contains('ui-off')) uiSoon(); else if (r?.classList.contains('video-mode')) { clearTimeout(C.uiTimer); r.classList.add('ui-off'); } },
    'lm-c-end': () => endCall(true),
  };
  if (!X[act]) return false;
  Promise.resolve(X[act]()).catch((e) => toast(t(e.message), 'err'));
  return true;
}
export { M as _messengerState, openAccount };
