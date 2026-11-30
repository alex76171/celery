// Internet link (phone / web side): reaches Lessn on the PC when both are NOT on the same Wi-Fi.
// Same protocol as lessn-desktop/relay.js: AES-GCM encrypted messages through a public ntfy relay.
const enc = new TextEncoder();
const dec = new TextDecoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export const b64 = (bytes) => { let s = ''; const u = new Uint8Array(bytes); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s) => Uint8Array.from(atob(s || ''), (c) => c.charCodeAt(0));
export const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const MAX_INLINE = 3500;

const topicIn = async (rid) => `lessn_${(await sha(`in:${rid}`)).slice(0, 32)}`;
const topicDev = async (rid, dev) => `lessn_${(await sha(`dev:${rid}:${dev}`)).slice(0, 32)}`;
const topicPair = async (code) => `lessn_${(await sha(`pair:${normCode(code)}`)).slice(0, 32)}`;
const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const pairKey = async (code) => importKey(await crypto.subtle.digest('SHA-256', enc.encode(`lessn-pair-key:${normCode(code)}`)));

async function seal(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
  const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
  return `L1.${b64(all)}`;
}
async function unseal(key, text) {
  if (!String(text || '').startsWith('L1.')) return null;
  try {
    const raw = unb64(String(text).slice(3));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, key, raw.subarray(12));
    return JSON.parse(dec.decode(pt));
  } catch { return null; }
}
async function publish(server, topic, text) {
  const big = text.length > MAX_INLINE;
  const r = await fetch(`${server}/${topic}`, { method: big ? 'PUT' : 'POST', body: text, headers: big ? { Filename: 'lessn.txt' } : {} });
  if (!r.ok) throw new Error(r.status === 429 ? 'The internet link is busy. Try again in a minute.' : `Relay answered ${r.status}`);
}
async function messageText(m) {
  if (m.attachment?.url) { const r = await fetch(m.attachment.url); return r.text(); }
  return m.message;
}
/** Subscribes to a topic with Server-Sent Events (reconnects by itself). Returns a close function. */
function subscribe(server, topic, onMsg, onState) {
  let es = null; let closed = false; let retry = 1000; let since = '';
  const seen = new Set();
  const connect = () => {
    if (closed) return;
    es = new EventSource(`${server}/${topic}/sse${since ? `?since=${since}` : ''}`);
    es.onopen = () => { retry = 1000; onState?.('on'); };
    es.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event && m.event !== 'message') return;
      since = m.id;
      if (seen.has(m.id)) return;
      seen.add(m.id);
      onMsg(m);
    };
    es.onerror = () => {
      onState?.('error');
      es.close();
      if (!since) since = `${Math.floor(Date.now() / 1000) - 60}`;
      setTimeout(connect, retry);
      retry = Math.min(retry * 2, 30000);
    };
  };
  connect();
  return () => { closed = true; es?.close(); };
}

// ------------------------------------------------------------ a link to one PC
export class RelayLink {
  /** conf: { rid, rkey, relay, id (this device), token } */
  constructor(conf) {
    this.c = conf;
    this.server = (conf.relay || 'https://ntfy.sh').replace(/\/+$/, '');
    this.pending = new Map();
    this.state = 'off';
    this.onJob = null;
  }
  async ready() {
    if (this.close) return;
    this.key = await importKey(unb64(this.c.rkey));
    this.inbox = await topicIn(this.c.rid);
    const mine = await topicDev(this.c.rid, this.c.id);
    this.close = subscribe(this.server, mine, (m) => this.onMessage(m), (st) => { this.state = st; });
    // give the subscription a moment, so the answer is not missed
    await new Promise((r) => setTimeout(r, 700));
  }
  stop() { this.close?.(); this.close = null; this.state = 'off'; }
  async onMessage(m) {
    const msg = await unseal(this.key, await messageText(m).catch(() => ''));
    if (!msg) return;
    if (msg.k === 'res') { const p = this.pending.get(msg.id); if (p) { this.pending.delete(msg.id); clearTimeout(p.timer); p.resolve(msg); } }
    if (msg.k === 'job' && msg.job && Math.abs(Date.now() - (msg.t || 0)) < 15 * 60000) this.onJob?.(msg.job);
  }
  /** Like fetch() to the PC: { method, path, headers, bodyB64 } -> { status, headers, bytes } */
  async request(path, { method = 'GET', headers = {}, bodyB64 = '', timeout = 45000, sharing } = {}) {
    await this.ready();
    const id = crypto.randomUUID();
    const res = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('The PC did not answer over the internet. Is Lessn running on the PC (also in the tray)?')); }, timeout);
      this.pending.set(id, { resolve, reject, timer });
    });
    const msg = { k: 'req', id, d: this.c.id, t: Date.now(), m: method, p: path, h: { ...headers, Authorization: `Bearer ${this.c.token}` }, b: bodyB64 || undefined };
    if (sharing != null) msg.sh = sharing ? 1 : 0;
    try { await publish(this.server, this.inbox, await seal(this.key, msg)); } catch (e) { const p = this.pending.get(id); this.pending.delete(id); clearTimeout(p?.timer); throw e; }
    const r = await res;
    return { status: r.s, headers: r.h || {}, bytes: unb64(r.b) };
  }
  /** Answer to a job the PC sent (phone files). */
  async replyJob(jobId, status, meta, bodyB64) {
    await this.ready();
    await publish(this.server, this.inbox, await seal(this.key, { k: 'job', d: this.c.id, t: Date.now(), id: jobId, s: status, meta, b: bodyB64 || undefined }));
  }
}

/** Pairs with a PC over the internet using the code shown on the PC (e.g. "K7QD-M2X-P9FA"). */
export async function pairOverInternet(code, device, platform, server = 'https://ntfy.sh') {
  if (normCode(code).length < 10) throw new Error('This code is too short. Use the internet code shown on the PC.');
  const key = await pairKey(code);
  const topic = await topicPair(code);
  const n = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    let close = null;
    const timer = setTimeout(() => { close?.(); reject(new Error('The PC did not answer. Check the code and that Lessn is open on the PC.')); }, 40000);
    close = subscribe(server, topic, async (m) => {
      const msg = await unseal(key, await messageText(m).catch(() => ''));
      if (msg?.k !== 'paired' || msg.n !== n) return;
      clearTimeout(timer); close();
      resolve(msg);
    });
    setTimeout(async () => {
      try { await publish(server, topic, await seal(key, { k: 'pair', n, t: Date.now(), device, platform })); } catch (e) { clearTimeout(timer); close(); reject(e); }
    }, 900);
  });
}
