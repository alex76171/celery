// Setup after the first login: AI key, then IServ (with automatic server detection).
import { S, t, $, esc, icon, store, openSheet, closeSheet, rerenderSheet, toast, dd, formSelect, toggle, stagger, openMenu, FONTS, STYLES, MODES } from './core.js';
import { TAB_DEFS } from './assist.js';
import { PROVIDERS, listModels, catalog, priceOf, complete, linkedAIs, aiFor, aiConfig } from './ai.js';
import { native, hasNative } from './native.js';
import { IServ, normalizeIServHost, normalizeIServUser } from './iserv.js';
import { render } from './app.js';
import { refreshHub } from './iserv-ui.js';

const UA = { 'User-Agent': 'Lessn-School-App/2.2 (Android)', Accept: 'application/json' };
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// ---------------------------------------------------------------- location helpers (OpenStreetMap)
export async function cityFromLocation() {
  const loc = await native.getLocation();
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&lat=${loc.lat}&lon=${loc.lng}&accept-language=de`, { headers: UA });
  const j = await r.json();
  const a = j.address || {};
  return a.city || a.town || a.village || a.municipality || a.county || '';
}

/** Tries to find the IServ server of a school: website from OpenStreetMap, then checks for /iserv. */
export async function detectIServ(school) {
  const name = school?.name || S.account?.schoolName || '';
  const addr = school?.address || S.account?.schoolAddress || '';
  const city = (addr.split(',')[0] || '').trim();
  const candidates = new Set();
  try {
    const q = encodeURIComponent([name, city].filter(Boolean).join(', '));
    const r = await withTimeout(fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&extratags=1&limit=6&q=${q}`, { headers: UA }), 8000);
    for (const p of await r.json()) {
      const tags = p.extratags || {};
      for (const k of ['website', 'contact:website', 'url', 'operator:website']) {
        if (!tags[k]) continue;
        try {
          const host = new URL(/^https?:/.test(tags[k]) ? tags[k] : `https://${tags[k]}`).hostname.replace(/^www\./, '');
          candidates.add(host);
          candidates.add(`iserv.${host}`);
        } catch { /* ignore */ }
      }
    }
  } catch { /* no website found */ }
  for (const host of candidates) {
    try {
      const res = await withTimeout(fetch(`https://${host}/iserv/auth/login`, { headers: { Accept: 'text/html' } }), 7000);
      const html = await res.text();
      if (/iserv/i.test(html) && /_username|_password/.test(html)) return host;
    } catch { /* try next */ }
  }
  return null;
}

// ---------------------------------------------------------------- AI setup sheet
const AIS = { provider: 'gemini', models: null, loading: false, error: '', testing: false, picked: '', mode: '' };

