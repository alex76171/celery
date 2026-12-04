// What the AI helper knows and can do.
// Context: everything in Lessn (timetable, homework, tests, grades, absences, calendar, notes, study plans, lesson
// summaries, chats, IServ, apps), with clear past / future labels. Actions: the AI writes a ```lessn block with JSON;
// the chat shows it as a card and the student confirms it (adding homework, a test, an event, flashcards, a message …).
import { S, t, esc, icon, toast, store, fmt, fmtTime, subjName, subjLabel, addDays, mondayOf, startOfDay, daysBetween, toUntisDate, fromUntisDate } from './core.js';
import { weekData, prepareDay, changes } from './data.js';

const rd = (k, d) => { try { const v = localStorage.getItem(`lessn:${k}`); return v ? JSON.parse(v) : d; } catch { return d; } };
const day = (u) => fmt(fromUntisDate(u), { weekday: 'short', day: 'numeric', month: 'short' });
const iso = (u) => `${String(u).slice(0, 4)}-${String(u).slice(4, 6)}-${String(u).slice(6, 8)}`;
const cut = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x; };

function lessonsOn(d) { const data = weekData(mondayOf(d)); return data ? prepareDay(data, d) : null; }

/** The whole picture, as text for the AI (kept to a few thousand characters). */
export async function fullContext() {
  const today = startOfDay(new Date());
  const u = toUntisDate(today);
  const out = [];
  const add = (title, lines) => { if (lines.length) out.push(`## ${title}\n${lines.join('\n')}`); };
  // who
  let me = null;
  try { me = (await import('./srv.js')).account()?.me; } catch { /* no account */ }
  out.push(`Now: ${fmt(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${fmtTime(new Date().getHours() * 60 + new Date().getMinutes())}.`
    + `${me ? ` Student: ${me.name} (@${me.username}), class ${me.class || '?'}, ${me.school || ''}.` : S.account?.schoolName ? ` School: ${S.account.schoolName}.` : ''}`);
  // timetable: today and the next school days
  const tt = [];
  for (let i = 0, n = 0; i < 10 && n < 6; i++) {
    const d = addDays(today, i);
    const list = lessonsOn(d);
    if (!list) continue;
    if (!list.length) continue;
    n++;
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    tt.push(`${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : fmt(d, { weekday: 'long' })} ${day(toUntisDate(d))}: ${list.map((l) => {
      const ch = l.code === 'cancelled' ? ' CANCELLED' : changes(l).length ? ` (change: ${changes(l).map((c) => c.text).filter(Boolean).join(', ')})` : '';
      const done = i === 0 && l.end <= nowMin ? ' [over]' : '';
      return `${fmtTime(l.start)}-${fmtTime(l.end)} ${subjName(l)}${l.rooms?.length ? ` in ${l.rooms.map((r) => r.name).join('/')}` : ''}${l.teachers?.length ? ` with ${l.teachers.map((x) => x.name).join('/')}` : ''}${ch}${done}`;
    }).join('; ')}`);
  }
  add('Timetable', tt);
  // homework
  try {
    const A = await import('./assist.js');
    const open = A.allHomework().sort((a, b) => a.due - b.due);
    add('Homework still to do (due today or later)', open.filter((h) => !A.hwDoneAny(h)).slice(0, 25).map((h) => `- ${subjLabel(h.subject) || h.subject || (h.source === 'iserv' ? 'IServ' : '')}: ${cut(h.text, 120)} (due ${day(h.due)}${h.due === u ? ', TODAY' : ''})${h.by ? ` [from classmate ${h.by}]` : ''}`));
    add('Homework already marked done (upcoming)', open.filter((h) => A.hwDoneAny(h)).slice(0, 10).map((h) => `- ${subjLabel(h.subject) || ''}: ${cut(h.text, 70)} (due ${day(h.due)})`));
    add('PAST homework (due date has passed; do not treat as upcoming)', A.pastHomework(21).slice(0, 12).map((h) => `- ${subjLabel(h.subject) || ''}: ${cut(h.text, 70)} — was due ${day(h.due)} (${A.hwDoneAny(h) ? 'done' : 'not marked done'})`));
  } catch { /* no homework yet */ }
  // tests
  try {
    const V = await import('./views.js');
    add('Upcoming tests and exams', V.allExams().sort((a, b) => a.date - b.date).slice(0, 15).map((e) => {
      const n = daysBetween(today, fromUntisDate(e.date));
      return `- ${subjLabel(e.subject) || e.subject || ''} "${e.name || e.type || 'Test'}" on ${day(e.date)}${e.start ? ` at ${fmtTime(e.start)}` : ''} (${n === 0 ? 'TODAY' : `in ${n} days`})${e.text ? `: ${cut(e.text, 80)}` : ''}${e.by ? ` [shared by ${e.by}]` : ''}`;
    }));
    add('Tests that ALREADY HAPPENED (in the past; never present them as upcoming)', V.pastExams(90).slice(0, 12).map((e) => `- ${subjLabel(e.subject) || ''} "${e.name || 'Test'}" took place on ${day(e.date)}${e.grade ? `, grade ${e.grade}` : ''}`));
  } catch { /* no exams */ }
  // grades
  const grades = [...(S.grades || []), ...store.manualGrades()].filter((g) => Number.isFinite(g.value));
  if (grades.length) {
    const by = {};
    for (const g of grades) (by[subjLabel(g.subject) || g.subject || '?'] ||= []).push(g);
    add('Grades (per subject: average, then the latest)', Object.entries(by).map(([k, list]) => {
      const w = list.reduce((a, g) => a + (g.weight || 1), 0);
      const avg = list.reduce((a, g) => a + g.value * (g.weight || 1), 0) / w;
      return `- ${k}: Ø ${avg.toFixed(2)} (${list.slice(-4).map((g) => `${g.display || g.value}${g.date ? ` on ${day(g.date)}` : ''}${g.type ? ` ${g.type}` : ''}`).join(', ')})`;
    }));
  }
  // absences
  if (S.absences?.length) {
    const open = S.absences.filter((a) => !a.excused);
    add('Absences', [`${S.absences.length} absences this school year, ${open.length} not excused yet.`]);
  }
  // calendar and holidays
  try {
    const P = await import('./planner.js');
    const ev = P.myEvents().filter((e) => e.date >= u && e.date <= toUntisDate(addDays(today, 30))).sort((a, b) => a.date - b.date)
      .map((e) => `- ${e.title} (${e.type}) on ${day(e.date)}${e.start ? ` ${e.start}` : ''}${e.notes ? `: ${cut(e.notes, 60)}` : ''}`);
    add('Own calendar (next 30 days)', ev.slice(0, 15));
  } catch { /* none */ }
  const hol = (S.holidays || []).filter((h) => h.end >= u).sort((a, b) => a.start - b.start).slice(0, 3);
  add('Holidays', hol.map((h) => `- ${h.name}: ${day(h.start)} – ${day(h.end)}${h.start <= u ? ' (NOW)' : ` (in ${daysBetween(today, fromUntisDate(h.start))} days)`}`));
  // notes, plans, summaries, check-ins
  const notes = Object.entries(store.notes() || {}).filter(([, v]) => v).slice(-8).map(([k, v]) => `- ${k}: ${cut(v, 100)}`);
  const quick = localStorage.getItem('lessn:wgNote');
  if (quick) notes.push(`- Quick note on Home: ${cut(quick, 160)}`);
  add('Notes', notes);
  const plans = Object.values(rd('plans', {})).filter((p) => p.examDate >= u).map((p) => `- Study plan for ${subjLabel(p.subject) || ''} (exam ${day(p.examDate)}): ${(p.plan || []).map((d) => `${d.date} ${d.title}`).join('; ')}`);
  add('Study plans', plans.slice(0, 5));
  const sums = store.summaries().filter((x) => x.status === 'done').sort((a, b) => b.date - a.date).slice(0, 6)
    .map((x) => `- ${subjLabel(x.subject) || ''} ${day(x.date)}: ${cut(x.result?.title, 60)}. Topics: ${(x.result?.topics || []).slice(0, 6).join(', ')}`);
  add('Recorded lesson summaries', sums);
  const ci = Object.entries(rd('checkins', {})).slice(-6).map(([k, v]) => `- ${k}: ${v.answer}`);
  add('Answers to "have you studied?"', ci);
  // chats
  if (S.settings.aiSeesChats !== false) {
    const convs = window.__lessnMessenger?.convs || [];
    const chats = convs.filter((c) => c.last && !c.me?.muted).slice(0, 8).map((c) => `- ${c.kind === 'dm' ? 'Chat with' : 'Group'} ${c.name}${c.unread ? ` (${c.unread} unread)` : ''}: last "${cut(c.last.text || c.last.kind, 80)}" from ${c.last.from?.name || '?'}`);
    add('Lessn messenger (recent chats)', chats);
  }
  // IServ
  const isd = S.iservData;
  if (isd) {
    add('IServ', [
      ...(isd.notifications || []).filter((n) => !n.read).slice(0, 5).map((n) => `- Notification: ${cut(n.title, 80)}`),
      ...(isd.mails || isd.mail || []).slice?.(0, 5).map((m) => `- Mail: ${cut(m.subject, 70)} from ${m.from?.[0]?.personal || m.from || ''}`) || [],
      ...(isd.events || []).slice(0, 4).map((e) => `- Event: ${cut(e.title, 60)} ${e.start ? fmt(new Date(e.start), { day: 'numeric', month: 'short' }) : ''}`),
    ]);
  }
  // apps
  const decks = rd('decks', []);
  add('Lessn apps', [
    'Available apps the student can open: GeoGebra (graphing, geometry, 3D), calculator, unit converter, periodic table, formula sheets, flashcards, whiteboard, dictionary, Wikipedia, translator, weather, PhET simulations, focus timer, calendar, messenger.',
    ...(decks.length ? [`Flashcard decks: ${decks.map((d) => `${d.name} (${d.cards.length} cards)`).join(', ')}`] : []),
  ]);
  return out.join('\n\n');
}

