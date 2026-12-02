// Two-step sign-in: 1) find your school, 2) enter your login.
import { S, t, esc, icon, $, store, applyTheme, syncBars, openMenu } from './core.js';
import { LANGS } from './i18n.js';
import { Untis, searchSchools, parseServerInput } from './api.js';
import { startApp } from './app.js';
import { cityFromLocation } from './onboarding.js';
import { native, hasNative } from './native.js';
import { serverUrl, restoreFromAccount } from './srv.js';

const L = { step: 0, near: null, nearCity: '', nearState: 'idle', dir: 'fwd', school: null, manual: false, results: [], query: '', searching: false, searchMsg: '', error: '', busy: false };

const blobs = '<div class="blobs" aria-hidden="true"><i></i><i></i><i></i></div>';

function langPicker() {
  return `<button type="button" class="lang-pick" data-login="lang-menu">${icon('globe')}<span>${esc(LANGS[S.settings.lang] || 'English')}</span>${icon('chevron-down', 'dd-ic')}</button>`;
}

const HELLOS = [['en', 'Hello'], ['de', 'Hallo'], ['tr', 'Merhaba'], ['fr', 'Bonjour'], ['es', 'Hola'], ['pl', 'Cześć'], ['uk', 'Привіт'], ['ru', 'Привет'], ['ar', 'مرحبا']];
function step0() {
  return `<div class="hello">
    <div class="hello-words">${HELLOS.map(([k, w], i) => `<svg class="hello-w" style="--n:${i}" lang="${k}" viewBox="0 0 700 220" aria-label="${w}" role="img"><defs><linearGradient id="hg${i}" x1="0" x2="1"><stop offset="0" stop-color="var(--accent)"/><stop offset=".55" stop-color="#ec4899"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></defs><text x="50%" y="66%" text-anchor="middle" stroke="url(#hg${i})" fill="url(#hg${i})">${w}</text></svg>`).join('')}</div>
    <div class="hello-bottom">
      <button type="button" class="hello-lang-dd" data-login="lang-menu">${icon('globe')}<span>${esc(LANGS[S.settings.lang] || 'English')}</span>${icon('chevron-down')}</button>
      <button class="hello-go" data-login="start" aria-label="${esc(t('Continue'))}">${icon('chevron-right')}</button>
    </div>
  </div>`;
}

function nearby() {
  if (L.manual || L.query.length >= 3) return '';
  if (L.nearState === 'loading') return `<div class="results muted">${icon('locate-fixed', 'spin-slow')}${esc(t('Looking for schools near you…'))}</div>`;
  if (L.nearState === 'done' && L.near?.length) {
    return `<div class="section-title near-title">${icon('map-pin')}${esc(t('Schools near {city}', { city: L.nearCity }))}</div>
      <div class="results">${L.near.slice(0, 12).map((s, i) => `<button type="button" class="result" data-login="pick-near" data-i="${i}" style="--i:${Math.min(i, 10)}"><span class="res-ic">${icon('school')}</span><div><b>${esc(s.name)}</b><small>${esc(s.address)}</small></div>${icon('chevron-right', 'row-chev')}</button>`).join('')}</div>`;
  }
  if (L.nearState === 'idle' && hasNative() && !window.Capacitor?.isDesktop) return `<button type="button" class="near-btn" data-login="near">${icon('locate-fixed')}<span><b>${esc(t('Find schools near me'))}</b><small>${esc(t('Uses your location once'))}</small></span></button>`;
  if (L.nearState === 'many') return `<p class="hint center">${esc(t('Many schools in {city}. Type your school\'s name.', { city: L.nearCity }))}</p>`;
  return '';
}

async function findNearby() {
  L.nearState = 'loading';
  renderLogin();
  try {
    const st = await native.request(['location']);
    if (st.location !== 'granted') throw new Error('denied');
    L.nearCity = await cityFromLocation();
    if (!L.nearCity) throw new Error('no city');
    try { L.near = await searchSchools(L.nearCity); L.nearState = L.near.length ? 'done' : 'none'; }
    catch (e) { L.nearState = e.code === -6003 ? 'many' : 'none'; }
  } catch { L.nearState = 'none'; }
  if (L.step === 1) renderLogin();
}

