// App shell: navigation, rendering, gestures, events and startup.
import './sync.js';
import {
  S, t, $, $$, esc, icon, fmt, relDay, schoolDay, weekNumber, sameDay, startOfDay, addDays, mondayOf, toUntisDate, fromUntisDate, pad,
  store, applyTheme, syncBars, subjLabel, ddHandlers, uiConfirm, uiPrompt, closeMenu, closeDialog, toast, plugin, safe, closeSheet, sheetState, rerenderSheet, bindLongPress, bindRipple, settleAnims,
} from './core.js';
import { Untis } from './api.js';
import { native } from './native.js';
import {
  refresh, loadWeek, loadHomework, loadExams, scheduleNative, iservClient, loadIServ, weekKey,
} from './data.js';
import { viewToday, viewWeek, viewTasks, viewExams, openLesson, hwDone, allExams } from './views.js';
import { openAISetup, openIServSetup, maybeRunSetup, saveAISetup, saveIServSetup, setAiProvider, openKeyPage, aiModelPicked, openPricePage, loadAiModels, viewAISettings, unlinkAI, aiRowMenu, openRouterSignIn, wizardAct, useFreeAI } from './onboarding.js';
import { viewerAction } from './viewer.js';
import { viewPC, linkAction, linkInput, startLink, isDesktop } from './link.js';
import * as P from './planner.js';
import * as LK from './links.js';
import { openProfiles, switchProfile, addProfile, removeProfile, rememberActiveAccount } from './profiles.js';
import {
  viewMore, viewGrades, viewAttendance, viewRecorder, openCustomize, openBrowse, openHolidays, openNews,
  openGradeForm, saveGrade, togglePresence, setSchoolLocation, checkNow, attDay, moveMonth,
  recStart, recStop, recState, processSummary, openSummary, deleteSummary, openNotifSettings, notifToggle, dndToggle,
  directions, setS, loadPresence,
} from './features.js';
import * as F from './features.js';
import { renderLogin, bindLogin } from './login.js';
import * as IS from './iserv-ui.js';
import * as A from './assist.js';
import * as FX from './focus.js';
import * as CH from './classhub.js';
import * as CZ from './customize.js';
import * as SRV from './srv.js';
import * as MSG from './messenger.js';
import * as WG from './widgets.js';
import * as AX from './aictx.js';
import * as APPS from './apps.js';
import * as HOME from './home.js';
import { BLOCKS } from './rich.js';
window.__lessnAssist = A;
window.__lessnActionCard = AX.actionCard;
window.__lessnApps = APPS.APPS;
window.__lessnSrvAccount = () => SRV.account();
window.__lessnSrvMe = () => SRV.account()?.me?.name;
window.__lessnViews = { allExams };
window.__lessnMessenger = MSG._messengerState;
/** Windows notifications (and Android launch targets) open a screen through this. */
window.__lessnOpen = (target) => { const x = String(target || ''); if (x.startsWith('chat:')) MSG.openChat(x.slice(5)); else if (x === 'msgs') setView('msgs', 'left'); };

const DESK_NAV = [['today', 'Home', 'house'], ['week', 'Timetable', 'calendar-days'], ['calendar', 'Calendar', 'calendar-heart'], ['tasks', 'Homework', 'clipboard-list'], ['exams', 'Exams', 'graduation-cap'], ['ai', 'AI helper', 'sparkles'], ['apps', 'Apps', 'layout-grid'],
  ['iserv', 'IServ', 'school'], ['is-chat', 'Messenger', 'messages-square'], ['is-mail', 'E-Mail', 'mail'], ['is-files', 'Files', 'folders'], ['grades', 'Grades', 'award'], ['recorder', 'Summaries', 'audio-lines'], ['msgs', 'Lessn Chat', 'messages-square'], ['pc', 'Phone', 'smartphone'], ['customize', 'Customize', 'paintbrush'], ['more', 'Menu', 'layout-grid']];
const tabList = () => (isDesktop()
  ? DESK_NAV.map(([id, label, ic]) => ({ id, label, icon: ic }))
  : [...A.userTabs().map((id) => ({ id, ...A.TAB_DEFS[id] })), { id: 'more', label: 'Menu', icon: 'layout-grid' }]);
const TITLES = {
  grades: 'Grades', recorder: window.Capacitor?.isDesktop ? 'Summaries' : 'Lesson recorder', calendar: 'Calendar', links: 'Linked apps', 'ai-settings': 'AI helpers', pc: window.Capacitor?.isDesktop ? 'Phone' : 'PC', iserv: 'IServ', attendance: 'Attendance', ai: 'AI helper', 'ai-chat': 'AI helper',
  'is-chat': 'Messenger', 'is-room': 'Chat', 'is-mail': 'E-Mail', 'is-files': 'Files', 'is-cal': 'Calendar', 'is-notes': 'Notifications', 'is-tasks': 'Tasks',
  today: 'Home', week: 'Timetable', tasks: 'Homework', exams: 'Exams', customize: 'Customize', msgs: 'Messenger', 'msg-room': 'Chat', apps: 'Apps',
};
const PARENT = { 'msg-room': 'msgs', 'is-chat': 'iserv', 'is-mail': 'iserv', 'is-files': 'iserv', 'is-cal': 'iserv', 'is-notes': 'iserv', 'is-tasks': 'iserv', 'is-room': 'is-chat', 'ai-chat': 'ai' };
const isRoot = (v) => v === 'more' || (isDesktop() ? DESK_NAV.some(([id]) => id === v) : A.userTabs().includes(v));
const parentOf = (v) => PARENT[v] || 'more';
const rootOf = (v) => { let x = v; for (let i = 0; i < 4 && !isRoot(x); i++) x = parentOf(x); return x; };
const SUBVIEWS = new Proxy({}, { get: (_, v) => (typeof v === 'string' && !isRoot(v) ? TITLES[v] || v : undefined) });
const ORDER = ['today', 'week', 'calendar', 'tasks', 'exams', 'ai', 'ai-chat', 'more', 'grades', 'iserv', 'attendance', 'recorder', 'is-chat', 'is-mail', 'is-files', 'is-cal', 'is-notes', 'is-tasks', 'is-room', 'ai-settings', 'pc', 'links', 'msgs', 'msg-room', 'customize'];