function aiForm() {
  const p = PROVIDERS[AIS.provider];
  const cur = AIS.picked || (S.settings.aiModels || {})[AIS.provider] || (AIS.provider === 'gemini' && S.settings.aiModel) || p.model;
  const list = AIS.models || catalog(AIS.provider);
  if (cur && !list.some((m) => m.id === cur)) list.unshift({ id: cur, name: '', price: priceOf(AIS.provider, cur, null, S.settings.aiBaseUrl) });
  const selected = list.find((m) => m.id === cur) || list[0];
  return `<div class="setup">
    <div class="setup-orb">${icon('sparkles')}</div>
    <h2>${esc(t('Meet your AI helper'))}</h2>
    <p>${esc(t('It explains homework, answers questions about photos, summarizes recorded lessons and makes study plans for your exams.'))}</p>
    <div class="card">
      ${dd(t('AI provider'), 'ai-provider', Object.entries(PROVIDERS).filter(([id]) => id !== 'pc' || AIS.provider === 'pc').map(([id, x]) => [id, x.name]), AIS.provider, { act: 'ai-provider', ic: 'sparkles' })}
    </div>
    ${!AIS.mode && !linkedAIs().length ? `<button class="free-ai" data-act="ai-free-now"><span class="fa-ic">${icon('gift')}</span><span><b>${esc(t('Start for free, no key'))}</b><small>${esc(t('Works right away. You can add other AIs any time.'))}</small></span>${icon('chevron-right', 'row-chev')}</button>
      <div class="or-line"><span>${esc(t('or choose an AI'))}</span></div>` : ''}
    ${p.oauth ? `<button class="btn signin-btn" data-act="ai-oauth">${icon('log-in')}${esc(t('Sign in with OpenRouter'))}</button><p class="hint center">${esc(t('No key to copy: sign in or create a free account. Free models cost nothing.'))}</p>` : ''}
    ${p.noKey ? `<div class="notice ok">${icon('circle-check')}<span>${esc(t('Free and no account needed. Answers can be slower and less private than with your own key.'))}</span></div>` : ''}
    ${p.keyUrl && !p.noKey ? `<button class="btn small ghost" data-act="ai-getkey">${icon('external-link')}${esc(p.oauth ? t('Or paste a key') : t('Get a key'))} · ${esc(new URL(p.keyUrl).hostname)}</button>` : ''}
    ${AIS.provider === 'custom' ? `<label class="lbl">${esc(t('Server address'))}</label>
      <label class="input">${icon('server')}<input id="setup-base" placeholder="https://api.example.com/v1" value="${esc(S.settings.aiBaseUrl || '')}" autocapitalize="off" autocorrect="off"></label>` : ''}
    ${p.noKey ? `<input id="setup-key" type="hidden" value="">` : AIS.provider === 'pc' ? `<input id="setup-key" type="hidden" value="${esc(store.aiKey('pc'))}"><p class="hint">${icon('monitor', 'mini')} ${esc(t('Runs on your paired PC. Free and private.'))}</p>` : `<label class="lbl">${esc(t('API key'))}</label>
    <label class="input">${icon('key-round')}<input id="setup-key" type="password" placeholder="${esc(p.placeholder)}" value="${esc(store.aiKey(AIS.provider))}" autocomplete="off"></label>`}
    <label class="lbl">${esc(t('Model'))}</label>
    <div class="model-row">
      ${list.length ? formSelect('setup-model', list.map(modelOption), selected?.id || '')
        : `<label class="input">${icon('cpu')}<input id="setup-model" value="${esc(cur)}" placeholder="${esc(p.model || 'model-name')}" autocapitalize="off" autocorrect="off"></label>`}
      <button class="icon-btn" data-act="ai-load-models" aria-label="${esc(t('Load models'))}">${icon(AIS.loading ? 'refresh-cw' : 'list', AIS.loading ? 'spin-ic' : '')}</button>
    </div>
    <div class="model-price" id="setup-price">${priceLine(selected)}</div>
    <p class="hint">${icon('info', 'mini')} ${esc(AIS.models ? t('These are all models your key can use. Prices are per 1M tokens (input / output) and can change.') : t('Tap the list button after entering your key to see every model your account can use.'))}${p.priceUrl ? ` <button class="link" data-act="ai-prices">${esc(t('Price list'))}</button>` : ''}</p>
    ${PROVIDERS[AIS.provider].audio ? '' : `<p class="hint">${icon('info', 'mini')} ${esc(t('This provider cannot listen to lesson recordings. For summaries, also add a Gemini, OpenAI or Mistral key.'))}</p>`}
    ${AIS.error ? `<div class="err shake">${icon('circle-alert')}<span>${esc(AIS.error)}</span></div>` : ''}
    <button class="btn" data-act="setup-ai-save" ${AIS.testing ? 'disabled' : ''}>${AIS.testing ? `${icon('refresh-cw', 'spin-ic')}${esc(t('Testing…'))}` : esc(t('Save'))}</button>
    <button class="link center" data-act="setup-ai-skip">${esc(t('Skip for now'))}</button>
  </div>`;
}
/** Dropdown entry for a model: [id, label, price line, tag] */
function modelOption(m) {
  const pr = m.price;
  return [m.id, m.name && m.name !== m.id ? m.name : m.id, priceSub(pr, true), priceTag(pr)];
}
function priceSub(pr, short = false) {
  if (!pr) return t('Price unknown');
  if (pr.kind === 'free') return t('No cost');
  if (pr.kind === 'local') return t('Runs on your own server');
  if (pr.kind === 'auto') return t('Costs what the chosen model costs');
  return `${pr.label} ${t('per 1M tokens')}${pr.kind === 'tier' && !short ? ` · ${t('after the free limit')}` : ''}`;
}
function priceTag(pr) {
  if (!pr) return null;
  if (pr.kind === 'free' || pr.kind === 'local') return { text: t('Free'), cls: 'free' };
  if (pr.kind === 'tier') return { text: t('Free tier'), cls: 'tier' };
  if (pr.kind === 'auto') return { text: t('Varies') };
  return null; // paid: the price line says it
}
function priceLine(m) {
  if (!m) return '';
  const pr = m.price; const tag = priceTag(pr);
  const per = pr?.perAnswer ? ` · ${t('about {price} per answer', { price: pr.perAnswer })}` : '';
  return `${tag ? `<em class="pi-tag ${tag.cls || ''}">${esc(tag.text)}</em>` : icon('coins')}<span>${esc(priceSub(pr) + per)}</span>`;
}
/** Updates the price line when another model is picked. */
export function aiModelPicked(id) {
  AIS.picked = id;
  const m = (AIS.models || catalog(AIS.provider)).find((x) => x.id === id) || { id, price: priceOf(AIS.provider, id, null, $('#setup-base')?.value) };
  const el = $('#setup-price'); if (el) el.innerHTML = priceLine(m);
}
export function openPricePage() { const p = PROVIDERS[AIS.provider]; if (p.priceUrl) native.openUrl(p.priceUrl); }

function keepAi(fn) {
  const v = { k: $('#setup-key')?.value, b: $('#setup-base')?.value, m: $('#setup-model')?.value };
  fn();
  if (v.k !== undefined && $('#setup-key')) $('#setup-key').value = v.k;
  if (v.b !== undefined && $('#setup-base')) $('#setup-base').value = v.b;
  if (v.m && $('#setup-model')?.type !== 'hidden') $('#setup-model').value = v.m;
}

export function openAISetup(next, { add = false, provider = '' } = {}) {
  const linked = new Set(linkedAIs().map((c) => c.provider));
  const first = add ? Object.keys(PROVIDERS).find((id) => !linked.has(id)) || 'custom' : provider || S.settings.aiProvider || 'gemini';
  Object.assign(AIS, { provider: first, models: null, loading: false, error: '', testing: false, picked: '', mode: add ? 'add' : provider ? 'edit' : '' });
  openSheet(aiForm, { full: true, onClose: () => { const n = next; next = null; n?.(); } });
  if (store.aiKey(AIS.provider)) loadAiModels(true);
}
export function setAiProvider(id) {
  Object.assign(AIS, { provider: id, models: null, error: '', loading: false, picked: '' });
  rerenderSheet();
  if (store.aiKey(id)) loadAiModels(true);
}
export function openKeyPage() { const p = PROVIDERS[AIS.provider]; if (p.keyUrl) native.openUrl(p.keyUrl); }