function step1() {
  return `<div class="login-step step-${L.dir}">
    <div class="login-top"><button class="icon-btn" data-login="back" aria-label="${esc(t('Back'))}">${icon('chevron-left')}</button>${langPicker()}</div>
    <div class="login-hero">
      <div class="logo">${icon('calendar-days')}</div>
      <h1>${esc(t('Find your school'))}</h1>
      <p>${esc(t('Search for your school to sign in with your WebUntis account.'))}</p>
    </div>
    ${L.manual ? `<div class="login-card">
        <label class="lbl">${esc(t('Server'))}</label><label class="input">${icon('server')}<input id="m-server" placeholder="${esc(t('e.g. nessa.webuntis.com'))}" autocapitalize="off" autocorrect="off"></label>
        <label class="lbl">${esc(t('School login name'))}</label><label class="input">${icon('school')}<input id="m-school" placeholder="${esc(t('As shown in the WebUntis URL'))}" autocapitalize="off" autocorrect="off"></label>
        <button class="btn" data-login="manual-next">${esc(t('Continue'))}${icon('chevron-right')}</button>
        <button type="button" class="link" data-login="search">${icon('search')}${esc(t('Search for your school instead'))}</button>
      </div>`
    : `<label class="input big">${icon('search')}<input id="school-q" placeholder="${esc(t('School name or city'))}" value="${esc(L.query)}" autocomplete="off" autofocus></label>
      <div id="school-results">${schoolResults()}</div>
      <div id="near">${nearby()}</div>
      <button type="button" class="link center" data-login="manual">${esc(t("Can't find it? Enter the server manually"))}</button>`}
    <button type="button" class="acc-restore" data-login="acct">${icon('user')}<span><b>${esc(t('Have a Lessn account?'))}</b><small>${esc(t('Sign in and get everything back: no setup needed'))}</small></span>${icon('chevron-right', 'row-chev')}</button>
  </div>`;
}

/** Sign in with a Lessn account: restores the WebUntis login, settings, homework, designs… and skips the setup. */
function stepAccount() {
  return `<div class="login-step step-${L.dir}">
    <div class="login-top"><button class="icon-btn" data-login="acct-back" aria-label="${esc(t('Back'))}">${icon('chevron-left')}</button>${langPicker()}</div>
    <div class="login-hero"><div class="logo">${icon('user')}</div><h1>${esc(t('Lessn account'))}</h1><p>${esc(t('Sign in to restore everything from your account.'))}</p></div>
    <form class="login-card" id="acct-form">
      <label class="lbl">${esc(t('Username'))}</label><label class="input">${icon('user')}<input name="u" autocomplete="username" autocapitalize="none" required></label>
      <label class="lbl">${esc(t('Password'))}</label><label class="input">${icon('lock')}<input name="p" type="password" autocomplete="current-password" required><button type="button" class="eye" data-login="eye" aria-label="${esc(t('Show password'))}">${icon('eye')}</button></label>
      <details class="srv-field" ${serverUrl() ? '' : 'open'}><summary>${esc(t('Server'))}: ${esc(serverUrl().replace(/^https?:\/\//, '') || t('Not set up'))}</summary>
        <label class="input">${icon('server')}<input name="s" value="${esc(serverUrl())}" placeholder="https://lessn.example.org" autocapitalize="none"></label></details>
      ${L.error ? `<div class="err">${icon('circle-alert')}<span>${esc(t(L.error))}</span></div>` : ''}
      <button class="btn" ${L.busy ? 'disabled' : ''}>${L.busy ? `${icon('refresh-cw', 'spin-ic')}${esc(t('Signing in…'))}` : `${esc(t('Sign in'))}${icon('chevron-right')}`}</button>
    </form>
  </div>`;
}

function step2() {
  const sc = L.school;
  return `<div class="login-step step-${L.dir}">
    <div class="login-top"><button class="icon-btn" data-login="back" aria-label="${esc(t('Back'))}">${icon('chevron-left')}</button>${langPicker()}</div>
    <div class="login-hero compact">
      <div class="school-badge">${icon('school')}</div>
      <h1>${esc(sc.name)}</h1>
      <p>${esc(sc.address || sc.server)}</p>
    </div>
    <form id="login-form" class="login-card" autocomplete="on">
      <label class="lbl">${esc(t('Username'))}</label><label class="input">${icon('user')}<input name="username" autocomplete="username" autocapitalize="off" autocorrect="off" required></label>
      <label class="lbl">${esc(t('Password'))}</label><label class="input">${icon('lock')}<input name="password" type="password" autocomplete="current-password" required><button type="button" class="eye" data-login="eye" aria-label="${esc(t('Show password'))}">${icon('eye')}</button></label>
      ${L.error ? `<div class="err shake">${icon('circle-alert')}<span>${esc(L.error)}</span></div>` : ''}
      <button class="btn" ${L.busy ? 'disabled' : ''}>${L.busy ? `${icon('refresh-cw', 'spin-ic')}${esc(t('Signing in'))}` : esc(t('Sign in'))}</button>
      <p class="fine">${icon('shield-check')}${esc(t("Your login stays on this phone and is only sent to your school's server."))}</p>
    </form>
  </div>`;
}

function schoolResults() {
  if (L.searching) return `<div class="results muted">${icon('refresh-cw', 'spin-ic')}${esc(t('Searching'))}</div>`;
  if (L.searchMsg) return `<div class="results muted">${icon('circle-alert')}${esc(L.searchMsg)}</div>`;
  if (!L.results.length) return L.query.length >= 3 ? `<div class="results muted">${icon('search')}${esc(t('No schools found'))}</div>` : '';
  return `<div class="results">${L.results.slice(0, 25).map((s, i) => `<button type="button" class="result" data-login="pick" data-i="${i}" style="--i:${Math.min(i, 10)}"><span class="res-ic">${icon('school')}</span><div><b>${esc(s.name)}</b><small>${esc(s.address)}</small></div>${icon('chevron-right', 'row-chev')}</button>`).join('')}</div>`;
}

