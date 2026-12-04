// Widgets: small tiles on the Home tab (in the app) and real Android home screen widgets.
// In the app you pick, order and size them (Home → Widgets → Edit); the Android widgets get the same data
// (lessons of the next days, open homework, tests) and keep working while the app is closed.
import { S, t, esc, icon, store, openSheet, closeSheet, rerenderSheet, uiPrompt, toast, fmt, fmtTime, subjName, subjKey, colorFor, subjLabel, addDays, mondayOf, startOfDay, nowMin, daysBetween, toUntisDate, fromUntisDate, inDays, relDay } from './core.js';
import { weekData, prepareDay, changes, nextHoliday } from './data.js';
import { native, hasNative } from './native.js';

const isDesktop = () => !!window.Capacitor?.isDesktop;

// ------------------------------------------------------------ catalog
export const WIDGETS = {
  day: { name: 'Today at a glance', icon: 'gauge', sizes: ['s', 'w'] },
  tomorrow: { name: 'Pack your bag', icon: 'backpack', sizes: ['w', 's'] },
  hw: { name: 'Homework', icon: 'list-checks', sizes: ['s', 'w'] },
  exam: { name: 'Next test', icon: 'graduation-cap', sizes: ['s', 'w'] },
  msgs: { name: 'Messages', icon: 'messages-square', sizes: ['s', 'w'] },
  holiday: { name: 'Holidays', icon: 'sun', sizes: ['s', 'w'] },
  week: { name: 'This week', icon: 'calendar-days', sizes: ['w'] },
  grades: { name: 'Grade average', icon: 'award', sizes: ['s'] },
  clock: { name: 'Clock', icon: 'clock', sizes: ['s', 'w'] },
  note: { name: 'Quick note', icon: 'sticky-note', sizes: ['s', 'w'] },
  ai: { name: 'Ask the AI', icon: 'sparkles', sizes: ['s', 'w'] },
  focus: { name: 'Focus timer', icon: 'timer', sizes: ['s'] },
};
const DEFAULT = [{ id: 'day', size: 's' }, { id: 'hw', size: 's' }, { id: 'exam', size: 's' }, { id: 'holiday', size: 's' }, { id: 'tomorrow', size: 'w' }];
export function myWidgets() {
  const saved = Array.isArray(S.settings.widgets) ? S.settings.widgets : DEFAULT;
  return saved.filter((w) => WIDGETS[w.id]).map((w) => ({ id: w.id, size: WIDGETS[w.id].sizes.includes(w.size) ? w.size : WIDGETS[w.id].sizes[0] }));
}
function saveWidgets(list) {
  S.settings.widgets = list;
  store.saveSettings(S.settings);
  rerenderSheet();
  import('./app.js').then((m) => m.render());
}

// ------------------------------------------------------------ data helpers
const today = () => startOfDay(new Date());
function lessonsOn(d) {
  const data = weekData(mondayOf(d));
  return data ? prepareDay(data, d) : null;
}
async function hwOpen() {
  try { const A = await import('./assist.js'); return A.allHomework().filter((h) => !A.hwDoneAny(h)).sort((a, b) => a.due - b.due); } catch { return []; }
}
function hwOpenSync() {
  const A = window.__lessnAssist;
  if (!A) return [];
  try { return A.allHomework().filter((h) => !A.hwDoneAny(h)).sort((a, b) => a.due - b.due); } catch { return []; }
}
function examsUpcoming() {
  const V = window.__lessnViews;
  if (!V) return [];
  const u = toUntisDate(new Date());
  try { return V.allExams().filter((e) => e.date >= u).sort((a, b) => a.date - b.date || (a.start || 0) - (b.start || 0)); } catch { return []; }
}
function gradeAvg() {
  const list = [...(S.grades || []), ...store.manualGrades()].filter((g) => Number.isFinite(g.value));
  const w = list.reduce((a, g) => a + (g.weight || 1), 0);
  return w ? list.reduce((a, g) => a + g.value * (g.weight || 1), 0) / w : null;
}
function unread() {
  const M = window.__lessnMessenger;
  const convs = M?.convs || [];
  const n = convs.reduce((a, c) => a + (c.unread || 0), 0);
  const last = convs.filter((c) => c.unread).sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
  return { n, last };
}

