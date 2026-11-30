// Internet link: lets phones reach this PC when they are NOT on the same Wi-Fi.
// Messages go through a public relay (ntfy.sh by default, or your own ntfy server), end-to-end encrypted
// with AES-GCM: the relay only sees random topic names and encrypted bytes.
//  - requests from phones are handed to the local hub (127.0.0.1) exactly like a Wi-Fi request,
//    so the same tokens and checks apply
//  - pairing over the internet uses a longer one-time code (only valid for 10 minutes)
const crypto = require('node:crypto');

const MAX_INLINE = 3500;            // bigger messages go up as an attachment
const MAX_BODY = 14 * 1024 * 1024;  // relay attachment limit is 15 MB
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const topicIn = (rid) => `lessn_${sha(`in:${rid}`).slice(0, 32)}`;
const topicDev = (rid, dev) => `lessn_${sha(`dev:${rid}:${dev}`).slice(0, 32)}`;
const topicPair = (code) => `lessn_${sha(`pair:${normCode(code)}`).slice(0, 32)}`;
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const pairKey = (code) => crypto.createHash('sha256').update(`lessn-pair-key:${normCode(code)}`).digest();
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function seal(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final(), c.getAuthTag()]);
  return `L1.${Buffer.concat([iv, ct]).toString('base64')}`;
}
function open(key, text) {
  if (!String(text).startsWith('L1.')) return null;
  try {
    const raw = Buffer.from(String(text).slice(3), 'base64');
    const iv = raw.subarray(0, 12); const tag = raw.subarray(raw.length - 16); const ct = raw.subarray(12, raw.length - 16);
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(ct), d.final()]).toString('utf8'));
  } catch { return null; }
}

class Relay {
  constructor({ hub, store, port }) {
    Object.assign(this, { hub, store, port });
    if (!store.get('rid')) store.set('rid', crypto.randomBytes(16).toString('hex'));
    if (!store.get('rkey')) store.set('rkey', crypto.randomBytes(32).toString('base64'));
    this.seen = new Set();
    this.streams = new Map(); // topic -> AbortController
    this.status = 'off';
    this.lastError = '';
    this.remote = new Map(); // device id -> last time it reached us over the internet
  }
  get server() { return (this.store.get('relayServer') || 'https://ntfy.sh').replace(/\/+$/, ''); }
  get enabled() { return this.store.get('relayOn') !== false; }
  get rid() { return this.store.get('rid'); }
  get key() { return Buffer.from(this.store.get('rkey'), 'base64'); }
  /** What a phone needs to reach this PC over the internet (sent once while pairing). */
  info() { return { rid: this.rid, rkey: this.store.get('rkey'), relay: this.server, pid: sha(`pid:${this.rid}`).slice(0, 12) }; }
  get pid() { return this.info().pid; }

  start() {
    if (!this.enabled) { this.status = 'off'; return; }
    this.listen(topicIn(this.rid), (m) => this.onRequest(m));
  }
  stop() { for (const c of this.streams.values()) c.abort(); this.streams.clear(); this.status = 'off'; }
  restart() { this.stop(); this.start(); if (this.pairCode) this.listenPair(); }