/** Tells the AI how to act in the app. */
export const ACTIONS_HELP = `You can DO things in the Lessn app. When the student asks you to (or it clearly helps), add one or more blocks like this, each with one JSON object; the app shows them as cards the student confirms with one tap:
\`\`\`lessn
{"action":"add_homework","subject":"Mathe","text":"Buch S. 42 Nr. 3-7","due":"2026-12-10"}
\`\`\`
Actions: add_homework {subject,text,due}; add_test {subject,title,date,time?,share?(true = share with the class)}; add_event {title,date,start?,end?,type?("event","reminder","trip","presentation"),notes?};
add_note {text}; make_flashcards {deck,cards:[{q,a}]}; send_message {to (name or username of a chat),text}; open {app: "geogebra","calculator","converter","periodic","formulas","flashcards","whiteboard","dictionary","wikipedia","translator","weather","phet","focus","calendar","week","homework","exams","messenger","grades"};
geogebra {commands:["f(x)=x^2-4","A=(1,2)"], app?:"graphing"|"geometry"|"3d"} (opens GeoGebra and runs the commands, great to show graphs); mark_done {homework text or subject}.
Dates are YYYY-MM-DD. Use the data above; never invent tests or homework. Only past items are in the "already happened" lists.`;

// ------------------------------------------------------------ action cards
const ICON = { add_homework: 'clipboard-list', add_test: 'graduation-cap', add_event: 'calendar-plus', add_note: 'sticky-note', make_flashcards: 'layers', send_message: 'send', open: 'external-link', geogebra: 'chart-line', mark_done: 'circle-check' };
export function describe(a) {
  const d = (s) => { const u = Number(String(s || '').replace(/-/g, '')); return u > 20000000 ? day(u) : String(s || ''); };
  switch (a.action) {
    case 'add_homework': return [t('Add homework'), `${a.subject ? `${a.subject}: ` : ''}${a.text} · ${t('due')} ${d(a.due)}`];
    case 'add_test': return [t('Add test'), `${a.subject || ''} ${a.title || ''} · ${d(a.date)}${a.time ? ` ${a.time}` : ''}${a.share ? ` · ${t('shared with your class')}` : ''}`];
    case 'add_event': return [t('Add to calendar'), `${a.title} · ${d(a.date)}${a.start ? ` ${a.start}` : ''}`];
    case 'add_note': return [t('Save note'), cut(a.text, 120)];
    case 'make_flashcards': return [t('Make flashcards'), `${a.deck} · ${t('{n} cards', { n: (a.cards || []).length })}`];
    case 'send_message': return [t('Send message'), `${t('To')} ${a.to}: ${cut(a.text, 100)}`];
    case 'open': return [t('Open'), a.app];
    case 'geogebra': return [t('Show in GeoGebra'), (a.commands || []).join(' · ')];
    case 'mark_done': return [t('Mark homework as done'), a.text || a.subject || ''];
    default: return [t('Action'), JSON.stringify(a).slice(0, 80)];
  }
}
export function actionCard(id, a) {
  const [title, sub] = describe(a);
  return `<div class="ai-action" data-block="${id}"><span class="aa-ic">${icon(ICON[a.action] || 'zap')}</span><span class="aa-txt"><b>${esc(title)}</b><small>${esc(sub)}</small></span>
    <button class="btn small" data-act="ai-action-do" data-id="${id}">${esc(a.action === 'open' || a.action === 'geogebra' ? t('Open') : t('Do it'))}</button></div>`;
}

