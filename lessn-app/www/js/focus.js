// Focus timer: study in focus blocks with breaks (Pomodoro), per subject, with a notification when time is up
// (also with the screen off), a daily goal, streaks and a week overview. Sessions sync to the PC like other data.
import { S, t, esc, icon, openSheet, toast, subjLabel, colorFor, rerenderSheet, sheetState, fmt } from './core.js';

const KEY = 'lessn:focus';
const LOG = 'lessn:focusLog';
const PRESETS = [[25, 5], [45, 10], [50, 10], [90, 15]];
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
const state = () => read(KEY, { mode: 'focus', running: false, endAt: 0, left: 25 * 60000, preset: 0, subject: '', goal: 120, round: 1 });
const save = (st) => write(KEY, st);
export const focusLog = () => read(LOG, []);
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const lengths = (st) => PRESETS[st.preset] || PRESETS[0];
const total = (st) => (st.mode === 'focus' ? lengths(st)[0] : (st.round % 4 === 0 ? lengths(st)[1] * 3 : lengths(st)[1])) * 60000;
const leftNow = (st) => (st.running ? Math.max(0, st.endAt - Date.now()) : st.left);
const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

function subjects() {
  const subs = new Map();
  for (const w of Object.values(S.weeks || {})) for (const l of (Array.isArray(w) ? w : [])) for (const x of l.subjects || []) if (x?.name) subs.set(x.name, x.long || x.name);
  return [...subs.keys()].sort();
}

/** Notification at the end of the running block (works with the app closed). */
export function focusEvents() {
  const st = state();
  if (!st.running || st.endAt <= Date.now()) return [];
  const name = st.subject ? subjLabel(st.subject) || st.subject : '';
  return [{
    at: st.endAt, type: 'remind', id: 990,
    title: st.mode === 'focus' ? t('Focus block done{s}', { s: name ? ` · ${name}` : '' }) : t('Break is over'),
    body: st.mode === 'focus' ? t('Time for a break. Open Lessn to start it.') : t('Ready for the next focus block?'),
  }];
}
async function reschedule() { try { (await import('./data.js')).scheduleNative(); } catch { /* not logged in */ } }

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25, 0.5].forEach((d) => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.0001, ctx.currentTime + d); g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + d + 0.2); o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + 0.22); });
  } catch { /* no audio */ }
}

/** Ends the current block: logs focus time and switches between focus and break. */
function finish(st, { auto = true } = {}) {
  if (st.mode === 'focus') {
    const min = Math.round((total(st) - leftNow(st)) / 60000);
    if (min >= 1) write(LOG, [...focusLog(), { t: Date.now(), min, subject: st.subject || '' }].slice(-1500));
    st.mode = 'break';
  } else { st.mode = 'focus'; st.round += 1; }
  st.running = false; st.left = total(st); st.endAt = 0;
  save(st);
  if (auto) { beep(); toast(st.mode === 'break' ? t('Great work! Time for a break.') : t('Break is over. Ready to focus?')); }
  reschedule();
}
/** Called often while the app is open (and on start): finishes blocks whose time ran out. */
export function focusTick() {
  const st = state();
  if (st.running && st.endAt <= Date.now()) finish(st);
  const el = document.getElementById('fx-time');
  if (el) {
    const s2 = state();
    el.textContent = mmss(leftNow(s2));
    document.getElementById('fx-ring')?.style.setProperty('--p', `${(1 - leftNow(s2) / total(s2)) * 100}%`);
  }
  const pill = document.getElementById('fx-pill-time');
  if (pill) pill.textContent = mmss(leftNow(state()));
}
let ticker = null;
function ensureTicker() { if (!ticker) ticker = setInterval(focusTick, 1000); }

export function focusAction(act, d) {
  const st = state();
  switch (act) {
    case 'fx-start': if (!st.running) { st.running = true; st.endAt = Date.now() + st.left; save(st); reschedule(); } break;
    case 'fx-pause': if (st.running) { st.left = leftNow(st); st.running = false; st.endAt = 0; save(st); reschedule(); } break;
    case 'fx-reset': st.running = false; st.endAt = 0; st.mode = 'focus'; st.round = 1; st.left = total(st); save(st); reschedule(); break;
    case 'fx-skip': finish(st, { auto: false }); break;
    case 'fx-preset': if (!st.running) { st.preset = Number(d.i); st.left = total(st); save(st); } break;
    case 'fx-subj': st.subject = d.s || ''; save(st); break;
    case 'fx-goal': st.goal = Math.max(15, Math.min(600, Number(d.g) || 120)); save(st); break;
    default: return false;
  }
  rerenderSheet();
  return true;
}