export function renderLogin() {
  document.body.innerHTML = `<div class="login ${L.step === 0 ? 'is-hello' : ''}">${blobs}${L.step === 0 ? step0() : L.step === 1 ? step1() : L.step === 'acct' ? stepAccount() : step2()}</div><div id="toast" class="toast"></div>`;
  syncBars();
}

function keepCreds() {
  const f = $('#login-form');
  return f ? Object.fromEntries([...f.querySelectorAll('input[name]')].map((i) => [i.name, i.value])) : {};
}
function restoreCreds(v) {
  Object.entries(v || {}).forEach(([k, val]) => { const i = $(`#login-form input[name="${k}"]`); if (i) i.value = val; });
}
const go = (step, dir) => { L.step = step; L.dir = dir; renderLogin(); };

let searchTimer;
export function bindLogin() {

  document.addEventListener('input', (e) => {
    if (e.target.id !== 'school-q') return;
    L.query = e.target.value.trim();
    L.searchMsg = '';
    clearTimeout(searchTimer);
    const box = () => $('#school-results');
    const near = $('#near');
    if (near) near.innerHTML = L.query.length >= 3 ? '' : nearby();
    if (L.query.length < 3) { L.results = []; if (box()) box().innerHTML = ''; return; }
    searchTimer = setTimeout(async () => {
      L.searching = true;
      if (box()) box().innerHTML = schoolResults();
      try { L.results = await searchSchools(L.query); } catch (err) {
        L.results = [];
        L.searchMsg = err.code === -6003 ? t('Too many results. Type a bit more.') : t('School search is unavailable. Enter the server manually.');
      }
      L.searching = false;
      if (box()) box().innerHTML = schoolResults();
    }, 350);
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-login]');
    if (!b) return;
    const a = b.dataset.login;
    if (a === 'lang-menu') {
      openMenu(b, Object.entries(LANGS), S.settings.lang, (v) => {
        S.settings.lang = v; store.saveSettings(S.settings); applyTheme();
        const k = keepCreds(); L.dir = 'none'; renderLogin(); restoreCreds(k);
      });
      return;
    }
    if (a === 'lang') { S.settings.lang = b.dataset.l; store.saveSettings(S.settings); applyTheme(); go(0, 'none'); return; }
    if (a === 'start') { go(1, 'fwd'); if (hasNative() && L.nearState === 'idle') findNearby(); return; }
    if (a === 'near') { findNearby(); return; }
    if (a === 'acct') { L.error = ''; go('acct', 'fwd'); return; }
    if (a === 'acct-back') { L.error = ''; go(1, 'back'); return; }
    if (a === 'pick-near') { L.school = L.near[Number(b.dataset.i)]; L.error = ''; go(2, 'fwd'); return; }
    if (a === 'pick') { L.school = L.results[Number(b.dataset.i)]; L.error = ''; go(2, 'fwd'); }
    else if (a === 'back') { L.error = ''; go(L.step - 1, 'back'); }
    else if (a === 'manual') { L.manual = true; go(1, 'none'); }
    else if (a === 'search') { L.manual = false; go(1, 'none'); }
    else if (a === 'manual-next') {
      const p = parseServerInput($('#m-server').value);
      const school = ($('#m-school').value || p.school || '').trim();
      if (!p.server || !school) { b.classList.add('shake'); setTimeout(() => b.classList.remove('shake'), 500); return; }
      L.school = { name: school, server: p.server, login: school, address: p.server };
      go(2, 'fwd');
    } else if (a === 'eye') {
      const inp = b.previousElementSibling;
      inp.type = inp.type === 'password' ? 'text' : 'password';
      b.innerHTML = icon(inp.type === 'password' ? 'eye' : 'eye-off');
    }
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'acct-form') {
      e.preventDefault();
      const f = new FormData(e.target);
      L.busy = true; L.error = ''; L.dir = 'none'; renderLogin();
      try {
        await restoreFromAccount(String(f.get('u')).trim(), String(f.get('p')), String(f.get('s') || '').trim());
        location.reload();
      } catch (err) { L.busy = false; L.error = err.message; L.dir = 'none'; renderLogin(); }
      return;
    }
    if (e.target.id !== 'login-form') return;
    e.preventDefault();
    const f = new FormData(e.target);
    const sc = L.school;
    const username = String(f.get('username')).trim();
    const password = String(f.get('password'));
    const keep = keepCreds();
    L.busy = true; L.error = ''; L.dir = 'none'; renderLogin(); restoreCreds(keep);
    try {
      const api = new Untis({ server: sc.server, school: sc.login, username, password });
      await api.login();
      const acc = {
        server: sc.server, school: sc.login, schoolName: sc.name, schoolAddress: sc.address || '', username, password,
        element: api.ownElement(), personType: api.personType, personId: api.personId, klasseId: api.klasseId,
      };
      store.setAccount(acc);
      S.account = acc;
      L.busy = false;
      startApp(api);
    } catch (err) {
      L.busy = false;
      L.error = t(err.message || 'Login failed.');
      renderLogin(); restoreCreds(keep);
    }
  });
}
