// Home hero (greeting, what's happening now, three numbers) and the quick-add sheet behind the + in the dock.
import { S, t, esc, icon, openSheet, closeSheet, fmt, fmtTime, subjName, subjKey, colorFor, nowMin, startOfDay, daysBetween, toUntisDate, fromUntisDate, subjLabel } from './core.js';
import { weekData, prepareDay } from './data.js';

const mondayOf = (d) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
function greeting() {
  const h = new Date().getHours();
  const g = h < 5 ? t('Good night') : h < 11 ? t('Good morning') : h < 17 ? t('Hi') : h < 22 ? t('Good evening') : t('Good night');
  let name = '';
  try { name = (window.__lessnSrvMe?.() || S.account?.displayName || '').split(/\s+/)[0]; } catch { /* none */ }
  return name && !/^\d/.test(name) ? `${g}, ${name}` : g;
}
// the "Now" card below already shows the current lesson; then the hero leaves that line out
const nowShown = () => { const h = S.settings.layout?.home; if (!Array.isArray(h)) return true; const b = h.find((x) => (x.id || x) === 'now'); return b ? b.on !== false : true; };
/** The big card at the top of Home. */
export function heroBlock() {
  const d = startOfDay(new Date());
  const data = weekData(mondayOf(d));
  const list = data ? prepareDay(data, d).filter((l) => l.code !== 'cancelled') : [];
  const n = nowMin();
  const cur = list.find((l) => l.start <= n && l.end > n);
  const next = list.find((l) => l.start > n);
  let line = '';
  let c = 'var(--accent)';
  if (cur) { line = t('{s} until {t}', { s: subjName(cur), t: fmtTime(cur.end) }); c = colorFor(subjKey(cur)); } else if (next) { line = t('{s} in {m} min', { s: subjName(next), m: next.start - n }); if (next.start - n > 90) line = t('{s} at {t}', { s: subjName(next), t: fmtTime(next.start) }); c = colorFor(subjKey(next)); } else if (list.length) line = t('School is over for today 🎉'); else line = t('No school today');
  const left = list.filter((l) => l.end > n).length;
  let hwOpen = 0;
  try { const A = window.__lessnAssist; const u = toUntisDate(new Date()); hwOpen = A.allHomework().filter((h) => !A.hwDoneAny(h) && h.due <= u + 1).length; } catch { /* none */ }
  let ex = null;
  try { ex = window.__lessnViews.allExams().sort((a, b) => a.date - b.date)[0]; } catch { /* none */ }
  const exDays = ex ? daysBetween(new Date(), fromUntisDate(ex.date)) : null;
  const pct = cur ? Math.round(((n - cur.start) / (cur.end - cur.start)) * 100) : 0;
  return `<div class="lx-hero" style="--hc:${c}">
    <div class="hero-top"><span class="hero-date">${esc(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}</span><button class="hero-ai" data-act="nav" data-view="ai" aria-label="${esc(t('Ask the AI'))}">${icon('sparkles')}</button></div>
    <h2 class="hero-hi">${esc(greeting())}</h2>
    ${nowShown() ? '' : `<button class="hero-now" data-act="nav" data-view="week">${icon(cur ? 'radio' : next ? 'clock' : 'sun')}<span>${esc(line)}</span>${cur ? `<i class="hero-bar"><b style="width:${pct}%"></b></i>` : ''}</button>`}
    <div class="hero-stats">
      <button data-act="nav" data-view="week"><b>${left}</b><small>${esc(left === 1 ? t('lesson left') : t('lessons left'))}</small></button>
      <button data-act="nav" data-view="tasks"><b>${hwOpen}</b><small>${esc(t('homework due'))}</small></button>
      <button data-act="nav" data-view="exams"><b>${exDays == null ? '–' : exDays}</b><small>${esc(ex ? (exDays === 0 ? t('test today') : t('days to {s}', { s: subjLabel(ex.subject) || t('test') })) : t('no tests'))}</small></button>
    </div>
  </div>`;
}

// ------------------------------------------------------------ quick add (the + in the dock)
const QUICK = [
  ['qa-hw', 'clipboard-list', 'Homework', '#f59e0b'], ['qa-test', 'graduation-cap', 'Test', '#d6409f'], ['qa-event', 'calendar-plus', 'Event', '#4f6bff'],
  ['qa-note', 'sticky-note', 'Note', '#eab308'], ['qa-msg', 'message-square', 'Message', '#22c55e'], ['qa-ai', 'sparkles', 'Ask the AI', '#8b5cf6'],
  ['qa-cards', 'layers', 'Flashcards', '#f76b15'], ['qa-gg', 'chart-line', 'GeoGebra', '#6557d2'], ['qa-calc', 'calculator', 'Calculator', '#0090ff'],
];
export function openQuickAdd() {
  openSheet(() => `<h2 class="sheet-title">${icon('plus')}${esc(t('Quick add'))}</h2>
    <div class="qa-grid">${QUICK.map(([act, ic, l, c], i) => `<button data-act="${act}" style="--c:${c};--i:${i}"><span>${icon(ic)}</span>${esc(t(l))}</button>`).join('')}</div>`);
}
export function quickAction(act) {
  const go = (fn) => { closeSheet(true); setTimeout(fn, 160); };
  const A = {
    'qa-hw': () => go(() => window.__lessnAssist.openHomeworkForm()),
    'qa-test': () => go(() => import('./planner.js').then((P) => P.openEventForm(null, { type: 'test', remind: '1440' }))),
    'qa-event': () => go(() => import('./planner.js').then((P) => P.openEventForm(null, { type: 'event' }))),
    'qa-note': () => go(() => import('./widgets.js').then((W) => W.widgetAction('wg-note', {}))),
    'qa-msg': () => go(() => import('./app.js').then((m) => { m.setView('msgs', 'left'); setTimeout(() => import('./messenger.js').then((x) => x.msgAction('lm-new', {})), 300); })),
    'qa-ai': () => go(() => window.__lessnAssist.newChat()),
    'qa-cards': () => go(() => import('./apps.js').then((m) => m.openApp('flashcards'))),
    'qa-gg': () => go(() => import('./apps.js').then((m) => m.openApp('geogebra'))),
    'qa-calc': () => go(() => import('./apps.js').then((m) => m.openApp('calculator'))),
  };
  if (!A[act]) return false;
  A[act]();
  return true;
}