// ------------------------------------------------------------ the tiles
const tile = (w, act, inner, style = '') => `<button class="wg wg-${w.id} ${w.size}" ${act} style="${style}">${inner}</button>`;
const head = (ic, label) => `<span class="wg-head">${icon(ic)}<span>${esc(label)}</span></span>`;
function ring(pct, label) {
  const r = 26; const c = 2 * Math.PI * r;
  return `<span class="wg-ring"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" class="bg"/><circle cx="32" cy="32" r="${r}" class="fg" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - pct)).toFixed(1)}"/></svg><b>${esc(label)}</b></span>`;
}
const RENDER = {
  day(w) {
    const list = (lessonsOn(today()) || []).filter((l) => l.code !== 'cancelled');
    if (!list.length) return tile(w, 'data-act="nav" data-view="week"', `${head('gauge', t('Today'))}<b class="wg-big">${esc(t('Free'))}</b><small>${esc(t('No lessons today'))}</small>`);
    const n = nowMin();
    const done = list.filter((l) => l.end <= n).length;
    const end = Math.max(...list.map((l) => l.end));
    const sub = n >= end ? t('School is over 🎉') : n < list[0].start ? t('Starts at {t}', { t: fmtTime(list[0].start) }) : t('Until {t}', { t: fmtTime(end) });
    return tile(w, 'data-act="nav" data-view="week"', `${head('gauge', t('Today'))}<span class="wg-row">${ring(done / list.length, `${done}/${list.length}`)}<span class="wg-col"><b>${esc(t('{n} lessons', { n: list.length }))}</b><small>${esc(sub)}</small></span></span>`);
  },
  tomorrow(w) {
    let d = addDays(today(), 1);
    let list = null;
    for (let i = 0; i < 7; i++, d = addDays(d, 1)) { const l = lessonsOn(d); if (!l) break; const real = l.filter((x) => x.code !== 'cancelled'); if (real.length) { list = real; break; } }
    if (!list) return tile(w, 'data-act="nav" data-view="week"', `${head('backpack', t('Pack your bag'))}<small>${esc(t('Nothing planned yet'))}</small>`);
    const subjects = [...new Map(list.map((l) => [subjKey(l), l])).values()];
    return tile(w, 'data-act="nav" data-view="week"', `${head('backpack', `${t('Pack your bag')} · ${relDay(d)}`)}
      <span class="wg-chips">${subjects.slice(0, w.size === 'w' ? 8 : 4).map((l) => `<i style="--c:${colorFor(subjKey(l))}">${esc(subjName(l, true))}</i>`).join('')}${subjects.length > (w.size === 'w' ? 8 : 4) ? `<i class="more">+${subjects.length - (w.size === 'w' ? 8 : 4)}</i>` : ''}</span>
      <small>${esc(t('First lesson {t}', { t: fmtTime(list[0].start) }))}</small>`);
  },
  hw(w) {
    const open = hwOpenSync();
    const u = toUntisDate(new Date());
    const late = open.filter((h) => h.due < u).length;
    const next = open[0];
    return tile(w, 'data-act="nav" data-view="tasks"', `${head('list-checks', t('Homework'))}<b class="wg-big">${open.length}</b>
      <small>${open.length ? esc(late ? t('{n} overdue', { n: late }) : `${subjLabel(next.subject) || t('Next')} · ${relDay(fromUntisDate(next.due))}`) : esc(t('All done 🎉'))}</small>`);
  },
  exam(w) {
    const e = examsUpcoming()[0];
    if (!e) return tile(w, 'data-act="nav" data-view="exams"', `${head('graduation-cap', t('Next test'))}<b class="wg-big">–</b><small>${esc(t('No tests coming up'))}</small>`);
    const n = daysBetween(new Date(), fromUntisDate(e.date));
    return tile(w, 'data-act="nav" data-view="exams"', `${head('graduation-cap', t('Next test'))}<span class="wg-row"><b class="wg-big">${n}</b><span class="wg-col"><b>${esc(n === 1 ? t('day') : t('days'))}</b><small>${esc(subjLabel(e.subject) || e.name || t('Test'))}</small></span></span>`, `--c:${colorFor(e.subject)}`);
  },
  msgs(w) {
    const { n, last } = unread();
    return tile(w, 'data-act="nav" data-view="msgs"', `${head('messages-square', t('Messages'))}<b class="wg-big">${n}</b><small>${esc(last ? `${last.name}${last.last?.text ? `: ${last.last.text}` : ''}`.slice(0, 60) : n ? t('unread') : t('No new messages'))}</small>`);
  },
  holiday(w) {
    const h = nextHoliday();
    if (!h) return tile(w, 'data-act="holidays"', `${head('sun', t('Holidays'))}<small>${esc(t('No holidays found'))}</small>`);
    const n = Math.max(0, daysBetween(new Date(), fromUntisDate(h.start)));
    return tile(w, 'data-act="holidays"', `${head('sun', t('Holidays'))}<span class="wg-row"><b class="wg-big">${n}</b><span class="wg-col"><b>${esc(n === 1 ? t('day') : t('days'))}</b><small>${esc(n === 0 ? t('Enjoy them! ☀️') : h.name)}</small></span></span>`);
  },
  week(w) {
    const mon = mondayOf(new Date());
    const days = [0, 1, 2, 3, 4].map((i) => { const d = addDays(mon, i); const l = lessonsOn(d); return { d, n: l ? l.filter((x) => x.code !== 'cancelled').length : 0, x: l ? l.filter((x) => x.code === 'cancelled').length : 0 }; });
    const max = Math.max(1, ...days.map((x) => x.n + x.x));
    const tot = days.reduce((a, x) => a + x.n, 0);
    return tile(w, 'data-act="nav" data-view="week"', `${head('calendar-days', `${t('This week')} · ${t('{n} lessons', { n: tot })}`)}
      <span class="wg-bars">${days.map((x) => `<span class="${daysBetween(x.d, new Date()) === 0 ? 'on' : ''}"><i style="height:${Math.round((x.n / max) * 100)}%"></i>${x.x ? `<em style="height:${Math.round((x.x / max) * 100)}%"></em>` : ''}<small>${esc(fmt(x.d, { weekday: 'narrow' }))}</small></span>`).join('')}</span>`);
  },
  grades(w) {
    const a = gradeAvg();
    return tile(w, 'data-act="nav" data-view="grades"', `${head('award', t('Average'))}<b class="wg-big">${a == null ? '–' : a.toFixed(2)}</b><small>${esc(a == null ? t('No grades yet') : t('all subjects'))}</small>`);
  },
  clock(w) {
    const d = new Date();
    return tile(w, '', `<b class="wg-clock" data-wg-clock>${esc(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</b><small>${esc(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}</small>`);
  },
  note(w) {
    const v = localStorage.getItem('lessn:wgNote') || '';
    return tile(w, 'data-act="wg-note"', `${head('sticky-note', t('Note'))}<span class="wg-note">${v ? esc(v) : `<em>${esc(t('Tap to write something…'))}</em>`}</span>`);
  },
  ai(w) {
    return tile(w, 'data-act="nav" data-view="ai"', `${head('sparkles', t('AI helper'))}<span class="wg-ask">${esc(t('Ask anything…'))}</span>`);
  },
  focus(w) {
    return tile(w, 'data-act="focus"', `${head('timer', t('Focus'))}<b class="wg-big">25</b><small>${esc(t('minutes · tap to start'))}</small>`);
  },
};