// ---------------------------------------------------------------- shell
const navHtml = () => { const list = tabList(); const mid = Math.ceil(list.length / 2); return `<nav class="tabs">${isDesktop() || document.documentElement.classList.contains("tablet") ? `<div class="side-brand"><img src="icon.png" alt=""><b>Lessn</b></div>` : ''}<span class="tab-ind" id="tab-ind"></span>${list.map((x, i) => `<button data-act="tab" data-view="${x.id}" id="tab-${x.id}" style="order:${i < mid ? i : i + 1}">${icon(x.icon)}<span>${esc(t(x.label))}</span></button>`).join('')}${isDesktop() ? '' : `<button class="dock-add" data-act="quick-add" style="order:${mid}" aria-label="${esc(t('Quick add'))}">${icon('plus')}</button>`}</nav>`; };
function renderShell() {
  document.body.innerHTML = `
  <div class="bg-blobs" aria-hidden="true"><i></i><i></i><i></i></div>
  <div id="app">
    <header class="top">
      <button class="icon-btn back" id="btn-back" data-act="back" aria-label="Back" hidden>${icon('chevron-left')}</button>
      <div class="title-wrap" id="title-wrap"><h1 id="title"></h1><div id="subtitle"></div></div>
      <div class="top-actions">
        <button class="icon-btn" id="btn-today" data-act="today" aria-label="Today" hidden>${icon('calendar')}</button>
        <button class="icon-btn" id="btn-refresh" data-act="refresh" aria-label="Refresh">${icon('refresh-cw')}</button>
        <button class="me-btn" id="btn-me" data-act="me" aria-label="Account"><span></span><i></i></button>
      </div>
    </header>
    <div id="banner"></div>
    <main id="main"><div id="ptr">${icon('refresh-cw')}</div><div id="content"></div></main>
    ${navHtml()}
  </div>
  <div id="sheet-root"></div>
  <div id="toast" class="toast"></div>`;
  bindLongPress($('#title-wrap'), openCustomize);
  bindGestures($('#main'));
}

/** "Good morning, Lena" (first name from the Lessn account or WebUntis). */
function greeting() {
  const h = new Date().getHours();
  const g = h < 5 ? t('Good night') : h < 11 ? t('Good morning') : h < 17 ? t('Hi') : h < 22 ? t('Good evening') : t('Good night');
  let name = '';
  try { name = (SRV.account()?.me?.name || S.account?.displayName || '').split(/\s+/)[0]; } catch { /* none */ }
  return name && !/^\d/.test(name) ? `${g}, ${name}` : g;
}
export function updateHeader() {
  const title = $('#title');
  if (!title) return;
  const v = S.view;
  const titles = {
    today: S.settings.appTitle || relDay(S.day), week: S.element ? S.element.label : t('Timetable'),
    tasks: t('Homework'), exams: t('Exams'), more: t('Menu'),
  };
  title.textContent = v === 'is-room' ? IS.roomTitle() : v === 'ai-chat' ? A.chatTitle() : S.chatApp && v === 'msgs' ? 'Lessn Chats' : titles[v] || t(TITLES[v] || '');
  $('#app').classList.toggle('chat-mode', v === 'is-room' || v === 'ai-chat' || v === 'msg-room');
  syncBars();
  const now = toUntisDate(new Date());
  const subs = {
    today: sameDay(S.day, new Date()) ? `${greeting()} · ${fmt(S.day, { weekday: 'short', day: 'numeric', month: 'short' })}` : fmt(S.day, { weekday: 'long', day: 'numeric', month: 'long' }),
    week: `${t('Week')} ${weekNumber(S.week)}`,
    tasks: S.homework ? t('{n} open', { n: S.homework.filter((h) => !hwDone(h) && h.due >= now).length }) : '',
    exams: S.exams ? t('{n} upcoming', { n: S.exams.filter((e) => e.date >= now).length }) : '',
    more: S.account?.schoolName || S.account?.school || '',
    grades: t('This school year'), iserv: store.iserv()?.host || '', attendance: t('Your attendance'), recorder: window.Capacitor?.isDesktop ? t('From your phone') : 'Beta',
    'is-chat': 'IServ', 'is-mail': 'IServ', 'is-files': 'IServ', 'is-cal': 'IServ', 'is-notes': 'IServ', 'is-room': 'IServ Messenger',
  };
  const sub = $('#subtitle');
  sub.textContent = S.offline ? t('Offline · showing saved data') : subs[v] || '';
  sub.classList.toggle('off', S.offline);
  $('#btn-refresh').classList.toggle('spin', S.loading > 0);
  // the account avatar in the top right corner of every tab
  const me = F.meInfo();
  const mb = $('#btn-me');
  if (mb) { mb.querySelector('span').textContent = me.initials; mb.style.setProperty('--c', me.color); mb.classList.toggle('in', me.signedIn); mb.hidden = SUBVIEWS[v] && !isDesktop(); }
  $('#btn-back').hidden = !SUBVIEWS[v];
  const offToday = (v === 'today' && !sameDay(S.day, schoolDay())) || (v === 'week' && !sameDay(S.week, mondayOf(schoolDay())));
  $('#btn-today').hidden = !offToday;
  const active = rootOf(v);
  tabList().forEach((x) => $(`#tab-${x.id}`)?.classList.toggle('on', x.id === active));
  moveIndicator(active);
  $('#banner').innerHTML = S.element && (v === 'week' || v === 'today')
    ? `<div class="viewing">${icon('eye')}<span>${esc(t('Viewing'))} <b>${esc(S.element.label)}</b></span><button data-act="clear-element">${icon('x')}${esc(t('Back to mine'))}</button></div>` : '';
}

function moveIndicator(active) {
  const ind = $('#tab-ind');
  const tab = $(`#tab-${active}`);
  if (!ind || !tab) return;
  const r = tab.getBoundingClientRect();
  const p = tab.parentElement.getBoundingClientRect();
  ind.style.width = `${r.width}px`;
  ind.style.transform = `translateX(${r.left - p.left}px)`;
}

let lastView = null;
let animAt = -1e9;
export function render() {
  if (!S.api || !$('#content')) return;
  S.index = {};
  const main = $('#main');
  const content = $('#content');
  const same = lastView === S.view && !S.anim;
  const keep = same ? main.scrollTop : 0;
  const views = {
    today: viewToday, week: viewWeek, tasks: viewTasks, exams: viewExams, more: viewMore, grades: viewGrades, attendance: viewAttendance,
    recorder: viewRecorder, iserv: IS.viewIServHub, 'is-chat': IS.viewChats, 'is-room': IS.viewRoom, 'is-mail': IS.viewMail,
    'is-files': IS.viewFiles, 'is-cal': IS.viewCalendar, 'is-notes': IS.viewNotes, 'is-tasks': IS.viewTasksIServ, ai: A.viewAI, 'ai-chat': A.viewAIChat, 'ai-settings': viewAISettings, pc: viewPC, calendar: P.viewCalendar, links: LK.viewLinks,
    customize: CZ.viewCustomize, msgs: MSG.viewMsgs, 'msg-room': MSG.viewRoom, apps: APPS.viewApps,
  };
  if ((S.view === 'is-room' || S.view === 'ai-chat' || S.view === 'msg-room') && lastView === S.view && !S.anim) { if (S.view === 'msg-room') MSG.refreshRoom(); updateHeader(); return; }
  const animated = !!(S.anim && S.settings.animations);
  const wasClass = content.className;
  let html;
  try { html = (views[S.view] || views.today)(); } catch (e) {
    // one broken screen must not take the whole app down
    console.error('render', S.view, e);
    reportError(e);
    html = `<div class="pad"><div class="empty-hero">${icon('triangle-alert')}<h3>${esc(t('This screen could not be shown'))}</h3><p>${esc(t('Something went wrong. Your data is safe.'))}</p>
      <button class="btn" data-act="tab" data-view="${esc(A.userTabs()[0])}">${icon('house')}${esc(t('Back to Home'))}</button> <button class="btn ghost" data-act="app-reload">${icon('refresh-cw')}${esc(t('Reload'))}</button></div></div>`;
  }
  content.innerHTML = html;
  if (animated) {
    content.className = '';
    void content.offsetWidth;
    content.className = `anim anim-${S.anim}`;
    animAt = performance.now();
  } else {
    // same screen again (refresh, clock, new data) or the first screen after opening the app: nothing flies in again
    content.className = same ? wasClass : '';
    settleAnims(content, same ? performance.now() - animAt : Infinity);
  }
  S.anim = null;
  main.scrollTop = keep;
  lastView = S.view;
  updateHeader();
  WG.pushWidgetsSoon();
  MSG.trackActiveChat();
}

