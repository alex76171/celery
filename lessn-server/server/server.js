#!/usr/bin/env node
// =====================================================================================================
//  Lessn Server — the online part of the Lessn app.
//
//  Folders (all made on the first start):
//    data/<school number>/<class>/<student>/   everything of a student that the school server can't keep:
//                                               profile.json, sync/ (app data, customization, encrypted backups), files/
//    data/<school number>/<class>/class.json   homework and tests shared in the class
//    builds/android/ , builds/windows/ , builds/ios/   app versions (Lessn-5.0.0.apk, Lessn-Setup-5.0.0.exe, Lessn-5.0.0.ipa) + releases.json
//    server/server.js                           this file;  server/web/ the website + web app;  server/admin/ the admin panel
//    server/config/  server/db/  server/logs/   settings + admin code, the index database, logs
//    public/design/  themes/ layouts/ guis/ wallpapers/ icons/ fonts/   the public design gallery
//
//  Start:   node server/server.js            (Node.js 22.13 or newer, no packages needed)
//  Options: PORT=8788  LESSN_ROOT=/path/to/root  LESSN_TRUST_PROXY=1 (behind nginx/Caddy/Cloudflare)
// =====================================================================================================
'use strict';
process.removeAllListeners('warning');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const U = require('./lib/util');
const { P, L, HttpError, send, sendFile, cmpVersion } = U;

const VERSION = '5.5.3';
const PORT = Number(process.env.PORT || 8788);

// ------------------------------------------------------------ 1. folders
function setupFolders() {
  const made = [];
  const need = [P.data, P.android, P.windows, P.ios, P.web, path.join(P.web, 'app'), P.admin, P.config, P.db, P.logs, ...U.DESIGN_KINDS.map((k) => path.join(P.design, k))];
  for (const d of need) if (!fs.existsSync(d)) { U.ensureDir(d); made.push(path.relative(P.root, d) || '.'); }
  for (const pl of ['android', 'windows', 'ios']) {
    const f = path.join(P.builds, pl, 'releases.json');
    if (!fs.existsSync(f)) U.writeJson(f, {});
  }
  const readme = path.join(P.data, 'README.txt');
  if (!fs.existsSync(readme)) fs.writeFileSync(readme, 'Student data: data/<school number>/<class>/<student>/\n  profile.json   name, class, school (no password)\n  sync/          the app data (homework, notes, chats, settings, customization; logins and AI keys only encrypted)\n  files/         files sent in the messenger\ndata/<school number>/<class>/class.json   homework and tests shared in the class\n');
  if (made.length) L.ok('setup', `created folders: ${made.join(', ')}`);
  else L.info('setup', 'all folders present');
}

// ------------------------------------------------------------ 2. start everything up
L.info('start', `Lessn Server ${VERSION} · Node ${process.version} · ${os.type()} ${os.release()}`);
L.info('start', `root folder: ${P.root}`);
const nodeOk = cmpVersion(process.versions.node, '22.13.0') >= 0;
if (!nodeOk) { L.error('start', `Node.js ${process.versions.node} is too old. Install Node.js 22.13 or newer from https://nodejs.org`); process.exit(1); }
setupFolders();
const config = require('./lib/config');
const cfg = config.load();
config.ensureAdminCode();
require('./lib/db');
const accounts = require('./lib/accounts');
const messenger = require('./lib/messenger');
const gallery = require('./lib/gallery');
const updates = require('./lib/updates');
const admin = require('./lib/admin');
const { proxy, jarFor } = require('./lib/proxy');
gallery.seed();
const webApp = path.join(P.web, 'app', 'index.html');
if (!fs.existsSync(path.join(P.web, 'index.html'))) L.warn('web', 'server/web/index.html is missing: the website is empty (copy it from the Lessn download)');
if (!fs.existsSync(webApp)) L.warn('web', 'server/web/app/index.html is missing: the web app is not available (build it with lessn-web/build.mjs --server)');
for (const pl of ['android', 'windows', 'ios']) {
  const b = updates.builds(pl)[0];
  if (b) L.info('builds', `${pl}: newest ${b.version} (${(b.size / 1e6).toFixed(1)} MB)`);
  else if (pl === 'ios') L.info('builds', 'ios: no .ipa in builds/ios/ (iPhones use the web app from the home screen)');
  else L.warn('builds', `${pl}: no build in builds/${pl}/ yet (apps won't get updates)`);
}
L.info('config', `features: ${Object.entries(cfg.features).map(([k, v]) => `${k}${v ? '' : ' OFF'}`).join(', ')} · new accounts ${cfg.registration ? 'open' : 'closed'} · WebUntis check ${cfg.verifyUntis ? 'on' : 'OFF'}`);

