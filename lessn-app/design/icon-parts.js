// Lessn icon (flat): a white "L" whose foot flicks up into a check mark, with a small spark, on one solid color
exports.bg = `<rect width="1024" height="1024" fill="#6D4AFF"/>`;
const mark = (fill, spark) => `
  <path d="M372 250 V628 Q372 722 466 722 H556 L760 500" fill="none" stroke="${fill}" stroke-width="116" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M690 226 C699 272 714 287 760 296 C714 305 699 320 690 366 C681 320 666 305 620 296 C666 287 681 272 690 226 Z" fill="${spark}"/>`;
exports.fg = mark('#FFFFFF', '#FFD84D');
exports.mono = mark('#fff', '#fff');
