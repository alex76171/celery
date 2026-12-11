// Lessn admin panel. Everything shown is escaped (user data is never trusted), no inline scripts (strict CSP).
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const size = (n) => (n == null ? '' : n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
const when = (t) => (t ? new Date(t).toLocaleString() : '–');
const ago = (t) => { if (!t) return '–'; const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };

async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const r = await fetch(`/admin/api/${path}`, { method, credentials: 'same-origin', headers: { 'X-Admin-Request': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') { showLogin(); throw new Error(j.error || 'Sign in again'); }
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
let toastTimer;
function toast(msg, err = false) { const t = $('#toast'); t.textContent = msg; t.className = `toast show${err ? ' err' : ''}`; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = 'toast'; }, 3500); }
const fail = (e) => toast(e.message, true);
function modal(html) { $('#modal-body').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }

// ------------------------------------------------------------ login
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); $('#code').focus(); }
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#login-err').textContent = '';
  try { await api('login', { method: 'POST', body: { code: $('#code').value } }); $('#code').value = ''; start(); } catch (err) { $('#login-err').textContent = err.message; }
});
$('#logout').addEventListener('click', async () => { await api('logout', { method: 'POST' }).catch(() => {}); showLogin(); });
$('#modal-x').addEventListener('click', closeModal);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

