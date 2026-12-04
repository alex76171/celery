// Lessn account on the website: create an account (with your WebUntis login), sign in, manage it.
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s) => document.querySelector(s);
const I = (n) => `<svg class="i"><use href="/icons.svg#${n}"/></svg>`;
$('#menu-btn')?.addEventListener('click', () => $('#nav')?.classList.toggle('open'));
const KEY = 'lessn-web-session';
const session = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
const setSession = (s) => { try { if (s) localStorage.setItem(KEY, s); else localStorage.removeItem(KEY); } catch { /* private mode */ } };
const S = { mode: 'signin', school: null, schools: [], busy: false, error: '', me: null, sessions: [] };

async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Lessn-Platform': 'web', ...(session() ? { Authorization: `Bearer ${session()}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && session() && !path.includes('/login')) { setSession(''); S.me = null; }
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
let toastT;
function toast(m, err) { const t = $('#toast'); t.textContent = m; t.className = `toast show${err ? ' err' : ''}`; clearTimeout(toastT); toastT = setTimeout(() => { t.className = 'toast'; }, 3500); }

function render() {
  const el = $('#acc');
  if (S.me) { el.innerHTML = manageHtml(); bindManage(); return; }
  const up = S.mode === 'signup';
  el.innerHTML = `<div class="acc-card">
    <div class="acc-hero"><img src="/icon.svg" alt=""><h1>${up ? 'Create your Lessn account' : 'Welcome back'}</h1>
      <p>${up ? 'Your name and class come from WebUntis. Your WebUntis password is only used once to confirm your class and is never saved.' : 'Manage your account, devices and data.'}</p></div>
    <div class="seg"><button class="${up ? '' : 'on'}" data-mode="signin">${I('log-in')} Sign in</button><button class="${up ? 'on' : ''}" data-mode="signup">${I('user-plus')} Create account</button></div>
    <form id="f" autocomplete="on">
      ${up ? `<h3><span class="n">1</span>Your school</h3>
        ${S.school ? `<div class="pick">${I('school')}<span><b>${esc(S.school.name)}</b><small>${esc(S.school.address)}</small></span><button type="button" class="link" id="change-school">Change</button></div>`
        : `<div class="field">${I('school')}<input id="school-q" placeholder="School name or city" autocomplete="off"></div><div class="schools" id="schools"></div>`}
        <h3><span class="n">2</span>Your WebUntis login</h3>
        <div class="field">${I('user')}<input name="wu" placeholder="WebUntis username" autocomplete="off" required></div><div class="field">${I('key-round')}<input name="wp" type="password" placeholder="WebUntis password" autocomplete="off" required></div>
        <h3><span class="n">3</span>Your Lessn account</h3>` : ''}
      <div class="field">${I('user')}<input name="u" placeholder="Lessn username" autocomplete="username" autocapitalize="none" required></div>
      <div class="field">${I('lock')}<input name="p" type="password" placeholder="${up ? 'Password (at least 8 characters)' : 'Password'}" autocomplete="${up ? 'new-password' : 'current-password'}" required></div>
      ${up ? `<div class="field">${I('lock')}<input name="p2" type="password" placeholder="Repeat password" autocomplete="new-password" required></div>` : ''}
      ${S.error ? `<p class="err">${I('circle-alert')}${esc(S.error)}</p>` : ''}
      <button class="btn big" ${S.busy ? 'disabled' : ''}>${S.busy ? 'One moment…' : up ? `${I('rocket')}Create account` : `${I('log-in')}Sign in`}</button>
    </form>
    <p class="hint center">${up ? 'Then sign in with the same username in the Lessn app (Menu → Lessn account).' : 'No account yet? Create one; it takes a minute.'}</p>
  </div>`;
  document.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => { S.mode = b.dataset.mode; S.error = ''; render(); }; });
  $('#change-school')?.addEventListener('click', () => { S.school = null; render(); });
  let timer;
  $('#school-q')?.addEventListener('input', (e) => {
    clearTimeout(timer);
    const q = e.target.value.trim();
    timer = setTimeout(async () => {
      const box = $('#schools');
      if (q.length < 3) { box.innerHTML = ''; return; }
      box.innerHTML = '<p class="hint">Searching…</p>';
      try { S.schools = (await api(`/api/schools?q=${encodeURIComponent(q)}`)).schools; } catch (err) { box.innerHTML = `<p class="err">${esc(err.message)}</p>`; return; }
      box.innerHTML = S.schools.map((s, i) => `<button type="button" data-s="${i}"><b>${esc(s.name)}</b><small>${esc(s.address)}</small></button>`).join('') || '<p class="hint">No school found.</p>';
      box.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { S.school = S.schools[Number(b.dataset.s)]; render(); }; });
    }, 350);
  });
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    S.error = '';
    try {
      if (up) {
        if (!S.school) throw new Error('Pick your school first.');
        if (f.get('p') !== f.get('p2')) throw new Error('The passwords are not the same.');
      }
      S.busy = true; render();
      const j = up
        ? await api('/api/account/register-web', { method: 'POST', body: { username: String(f.get('u')).trim(), password: f.get('p'), webuntis: { server: S.school.server, school: S.school.school, user: f.get('wu'), password: f.get('wp') } } })
        : await api('/api/account/login', { method: 'POST', body: { username: String(f.get('u')).trim(), password: f.get('p'), device: 'Website' } });
      setSession(j.session);
      toast(up ? 'Account created. Welcome!' : 'Signed in');
      await load();
    } catch (err) { S.error = err.message; }
    S.busy = false; render();
  };
}

