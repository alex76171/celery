// The index database (server/db/lessn.db, SQLite built into Node). It keeps what must be searched fast:
// accounts, sign-ins, messenger, the design gallery. Each student's own data lives as files in data/<school>/<class>/<student>/.
'use strict';
process.removeAllListeners('warning'); // node:sqlite prints an "experimental" warning on some Node versions
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { P, ensureDir, L } = require('./util');

ensureDir(P.db);
const db = new DatabaseSync(path.join(P.db, 'lessn.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass TEXT NOT NULL,
    name TEXT NOT NULL,
    school_no TEXT NOT NULL DEFAULT '',     -- WebUntis school number (tenant) or school login name
    school_name TEXT NOT NULL DEFAULT '',
    untis_host TEXT NOT NULL DEFAULT '',
    class_name TEXT NOT NULL DEFAULT '',
    class_untis INTEGER,
    folder TEXT NOT NULL,                    -- data/<school>/<class>/<student> (relative to the server root)
    untis_key TEXT NOT NULL DEFAULT '',      -- hash of the WebUntis user (one Lessn account per student)
    role TEXT NOT NULL DEFAULT 'user',       -- user | moderator
    banned INTEGER NOT NULL DEFAULT 0,
    bio TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    last_ip TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS accounts_class ON accounts (school_no, class_name);
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    device TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT '',
    version TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL,
    last_used INTEGER NOT NULL,
    ip TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS convs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,                      -- dm | group | class
    name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    dm_key TEXT UNIQUE,
    class_key TEXT UNIQUE,
    created_by INTEGER,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS members (
    conv_id TEXT NOT NULL REFERENCES convs(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member',     -- owner | admin | member
    joined INTEGER NOT NULL,
    last_read INTEGER NOT NULL DEFAULT 0,
    muted INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (conv_id, account_id)
  );
  CREATE INDEX IF NOT EXISTS members_by_account ON members (account_id);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conv_id TEXT NOT NULL REFERENCES convs(id) ON DELETE CASCADE,
    sender_id INTEGER,
    kind TEXT NOT NULL DEFAULT 'text',       -- text | image | file | voice | video | call | system | poll
    text TEXT NOT NULL DEFAULT '',
    file TEXT,                               -- JSON { id, name, mime, size }
    reply_to INTEGER,
    reactions TEXT NOT NULL DEFAULT '{}',    -- JSON { "👍": [accountId, …] }
    meta TEXT NOT NULL DEFAULT '{}',         -- JSON (poll options/votes, call length, forwarded…)
    pinned INTEGER NOT NULL DEFAULT 0,
    edited INTEGER NOT NULL DEFAULT 0,
    deleted INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_by_conv ON messages (conv_id, id);
  CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    owner_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    path TEXT NOT NULL,                      -- relative to the server root
    created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS gallery (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,                      -- theme | layout | gui
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    author_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    author_name TEXT NOT NULL,
    file TEXT NOT NULL,                      -- public/design/<kind>s/<id>.gui
    preview TEXT NOT NULL DEFAULT '{}',      -- colors for the preview card
    downloads INTEGER NOT NULL DEFAULT 0,
    likes INTEGER NOT NULL DEFAULT 0,
    featured INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS gallery_likes (
    item_id TEXT NOT NULL REFERENCES gallery(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, account_id)
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    by_id INTEGER, kind TEXT NOT NULL, target TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0
  );
`);
// columns newer versions added (existing databases get them without losing anything)
const addCol = (table, col, def) => {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); L.info('db', `added ${table}.${col}`); }
};
addCol('members', 'archived', 'INTEGER NOT NULL DEFAULT 0');
addCol('members', 'last_delivered', 'INTEGER NOT NULL DEFAULT 0');
L.ok('db', `database ready: ${path.relative(P.root, path.join(P.db, 'lessn.db'))}`);

/** Runs fn inside one transaction. */
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

module.exports = { db, tx, one, all, run };