export async function loadAiModels(quiet = false) {
  const key = $('#setup-key')?.value.trim();
  const base = $('#setup-base')?.value.trim() || S.settings.aiBaseUrl || '';
  if (!key) { if (!quiet) { AIS.error = t('Add an AI key first.'); keepAi(rerenderSheet); } return; }
  if (AIS.loading) return;
  const prov = AIS.provider;
  AIS.loading = true; AIS.error = ''; keepAi(rerenderSheet);
  try {
    const r = await listModels(prov, key, base);
    if (prov !== AIS.provider) return;
    AIS.models = r.models;
    const picked = $('#setup-model')?.value;
    const keep = [picked, (S.settings.aiModels || {})[prov]].find((m) => m && r.ids.includes(m));
    S.settings.aiModels = { ...(S.settings.aiModels || {}), [prov]: keep || r.best };
  } catch (e) { if (prov !== AIS.provider) return; if (!quiet) AIS.error = e.message; }
  AIS.loading = false;
  keepAi(rerenderSheet);
}

export async function saveAISetup() {
  const key = $('#setup-key')?.value.trim();
  const base = ($('#setup-base')?.value || '').trim().replace(/\/+$/, '');
  const model = ($('#setup-model')?.value || '').trim();
  const prov = AIS.provider;
  if (!key && !PROVIDERS[prov].noKey) { closeSheet(); return; }
  const config = { provider: prov, p: PROVIDERS[prov], key, model: model || PROVIDERS[prov].model, base: prov === 'custom' ? base : prov === 'pc' ? aiConfig('pc').base : PROVIDERS[prov].base };
  if (!config.model || (prov === 'custom' && !base)) { AIS.error = t('Fill in the server address and model.'); keepAi(rerenderSheet); return; }
  AIS.testing = true; AIS.error = ''; keepAi(rerenderSheet);
  try {
    await complete({ config, messages: [{ role: 'user', text: 'Reply with the single word OK.' }] });
  } catch (e) {
    AIS.testing = false; AIS.error = e.message; keepAi(rerenderSheet);
    return;
  }
  AIS.testing = false;
  if (PROVIDERS[prov].noKey) S.settings[`aiOn_${prov}`] = true; else store.setAiKey(key, prov);
  const defLinked = linkedAIs().some((c) => c.provider === S.settings.aiProvider && c.provider !== prov);
  if (!AIS.mode || !defLinked) S.settings.aiProvider = prov;
  S.settings.aiModels = { ...(S.settings.aiModels || {}), [prov]: config.model };
  if (prov === 'custom') S.settings.aiBaseUrl = base;
  store.saveSettings(S.settings);
  toast(t('AI connected: {name}', { name: PROVIDERS[prov].name }));
  if (S.view === 'ai-settings') S.anim = 'fade';
  closeSheet();
  render();
}

// ---------------------------------------------------------------- IServ setup sheet
const IS = { state: 'idle', host: '', error: '' };
export function openIServSetup(next) {
  IS.state = 'detecting'; IS.host = store.iserv()?.host || ''; IS.error = '';
  const build = () => `<div class="setup">
    <div class="setup-orb is">${icon('school')}</div>
    <h2>${esc(t('Connect IServ'))}</h2>
    <p>${esc(t('See messages, mail, files and tasks from IServ in Lessn, and get notified about new ones.'))}</p>
    ${IS.state === 'detecting' ? `<div class="processing">${icon('search', 'spin-slow')}<span>${esc(t("Looking for your school's IServ…"))}</span></div>`
      : IS.host && IS.state === 'found' ? `<div class="notice">${icon('circle-check')}<span>${esc(t('Found it:'))} <b>${esc(IS.host)}</b></span></div>`
        : `<div class="notice warn">${icon('info')}<span>${esc(t("Couldn't find it automatically. Enter your IServ address."))}</span></div>`}
    <label class="lbl">${esc(t('IServ address'))}</label>
    <label class="input">${icon('globe')}<input id="su-host" value="${esc(IS.host)}" placeholder="${esc(t('e.g. myschool.de'))}" autocapitalize="off" autocorrect="off"></label>
    <label class="lbl">${esc(t('Username'))}</label>
    <label class="input">${icon('user')}<input id="su-user" value="${esc(store.iserv()?.username || guessUser())}" placeholder="vorname.nachname" autocapitalize="off" autocorrect="off"></label>
    <label class="lbl">${esc(t('Password'))}</label>
    <label class="input">${icon('lock')}<input id="su-pass" type="password" placeholder="${esc(t('Leave empty to use your WebUntis password'))}"></label>
    ${IS.error ? `<div class="err shake">${icon('circle-alert')}<span>${esc(t(IS.error))}</span></div>` : ''}
    <button class="btn" data-act="setup-iserv-save" ${IS.state === 'connecting' ? 'disabled' : ''}>${IS.state === 'connecting' ? `${icon('refresh-cw', 'spin-ic')}${esc(t('Connecting…'))}` : esc(t('Connect'))}</button>
    <button class="link center" data-act="setup-iserv-skip">${esc(t('Skip for now'))}</button>
  </div>`;
  openSheet(build, { full: true, onClose: () => { const n = next; next = null; n?.(); } });
  if (IS.host) { IS.state = 'found'; rerenderSheet(); return; }
  detectIServ().then((host) => { IS.host = host || ''; IS.state = host ? 'found' : 'manual'; keepInputs(rerenderSheet); }, () => { IS.state = 'manual'; keepInputs(rerenderSheet); });
}
function keepInputs(fn) {
  const v = { u: $('#su-user')?.value, p: $('#su-pass')?.value, h: $('#su-host')?.value };
  fn();
  if (v.u) $('#su-user').value = v.u;
  if (v.p) $('#su-pass').value = v.p;
  if (v.h && !IS.host) $('#su-host').value = v.h;
}
const guessUser = () => {
  const u = S.account?.username || '';
  return u.includes('.') ? u.toLowerCase() : u;
};

