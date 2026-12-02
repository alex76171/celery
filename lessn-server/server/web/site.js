// Fills the website with live data from this server: newest versions, message of the day, design gallery.
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const color = (c, d) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : d);
(async () => {
  try {
    const info = await (await fetch('/api/info')).json();
    document.getElementById('srv-name').textContent = info.name || 'Lessn';
    if (info.motd) { const m = document.getElementById('motd'); m.textContent = info.motd; m.hidden = false; }
  } catch { /* offline */ }
  for (const pl of ['android', 'windows']) {
    try {
      const u = await (await fetch(`/api/updates?platform=${pl}&version=0.0.0`)).json();
      document.getElementById(`v-${pl}`).textContent = u.latest ? `Version ${u.latest}${u.size ? ` · ${(u.size / 1e6).toFixed(0)} MB` : ''}` : 'Coming soon';
      if (!u.latest) document.getElementById(`dl-${pl}`).classList.add('off');
    } catch { document.getElementById(`v-${pl}`).textContent = ''; }
  }
  try {
    const g = await (await fetch('/api/gallery?sort=top')).json();
    document.getElementById('gal').innerHTML = (g.items || []).slice(0, 12).map((x) => `<div class="g"><div class="g-prev" style="--pbg:${color(x.preview.bg, '#eee')};--psurf:${color(x.preview.surface, '#fff')};--pacc:${color(x.preview.accent, '#4f5bff')}"><i></i><i></i><i class="a"></i></div>
      <div class="g-info"><b>${esc(x.name)}</b><small>${esc(x.kind)} · by ${esc(x.author)} · ${x.downloads} downloads</small></div></div>`).join('') || '<p class="hint">No designs yet.</p>';
  } catch { document.getElementById('gal').innerHTML = '<p class="hint">The gallery is not available.</p>'; }
})();