export function setView(v, dir) {
  if (v === S.view) { $('#main').scrollTo({ top: 0, behavior: 'smooth' }); return; }
  S.anim = dir || (ORDER.indexOf(v) > ORDER.indexOf(S.view) ? 'left' : 'right');
  S.view = v;
  // the old screen moves out while the new one comes in (View Transitions where supported)
  if (S.settings.animations && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.dataset.vt = S.anim;
    const anim = S.anim;
    document.startViewTransition(() => { S.anim = null; render(); const c = $('#content'); if (c) c.className = `anim anim-${anim}`; }).finished.finally(() => { delete document.documentElement.dataset.vt; });
  } else render();
  if (v === 'tasks' && !S.homework) loadHomework();
  if (v === 'tasks') A.loadIServTasks();
  if (v === 'exams' && !S.exams) loadExams();
  if (v === 'week' || v === 'today') loadWeek(S.week);
  if (v === 'iserv' && iservClient()) loadIServ();
  if (v === 'is-chat' || v === 'is-room') IS.resumePolling();
  if (v === 'attendance') loadPresence();
}

function setDay(d, anim) {
  S.anim = anim || (d > S.day ? 'left' : 'right');
  S.day = startOfDay(d);
  const m = mondayOf(S.day);
  if (!sameDay(m, S.week)) { S.week = m; loadWeek(m); }
  render();
}
function shiftDay(dir) {
  let d = addDays(S.day, dir);
  for (let i = 0; i < 7 && (d.getDay() === 0 || d.getDay() === 6); i++) {
    const data = S.weeks[weekKey(mondayOf(d))] || [];
    if (data.some((l) => l.date === toUntisDate(d)) || S.settings.weekDays === '7' || (S.settings.weekDays === '6' && d.getDay() === 6)) break;
    d = addDays(d, dir);
  }
  setDay(d, dir > 0 ? 'left' : 'right');
}
function shiftWeek(dir) {
  S.anim = dir > 0 ? 'left' : 'right';
  S.week = addDays(S.week, 7 * dir);
  S.day = sameDay(S.week, mondayOf(schoolDay())) ? schoolDay() : S.week;
  render();
  loadWeek(S.week).then(() => loadWeek(addDays(S.week, 7 * dir), { quiet: true }));
}

// ---------------------------------------------------------------- gestures
function bindGestures(main) {
  let x0 = 0; let y0 = 0; let pulling = false; let tracking = false; let horiz = null;
  const ptr = $('#ptr');
  const content = $('#content');
  main.addEventListener('scroll', () => { $('#app')?.classList.toggle('scrolled', main.scrollTop > 28); }, { passive: true });
  main.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    tracking = true; horiz = null;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    // not inside chats and sheets: there pulling down scrolls to older messages
    pulling = main.scrollTop <= 0 && !e.target.closest('.lm-room, .chat, .sheet, .ai-chat, [data-noptr]');
  }, { passive: true });
  main.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const dx = e.touches[0].clientX - x0;
    const dy = e.touches[0].clientY - y0;
    if (horiz === null && Math.abs(dx) + Math.abs(dy) > 12) horiz = Math.abs(dx) > Math.abs(dy) * 1.4;
    if (horiz && (S.view === 'today' || S.view === 'week') && S.settings.animations && e.target.closest('.swipe-area, .strip')) {
      content.style.transition = 'none';
      content.style.transform = `translateX(${dx * 0.35}px)`;
      content.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / 600));
    } else if (pulling && dy > 0 && !horiz) {
      const p = Math.min(90, dy * 0.5);
      ptr.style.transform = `translateY(${p}px) rotate(${p * 4}deg)`;
      ptr.style.opacity = Math.min(1, p / 60);
    }
  }, { passive: true });
  main.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    const tch = e.changedTouches[0];
    const dx = tch.clientX - x0;
    const dy = tch.clientY - y0;
    ptr.style.transform = ''; ptr.style.opacity = '';
    content.style.transition = ''; content.style.transform = ''; content.style.opacity = '';
    if (pulling && !horiz && dy * 0.5 > 60) { refresh(); return; }
    if (horiz && Math.abs(dx) > 70 && e.target.closest('.swipe-area, .strip')) {
      if (S.view === 'today') shiftDay(dx < 0 ? 1 : -1);
      else if (S.view === 'week') shiftWeek(dx < 0 ? 1 : -1);
    }
  });
}

// ---------------------------------------------------------------- events
let versionTaps = [];
function versionTap() {
  const now = Date.now();
  versionTaps = versionTaps.filter((x) => now - x < 3000);
  versionTaps.push(now);
  if (versionTaps.length >= 7) { versionTaps = []; openCustomize(); }
}

function setSetting(key, value, { sheet = true } = {}) {
  setS(key, value);
  applyTheme();
  if (key === 'lang') { renderShell(); S.anim = 'fade'; }
  if (S.api) render();
  if (sheet) rerenderSheet();
  if (['notifyMinutes', 'presenceRadius', 'dndBreaks', 'mergeDoubles', 'hideCancelled', 'lang'].includes(key)) scheduleNative();
}

function exportSettings() {
  const json = JSON.stringify(S.settings);
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(json).then(() => toast(t('Copied to clipboard')), () => uiPrompt(t('Copy this text'), json, { multiline: true }));
  else uiPrompt(t('Copy this text'), json, { multiline: true });
}
async function importSettings() {
  const txt = await uiPrompt(t('Paste your customization text'), '', { multiline: true });
  if (!txt) return;
  try {
    S.settings = { ...S.settings, ...JSON.parse(txt) };
    store.saveSettings(S.settings);
    applyTheme(); render(); rerenderSheet();
    toast(t('Customization applied'));
  } catch { toast(t('That text is not valid'), 'err'); }
}

