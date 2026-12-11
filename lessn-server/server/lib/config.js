// Server settings (server/config/config.json) and the admin code (server/config/admin.json).
// Everything here can be changed in the admin panel.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { P, L, readJson, writeJson, ensureDir, hashSecret } = require('./util');

const DEFAULTS = {
  name: 'Lessn',
  publicUrl: 'https://debian.tailc38929.ts.net', // the address everyone uses
  motd: '',                   // message shown in every app (announcement)
  registration: true,         // new Lessn accounts allowed
  verifyUntis: true,          // accounts are checked with the school's WebUntis (recommended)
  untisHosts: [],             // extra WebUntis hosts besides *.webuntis.com
  features: { accounts: true, sync: true, classes: true, messenger: true, calls: true, gallery: true, updates: true, webapp: true },
  minVersion: { android: '0.0.0', windows: '0.0.0', ios: '0.0.0', web: '0.0.0' }, // older apps lose the online features until they update
  defaults: {},               // default app settings for new installs (e.g. { "theme": "material-dark", "accent": "#4f6bff" })
  limits: { uploadMb: 25, galleryPerDay: 10, messagesPerMinute: 60, groupSize: 256 },
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }], // add a TURN server for calls behind strict networks
  // TURN with coturn (use-auth-secret): { urls: ['turn:your.host:3478', 'turns:your.host:5349?transport=tcp'], secret: 'same as static-auth-secret' }
  turn: null,
};

const FILE = () => path.join(P.config, 'config.json');
const ADMIN = () => path.join(P.config, 'admin.json');
let cfg = null;

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  return out;
}
function load() {
  ensureDir(P.config);
  const saved = readJson(FILE(), null);
  cfg = merge(DEFAULTS, saved || {});
  if (!cfg.publicUrl) cfg.publicUrl = DEFAULTS.publicUrl;
  if (!saved) { writeJson(FILE(), cfg); L.ok('config', `created ${path.relative(P.root, FILE())}`); }
  return cfg;
}
const get = () => cfg || load();
function update(patch) {
  cfg = merge(get(), patch);
  writeJson(FILE(), cfg);
  return cfg;
}

/** Makes an admin code on the first start. It is shown once in the log and written to server/config/ADMIN-CODE.txt. */
function ensureAdminCode() {
  const a = readJson(ADMIN(), null);
  if (a?.codeHash) return;
  const code = crypto.randomBytes(18).toString('base64url'); // 24 characters, ~144 bits
  writeJson(ADMIN(), { codeHash: hashSecret(code), created: Date.now() });
  const txt = path.join(P.config, 'ADMIN-CODE.txt');
  fs.writeFileSync(txt, `Lessn admin code (open /admin on your server):\n\n${code}\n\nKeep it secret. Delete this file once you saved the code somewhere safe.\nChange it any time in the admin panel. Lost it? Stop the server, delete server/config/admin.json, start again: a new code is made.\n`, { mode: 0o600 });
  const bar = '='.repeat(64);
  console.log(`\n\x1b[35m${bar}\n  ADMIN CODE (shown only now):  ${code}\n  Also saved in server/config/ADMIN-CODE.txt — delete that file after saving the code.\n${bar}\x1b[0m\n`);
  L.admin('admin', 'new admin code created (see ADMIN-CODE.txt)');
}
const adminHash = () => readJson(ADMIN(), {}).codeHash;
function setAdminCode(code) { writeJson(ADMIN(), { codeHash: hashSecret(code), created: Date.now() }); }

module.exports = { DEFAULTS, load, get, update, ensureAdminCode, adminHash, setAdminCode };