// ------------------------------------------------------------ tabs
let tab = 'overview';
document.querySelectorAll('.side [data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; document.querySelectorAll('.side [data-tab]').forEach((x) => x.classList.toggle('on', x === b)); render(); }));
async function start() { $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); render(); }
async function render() {
  const main = $('#main');
  main.innerHTML = '<p class="mut">Loading…</p>';
  try { await VIEWS[tab](main); } catch (e) { main.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}

const VIEWS = {
  async overview(main) {
    const o = await api('overview');
    const up = Math.round(o.server.uptime / 60000);
    main.innerHTML = `<h2>Overview</h2>
      <div class="grid">
        ${[['Accounts', o.accounts], ['Active (7 days)', o.active7], ['Online now', o.online], ['Schools', o.schools], ['Classes', o.classes], ['Chats', o.convs], ['Messages', o.messages], ['Calls now', o.calls], ['Designs', o.gallery], ['Open reports', o.reports], ['Sign-ins', o.sessions], ['Blocked', o.banned]]
    .map(([k, v]) => `<div class="card stat"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}
      </div>
      <div class="two">
        <div><h3>Server</h3><div class="card">
          <p><b>${esc(o.server.name)}</b> · up ${up < 120 ? `${up} min` : `${Math.round(up / 60)} h`} · Node ${esc(o.server.node)} · ${size(o.server.memory)} RAM</p>
          <p class="mut">${esc(o.server.platform)} · ${esc(o.server.host)}<br>Root: <span class="mono">${esc(o.server.root)}</span></p>
          <p>Disk: data ${size(o.disk.data)} · builds ${size(o.disk.builds)} · designs ${size(o.disk.design)} · logs ${size(o.disk.logs)}</p>
          <p>Android: ${o.builds.android ? `<b>${esc(o.builds.android.version)}</b>` : '<span class="tag warn">no build</span>'} · Windows: ${o.builds.windows ? `<b>${esc(o.builds.windows.version)}</b>` : '<span class="tag warn">no build</span>'} · iPhone: ${o.builds.ios ? `<b>${esc(o.builds.ios.version)}</b>` : '<span class="tag">web app</span>'}</p>
        </div>
        <h3>Announcement to all apps</h3><div class="card">
          <textarea id="bc-text" style="min-height:80px" placeholder="e.g. Server maintenance tonight 22:00–22:30"></textarea>
          <label class="switch"><input type="checkbox" id="bc-motd" checked> Keep showing it (message of the day)</label>
          <div class="row"><button id="bc-send">Send</button><button class="ghost" id="bc-clear">Clear message of the day</button></div>
        </div></div>
        <div><h3>Newest accounts</h3><table><tr><th>User</th><th>Class</th><th>Joined</th></tr>
          ${o.newest.map((a) => `<tr><td><b>${esc(a.name)}</b><br><span class="mut">@${esc(a.username)}</span></td><td>${esc(a.class_name)}<br><span class="mut">${esc(a.school_name)}</span></td><td>${ago(a.created)}</td></tr>`).join('') || '<tr><td colspan="3" class="mut">No accounts yet</td></tr>'}</table></div>
      </div>`;
    $('#bc-send').onclick = async () => { try { const r = await api('broadcast', { method: 'POST', body: { text: $('#bc-text').value, motd: $('#bc-motd').checked } }); toast(`Sent to ${r.reached} online apps`); } catch (e) { fail(e); } };
    $('#bc-clear').onclick = async () => { try { await api('broadcast', { method: 'POST', body: { text: '', motd: true } }); toast('Cleared'); } catch (e) { fail(e); } };
  },

  async accounts(main, q = '') {
    const r = await api(`accounts?q=${encodeURIComponent(q)}`);
    main.innerHTML = `<h2>Accounts <span class="mut">(${r.total})</span></h2>
      <div class="toolbar"><input id="acc-q" placeholder="Search name, username, class, school…" value="${esc(q)}" style="max-width:420px"><button id="acc-go">Search</button><button class="ghost" id="acc-new">+ Create account</button></div>
      <table><tr><th>Name</th><th>School / class</th><th>Folder</th><th>Last seen</th><th></th></tr>
      ${r.accounts.map((a) => `<tr class="click" data-acc="${a.id}"><td><b>${esc(a.name)}</b> ${a.online ? '<span class="tag ok">online</span>' : ''}${a.banned ? '<span class="tag bad">blocked</span>' : ''}${a.role === 'moderator' ? '<span class="tag warn">moderator</span>' : ''}<br><span class="mut">@${esc(a.username)}</span></td>
        <td>${esc(a.school)} <span class="mut">(${esc(a.schoolNumber)})</span><br>${esc(a.class)}</td><td class="mono mut">${esc(a.folder)}</td><td>${ago(a.lastSeen)}</td><td>›</td></tr>`).join('') || '<tr><td colspan="5" class="mut">Nobody found</td></tr>'}</table>`;
    const go = () => VIEWS.accounts(main, $('#acc-q').value);
    $('#acc-go').onclick = go; $('#acc-q').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    main.querySelectorAll('[data-acc]').forEach((tr) => { tr.onclick = () => account(Number(tr.dataset.acc)); });
    $('#acc-new').onclick = () => {
      modal(`<h2>Create account</h2><p class="mut">For people without WebUntis (teachers, guests, testing). Students can also sign up themselves on the website or in the app.</p>
        <div class="two"><div><label>Username</label><input id="na-user" autocomplete="off"></div><div><label>Password (8+ characters)</label><input id="na-pass" type="text" autocomplete="off"></div>
        <div><label>Name</label><input id="na-name"></div><div><label>Role</label><select id="na-role"><option value="user">user</option><option value="moderator">moderator</option></select></div>
        <div><label>School number / name (folder)</label><input id="na-school" placeholder="e.g. 4245800"></div><div><label>School name</label><input id="na-sname"></div>
        <div><label>Class</label><input id="na-class" placeholder="e.g. 10a"></div></div>
        <button id="na-go" style="margin-top:14px">Create</button>`);
      $('#na-go').onclick = async () => {
        try {
          await api('accounts', { method: 'POST', body: { username: $('#na-user').value.trim(), password: $('#na-pass').value, name: $('#na-name').value.trim(), role: $('#na-role').value, schoolNo: $('#na-school').value.trim(), schoolName: $('#na-sname').value.trim(), className: $('#na-class').value.trim() } });
          closeModal(); toast('Account created'); VIEWS.accounts(main, q);
        } catch (e) { fail(e); }
      };
    };
  },

  async files(main, root = 'data', p = '/') {
    const r = await api(`fs?root=${root}&path=${encodeURIComponent(p)}`);
    const parts = p.split('/').filter(Boolean);
    main.innerHTML = `<h2>Data &amp; files</h2>
      <div class="toolbar">${['data', 'builds', 'public', 'logs'].map((x) => `<button class="${x === root ? '' : 'ghost'} small" data-root="${x}">${x}/</button>`).join('')}</div>
      <div class="toolbar crumbs"><button data-p="/">${esc(root)}</button>${parts.map((x, i) => `<button data-p="/${esc(parts.slice(0, i + 1).join('/'))}/">${esc(x)}</button>`).join('')}</div>
      <table><tr><th>Name</th><th>Size</th><th>Changed</th><th></th></tr>
      ${r.items.map((f) => `<tr class="click" data-name="${esc(f.name)}" data-dir="${f.dir ? 1 : 0}"><td>${f.dir ? '📁' : '📄'} ${esc(f.name)}</td><td>${f.dir ? '' : size(f.size)}</td><td>${when(f.modified)}</td><td><button class="small danger" data-del="${esc(f.name)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="mut">Empty</td></tr>'}</table>
      <p class="mut">Structure: data/&lt;school number&gt;/&lt;class&gt;/&lt;student&gt;/ · builds/android|windows|ios · public/design/…</p>`;
    main.querySelectorAll('[data-root]').forEach((b) => { b.onclick = () => VIEWS.files(main, b.dataset.root, '/'); });
    main.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => VIEWS.files(main, root, b.dataset.p); });
    main.querySelectorAll('tr[data-name]').forEach((tr) => {
      tr.onclick = (e) => {
        if (e.target.dataset.del) return;
        const next = `${p.replace(/\/?$/, '/')}${tr.dataset.name}`;
        if (tr.dataset.dir === '1') VIEWS.files(main, root, `${next}/`); else openFile(root, next);
      };
    });
    main.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (!confirm(`Delete ${b.dataset.del}? This can't be undone.`)) return; try { await api(`fs?root=${root}&path=${encodeURIComponent(`${p.replace(/\/?$/, '/')}${b.dataset.del}`)}`, { method: 'DELETE' }); VIEWS.files(main, root, p); } catch (e) { fail(e); } }; });
  },

  async updates(main) {
    const r = await api('builds');
    const list = (pl) => `<table><tr><th>Version</th><th>File</th><th>Size</th><th>Required</th><th>Notes</th><th></th></tr>
      ${r[pl].map((b, i) => `<tr><td><b>${esc(b.version)}</b>${i === 0 ? ' <span class="tag ok">newest</span>' : ''}</td><td class="mono">${esc(b.file)}</td><td>${size(b.size)}</td>
        <td><input type="checkbox" data-req="${pl}|${esc(b.version)}" ${b.required ? 'checked' : ''}></td><td><button class="small ghost" data-notes="${pl}|${esc(b.version)}">${b.notes ? 'Edit notes' : 'Add notes'}</button></td>
        <td><button class="small danger" data-delb="${pl}|${esc(b.file)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6" class="mut">No builds yet</td></tr>'}</table>`;
    main.innerHTML = `<h2>Updates</h2>
      <p class="mut">Apps check this server for a newer version. They show a popup with an Update button. "Required": the app keeps working, but online features (account, messenger, gallery, class) stop until it updates.</p>
      <div class="card"><h3 style="margin-top:0">Publish a new version</h3>
        <div class="two"><div><label>App file (Lessn-5.0.0.apk, Lessn-Setup-5.0.0.exe or Lessn-5.0.0.ipa)</label><input type="file" id="up-file" accept=".apk,.exe,.ipa"></div>
        <div><label>What's new</label><input id="up-notes" placeholder="New messenger, faster sync…"></div></div>
        <label class="switch"><input type="checkbox" id="up-req"> Required update</label>
        <button id="up-go">Upload &amp; publish</button> <span id="up-prog" class="mut"></span></div>
      <h3>Android</h3>${list('android')}<h3>Windows</h3>${list('windows')}<h3>iPhone / iPad</h3><p class="mut">.ipa files for installing with AltStore, Sideloadly or TestFlight. Without one, the website sends iPhones to the web app (Safari → Share → Add to Home Screen).</p>${list('ios')}
      <h3>Minimum versions</h3><div class="card"><p class="mut">Apps older than this lose the online features until they update.</p>
        <div class="row"><label>Android</label><input id="min-android" value="${esc(r.minVersion.android)}" style="max-width:140px"><label>Windows</label><input id="min-windows" value="${esc(r.minVersion.windows)}" style="max-width:140px"><label>iPhone</label><input id="min-ios" value="${esc(r.minVersion.ios || '0.0.0')}" style="max-width:140px"><label>Web</label><input id="min-web" value="${esc(r.minVersion.web)}" style="max-width:140px"><button id="min-save">Save</button></div></div>`;
    $('#up-go').onclick = async () => {
      const f = $('#up-file').files[0];
      if (!f) { toast('Choose a file first', true); return; }
      const pl = /\.apk$/i.test(f.name) ? 'android' : /\.exe$/i.test(f.name) ? 'windows' : /\.ipa$/i.test(f.name) ? 'ios' : null;
      if (!pl) { toast('Only .apk, .exe or .ipa', true); return; }
      $('#up-go').disabled = true; $('#up-prog').textContent = `Uploading ${size(f.size)}…`;
      try { await api(`builds/${pl}?name=${encodeURIComponent(f.name)}&notes=${encodeURIComponent($('#up-notes').value)}&required=${$('#up-req').checked ? 1 : 0}`, { method: 'PUT', raw: f, headers: { 'Content-Type': 'application/octet-stream' } }); toast('Published. Apps will see the update.'); VIEWS.updates(main); } catch (e) { fail(e); $('#up-go').disabled = false; $('#up-prog').textContent = ''; }
    };
    main.querySelectorAll('[data-req]').forEach((c) => { c.onchange = async () => { const [pl, v] = c.dataset.req.split('|'); try { await api(`builds/${pl}`, { method: 'PATCH', body: { version: v, required: c.checked } }); toast('Saved'); } catch (e) { fail(e); } }; });
    main.querySelectorAll('[data-notes]').forEach((b) => { b.onclick = async () => { const [pl, v] = b.dataset.notes.split('|'); const cur = r[pl].find((x) => x.version === v)?.notes || ''; const n = prompt(`What's new in ${v}?`, cur); if (n == null) return; try { await api(`builds/${pl}`, { method: 'PATCH', body: { version: v, notes: n } }); VIEWS.updates(main); } catch (e) { fail(e); } }; });
    main.querySelectorAll('[data-delb]').forEach((b) => { b.onclick = async () => { const [pl, f] = b.dataset.delb.split('|'); if (!confirm(`Delete ${f}?`)) return; try { await api(`builds/${pl}?file=${encodeURIComponent(f)}`, { method: 'DELETE' }); VIEWS.updates(main); } catch (e) { fail(e); } }; });
    $('#min-save').onclick = async () => { try { await api('config', { method: 'PUT', body: { minVersion: { android: $('#min-android').value.trim() || '0.0.0', windows: $('#min-windows').value.trim() || '0.0.0', ios: $('#min-ios').value.trim() || '0.0.0', web: $('#min-web').value.trim() || '0.0.0' } } }); toast('Saved'); } catch (e) { fail(e); } };
  },

  async settings(main) {
    const { config: c } = await api('config');
    const feats = Object.entries(c.features);
    main.innerHTML = `<h2>Settings</h2>
      <div class="two"><div class="card">
        <label>Server name</label><input id="s-name" value="${esc(c.name)}">
        <label>Public address (https://…)</label><input id="s-url" value="${esc(c.publicUrl)}" placeholder="https://lessn.example.org">
        <label>Message of the day (shown in every app)</label><input id="s-motd" value="${esc(c.motd)}">
        <label class="switch"><input type="checkbox" id="s-reg" ${c.registration ? 'checked' : ''}> New accounts allowed</label>
        <label class="switch"><input type="checkbox" id="s-verify" ${c.verifyUntis ? 'checked' : ''}> Check students with WebUntis (recommended — off means anyone can claim any class)</label>
        <label>Extra WebUntis hosts (comma separated)</label><input id="s-hosts" value="${esc((c.untisHosts || []).join(', '))}">
      </div><div class="card"><h3 style="margin-top:0">Features</h3>
        ${feats.map(([k, v]) => `<label class="switch"><input type="checkbox" data-feat="${esc(k)}" ${v ? 'checked' : ''}> ${esc(k)}</label>`).join('')}
        <p class="mut">Turned-off features are greyed out in the apps.</p>
        <label>Upload limit (MB)</label><input id="s-up" type="number" value="${esc(c.limits.uploadMb)}">
      </div></div>
      <button id="s-save" style="margin-top:14px">Save settings</button>
      <h3>Default app settings for new installs</h3>
      <p class="mut">JSON, e.g. <span class="mono">{ "theme": "material-dark", "accent": "#4f6bff", "lang": "de" }</span>. Apps apply these on their first start with this server.</p>
      <textarea id="s-defaults">${esc(JSON.stringify(c.defaults || {}, null, 2))}</textarea>
      <button id="s-def-save">Save defaults</button>
      <h3>Everything (advanced)</h3><textarea id="s-raw">${esc(JSON.stringify(c, null, 2))}</textarea><button id="s-raw-save" class="ghost">Save all as JSON</button>`;
    $('#s-save').onclick = async () => {
      const features = {}; main.querySelectorAll('[data-feat]').forEach((x) => { features[x.dataset.feat] = x.checked; });
      try { await api('config', { method: 'PUT', body: { name: $('#s-name').value, publicUrl: $('#s-url').value.trim(), motd: $('#s-motd').value, registration: $('#s-reg').checked, verifyUntis: $('#s-verify').checked, untisHosts: $('#s-hosts').value.split(',').map((x) => x.trim()).filter(Boolean), features, limits: { uploadMb: Number($('#s-up').value) || 25 } } }); toast('Saved'); } catch (e) { fail(e); }
    };
    $('#s-def-save').onclick = async () => { let d; try { d = JSON.parse($('#s-defaults').value || '{}'); } catch { toast('That is not valid JSON', true); return; } try { await api('config', { method: 'PUT', body: { defaults: d } }); toast('Defaults saved'); } catch (e) { fail(e); } };
    $('#s-raw-save').onclick = async () => { let d; try { d = JSON.parse($('#s-raw').value); } catch { toast('That is not valid JSON', true); return; } try { await api('config', { method: 'PUT', body: d }); toast('Saved'); VIEWS.settings(main); } catch (e) { fail(e); } };
  },

  async gallery(main) {
    const r = await api('gallery');
    main.innerHTML = `<h2>Design gallery</h2><table><tr><th>Name</th><th>Kind</th><th>Author</th><th>Downloads</th><th>Status</th><th></th></tr>
      ${r.items.map((g) => `<tr><td><span class="swatch" style="background:${esc(/^#[0-9a-f]{3,8}$/i.test(g.preview.accent) ? g.preview.accent : '#888')}"></span><b>${esc(g.name)}</b><br><span class="mut">${esc(g.description)}</span></td><td>${esc(g.kind)}</td><td>${esc(g.author)}</td><td>${g.downloads} · ♥ ${g.likes}</td>
        <td>${g.hidden ? '<span class="tag bad">hidden</span>' : '<span class="tag ok">public</span>'}${g.featured ? '<span class="tag warn">featured</span>' : ''}</td>
        <td class="row"><button class="small ghost" data-gtoggle="${g.id}|hidden|${g.hidden ? 0 : 1}">${g.hidden ? 'Show' : 'Hide'}</button><button class="small ghost" data-gtoggle="${g.id}|featured|${g.featured ? 0 : 1}">${g.featured ? 'Unfeature' : 'Feature'}</button><button class="small danger" data-gdel="${g.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6" class="mut">Nothing published yet</td></tr>'}</table>`;
    main.querySelectorAll('[data-gtoggle]').forEach((b) => { b.onclick = async () => { const [id, k, v] = b.dataset.gtoggle.split('|'); try { await api(`gallery/${id}`, { method: 'PATCH', body: { [k]: v === '1' } }); VIEWS.gallery(main); } catch (e) { fail(e); } }; });
    main.querySelectorAll('[data-gdel]').forEach((b) => { b.onclick = async () => { if (!confirm('Delete this design?')) return; try { await api(`gallery/${b.dataset.gdel}`, { method: 'DELETE' }); VIEWS.gallery(main); } catch (e) { fail(e); } }; });
  },

  async messenger(main) {
    const [c, r] = await Promise.all([api('convs'), api('reports')]);
    main.innerHTML = `<h2>Messenger &amp; reports</h2>
      <h3>Reports</h3><table><tr><th>When</th><th>By</th><th>What</th><th>Reason</th><th></th></tr>
      ${r.reports.map((x) => `<tr><td>${ago(x.created)}</td><td>@${esc(x.username)}</td><td>${x.message ? `Message by @${esc(x.message.username)}: “${esc(x.message.text).slice(0, 200)}”${x.message.deleted ? ' <span class="tag">deleted</span>' : ''}` : `${esc(x.kind)} ${esc(x.target)}`}</td><td>${esc(x.reason)}</td>
        <td class="row">${x.done ? '<span class="tag ok">done</span>' : `${x.message && !x.message.deleted ? `<button class="small danger" data-mdel="${x.message.id}">Delete message</button>` : ''}<button class="small ghost" data-rdone="${x.id}">Done</button>`}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">No reports</td></tr>'}</table>
      <h3>Chats</h3><table><tr><th>Name</th><th>Kind</th><th>Members</th><th>Messages</th><th>Last activity</th></tr>
      ${c.convs.map((x) => `<tr><td>${esc(x.name || (x.kind === 'dm' ? 'Direct chat' : ''))}</td><td>${esc(x.kind)}</td><td>${x.members}</td><td>${x.messages}</td><td>${ago(x.updated)}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">No chats yet</td></tr>'}</table>
      <p class="mut">Message contents are private. You only see them when someone reports a message.</p>`;
    main.querySelectorAll('[data-mdel]').forEach((b) => { b.onclick = async () => { try { await api(`messages/${b.dataset.mdel}`, { method: 'DELETE' }); VIEWS.messenger(main); } catch (e) { fail(e); } }; });
    main.querySelectorAll('[data-rdone]').forEach((b) => { b.onclick = async () => { try { await api(`reports/${b.dataset.rdone}`, { method: 'PATCH' }); VIEWS.messenger(main); } catch (e) { fail(e); } }; });
  },

  async logs(main, level = '', q = '') {
    const r = await api(`logs?level=${level}&q=${encodeURIComponent(q)}`);
    main.innerHTML = `<h2>Logs</h2><div class="toolbar"><select id="lg-level" style="max-width:160px">${['', 'info', 'ok', 'warn', 'error', 'admin', 'http'].map((l) => `<option value="${l}" ${l === level ? 'selected' : ''}>${l || 'all levels'}</option>`).join('')}</select>
      <input id="lg-q" placeholder="Filter…" value="${esc(q)}" style="max-width:300px"><button id="lg-go">Refresh</button><label class="switch"><input type="checkbox" id="lg-auto"> live</label></div>
      <div class="log mono" id="lg">${r.lines.map((l) => `<div class="${esc(l.level)}">${esc(l.msg)}</div>`).join('')}</div>
      <p class="mut">Log files: ${r.files.map((f) => esc(f)).join(' · ') || '–'} (Data &amp; files → logs/)</p>`;
    const el = $('#lg'); el.scrollTop = el.scrollHeight;
    const go = () => VIEWS.logs(main, $('#lg-level').value, $('#lg-q').value);
    $('#lg-go').onclick = go;
    clearInterval(VIEWS.logTimer);
    $('#lg-auto').onchange = (e) => { clearInterval(VIEWS.logTimer); if (e.target.checked) VIEWS.logTimer = setInterval(async () => { if (tab !== 'logs') { clearInterval(VIEWS.logTimer); return; } const x = await api(`logs?level=${$('#lg-level').value}&q=${encodeURIComponent($('#lg-q').value)}`); el.innerHTML = x.lines.map((l) => `<div class="${esc(l.level)}">${esc(l.msg)}</div>`).join(''); el.scrollTop = el.scrollHeight; }, 3000); };
  },

  async security(main) {
    main.innerHTML = `<h2>Security</h2><div class="card" style="max-width:520px">
      <h3 style="margin-top:0">Change the admin code</h3>
      <label>Current code</label><input type="password" id="c-old" autocomplete="current-password">
      <label>New code (at least 16 characters)</label><input type="password" id="c-new" autocomplete="new-password">
      <label>Repeat</label><input type="password" id="c-new2" autocomplete="new-password">
      <button id="c-save" style="margin-top:12px">Change code</button>
      <p class="mut">All admin sessions end after the change. Lost the code? Stop the server, delete <span class="mono">server/config/admin.json</span>, start again — a new code appears in the log.</p></div>
      <div class="card" style="max-width:520px;margin-top:14px"><h3 style="margin-top:0">How the admin panel is protected</h3>
      <ul class="mut"><li>The code is only stored as a scrypt hash.</li><li>5 tries per 15 minutes per network, lock after 10 wrong codes.</li><li>Session cookie: HttpOnly, SameSite=Strict, only for /admin, 8 hours.</li><li>Every request needs a special header (blocks other websites).</li><li>Strict Content-Security-Policy, no inline scripts, all data escaped.</li><li>Every admin action is written to the log.</li><li>Use https (e.g. Caddy or Cloudflare) so the code is never sent in plain text.</li></ul></div>`;
    $('#c-save').onclick = async () => {
      if ($('#c-new').value !== $('#c-new2').value) { toast('The new codes are not the same', true); return; }
      try { await api('code', { method: 'POST', body: { current: $('#c-old').value, code: $('#c-new').value } }); toast('Changed. Sign in with the new code.'); showLogin(); } catch (e) { fail(e); }
    };
  },
};

// ------------------------------------------------------------ one account
async function account(id) {
  const r = await api(`accounts/${id}`);
  const a = r.account;
  modal(`<h2>${esc(a.name)} <span class="mut">@${esc(a.username)}</span></h2>
    <p>${esc(a.school)} (${esc(a.schoolNumber)}) · class <b>${esc(a.class)}</b> · ${a.online ? '<span class="tag ok">online</span>' : `last seen ${ago(a.lastSeen)}`} · joined ${when(a.created)}</p>
    <p class="mono mut">${esc(a.folder)} · WebUntis ${esc(a.untisHost)} · last IP ${esc(a.lastIp)}</p>
    <div class="row">
      <button class="${a.banned ? '' : 'danger'} small" data-a="ban">${a.banned ? 'Unblock' : 'Block'}</button>
      <button class="ghost small" data-a="role">${a.role === 'moderator' ? 'Remove moderator' : 'Make moderator'}</button>
      <button class="ghost small" data-a="rename">Rename</button>
      <button class="ghost small" data-a="class">Change class</button>
      <button class="ghost small" data-a="pw">Reset password</button>
      <button class="ghost small" data-a="untis">Allow new WebUntis link</button>
      <button class="ghost small" data-a="logout">Sign out everywhere</button>
      <button class="danger small" data-a="delete">Delete account</button>
    </div>
    <h3>Devices</h3><table><tr><th>Device</th><th>App</th><th>Last used</th><th>IP</th></tr>${r.sessions.map((s) => `<tr><td>${esc(s.device || '–')}</td><td>${esc(s.platform)} ${esc(s.version)}</td><td>${ago(s.last_used)}</td><td class="mono">${esc(s.ip)}</td></tr>`).join('') || '<tr><td colspan="4" class="mut">Not signed in anywhere</td></tr>'}</table>
    <h3>Files in the folder</h3><table><tr><th>File</th><th>Size</th></tr>${r.files.map((f) => `<tr class="click" data-f="${esc(f.path)}"><td class="mono">${esc(f.path)}</td><td>${size(f.size)}</td></tr>`).join('')}</table>
    <h3>Chats</h3><p>${r.convs.map((c) => `${esc(c.name || c.kind)} <span class="tag">${esc(c.role)}</span>`).join(' ') || '–'} · ${r.messages} messages sent</p>
    <div id="acc-file"></div>`);
  const body = $('#modal-body');
  body.querySelectorAll('[data-f]').forEach((tr) => { tr.onclick = async () => { const f = await api(`accounts/${id}/file?path=${encodeURIComponent(tr.dataset.f)}`).catch(fail); if (!f) return; $('#acc-file').innerHTML = `<h3>${esc(f.path)}</h3>${f.text != null ? `<pre class="log">${esc(prettyJson(f.text))}</pre>` : f.base64 ? `<div class="preview"><img alt="" src="data:image/png;base64,${esc(f.base64)}"></div>` : '<p class="mut">Binary file</p>'}`; }; });
  const patch = async (b, msg) => { try { const x = await api(`accounts/${id}`, { method: 'PATCH', body: b }); if (x.tempPassword) alert(`New temporary password for @${a.username}:\n\n${x.tempPassword}\n\nTell it to the student; they can change it in the app (Account).`); toast(msg || 'Saved'); account(id); } catch (e) { fail(e); } };
  body.querySelectorAll('[data-a]').forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.a;
      if (k === 'ban') patch({ banned: !a.banned }, a.banned ? 'Unblocked' : 'Blocked and signed out');
      if (k === 'role') patch({ role: a.role === 'moderator' ? 'user' : 'moderator' });
      if (k === 'rename') { const n = prompt('Name', a.name); if (n) patch({ name: n }); }
      if (k === 'class') { const n = prompt('Class', a.class); if (n) patch({ className: n }); }
      if (k === 'pw' && confirm(`Reset the password of @${a.username}? They are signed out everywhere.`)) patch({ resetPassword: true });
      if (k === 'untis' && confirm('Allow this WebUntis login to create a new Lessn account?')) patch({ resetUntis: true });
      if (k === 'logout') { try { await api(`accounts/${id}/logout`, { method: 'POST' }); toast('Signed out everywhere'); } catch (e) { fail(e); } }
      if (k === 'delete' && confirm(`Delete @${a.username} and the whole folder ${a.folder}? This can't be undone.`)) { try { await api(`accounts/${id}`, { method: 'DELETE' }); closeModal(); toast('Deleted'); render(); } catch (e) { fail(e); } }
    };
  });
}
async function openFile(root, p) {
  const f = await api(`fs?root=${root}&path=${encodeURIComponent(p)}`).catch(fail);
  if (!f) return;
  modal(`<h2 class="mono">${esc(root)}${esc(p)}</h2><p class="mut">${size(f.size)}</p>
    ${f.text != null ? `<textarea id="fe-text">${esc(f.text)}</textarea><div class="row"><button id="fe-save">Save</button></div>` : `<p><a class="mono" href="/admin/api/fs?root=${esc(root)}&path=${encodeURIComponent(p)}&download=1">Download</a></p>`}`);
  $('#fe-save')?.addEventListener('click', async () => { try { await api(`fs?root=${root}&path=${encodeURIComponent(p)}`, { method: 'PUT', body: { text: $('#fe-text').value } }); toast('Saved'); } catch (e) { fail(e); } });
}
const prettyJson = (t) => { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } };

// ------------------------------------------------------------ start: are we signed in?
api('overview').then(start).catch(showLogin);