// ------------------------------------------------------------ 3. requests
const OPEN_API = new Set(['/api/info', '/api/updates', '/api/health', '/api/releases']);
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname.replace(/\/{2,}/g, '/');
  if (req.method === 'OPTIONS') { res.writeHead(204, U.CORS); return res.end(); }

  // ---- API
  if (p.startsWith('/api/')) {
    const c = config.get();
    if (p === '/api/info' || p === '/api/health') {
      return send(res, 200, { app: 'lessn-server', version: VERSION, name: c.name, motd: c.motd, features: c.features, registration: c.registration, defaults: c.defaults, minVersion: c.minVersion, time: Date.now() });
    }
    // apps that are too old lose the online features until they update
    const v = String(req.headers['x-lessn-version'] || ''); const pl = String(req.headers['x-lessn-platform'] || '');
    if (!OPEN_API.has(p) && v && c.minVersion?.[pl] && cmpVersion(v, c.minVersion[pl]) < 0) {
      return send(res, 426, { error: 'Please update Lessn to use this.', update: updates.check(pl, v) }, { 'X-Lessn-Update': '1' });
    }
    if (p === '/api/updates' || p === '/api/releases') return updates.route(req, res, url);
    if (p.startsWith('/api/account') || p === '/api/schools' || p === '/api/sync' || p.startsWith('/api/class') || p === '/api/users') {
      if (!c.features.accounts) throw new HttpError(403, 'Accounts are turned off on this server.');
      return accounts.route(req, res, url);
    }
    if (p.startsWith('/api/gallery')) return gallery.route(req, res, url);
    if (p === '/api/events' || p.startsWith('/api/link/') || p.startsWith('/api/convs') || p.startsWith('/api/messages') || p.startsWith('/api/files')) return messenger.route(req, res, url);
    throw new HttpError(404, 'Not found');
  }
  if (p === '/admin' || p.startsWith('/admin/')) return admin.route(req, res, url);
  if (p.startsWith('/builds/') || p.startsWith('/download/')) return updates.route(req, res, url);
  if (p === '/proxy') {
    if (!config.get().features.webapp) throw new HttpError(403, 'The web app is turned off on this server.');
    if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed');
    return proxy(req, res);
  }
  // ---- public design files
  if (p.startsWith('/design/')) return sendFile(req, res, U.inside(P.design, decodeURIComponent(p.slice('/design'.length))), { cache: 'public, max-age=3600' });
  // ---- web app
  if (p === '/app' || p === '/app/' || p === '/app/index.html') {
    if (!config.get().features.webapp || !fs.existsSync(webApp)) throw new HttpError(404, 'The web app is not available on this server.');
    jarFor(req, res);
    // installable on iPhone / Android from the browser ("Add to Home Screen"): manifest, real icon, offline cache
    const head = '<head><script>window.__LESSN_PROXY="/proxy";window.__LESSN_SERVER=location.origin</script>'
      + '<link rel="manifest" href="/app-manifest.json"><link rel="apple-touch-icon" href="/app-icon-180.png">'
      + '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">'
      + '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Lessn">'
      + '<script>if("serviceWorker" in navigator)addEventListener("load",function(){navigator.serviceWorker.register("/app-sw.js",{scope:"/app"}).catch(function(){})})</script>';
    const html = fs.readFileSync(webApp, 'utf8').replace(/<link rel="apple-touch-icon"[^>]*>/g, '').replace(/<meta name="apple-mobile-web-app-capable"[^>]*>/g, '').replace('<head>', head);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(html);
  }
  // ---- website
  const rel = p === '/' ? 'index.html' : decodeURIComponent(p.slice(1));
  const f = U.inside(P.web, rel);
  if (fs.existsSync(f) && fs.statSync(f).isFile() && !rel.startsWith('app/')) return sendFile(req, res, f, { cache: /\.html$|app-sw\.js$|app-manifest\.json$/.test(f) ? 'no-cache' : 'public, max-age=3600' });
  if (fs.existsSync(`${f}.html`)) return sendFile(req, res, `${f}.html`, { cache: 'no-cache' });
  throw new HttpError(404, 'Not found');
}

const server = http.createServer((req, res) => {
  const t0 = Date.now();
  res.on('finish', () => {
    if (req.url.startsWith('/api/events')) return;
    const ms = Date.now() - t0;
    if (res.statusCode >= 500) L.error('http', `${req.method} ${req.url.split('?')[0]} ${res.statusCode} ${ms}ms`);
    else if (process.env.LESSN_LOG_HTTP === '1' || res.statusCode >= 400) L.http('http', `${req.method} ${req.url.split('?')[0]} ${res.statusCode} ${ms}ms ${U.clientIp(req)}`);
  });
  handle(req, res).catch((e) => {
    if (!(e instanceof HttpError)) L.error('http', `${req.method} ${req.url.split('?')[0]}: ${e.stack || e.message}`);
    send(res, e.status || 500, { error: e instanceof HttpError ? e.message : 'Server error' });
  });
});
server.requestTimeout = 0; // live events and big uploads
server.headersTimeout = 60000;
server.on('error', (e) => { L.error('start', e.code === 'EADDRINUSE' ? `port ${PORT} is already in use. Start with another port: PORT=8788 node server/server.js` : e.message); process.exit(1); });

// old sign-ins (unused for 180 days) and old deleted class entries are cleaned up once a day
const { run } = require('./lib/db');
setInterval(() => { const r = run('DELETE FROM sessions WHERE last_used < ?', Date.now() - 180 * 86400000); if (r.changes) L.info('cleanup', `removed ${r.changes} old sign-ins`); }, 86400000).unref();

if (require.main === module) {
  server.listen(PORT, () => {
    L.ok('start', `ready on port ${PORT}`);
    L.info('start', `website        http://localhost:${PORT}/`);
    L.info('start', `web app        http://localhost:${PORT}/app`);
    L.info('start', `admin panel    http://localhost:${PORT}/admin   (code: see the start log or server/config/ADMIN-CODE.txt)`);
    if (config.get().publicUrl) L.info('start', `public address: ${config.get().publicUrl}`);
  });
}
process.on('SIGINT', () => { L.info('stop', 'shutting down'); server.close(); process.exit(0); });
process.on('SIGTERM', () => { L.info('stop', 'shutting down'); server.close(); process.exit(0); });
process.on('uncaughtException', (e) => L.error('crash', e.stack || e.message));
process.on('unhandledRejection', (e) => L.error('crash', String(e?.stack || e)));

module.exports = { server, VERSION };
