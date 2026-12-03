// Lessn messenger (on the Lessn server, for everyone with a Lessn account):
// chats, groups, your class group, photos, files, voice messages, polls, replies, reactions, edit, delete, pin,
// read receipts, typing, online status, search, and calls / video calls / group meetings with screen sharing (WebRTC).
import { S, t, esc, icon, toast, openSheet, closeSheet, rerenderSheet, uiConfirm, uiPrompt, emptyState, skeleton, fmt, colorFor, $, openMenu } from './core.js';
import { render, setView } from './app.js';
import { api, signedIn, has, whyNot, account, fileUrl, onLive, startLive, openAccount, serverUrl } from './srv.js';

const M = { convs: null, cur: null, msgs: {}, reads: {}, typing: {}, me: null, reply: null, edit: null, q: '', loading: false, more: {}, live: false, ice: null };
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
  M.msgs[id] = before ? [...j.messages, ...cur] : j.messages;
  M.more[id] = j.messages.length >= 60;
  M.reads[id] = Object.fromEntries(j.reads.map((r) => [r.account_id, r.last_read]));
}
/** Messages that came while the app was closed. */
async function catchUp(id) {
  const list = M.msgs[id] || [];
  const last = list[list.length - 1]?.id || 0;
  try { const j = await api(`/api/convs/${id}/messages?after=${last}`); for (const m of j.messages) upsertMsg(m); if (S.view === 'msg-room' && M.cur === id) { paintMsgs(); markRead(id); } } catch { /* offline */ }
}
function upsertMsg(m) {
  const list = M.msgs[m.conv];
  if (list) { const i = list.findIndex((x) => x.id === m.id); if (i >= 0) list[i] = m; else list.push(m); }
  const c = conv(m.conv);
  if (c && (!c.last || c.last.id <= m.id)) { c.last = m; c.updated = m.created; }
}
function ensureLive() {
  if (M.live) return;
  M.live = true;
  onLive(onEvent);
  startLive();
}
function onEvent(ev) {
  switch (ev.type) {
    case 'hello': M.me = ev.me; M.ice = ev.iceServers; break;
    case 'reconnect': if (M.convs) { loadConvs(); if (M.cur && M.msgs[M.cur]) catchUp(M.cur); } break;
    case 'msg': {
      upsertMsg(ev.message);
      const c = conv(ev.message.conv);
      const mine = ev.message.from?.id === myId();
      if (!c) { loadConvs(); return; }
      if (!mine) {
        if (S.view === 'msg-room' && M.cur === c.id && !document.hidden) markRead(c.id);
        else { c.unread = (c.unread || 0) + 1; if (!c.me?.muted && ev.message.kind !== 'system') toast(`${ev.message.from?.name || c.name}: ${preview(ev.message)}`.slice(0, 90)); }
        delete M.typing[c.id];
      }
      M.convs.sort((a, b) => (b.me?.pinned - a.me?.pinned) || (b.updated - a.updated));
      paint(c.id);
      break;
    }
    case 'msg-update': upsertMsg(ev.message); paint(ev.message.conv); break;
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
  const side = `
    <div class="lm-top"><label class="search">${icon('search')}<input id="lm-q" placeholder="${esc(t('Search chats'))}" value="${esc(M.q)}" autocomplete="off"></label>
      <button class="icon-btn" data-act="lm-design" aria-label="${esc(t('Chat design'))}">${icon('palette')}</button></div>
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
  M.cur = id; M.reply = null; M.edit = null;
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
      <div id="lm-reply" class="lm-reply" hidden></div>
      <div id="lm-voice" class="voice-bar" hidden><span class="rec-dot"></span><b id="lm-voice-time">0:00</b><span class="vb-hint">${esc(t('Recording voice message'))}</span>
        <button type="button" class="icon-btn" data-act="lm-voice-cancel" aria-label="${esc(t('Delete'))}">${icon('trash-2')}</button>
        <button type="button" class="send" data-act="lm-voice-send" aria-label="${esc(t('Send'))}">${icon('send')}</button></div>
      <form class="composer gem" id="lm-composer">
        <button type="button" class="attach" data-act="lm-attach" aria-label="${esc(t('Attach'))}">${icon('plus')}</button>
        <button type="button" class="attach emoji" data-act="lm-emoji" aria-label="${esc(t('Emoji'))}">😊</button>
        <textarea id="lm-input" rows="1" placeholder="${esc(t('Message'))}" enterkeyhint="send"></textarea>
        <button type="button" class="send mic" data-act="lm-voice" aria-label="${esc(t('Voice message'))}">${icon('mic')}</button>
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
    if (m.kind === 'voice' && m.file) body += `<audio class="lm-audio" src="${esc(fileUrl(m.file.id))}" controls preload="none"></audio>`;
    if (m.kind === 'file' && m.file) body += `<button class="lm-file" data-act="lm-view" data-id="${m.id}">${icon('file')}<span><b>${esc(m.file.name)}</b><small>${esc(size(m.file.size))}</small></span>${icon('download')}</button>`;
    if (m.kind === 'poll') {
      const total = (m.meta.options || []).reduce((n, o) => n + o.votes.length, 0) || 1;
      body += `<div class="lm-poll"><b>${icon('chart-bar', 'mini')}${esc(m.meta.question)}</b>${(m.meta.options || []).map((o, i) => `<button class="lm-opt ${o.votes.includes(myId()) ? 'on' : ''}" data-act="lm-vote" data-id="${m.id}" data-i="${i}" style="--p:${Math.round(o.votes.length / total * 100)}%"><span>${esc(o.text)}</span><em>${o.votes.length}</em></button>`).join('')}<small>${esc(m.meta.multi ? t('Several answers possible') : t('One answer'))}</small></div>`;
    }
    if (m.text) body += `<span class="txt">${linkify(m.text)}</span>`;
  }
  const reacts = Object.entries(m.reactions || {}).filter(([, ids]) => ids.length);
  const readByAll = me && c.members.filter((x) => x.id !== myId()).every((x) => (M.reads[c.id]?.[x.id] || 0) >= m.id);
  return `${sep}<div class="msg ${me ? 'me' : 'them'} ${first ? 'first' : ''}" data-mid="${m.id}">
    ${!me && c.kind !== 'dm' ? (first ? avatar(m.from?.name, m.from?.color, false, 'small') : '<span class="lm-av small ghost"></span>') : ''}
    <div class="bubble ${m.kind}" data-act="lm-menu" data-id="${m.id}">
      ${!me && c.kind !== 'dm' && first ? `<span class="who" style="--c:${esc(m.from?.color || colorFor(m.from?.name || ''))}">${esc(m.from?.name || '')}</span>` : ''}
      ${m.meta?.forwarded ? `<span class="lm-fwd">${icon('reply', 'mini')}${esc(t('Forwarded'))}</span>` : ''}
      ${reply ? `<span class="lm-quote"><b>${esc(reply.from?.name || '')}</b>${esc(preview(reply).slice(0, 90))}</span>` : ''}
      ${body}
      <small>${m.pinned ? icon('star', 'mini') : ''}${m.edited && !m.deleted ? `${esc(t('edited'))} · ` : ''}${esc(new Date(m.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}${me ? `<i class="ticks ${readByAll ? 'read' : ''}">${icon('check', 'mini')}${readByAll ? icon('check', 'mini') : ''}</i>` : ''}</small>
    </div>
    ${reacts.length ? `<div class="lm-reacts">${reacts.map(([e, ids]) => `<button class="${ids.includes(myId()) ? 'on' : ''}" data-act="lm-react" data-id="${m.id}" data-e="${esc(e)}">${esc(e)}${ids.length > 1 ? ` ${ids.length}` : ''}</button>`).join('')}</div>` : ''}
  </div>`;
}
const linkify = (s) => esc(s).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
function paintMsgs(toBottom = false) {
  const box = $('#lm-msgs');
  const c = conv();
  if (!box || !c) return;
  const list = M.msgs[c.id];
  if (!list) return;
  const sc = box.closest('.chat') || box;
  const near = sc.scrollHeight - sc.scrollTop - sc.clientHeight < 160;
  box.innerHTML = `${M.more[c.id] ? `<button class="btn small ghost center-btn" data-act="lm-more">${esc(t('Earlier messages'))}</button>` : ''}${list.length ? list.map((m, i) => msgHtml(m, list[i - 1], c)).join('') : `<div class="lm-empty">${icon('messages-square')}<p>${esc(t('Say hi! 👋'))}</p></div>`}`;
  if (toBottom || near) sc.scrollTop = sc.scrollHeight;
  const pinned = list.filter((m) => m.pinned && !m.deleted).pop();
  let pin = $('#lm-pin');
  if (pinned) {
    if (!pin) { pin = document.createElement('button'); pin.id = 'lm-pin'; pin.className = 'lm-pinbar'; box.parentElement.prepend(pin); }
    pin.dataset.act = 'lm-goto'; pin.dataset.id = pinned.id;
    pin.innerHTML = `${icon('star')}<span>${esc(preview(pinned).slice(0, 90))}</span>`;
  } else pin?.remove();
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
document.addEventListener('submit', (e) => { if (e.target.id === 'lm-composer') { e.preventDefault(); sendText(); } });
document.addEventListener('dblclick', (e) => { const b = e.target.closest('.lm-room .bubble[data-id]'); if (b && !getSelection()?.toString()) msgAction('lm-react', { id: b.dataset.id, e: '❤️' }); });
document.addEventListener('keydown', (e) => { if (e.target.id === 'lm-input' && e.key === 'Enter' && !e.shiftKey && (S.settings.msgEnter !== false) && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); sendText(); } });
async function sendText() {
  const el = $('#lm-input');
  const text = el?.value.trim();
  if (!text) return;
  el.value = ''; el.style.height = 'auto';
  try {
    if (M.edit) { const j = await api(`/api/messages/${M.edit}`, { method: 'PATCH', body: { text } }); upsertMsg(j.message); M.edit = null; } else {
      const j = await api(`/api/convs/${M.cur}/messages`, { method: 'POST', body: { text, replyTo: M.reply || undefined } });
      upsertMsg(j.message);
    }
    M.reply = null; paintReply(); paintMsgs(true);
  } catch (e) { el.value = text; toast(t(e.message), 'err'); }
}
async function uploadFile(file, extra = {}) {
  const r = await api('/api/files', { method: 'POST', raw: file, headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Name': encodeURIComponent(file.name || 'file') }, timeout: 300000 });
  return { ...r, ...extra };
}
async function sendFiles(files, opts = {}) {
  for (const f of files) {
    toast(t('Sending {name}', { name: f.name || t('file') }));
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

// ------------------------------------------------------------ voice messages
const V = { rec: null, chunks: [], start: 0, timer: null, stream: null };
async function voiceStart() {
  try {
    V.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((x) => window.MediaRecorder?.isTypeSupported?.(x)) || '';
    V.rec = new MediaRecorder(V.stream, mime ? { mimeType: mime } : {});
    V.chunks = [];
    V.rec.ondataavailable = (e) => { if (e.data.size) V.chunks.push(e.data); };
    V.rec.start(250);
    V.start = Date.now();
    $('#lm-voice').hidden = false; $('#lm-composer').hidden = true;
    V.timer = setInterval(() => { const s = Math.round((Date.now() - V.start) / 1000); const el = $('#lm-voice-time'); if (el) el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= 600) voiceStop(true); }, 500);
  } catch { toast(t('Microphone permission is needed'), 'err'); }
}
async function voiceStop(send) {
  clearInterval(V.timer);
  if (!V.rec) return;
  const done = new Promise((r) => { V.rec.onstop = r; });
  V.rec.stop(); await done;
  V.stream?.getTracks().forEach((x) => x.stop());
  const dur = Math.round((Date.now() - V.start) / 1000);
  const type = V.rec.mimeType || 'audio/webm';
  V.rec = null;
  if ($('#lm-voice')) { $('#lm-voice').hidden = true; $('#lm-composer').hidden = false; }
  if (!send || dur < 1) return;
  const ext = /ogg/.test(type) ? 'ogg' : /mp4/.test(type) ? 'm4a' : 'webm';
  sendFiles([new File(V.chunks, `voice-${Date.now()}.${ext}`, { type: type.split(';')[0] })], { voice: true, duration: dur });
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
    <div class="card"><button class="row toggle-row" data-act="lm-enter"><span class="row-text"><b>${esc(t('Enter sends the message'))}</b><small>${esc(t('On a keyboard; Shift+Enter makes a new line'))}</small></span><span class="switch ${s.msgEnter !== false ? 'on' : ''}"><i></i></span></button></div>`, { full: true });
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
const C = { conv: null, call: null, video: false, local: null, screen: null, peers: new Map(), muted: false, camOff: false, states: {}, started: 0, timer: null, ringing: null };
const pcConfig = () => ({ iceServers: M.ice || [{ urls: 'stun:stun.l.google.com:19302' }] });
async function startCall(video, join = false) {
  const c = conv();
  if (!c) return;
  if (C.call) { toast(t('You are already in a call'), 'err'); return; }
  try {
    C.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false });
  } catch { toast(t('Camera or microphone permission is needed'), 'err'); return; }
  Object.assign(C, { conv: c.id, video, muted: false, camOff: !video, started: Date.now() });
  window.__lessnInCall = true;
  try {
    const j = await api(`/api/convs/${c.id}/call`, { method: 'POST', body: { action: join ? 'join' : 'start', video } });
    C.call = j.call; M.ice = j.iceServers || M.ice;
    callUi();
    // the newcomer calls everyone who is already in the call
    for (const other of j.others) await connect(other, true);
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
  pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) { C.peers.delete(id); paintCall(); } else paintCall(); };
  return p;
}
async function connect(id, offer) {
  const p = peer(id);
  if (offer) { await p.pc.setLocalDescription(await p.pc.createOffer()); signal(id, { sdp: p.pc.localDescription }); }
}
const signal = (to, data) => api(`/api/convs/${C.conv}/call`, { method: 'POST', body: { action: 'signal', to, data } }).catch(() => {});
async function callEvent(ev) {
  const c = conv(ev.conv);
  if (ev.type === 'call-end') { if (c) c.call = null; if (C.conv === ev.conv) endCall(false); if (C.ringing?.conv === ev.conv) stopRing(); paint(ev.conv); if (S.view === 'msg-room') render(); return; }
  if (ev.type === 'call-decline') { if (C.conv === ev.conv) toast(t('{name} declined', { name: ev.name })); return; }
  if (C.conv !== ev.conv) { if (c && ev.type === 'call-join') { c.call = c.call || { people: [] }; } return; }
  if (ev.type === 'call-join') { toast(t('{name} joined', { name: ev.name })); paintCall(); }
  if (ev.type === 'call-leave') { const p = C.peers.get(ev.user); p?.pc.close(); C.peers.delete(ev.user); paintCall(); }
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
function endCall(tellServer = true) {
  if (tellServer && C.conv) api(`/api/convs/${C.conv}/call`, { method: 'POST', body: { action: 'leave' } }).catch(() => {});
  for (const p of C.peers.values()) p.pc.close();
  C.peers.clear();
  C.local?.getTracks().forEach((x) => x.stop()); C.screen?.getTracks().forEach((x) => x.stop());
  Object.assign(C, { conv: null, call: null, local: null, screen: null, states: {} });
  clearInterval(C.timer);
  window.__lessnInCall = false;
  document.getElementById('call-root')?.remove();
}
function callUi() {
  let root = document.getElementById('call-root');
  if (!root) { root = document.createElement('div'); root.id = 'call-root'; root.className = 'call-root'; document.body.appendChild(root); }
  clearInterval(C.timer);
  C.timer = setInterval(() => { const el = document.getElementById('call-time'); if (el) { const s = Math.round((Date.now() - C.started) / 1000); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }, 1000);
  paintCall();
}
function paintCall() {
  const root = document.getElementById('call-root');
  if (!root || !C.conv) return;
  const c = conv(C.conv);
  const nameOf = (id) => c?.members.find((m) => m.id === id)?.name || '';
  const tiles = [...C.peers.values()];
  root.innerHTML = `<div class="call-top"><b>${esc(c?.name || t('Call'))}</b><small><span id="call-time">0:00</span> · ${esc(tiles.length ? t('{n} in the call', { n: tiles.length + 1 }) : t('Calling…'))}</small></div>
    <div class="call-grid n${Math.min(tiles.length, 6)}">${tiles.length ? tiles.map((p) => `<div class="call-tile" data-peer="${p.id}"><video autoplay playsinline></video>${avatar(nameOf(p.id), null, false, 'big call-av')}<span class="call-name">${C.states[p.id]?.muted ? icon('mic', 'mini off') : ''}${C.states[p.id]?.hand ? '✋ ' : ''}${esc(nameOf(p.id))}</span></div>`).join('')
    : `<div class="call-wait">${avatar(c?.name, c?.color, false, 'big pulse')}<p>${esc(t('Waiting for others to join…'))}</p></div>`}</div>
    <video id="call-self" class="call-self ${C.camOff ? 'off' : ''}" autoplay playsinline muted></video>
    <div class="call-bar">
      <button class="${C.muted ? 'off' : ''}" data-act="lm-c-mute" aria-label="${esc(t('Microphone'))}">${icon('mic')}</button>
      <button class="${C.camOff ? 'off' : ''}" data-act="lm-c-cam" aria-label="${esc(t('Camera'))}">${icon('video')}</button>
      ${navigator.mediaDevices?.getDisplayMedia ? `<button class="${C.screen ? 'on' : ''}" data-act="lm-c-screen" aria-label="${esc(t('Share screen'))}">${icon('monitor')}</button>` : ''}
      <button class="${C.hand ? 'on' : ''}" data-act="lm-c-hand" aria-label="${esc(t('Raise hand'))}">✋</button>
      <button class="hang" data-act="lm-c-end" aria-label="${esc(t('Leave'))}">${icon('x')}</button>
    </div>`;
  const self = document.getElementById('call-self');
  if (self) self.srcObject = C.screen || C.local;
  for (const p of tiles) {
    const tile = root.querySelector(`[data-peer="${p.id}"]`);
    const v = tile?.querySelector('video');
    if (v) { v.srcObject = p.stream; tile.classList.toggle('has-video', p.stream.getVideoTracks().some((x) => x.readyState === 'live' && !x.muted)); }
  }
}
function tileState(id) {
  const tile = document.querySelector(`#call-root [data-peer="${id}"]`);
  const p = C.peers.get(id);
  if (tile && p) tile.classList.toggle('has-video', p.stream.getVideoTracks().some((x) => x.readyState === 'live' && !x.muted));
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
  root.innerHTML = `<div class="ring-card">${avatar(ev.from.name, null, false, 'big pulse')}<b>${esc(ev.from.name)}</b><small>${esc(c?.kind === 'dm' ? (ev.video ? t('Video call') : t('Call')) : t('{name} started a call in {chat}', { name: ev.from.name, chat: c?.name || '' }))}</small>
    <div class="ring-acts"><button class="hang" data-act="lm-decline">${icon('x')}</button><button class="accept" data-act="lm-accept" data-video="0">${icon('volume-2')}</button>${ev.video ? `<button class="accept" data-act="lm-accept" data-video="1">${icon('video')}</button>` : ''}</div></div>`;
  document.getElementById('ring-root')?.remove();
  document.body.appendChild(root);
  try { navigator.vibrate?.([400, 200, 400]); } catch { /* none */ }
  C.ringTimer = setTimeout(stopRing, 45000);
  if (S.view === 'msg-room') render();
}
function stopRing() { clearTimeout(C.ringTimer); C.ringing = null; document.getElementById('ring-root')?.remove(); }

// ------------------------------------------------------------ clicks
export function msgAction(act, d, el) {
  const X = {
    'lm-open': () => openConv(d.id), 'lm-new': () => newChat(false), 'lm-new-group': () => newChat(true),
    'lm-class': async () => { closeSheet(true); if (!M.convs) await loadConvs(); const c = M.convs?.find((x) => x.kind === 'class'); if (c) openConv(c.id); else toast(t('No class chat yet'), 'err'); },
    'lm-dm': async () => { closeSheet(true); try { const j = await api('/api/convs', { method: 'POST', body: { kind: 'dm', with: d.u } }); if (!conv(j.conv.id)) M.convs = [j.conv, ...(M.convs || [])]; openConv(j.conv.id); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-pickuser': () => { if (NU.pick.has(d.u)) NU.pick.delete(d.u); else NU.pick.add(d.u); el.querySelector('.lm-check')?.classList.toggle('on', NU.pick.has(d.u)); },
    'lm-make-group': async () => {
      const name = document.getElementById('lm-gname')?.value.trim();
      if (!name) { toast(t('Give the group a name'), 'err'); return; }
      try { const j = await api('/api/convs', { method: 'POST', body: { kind: 'group', name, members: [...NU.pick] } }); closeSheet(true); M.convs = [j.conv, ...(M.convs || [])]; openConv(j.conv.id); } catch (e) { toast(t(e.message), 'err'); }
    },
    'lm-attach': attachMenu, 'lm-pick': () => { closeSheet(true); document.getElementById(d.input)?.click(); }, 'lm-poll': newPoll,
    'lm-menu': () => { if (!getSelection()?.toString()) msgMenu(d.id); },
    'lm-do': () => msgDo(d.do, d.id),
    'lm-react': async () => { closeSheet(true); try { upsertMsg((await api(`/api/messages/${d.id}/react`, { method: 'POST', body: { emoji: d.e } })).message); paintMsgs(); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-vote': async () => { try { upsertMsg((await api(`/api/messages/${d.id}/vote`, { method: 'POST', body: { option: Number(d.i) } })).message); paintMsgs(); } catch (e) { toast(t(e.message), 'err'); } },
    'lm-reply-x': () => { M.reply = null; if (M.edit) { M.edit = null; $('#lm-input').value = ''; } paintReply(); },
    'lm-more': async () => { const list = M.msgs[M.cur]; await loadMessages(M.cur, list[0]?.id); paintMsgs(); },
    'lm-goto': () => { document.querySelector(`[data-mid="${d.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); },
    'lm-view': async () => {
      const m = (M.msgs[M.cur] || []).find((x) => x.id === Number(d.id));
      if (!m?.file) return;
      const { openViewer } = await import('./viewer.js');
      openViewer({ name: m.file.name, size: m.file.size, mime: m.file.mime, request: { url: fileUrl(m.file.id) } });
    },
    'lm-voice': voiceStart, 'lm-voice-cancel': () => voiceStop(false), 'lm-voice-send': () => voiceStop(true),
    'lm-info': infoSheet,
    'lm-filter': () => { M.filter = d.f; render(); },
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
    'lm-c-end': () => endCall(true),
  };
  if (!X[act]) return false;
  Promise.resolve(X[act]()).catch((e) => toast(t(e.message), 'err'));
  return true;
}
export { M as _messengerState, openAccount };
