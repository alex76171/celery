// Lessn apps: study tools inside the app (GeoGebra, calculator, converter, periodic table, formulas, flashcards,
// whiteboard, Wikipedia, dictionary, translator, weather, PhET) and links to other helpful apps.
import { S, t, esc, icon, toast, openSheet, closeSheet, rerenderSheet, uiPrompt, uiConfirm, emptyState, skeleton, stagger, fmt } from './core.js';
import { native, hasNative } from './native.js';

const rd = (k, d) => { try { const v = localStorage.getItem(`lessn:${k}`); return v ? JSON.parse(v) : d; } catch { return d; } };
const wr = (k, v) => { try { localStorage.setItem(`lessn:${k}`, JSON.stringify(v)); } catch { /* full */ } };
const $ = (s) => document.querySelector(s);
const lang = () => (S.settings.lang || 'de').slice(0, 2);

// ------------------------------------------------------------ catalog
export const APPS = {
  geogebra: { name: 'GeoGebra', icon: 'chart-line', color: '#6557d2', sub: 'Graphs, geometry, 3D, CAS', online: true },
  calculator: { name: 'Calculator', icon: 'calculator', color: '#0090ff', sub: 'Scientific, with history' },
  converter: { name: 'Unit converter', icon: 'ruler', color: '#12a594', sub: 'Length, mass, time, energy …' },
  periodic: { name: 'Periodic table', icon: 'atom', color: '#30a46c', sub: 'All 118 elements' },
  formulas: { name: 'Formula sheets', icon: 'sigma', color: '#8e4ec6', sub: 'Maths, physics, chemistry' },
  flashcards: { name: 'Flashcards', icon: 'layers', color: '#f76b15', sub: 'Learn with spaced repetition' },
  whiteboard: { name: 'Whiteboard', icon: 'pen-tool', color: '#e5484d', sub: 'Sketch and save' },
  wikipedia: { name: 'Wikipedia', icon: 'globe', color: '#454b5c', sub: 'Look things up', online: true },
  dictionary: { name: 'Dictionary', icon: 'book-a', color: '#d6409f', sub: 'Meanings of words', online: true },
  translator: { name: 'Translator', icon: 'languages', color: '#0d74ce', sub: 'Many languages', online: true },
  weather: { name: 'Weather', icon: 'cloud-sun', color: '#f59e0b', sub: 'Today and the next days', online: true },
  phet: { name: 'PhET simulations', icon: 'flask-conical', color: '#e2462c', sub: 'Physics & chemistry experiments', online: true },
};
// other apps that help with school (opened in their app if installed, otherwise in the browser)
export const LINKS = [
  ['Photomath', 'https://photomath.com', 'camera', '#e5484d', 'Snap a maths task, see the steps'],
  ['Google Lens', 'https://lens.google.com', 'scan', '#4285f4', 'Search with your camera'],
  ['Desmos', 'https://www.desmos.com/calculator', 'chart-spline', '#2f9e44', 'Graphing calculator'],
  ['WolframAlpha', 'https://www.wolframalpha.com', 'sigma', '#dd1100', 'Computes almost anything'],
  ['DeepL', 'https://www.deepl.com/translator', 'languages', '#0f2b46', 'Very good translations'],
  ['Duolingo', 'https://www.duolingo.com', 'bird', '#58cc02', 'Learn languages daily'],
  ['Anki', 'https://ankiweb.net', 'layers', '#3a7bd5', 'Flashcards (export yours from Lessn)'],
  ['Quizlet', 'https://quizlet.com', 'book-open', '#4255ff', 'Study sets'],
  ['Khan Academy', 'https://de.khanacademy.org', 'graduation-cap', '#14bf96', 'Free videos and exercises'],
  ['Serlo', 'https://de.serlo.org', 'book-open-check', '#007ec1', 'Free learning platform'],
  ['Studyflix', 'https://studyflix.de', 'video', '#ff6a00', 'Explanation videos'],
  ['simpleclub', 'https://simpleclub.com', 'sparkles', '#ff4d6d', 'Short learning videos'],
  ['Duden', 'https://www.duden.de', 'spell-check', '#ffcc00', 'German spelling'],
  ['LEO', 'https://dict.leo.org', 'book-a', '#9fb914', 'Dictionary'],
  ['Microsoft Teams', 'https://teams.microsoft.com', 'users', '#5b5fc7', 'School classes and chats'],
  ['Google Classroom', 'https://classroom.google.com', 'school', '#1e8e3e', 'Assignments'],
  ['OneNote', 'https://www.onenote.com/notebooks', 'notebook-pen', '#7719aa', 'Notes'],
  ['Google Drive', 'https://drive.google.com', 'hard-drive', '#1a73e8', 'Your files'],
  ['Notion', 'https://www.notion.so', 'file-text', '#111111', 'Notes and plans'],
  ['Focus music', 'https://open.spotify.com/playlist/37i9dQZF1DX8NTLI2TtZa6', 'music', '#1db954', 'Lo-fi to study on Spotify'],
];

export function viewApps() {
  const recent = rd('appsRecent', []);
  return `<div class="pad apps-page">
    ${recent.length ? `<div class="section-title">${icon('history')}${esc(t('Recently used'))}</div><div class="apps-recent">${recent.filter((id) => APPS[id]).slice(0, 4).map((id) => `<button data-act="app-open" data-id="${id}" style="--c:${APPS[id].color}"><span>${icon(APPS[id].icon)}</span>${esc(t(APPS[id].name))}</button>`).join('')}</div>` : ''}
    <div class="section-title">${icon('layout-grid')}${esc(t('Study apps'))}</div>
    <div class="apps-grid">${Object.entries(APPS).map(([id, a], i) => `<button class="app-tile" data-act="app-open" data-id="${id}" style="--c:${a.color}"${stagger(i)}><span class="app-ic">${icon(a.icon)}</span><b>${esc(t(a.name))}</b><small>${esc(t(a.sub))}</small>${a.online ? `<em>${icon('wifi', 'mini')}</em>` : ''}</button>`).join('')}</div>
    <div class="section-title">${icon('link')}${esc(t('Connected apps'))}</div>
    <p class="hint">${esc(t('Opens the app if it is installed, otherwise the website.'))}</p>
    <div class="card links-list">${LINKS.map(([name, url, ic, c, sub]) => `<button class="row" data-act="app-link" data-url="${esc(url)}"><span class="row-ic tint" style="--c:${c}">${icon(ic)}</span><span class="row-text"><b>${esc(name)}</b><small>${esc(t(sub))}</small></span>${icon('external-link', 'row-chev')}</button>`).join('')}</div>
  </div>`;
}

export function openApp(id, opts = {}) {
  if (!APPS[id]) { toast(t('Not available'), 'err'); return; }
  wr('appsRecent', [id, ...rd('appsRecent', []).filter((x) => x !== id)].slice(0, 8));
  const f = { geogebra, calculator, converter, periodic, formulas, flashcards, whiteboard, wikipedia, dictionary, translator, weather, phet }[id];
  f(opts);
}
const head = (id, extra = '') => `<div class="app-head" style="--c:${APPS[id].color}"><span class="app-ic">${icon(APPS[id].icon)}</span><h2>${esc(t(APPS[id].name))}</h2>${extra}</div>`;
const offline = () => `<div class="notice warn">${icon('wifi-off')}<span>${esc(t('This app needs internet.'))}</span></div>`;