export async function saveIServSetup() {
  const host = normalizeIServHost($('#su-host').value);
  const username = normalizeIServUser($('#su-user').value);
  const password = $('#su-pass').value || S.account.password;
  if (!host || !username) { IS.error = 'Fill in the IServ address and username'; keepInputs(rerenderSheet); return; }
  IS.state = 'connecting'; IS.error = ''; IS.host = host;
  keepInputs(rerenderSheet);
  try {
    const c = new IServ({ host, username, password });
    await c.login();
    store.setIServ({ host, username, password });
    S.iserv = c;
    if (S.settings.iservNotify && hasNative()) {
      await native.request(['notifications']).catch(() => {});
      native.iservBackground({ enabled: true, host, username, password, chats: true });
    }
    toast(t('IServ connected'));
    closeSheet();
    refreshHub();
    render();
  } catch (e) {
    IS.state = 'manual';
    IS.error = !$('#su-pass').value && e.code === 'auth' ? `${t(e.message)} ${t('You left the password empty, so your WebUntis password was used. Enter your IServ password.')}` : e.message;
    keepInputs(rerenderSheet);
  }
}

/** Runs the setup once after the first login: the wizard, then the AI helper, IServ and the final page. */
export function maybeRunSetup() {
  if (S.settings.onboarded) return;
  S.settings.onboarded = true;
  store.saveSettings(S.settings);
  setTimeout(() => openWizard(() => setTimeout(() => openAISetup(() => setTimeout(() => { if (!store.iserv()) openIServSetup(() => setTimeout(finalStep, 350)); else finalStep(); }, 350)), 350)), 900);
}

// ---------------------------------------------------------------- setup wizard: welcome, account, look, tabs, widgets, notifications
const WZ = { step: 0, next: null, acc: { mode: 'signup', busy: false, error: '', user: '' } };
const QUICK_THEMES = [['auto', 'Auto', '#f4f5f8', '#15161e'], ['material-light', 'Material', '#f6f7fa', '#6d4aff'], ['material-dark', 'Material Dark', '#0f1015', '#9d86ff'], ['glass-light', 'Liquid Glass', '#e9eefc', '#7aa2ff'], ['glass-dark', 'Glass Dark', '#141726', '#8ea6ff'],
  ['oneui-light', 'One UI', '#f4f4f6', '#3e91ff'], ['ios-light', 'iOS', '#f2f2f7', '#007aff'], ['windows-light', 'Windows 11', '#f3f3f3', '#0067c0'], ['windows-dark', 'Windows Dark', '#202020', '#4cc2ff'], ['amoled', 'Black', '#000', '#6d4aff'], ['sunset', 'Sunset', '#fff4ec', '#f97316'],
  ['ocean', 'Ocean', '#06182a', '#38bdf8'], ['forest', 'Forest', '#0f1a14', '#4ade80'], ['mocha', 'Mocha', '#1e1e2e', '#cba6f7'], ['nord', 'Nord', '#2e3440', '#88c0d0'], ['lavender', 'Lavender', '#f5f2ff', '#8e4ec6'], ['neon', 'Neon', '#0b0614', '#e879f9']];