  // ------------------------------------------------------------ subscribe (long-lived JSON stream, reconnects by itself)
  listen(topic, onMsg) {
    if (this.streams.has(topic)) return;
    const ctl = new AbortController();
    this.streams.set(topic, ctl);
    let since = '';
    let wait = 1000;
    const loop = async () => {
      while (!ctl.signal.aborted) {
        // the relay sends a keepalive about every 45 s; if nothing comes for 2 minutes the connection is dead (e.g. after sleep)
        const inner = new AbortController();
        const stopInner = () => inner.abort();
        ctl.signal.addEventListener('abort', stopInner);
        let lastData = Date.now();
        const watchdog = setInterval(() => { if (Date.now() - lastData > 120000) inner.abort(); }, 15000);
        try {
          const r = await fetch(`${this.server}/${topic}/json${since ? `?since=${since}` : ''}`, { signal: inner.signal });
          if (!r.ok || !r.body) throw new Error(`Relay answered ${r.status}`);
          if (topic === topicIn(this.rid)) { this.status = 'on'; this.lastError = ''; }
          wait = 1000;
          let buf = '';
          for await (const chunk of r.body) {
            lastData = Date.now();
            buf += Buffer.from(chunk).toString('utf8');
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, i); buf = buf.slice(i + 1);
              if (!line.trim()) continue;
              let m; try { m = JSON.parse(line); } catch { continue; }
              if (m.event !== 'message') continue;
              since = m.id;
              if (this.seen.has(m.id)) continue;
              this.seen.add(m.id); if (this.seen.size > 2000) this.seen = new Set([...this.seen].slice(-500));
              Promise.resolve(onMsg(m)).catch(() => {});
            }
          }
        } catch (e) {
          if (ctl.signal.aborted) return;
          if (topic === topicIn(this.rid)) { this.status = 'error'; this.lastError = e.message; }
        } finally {
          clearInterval(watchdog);
          ctl.signal.removeEventListener('abort', stopInner);
        }
        await new Promise((res) => setTimeout(res, wait));
        wait = Math.min(wait * 2, 60000);
        if (!since) since = `${Math.floor(Date.now() / 1000) - 120}`;
      }
    };
    loop();
  }
  unlisten(topic) { this.streams.get(topic)?.abort(); this.streams.delete(topic); }

  async text(m) {
    if (m.attachment?.url) { const r = await fetch(m.attachment.url); return r.text(); }
    return m.message;
  }
  async publish(topic, sealed) {
    const big = sealed.length > MAX_INLINE;
    const r = await fetch(`${this.server}/${topic}`, { method: big ? 'PUT' : 'POST', body: sealed, headers: big ? { Filename: 'lessn.txt' } : {} });
    if (!r.ok) throw new Error(`Relay answered ${r.status}`);
  }

  // ------------------------------------------------------------ phone -> PC requests
  async onRequest(m) {
    const msg = open(this.key, await this.text(m));
    if (!msg || Math.abs(Date.now() - (msg.t || 0)) > 15 * 60000) return; // too old: ignore (stops replays)
    const dev = String(msg.d || '').replace(/[^\w-]/g, '').slice(0, 64);
    if (!dev) return;
    if (msg.k === 'job') { this.hub.relayReply(msg); return; }
    if (msg.k !== 'req') return;
    this.remote.set(dev, Date.now());
    let out;
    try {
      const headers = { ...(msg.h || {}) };
      if (msg.sh != null) this.hub.setSharing(dev, !!msg.sh);
      const body = msg.b ? Buffer.from(msg.b, 'base64') : undefined;
      const r = await fetch(`http://127.0.0.1:${this.port}${msg.p}`, { method: msg.m || 'GET', headers: { ...headers, 'X-Lessn-Via': 'internet' }, body });
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_BODY) out = { k: 'res', id: msg.id, s: 413, h: { 'content-type': 'application/json' }, b: Buffer.from(JSON.stringify({ error: 'File is too big for the internet link (max 14 MB). Use the same Wi-Fi for big files.' })).toString('base64') };
      else out = { k: 'res', id: msg.id, s: r.status, h: { 'content-type': r.headers.get('content-type') || '', 'content-disposition': r.headers.get('content-disposition') || '' }, b: buf.toString('base64') };
    } catch (e) {
      out = { k: 'res', id: msg.id, s: 502, h: { 'content-type': 'application/json' }, b: Buffer.from(JSON.stringify({ error: e.message })).toString('base64') };
    }
    out.t = Date.now();
    await this.publish(topicDev(this.rid, dev), seal(this.key, out)).catch(() => {});
  }

  /** PC -> phone (files in the phone's shared folder) when the phone is not on the Wi-Fi. */
  canReach(dev) { return this.enabled && Date.now() - (this.remote.get(dev) || 0) < 3 * 60000; }
  async sendJob(dev, job) {
    await this.publish(topicDev(this.rid, dev), seal(this.key, { k: 'job', t: Date.now(), job }));
  }

  // ------------------------------------------------------------ pairing over the internet
  newPairCode() {
    const b = crypto.randomBytes(10);
    const code = [...b].map((x) => ALPH[x % 32]).join('');
    if (this.pairCode) this.unlisten(topicPair(this.pairCode));
    this.pairCode = code;
    this.pairUntil = Date.now() + 10 * 60000;
    clearTimeout(this.pairTimer);
    this.pairTimer = setTimeout(() => { if (this.pairCode === code) { this.unlisten(topicPair(code)); this.pairCode = null; } }, 10 * 60000);
    this.listenPair();
    return this.formatted();
  }
  current() { return this.pairCode && Date.now() < this.pairUntil ? this.formatted() : this.newPairCode(); }
  formatted() { return this.pairCode ? `${this.pairCode.slice(0, 4)}-${this.pairCode.slice(4, 7)}-${this.pairCode.slice(7)}` : ''; }
  listenPair() {
    if (!this.enabled || !this.pairCode) return;
    const code = this.pairCode;
    const key = pairKey(code);
    const topic = topicPair(code);
    this.listen(topic, async (m) => {
      const msg = open(key, await this.text(m));
      if (!msg || msg.k !== 'pair' || code !== this.pairCode || Math.abs(Date.now() - (msg.t || 0)) > 15 * 60000) return;
      const r = this.hub.addDevice({ device: msg.device, platform: msg.platform });
      this.pairCode = null;
      this.unlisten(topic);
      await this.publish(topic, seal(key, { k: 'paired', t: Date.now(), n: msg.n, ...r, ...this.info(), addresses: this.hub.addresses(), port: this.port })).catch(() => {});
    });
  }
}

module.exports = { Relay, seal, open, topicIn, topicDev, topicPair, pairKey, normCode };
