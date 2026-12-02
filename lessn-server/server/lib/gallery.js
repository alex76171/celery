// Design gallery: everyone can download themes, layouts and full custom GUIs (custom.gui); signed-in users publish
// their own. Files live in public/design/<kind>s/<id>.gui, the index in the database.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { P, L, HttpError, ensureDir, str, send, readJsonBody, limit, writeJson, readJson } = require('./util');
const { one, all, run } = require('./db');
const config = require('./config');
const A = require('./accounts');

const KINDS = { theme: 'themes', layout: 'layouts', gui: 'guis' };
const itemOut = (r, likedBy) => ({
  id: r.id, kind: r.kind, name: r.name, description: r.description, author: r.author_name, preview: JSON.parse(r.preview || '{}'),
  downloads: r.downloads, likes: r.likes, featured: !!r.featured, created: r.created, liked: likedBy ? !!one('SELECT 1 FROM gallery_likes WHERE item_id = ? AND account_id = ?', r.id, likedBy) : false,
  url: `/design/${KINDS[r.kind]}/${r.id}.gui`,
});

/** Checks a custom.gui file: only known, harmless parts (colors, fonts, settings, layout lists). */
function cleanGui(g) {
  if (!g || typeof g !== 'object' || g.type !== 'lessn-gui') throw new HttpError(400, 'Not a Lessn .gui file');
  const json = JSON.stringify(g);
  if (json.length > 400 * 1024) throw new HttpError(413, 'The design file is too big (max 400 KB)');
  if (/<script|javascript:|on\w+\s*=/i.test(json)) throw new HttpError(400, 'Design files may not contain scripts');
  return { type: 'lessn-gui', version: Number(g.version) || 1, name: str(g.name, 60), author: str(g.author, 60), kind: g.kind, theme: g.theme || {}, layout: g.layout || {}, settings: g.settings || {} };
}

