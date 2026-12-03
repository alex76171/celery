// Fills the website with live data from this server: newest versions, releases, message of the day, stats, designs.
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const color = (c, d) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : d);
const mb = (n) => `${(n / 1e6).toFixed(n > 1e8 ? 0 : 1)} MB`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const getJson = async (u) => (await fetch(u)).json();
(async () => {
  try {
    const info = await getJson('/api/info');
    document.getElementById('srv-name').textContent = info.name || 'Lessn';
    if (info.motd) { const m = document.getElementById('motd'); m.textContent = info.motd; m.hidden = false; }
  } catch { /* offline */ }
  // downloads always point at the newest release; the version is shown when one is there
  try {
    const r = await getJson('/api/releases');
    for (const pl of ['android', 'windows']) {
      const b = r[pl]?.[0];
      if (b) document.getElementById(`v-${pl}`).textContent = `Version ${b.version} · ${mb(b.size)}`;
    }
    const rows = [...(r.android || []).map((b) => ({ ...b, pl: 'Android' })), ...(r.windows || []).map((b) => ({ ...b, pl: 'Windows' }))]
      .sort((a, b) => b.date - a.date);
    document.getElementById('rel').innerHTML = rows.length ? rows.map((b, i) => `<div class="rel-row">
        <div class="rel-v"><b>${esc(b.version)}</b>${i === 0 ? '<em>newest</em>' : ''}<small>${esc(b.pl)} · ${esc(day(b.date))} · ${esc(mb(b.size))}</small></div>
        <p>${b.notes ? esc(b.notes) : '<span class="hint">No notes</span>'}</p>
        <a class="btn small ghost" href="${esc(b.url)}">Download</a></div>`).join('')
      : '<p class="hint">The first release will appear here.</p>';
  } catch { document.getElementById('rel').innerHTML = '<p class="hint">Releases are not available right now.</p>'; }
  try {
    const g = await getJson('/api/gallery?sort=top');
    document.getElementById('gal').innerHTML = (g.items || []).slice(0, 12).map((x) => `<div class="g"><div class="g-prev" style="--pbg:${color(x.preview.bg, '#eee')};--psurf:${color(x.preview.surface, '#fff')};--pacc:${color(x.preview.accent, '#4f5bff')}"><i></i><i></i><i class="a"></i></div>
      <div class="g-info"><b>${esc(x.name)}</b><small>${esc(x.kind)} · by ${esc(x.author)} · ${x.downloads} downloads</small></div></div>`).join('') || '<p class="hint">No designs yet.</p>';
    const st = document.getElementById('stats');
    if (st && g.items?.length) st.innerHTML = `<span><b>${g.items.length}</b> designs</span><span><b>9</b> languages</span><span><b>3</b> platforms</span>`;
  } catch { document.getElementById('gal').innerHTML = '<p class="hint">The gallery is not available.</p>'; }
})();