function onClick(e) {
  try { onClickInner(e); } catch (err) { console.error('click', err); reportError(err); toast(t('Something went wrong. Please try again.'), 'err'); }
}
function onClickInner(e) {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const d = el.dataset;
  if (d.act.startsWith('pc-') || d.act.startsWith('ph-')) { if (linkAction(d.act, d, el)) return; }
  if (d.act === 'focus') { closeSheet(true); FX.openFocus(); return; }
  if (d.act === 'feat-off') { toast(d.why || t('Not available right now'), 'err'); return; }
  if ((d.act.startsWith('srv-') || d.act.startsWith('acc-') || d.act === 'account') && SRV.srvAction(d.act, d, el)) return;
  if ((d.act.startsWith('cz-') || d.act === 'gallery') && CZ.customizeAction(d.act, d, el)) return;
  if ((d.act.startsWith('lm-') || d.act === 'chatapp-exit') && MSG.msgAction(d.act, d, el)) return;
  if ((d.act.startsWith('cls-') || ['hw-share', 'hw-unshare', 'ev-share'].includes(d.act)) && CH.classAction(d.act, d)) return;
  if (d.act.startsWith('wg-') && WG.widgetAction(d.act, d)) return;
  if (d.act === 'quick-add') { HOME.openQuickAdd(); return; }
  if (d.act === 'app-reload') { location.reload(); return; }
  if (d.act.startsWith('err-') && F.errorLogAction(d.act)) return;
  if (d.act === 'me') { closeSheet(true); SRV.openAccount(); return; }
  if (d.act === 'set-group') { F.openSettingsGroup(d.g); return; }
  if (d.act === 'cz-open') { closeSheet(true); setView('customize', 'left'); return; }
  if (d.act === 'nav-links') { closeSheet(true); setView('links', 'left'); return; }
  if (d.act.startsWith('qa-') && HOME.quickAction(d.act)) return;
  if (/^(app|gg|calc|cv|pt|fo|wiki|tr|phet|fc|wb)-/.test(d.act) && APPS.appsAction(d.act, d, el)) return;
  if (d.act === 'ai-action-do') {
    const b = BLOCKS[d.id];
    const card = el.closest('.ai-action');
    if (!b?.action || card?.classList.contains('done')) return;
    el.disabled = true;
    AX.doAction(b.action).then((msg) => { toast(msg); if (card) card.outerHTML = AX.actionCard(d.id, b.action); }).catch((e) => { el.disabled = false; toast(t(e.message), 'err'); });
    return;
  }
  if (d.act === 'ai-action-undo') {
    const b = BLOCKS[d.id];
    const card = el.closest('.ai-action');
    if (!b?.action) return;
    AX.undoAction(b.action).then((msg) => { toast(msg); const c2 = document.querySelector(`.ai-action[data-block="${d.id}"]`) || card; if (c2) c2.outerHTML = AX.actionCard(d.id, b.action); }).catch((e) => toast(t(e.message), 'err'));
    return;
  }
  if (d.act === 'fx-goal-edit') { FX.editFocusGoal(); return; }
  if (d.act.startsWith('fx-') && FX.focusAction(d.act, d)) return;
  switch (d.act) {
    case 'tab': setView(d.view); break;
    case 'nav': closeSheet(true); if (d.view === 'is-room') break; setView(d.view, 'left'); break;
    case 'back': setView(parentOf(S.view), 'right'); break;
    case 'day': setDay(fromUntisDate(Number(d.d))); break;
    case 'goto-day': S.view = 'today'; setDay(fromUntisDate(Number(d.d)), 'fade'); break;
    case 'week-prev': shiftWeek(-1); break;
    case 'week-next': shiftWeek(1); break;
    case 'today': S.anim = 'fade'; S.day = schoolDay(); S.week = mondayOf(S.day); render(); loadWeek(S.week); break;
    case 'refresh': refresh(); break;
    case 'lesson': openLesson(Number(d.id)); break;
    case 'close-sheet': closeSheet(); break;
    case 'news': openNews(Number(d.i)); break;
    case 'hw-filter': S.hwFilter = d.f; S.anim = 'fade'; render(); break;
    case 'hw-toggle': {
      const h = S.homework.find((x) => String(x.id) === d.id);
      if (h) { const v = !hwDone(h); store.setHomeworkDone(h.id, v); el.closest('.hw').classList.toggle('done', v); setTimeout(render, 450); }
      break;
    }
    case 'del-myexam': store.setMyExams(store.myExams().filter((x) => String(x.id) !== d.id)); render(); break;
    case 'browse': openBrowse(); break;
    case 'browse-kind': openBrowse.setKind(d.k); break;
    case 'pick-element':
      S.element = { id: Number(d.id), type: Number(d.type), label: d.label };
      closeSheet(); S.view = 'week'; S.anim = 'fade'; render(); loadWeek(S.week, { force: true });
      break;
    case 'clear-element': S.element = null; S.anim = 'fade'; render(); loadWeek(S.week); break;
    case 'holidays': openHolidays(); break;
    case 'directions': directions(); break;
    case 'notif-settings': openNotifSettings(); break;
    case 'notif-toggle': notifToggle(d.key); break;
    case 'chat-notif': {
      const v = !S.settings[d.key];
      setS(d.key, v);
      MSG.configureChatNotifications();
      if (d.key === 'msgNotify' && v && !window.Capacitor && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      rerenderSheet();
      break;
    }
    case 'dnd-toggle': dndToggle(); break;
    case 'dnd-access': native.openDndSettings(); break;
    case 'refresh-all': S.weeks = {}; refresh(); toast(t('Refreshing')); break;
    case 'clear-cache': store.clearCache(); S.weeks = {}; S.homework = null; S.exams = null; S.grades = null; refresh(); toast(t('Offline data cleared')); break;
    case 'logout':
      uiConfirm(t('Sign out of this account?'), { ok: t('Sign out'), danger: true }).then((ok) => { if (!ok) return;
        S.api?.logout(); store.clearAccount(); store.clearCache(); store.setIServ(null); native.schedule([]);
        location.reload();
      });
      break;
    case 'version': versionTap(); break;
    case 'set': setSetting(d.key, d.val); break;
    case 'toggle': {
      // let the switch slide first, then apply (re-rendering at once would skip the animation)
      const sw = el.querySelector('.switch');
      const v = !S.settings[d.key];
      if (sw) { sw.classList.toggle('on', v); sw.classList.add('flip'); }
      S.settings[d.key] = v;
      setTimeout(() => setSetting(d.key, v), sw ? 280 : 0);
      break;
    }
    case 'subj-reset': {
      const c = { ...S.settings.subjectColors }; delete c[d.k];
      const n = { ...S.settings.subjectNames }; delete n[d.k];
      S.settings.subjectColors = c; setSetting('subjectNames', n);
      break;
    }
    case 'export-settings': exportSettings(); break;
    case 'import-settings': importSettings(); break;
    case 'reset-custom':
      uiConfirm(t('Reset all customization to default?'), { danger: true }).then((ok) => { if (ok) { store.resetCustomization(); S.settings = store.settings(); applyTheme(); render(); rerenderSheet(); } });
      break;
    // grades
    case 'grade-add': openGradeForm(); break;
    case 'g-weight': S.gradeWeight = d.val; $$('.seg[data-key="g-weight"] button').forEach((b) => b.classList.toggle('on', b === el)); break;
    case 'grade-save': saveGrade(); break;
    case 'grade-del': store.setManualGrades(store.manualGrades().filter((g) => g.id !== d.id)); render(); break;
    // attendance
    case 'presence-toggle': togglePresence().then(render); break;
    case 'set-school-loc': setSchoolLocation().then(render); break;
    case 'check-now': checkNow(); break;
    case 'att-month': moveMonth(Number(d.dir)); break;
    case 'att-day': attDay(d.d); break;
    case 'att-set': native.setPresence(d.d, d.st).then(() => { closeSheet(); loadPresence(); }); break;
    // iserv
    case 'iserv-connect': IS.connect(); break;
    case 'iserv-notify': { const v = !S.settings.iservNotify; setS('iservNotify', v); const a = store.iserv(); native.iservBackground({ enabled: v && !!a, host: a?.host, username: a?.username, password: a?.password, chats: true }); rerenderSheet(); render(); break; }
    case 'iserv-open': if (d.url) IS.iservOpenUrl(d.url); else IS.iservOpen(d.path); break;
    case 'iserv-logout': uiConfirm(t('Disconnect IServ?'), { danger: true }).then((ok) => { if (ok) { IS.disconnect(); native.iservBackground({ enabled: false }); } }); break;
    case 'open-room': IS.openRoom(d.id); break;
    case 'chat-attach': IS.openAttachMenu(); break;
    case 'pick': { const inp = $(`#${d.input}`); if (!d.keep) closeSheet(true); inp?.click(); break; }
    case 'voice-start': IS.voiceStart(); break;
    case 'voice-send': IS.voiceStop(true); break;
    case 'voice-cancel': IS.voiceStop(false); break;
    case 'voice-play': IS.playVoice(d.mxc, d.id); break;
    case 'img-view': IS.viewImage(d.mxc); break;
    case 'msg-file': IS.downloadChatFile(d.mxc, d.name); break;
    case 'msg-open': IS.openChatFile(d.mxc, d.name, d.size); break;
    case 'msg-translate': IS.translateMessage(d.id); break;
    case 'room-join': IS.joinRoom(d.id); break;
    case 'chat-ai-sum': IS.chatAiSummary(); break;
    case 'chat-ai-reply': IS.chatAiReply(); break;
    case 'scan-start': IS.scanStart(d.target); break;
    case 'scan-del': IS.scanDel(d.i); break;
    case 'scan-done': IS.scanDone(); break;
    case 'iserv-pick': closeSheet(true); setTimeout(() => IS.iservPick(d.target), 250); break;
    case 'pick-go': IS.pickGo(d.p); break;
    case 'pick-file': IS.pickFile(d.p); break;
    case 'file-note': IS.fileNote(); break;
    case 'mail-att': IS.openMailAttachment(d.i, d.k); break;
    case 'mail-ai': IS.mailAI(d.i, d.mode); break;
    case 'mail-ai-use': IS.mailAiUse(d.i); break;
    case 'task-file': IS.openTaskFile(d.url, d.name); break;
    case 'fv-open': case 'fv-share': case 'fv-save': case 'fv-ai': case 'fv-ai-copy': case 'fv-chat': viewerAction(d.act, el); break;
    case 'ai-attach': A.openAiAttach(); break;
    case 'ai-attach-iserv': closeSheet(true); setTimeout(() => IS.iservPick('ai'), 250); break;
    case 'ai-switch': A.switchAI(el); break;
    case 'ai-retry': A.retryWith(el, d.i); break;
    case 'ai-copy': A.copyAnswer(d.i); break;
    case 'ai-link': closeSheet(true); openAISetup(null, { add: true }); break;
    case 'ai-edit': openAISetup(null, { provider: d.p }); break;
    case 'ai-default': setS('aiProvider', d.p); render(); break;
    case 'ai-unlink': uiConfirm(t('Unlink {name}?', { name: d.name }), { danger: true, ok: t('Unlink') }).then((ok) => { if (ok) unlinkAI(d.p); }); break;
    case 'ai-row': aiRowMenu(el, d.p); break;
    case 'hw-scan': $('#hw-scan')?.click(); break;
    case 'wz-theme': case 'wz-mode': case 'wz-accent': case 'wz-tab': case 'wz-next': case 'wz-skip': case 'wz-back': case 'wz-acc-mode': case 'wz-acc-go': case 'wz-wg': wizardAct(d.act, d.v); break;
    case 'ai-free-now': useFreeAI(); break;
    case 'profiles': openProfiles(); break;
    case 'profile-switch': switchProfile(d.id); break;
    case 'profile-add': addProfile(); break;
    case 'profile-remove': removeProfile(d.id); break;
    case 'link-openrouter': openAISetup(null, { provider: 'openrouter' }); setTimeout(openRouterSignIn, 400); break;
    case 'link-free-ai': S.settings.aiOn_pollinations = true; S.settings.aiModels = { ...(S.settings.aiModels || {}), pollinations: S.settings.aiModels?.pollinations || 'openai' }; if (!store.aiKey(S.settings.aiProvider)) S.settings.aiProvider = 'pollinations'; setS('aiOn_pollinations', true); toast(t('Free AI is ready')); render(); break;
    case 'ics-export': LK.shareCalendar(true); break;
    case 'ics-export-nolessons': LK.shareCalendar(false); break;
    case 'feed-add': LK.addFeed(); break;
    case 'feed-remove': LK.removeFeed(d.id); break;
    // calendar & planner
    case 'cal-day': P.calDay(d.d); break;
    case 'cal-month': P.calMonth(d.dir); break;
    case 'cal-today': P.calToday(); break;
    case 'cal-goto-day': S.day = fromUntisDate(Number(d.d)); setView('today', 'left'); break;
    case 'ev-add': closeSheet(true); P.openEventForm(null, d.d ? { date: Number(d.d) } : {}); break;
    case 'ev-save': P.saveEvent(d.id); break;
    case 'ev-del': P.deleteEvent(d.id); break;
    case 'ev-open': P.openEvent(d.id); break;
    case 'ev-edit': closeSheet(true); setTimeout(() => P.openEventForm(d.id), 250); break;
    case 'ev-ics': import('./links.js').then((m) => m.shareEventIcs(d.id)); break;
    case 'ci-yes': P.answerCheckin(d.id, 'yes'); break;
    case 'ci-no': P.answerCheckin(d.id, 'no'); break;
    case 'ci-later': P.answerCheckin(d.id, 'later'); break;
    case 'ev-add-study': P.blockStudyTime(d.id); break;
    case 'ai-quiz': { closeSheet(true); const e = allExams().find((x) => A.examId(x) === d.id); if (e) A.quizExam(e); break; }
    case 'ai-cards': { const e = allExams().find((x) => A.examId(x) === d.id); if (e) A.cardsExam(e); break; }
    // rich AI answers
    case 'code-run': A.runBlock(d.id); break;
    case 'code-copy': A.copyBlock(d.id); break;
    case 'code-fix': A.fixCode(d.id); break;
    case 'file-open-block': A.saveBlock(d.id, true); break;
    case 'file-save-block': A.saveBlock(d.id, false); break;
    case 'ai-speak': A.speakAnswer(d.i); break;
    case 'ai-share': A.shareAnswer(d.i); break;
    case 'ai-pdf': A.answerPdf(d.i); break;
    case 'ai-regen': A.regenerate(); break;
    // recording & summaries
    case 'rec-arm': F.armNext(d.start, d.end, d.subj); break;
    case 'rec-no': F.declineRecording(d.k); break;
    case 'rec-subjects': F.openRecSubjects(); break;
    case 'rec-subjects-save': F.saveRecSubjects(); break;
    case 'sum-hw-add': F.summaryHomework(d.id, d.i); break;
    case 'sum-hw-all': F.summaryHomework(d.id, null); break;
    case 'sum-test-add': F.summaryTest(d.id, d.i); break;
    case 'sum-suggest': F.summaryChat(d.id, d.text); break;
    case 'sum-chat': F.summaryChat(d.id); break;
    case 'sum-pdf': F.summaryPdf(d.id); break;
    // notifications health
    case 'notif-perm': native.request(['notifications']).then((r) => { if (r?.notifications !== 'granted') native.openNotificationSettings(); }); closeSheet(true); break;
    case 'notif-exact': native.openAppSettings?.(); closeSheet(true); break;
    case 'notif-battery': native.openBatterySettings(); closeSheet(true); break;
    case 'notif-test': native.testNotification({ title: t('Lessn'), body: t('Notifications work. You will be reminded like this.'), open: 'calendar' }).then(() => toast(t('Sent')), (e) => toast(e.message, 'err')); break;
    case 'hw-found-save': A.saveFound(); break;
    case 'msg-copy': IS.copyMessage(d.id); break;
    case 'msg-delete': uiConfirm(t('Delete this message for everyone?'), { ok: t('Delete'), danger: true }).then((ok) => { if (ok) IS.deleteMessage(d.id); }); break;
    case 'new-chat': IS.openNewChat(); break;
    case 'start-dm': IS.startDirect(d.id); break;
    case 'file-open': IS.openFile(d.p); break;
    case 'file-menu': IS.fileMenu(d.p); break;
    case 'file-rename': IS.fileRename(d.p); break;
    case 'file-delete': IS.fileDelete(d.p); break;
    case 'file-mkdir': IS.fileMkdir(); break;
    case 'file-upload': IS.openUploadMenu(); break;
    case 'is-task': IS.openTask(d.id); break;
    case 'is-tasks-retry': S.iservTasks = null; IS.retry('tasks'); render(); break;
    case 'hw-add': A.openHomeworkForm(); break;
    case 'ls-test': case 'ls-event': case 'ls-remind': case 'ls-record': case 'ls-ai': case 'ls-share': case 'ls-subject': case 'ls-color': import('./views.js').then((m) => m.lessonAction(d.act, d.id)); break;
    case 'hw-add-for': closeSheet(true); A.openHomeworkForm({ subject: d.subj, date: Number(d.date) }); break;
    case 'hw-save': A.saveHomework(); break;
    case 'hw-open': A.openHomework(d.key); break;
    case 'hw-check': { const v = A.toggleHomework(d.key); el.closest('.hw')?.classList.toggle('done', v); setTimeout(render, 450); break; }
    case 'hw-toggle-any': A.toggleHomework(d.key); closeSheet(); render(); break;
    case 'hw-del': A.deleteHomework(d.key); break;
    case 'ai-homework': A.chatForHomework(d.key); break;
    case 'ai-new': A.newChat(); break;
    case 'ai-open': A.openChat(d.id); break;
    case 'ai-starter': A.sendAI(d.text); break;
    case 'ai-prompt': A.sendAI(d.text); break;
    case 'ai-photo': $('#ai-file')?.click(); break;
    case 'ai-unattach': A.unattach(Number(d.i)); break;
    case 'exam-add': import('./planner.js').then((P) => P.openEventForm(null, { type: 'test', remind: '1440' })); break;
    case 'exam-open': { const e = allExams().find((x) => A.examId(x) === d.id); if (e) A.openExam(e); break; }
    case 'ai-exam': { const e = allExams().find((x) => A.examId(x) === d.id); if (e) A.chatForExam(e); break; }
    case 'plan-make': { const e = allExams().find((x) => A.examId(x) === d.id); if (e) A.makePlan(e); break; }
    case 'plan-toggle': A.togglePlanTask(d.k); break;
    case 'tabs-edit': A.openTabEditor(); break;
    case 'tab-add': case 'tab-remove': case 'tab-move': {
      A.editTabs(d.act.slice(4), d.k, Number(d.dir));
      $('nav.tabs').outerHTML = navHtml();
      updateHeader();
      break;
    }
    case 'setup-ai': if (S.api) setView('ai-settings', 'left'); else openAISetup(); break;
    case 'setup-iserv': openIServSetup(); break;
    case 'setup-ai-save': saveAISetup(); break;
    case 'setup-ai-skip': closeSheet(); break;
    case 'setup-iserv-save': saveIServSetup(); break;
    case 'setup-iserv-skip': closeSheet(); break;
    case 'older-msgs': IS.olderMessages(); break;
    case 'is-rooms-retry': IS.retry('rooms'); break;
    case 'is-mail-retry': IS.retry('mail'); break;
    case 'is-files-retry': IS.retry('files'); break;
    case 'is-cal-retry': IS.retry('events'); break;
    case 'mail-folder': IS.setFolder(d.f); break;
    case 'mail-more': IS.loadMail(true); break;
    case 'open-mail': IS.openMail(Number(d.i)); break;
    case 'files-go': IS.loadFiles(d.p); break;
    case 'file-dl': IS.downloadFile(d.p); break;
    case 'is-note': IS.openNote(d.id, d.url); break;
    case 'is-read-all': IS.readAll(); break;
    // recorder
    case 'ai-getkey': openKeyPage(); break;
    case 'ai-oauth': openRouterSignIn(); break;
    case 'ai-load-models': loadAiModels(); break;
    case 'ai-prices': openPricePage(); break;
    case 'rec-start': recStart(); break;
    case 'rec-stop': recStop(); break;
    case 'open-summary': closeSheet(true); openSummary(d.id); break;
    case 'sum-retry': closeSheet(); processSummary(d.id); break;
    case 'sum-del': uiConfirm(t('Delete this summary?'), { ok: t('Delete'), danger: true }).then((ok) => { if (ok) deleteSummary(d.id); }); break;
    default:
  }
}

function onInput(e) {
  const el = e.target;
  if (el.id === 'browse-q') { openBrowse.setQuery(el.value); return; }
  if (el.type === 'file' && linkInput(el)) return;
  if (el.id === 'room-q') { IS.filterRooms(el.value); return; }
  if (el.id === 'chat-photo' || el.id === 'chat-camera') { IS.sendFiles(el.files, true); el.value = ''; return; }
  if (el.id === 'chat-file') { IS.sendFiles(el.files, false); el.value = ''; return; }
  if (el.id === 'file-up' || el.id === 'file-up-photo' || el.id === 'file-up-cam') { IS.fileUpload(el.files); el.value = ''; return; }
  if (el.id === 'scan-cam' || el.id === 'scan-gal') { IS.scanAdd(el.files); el.value = ''; return; }
  if (el.id === 'ai-cam') { A.attachFiles(el.files); el.value = ''; return; }
  if (el.id === 'ai-doc') { A.attachDocs(el.files); el.value = ''; return; }
  if (el.id === 'hw-scan') { A.scanHomework(el.files); el.value = ''; return; }
  if (el.id === 'user-q') { IS.openNewChat.search(el.value.trim()); return; }
  if (el.id === 'ai-file') { A.attachFiles(el.files); el.value = ''; return; }
  if (el.id === 'ai-input') { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 140)}px`; return; }
  if (MSG.msgInput(el)) return;
  if (el.id === 'msg-input') { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 140)}px`; return; }
  if (el.dataset.subjName !== undefined) {
    const n = { ...S.settings.subjectNames };
    if (el.value.trim()) n[el.dataset.subjName] = el.value.trim(); else delete n[el.dataset.subjName];
    setSetting('subjectNames', n, { sheet: false });
    return;
  }
  if (el.dataset.subjColor !== undefined) {
    setSetting('subjectColors', { ...S.settings.subjectColors, [el.dataset.subjColor]: el.value }, { sheet: false });
    el.parentElement.style.setProperty('--c', el.value);
    return;
  }
  const key = el.dataset.key;
  if (!key) return;
  if (el.type === 'range') {
    const v = Number(el.value);
    setSetting(key, v, { sheet: false });
    const lab = $(`#v-${key}`);
    if (lab) lab.textContent = key === 'fontScale' ? `${Math.round(v * 100)}%` : `${v}px`;
  } else if (el.type === 'color') {
    setSetting(key, el.value, { sheet: false });
    el.parentElement.style.setProperty('--c', el.value);
  } else setSetting(key, el.value, { sheet: false });
}

