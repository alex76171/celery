// Customize: every tab can be changed. Look (theme, colors, fonts, shapes), Layout (what each tab shows and in
// which order), the design Gallery on the Lessn server (download / publish themes, layouts, full GUIs) and
// .gui files (save your whole design as custom.gui, open one from a friend).
import { S, t, esc, icon, toast, store, applyTheme, uiPrompt, uiConfirm, openSheet, closeSheet, rerenderSheet, emptyState, skeleton, stagger, toggle } from './core.js';
import { native, hasNative } from './native.js';
import { render } from './app.js';
import { customizeLookHtml } from './features.js';
import { api, has, whyNot, signedIn, openAccount } from './srv.js';

// ------------------------------------------------------------ the layout model
export const HOME_BLOCKS = [
  ['hero', 'Greeting & overview', 'sparkles'],
  ['holiday', 'Holidays banner', 'sun'], ['cancelled', 'Cancelled lessons', 'ban'], ['now', 'Now / next lesson', 'clock'],
  ['widgets', 'Widgets', 'layout-grid'],
  ['focus', 'Focus timer', 'timer'], ['checkin', 'Study check-in', 'lightbulb'], ['record', 'Record next lesson', 'mic'],
  ['messages', 'New messages', 'messages-square'], ['homework', 'Homework due', 'list-checks'], ['study', 'Study plan for today', 'graduation-cap'],
  ['class', 'New from your class', 'users'], ['iserv', 'IServ notifications', 'bell'], ['news', 'School news', 'newspaper'],
  ['lessons', 'Lessons of the day', 'calendar-days'], ['exams', 'Upcoming exams', 'award'],
];
const HOME_DEFAULT_OFF = new Set(['class']);
// blocks a new version adds that should show up for everyone (also with a custom Home layout)
const NEW_ON = new Set(['widgets', 'hero']);
export const MENU_TILES = ['calendar', 'iserv', 'ai', 'grades', 'attendance', 'recorder', 'msgs', 'account', 'class', 'customize', 'browse', 'holidays', 'directions', 'focus', 'notif-settings', 'pc', 'links', 'gallery'];
const lay = () => S.settings.layout || {};
function saveLayout(part, v) {
  S.settings.layout = { ...lay(), [part]: v };
  store.saveSettings(S.settings);
  render(); rerenderSheet();
}
/** Home blocks in the user's order: [{ id, on }] (new blocks are added at their default place). */
export function homeLayout() {
  const saved = Array.isArray(lay().home) ? lay().home.map((x) => (typeof x === 'string' ? { id: x, on: true } : x)) : null;
  const all = HOME_BLOCKS.map(([id]) => id);
  if (!saved) return all.map((id) => ({ id, on: !HOME_DEFAULT_OFF.has(id) }));
  const out = saved.filter((x) => all.includes(x.id));
  // blocks this version added: put them where they belong by default, turned off if the user had a custom list
  all.forEach((id, i) => { if (!out.some((x) => x.id === id)) out.splice(Math.min(i, out.length), 0, { id, on: NEW_ON.has(id) }); });
  return out;
}
export const tasksOpts = () => ({ ai: true, meta: true, icons: true, filter: 'open', compact: false, ...(lay().tasks || {}) });
export const examsOpts = () => ({ past: true, countdown: true, compact: false, ...(lay().exams || {}) });
export function menuLayout() {
  const m = lay().menu || {};
  const order = [...(m.order || []).filter((k) => MENU_TILES.includes(k)), ...MENU_TILES.filter((k) => !(m.order || []).includes(k))];
  return { order, hidden: new Set(m.hidden || []) };
}

// ------------------------------------------------------------ .gui files
const LOOK_KEYS = ['theme', 'mode', 'accent', 'font', 'radius', 'fontScale', 'density', 'colorMode', 'animations', 'iconAnim', 'bgStyle', 'cardStyle', 'headerSize', 'navStyle', 'navLabels', 'menuStyle', 'appTitle',
  'mergeDoubles', 'hideCancelled', 'showRoom', 'showTeacher', 'showBreaks', 'showPeriodNumbers', 'showNowLine', 'showCountdown', 'subjectShortInGrid', 'subjectLongNames', 'msgTheme', 'msgWallpaper', 'msgBubble', 'msgFont'];