async function route(req, res, url) {
  if (!config.get().features.gallery) throw new HttpError(403, 'The design gallery is turned off on this server.');
  const p = url.pathname;
  const acc = A.authFrom(req, url, { optional: true });
  if (p === '/api/gallery' && req.method === 'GET') {
    const kind = KINDS[url.searchParams.get('kind')] ? url.searchParams.get('kind') : null;
    const q = str(url.searchParams.get('q'), 60);
    const sort = { new: 'created DESC', top: 'featured DESC, downloads DESC', likes: 'likes DESC' }[url.searchParams.get('sort')] || 'featured DESC, downloads DESC, created DESC';
    const rows = all(`SELECT * FROM gallery WHERE hidden = 0 ${kind ? 'AND kind = ?' : ''} ${q ? "AND (name LIKE ? ESCAPE '\\' OR author_name LIKE ? ESCAPE '\\')" : ''} ORDER BY ${sort} LIMIT 120`,
      ...[kind, q && `%${q.replace(/[\\%_]/g, '\\$&')}%`, q && `%${q.replace(/[\\%_]/g, '\\$&')}%`].filter(Boolean));
    return send(res, 200, { items: rows.map((r) => itemOut(r, acc?.id)) });
  }
  if (p === '/api/gallery' && req.method === 'POST') {
    if (!acc) throw new HttpError(401, 'Sign in with your Lessn account to publish');
    limit(`gal:${acc.id}`, config.get().limits.galleryPerDay || 10, 86400000, 'You published a lot today. Try again tomorrow.');
    const j = await readJsonBody(req, 512 * 1024);
    const kind = KINDS[j.kind] ? j.kind : 'gui';
    const gui = cleanGui(j.gui);
    const name = str(j.name || gui.name, 60);
    if (!name) throw new HttpError(400, 'Give it a name');
    const id = crypto.randomUUID();
    const rel = path.posix.join('public', 'design', KINDS[kind], `${id}.gui`);
    writeJson(path.join(P.root, rel), { ...gui, name, author: acc.name, kind, published: new Date().toISOString() });
    const preview = { bg: str(j.preview?.bg, 20), surface: str(j.preview?.surface, 20), accent: str(j.preview?.accent, 20), text: str(j.preview?.text, 20), font: str(j.preview?.font, 40) };
    run('INSERT INTO gallery (id, kind, name, description, author_id, author_name, file, preview, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, kind, name, str(j.description, 300), acc.id, acc.name, rel, JSON.stringify(preview), Date.now());
    L.info('gallery', `${acc.username} published ${kind} "${name}"`);
    return send(res, 200, { item: itemOut(one('SELECT * FROM gallery WHERE id = ?', id), acc.id) });
  }
  const m = /^\/api\/gallery\/([\w-]{36})(\/[a-z]+)?$/.exec(p);
  if (m) {
    const r = one('SELECT * FROM gallery WHERE id = ?', m[1]);
    if (!r || (r.hidden && !(acc && acc.id === r.author_id))) throw new HttpError(404, 'Not found');
    const sub = m[2] || '';
    if (sub === '' && req.method === 'GET') {
      run('UPDATE gallery SET downloads = downloads + 1 WHERE id = ?', r.id);
      return send(res, 200, { item: itemOut(r, acc?.id), gui: readJson(path.join(P.root, r.file), null) });
    }
    if (!acc) throw new HttpError(401, 'Sign in first');
    if (sub === '/like' && req.method === 'POST') {
      if (one('SELECT 1 FROM gallery_likes WHERE item_id = ? AND account_id = ?', r.id, acc.id)) run('DELETE FROM gallery_likes WHERE item_id = ? AND account_id = ?', r.id, acc.id);
      else run('INSERT INTO gallery_likes (item_id, account_id) VALUES (?, ?)', r.id, acc.id);
      run('UPDATE gallery SET likes = (SELECT COUNT(*) FROM gallery_likes WHERE item_id = ?) WHERE id = ?', r.id, r.id);
      return send(res, 200, { item: itemOut(one('SELECT * FROM gallery WHERE id = ?', r.id), acc.id) });
    }
    if (sub === '/report' && req.method === 'POST') {
      const j = await readJsonBody(req);
      run('INSERT INTO reports (by_id, kind, target, reason, created) VALUES (?, \'gallery\', ?, ?, ?)', acc.id, r.id, str(j.reason, 300), Date.now());
      return send(res, 200, { ok: true });
    }
    if (sub === '' && req.method === 'DELETE') {
      if (r.author_id !== acc.id && acc.role !== 'moderator') throw new HttpError(403, 'Only the author can delete it');
      removeItem(r);
      return send(res, 200, { ok: true });
    }
  }
  throw new HttpError(404, 'Not found');
}
function removeItem(r) {
  fs.rmSync(path.join(P.root, r.file), { force: true });
  run('DELETE FROM gallery WHERE id = ?', r.id);
  L.warn('gallery', `removed "${r.name}"`);
}
/** Puts the built-in example designs into public/design once, so the gallery is never empty. */
function seed() {
  for (const k of Object.values(KINDS)) ensureDir(path.join(P.design, k));
  for (const k of ['wallpapers', 'icons', 'fonts']) ensureDir(path.join(P.design, k));
  if (one('SELECT 1 FROM gallery LIMIT 1')) return;
  const ex = [
    ['theme', 'Midnight Ocean', 'Deep blue with cyan accents', { theme: { theme: 'ocean', accent: '#22d3ee', font: 'inter', radius: 18 } }, { bg: '#0b1626', surface: '#13233a', accent: '#22d3ee', text: '#e6f1ff' }],
    ['theme', 'Paper', 'Warm, calm and easy to read', { theme: { theme: 'paper', accent: '#c2410c', font: 'lora', radius: 10 } }, { bg: '#f6f1e7', surface: '#fffaf0', accent: '#c2410c', text: '#2b2118' }],
    ['layout', 'Focus Home', 'Home with only lessons, homework and tests', { layout: { home: ['now', 'homework', 'exams'] } }, { bg: '#f4f5f8', surface: '#ffffff', accent: '#4f6bff', text: '#111' }],
    ['gui', 'Neon Night', 'Dark neon look with a compact layout', { theme: { theme: 'neon', accent: '#a855f7', font: 'space', radius: 22, density: 'compact' }, layout: { home: ['now', 'checkin', 'homework', 'exams', 'focus'] } }, { bg: '#07060d', surface: '#151226', accent: '#a855f7', text: '#f3e8ff' }],
  ];
  for (const [kind, name, desc, body, preview] of ex) {
    const id = crypto.randomUUID();
    const rel = path.posix.join('public', 'design', KINDS[kind], `${id}.gui`);
    writeJson(path.join(P.root, rel), { type: 'lessn-gui', version: 1, kind, name, author: 'Lessn', settings: {}, theme: {}, layout: {}, ...body });
    run('INSERT INTO gallery (id, kind, name, description, author_name, file, preview, featured, created) VALUES (?, ?, ?, ?, \'Lessn\', ?, ?, 1, ?)', id, kind, name, desc, rel, JSON.stringify(preview), Date.now());
  }
  L.ok('gallery', 'added the example designs');
}

module.exports = { route, seed, removeItem, KINDS, itemOut };