const ACCENTS = ['#6d4aff', '#ff3d7f', '#4f6bff', '#0090ff', '#12a594', '#30a46c', '#f59e0b', '#f76b15', '#e5484d', '#8e4ec6'];
/** The steps this device shows (no account step when the Lessn server is not reachable). */
async function srvMod() { return import('./srv.js'); }
let SRV = null;
const steps = () => ['welcome', ...(SRV && SRV.srvOn() && SRV.has('accounts') ? ['account'] : []), 'look', 'tabs', 'widgets', 'notify'];
export async function openWizard(next) {
  SRV = await srvMod().catch(() => null);
  try { await SRV?.checkServer?.(true); } catch { /* offline */ }
  WZ.step = 0; WZ.next = next;
  openSheet(wizardHtml, { full: true, onClose: () => { const n = WZ.next; WZ.next = null; n?.(); } });
}
const firstName = () => { try { return (SRV?.account()?.me?.name || S.account?.displayName || '').split(/\s+/)[0]; } catch { return ''; } };
function wizardHtml() {
  const s = S.settings;
  const list = steps();
  const id = list[Math.min(WZ.step, list.length - 1)];
  const last = WZ.step >= list.length - 1;
  const bar = `<div class="wz-progress"><i style="width:${Math.round(((WZ.step + 1) / list.length) * 100)}%"></i></div><div class="wz-count">${esc(t('Step {a} of {b}', { a: WZ.step + 1, b: list.length }))}</div>`;
  const nav = (nextLabel = last ? t('Continue') : t('Next'), skip = true) => `<div class="wz-nav">${WZ.step > 0 ? `<button class="link" data-act="wz-back">${icon('chevron-left')}${esc(t('Back'))}</button>` : skip ? `<button class="link" data-act="wz-skip">${esc(t('Skip setup'))}</button>` : '<span></span>'}<button class="btn" data-act="wz-next">${esc(nextLabel)}${icon('chevron-right')}</button></div>`;
  const why = (ic, title, text) => `<div class="wz-why">${icon(ic)}<div><b>${esc(title)}</b><span>${esc(text)}</span></div></div>`;
  if (id === 'welcome') {
    const n = firstName();
    return `<div class="setup wz">${bar}<div class="wz-hero"><img src="icon.png" alt=""><span class="wz-wave">👋</span></div>
      <h2>${esc(n ? t('Welcome, {name}!', { name: n }) : t('Welcome to Lessn!'))}</h2>
      <p>${esc(t('Lessn is your school day in one app. Let\'s set it up together; it takes about two minutes. You can skip any step and change everything later in the menu.'))}</p>
      <div class="wz-feats">
        ${why('calendar-days', t('Your timetable, live'), t('Lessons, rooms, cancellations and substitutions from WebUntis, also offline.'))}
        ${why('list-checks', t('Homework & tests'), t('From WebUntis and IServ, plus your own. Share them with your class.'))}
        ${why('messages-square', t('Chats & calls'), t('Write with your class, send voice messages and call each other.'))}
        ${why('sparkles', t('A study helper'), t('An AI that knows your timetable and helps you learn for tests.'))}
      </div>
      ${nav(t('Let\'s go'))}</div>`;
  }
  if (id === 'account') {
    const signed = SRV.signedIn();
    const me = signed ? SRV.account()?.me : null;
    const A = WZ.acc;
    const up = A.mode === 'signup';
    return `<div class="setup wz">${bar}<div class="setup-orb">${icon('user-round')}</div><h2>${esc(t('Your Lessn account'))}</h2>
      <p>${esc(t('A free Lessn account keeps your stuff safe and unlocks the online features.'))}</p>
      <div class="wz-feats compact">
        ${why('shield-check', t('Backup'), t('Settings, homework, notes and designs are saved. On a new phone you just sign in.'))}
        ${why('messages-square', t('Messenger & class'), t('Chat with classmates and share homework and tests with your class.'))}
        ${why('monitor', t('Phone and PC'), t('Your phone and Lessn on the PC find each other through the account.'))}
      </div>
      ${signed ? `<div class="wz-done-card">${icon('circle-check')}<div><b>${esc(t('Signed in as @{u}', { u: me?.username || '' }))}</b><span>${esc([me?.name, me?.class].filter(Boolean).join(' · '))}</span></div></div>`
      : `<div class="seg2"><button class="${up ? 'on' : ''}" data-act="wz-acc-mode" data-v="signup">${esc(t('Create account'))}</button><button class="${up ? '' : 'on'}" data-act="wz-acc-mode" data-v="signin">${esc(t('I have one'))}</button></div>
        <div class="form">
          <label class="lbl">${esc(t('Username'))}</label><label class="input">${icon('user')}<input id="wz-acc-user" autocomplete="username" autocapitalize="none" placeholder="${esc(t('e.g. lena.w'))}" value="${esc(A.user)}"></label>
          ${up ? `<small class="hint">${esc(t('Your classmates find you by this name. Letters, numbers, dots, at least 3 characters.'))}</small>` : ''}
          <label class="lbl">${esc(t('Password'))}</label><label class="input">${icon('lock')}<input id="wz-acc-pass" type="password" autocomplete="${up ? 'new-password' : 'current-password'}"></label>
          ${up ? `<label class="lbl">${esc(t('Repeat password'))}</label><label class="input">${icon('lock')}<input id="wz-acc-pass2" type="password" autocomplete="new-password"></label>
            <small class="hint">${esc(t('At least 8 characters. Your name and class come from WebUntis. Your WebUntis password is never sent; logins and AI keys are backed up encrypted with this password.'))}</small>` : ''}
          ${A.error ? `<div class="notice warn">${icon('circle-alert')}<span>${esc(t(A.error))}</span></div>` : ''}
          <button class="btn tonal" data-act="wz-acc-go" ${A.busy ? 'disabled' : ''}>${icon(A.busy ? 'refresh-cw' : up ? 'user-plus' : 'log-in', A.busy ? 'spin-ic' : '')}${esc(up ? t('Create my account') : t('Sign in'))}</button>
        </div>`}
      ${nav(signed ? t('Next') : t('Not now'))}</div>`;
  }
  if (id === 'look') {
    return `<div class="setup wz">${bar}<div class="setup-orb">${icon('palette')}</div><h2>${esc(t('Make it yours'))}</h2><p>${esc(t('Pick a look and a color. Later you can change every detail in Menu → Customize, even per tab.'))}</p>
      <div class="mode-seg">${MODES.map(([id, label, ic]) => `<button class="${(s.mode || 'auto') === id ? 'on' : ''}" data-act="wz-mode" data-v="${id}">${icon(ic)}<span>${esc(t(label))}</span></button>`).join('')}</div>
      <div class="theme-grid">${STYLES.slice(0, 9).map(([id, label, , , L, D]) => `<button class="tcard ${s.theme === id ? 'on' : ''}" data-act="wz-theme" data-v="${id}"><span class="tc-art"><i style="--a:${L[0]};--b:${L[1]};--c:${L[2]}"></i><i style="--a:${D[0]};--b:${D[1]};--c:${D[2]}"></i></span><b>${esc(t(label))}</b></button>`).join('')}</div>
      <label class="lbl">${esc(t('Accent color'))}</label>
      <div class="accent-row">${ACCENTS.map((c) => `<button class="acc ${s.accent === c ? 'on' : ''}" data-act="wz-accent" data-v="${c}" style="--c:${c}" aria-label="${c}"></button>`).join('')}</div>
      <div class="card">${dd(t('Font'), 'font', FONTS.map(([k, l]) => [k, t(l)]), s.font || 'theme', { ic: 'type' })}${dd(t('Text size'), 'fontScale', [['0.9', t('Small')], ['1', t('Normal')], ['1.1', t('Large')], ['1.2', t('Extra large')]], String(s.fontScale), { ic: 'a-large-small' })}${toggle('animations', t('Animations'), t('Smooth movements between screens'))}</div>
      ${nav()}</div>`;
  }
  if (id === 'tabs') {
    const tabs = S.settings.tabs || ['today', 'week', 'tasks', 'exams'];
    return `<div class="setup wz">${bar}<div class="setup-orb">${icon('layout-grid')}</div><h2>${esc(t('Your tabs'))}</h2><p>${esc(t('These are the buttons at the bottom. Pick up to 4; the numbers show the order. Everything else is always in the menu.'))}</p>
      <div class="tab-pick">${Object.entries(TAB_DEFS).map(([k, d]) => `<button class="tp ${tabs.includes(k) ? 'on' : ''}" data-act="wz-tab" data-v="${k}">${icon(d.icon)}<span>${esc(t(d.label))}</span>${tabs.includes(k) ? `<em>${tabs.indexOf(k) + 1}</em>` : ''}</button>`).join('')}</div>
      <div class="card">${dd(t('Start screen'), 'startView', tabs.map((k) => [k, t(TAB_DEFS[k]?.label || k)]), s.startView || tabs[0], { ic: 'house' })}${dd(t('Timetable view'), 'weekLayout', [['list', t('List')], ['grid', t('Grid')]], s.weekLayout || 'list', { ic: 'calendar-range' })}</div>
      ${nav()}</div>`;
  }
  if (id === 'widgets') {
    const W = WZ.W;
    const mine = W ? W.myWidgets() : [];
    const native2 = hasNative() && !window.Capacitor?.isDesktop;
    return `<div class="setup wz">${bar}<div class="setup-orb">${icon('layout-dashboard')}</div><h2>${esc(t('Widgets'))}</h2><p>${esc(t('Small tiles at the top of Home that show the most important things at a glance. Tap to switch them on or off.'))}</p>
      <div class="wz-wgs">${W ? Object.entries(W.WIDGETS).map(([wid, x]) => `<button class="wz-wg ${mine.some((m) => m.id === wid) ? 'on' : ''}" data-act="wz-wg" data-v="${wid}"><span>${icon(x.icon)}</span><b>${esc(t(x.name))}</b><i>${icon('check')}</i></button>`).join('') : ''}</div>
      ${native2 ? `${why('smartphone', t('Also on your phone\'s home screen'), t('Long-press an empty spot on your home screen → Widgets → Lessn. There is "Today", "Next lesson" and "Homework & tests".'))}
        <button class="btn small ghost center-btn" data-act="wg-pin" data-k="today">${icon('plus')}${esc(t('Add "Today" to my home screen'))}</button>` : ''}
      ${nav()}</div>`;
  }
  // notify
  return `<div class="setup wz">${bar}<div class="setup-orb">${icon('bell-ring')}</div><h2>${esc(t('Stay up to date'))}</h2><p>${esc(t('Choose what Lessn tells you. Everything happens on your phone; your timetable is not sent anywhere for this.'))}</p>
    <div class="card">
      ${toggle('notifyLessons', t('Lesson reminders'), t('A short notice before each lesson with the room'))}
      ${toggle('notifyChanges', t('Change alerts'), t('Cancelled lessons, substitutions and room changes, as soon as WebUntis has them'))}
      ${toggle('studyCheckins', t('Ask if I have studied'), t('A few days before each test; if not yet, the AI makes you a plan'))}
      ${window.Capacitor?.isDesktop ? '' : toggle('recAsk', t('Ask before each lesson if I want to record'), t('The AI then writes down homework and tests for you'))}
      ${toggle('aiHolidayNames', t('Nicer holiday names'), t('The AI names holidays properly ("Christmas holidays" instead of "WF")'))}
      ${toggle('dndLessons', t('Do not disturb during lessons'), t('Your phone goes quiet when a lesson starts and back on when it ends'))}
    </div>
    <p class="hint center">${esc(t('Android asks for permission once after this step.'))}</p>
    ${nav()}</div>`;
}
async function wizAccount() {
  const A = WZ.acc;
  const user = document.getElementById('wz-acc-user')?.value.trim() || '';
  const pass = document.getElementById('wz-acc-pass')?.value || '';
  A.user = user;
  if (!user || !pass) { A.error = 'Enter username and password.'; return; }
  if (A.mode === 'signup') {
    if (!/^[a-z0-9._-]{3,32}$/i.test(user)) { A.error = 'The username can have letters, numbers, dots and dashes (3 to 32).'; return; }
    if (pass.length < 8) { A.error = 'The password needs at least 8 characters.'; return; }
    if (pass !== document.getElementById('wz-acc-pass2')?.value) { A.error = 'The passwords are not the same.'; return; }
  }
  A.busy = true; A.error = ''; rerenderWizard();
  try {
    if (A.mode === 'signup') { await SRV.register(user, pass); toast(t('Account created. Welcome!')); } else { await SRV.login(user, pass); toast(t('Signed in')); }
  } catch (e) { A.error = e.message; }
  A.busy = false;
}
function rerenderWizard() { const b = $('.sheet-body'); if (b) { const y = b.scrollTop; b.innerHTML = wizardHtml(); b.scrollTop = y; } }
export async function wizardAct(act, v) {
  const s = S.settings;
  if (!WZ.W) WZ.W = await import('./widgets.js').catch(() => null);
  if (act === 'wz-theme') { s.theme = v; store.saveSettings(s); applyThemeNow(); }
  if (act === 'wz-mode') { s.mode = v; store.saveSettings(s); applyThemeNow(); }
  if (act === 'wz-accent') { s.accent = v; store.saveSettings(s); applyThemeNow(); }
  if (act === 'wz-acc-mode') { WZ.acc.mode = v; WZ.acc.error = ''; }
  if (act === 'wz-acc-go') { await wizAccount(); }
  if (act === 'wz-wg' && WZ.W) {
    const mine = WZ.W.myWidgets();
    s.widgets = mine.some((m) => m.id === v) ? mine.filter((m) => m.id !== v) : [...mine, { id: v, size: WZ.W.WIDGETS[v].sizes[0] }];
    store.saveSettings(s);
  }
  if (act === 'wz-tab') {
    let tabs = [...(s.tabs || ['today', 'week', 'tasks', 'exams'])];
    if (!tabs.includes(v) && tabs.length >= 4) { toast(t('Remove a tab first to add another one.')); return; }
    tabs = tabs.includes(v) ? tabs.filter((x) => x !== v) : [...tabs, v];
    if (!tabs.length) tabs = ['today'];
    s.tabs = tabs; store.saveSettings(s);
    const nav = document.querySelector('nav.tabs');
    if (nav) import('./app.js').then((m) => m.refreshNav?.());
  }
  if (act === 'wz-back') { WZ.step = Math.max(0, WZ.step - 1); }
  if (act === 'wz-next') {
    const list = steps();
    if (list[WZ.step] === 'notify') {
      if (hasNative() && (s.notifyLessons || s.notifyChanges || s.studyCheckins || s.recAsk)) await native.request(['notifications', ...(s.recAsk ? ['microphone'] : [])]).catch(() => {});
      if (s.dndLessons && hasNative()) { const st = await native.status(); if (!st.dnd) native.openDndSettings().catch(() => {}); }
      import('./data.js').then((m) => m.scheduleNative());
    }
    if (WZ.step >= list.length - 1) { render(); closeSheet(); return; }
    WZ.step++;
  }
  if (act === 'wz-skip') { closeSheet(); return; }
  const b = $('.sheet-body');
  if (b) { b.innerHTML = wizardHtml(); if (['wz-next', 'wz-back'].includes(act)) { b.scrollTop = 0; b.firstElementChild?.classList.add('wz-in'); } }
}
function applyThemeNow() { import('./core.js').then((m) => { m.applyTheme(); }); }
/** Last page: all set, a few tips, and (on the phone) Lessn for the PC. */
function finalStep() {
  render();
  openSheet(() => `<div class="setup wz wz-final"><div class="wz-hero"><span class="wz-party">🎉</span></div><h2>${esc(t('You\'re all set!'))}</h2>
    <p>${esc(t('A few tips to get the most out of Lessn:'))}</p>
    <div class="wz-feats compact">
      <div class="wz-why">${icon('arrow-left-right')}<div><b>${esc(t('Swipe on Home'))}</b><span>${esc(t('Swipe left or right to see the next or previous day.'))}</span></div></div>
      <div class="wz-why">${icon('layout-grid')}<div><b>${esc(t('Customize everything'))}</b><span>${esc(t('Long-press the title or open Menu → Customize.'))}</span></div></div>
      <div class="wz-why">${icon('users')}<div><b>${esc(t('Add a test for your class'))}</b><span>${esc(t('Exams → + → your classmates see it right away.'))}</span></div></div>
      <div class="wz-why">${icon('mic')}<div><b>${esc(t('Voice messages'))}</b><span>${esc(t('In a chat, hold the microphone to record; swipe a message to reply.'))}</span></div></div>
    </div>
    ${window.Capacitor?.isDesktop ? '' : `<div class="card pad-card wz-pc">${icon('monitor')}<div><b>${esc(t('Lessn on your PC too?'))}</b><span>${esc(t('See everything on a big screen, open your PC\'s files on the phone and use free local AI.'))}</span></div><button class="btn small ghost" data-act="nav" data-view="pc">${esc(t('Connect'))}</button></div>`}
    <button class="btn" data-act="close-sheet">${esc(t('Start using Lessn'))}</button></div>`);
}