export function makeGui(kind = 'gui', name = 'My design') {
  const s = S.settings;
  const theme = kind === 'layout' ? {} : Object.fromEntries(LOOK_KEYS.filter((k) => k in s).map((k) => [k, s[k]]));
  const layout = kind === 'theme' ? {} : { ...lay(), tabs: s.tabs };
  return { type: 'lessn-gui', version: 1, kind, name, author: S.account?.username || '', created: new Date().toISOString(), theme, layout };
}
/** Applies a .gui (from a file or the gallery). Only known settings are taken. */
export function applyGui(g) {
  if (!g || g.type !== 'lessn-gui') throw new Error(t('This is not a Lessn design file.'));
  const s = S.settings;
  for (const [k, v] of Object.entries(g.theme || {})) if (LOOK_KEYS.includes(k) && typeof v !== 'object') s[k] = v;
  const L = g.layout || {};
  if (Object.keys(L).length) {
    const next = { ...lay() };
    for (const part of ['home', 'tasks', 'exams', 'menu']) if (L[part]) next[part] = L[part];
    s.layout = next;
    if (Array.isArray(L.tabs) && L.tabs.length) s.tabs = L.tabs.slice(0, 5);
  }
  store.saveSettings(s);
  applyTheme();
  render(); rerenderSheet();
}
async function exportGui() {
  const name = await uiPrompt(t('Name of your design'), S.settings.appTitle || t('My design'));
  if (!name) return;
  const g = makeGui('gui', name.trim());
  const file = `${name.trim().replace(/[\\/:*?"<>|]/g, '_') || 'custom'}.gui`;
  const json = JSON.stringify(g, null, 2);
  try {
    if (hasNative()) {
      const tmp = await native.writeCache(file, btoa(unescape(encodeURIComponent(json))));
      try { await native.shareFile?.({ path: tmp.path, title: file }); } catch { await native.saveFile(tmp.path, file); toast(t('Saved to Downloads')); }
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      a.download = file; a.click();
    }
  } catch (e) { toast(t(e.message), 'err'); }
}
export async function importGuiFile(file) {
  try {
    const g = JSON.parse(await file.text());
    if (!await uiConfirm(t('Use the design "{name}"? Your current look and layout are replaced.', { name: g.name || file.name }), { ok: t('Use it') })) return;
    applyGui(g);
    toast(t('Design applied'));
  } catch (e) { toast(t(e.message?.includes('Lessn') ? e.message : 'This is not a Lessn design file.'), 'err'); }
}

// ------------------------------------------------------------ gallery (Lessn server)
const G = { kind: '', items: null, busy: false, error: '' };
async function loadGallery() {
  if (G.loading) return;
  G.loading = true; G.items = null; G.error = ''; render();
  try { G.items = (await api(`/api/gallery?kind=${G.kind}`, { auth: signedIn() })).items; } catch (e) { G.error = e.message; G.items = []; }
  G.loading = false;
  render();
}
async function useItem(id) {
  try {
    const j = await api(`/api/gallery/${id}`, { auth: signedIn() });
    applyGui(j.gui);
    toast(t('"{name}" applied', { name: j.item.name }));
  } catch (e) { toast(t(e.message), 'err'); }
}
async function likeItem(id) {
  if (!signedIn()) { openAccount(); return; }
  try { const j = await api(`/api/gallery/${id}/like`, { method: 'POST' }); G.items = G.items.map((x) => (x.id === id ? j.item : x)); render(); } catch (e) { toast(t(e.message), 'err'); }
}
function publishSheet() {
  if (!signedIn()) { toast(t('Sign in to your Lessn account to publish.')); openAccount(); return; }
  const cs = getComputedStyle(document.documentElement);
  openSheet(() => `<h2 class="sheet-title">${icon('upload')}${esc(t('Publish your design'))}</h2>
    <p class="hint">${esc(t('Everyone using this Lessn server can find and use it. Your name is shown.'))}</p>
    <div class="form">
      <label class="lbl">${esc(t('What to share'))}</label>
      <div class="seg2" id="pub-kind">${[['gui', t('Everything')], ['theme', t('Only the look')], ['layout', t('Only the layout')]].map(([k, l], i) => `<button class="${i ? '' : 'on'}" data-act="cz-pubkind" data-k="${k}">${esc(l)}</button>`).join('')}</div>
      <label class="lbl">${esc(t('Name'))}</label><label class="input">${icon('type')}<input id="pub-name" maxlength="60" placeholder="${esc(t('e.g. Calm Blue'))}"></label>
      <label class="lbl">${esc(t('Description'))}</label><textarea class="note" id="pub-desc" maxlength="300" placeholder="${esc(t('What makes it special?'))}"></textarea>
      <div class="pub-prev" style="--pbg:${cs.getPropertyValue('--bg')};--psurf:${cs.getPropertyValue('--surface')};--pacc:${S.settings.accent}"><i></i><i></i><i class="a"></i></div>
      <button class="btn" data-act="cz-publish">${icon('upload')}${esc(t('Publish'))}</button>
    </div>`);
}
async function publish() {
  const kind = document.querySelector('#pub-kind .on')?.dataset.k || 'gui';
  const name = document.getElementById('pub-name')?.value.trim();
  if (!name) { toast(t('Give it a name'), 'err'); return; }
  const cs = getComputedStyle(document.documentElement);
  try {
    await api('/api/gallery', { method: 'POST', body: { kind, name, description: document.getElementById('pub-desc')?.value.trim() || '', gui: makeGui(kind, name), preview: { bg: cs.getPropertyValue('--bg').trim(), surface: cs.getPropertyValue('--surface').trim(), accent: S.settings.accent, text: cs.getPropertyValue('--text').trim() } } });
    closeSheet();
    toast(t('Published. Thank you!'));
    S.cz = 'gallery'; loadGallery();
  } catch (e) { toast(t(e.message), 'err'); }
}