const toU = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? Number(`${m[1]}${m[2]}${m[3]}`) : toUntisDate(new Date()); };
/** Runs a confirmed action. Returns a short text for the card. */
export async function runAction(a) {
  const { render, setView } = await import('./app.js');
  switch (a.action) {
    case 'add_homework': {
      const A = await import('./assist.js');
      const id = `h${Date.now()}`;
      A.addMyHomework([{ id, subject: a.subject || '', text: a.text || '', due: toU(a.due), date: toUntisDate(new Date()) }]);
      import('./classhub.js').then((m) => m.afterAddHomework(id)).catch(() => {});
      render(); return t('Homework added');
    }
    case 'add_test': {
      const P = await import('./planner.js');
      P.addEvent({ type: 'test', title: a.title || a.subject || t('Test'), subject: a.subject || '', date: toU(a.date), start: a.time || '', share: a.share });
      render(); return t('Test added');
    }
    case 'add_event': {
      const P = await import('./planner.js');
      P.addEvent({ type: a.type || 'event', title: a.title || t('Event'), date: toU(a.date), start: a.start || '', end: a.end || '', notes: a.notes || '' });
      render(); return t('Added to your calendar');
    }
    case 'add_note': {
      const old = localStorage.getItem('lessn:wgNote') || '';
      localStorage.setItem('lessn:wgNote', `${old ? `${old}\n` : ''}${a.text || ''}`.trim());
      render(); return t('Note saved on Home');
    }
    case 'make_flashcards': {
      const decks = rd('decks', []);
      const cards = (a.cards || []).filter((c) => c && (c.q || c.front)).map((c) => ({ q: c.q || c.front, a: c.a || c.back || '', box: 0, due: 0 }));
      const ex = decks.find((d) => d.name === a.deck);
      if (ex) ex.cards.push(...cards); else decks.unshift({ id: `d${Date.now()}`, name: a.deck || t('Flashcards'), cards, t: Date.now() });
      localStorage.setItem('lessn:decks', JSON.stringify(decks));
      return t('{n} flashcards saved', { n: cards.length });
    }
    case 'send_message': {
      const M = await import('./messenger.js');
      await M.sendTo(a.to, a.text);
      return t('Sent');
    }
    case 'open': {
      const view = { week: 'week', homework: 'tasks', exams: 'exams', messenger: 'msgs', grades: 'grades', calendar: 'calendar', focus: 'focus' }[a.app];
      if (a.app === 'focus') { (await import('./focus.js')).openFocus?.(); return t('Opened'); }
      if (view) { setView(view, 'left'); return t('Opened'); }
      (await import('./apps.js')).openApp(a.app);
      return t('Opened');
    }
    case 'geogebra': {
      (await import('./apps.js')).openApp('geogebra', { commands: a.commands || [], app: a.app || 'graphing' });
      return t('Opened');
    }
    case 'mark_done': {
      const A = await import('./assist.js');
      const q = String(a.text || a.subject || '').toLowerCase();
      const h = A.allHomework().find((x) => !A.hwDoneAny(x) && (String(x.text).toLowerCase().includes(q) || String(subjLabel(x.subject)).toLowerCase() === q));
      if (!h) throw new Error(t('Homework not found'));
      store.setDone?.(h.key, true);
      const m = store.doneHomework(); m[h.key] = true; localStorage.setItem('lessn:hwdone', JSON.stringify(m));
      render(); return t('Marked as done');
    }
    default: throw new Error('Unknown action');
  }
}
void iso; void toast;