function manageHtml() {
  const m = S.me;
  return `<div class="acc-card wide">
    <div class="me" style="--c:${esc(/^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#6d4aff')}"><span class="av">${esc((m.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>
      <div><h1>${esc(m.name)}</h1><p>${esc([`@${m.username}`, m.class, m.school].filter(Boolean).join(' · '))}</p>${m.status ? `<p>“${esc(m.status)}”</p>` : ''}</div></div>
    <div class="me-stats"><div><b>${S.sessions.length}</b><small>devices</small></div><div><b>${esc(m.class || '–')}</b><small>class</small></div><div><b>${m.created ? esc(new Date(m.created).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })) : '–'}</b><small>member since</small></div></div>
    <h3>${I('user')}Profile</h3>
    <div class="form2">
      <label>Name<input id="e-name" value="${esc(m.name)}"></label>
      <label>Status<input id="e-status" value="${esc(m.status)}" placeholder="e.g. Studying for the maths test"></label>
      <label>About me<input id="e-bio" value="${esc(m.bio)}"></label>
      <label>Profile color<input id="e-color" type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#5b6cff')}"></label>
    </div>
    <button class="btn small" id="save">Save profile</button>
    <h3>${I('monitor-smartphone')}Devices</h3>
    <div class="list">${S.sessions.map((s) => `<div class="li">${I(s.platform === 'windows' ? 'monitor' : s.platform === 'android' ? 'smartphone' : 'globe')}<span><b>${esc(s.device || ({ android: 'Android phone', windows: 'Windows PC', web: 'Browser' }[s.platform]) || 'Device')}${s.current ? '<em class="tag">this browser</em>' : ''}</b><small>${esc([s.platform, s.version].filter(Boolean).join(' '))}${s.platform || s.version ? ' · ' : ''}${esc(new Date(s.last_used).toLocaleString())}</small></span>${s.current ? '' : `<button class="link" data-kick="${esc(s.id)}">Sign out</button>`}</div>`).join('')}</div>
    <h3>${I('key-round')}Password</h3>
    <div class="form2"><label>Current password<input id="pw-old" type="password" autocomplete="current-password"></label><label>New password<input id="pw-new" type="password" autocomplete="new-password"></label></div>
    <button class="btn small ghost" id="pw">Change password</button>
    <p class="hint">After a password change, sign in again in the app so your encrypted backup uses the new password.</p>
    <h3>${I('file-down')}Your data</h3>
    <div class="row"><button class="btn small ghost" id="export">${I('download')}Download my data</button><button class="btn small ghost" id="out">${I('log-out')}Sign out</button><a class="btn small" href="/app">${I('globe')}Open the web app</a></div>
    <details class="danger"><summary>Delete account</summary><p>Deletes your account and everything saved for it on the server (synced data and files). Messages you sent stay in the chats.</p>
      <input id="del-pw" type="password" placeholder="Password to confirm" autocomplete="current-password"><button class="btn small danger" id="del">${I('trash-2')}Delete my account</button></details>
  </div>`;
}
function bindManage() {
  $('#save').onclick = async () => { try { const j = await api('/api/account/me', { method: 'PATCH', body: { name: $('#e-name').value, status: $('#e-status').value, bio: $('#e-bio').value, color: $('#e-color').value } }); S.me = j.me; toast('Saved'); render(); } catch (e) { toast(e.message, true); } };
  document.querySelectorAll('[data-kick]').forEach((b) => { b.onclick = async () => { await api('/api/account/logout', { method: 'POST', body: { id: b.dataset.kick } }).catch(() => {}); load(); }; });
  $('#pw').onclick = async () => { try { await api('/api/account/password', { method: 'POST', body: { old: $('#pw-old').value, new: $('#pw-new').value } }); toast('Password changed. Other devices are signed out.'); load(); } catch (e) { toast(e.message, true); } };
  $('#export').onclick = async () => {
    try { const j = await api('/api/account/export'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' })); a.download = `lessn-${S.me.username}.json`; a.click(); } catch (e) { toast(e.message, true); }
  };
  $('#out').onclick = async () => { await api('/api/account/logout', { method: 'POST', body: {} }).catch(() => {}); setSession(''); S.me = null; render(); };
  $('#del').onclick = async () => {
    if (!confirm('Really delete your Lessn account and all its data? This cannot be undone.')) return;
    try { await api('/api/account', { method: 'DELETE', body: { password: $('#del-pw').value } }); setSession(''); S.me = null; toast('Account deleted'); render(); } catch (e) { toast(e.message, true); }
  };
}
async function load() {
  if (!session()) { S.me = null; render(); return; }
  try { const j = await api('/api/account/me'); S.me = j.me; S.sessions = j.sessions; } catch { S.me = null; }
  render();
}
if (location.hash === '#signup') S.mode = 'signup';
load();