/** The widget grid for Home. */
export function widgetsBlock() {
  const list = myWidgets();
  if (!list.length) return `<button class="wg-add-first" data-act="wg-edit">${icon('layout-grid')}<span>${esc(t('Add widgets'))}</span></button>`;
  return `<div class="section-title wg-title">${icon('layout-grid')}${esc(t('Widgets'))}<button class="link" data-act="wg-edit">${esc(t('Edit'))}</button></div>
    <div class="wg-grid">${list.map((w) => { try { return RENDER[w.id](w); } catch { return ''; } }).join('')}</div>`;
}

// ------------------------------------------------------------ editor
function editorHtml() {
  const list = myWidgets();
  const native = hasNative() && !isDesktop();
  return `<h2 class="sheet-title">${icon('layout-grid')}${esc(t('Widgets'))}</h2>
    <p class="hint">${esc(t('Pick what Home shows. Wide widgets take the whole row.'))}</p>
    <div class="card">${list.length ? list.map((w, i) => `<div class="row wg-edit-row"><span class="row-ic tint" style="--c:var(--accent)">${icon(WIDGETS[w.id].icon)}</span>
      <span class="row-text"><b>${esc(t(WIDGETS[w.id].name))}</b><small>${esc(w.size === 'w' ? t('Wide') : t('Small'))}</small></span>
      ${WIDGETS[w.id].sizes.length > 1 ? `<button class="icon-btn" data-act="wg-size" data-i="${i}" aria-label="${esc(t('Size'))}">${icon(w.size === 'w' ? 'minimize-2' : 'maximize-2')}</button>` : ''}
      <button class="icon-btn" data-act="wg-move" data-i="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="${esc(t('Up'))}">${icon('chevron-up')}</button>
      <button class="icon-btn" data-act="wg-move" data-i="${i}" data-d="1" ${i < list.length - 1 ? '' : 'disabled'} aria-label="${esc(t('Down'))}">${icon('chevron-down')}</button>
      <button class="icon-btn" data-act="wg-del" data-i="${i}" aria-label="${esc(t('Remove'))}">${icon('x')}</button></div>`).join('') : `<div class="row"><small>${esc(t('No widgets yet'))}</small></div>`}</div>
    <div class="section-title">${icon('plus')}${esc(t('Add'))}</div>
    <div class="wg-catalog">${Object.entries(WIDGETS).filter(([id]) => !list.some((w) => w.id === id)).map(([id, x]) => `<button data-act="wg-add" data-id="${id}"><span>${icon(x.icon)}</span>${esc(t(x.name))}</button>`).join('') || `<p class="hint">${esc(t('All widgets are on Home'))}</p>`}</div>
    ${native ? `<div class="section-title">${icon('smartphone')}${esc(t('On your phone\'s home screen'))}</div>
      <p class="hint">${esc(t('Lessn also has widgets for your phone\'s home screen. Tap one to place it, or long-press an empty spot on your home screen → Widgets → Lessn.'))}</p>
      <div class="wg-catalog">
        <button data-act="wg-pin" data-k="today"><span>${icon('calendar-days')}</span>${esc(t('Today'))}</button>
        <button data-act="wg-pin" data-k="next"><span>${icon('clock')}</span>${esc(t('Next lesson'))}</button>
        <button data-act="wg-pin" data-k="homework"><span>${icon('list-checks')}</span>${esc(t('Homework & tests'))}</button>
      </div>` : ''}`;
}
export function openWidgetEditor() { openSheet(editorHtml); }