// ---------------------------------------------------------------- "AI helpers" screen: every linked AI
const shortName = (c) => c.p.name.replace(/ \(.*\)$/, '');
export function viewAISettings() {
  const list = linkedAIs();
  const def = aiFor('');
  const opts = [['', `${t('Default')} (${list.length ? shortName(def) : '–'})`], ...list.map((c) => [c.provider, shortName(c)])];
  const audioOpts = [['', t('Automatic')], ...list.filter((c) => c.p.audio).map((c) => [c.provider, shortName(c)])];
  return `<div class="pad">
    <p class="hint lead"${stagger(0)}>${esc(t('Link as many AIs as you like. Pick one as default, choose which AI does what, and switch between them in every chat.'))}</p>
    <div class="section-title">${esc(t('Linked AIs'))}</div>
    <div class="card"${stagger(1)}>${list.length ? list.map((c) => {
      const pr = priceOf(c.provider, c.model, null, c.base);
      const tag = priceTag(pr);
      return `<button class="row ai-row" data-act="ai-row" data-p="${c.provider}"><span class="row-ic tint ai-ic">${icon('sparkles')}</span>
        <span class="row-text"><b>${esc(shortName(c))}${c.provider === def.provider ? ` <em class="pi-tag tier">${esc(t('Default'))}</em>` : ''}</b><small>${esc(c.model)}${pr?.label ? ` · ${esc(pr.label)}` : ''}</small></span>
        ${tag ? `<em class="pi-tag ${tag.cls || ''}">${esc(tag.text)}</em>` : ''}${icon('ellipsis-vertical', 'row-chev')}</button>`;
    }).join('') : `<div class="row"><span class="row-text"><b>${esc(t('No AI linked yet'))}</b><small>${esc(t('Gemini has a free tier. Get a key in a minute.'))}</small></span></div>`}
      <button class="row" data-act="ai-link"><span class="row-ic">${icon('plus')}</span><span class="row-text"><b>${esc(list.length ? t('Link another AI') : t('Link an AI'))}</b></span>${icon('chevron-right', 'row-chev')}</button>
    </div>
    ${list.length ? `<div class="section-title">${esc(t('Which AI does what'))}</div>
    <div class="card"${stagger(2)}>
      ${dd(t('Chats & homework help'), 'ai_chat', opts, S.settings.ai_chat || '', { ic: 'message-square' })}
      ${dd(t('Study plans'), 'ai_plan', opts, S.settings.ai_plan || '', { ic: 'graduation-cap' })}
      ${dd(t('Files & documents'), 'ai_files', opts, S.settings.ai_files || '', { ic: 'file-text' })}
      ${dd(t('Lesson summaries'), 'ai_summary', audioOpts, S.settings.ai_summary || '', { ic: 'mic' })}
    </div>
    <div class="card"${stagger(3)}>${toggle('aiFallback', t('Backup AI'), t('If an AI fails (limit reached, no credit), ask the next linked AI automatically'))}</div>` : ''}
    <div class="section-title">${icon('shield-check')}${esc(t('What the AI knows'))}</div>
    <div class="card"${stagger(4)}>
      ${toggle('aiKnowsSchedule', t('Everything in Lessn'), t('Timetable, homework, tests (also which already happened), grades, absences, calendar, notes, study plans and lesson summaries. The AI can also add homework, tests and events for you.'))}
      ${S.settings.aiKnowsSchedule !== false ? toggle('aiAutoDo', t('Let the AI do it right away'), t('When you ask it to add a test, homework or a note, it is added at once. You can undo it in the chat. Messages are always sent only after you tap.')) : ''}
      ${S.settings.aiKnowsSchedule !== false ? toggle('aiSeesChats', t('Also my chats'), t('Names and the last message of your recent Lessn chats, so it can help you reply. Muted chats are left out.')) : ''}
    </div>
  </div>`;
}
export function aiRowMenu(anchor, provider) {
  const c = linkedAIs().find((x) => x.provider === provider);
  if (!c) return;
  const isDef = aiFor('').provider === provider;
  openMenu(anchor, [['edit', t('Change model or key')], ...(isDef ? [] : [['default', t('Make default')]]), ['unlink', t('Unlink')]], '', (v) => {
    if (v === 'edit') openAISetup(null, { provider });
    if (v === 'default') { S.settings.aiProvider = provider; store.saveSettings(S.settings); render(); }
    if (v === 'unlink') import('./core.js').then(({ uiConfirm }) => uiConfirm(t('Unlink {name}?', { name: shortName(c) }), { danger: true, ok: t('Unlink') })).then((ok) => { if (ok) unlinkAI(provider); });
  }, shortName(c));
}
export function unlinkAI(provider) {
  store.setAiKey('', provider);
  S.settings[`aiOn_${provider}`] = false;
  for (const f of ['ai_chat', 'ai_plan', 'ai_files', 'ai_summary']) if (S.settings[f] === provider) S.settings[f] = '';
  if (S.settings.aiProvider === provider) S.settings.aiProvider = linkedAIs()[0]?.provider || 'gemini';
  store.saveSettings(S.settings);
  render();
}