// ------------------------------------------------------------ the screen
const SECTIONS = [['look', 'Look', 'palette'], ['layout', 'Layout', 'layout-grid'], ['gallery', 'Gallery', 'sparkles'], ['file', 'Files', 'file']];
export function viewCustomize() {
  const cur = S.cz || 'look';
  const head = `<div class="cz-seg"${stagger(0)}>${SECTIONS.map(([k, l, ic]) => `<button class="${cur === k ? 'on' : ''}" data-act="cz-tab" data-k="${k}">${icon(ic)}<span>${esc(t(l))}</span></button>`).join('')}</div>`;
  let body = '';
  if (cur === 'look') body = customizeLookHtml();
  if (cur === 'layout') body = layoutHtml();
  if (cur === 'gallery') body = galleryHtml();
  if (cur === 'file') body = fileHtml();
  return `<div class="pad cz">${head}${body}</div>`;
}
const moveBtns = (part, id, i, n) => `<button class="icon-btn" data-act="cz-move" data-part="${part}" data-id="${id}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="${esc(t('Up'))}">${icon('chevron-up')}</button><button class="icon-btn" data-act="cz-move" data-part="${part}" data-id="${id}" data-dir="1" ${i === n - 1 ? 'disabled' : ''} aria-label="${esc(t('Down'))}">${icon('chevron-down')}</button>`;
const sw = (on) => `<span class="switch ${on ? 'on' : ''}"><i></i></span>`;
function layoutHtml() {
  const home = homeLayout();
  const tasks = tasksOpts(); const exams = examsOpts(); const menu = menuLayout();
  const tileLabel = { calendar: 'Calendar', iserv: 'IServ', ai: 'AI helper', grades: 'Grades', attendance: 'Attendance', recorder: 'Lesson recorder', msgs: 'Messenger', account: 'Lessn account', class: 'Class sharing', customize: 'Customize', browse: 'Other timetables', holidays: 'Holidays', directions: 'Directions to school', focus: 'Focus timer', 'notif-settings': 'Notifications', pc: 'PC', links: 'Linked apps', gallery: 'Design gallery' };
  const opt = (part, key, label, sub, on) => `<button class="row toggle-row" data-act="cz-opt" data-part="${part}" data-key="${key}"><span class="row-text"><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${sw(on)}</button>`;
  return `
    <div class="section-title">${icon('layout-grid')}${esc(t('Tabs'))}</div>
    <div class="card"><button class="row" data-act="tabs-edit"><span class="row-ic">${icon('layout-grid')}</span><span class="row-text"><b>${esc(t('Tabs at the bottom'))}</b><small>${esc(t('Pick, order and remove tabs'))}</small></span>${icon('chevron-right', 'row-chev')}</button></div>
    <div class="section-title">${icon('house')}${esc(t('Home'))}<button class="link" data-act="cz-reset" data-part="home">${esc(t('Reset'))}</button></div>
    <p class="hint">${esc(t('Turn blocks on or off and move them up or down.'))}</p>
    <div class="card cz-list">${home.map((b, i) => { const def = HOME_BLOCKS.find(([id]) => id === b.id); return `<div class="row cz-item ${b.on ? '' : 'off'}"><span class="row-ic">${icon(def[2])}</span><span class="row-text"><b>${esc(t(def[1]))}</b></span>${moveBtns('home', b.id, i, home.length)}<button class="sw-btn" data-act="cz-toggle" data-part="home" data-id="${b.id}" aria-label="${esc(t('On/off'))}">${sw(b.on)}</button></div>`; }).join('')}</div>
    <div class="section-title">${icon('list-checks')}${esc(t('Homework'))}</div>
    <div class="card">${opt('tasks', 'ai', t('AI help button'), '', tasks.ai)}${opt('tasks', 'meta', t('Show date and teacher'), '', tasks.meta)}${opt('tasks', 'icons', t('Show where it comes from'), t('WebUntis, IServ, your class, you'), tasks.icons)}${opt('tasks', 'compact', t('Compact list'), '', tasks.compact)}</div>
    <div class="section-title">${icon('graduation-cap')}${esc(t('Exams'))}</div>
    <div class="card">${opt('exams', 'past', t('Show past exams'), '', exams.past)}${opt('exams', 'countdown', t('Countdown badges'), '', exams.countdown)}${opt('exams', 'compact', t('Compact cards'), '', exams.compact)}</div>
    <div class="section-title">${icon('layout-grid')}${esc(t('Menu'))}<button class="link" data-act="cz-reset" data-part="menu">${esc(t('Reset'))}</button></div>
    <div class="card cz-list">${menu.order.map((k, i) => `<div class="row cz-item ${menu.hidden.has(k) ? 'off' : ''}"><span class="row-text"><b>${esc(t(tileLabel[k] || k))}</b></span>${moveBtns('menu', k, i, menu.order.length)}<button class="sw-btn" data-act="cz-toggle" data-part="menu" data-id="${k}">${sw(!menu.hidden.has(k))}</button></div>`).join('')}</div>
    <div class="section-title">${icon('calendar-days')}${esc(t('Timetable'))}</div>
    <div class="card">${toggle('showBreaks', t('Show breaks and free periods'))}${toggle('showNowLine', t('Current time line in week view'))}${toggle('mergeDoubles', t('Merge double lessons'))}${toggle('hideCancelled', t('Hide cancelled lessons'))}</div>`;
}
function galleryHtml() {
  if (!has('gallery')) return emptyState('sparkles', t('Design gallery'), whyNot('gallery'));
  if (G.items === null && !G.loading) setTimeout(loadGallery, 0);
  const kinds = [['', t('All')], ['theme', t('Themes')], ['layout', t('Layouts')], ['gui', t('Complete GUIs')]];
  const color = (c, d) => (/^#[0-9a-f]{3,8}$|^rgb/i.test(c || '') ? c : d);
  return `<div class="chips scroll">${kinds.map(([k, l]) => `<button class="chip ${G.kind === k ? 'on' : ''}" data-act="cz-kind" data-k="${k}">${esc(l)}</button>`).join('')}</div>
    <button class="btn" data-act="cz-pub">${icon('upload')}${esc(t('Publish your design'))}</button>
    ${G.error ? `<div class="notice warn">${icon('circle-alert')}<span>${esc(t(G.error))}</span></div>` : ''}
    ${G.items === null ? skeleton(3) : G.items.length ? `<div class="gal-grid">${G.items.map((x, i) => `<div class="gal-card" style="--i:${Math.min(i, 12)}">
      <div class="gal-prev" style="--pbg:${color(x.preview.bg, 'var(--surface2)')};--psurf:${color(x.preview.surface, 'var(--surface)')};--pacc:${color(x.preview.accent, 'var(--accent)')}"><i></i><i></i><i class="a"></i>${x.featured ? `<em>${icon('star')}</em>` : ''}</div>
      <div class="gal-info"><b>${esc(x.name)}</b><small>${esc({ theme: t('Theme'), layout: t('Layout'), gui: t('GUI') }[x.kind] || x.kind)} · ${esc(t('by {name}', { name: x.author }))}</small>${x.description ? `<p>${esc(x.description)}</p>` : ''}
        <div class="gal-act"><button class="btn small" data-act="cz-use" data-id="${x.id}">${esc(t('Use'))}</button><button class="icon-btn ${x.liked ? 'liked' : ''}" data-act="cz-like" data-id="${x.id}" aria-label="${esc(t('Like'))}">${icon('star')}<span>${x.likes}</span></button><small>${icon('download', 'mini')}${x.downloads}</small></div></div></div>`).join('')}</div>`
      : emptyState('sparkles', t('Nothing here yet'), t('Be the first to publish a design.'))}`;
}
function fileHtml() {
  return `<div class="section-title">${icon('file')}${esc(t('custom.gui file'))}</div>
    <p class="hint">${esc(t('A .gui file holds your whole design: look, layout of every tab and your tabs. Send it to friends or keep it as a backup.'))}</p>
    <div class="card">
      <button class="row" data-act="cz-export"><span class="row-ic">${icon('download')}</span><span class="row-text"><b>${esc(t('Save as .gui file'))}</b></span></button>
      <label class="row"><span class="row-ic">${icon('upload')}</span><span class="row-text"><b>${esc(t('Open a .gui file'))}</b></span><input type="file" id="cz-import" accept=".gui,application/json" hidden></label>
      <button class="row" data-act="export-settings"><span class="row-ic">${icon('copy')}</span><span class="row-text"><b>${esc(t('Copy customization as text'))}</b></span></button>
      <button class="row" data-act="import-settings"><span class="row-ic">${icon('clipboard-list')}</span><span class="row-text"><b>${esc(t('Paste customization text'))}</b></span></button>
    </div>
    <div class="card"><button class="row danger" data-act="reset-custom"><span class="row-ic">${icon('rotate-ccw')}</span><span class="row-text"><b>${esc(t('Reset customization'))}</b></span></button></div>`;
}

/** Clicks on the Customize screen. */
export function customizeAction(act, d, el) {
  const X = {
    'cz-tab': () => { S.cz = d.k; S.anim = 'fade'; render(); },
    'cz-kind': () => { G.kind = d.k; loadGallery(); },
    'cz-use': () => useItem(d.id), 'cz-like': () => likeItem(d.id), 'cz-pub': publishSheet, 'cz-publish': publish,
    'cz-pubkind': () => { el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); },
    'cz-export': exportGui,
    'cz-opt': () => { const cur = d.part === 'tasks' ? tasksOpts() : examsOpts(); saveLayout(d.part, { ...(lay()[d.part] || {}), [d.key]: !cur[d.key] }); },
    'cz-toggle': () => {
      if (d.part === 'home') saveLayout('home', homeLayout().map((b) => (b.id === d.id ? { ...b, on: !b.on } : b)));
      if (d.part === 'menu') { const m = menuLayout(); if (m.hidden.has(d.id)) m.hidden.delete(d.id); else m.hidden.add(d.id); saveLayout('menu', { order: m.order, hidden: [...m.hidden] }); }
    },
    'cz-move': () => {
      const dir = Number(d.dir);
      if (d.part === 'home') { const h = homeLayout(); const i = h.findIndex((b) => b.id === d.id); const j = i + dir; if (j >= 0 && j < h.length) { [h[i], h[j]] = [h[j], h[i]]; saveLayout('home', h); } }
      if (d.part === 'menu') { const m = menuLayout(); const i = m.order.indexOf(d.id); const j = i + dir; if (j >= 0 && j < m.order.length) { [m.order[i], m.order[j]] = [m.order[j], m.order[i]]; saveLayout('menu', { order: m.order, hidden: [...m.hidden] }); } }
    },
    'cz-reset': () => { const L = { ...lay() }; delete L[d.part]; S.settings.layout = L; store.saveSettings(S.settings); render(); },
    gallery: () => { S.cz = 'gallery'; import('./app.js').then((m) => m.setView('customize', 'left')); },
  };
  if (!X[act]) return false;
  Promise.resolve(X[act]()).catch((e) => toast(t(e.message), 'err'));
  return true;
}
document.addEventListener('change', (e) => { if (e.target.id === 'cz-import' && e.target.files?.[0]) { importGuiFile(e.target.files[0]); e.target.value = ''; } });
