# Lessn Server

The online part of Lessn, one server for everyone (not one per class). It provides:

- **Lessn accounts.** On a new phone or after a reinstall you sign in and everything comes back, and the setup is skipped. Logins and AI keys are stored encrypted with the user's password.
- **Sync** of settings, homework, notes, chats, summaries and designs.
- **Class sharing.** Homework and tests a classmate adds show up for the whole class, together with who added them.
- **Messenger.** Direct chats, groups and an automatic class group, with:
  - photos, files and voice messages
  - polls, replies, reactions, edit, delete and pin
  - read receipts, typing indicators and online status
  - **calls, video calls and group meetings**, with screen sharing on PC
- **Design gallery** where people publish and download themes, layouts and complete GUIs (`.gui`).
- **App updates.** The apps check for a newer version, show a popup, and **Update** downloads and installs it.
- A **website** with features, downloads (always the newest release), the release history, the design gallery, privacy info and an FAQ.
- **Accounts on the website** (`/account`): create an account with your school and WebUntis login (the WebUntis password is only used once to confirm the class and never stored), sign in, edit the profile, see and sign out devices, change the password, download all your data, delete the account.
- **Phone ↔ PC link through the server.** When a phone and a PC are signed in to the same Lessn account, they always find each other through the server: files, sync, texts and the PC's AI work on any network, even when Wi-Fi and the direct internet link fail. Only devices of the same account can reach each other.
- The **web app** (`/app`) and a **secure admin panel** (`/admin`). In the admin panel you can also create accounts yourself (for teachers, guests or testing).

No packages are needed: **Node.js 22.13 or newer** is enough.

## Folder structure

```
lessn-server/                     ← root
├── data/
│   └── <school number>/          WebUntis school number (or school name)
│       └── <class>/              e.g. 10a
│           ├── class.json        homework/tests shared in this class
│           └── <student name>/
│               ├── profile.json  name, class, school (no password)
│               ├── sync/         app data: settings.json, myhw.json, notes.json, chats.json, …
│               │                 (account.json, iserv.json and aikeys.json only encrypted)
│               └── files/        photos/files/voice messages sent in the messenger
├── builds/
│   ├── android/                  Lessn-5.0.0.apk, Lessn-5.2.0.apk, … + releases.json (notes, required)
│   └── windows/                  Lessn-Setup-5.0.0.exe, … + releases.json
├── server/
│   ├── server.js                 the main server (start this)
│   ├── lib/                      accounts, messenger, gallery, updates, admin, …
│   ├── web/                      website (index.html …) and web/app/ (the web app)
│   ├── admin/                    admin panel
│   ├── config/                   config.json (all settings) + admin.json (admin code hash)   ← made on first start
│   ├── db/                       lessn.db (index: accounts, sign-ins, messenger, gallery)    ← made on first start
│   └── logs/                     one log file per day                                        ← made on first start
└── public/
    └── design/                   themes/ layouts/ guis/ wallpapers/ icons/ fonts/
```

`server.js` creates every missing folder on start and writes a full log to the console and to `server/logs/`.

## Start

```
node server/server.js          (or: npm start · Windows: start-windows.bat · Mac/Linux: ./start.sh)
```