// ---------------------------------------------------------------- "Sign in with OpenRouter" (OAuth PKCE, no key copying)
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function openRouterSignIn() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const callback = 'http://localhost:3000/oauth';
  AIS.error = ''; AIS.testing = true; keepAi(rerenderSheet);
  try {
    const wait = native.oauthListen({ port: 3000, timeout: 300000 });
    await native.openUrl(`https://openrouter.ai/auth?callback_url=${encodeURIComponent(callback)}&code_challenge=${challenge}&code_challenge_method=S256`);
    const { path } = await wait;
    const code = new URL(path, 'http://x').searchParams.get('code');
    if (!code) throw new Error(t('Sign-in was cancelled.'));
    const r = await fetch('https://openrouter.ai/api/v1/auth/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }) });
    const j = await r.json().catch(() => ({}));
    if (!j.key) throw new Error(j.error?.message || `OpenRouter: HTTP ${r.status}`);
    store.setAiKey(j.key, 'openrouter');
    if (!linkedAIs().some((c) => c.provider === S.settings.aiProvider && c.provider !== 'openrouter')) S.settings.aiProvider = 'openrouter';
    S.settings.aiModels = { ...(S.settings.aiModels || {}), openrouter: (S.settings.aiModels || {}).openrouter || 'deepseek/deepseek-chat-v3-0324:free' };
    store.saveSettings(S.settings);
    AIS.testing = false;
    toast(t('AI connected: {name}', { name: 'OpenRouter' }));
    const inp = $('#setup-key'); if (inp) inp.value = j.key;
    loadAiModels(true);
  } catch (e) {
    AIS.testing = false;
    AIS.error = e.code === 'web' ? t('Sign-in works in the app. In the browser, paste a key instead.') : e.message;
    keepAi(rerenderSheet);
  }
}

export function useFreeAI() {
  S.settings.aiOn_pollinations = true;
  S.settings.aiModels = { ...(S.settings.aiModels || {}), pollinations: S.settings.aiModels?.pollinations || 'openai' };
  if (!linkedAIs().some((c) => c.provider === S.settings.aiProvider && c.provider !== 'pollinations')) S.settings.aiProvider = 'pollinations';
  store.saveSettings(S.settings);
  toast(t('Free AI is ready'));
  closeSheet();
  import('./app.js').then((m) => m.render());
}
