// App updates: the newest build in builds/android, builds/windows and builds/ios is offered to the apps.
// Files are named like Lessn-5.0.0.apk / Lessn-Setup-5.0.0.exe / Lessn-5.0.0.ipa; notes and "required" live in builds/<platform>/releases.json.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { P, HttpError, send, sendFile, cmpVersion, readJson, writeJson, str } = require('./util');
const config = require('./config');

const PLATFORMS = { android: { dir: () => P.android, ext: '.apk' }, windows: { dir: () => P.windows, ext: '.exe' }, ios: { dir: () => P.ios, ext: '.ipa' } };
const versionOf = (file) => (/(\d+\.\d+\.\d+(?:[.-]\d+)?)/.exec(file) || [])[1] || null;

/** All builds of a platform, newest first. */
function builds(platform) {
  const pl = PLATFORMS[platform];
  if (!pl) return [];
  let files = [];
  try { files = fs.readdirSync(pl.dir()); } catch { return []; }
  const rel = readJson(path.join(pl.dir(), 'releases.json'), {});
  return files.filter((f) => f.toLowerCase().endsWith(pl.ext) && versionOf(f)).map((f) => {
    const st = fs.statSync(path.join(pl.dir(), f));
    const v = versionOf(f);
    return { file: f, version: v, size: st.size, date: st.mtime.getTime(), notes: rel[v]?.notes || '', required: !!rel[v]?.required, url: `/builds/${platform}/${encodeURIComponent(f)}` };
  }).sort((a, b) => cmpVersion(b.version, a.version));
}
function setRelease(platform, version, { notes, required }) {
  const pl = PLATFORMS[platform];
  if (!pl) throw new HttpError(400, 'Unknown platform');
  const f = path.join(pl.dir(), 'releases.json');
  const rel = readJson(f, {});
  rel[version] = { notes: str(notes ?? rel[version]?.notes, 4000), required: required ?? !!rel[version]?.required };
  writeJson(f, rel);
}
/** What an app of this version should do. */
function check(platform, version) {
  const list = builds(platform);
  const latest = list[0] || null;
  const min = config.get().minVersion?.[platform] || '0.0.0';
  const newer = latest && version && cmpVersion(latest.version, version) > 0;
  // required if the admin says so for any newer version, or the app is below the minimum version
  const required = !!version && (cmpVersion(version, min) < 0 || list.some((b) => b.required && cmpVersion(b.version, version) > 0));
  const notes = list.filter((b) => version && cmpVersion(b.version, version) > 0).map((b) => (b.notes ? `${b.version}: ${b.notes}` : '')).filter(Boolean).join('\n\n');
  return { platform, current: version || null, latest: latest?.version || null, update: !!newer, required: !!newer && required, blocked: cmpVersion(version || '0', min) < 0, minVersion: min, url: latest?.url || null, size: latest?.size || 0, notes };
}

function route(req, res, url) {
  const p = url.pathname;
  if (p === '/api/releases') {
    const pub = (pl) => builds(pl).map(({ file, version, size, date, notes, url }) => ({ file, version, size, date, notes, url }));
    return send(res, 200, { android: pub('android'), windows: pub('windows'), ios: pub('ios') });
  }
  if (p === '/api/updates') {
    if (!config.get().features.updates) return send(res, 200, { update: false });
    const platform = String(url.searchParams.get('platform') || req.headers['x-lessn-platform'] || '');
    if (!PLATFORMS[platform]) return send(res, 200, { update: false });
    return send(res, 200, check(platform, String(url.searchParams.get('version') || req.headers['x-lessn-version'] || '')));
  }
  const m = /^\/builds\/(android|windows|ios)\/([^/]+)$/.exec(p);
  if (m) {
    const name = decodeURIComponent(m[2]);
    if (!builds(m[1]).some((b) => b.file === name)) throw new HttpError(404, 'Build not found');
    return sendFile(req, res, path.join(PLATFORMS[m[1]].dir(), name), { download: true, cache: 'public, max-age=3600' });
  }
  const d = /^\/download\/(android|windows|ios)$/.exec(p);
  if (d) {
    const b = builds(d[1])[0];
    // iPhone without an .ipa on the server: the page that explains how to put the web app on the home screen
    if (!b && d[1] === 'ios') { res.writeHead(302, { Location: '/iphone' }); res.end(); return undefined; }
    if (!b) throw new HttpError(404, 'No build uploaded yet');
    res.writeHead(302, { Location: b.url }); res.end();
    return undefined;
  }
  throw new HttpError(404, 'Not found');
}

module.exports = { route, builds, check, setRelease, PLATFORMS, versionOf };