// ------------------------------------------------------------ GeoGebra
const GG = { app: 'graphing', commands: [] };
function geogebra(opts = {}) {
  if (opts.app) GG.app = opts.app;
  GG.commands = opts.commands || [];
  openSheet(() => `${head('geogebra', `<div class="seg small gg-seg">${[['graphing', t('Graphs')], ['geometry', t('Geometry')], ['3d', '3D'], ['cas', 'CAS'], ['scientific', t('Calculator')]].map(([k, l]) => `<button class="${GG.app === k ? 'on' : ''}" data-act="gg-app" data-v="${k}">${esc(l)}</button>`).join('')}</div>`)}
    <div id="ggb-box" class="ggb-box">${skeleton(1)}<p class="hint center">${esc(t('Loading GeoGebra…'))}</p></div>`, { full: true, onOpen: loadGgb });
  setTimeout(loadGgb, 350);
}
let ggbScript = null;
function loadGgb() {
  const box = $('#ggb-box');
  if (!box || box.dataset.loaded === GG.app) return;
  box.dataset.loaded = GG.app;
  const go = () => {
    if (!window.GGBApplet) { box.innerHTML = offline(); return; }
    box.innerHTML = '<div id="ggb"></div>';
    const r = box.getBoundingClientRect();
    const app = new window.GGBApplet({
      appName: GG.app, width: Math.round(r.width), height: Math.max(360, Math.round(window.innerHeight - r.top - 16)),
      showToolBar: GG.app !== 'scientific', showAlgebraInput: true, showMenuBar: false, enableShiftDragZoom: true, showResetIcon: true, language: lang(), scaleContainerClass: 'ggb-box', allowStyleBar: true,
      appletOnLoad: (api) => { for (const c of GG.commands) { try { api.evalCommand(c); } catch { /* bad command */ } } GG.commands = []; },
    }, true);
    app.inject('ggb');
  };
  if (window.GGBApplet) { go(); return; }
  if (!ggbScript) {
    ggbScript = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://www.geogebra.org/apps/deployggb.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
  }
  ggbScript.then(go, () => { ggbScript = null; box.innerHTML = offline(); });
}

// ------------------------------------------------------------ calculator (own parser, no eval)
const CALC = { expr: '', hist: rd('calcHist', []), deg: true };
function tokenize(s) {
  const out = []; let i = 0;
  s = s.replace(/×/g, '*').replace(/÷/g, '/').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/,/g, '.').replace(/−/g, '-');
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[\d.]/.test(c)) { let j = i; while (j < s.length && /[\d.e]/i.test(s[j]) && !(s[j].toLowerCase() === 'e' && !/[\d+-]/.test(s[j + 1] || ''))) j++; out.push({ n: Number(s.slice(i, j)) }); i = j; continue; }
    if (/[a-z]/i.test(c)) { let j = i; while (j < s.length && /[a-z0-9]/i.test(s[j])) j++; out.push({ id: s.slice(i, j).toLowerCase() }); i = j; continue; }
    if ('+-*/^()!%'.includes(c)) { out.push({ op: c }); i++; continue; }
    throw new Error(`?${c}`);
  }
  return out;
}
export function calc(src, deg = true) {
  const tk = tokenize(src); let p = 0;
  const peek = () => tk[p]; const take = () => tk[p++];
  const toRad = (x) => (deg ? x * Math.PI / 180 : x); const fromRad = (x) => (deg ? x * 180 / Math.PI : x);
  const F = { sin: (x) => Math.sin(toRad(x)), cos: (x) => Math.cos(toRad(x)), tan: (x) => Math.tan(toRad(x)), asin: (x) => fromRad(Math.asin(x)), acos: (x) => fromRad(Math.acos(x)), atan: (x) => fromRad(Math.atan(x)),
    sqrt: Math.sqrt, cbrt: Math.cbrt, ln: Math.log, log: Math.log10, lg: Math.log10, abs: Math.abs, exp: Math.exp, round: Math.round, floor: Math.floor, ceil: Math.ceil };
  const C = { pi: Math.PI, e: Math.E, ans: CALC.hist[0]?.r ?? 0 };
  const fact = (n) => { if (n < 0 || n > 170 || n % 1) throw new Error('n!'); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
  function primary() {
    const x = take();
    if (!x) throw new Error('…');
    if (x.n != null) return x.n;
    if (x.op === '(') { const v = expr(); if (take()?.op !== ')') throw new Error(')'); return v; }
    if (x.id) {
      if (F[x.id]) { const nx = peek(); const v = nx?.op === '(' ? (take(), (() => { const r = expr(); if (take()?.op !== ')') throw new Error(')'); return r; })()) : unary(); return F[x.id](v); }
      if (x.id in C) return C[x.id];
      throw new Error(x.id);
    }
    throw new Error(x.op);
  }
  function postfix() { let v = primary(); while (peek()?.op === '!' || peek()?.op === '%') { const o = take().op; v = o === '!' ? fact(v) : v / 100; } return v; }
  function unary() { if (peek()?.op === '-') { take(); return -unary(); } if (peek()?.op === '+') { take(); return unary(); } return power(); }
  function power() { const b = postfix(); if (peek()?.op === '^') { take(); return b ** unary(); } return b; }
  function term() {
    let v = unary();
    for (;;) {
      const x = peek();
      if (x?.op === '*' || x?.op === '/') { take(); const r = unary(); v = x.op === '*' ? v * r : v / r; } else if (x && (x.n != null || x.id || x.op === '(')) v *= unary(); else return v;
    }
  }
  function expr() { let v = term(); while (peek()?.op === '+' || peek()?.op === '-') { const o = take().op; const r = term(); v = o === '+' ? v + r : v - r; } return v; }
  const v = expr();
  if (p < tk.length) throw new Error('?');
  return v;
}
const nice = (v) => (Number.isFinite(v) ? (Math.abs(v) >= 1e12 || (Math.abs(v) < 1e-6 && v !== 0) ? v.toExponential(6) : String(+v.toPrecision(12))).replace('.', lang() === 'de' ? ',' : '.') : t('Error'));
function calculator() {
  openSheet(() => {
    let preview = '';
    try { preview = CALC.expr ? `= ${nice(calc(CALC.expr, CALC.deg))}` : ''; } catch { preview = ''; }
    const keys = ['sin', 'cos', 'tan', 'π', 'ln', 'log', '√', '^', '(', ')', '!', '%', '7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', ',', 'ans', '+'];
    return `${head('calculator', `<button class="seg-mini" data-act="calc-deg">${CALC.deg ? 'DEG' : 'RAD'}</button>`)}
      <div class="calc-screen"><input id="calc-in" value="${esc(CALC.expr)}" placeholder="0" inputmode="none" autocomplete="off"><div class="calc-prev" id="calc-prev">${esc(preview)}</div></div>
      <div class="calc-keys">${keys.map((k) => `<button class="${/^[\d,]$/.test(k) ? 'num' : /^[÷×−+]$/.test(k) ? 'op' : 'fn'}" data-act="calc-key" data-k="${esc(k)}">${esc(k)}</button>`).join('')}
        <button class="fn" data-act="calc-key" data-k="C">C</button><button class="fn" data-act="calc-key" data-k="⌫">⌫</button><button class="eq" data-act="calc-key" data-k="=">=</button></div>
      ${CALC.hist.length ? `<div class="section-title">${icon('history')}${esc(t('History'))}</div><div class="card">${CALC.hist.slice(0, 8).map((h) => `<button class="row" data-act="calc-key" data-k="ins:${esc(String(h.r))}"><span class="row-text"><small>${esc(h.e)}</small><b>= ${esc(nice(h.r))}</b></span></button>`).join('')}</div>` : ''}`;
  }, { full: true });
}
function calcKey(k) {
  const inp = $('#calc-in');
  if (inp) CALC.expr = inp.value;
  if (k === 'C') CALC.expr = '';
  else if (k === '⌫') CALC.expr = CALC.expr.slice(0, -1);
  else if (k === '=') {
    try { const r = calc(CALC.expr, CALC.deg); CALC.hist = [{ e: CALC.expr, r }, ...CALC.hist].slice(0, 30); wr('calcHist', CALC.hist); CALC.expr = String(+r.toPrecision(12)); } catch { toast(t('That doesn\'t work out'), 'err'); }
  } else if (k.startsWith('ins:')) CALC.expr += k.slice(4);
  else CALC.expr += ({ sin: 'sin(', cos: 'cos(', tan: 'tan(', ln: 'ln(', log: 'log(', '√': '√(' })[k] || k;
  rerenderSheet();
  setTimeout(() => { const i = $('#calc-in'); if (i && !matchMedia('(pointer: coarse)').matches) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 0);
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'calc-in') { CALC.expr = e.target.value; const p = $('#calc-prev'); if (p) { try { p.textContent = CALC.expr ? `= ${nice(calc(CALC.expr, CALC.deg))}` : ''; } catch { p.textContent = ''; } } }
});
document.addEventListener('keydown', (e) => { if (e.target.id === 'calc-in' && e.key === 'Enter') { e.preventDefault(); calcKey('='); } });

