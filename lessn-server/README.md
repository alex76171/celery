# Lessn Class Server

Shares homework and tests between students of the same class. When someone in your class adds homework or a test in Lessn, everyone in the class sees it, along with who added it.

## How it works

- **Database**: one SQLite file (`data/lessn-class.db`), organized **school → class → entries**:
  - `schools`: one row per school (WebUntis server and school name)
  - `classes`: one row per class of a school (e.g. 10a)
  - `members`: who joined the class (their name from WebUntis)
  - `items`: homework and tests (subject, text, due date, start and end time, author, date added)
- **Joining**: the app sends a short-lived **WebUntis token**, never the password. The server asks the school's WebUntis whether the token is real and takes the student's name from WebUntis, so nobody can post under someone else's name. Only `*.webuntis.com` servers are accepted (add others with `UNTIS_HOSTS`).
- **Privacy**: a class only sees its own entries. Only the author can change or delete an entry. Deleted entries are removed for everyone. Sessions that haven't been used for 180 days are deleted.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer. There's nothing else to install.

```
node server.js
```

The server listens on port 8787. Lessn needs an **https** address that everyone in the class can reach from the internet, so pick one of these:

| Where | How |
|---|---|
| **Fly.io** (small free allowance, keeps data) | `fly launch --copy-config --no-deploy`, `fly volumes create lessn_data --size 1`, `fly deploy` |
| **Any VPS / Raspberry Pi with Docker** | `docker build -t lessn-class .` then `docker run -d -p 8787:8787 -v lessn-data:/data --restart unless-stopped lessn-class`, behind Caddy/nginx for https |
| **Your PC, temporarily** | `node server.js` plus a free tunnel, e.g. `cloudflared tunnel --url http://localhost:8787` (the address changes every time you restart it) |

Then in Lessn: **Menu → Class sharing**, enter the address (e.g. `https://lessn-class.fly.dev`) and tap **Join my class**. Use **Invite classmates** to send them the address.

To build the address into the app, so nobody has to type it, set `DEFAULT_CLASS_SERVER` in `lessn-app/www/js/classhub.js` and rebuild.

## Settings (environment variables)

| Variable | Default | |
|---|---|---|
| `PORT` | `8787` | |
| `DATA_DIR` | `./data` | Where the database file is kept. Back it up. |
| `UNTIS_HOSTS` | | Extra WebUntis hosts to accept (comma separated), for schools with their own server |
| `LESSN_VERIFY` | `untis` | `off` turns the WebUntis check off. **Only for testing**: then anyone can join any class. |

## API (for developers)

- `POST /api/join` `{ server, school, schoolName, klasseId, klasseName, token }` → `{ session, me, class }`
- `GET /api/items?since=<seq>` → `{ seq, items }` (changes since the last call, deleted entries marked)
- `POST /api/items` `{ kind: "homework"|"exam", subject, text, title, due: 20261204, start, end, type }`
- `PATCH /api/items/:id`, `DELETE /api/items/:id` (author only)
- `GET /api/class` (class name, school, members), `POST /api/leave`

Use `Authorization: Bearer <session>` for everything except join. Run `node test.js` for the self-test.