function stats() {
  const log = focusLog();
  const today = dayKey(new Date());
  const byDay = new Map();
  for (const x of log) { const k = dayKey(new Date(x.t)); byDay.set(k, (byDay.get(k) || 0) + x.min); }
  let streak = 0;
  for (let d = new Date(); ; d.setDate(d.getDate() - 1)) {
    const m = byDay.get(dayKey(d)) || 0;
    if (m > 0) streak++; else if (dayKey(d) !== today) break;
    if (streak > 3650) break;
  }
  const week = [];
  for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); week.push({ d, min: byDay.get(dayKey(d)) || 0 }); }
  const since = Date.now() - 7 * 86400000;
  const perSubj = new Map();
  for (const x of log) if (x.t >= since) perSubj.set(x.subject || '', (perSubj.get(x.subject || '') || 0) + x.min);
  return { today: byDay.get(today) || 0, streak, week, perSubj: [...perSubj.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6) };
}
const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ''}`.trim() : `${min} min`);

function sheet() {
  const st = state();
  const subs = subjects();
  const s = stats();
  const max = Math.max(30, ...s.week.map((w) => w.min));
  const goalPct = Math.min(100, Math.round(s.today / st.goal * 100));
  return `<h2 class="sheet-title">${icon('timer')}${esc(t('Focus timer'))}</h2>
    <div class="fx ${st.mode}">
      <div class="fx-ring" id="fx-ring" style="--p:${(1 - leftNow(st) / total(st)) * 100}%"><div>
        <small>${esc(st.mode === 'focus' ? t('Focus') : t('Break'))} · ${esc(t('Round {n}', { n: st.round }))}</small>
        <b id="fx-time">${mmss(leftNow(st))}</b>
        <small>${esc(st.subject ? subjLabel(st.subject) || st.subject : t('No subject'))}</small></div></div>
      <div class="fx-btns">
        <button class="icon-btn big" data-act="fx-reset" aria-label="${esc(t('Reset'))}">${icon('rotate-ccw')}</button>
        <button class="btn fx-main" data-act="${st.running ? 'fx-pause' : 'fx-start'}">${icon(st.running ? 'pause' : 'play')}${esc(st.running ? t('Pause') : leftNow(st) < total(st) ? t('Continue') : st.mode === 'focus' ? t('Start focus') : t('Start break'))}</button>
        <button class="icon-btn big" data-act="fx-skip" aria-label="${esc(t('Skip'))}">${icon('skip-forward')}</button>
      </div>
    </div>
    <div class="section-title">${esc(t('Length'))}</div>
    <div class="chips fx-chips">${PRESETS.map(([f, b], i) => `<button class="chip ${st.preset === i ? 'on' : ''}" data-act="fx-preset" data-i="${i}" ${st.running ? 'disabled' : ''}>${f} / ${b} min</button>`).join('')}</div>
    <div class="section-title">${esc(t('Subject'))}</div>
    <div class="chips fx-chips"><button class="chip ${!st.subject ? 'on' : ''}" data-act="fx-subj" data-s="">${esc(t('General'))}</button>${subs.map((k) => `<button class="chip ${st.subject === k ? 'on' : ''}" data-act="fx-subj" data-s="${esc(k)}" style="--c:${colorFor(k)}">${esc(subjLabel(k) || k)}</button>`).join('')}</div>
    <div class="fx-stats">
      <div class="card fx-stat"><small>${esc(t('Today'))}</small><b>${esc(hm(s.today))}</b><i class="fx-bar" style="--p:${goalPct}%"></i><small>${esc(t('Goal {g}', { g: hm(st.goal) }))} · <button class="link" data-act="fx-goal-edit">${esc(t('Change'))}</button></small></div>
      <div class="card fx-stat"><small>${esc(t('Streak'))}</small><b>${icon('flame', 'mini')}${s.streak} ${esc(s.streak === 1 ? t('day') : t('days'))}</b><small>${esc(t('Focus every day to keep it'))}</small></div>
    </div>
    <div class="section-title">${esc(t('Last 7 days'))}</div>
    <div class="card fx-week">${s.week.map((w) => `<div class="fx-day"><i style="--h:${Math.round(w.min / max * 100)}%" title="${esc(hm(w.min))}"></i><small>${esc(fmt(w.d, { weekday: 'short' }))}</small></div>`).join('')}</div>
    ${s.perSubj.length ? `<div class="card">${s.perSubj.map(([k, m]) => `<div class="row"><span class="row-ic tint" style="--c:${colorFor(k || 'x')}">${icon('brain')}</span><span class="row-text"><b>${esc(k ? subjLabel(k) || k : t('General'))}</b><small>${esc(hm(m))} ${esc(t('this week'))}</small></span></div>`).join('')}</div>` : ''}
    <p class="hint center">${esc(t('You get a notification when a block ends, also with the screen off.'))}</p>`;
}

export function openFocus() {
  focusTick();
  ensureTicker();
  openSheet(sheet);
}
export async function editFocusGoal() {
  const { uiPrompt } = await import('./core.js');
  const v = await uiPrompt(t('Daily goal in minutes'), String(state().goal), { placeholder: '120' });
  if (v) { focusAction('fx-goal', { g: v }); if (!sheetState) openFocus(); }
}
/** Small pill on Home while a block runs. */
export function focusPill() {
  const st = state();
  if (!st.running) return '';
  ensureTicker();
  return `<button class="fx-pill ${st.mode}" data-act="focus">${icon(st.mode === 'focus' ? 'timer' : 'coffee')}<span>${esc(st.mode === 'focus' ? t('Focus') : t('Break'))}</span><b id="fx-pill-time">${mmss(leftNow(st))}</b></button>`;
}
