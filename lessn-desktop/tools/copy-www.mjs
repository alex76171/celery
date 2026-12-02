// Copies the shared app (lessn-app/www) into the desktop app, so phone and PC always run the same code.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const src = path.resolve(root, '..', 'lessn-app', 'www');
const dst = path.join(root, 'app', 'www');
// build option: the server address from lessn.config.json
execFileSync(process.execPath, [path.resolve(root, '..', 'lessn-app', 'tools', 'apply-config.mjs')], { stdio: 'inherit' });
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
fs.copyFileSync(path.join(root, 'build', 'tray.png'), path.join(root, 'app', 'icon.png'));
console.log('copied app to', dst);
