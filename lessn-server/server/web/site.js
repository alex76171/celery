// Website: animations (reveal on scroll, header, menu) and live data from this server (versions, releases, designs).
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const color = (c, d) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : d);
const mb = (n) => `${(n / 1e6).toFixed(n > 1e8 ? 0 : 1)} MB`;
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const getJson = async (u) => (await fetch(u)).json();
const $ = (s) => document.querySelector(s);

// ------------------------------------------------------------ animations
const io = 'IntersectionObserver' in window ? new IntersectionObserver((list) => {
  for (const e of list) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }) : null;
function watch(root = document) { root.querySelectorAll('.reveal:not(.in), .chat-demo:not(.in)').forEach((el) => (io ? io.observe(el) : el.classList.add('in'))); }
watch();
const header = $('#top');
addEventListener('scroll', () => header?.classList.toggle('scrolled', scrollY > 10), { passive: true });
$('#menu-btn')?.addEventListener('click', () => $('#nav')?.classList.toggle('open'));
document.querySelectorAll('#nav a').forEach((a) => a.addEventListener('click', () => $('#nav')?.classList.remove('open')));
// the phone tilts a little with the mouse
const phone = $('.phone');
if (phone && matchMedia('(pointer: fine)').matches) {
  addEventListener('mousemove', (e) => {
    const x = (e.clientX / innerWidth - 0.5) * 8; const y = (e.clientY / innerHeight - 0.5) * -8;
    phone.style.transform = `perspective(900px) rotateY(${x}deg) rotateX(${y}deg) rotate(-3deg)`;
  }, { passive: true });
}

// ------------------------------------------------------------ live data
(async () => {
  try {
    const info = await getJson('/api/info');
    $('#srv-name').textContent = info.name || 'Lessn';
    if (info.version && $('#ver')) $('#ver').textContent = info.version;
    if (info.motd) { const m = $('#motd'); m.textContent = info.motd; m.hidden = false; }
  } catch { /* offline */ }
  // downloads always point at the newest release; the version is shown when one is there
  try {
    const r = await getJson('/api/releases');
    for (const pl of ['android', 'windows', 'ios']) {
      const b = r[pl]?.[0];
      if (b && $(`#v-${pl}`)) $(`#v-${pl}`).textContent = pl === 'ios' ? `Home screen app · .ipa ${b.version}` : `Version ${b.version} · ${mb(b.size)}`;
    }
    const rows = [...(r.android || []).map((b) => ({ ...b, pl: 'Android', ic: 'android' })), ...(r.windows || []).map((b) => ({ ...b, pl: 'Windows', ic: 'windows' })), ...(r.ios || []).map((b) => ({ ...b, pl: 'iPhone', ic: 'apple' }))].sort((a, b) => b.date - a.date).slice(0, 12);
    $('#rel').innerHTML = rows.length ? rows.map((b, i) => `<div class="rel-row">
        <div class="rel-v"><b>${esc(b.version)}</b>${i === 0 ? '<em>newest</em>' : ''}<small><svg class="i"><use href="/icons.svg#${b.ic}"/></svg> ${esc(b.pl)} · ${esc(day(b.date))} · ${esc(mb(b.size))}</small></div>
        <p>${b.notes ? esc(b.notes) : '<span class="hint">No notes</span>'}</p>
        <a class="btn small ghost" href="${esc(b.url)}"><svg class="i"><use href="/icons.svg#download"/></svg>Download</a></div>`).join('')
      : '<p class="hint center">The first release will appear here.</p>';
  } catch { $('#rel').innerHTML = '<p class="hint center">Releases are not available right now.</p>'; }
  try {
    const g = await getJson('/api/gallery?sort=top');
    $('#gal').innerHTML = (g.items || []).slice(0, 12).map((x) => `<div class="g"><div class="g-prev" style="--pbg:${color(x.preview.bg, '#eee')};--psurf:${color(x.preview.surface, '#fff')};--pacc:${color(x.preview.accent, '#6d4aff')}"><i></i><i></i><i class="a"></i></div>
      <div class="g-info"><b>${esc(x.name)}</b><small>${esc(x.kind)} · by ${esc(x.author)} · ${x.downloads} downloads</small></div></div>`).join('') || '<p class="hint center">No designs yet. Publish the first one from the app!</p>';
  } catch { $('#gal').innerHTML = '<p class="hint center">The gallery is not available.</p>'; }
})();
