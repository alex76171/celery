// Lessn icon 5.3: a white "L" whose foot flicks up into a check mark (lessons done), with an AI spark
exports.bg = `
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FF8A4C"/><stop offset="0.42" stop-color="#FF3D7F"/><stop offset="1" stop-color="#6A4CFF"/>
    </linearGradient>
    <radialGradient id="h" cx="0.2" cy="0.1" r="0.8"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <radialGradient id="d" cx="0.9" cy="1.05" r="0.7"><stop offset="0" stop-color="#2B1A8F" stop-opacity=".55"/><stop offset="1" stop-color="#2B1A8F" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#g)"/>
  <rect width="1024" height="1024" fill="url(#d)"/>
  <rect width="1024" height="1024" fill="url(#h)"/>`;
const mark = (fill, spark) => `
  <path d="M372 250 V628 Q372 722 466 722 H556 L760 500" fill="none" stroke="${fill}" stroke-width="116" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M690 226 C699 272 714 287 760 296 C714 305 699 320 690 366 C681 320 666 305 620 296 C666 287 681 272 690 226 Z" fill="${spark}"/>`;
exports.fg = `
  <defs>
    <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="16" stdDeviation="20" flood-color="#3a0c50" flood-opacity=".35"/></filter>
    <linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#FFE9F2"/></linearGradient>
  </defs>
  <g filter="url(#s)">${mark('url(#w)', '#FFE27A')}</g>`;
exports.mono = mark('#fff', '#fff');
