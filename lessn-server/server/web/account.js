// Lessn account on the website: create an account (with your WebUntis login), sign in, manage it.
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (s) => document.querySelector(s);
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
    <div class="acc-hero"><img src="/icon.svg" alt=""><h1>${up ? 'Create your Lessn account' : 'Sign in to Lessn'}</h1>
      <p>${up ? 'Your name and class come from WebUntis. Your WebUntis password is only used once to confirm your class and is never saved.' : 'Manage your account, devices and data.'}</p></div>
    <div class="seg"><button class="${up ? '' : 'on'}" data-mode="signin">Sign in</button><button class="${up ? 'on' : ''}" data-mode="signup">Create account</button></div>
    <form id="f" autocomplete="on">
      ${up ? `<h3>1 · Your school</h3>
        ${S.school ? `<div class="pick"><b>${esc(S.school.name)}</b><small>${esc(S.school.address)}</small><button type="button" class="link" id="change-school">Change</button></div>`
        : `<input id="school-q" placeholder="School name or city" autocomplete="off"><div class="schools" id="schools"></div>`}
        <h3>2 · Your WebUntis login</h3>
        <input name="wu" placeholder="WebUntis username" autocomplete="off" required><input name="wp" type="password" placeholder="WebUntis password" autocomplete="off" required>
        <h3>3 · Your Lessn account</h3>` : ''}
      <input name="u" placeholder="Lessn username" autocomplete="username" autocapitalize="none" required>
      <input name="p" type="password" placeholder="${up ? 'Password (at least 8 characters)' : 'Password'}" autocomplete="${up ? 'new-password' : 'current-password'}" required>
      ${up ? '<input name="p2" type="password" placeholder="Repeat password" autocomplete="new-password" required>' : ''}
      ${S.error ? `<p class="err">${esc(S.error)}</p>` : ''}
      <button class="btn" ${S.busy ? 'disabled' : ''}>${S.busy ? 'One moment…' : up ? 'Create account' : 'Sign in'}</button>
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
    <div class="me"><span class="av" style="--c:${esc(/^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#5b6cff')}">${esc((m.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase())}</span>
      <div><h1>${esc(m.name)}</h1><p>${esc([`@${m.username}`, m.class, m.school].filter(Boolean).join(' · '))}</p>${m.status ? `<p class="hint">${esc(m.status)}</p>` : ''}</div></div>
    <h3>Profile</h3>
    <div class="form2">
      <label>Name<input id="e-name" value="${esc(m.name)}"></label>
      <label>Status<input id="e-status" value="${esc(m.status)}" placeholder="e.g. Studying for the maths test"></label>
      <label>About me<input id="e-bio" value="${esc(m.bio)}"></label>
      <label>Profile color<input id="e-color" type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#5b6cff')}"></label>
    </div>
    <button class="btn small" id="save">Save profile</button>
    <h3>Devices</h3>
    <div class="list">${S.sessions.map((s) => `<div class="li"><span><b>${esc(s.device || ({ android: 'Android phone', windows: 'Windows PC', web: 'Browser' }[s.platform]) || 'Device')}${s.current ? ' · this browser' : ''}</b><small>${esc([s.platform, s.version].filter(Boolean).join(' '))}${s.platform || s.version ? ' · ' : ''}${esc(new Date(s.last_used).toLocaleString())}</small></span>${s.current ? '' : `<button class="link" data-kick="${esc(s.id)}">Sign out</button>`}</div>`).join('')}</div>
    <h3>Password</h3>
    <div class="form2"><label>Current password<input id="pw-old" type="password" autocomplete="current-password"></label><label>New password<input id="pw-new" type="password" autocomplete="new-password"></label></div>
    <button class="btn small ghost" id="pw">Change password</button>
    <p class="hint">After a password change, sign in again in the app so your encrypted backup uses the new password.</p>
    <h3>Your data</h3>
    <div class="row"><button class="btn small ghost" id="export">Download my data</button><button class="btn small ghost" id="out">Sign out</button></div>
    <details class="danger"><summary>Delete account</summary><p>Deletes your account and everything saved for it on the server (synced data and files). Messages you sent stay in the chats.</p>
      <input id="del-pw" type="password" placeholder="Password to confirm" autocomplete="current-password"><button class="btn small danger" id="del">Delete my account</button></details>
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