// ------------------------------------------------------------ unit converter
const UNITS = {
  length: ['Length', { m: 1, km: 1000, cm: 0.01, mm: 0.001, µm: 1e-6, nm: 1e-9, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254, sm: 1852, Lj: 9.4607e15, AE: 1.495979e11 }],
  mass: ['Mass', { kg: 1, g: 0.001, mg: 1e-6, t: 1000, lb: 0.45359237, oz: 0.0283495, u: 1.66054e-27 }],
  time: ['Time', { s: 1, ms: 0.001, min: 60, h: 3600, d: 86400, Woche: 604800, a: 31557600 }],
  area: ['Area', { 'm²': 1, 'km²': 1e6, 'cm²': 1e-4, 'mm²': 1e-6, ha: 1e4, a: 100, 'ft²': 0.092903 }],
  volume: ['Volume', { 'm³': 1, l: 0.001, ml: 1e-6, 'cm³': 1e-6, 'dm³': 0.001, gal: 0.00378541 }],
  speed: ['Speed', { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 0.514444, c: 299792458 }],
  energy: ['Energy', { J: 1, kJ: 1000, cal: 4.184, kcal: 4184, Wh: 3600, kWh: 3.6e6, eV: 1.602177e-19 }],
  pressure: ['Pressure', { Pa: 1, hPa: 100, kPa: 1000, bar: 1e5, atm: 101325, mmHg: 133.322, psi: 6894.76 }],
  power: ['Power', { W: 1, kW: 1000, MW: 1e6, PS: 735.499 }],
  data: ['Data', { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1048576, GiB: 1073741824, bit: 0.125 }],
  temp: ['Temperature', { '°C': 'c', '°F': 'f', K: 'k' }],
};
const CV = { cat: 'length', from: 'm', to: 'km', v: '1' };
function convert(v, cat, a, b) {
  if (cat === 'temp') {
    const toK = { '°C': (x) => x + 273.15, '°F': (x) => (x - 32) * 5 / 9 + 273.15, K: (x) => x }[a](v);
    return { '°C': (k) => k - 273.15, '°F': (k) => (k - 273.15) * 9 / 5 + 32, K: (k) => k }[b](toK);
  }
  const u = UNITS[cat][1];
  return v * u[a] / u[b];
}
function converter() {
  openSheet(() => {
    const u = Object.keys(UNITS[CV.cat][1]);
    if (!u.includes(CV.from)) CV.from = u[0];
    if (!u.includes(CV.to)) CV.to = u[1];
    let res = '';
    try { res = nice(convert(Number(String(CV.v).replace(',', '.')), CV.cat, CV.from, CV.to)); } catch { res = ''; }
    const sel = (id, val) => `<select id="${id}" class="cv-sel">${u.map((x) => `<option ${x === val ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`;
    return `${head('converter')}
      <div class="chips cv-cats">${Object.entries(UNITS).map(([k, [l]]) => `<button class="chip ${CV.cat === k ? 'on' : ''}" data-act="cv-cat" data-v="${k}">${esc(t(l))}</button>`).join('')}</div>
      <div class="card pad-card cv-card">
        <div class="cv-row"><input id="cv-v" inputmode="decimal" value="${esc(CV.v)}">${sel('cv-from', CV.from)}</div>
        <button class="cv-swap" data-act="cv-swap" aria-label="${esc(t('Swap'))}">${icon('arrow-up-down')}</button>
        <div class="cv-row"><output id="cv-out">${esc(res)}</output>${sel('cv-to', CV.to)}</div>
      </div>`;
  }, { full: true });
}
document.addEventListener('input', (e) => { if (e.target.id === 'cv-v') { CV.v = e.target.value; const o = $('#cv-out'); try { o.textContent = nice(convert(Number(CV.v.replace(',', '.')), CV.cat, CV.from, CV.to)); } catch { o.textContent = ''; } } });
document.addEventListener('change', (e) => { if (e.target.id === 'cv-from' || e.target.id === 'cv-to') { CV[e.target.id === 'cv-from' ? 'from' : 'to'] = e.target.value; rerenderSheet(); } });

// ------------------------------------------------------------ periodic table
const EL = 'H,Wasserstoff,Hydrogen,1.008,n|He,Helium,Helium,4.0026,g|Li,Lithium,Lithium,6.94,a|Be,Beryllium,Beryllium,9.0122,e|B,Bor,Boron,10.81,m|C,Kohlenstoff,Carbon,12.011,n|N,Stickstoff,Nitrogen,14.007,n|O,Sauerstoff,Oxygen,15.999,n|F,Fluor,Fluorine,18.998,h|Ne,Neon,Neon,20.180,g|Na,Natrium,Sodium,22.990,a|Mg,Magnesium,Magnesium,24.305,e|Al,Aluminium,Aluminium,26.982,p|Si,Silicium,Silicon,28.085,m|P,Phosphor,Phosphorus,30.974,n|S,Schwefel,Sulfur,32.06,n|Cl,Chlor,Chlorine,35.45,h|Ar,Argon,Argon,39.948,g|K,Kalium,Potassium,39.098,a|Ca,Calcium,Calcium,40.078,e|Sc,Scandium,Scandium,44.956,t|Ti,Titan,Titanium,47.867,t|V,Vanadium,Vanadium,50.942,t|Cr,Chrom,Chromium,51.996,t|Mn,Mangan,Manganese,54.938,t|Fe,Eisen,Iron,55.845,t|Co,Cobalt,Cobalt,58.933,t|Ni,Nickel,Nickel,58.693,t|Cu,Kupfer,Copper,63.546,t|Zn,Zink,Zinc,65.38,t|Ga,Gallium,Gallium,69.723,p|Ge,Germanium,Germanium,72.630,m|As,Arsen,Arsenic,74.922,m|Se,Selen,Selenium,78.971,n|Br,Brom,Bromine,79.904,h|Kr,Krypton,Krypton,83.798,g|Rb,Rubidium,Rubidium,85.468,a|Sr,Strontium,Strontium,87.62,e|Y,Yttrium,Yttrium,88.906,t|Zr,Zirconium,Zirconium,91.224,t|Nb,Niob,Niobium,92.906,t|Mo,Molybdän,Molybdenum,95.95,t|Tc,Technetium,Technetium,98,t|Ru,Ruthenium,Ruthenium,101.07,t|Rh,Rhodium,Rhodium,102.91,t|Pd,Palladium,Palladium,106.42,t|Ag,Silber,Silver,107.87,t|Cd,Cadmium,Cadmium,112.41,t|In,Indium,Indium,114.82,p|Sn,Zinn,Tin,118.71,p|Sb,Antimon,Antimony,121.76,m|Te,Tellur,Tellurium,127.60,m|I,Iod,Iodine,126.90,h|Xe,Xenon,Xenon,131.29,g|Cs,Caesium,Caesium,132.91,a|Ba,Barium,Barium,137.33,e|La,Lanthan,Lanthanum,138.91,l|Ce,Cer,Cerium,140.12,l|Pr,Praseodym,Praseodymium,140.91,l|Nd,Neodym,Neodymium,144.24,l|Pm,Promethium,Promethium,145,l|Sm,Samarium,Samarium,150.36,l|Eu,Europium,Europium,151.96,l|Gd,Gadolinium,Gadolinium,157.25,l|Tb,Terbium,Terbium,158.93,l|Dy,Dysprosium,Dysprosium,162.50,l|Ho,Holmium,Holmium,164.93,l|Er,Erbium,Erbium,167.26,l|Tm,Thulium,Thulium,168.93,l|Yb,Ytterbium,Ytterbium,173.05,l|Lu,Lutetium,Lutetium,174.97,l|Hf,Hafnium,Hafnium,178.49,t|Ta,Tantal,Tantalum,180.95,t|W,Wolfram,Tungsten,183.84,t|Re,Rhenium,Rhenium,186.21,t|Os,Osmium,Osmium,190.23,t|Ir,Iridium,Iridium,192.22,t|Pt,Platin,Platinum,195.08,t|Au,Gold,Gold,196.97,t|Hg,Quecksilber,Mercury,200.59,t|Tl,Thallium,Thallium,204.38,p|Pb,Blei,Lead,207.2,p|Bi,Bismut,Bismuth,208.98,p|Po,Polonium,Polonium,209,p|At,Astat,Astatine,210,h|Rn,Radon,Radon,222,g|Fr,Francium,Francium,223,a|Ra,Radium,Radium,226,e|Ac,Actinium,Actinium,227,c|Th,Thorium,Thorium,232.04,c|Pa,Protactinium,Protactinium,231.04,c|U,Uran,Uranium,238.03,c|Np,Neptunium,Neptunium,237,c|Pu,Plutonium,Plutonium,244,c|Am,Americium,Americium,243,c|Cm,Curium,Curium,247,c|Bk,Berkelium,Berkelium,247,c|Cf,Californium,Californium,251,c|Es,Einsteinium,Einsteinium,252,c|Fm,Fermium,Fermium,257,c|Md,Mendelevium,Mendelevium,258,c|No,Nobelium,Nobelium,259,c|Lr,Lawrencium,Lawrencium,266,c|Rf,Rutherfordium,Rutherfordium,267,t|Db,Dubnium,Dubnium,268,t|Sg,Seaborgium,Seaborgium,269,t|Bh,Bohrium,Bohrium,270,t|Hs,Hassium,Hassium,277,t|Mt,Meitnerium,Meitnerium,278,u|Ds,Darmstadtium,Darmstadtium,281,u|Rg,Roentgenium,Roentgenium,282,u|Cn,Copernicium,Copernicium,285,t|Nh,Nihonium,Nihonium,286,u|Fl,Flerovium,Flerovium,289,u|Mc,Moscovium,Moscovium,290,u|Lv,Livermorium,Livermorium,293,u|Ts,Tenness,Tennessine,294,u|Og,Oganesson,Oganesson,294,u'
  .split('|').map((x, i) => { const [sym, de, en, mass, cat] = x.split(','); return { z: i + 1, sym, de, en, mass, cat }; });
const CAT = { a: ['Alkali metals', '#ff8a65'], e: ['Alkaline earth metals', '#ffb74d'], t: ['Transition metals', '#f2c94c'], p: ['Other metals', '#81c784'], m: ['Semimetals', '#4db6ac'], n: ['Nonmetals', '#64b5f6'], h: ['Halogens', '#9575cd'], g: ['Noble gases', '#ba68c8'], l: ['Lanthanides', '#f06292'], c: ['Actinides', '#e57373'], u: ['Unknown', '#a1a1aa'] };
function pos(z) {
  if (z === 1) return [1, 1]; if (z === 2) return [18, 1];
  if (z <= 10) return [z <= 4 ? z - 2 : z + 8, 2];
  if (z <= 18) return [z <= 12 ? z - 10 : z, 3];
  if (z <= 36) return [z - 18, 4];
  if (z <= 54) return [z - 36, 5];
  if (z <= 56) return [z - 54, 6]; if (z <= 71) return [z - 54, 9]; if (z <= 86) return [z - 68, 6];
  if (z <= 88) return [z - 86, 7]; if (z <= 103) return [z - 86, 10]; return [z - 100, 7];
}
const PT = { q: '', sel: null };
function periodic() {
  openSheet(() => {
    const q = PT.q.toLowerCase();
    const hit = (e) => !q || e.sym.toLowerCase() === q || e.de.toLowerCase().includes(q) || e.en.toLowerCase().includes(q) || String(e.z) === q;
    const sel = PT.sel ? EL[PT.sel - 1] : null;
    return `${head('periodic')}
      <label class="search">${icon('search')}<input id="pt-q" placeholder="${esc(t('Element, symbol or number'))}" value="${esc(PT.q)}"></label>
      ${sel ? `<div class="pt-detail" style="--c:${CAT[sel.cat][1]}"><span class="pt-big"><small>${sel.z}</small><b>${esc(sel.sym)}</b><em>${esc(sel.mass)}</em></span><div><h3>${esc(lang() === 'de' ? sel.de : sel.en)}</h3><p>${esc(t(CAT[sel.cat][0]))}</p><p class="hint">${esc(t('Atomic number'))} ${sel.z} · ${esc(t('Atomic mass'))} ${esc(sel.mass)} u · ${esc(t('Period'))} ${pos(sel.z)[1] > 7 ? (sel.cat === 'l' ? 6 : 7) : pos(sel.z)[1]}</p>
        <button class="btn small ghost" data-act="app-ask" data-q="${esc(t('Explain the element {x} for school: properties, uses and typical reactions.', { x: sel.de }))}">${icon('sparkles')}${esc(t('Ask the AI'))}</button></div></div>` : ''}
      <div class="pt-scroll"><div class="pt-grid">${EL.map((e) => { const [x, y] = pos(e.z); return `<button class="pt-el ${hit(e) ? '' : 'dim'} ${PT.sel === e.z ? 'on' : ''}" style="grid-column:${x};grid-row:${y};--c:${CAT[e.cat][1]}" data-act="pt-el" data-z="${e.z}"><small>${e.z}</small><b>${esc(e.sym)}</b></button>`; }).join('')}<span class="pt-gap" style="grid-row:8"></span></div></div>
      <div class="pt-legend">${Object.values(CAT).map(([l, c]) => `<span style="--c:${c}"><i></i>${esc(t(l))}</span>`).join('')}</div>`;
  }, { full: true });
}
document.addEventListener('input', (e) => { if (e.target.id === 'pt-q') { PT.q = e.target.value; const y = document.querySelector('.sheet-body')?.scrollTop; rerenderSheet(); const i = $('#pt-q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } if (y != null) document.querySelector('.sheet-body').scrollTop = y; } });

// ------------------------------------------------------------ formula sheets
const FORMULAS = {
  Mathe: [
    ['Binomische Formeln', '(a+b)² = a² + 2ab + b²  ·  (a−b)² = a² − 2ab + b²  ·  (a+b)(a−b) = a² − b²'],
    ['p-q-Formel', 'x² + px + q = 0  ⇒  x₁,₂ = −p/2 ± √((p/2)² − q)'],
    ['Mitternachtsformel', 'ax² + bx + c = 0  ⇒  x₁,₂ = (−b ± √(b² − 4ac)) / 2a'],
    ['Satz des Pythagoras', 'a² + b² = c²  (c = Hypotenuse)'],
    ['Trigonometrie', 'sin α = G/H  ·  cos α = A/H  ·  tan α = G/A  ·  sin²α + cos²α = 1'],
    ['Sinus- & Kosinussatz', 'a/sin α = b/sin β = c/sin γ  ·  c² = a² + b² − 2ab·cos γ'],
    ['Kreis', 'U = 2πr  ·  A = πr²  ·  Bogen b = α/360°·2πr'],
    ['Körper', 'Würfel V = a³  ·  Quader V = abc  ·  Zylinder V = πr²h  ·  Kegel V = ⅓πr²h  ·  Kugel V = 4/3πr³, O = 4πr²'],
    ['Lineare Funktion', 'y = mx + b  ·  m = (y₂ − y₁)/(x₂ − x₁)'],
    ['Potenzen', 'aᵐ·aⁿ = aᵐ⁺ⁿ  ·  aᵐ/aⁿ = aᵐ⁻ⁿ  ·  (aᵐ)ⁿ = aᵐⁿ  ·  a⁻ⁿ = 1/aⁿ  ·  a^(1/n) = ⁿ√a'],
    ['Logarithmen', 'log(ab) = log a + log b  ·  log(a/b) = log a − log b  ·  log(aⁿ) = n·log a  ·  logₐ x = ln x / ln a'],
    ['Ableitungen', '(xⁿ)′ = n·xⁿ⁻¹  ·  (eˣ)′ = eˣ  ·  (ln x)′ = 1/x  ·  (sin x)′ = cos x  ·  (cos x)′ = −sin x'],
    ['Ableitungsregeln', 'Produkt (uv)′ = u′v + uv′  ·  Quotient (u/v)′ = (u′v − uv′)/v²  ·  Kette (f(g))′ = f′(g)·g′'],
    ['Integrale', '∫xⁿ dx = xⁿ⁺¹/(n+1) + C  ·  ∫eˣ dx = eˣ + C  ·  ∫1/x dx = ln|x| + C  ·  ∫ₐᵇ f = F(b) − F(a)'],
    ['Prozent & Zins', 'W = G·p/100  ·  Zinseszins Kₙ = K₀·(1 + p/100)ⁿ'],
    ['Wahrscheinlichkeit', 'P(A) = günstige/mögliche  ·  Binomial P(X=k) = (n über k)·pᵏ·(1−p)ⁿ⁻ᵏ  ·  E(X) = n·p'],
    ['Vektoren', '|a| = √(a₁² + a₂² + a₃²)  ·  a·b = a₁b₁ + a₂b₂ + a₃b₃  ·  cos φ = a·b / (|a||b|)'],
  ],
  Physik: [
    ['Geschwindigkeit', 'v = s/t  ·  gleichmäßig beschleunigt: s = ½at² + v₀t, v = at + v₀'],
    ['Kraft', 'F = m·a  ·  Gewichtskraft F_G = m·g (g ≈ 9,81 m/s²)'],
    ['Arbeit & Energie', 'W = F·s  ·  E_pot = m·g·h  ·  E_kin = ½mv²'],
    ['Leistung', 'P = W/t = E/t  ·  Wirkungsgrad η = P_nutz/P_zu'],
    ['Dichte & Druck', 'ρ = m/V  ·  p = F/A  ·  Schweredruck p = ρ·g·h'],
    ['Elektrizität', 'U = R·I  ·  P = U·I  ·  Reihe R = R₁+R₂  ·  Parallel 1/R = 1/R₁ + 1/R₂'],
    ['Ladung & Energie', 'Q = I·t  ·  W = U·I·t  ·  1 kWh = 3,6 MJ'],
    ['Wellen', 'c = λ·f  ·  f = 1/T  ·  Lichtgeschwindigkeit c ≈ 3·10⁸ m/s'],
    ['Impuls', 'p = m·v  ·  Impulserhaltung Σp vorher = Σp nachher'],
    ['Kreisbewegung', 'v = 2πr/T  ·  F_Z = m·v²/r  ·  ω = 2π/T'],
    ['Gravitation', 'F = G·m₁m₂/r²  ·  G = 6,674·10⁻¹¹ N·m²/kg²'],
    ['Wärme', 'Q = c·m·ΔT  ·  T(K) = ϑ(°C) + 273,15'],
    ['Optik', '1/f = 1/g + 1/b  ·  Brechung n₁·sin α = n₂·sin β'],
  ],
  Chemie: [
    ['Stoffmenge', 'n = m/M  ·  N = n·N_A (N_A = 6,022·10²³ /mol)'],
    ['Konzentration', 'c = n/V  ·  Massenanteil w = m(Stoff)/m(Lösung)'],
    ['Gase', 'p·V = n·R·T  ·  R = 8,314 J/(mol·K)  ·  V_m ≈ 22,4 l/mol (0 °C)'],
    ['pH-Wert', 'pH = −lg c(H₃O⁺)  ·  pH + pOH = 14 (25 °C)'],
    ['Reaktionsgeschwindigkeit', 'v = Δc/Δt'],
    ['Massenwirkungsgesetz', 'K = c(C)ᶜ·c(D)ᵈ / (c(A)ᵃ·c(B)ᵇ)'],
    ['Säuren & Basen', 'Säure: Protonendonator  ·  Base: Protonenakzeptor  ·  Neutralisation: H₃O⁺ + OH⁻ → 2 H₂O'],
    ['Redox', 'Oxidation: Elektronenabgabe  ·  Reduktion: Elektronenaufnahme'],
  ],
};
const FO = { tab: 'Mathe', q: '' };
function formulas() {
  openSheet(() => {
    const q = FO.q.toLowerCase();
    const list = q ? Object.entries(FORMULAS).flatMap(([k, l]) => l.map((x) => [...x, k])).filter((x) => x.join(' ').toLowerCase().includes(q)) : FORMULAS[FO.tab].map((x) => [...x, FO.tab]);
    return `${head('formulas')}
      <label class="search">${icon('search')}<input id="fo-q" placeholder="${esc(t('Search, e.g. Pythagoras'))}" value="${esc(FO.q)}"></label>
      ${q ? '' : `<div class="seg fo-seg">${Object.keys(FORMULAS).map((k) => `<button class="${FO.tab === k ? 'on' : ''}" data-act="fo-tab" data-v="${k}">${esc(t(k === 'Mathe' ? 'Maths' : k === 'Physik' ? 'Physics' : 'Chemistry'))}</button>`).join('')}</div>`}
      <div class="fo-list">${list.map(([n, f, k]) => `<div class="fo-card"><b>${esc(n)}</b>${q ? `<small>${esc(k)}</small>` : ''}<code>${esc(f).replace(/  ·  /g, '<br>')}</code><button class="link" data-act="app-ask" data-q="${esc(`${t('Explain this formula with an example')}: ${n}: ${f}`)}">${icon('sparkles', 'mini')}${esc(t('Explain'))}</button></div>`).join('') || emptyState('search', t('Nothing found'))}</div>`;
  }, { full: true });
}
document.addEventListener('input', (e) => { if (e.target.id === 'fo-q') { FO.q = e.target.value; rerenderSheet(); const i = $('#fo-q'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } });

// ------------------------------------------------------------ flashcards (Leitner boxes)
const decks = () => rd('decks', []);
const saveDecks = (d) => wr('decks', d);
const FC = { deck: null, i: 0, flip: false, queue: [] };
const DAYS = [0, 1, 3, 7, 16, 35];
const dueCards = (d) => d.cards.filter((c) => !c.due || c.due <= Date.now());
export const flashStats = () => { const all = decks(); return { decks: all.length, due: all.reduce((n, d) => n + dueCards(d).length, 0) }; };
function flashcards() { FC.deck = null; openSheet(flashHtml, { full: true }); }
function flashHtml() {
  const all = decks();
  const d = all.find((x) => x.id === FC.deck);
  if (!d) {
    return `${head('flashcards')}
      <div class="fc-actions"><button class="btn small" data-act="fc-new">${icon('plus')}${esc(t('New deck'))}</button><button class="btn small ghost" data-act="fc-ai">${icon('sparkles')}${esc(t('Make with AI'))}</button><button class="btn small ghost" data-act="fc-import">${icon('upload')}${esc(t('Import'))}</button></div>
      ${all.length ? `<div class="card">${all.map((x) => `<button class="row" data-act="fc-open" data-id="${x.id}"><span class="row-ic tint" style="--c:#f76b15">${icon('layers')}</span><span class="row-text"><b>${esc(x.name)}</b><small>${esc(t('{n} cards', { n: x.cards.length }))} · ${esc(t('{n} due', { n: dueCards(x).length }))}</small></span>${icon('chevron-right', 'row-chev')}</button>`).join('')}</div>`
      : emptyState('layers', t('No flashcards yet'), t('Make a deck yourself, let the AI make one, or import one from Quizlet or Anki.'))}`;
  }
  if (FC.queue.length) {
    const c = d.cards[FC.queue[0]];
    return `${head('flashcards', `<button class="icon-btn" data-act="fc-stop" aria-label="${esc(t('Close'))}">${icon('x')}</button>`)}
      <div class="fc-progress"><i style="width:${Math.round((1 - FC.queue.length / Math.max(1, FC.total)) * 100)}%"></i></div>
      <button class="fc-card ${FC.flip ? 'flip' : ''}" data-act="fc-flip"><span class="fc-front">${esc(c.q)}</span><span class="fc-back">${esc(c.a)}</span></button>
      <p class="hint center">${esc(FC.flip ? t('How well did you know it?') : t('Tap the card to see the answer'))}</p>
      ${FC.flip ? `<div class="fc-rate"><button class="again" data-act="fc-rate" data-v="0">${esc(t('Again'))}</button><button class="hard" data-act="fc-rate" data-v="1">${esc(t('Hard'))}</button><button class="good" data-act="fc-rate" data-v="2">${esc(t('Good'))}</button><button class="easy" data-act="fc-rate" data-v="3">${esc(t('Easy'))}</button></div>` : ''}`;
  }
  return `${head('flashcards', `<button class="icon-btn" data-act="fc-back" aria-label="${esc(t('Back'))}">${icon('chevron-left')}</button>`)}
    <h3 class="fc-title">${esc(d.name)}</h3><p class="hint">${esc(t('{n} cards', { n: d.cards.length }))} · ${esc(t('{n} due', { n: dueCards(d).length }))}</p>
    <div class="fc-actions"><button class="btn small" data-act="fc-study" ${d.cards.length ? '' : 'disabled'}>${icon('play')}${esc(dueCards(d).length ? t('Study {n} due', { n: dueCards(d).length }) : t('Study all'))}</button>
      <button class="btn small ghost" data-act="fc-add">${icon('plus')}${esc(t('Add card'))}</button><button class="btn small ghost" data-act="fc-export">${icon('download')}${esc(t('Export for Anki'))}</button>
      <button class="btn small ghost danger-text" data-act="fc-del">${icon('trash-2')}</button></div>
    <div class="card">${d.cards.map((c, i) => `<div class="row"><span class="row-text"><b>${esc(c.q)}</b><small>${esc(c.a)}</small></span><span class="fc-box">${'●'.repeat(c.box || 0)}${'○'.repeat(5 - (c.box || 0))}</span><button class="icon-btn" data-act="fc-card-del" data-i="${i}" aria-label="${esc(t('Delete'))}">${icon('x')}</button></div>`).join('') || `<div class="row"><small>${esc(t('No cards yet'))}</small></div>`}</div>`;
}
async function fcAction(act, d) {
  const all = decks();
  const deck = all.find((x) => x.id === FC.deck);
  if (act === 'fc-new') { const n = await uiPrompt(t('Name of the deck'), '', { placeholder: t('e.g. English vocabulary unit 3') }); if (!n) return; all.unshift({ id: `d${Date.now()}`, name: n, cards: [], t: Date.now() }); saveDecks(all); FC.deck = all[0].id; }
  if (act === 'fc-open') FC.deck = d.id;
  if (act === 'fc-back') FC.deck = null;
  if (act === 'fc-add' && deck) {
    const q = await uiPrompt(t('Front (question)'), ''); if (!q) return;
    const a = await uiPrompt(t('Back (answer)'), '', { multiline: true }); if (a == null) return;
    deck.cards.push({ q, a, box: 0, due: 0 }); saveDecks(all);
  }
  if (act === 'fc-card-del' && deck) { deck.cards.splice(Number(d.i), 1); saveDecks(all); }
  if (act === 'fc-del' && deck) { if (!await uiConfirm(t('Delete this deck?'), { danger: true, ok: t('Delete') })) return; saveDecks(all.filter((x) => x !== deck)); FC.deck = null; }
  if (act === 'fc-study' && deck) {
    const due = deck.cards.map((c, i) => [c, i]).filter(([c]) => !c.due || c.due <= Date.now()).map(([, i]) => i);
    FC.queue = (due.length ? due : deck.cards.map((_, i) => i)).sort(() => Math.random() - 0.5);
    FC.total = FC.queue.length; FC.flip = false;
  }
  if (act === 'fc-flip') FC.flip = !FC.flip;
  if (act === 'fc-stop') FC.queue = [];
  if (act === 'fc-rate' && deck) {
    const c = deck.cards[FC.queue[0]];
    const v = Number(d.v);
    c.box = v === 0 ? 0 : v === 1 ? Math.max(1, c.box || 0) : Math.min(5, (c.box || 0) + (v === 3 ? 2 : 1));
    c.due = v === 0 ? Date.now() : Date.now() + DAYS[c.box] * 864e5;
    saveDecks(all);
    const i = FC.queue.shift();
    if (v === 0) FC.queue.push(i);
    FC.flip = false;
    if (!FC.queue.length) toast(t('Done for now. Great job! 🎉'));
  }
  if (act === 'fc-export' && deck) {
    const csv = deck.cards.map((c) => `${c.q.replace(/[\t\n]/g, ' ')}\t${c.a.replace(/[\t\n]/g, ' ')}`).join('\n');
    const { addFileBlock, saveBlock } = await import('./rich.js');
    const id = addFileBlock(`${deck.name}.txt`, new TextEncoder().encode(csv), 'text/plain');
    saveBlock(id, false);
    toast(t('Saved. In Anki: File → Import, tab separated.'));
  }
  if (act === 'fc-import') {
    const txt = await uiPrompt(t('Paste cards: one per line, question and answer separated by a tab, ";" or " - " (Quizlet and Anki exports work)'), '', { multiline: true });
    if (!txt) return;
    const cards = txt.split('\n').map((l) => l.split(/\t|;| - /)).filter((p) => p.length >= 2 && p[0].trim()).map(([q, ...a]) => ({ q: q.trim(), a: a.join(' ').trim(), box: 0, due: 0 }));
    if (!cards.length) { toast(t('No cards found'), 'err'); return; }
    const name = await uiPrompt(t('Name of the deck'), t('Imported')); if (!name) return;
    all.unshift({ id: `d${Date.now()}`, name, cards, t: Date.now() }); saveDecks(all); FC.deck = all[0].id;
    toast(t('{n} cards imported', { n: cards.length }));
  }
  if (act === 'fc-ai') {
    const topic = await uiPrompt(t('What should the flashcards be about?'), '', { placeholder: t('e.g. English irregular verbs, Photosynthesis, French unit 4') });
    if (!topic) return;
    toast(t('The AI is making your flashcards…'));
    try {
      const { completeEx } = await import('./ai.js');
      const r = await completeEx({ json: true, feature: 'files', temperature: 0.4, messages: [{ role: 'user', text: `Make 15 flashcards for a school student about: ${topic}. Language: ${S.settings.lang === 'de' ? 'German (unless it is a language course)' : 'the student\'s language'}. Answer only with JSON: {"cards":[{"q":"...","a":"..."}]}` }] });
      const txt = String(r.text || r); const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
      const cards = (j.cards || []).map((c) => ({ q: c.q, a: c.a, box: 0, due: 0 }));
      all.unshift({ id: `d${Date.now()}`, name: topic, cards, t: Date.now() }); saveDecks(all); FC.deck = all[0].id;
      toast(t('{n} cards made', { n: cards.length }));
    } catch (e) { toast(t(e.message || 'The AI could not make cards'), 'err'); return; }
  }
  const b = document.querySelector('.sheet-body');
  if (b) b.innerHTML = flashHtml();
}

// ------------------------------------------------------------ whiteboard
const WB = { color: '#1f2937', size: 4, erase: false, strokes: [] };
function whiteboard() {
  openSheet(() => `${head('whiteboard', `<span class="wb-tools">${['#1f2937', '#e5484d', '#0090ff', '#30a46c', '#f59e0b', '#8e4ec6'].map((c) => `<button class="wb-col ${WB.color === c && !WB.erase ? 'on' : ''}" style="--c:${c}" data-act="wb-col" data-v="${c}"></button>`).join('')}
      <button class="icon-btn ${WB.erase ? 'on' : ''}" data-act="wb-erase" aria-label="${esc(t('Eraser'))}">${icon('eraser')}</button><button class="icon-btn" data-act="wb-undo" aria-label="${esc(t('Undo'))}">${icon('undo-2')}</button>
      <button class="icon-btn" data-act="wb-clear" aria-label="${esc(t('Clear the board'))}">${icon('trash-2')}</button><button class="icon-btn" data-act="wb-save" aria-label="${esc(t('Save'))}">${icon('download')}</button></span>`)}
    <canvas id="wb" class="wb-canvas"></canvas>`, { full: true });
  setTimeout(bindBoard, 300);
}
function drawAll(cv) {
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, cv.width, cv.height);
  for (const s of WB.strokes) {
    g.strokeStyle = s.c; g.lineWidth = s.w * devicePixelRatio; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); s.p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
  }
}
function bindBoard() {
  const cv = $('#wb');
  if (!cv || cv.dataset.bound) return;
  cv.dataset.bound = '1';
  const r = cv.getBoundingClientRect();
  cv.width = r.width * devicePixelRatio; cv.height = Math.max(300, window.innerHeight - r.top - 20) * devicePixelRatio;
  cv.style.height = `${cv.height / devicePixelRatio}px`;
  drawAll(cv);
  let cur = null;
  const pt = (e) => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * devicePixelRatio, (e.clientY - b.top) * devicePixelRatio]; };
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); cur = { c: WB.erase ? '#ffffff' : WB.color, w: WB.erase ? 24 : WB.size * (e.pressure > 0 && e.pointerType === 'pen' ? e.pressure * 2 : 1), p: [pt(e)] }; WB.strokes.push(cur); });
  cv.addEventListener('pointermove', (e) => { if (!cur) return; cur.p.push(pt(e)); const g = cv.getContext('2d'); const [a, b] = cur.p.slice(-2); g.strokeStyle = cur.c; g.lineWidth = cur.w * devicePixelRatio; g.lineCap = 'round'; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); });
  cv.addEventListener('pointerup', () => { cur = null; });
}
async function wbAction(act, d) {
  if (act === 'wb-col') { WB.color = d.v; WB.erase = false; }
  if (act === 'wb-erase') WB.erase = !WB.erase;
  if (act === 'wb-undo') WB.strokes.pop();
  if (act === 'wb-clear') { if (!WB.strokes.length || await uiConfirm(t('Clear the whiteboard?'), { danger: true })) WB.strokes = []; }
  if (act === 'wb-save') {
    const cv = $('#wb');
    const b64 = cv.toDataURL('image/png').split(',')[1];
    const { addFileBlock, saveBlock } = await import('./rich.js');
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    saveBlock(addFileBlock(`${t('Whiteboard')} ${fmt(new Date(), { day: 'numeric', month: 'short' })}.png`, bytes, 'image/png'), false);
    return;
  }
  document.querySelectorAll('.wb-col').forEach((b) => b.classList.toggle('on', b.dataset.v === WB.color && !WB.erase));
  document.querySelector('[data-act="wb-erase"]')?.classList.toggle('on', WB.erase);
  const cv = $('#wb'); if (cv) drawAll(cv);
}

// ------------------------------------------------------------ Wikipedia, dictionary, translator
const LK = { wiki: { q: '', res: null, page: null }, dict: { q: '', res: null }, tr: { q: '', from: 'de', to: 'en', res: '' } };
async function getJson(url) { const r = await fetch(url, { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }
function wikipedia() {
  openSheet(() => {
    const W = LK.wiki;
    return `${head('wikipedia')}
      <form class="search" id="wiki-f">${icon('search')}<input id="wiki-q" placeholder="${esc(t('Search Wikipedia'))}" value="${esc(W.q)}" enterkeyhint="search"></form>
      ${W.page ? `<article class="wiki-page">${W.page.thumbnail ? `<img src="${esc(W.page.thumbnail.source)}" alt="">` : ''}<h3>${esc(W.page.title)}</h3><p class="hint">${esc(W.page.description || '')}</p><p>${esc(W.page.extract || '')}</p>
        <div class="row-btns"><button class="btn small ghost" data-act="app-link" data-url="${esc(W.page.content_urls?.mobile?.page || '')}">${icon('external-link')}${esc(t('Read the whole article'))}</button>
        <button class="btn small ghost" data-act="app-ask" data-q="${esc(`${t('Explain this simply for school and quiz me afterwards')}: ${W.page.title}. ${W.page.extract || ''}`)}">${icon('sparkles')}${esc(t('Ask the AI'))}</button></div></article>`
      : W.res === 'loading' ? skeleton(3) : Array.isArray(W.res) ? `<div class="card">${W.res.map((p) => `<button class="row" data-act="wiki-open" data-k="${esc(p.key)}"><span class="row-text"><b>${esc(p.title)}</b><small>${esc(p.description || '')}</small></span></button>`).join('') || `<div class="row"><small>${esc(t('Nothing found'))}</small></div>`}</div>` : W.res instanceof Error ? offline() : ''}`;
  }, { full: true });
}
function dictionary() {
  openSheet(() => {
    const D = LK.dict;
    return `${head('dictionary')}
      <form class="search" id="dict-f">${icon('search')}<input id="dict-q" placeholder="${esc(t('Word (German or English)'))}" value="${esc(D.q)}" enterkeyhint="search"></form>
      ${D.res === 'loading' ? skeleton(3) : D.res instanceof Error ? `<p class="hint center">${esc(t('No entry found.'))}</p>` : D.res ? D.res.map(([lg, list]) => `<div class="section-title">${esc(lg)}</div><div class="card pad-card dict">${list.slice(0, 4).map((e) => `<p><em>${esc(e.partOfSpeech || '')}</em></p><ol>${(e.definitions || []).slice(0, 5).map((x) => `<li>${esc(x.definition.replace(/<[^>]+>/g, ''))}</li>`).join('')}</ol>`).join('')}</div>`).join('') : ''}`;
  }, { full: true });
}
const TLANGS = [['de', 'Deutsch'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['it', 'Italiano'], ['la', 'Latina'], ['tr', 'Türkçe'], ['pl', 'Polski'], ['ru', 'Русский'], ['uk', 'Українська'], ['ar', 'العربية'], ['nl', 'Nederlands']];
function translator() {
  openSheet(() => {
    const T = LK.tr;
    const sel = (id, v) => `<select id="${id}" class="cv-sel">${TLANGS.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return `${head('translator')}
      <div class="tr-langs">${sel('tr-from', T.from)}<button class="icon-btn" data-act="tr-swap" aria-label="${esc(t('Swap'))}">${icon('arrow-left-right')}</button>${sel('tr-to', T.to)}</div>
      <textarea id="tr-q" class="note" placeholder="${esc(t('Text to translate'))}">${esc(T.q)}</textarea>
      <button class="btn" data-act="tr-go">${icon('languages')}${esc(t('Translate'))}</button>
      ${T.res ? `<div class="card pad-card tr-out">${T.res === 'loading' ? skeleton(1) : esc(T.res)}</div>${T.res !== 'loading' ? `<button class="link center" data-act="app-link" data-url="https://www.deepl.com/translator#${T.from}/${T.to}/${encodeURIComponent(T.q)}">${esc(t('Compare with DeepL'))}</button>` : ''}` : ''}`;
  }, { full: true });
}
document.addEventListener('submit', async (e) => {
  if (e.target.id === 'wiki-f') {
    e.preventDefault();
    const W = LK.wiki; W.q = $('#wiki-q').value.trim(); W.page = null; if (!W.q) return;
    W.res = 'loading'; rerenderSheet();
    try { W.res = (await getJson(`https://${lang()}.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(W.q)}&limit=10`)).pages || []; } catch (err) { W.res = err; }
    rerenderSheet();
  }
  if (e.target.id === 'dict-f') {
    e.preventDefault();
    const D = LK.dict; D.q = $('#dict-q').value.trim(); if (!D.q) return;
    D.res = 'loading'; rerenderSheet();
    try {
      const j = await getJson(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(D.q)}`);
      const names = { de: 'Deutsch', en: 'English', fr: 'Français', es: 'Español', la: 'Latina', it: 'Italiano' };
      D.res = Object.entries(j).filter(([k]) => names[k]).map(([k, v]) => [names[k], v]);
      if (!D.res.length) throw new Error('none');
    } catch (err) { D.res = err; }
    rerenderSheet();
  }
});
async function trGo() {
  const T = LK.tr; T.q = $('#tr-q')?.value.trim() || ''; T.from = $('#tr-from')?.value || T.from; T.to = $('#tr-to')?.value || T.to;
  if (!T.q) return;
  T.res = 'loading'; rerenderSheet();
  try { const j = await getJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(T.q.slice(0, 480))}&langpair=${T.from}|${T.to}`); T.res = j.responseData?.translatedText || t('No translation found'); } catch { T.res = t('This app needs internet.'); }
  rerenderSheet();
}

// ------------------------------------------------------------ weather (Open-Meteo, no key needed)
const WCODE = (c) => (c === 0 ? ['sun', 'Clear'] : c <= 2 ? ['cloud-sun', 'Partly cloudy'] : c === 3 ? ['cloud', 'Cloudy'] : c <= 48 ? ['cloud-fog', 'Fog'] : c <= 57 ? ['cloud-drizzle', 'Drizzle'] : c <= 67 ? ['cloud-rain', 'Rain'] : c <= 77 ? ['cloud-snow', 'Snow'] : c <= 82 ? ['cloud-rain', 'Showers'] : c <= 86 ? ['cloud-snow', 'Snow showers'] : ['cloud-lightning', 'Thunderstorm']);
export { WCODE };
async function where() {
  if (S.settings.schoolLoc?.lat) return S.settings.schoolLoc;
  const c = rd('wxLoc', null); if (c) return c;
  try { const r = hasNative() ? await native.getLocation() : await new Promise((res, rej) => navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }), rej, { timeout: 8000 })); if (r?.lat) { wr('wxLoc', { lat: r.lat, lng: r.lng ?? r.lon }); return { lat: r.lat, lng: r.lng ?? r.lon }; } } catch { /* no permission */ }
  return { lat: 52.52, lng: 13.405, guess: true };
}
/** Weather for the widget and the app (cached for 30 minutes). */
export async function getWeather(force = false) {
  const c = rd('wx', null);
  if (!force && c && Date.now() - c.t < 30 * 60000) return c;
  const loc = await where();
  const j = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lng}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m&hourly=temperature_2m,weather_code,precipitation_probability&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=6`);
  const w = { t: Date.now(), loc, cur: j.current, hourly: j.hourly, daily: j.daily };
  wr('wx', w);
  return w;
}
async function weather() {
  openSheet(() => {
    const w = rd('wx', null);
    if (!w) return `${head('weather')}${skeleton(3)}`;
    const [ic, txt] = WCODE(w.cur.weather_code);
    const now = new Date().getHours();
    const hours = w.hourly.time.map((x, i) => [x, i]).filter(([x]) => { const d = new Date(x); return d >= new Date(Date.now() - 3600000) && d <= new Date(Date.now() + 14 * 3600000); });
    return `${head('weather')}
      <div class="wx-now"><span class="wx-ic">${icon(ic)}</span><div><b>${Math.round(w.cur.temperature_2m)}°</b><span>${esc(t(txt))}</span><small>${esc(t('Feels like {t}°', { t: Math.round(w.cur.apparent_temperature) }))} · ${esc(t('Wind {v} km/h', { v: Math.round(w.cur.wind_speed_10m) }))}</small></div></div>
      ${w.loc.guess ? `<p class="hint">${esc(t('Location unknown: set your school address (Menu → Directions to school) or allow location.'))}</p>` : ''}
      <div class="wx-hours">${hours.map(([x, i]) => `<span><small>${new Date(x).getHours() === now ? esc(t('Now')) : `${new Date(x).getHours()}:00`}</small>${icon(WCODE(w.hourly.weather_code[i])[0])}<b>${Math.round(w.hourly.temperature_2m[i])}°</b><em>${w.hourly.precipitation_probability[i] ? `${w.hourly.precipitation_probability[i]}%` : ''}</em></span>`).join('')}</div>
      <div class="card">${w.daily.time.map((x, i) => `<div class="row wx-day"><span class="row-text"><b>${esc(i === 0 ? t('Today') : fmt(new Date(x), { weekday: 'long' }))}</b></span>${icon(WCODE(w.daily.weather_code[i])[0])}<em>${w.daily.precipitation_probability_max[i] ? `${w.daily.precipitation_probability_max[i]}%` : ''}</em><span class="wx-range">${Math.round(w.daily.temperature_2m_min[i])}° / <b>${Math.round(w.daily.temperature_2m_max[i])}°</b></span></div>`).join('')}</div>
      <p class="hint center">Open-Meteo.com</p>`;
  }, { full: true });
  try { await getWeather(); rerenderSheet(); } catch { const b = document.querySelector('.sheet-body'); if (b && !rd('wx', null)) b.innerHTML = head('weather') + offline(); }
}

// ------------------------------------------------------------ PhET simulations (University of Colorado, free)
const PHET = [
  ['circuit-construction-kit-dc', 'Stromkreis-Baukasten', 'Physik', 'zap'], ['ohms-law', 'Ohmsches Gesetz', 'Physik', 'zap'], ['projectile-motion', 'Schiefer Wurf', 'Physik', 'target'],
  ['forces-and-motion-basics', 'Kräfte und Bewegung', 'Physik', 'move-right'], ['energy-skate-park-basics', 'Energie im Skatepark', 'Physik', 'activity'], ['gravity-and-orbits', 'Gravitation und Umlaufbahnen', 'Physik', 'orbit'],
  ['wave-on-a-string', 'Welle auf einem Seil', 'Physik', 'audio-waveform'], ['bending-light', 'Lichtbrechung', 'Physik', 'sun'], ['density', 'Dichte', 'Physik', 'box'], ['pendulum-lab', 'Pendel', 'Physik', 'clock'],
  ['build-an-atom', 'Baue ein Atom', 'Chemie', 'atom'], ['molecule-shapes', 'Molekülformen', 'Chemie', 'hexagon'], ['ph-scale', 'pH-Skala', 'Chemie', 'droplets'], ['balancing-chemical-equations', 'Reaktionsgleichungen ausgleichen', 'Chemie', 'scale'],
  ['states-of-matter-basics', 'Aggregatzustände', 'Chemie', 'thermometer'], ['concentration', 'Konzentration', 'Chemie', 'flask-conical'],
  ['graphing-quadratics', 'Quadratische Funktionen', 'Mathe', 'chart-line'], ['graphing-lines', 'Geraden zeichnen', 'Mathe', 'chart-line'], ['fractions-intro', 'Brüche', 'Mathe', 'pie-chart'], ['area-model-algebra', 'Flächenmodell Algebra', 'Mathe', 'grid-2x2'],
];
const PH = { open: null };
function phet() {
  PH.open = null;
  openSheet(() => (PH.open ? `${head('phet', `<button class="icon-btn" data-act="phet-back" aria-label="${esc(t('Back'))}">${icon('chevron-left')}</button>`)}
      <iframe class="phet-frame" src="https://phet.colorado.edu/sims/html/${PH.open}/latest/${PH.open}_all.html?locale=${lang()}" allowfullscreen></iframe>`
    : `${head('phet')}<p class="hint">${esc(t('Interactive experiments from the University of Colorado. Free, in your language.'))}</p>
      ${['Physik', 'Chemie', 'Mathe'].map((k) => `<div class="section-title">${esc(t(k === 'Physik' ? 'Physics' : k === 'Chemie' ? 'Chemistry' : 'Maths'))}</div><div class="phet-grid">${PHET.filter((x) => x[2] === k).map(([id, n, , ic]) => `<button data-act="phet-open" data-id="${id}"><img src="https://phet.colorado.edu/sims/html/${id}/latest/${id}-128.png" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph-ic',innerHTML:''}))"><b>${esc(n)}</b></button>`).join('')}</div>`).join('')}`), { full: true });
}

// ------------------------------------------------------------ clicks
export function appsAction(act, d, el) {
  const A = {
    'app-open': () => { closeSheet(true); setTimeout(() => openApp(d.id), 120); },
    'app-link': () => { if (d.url) native.openUrl(d.url); },
    'app-ask': async () => { closeSheet(true); const A2 = await import('./assist.js'); A2.newChat({ title: d.q.slice(0, 50) }); setTimeout(() => A2.sendAI(d.q), 350); },
    'gg-app': () => { GG.app = d.v; rerenderSheet(); setTimeout(loadGgb, 50); },
    'calc-key': () => calcKey(d.k), 'calc-deg': () => { CALC.deg = !CALC.deg; rerenderSheet(); },
    'cv-cat': () => { CV.cat = d.v; rerenderSheet(); }, 'cv-swap': () => { [CV.from, CV.to] = [CV.to, CV.from]; rerenderSheet(); },
    'pt-el': () => { PT.sel = PT.sel === Number(d.z) ? null : Number(d.z); rerenderSheet(); },
    'fo-tab': () => { FO.tab = d.v; rerenderSheet(); },
    'wiki-open': async () => { try { LK.wiki.page = await getJson(`https://${lang()}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(d.k)}`); } catch (e) { toast(t('This app needs internet.'), 'err'); } rerenderSheet(); },
    'tr-go': trGo, 'tr-swap': () => { const T = LK.tr; [T.from, T.to] = [$('#tr-to').value, $('#tr-from').value]; T.q = $('#tr-q').value; rerenderSheet(); },
    'phet-open': () => { PH.open = d.id; rerenderSheet(); }, 'phet-back': () => { PH.open = null; rerenderSheet(); },
  };
  if (A[act]) { Promise.resolve(A[act]()).catch((e) => toast(t(e.message), 'err')); return true; }
  if (act.startsWith('fc-')) { fcAction(act, d).catch((e) => toast(t(e.message), 'err')); return true; }
  if (act.startsWith('wb-')) { wbAction(act, d).catch((e) => toast(t(e.message), 'err')); return true; }
  void el;
  return false;
}