// ---------------------------------------------------------------- boot
let timers = [];
// ---------------------------------------------------------------- tablet / landscape: the big-screen layout turns on by itself
const wideNow = () => innerWidth >= 900 || (innerWidth >= 700 && innerWidth > innerHeight * 1.15);
function checkWide(first = false) {
  if (isDesktop()) return;
  const r = document.documentElement;
  const wide = wideNow();
  if (!first && wide === r.classList.contains('tablet')) return;
  r.classList.toggle('tablet', wide);
  r.classList.toggle('desktop', wide);
  if (first) return;
  if ($('nav.tabs')) refreshNav();
  if (S.api) render();
}
checkWide(true);
let wideTimer;
addEventListener('resize', () => { clearTimeout(wideTimer); wideTimer = setTimeout(() => checkWide(), 150); });
export function startApp(api) {
  S.api = api || new Untis(S.account);
  if (!api) Object.assign(S.api, { personType: S.account.personType, personId: S.account.personId, klasseId: S.account.klasseId });
  S.view = isRoot(S.settings.startView) ? S.settings.startView : A.userTabs()[0];
  S.anim = null; // opening (or reloading) the app shows the screen at once, without the entrance animation
  renderShell();
  render();
  refresh();
  scheduleNative();
  maybeRunSetup();
  startLink();
  rememberActiveAccount();
  startupExtras();
  IS.desktopIServWatch();
  const isAcc = store.iserv();
  if (isAcc && S.settings.iservNotify) native.iservBackground({ enabled: true, host: isAcc.host, username: isAcc.username, password: isAcc.password, chats: true });
  timers.forEach(clearInterval);
  timers = [
    setInterval(() => {
      if (document.hidden || document.activeElement?.matches('input, textarea')) return;
      if (S.view === 'today' || S.view === 'week') render();
    }, 30000),
    setInterval(() => {
      const el = $('#rec-time');
      const rec = recState();
      if (el && rec?.startedAt) { const s = Math.floor((Date.now() - rec.startedAt) / 1000); el.textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; }
    }, 1000),
  ];
  window.addEventListener('resize', () => updateHeader());
}