export function widgetAction(act, d) {
  const list = myWidgets();
  const i = Number(d.i);
  const A = {
    'wg-edit': openWidgetEditor,
    'wg-add': () => saveWidgets([...list, { id: d.id, size: WIDGETS[d.id].sizes[0] }]),
    'wg-del': () => saveWidgets(list.filter((_, j) => j !== i)),
    'wg-size': () => saveWidgets(list.map((w, j) => (j === i ? { ...w, size: w.size === 'w' ? 's' : 'w' } : w))),
    'wg-move': () => { const j = i + Number(d.d); if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; saveWidgets(list); },
    'wg-note': async () => { const v = await uiPrompt(t('Quick note'), localStorage.getItem('lessn:wgNote') || '', { multiline: true }); if (v == null) return; localStorage.setItem('lessn:wgNote', v.trim()); import('./app.js').then((m) => m.render()); },
    'wg-pin': async () => { const r = await native.pinWidget?.(d.k).catch(() => null); if (!r?.ok) toast(t('Long-press an empty spot on your home screen → Widgets → Lessn')); else closeSheet(true); },
  };
  if (!A[act]) return false;
  Promise.resolve(A[act]()).catch((e) => toast(t(e.message), 'err'));
  return true;
}

// ------------------------------------------------------------ Android home screen widgets
let pushTimer = null;
let lastJson = '';
/** Builds the data the home screen widgets show and hands it to Android (at most every few seconds). */
export function pushWidgetsSoon() {
  if (!hasNative() || isDesktop() || !S.api) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushWidgets, 2500);
}
async function pushWidgets() {
  try {
    const days = {};
    for (let i = 0; i < 8; i++) {
      const d = addDays(today(), i);
      const list = lessonsOn(d);
      if (!list) continue;
      days[toUntisDate(d)] = list.map((l) => ({ s: l.start, e: l.end, n: subjName(l), r: (l.rooms || []).map((r) => r.name).join(', '), x: l.code === 'cancelled' ? 'cancelled' : changes(l).length ? 'changed' : '', c: colorFor(subjKey(l)) }));
    }
    const hw = (await hwOpen()).filter((h) => h.due >= toUntisDate(addDays(new Date(), -14))).slice(0, 8)
      .map((h) => ({ n: subjLabel(h.subject) || (h.source === 'iserv' ? 'IServ' : ''), t: String(h.text || '').split('\n')[0].slice(0, 90), d: h.due, c: colorFor(h.subject || 'x') }));
    const exams = examsUpcoming().slice(0, 5).map((e) => ({ n: subjLabel(e.subject) || e.name || t('Test'), t: e.name && e.name !== subjLabel(e.subject) ? e.name : '', d: e.date, c: colorFor(e.subject || 'x') }));
    const labels = {
      today: t('Today'), tomorrow: t('Tomorrow'), now: t('Now'), next: t('Next'), then: t('Then'), free: t('Free'), cancelled: t('cancelled'),
      noLessons: t('No lessons coming up'), more: t('+{n} more'), homework: t('Homework'), open: t('{n} open'), allDone: t('All done 🎉'),
      nextTest: t('Next test'), inDays: t('in {n} days'), overdue: t('overdue'), openApp: t('Open Lessn once to load your timetable.'),
    };
    const json = JSON.stringify({ v: 1, accent: S.settings.accent, days, hw, exams, labels });
    if (json === lastJson) return;
    lastJson = json;
    await native.setWidgetData?.(json);
  } catch { /* widgets are optional */ }
}
void inDays; void closeSheet;