On the **first start** the log shows the **admin code** (it's also in `server/config/ADMIN-CODE.txt`; delete that file after saving the code). Then open:

- `http://localhost:8788/` for the website
- `http://localhost:8788/app` for the web app
- `http://localhost:8788/admin` for the admin panel

Settings come from environment variables: `PORT` (default 8788), `LESSN_ROOT` (another root folder), `LESSN_TRUST_PROXY=1` (when it runs behind nginx/Caddy/Cloudflare), `LESSN_LOG_HTTP=1` (log every request).

## Put it online (the apps need an https address)

| Where | How |
|---|---|
| **VPS / home server with Docker** | `docker build -t lessn .` then `docker run -d --name lessn -p 8788:8788 -v lessn-data:/lessn/data -v lessn-builds:/lessn/builds -v lessn-design:/lessn/public/design -v lessn-config:/lessn/server/config -v lessn-db:/lessn/server/db --restart unless-stopped lessn`, with [Caddy](https://caddyserver.com) in front for https (`lessn.example.org { reverse_proxy localhost:8788 }`) |
| **Fly.io** | `fly launch --copy-config --no-deploy`, then `fly volumes create lessn_data --size 3`, then `fly deploy` |
| **Home server with Tailscale (used now)** | Run it as a service (below), then `sudo tailscale funnel --bg 8788`. This gives a fixed https address (`https://debian.tailc38929.ts.net`) that stays the same after restarts |
| **Your PC (for testing)** | `node server/server.js` plus `cloudflared tunnel --url http://localhost:8788` (gives a temporary https address) |

**Run it as a service on Linux** (keeps running after closing SSH, after crashes and after reboots): create `/etc/systemd/system/lessn.service`:

```
[Unit]
Description=Lessn Server
After=network-online.target

[Service]
WorkingDirectory=/home/server/Documents/LessnServer/Lessn/lessn-server
ExecStart=/usr/bin/node server/server.js
Environment=PORT=8788
Environment=LESSN_TRUST_PROXY=1
Restart=always
User=server

[Install]
WantedBy=multi-user.target
```

then `sudo systemctl daemon-reload && sudo systemctl enable --now lessn`. Log: `journalctl -u lessn -f`.

Keep a backup of `data/`, `builds/`, `public/design/` and `server/config/` + `server/db/`.

## The server address in the apps (build option)

There is **one** Lessn server. Its address is built into every app and users can't change it:

1. In the repository root, **`lessn.config.json`** sets `"serverUrl": "https://debian.tailc38929.ts.net"`.
2. Every build writes it into the app (`lessn-app/www/js/config.js`):
   - Android: `cd lessn-app && npm run apk`
   - Windows: `cd lessn-desktop && npm run dist`
   - iPhone: GitHub → Actions → **iPhone app** → Run workflow (see below)
   - Web app: `cd lessn-web && node build.mjs --server`
   - For one build only: `LESSN_SERVER=http://… npm run apk`
3. If the server moves, change the address there, rebuild, and publish the new version as an update.

## Publish an update

- **Admin panel → Updates → Publish a new version.** Choose `Lessn-5.2.0.apk`, `Lessn-Setup-5.2.0.exe` or `Lessn-5.2.0.ipa` (the version must be in the file name), add what's new, and tick **Required** if old versions should lose the online features until they update.
- Or copy the file into `builds/android/`, `builds/windows/` or `builds/ios/`. The server picks up the newest version by itself.
- **Minimum versions** (Admin panel → Updates): apps below them get "Update required". The app keeps working, but the account, messenger, gallery and class features pause until it updates.
- On Android, **Update** downloads the APK and opens Android's installer (one-time permission "Install unknown apps"; the data stays). On Windows it downloads the installer, starts it and closes Lessn. **Updates must be signed with the same key as the installed app.**

## iPhone and iPad

There are two ways, and the website (`/iphone`, and the iPhone card under Download) explains both:

1. **Home screen app (works right away, no Mac needed).** In Safari, open `https://<your server>/app` → Share → **Add to Home Screen**. Lessn then opens full screen with its own icon, keeps its data, works offline and is always the newest version (it comes straight from the server).
2. **Real iPhone app (.ipa).** Apple only lets Macs build iPhone apps, so GitHub builds it on one of its Macs:
   - On github.com, open the repository → **Actions** → **iPhone app** → **Run workflow** (or push a commit with `[ios]` in the message).
   - After about 10–15 minutes, download **Lessn-<version>-ipa** from the finished run and unzip it.
   - Upload `Lessn-<version>.ipa` in the admin panel (**Updates**), or copy it into `builds/ios/`. The website then offers it for download and the iPhone app shows "Update available".
   - The file is unsigned: people install it with **AltStore**, **SideStore** or **Sideloadly**, which sign it with their own Apple ID (with a free Apple ID it has to be refreshed every 7 days; AltStore/SideStore do that by themselves). For the App Store or TestFlight you need a paid Apple Developer account ($99 a year) and a Mac to sign it.

What iPhones can't do (Apple doesn't allow it, or it needs Android's background services): home screen widgets, recording lessons with the screen locked, lesson notifications while Lessn is closed, finding the PC in the Wi-Fi. Everything else (timetable, homework, tests, chats, calls, AI, apps, account) works.

## Admin panel

Sign in at `/admin` with the admin code. From there you can:

- **Overview:** numbers, disk use, newest accounts, and announcements to every app (also as a message of the day).
- **Accounts:** search; see devices, the files in the student's folder (`data/…`) and their content; block/unblock; make moderator; rename; change class; reset the password (gives a temporary one); allow a new WebUntis link; sign out everywhere; delete.
- **Data & files:** browse `data/`, `builds/`, `public/` and `logs/`, view, edit (JSON/text), download and delete.
- **Updates:** upload builds, set notes, required updates and minimum versions.
- **Settings:** server name, public address, message of the day, new accounts on/off, the WebUntis check, extra WebUntis hosts, every feature on/off, upload limit, and **default settings for new app installs**. Everything else is editable as JSON.
- **Design gallery:** hide, feature or delete entries.
- **Messenger & reports:** reported messages (delete them) and the list of chats. Message contents stay private unless a message is reported.
- **Logs:** live log with filters.
- **Security:** change the admin code.

How it's protected:

- The code is stored only as a scrypt hash.
- 5 tries per 15 minutes, and a lock after 10 wrong codes.
- The session cookie is HttpOnly, SameSite=Strict and limited to `/admin`, and expires after 8 hours.
- Every request needs an extra header, so other websites can't send commands.
- A strict Content-Security-Policy is used, and all user data is escaped.
- Every admin action is logged.

**Always use https** in front of the server. Lost the code? Stop the server, delete `server/config/admin.json` and start again; a new code is printed.

## Privacy and security

- **Joining:** the app sends a short-lived WebUntis token, never the password. The server confirms it with the school's WebUntis (only `*.webuntis.com`, more in the settings) and takes the student's name from there.
- **Passwords:** stored only as scrypt hashes. WebUntis/IServ logins and AI keys are encrypted on the device with the user's password (AES-256-GCM), so the server can't read them.
- **Files:** messenger files can only be opened by members of the chat. Only authors can change or delete their class entries and messages; group admins can delete messages in their group.
- **Calls:** audio and video go directly between the devices (WebRTC). The server only relays the connection setup. For very strict networks, add a TURN server under Settings → `iceServers`.

## Calls on strict networks (TURN)

Calls go directly between the phones. On some mobile networks and school Wi-Fis that's blocked; then a TURN server relays the audio and video. With [coturn](https://github.com/coturn/coturn):

```
sudo apt install coturn
# /etc/turnserver.conf
listening-port=3478
fingerprint
use-auth-secret
static-auth-secret=CHOOSE-A-LONG-SECRET
realm=lessn
```

Then `sudo systemctl enable --now coturn` and in the admin panel → Settings → JSON set:

```
"turn": { "urls": ["turn:YOUR-PUBLIC-HOST:3478?transport=udp", "turn:YOUR-PUBLIC-HOST:3478?transport=tcp"], "secret": "CHOOSE-A-LONG-SECRET" }
```

Every user gets their own TURN login for a day automatically. With Tailscale Funnel, TCP can probably be forwarded too (check `tailscale funnel --help` for your version): `sudo tailscale funnel --bg --tcp 10000 tcp://localhost:3478` and use `turn:debian.tailc38929.ts.net:10000?transport=tcp`.

## Test

```
node server/test.js
```

This runs the whole server once in a temporary folder: accounts, sync, classes, messenger (long chats, delivered ticks, call history), calls, the phone ↔ PC device link, gallery, updates and the admin panel.