// ------------------------------------------------------------ errors: logged (Menu → Data → Error log), never fatal
function reportError(e) {
  try {
    const list = JSON.parse(localStorage.getItem('lessn:errors') || '[]');
    list.unshift({ t: Date.now(), view: S.view, m: String((e && (e.stack || e.message)) || e).slice(0, 700) });
    localStorage.setItem('lessn:errors', JSON.stringify(list.slice(0, 25)));
  } catch { /* storage full */ }
}
window.addEventListener('error', (e) => reportError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => { reportError(e.reason); e.preventDefault(); });

/** Lessn could not start: offer a reload, and a repair that drops saved caches (never logins or own data). */
function startFailed(err) {
  console.error('start', err);
  reportError(err);
  const n = Number(sessionStorage.getItem('lessn:startFails') || 0) + 1;
  try { sessionStorage.setItem('lessn:startFails', String(n)); } catch { /* ignore */ }
  if (n === 1) {
    // first time: the cache is the usual cause, so repair silently and try once more
    Object.keys(localStorage).filter((k) => k.startsWith('lessn:cache:')).forEach((k) => localStorage.removeItem(k));
    location.reload();
    return;
  }
  document.body.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;padding:24px;font-family:system-ui,sans-serif;text-align:center">
    <div><h2 style="margin:0 0 8px">Lessn</h2><p style="opacity:.7;margin:0 0 18px">${esc(t('Lessn could not start. Your logins and your own entries are safe.'))}</p>
    <button id="x-reload" style="padding:12px 20px;border-radius:12px;border:0;background:#6d4aff;color:#fff;font-weight:700;margin:4px">${esc(t('Try again'))}</button>
    <button id="x-repair" style="padding:12px 20px;border-radius:12px;border:1px solid #8884;background:none;color:inherit;font-weight:700;margin:4px">${esc(t('Reset the look and try again'))}</button></div></div>`;
  document.getElementById('x-reload').onclick = () => location.reload();
  document.getElementById('x-repair').onclick = () => {
    try {
      Object.keys(localStorage).filter((k) => k.startsWith('lessn:cache:')).forEach((k) => localStorage.removeItem(k));
      const st = JSON.parse(localStorage.getItem('lessn:settings') || '{}');
      ['theme', 'mode', 'font', 'accent', 'tabs', 'startView', 'homeBlocks', 'menuLayout', 'tabLayouts'].forEach((k) => delete st[k]);
      localStorage.setItem('lessn:settings', JSON.stringify(st));
    } catch { /* ignore */ }
    sessionStorage.removeItem('lessn:startFails');
    location.reload();
  };
}

function boot() {
  applyTheme();
  bindRipple();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if ((S.settings.mode || 'auto') === 'auto') applyTheme(); });
  document.addEventListener('click', (e) => { if (S.api) onClick(e); });
  document.addEventListener('input', (e) => { if (S.api) onInput(e); });
  document.addEventListener('change', (e) => { if (S.api && e.target.type === 'color' && sheetState) rerenderSheet(); });
  ddHandlers.pick = (act, key, v) => {
    if (!S.api) return;
    switch (act) {
      case 'set': setSetting(key, v); break;
      case 'g-weight': S.gradeWeight = v; break;
      case 'hw-filter': S.hwFilter = v; S.anim = 'fade'; render(); break;
      case 'mail-folder': IS.setFolder(v); break;
      case 'browse-kind': openBrowse.setKind(v); break;
      case 'ai-provider': setAiProvider(v); break;
      case 'form': if (key === 'setup-model') aiModelPicked(v); break;
      default:
    }
  };
  document.addEventListener('contextmenu', (e) => {
    const m = e.target.closest?.('[data-msg]');
    if (m && S.api) { e.preventDefault(); IS.messageMenu(m.dataset.msg); }
  });
  document.addEventListener('submit', (e) => {
    if (!S.api) return;
    if (e.target.id === 'composer') { e.preventDefault(); IS.sendMessage(); }
    if (e.target.id === 'ai-composer') { e.preventDefault(); A.sendAI(); }
  });
  document.addEventListener('keydown', (e) => {
    if (S.api && e.target.id === 'msg-input' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); IS.sendMessage(); }
    if (S.api && e.target.id === 'ai-input' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); A.sendAI(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (!S.api || document.hidden) return;
    if (S.settings.autoRefresh && Date.now() - S.lastRefresh > 5 * 60000) {
      if (!sameDay(S.day, schoolDay()) && S.view === 'today') { S.day = schoolDay(); S.week = mondayOf(S.day); }
      refresh();
    }
    if (S.view === 'recorder' || S.view === 'attendance') render();
    IS.resumePolling();
    P.handleLaunch();
    FX.focusTick();
  });
  plugin('App')?.addListener('backButton', () => {
    if (!S.api) return;
    if (closeDialog() || closeMenu()) return;
    if (closeSheet()) return;
    if (SUBVIEWS[S.view]) { setView(parentOf(S.view), 'right'); return; }
    if (S.element) { S.element = null; render(); return; }
    if (S.chatApp) { if (S.view !== 'msgs') { setView('msgs', 'right'); return; } safe(plugin('App').minimizeApp?.() || plugin('App').exitApp()); return; }
    if (S.view !== A.userTabs()[0]) { setView(A.userTabs()[0], 'right'); return; }
    safe(plugin('App').exitApp());
  });
  if (S.account) {
    try { startApp(); setTimeout(() => sessionStorage.removeItem('lessn:startFails'), 8000); } catch (e) { startFailed(e); }
  } else {
    bindLogin(); renderLogin();
    if (isDesktop()) { startLink(); phoneSignInCard(); }
  }
}

/** PC only: sign in by pairing the phone (its login arrives through sync). */
async function phoneSignInCard() {
  const D = window.lessnDesktop;
  const draw = async () => {
    if (S.account) return;
    let c;
    try { c = await D.invoke('hubPairCode'); } catch { return; }
    let el = document.getElementById('phone-signin');
    if (!el) { el = document.createElement('div'); el.id = 'phone-signin'; el.className = 'phone-signin'; document.body.appendChild(el); }
    el.innerHTML = `${icon('smartphone')}<div><b>${esc(t('Already use Lessn on your phone?'))}</b><small>${esc(t('On the phone: Menu → PC → Search for my PC, then enter'))}</small><span class="pair-code small">${esc(`${c.code.slice(0, 3)} ${c.code.slice(3)}`)}</span>${c.internet ? `<small>${esc(t('Other network? Menu → PC → Connect over the internet:'))}</small><span class="pair-code small net">${esc(c.internet)}</span>` : ''}<small>${esc(t('Your login, homework and settings come over by themselves.'))}</small></div>`;
  };
  draw();
  setInterval(draw, 15000);
}

try { boot(); } catch (e) { startFailed(e); }

/** Things to do once after start: notification targets, permission, background change checks, calendars. */
async function startupExtras() {
  P.refreshContextData();
  P.applyHolidayNames();
  setTimeout(() => P.nameHolidaysWithAI(), 8000);
  P.handleLaunch();
  LK.refreshFeeds();
  SRV.startServer();
  setTimeout(() => MSG.configureChatNotifications(), 2500);
  if (CH.inClass()) CH.startClassSync();
  if (!native || isDesktop()) return;
  const s = S.settings;
  if (!localStorage.getItem('lessn:recAsk10')) {
    localStorage.setItem('lessn:recAsk10', '1');
    s.recAsk = true; s.recAskMinutes = 10; store.saveSettings(s); scheduleNative();
  }
  // Android 13+: ask for the notification permission once when something needs it
  if (!localStorage.getItem('lessn:askedNotif') && (s.notifyLessons || s.notifyChanges || s.studyCheckins !== false || s.recAsk || s.iservNotify)) {
    localStorage.setItem('lessn:askedNotif', '1');
    native.request(['notifications']).catch(() => {});
  }
  // cancelled lessons and other changes, checked in the background
  const a = S.account;
  if (a?.password) {
    const el = S.api?.ownElement?.() || a.element || {};
    const subjects = {};
    for (const w of Object.values(S.weeks || {})) for (const l of (Array.isArray(w) ? w : [])) for (const x of l.subjects || []) if (x?.id != null) subjects[x.id] = subjLabel(x.name) || x.name;
    native.untisBackground({
      enabled: !!s.notifyChanges, server: a.server, school: a.school, username: a.username, password: a.password, elType: el.type || 5, elId: el.id || 0,
      subjects: JSON.stringify(subjects), texts: { Today: t('Today'), Tomorrow: t('Tomorrow'), Cancelled: t('Cancelled'), Room: t('Room change'), Changed: t('Changed') },
    });
  }
}

export function refreshNav() { const n = $('nav.tabs'); if (n) { n.outerHTML = navHtml(); updateHeader(); } }
