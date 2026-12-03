// Confirms a student with their school's WebUntis, using a short-lived token from the app (never a password).
'use strict';
const config = require('./config');
const { HttpError, str, sha } = require('./util');

function hostAllowed(host) {
  return /^[a-z0-9-]+\.webuntis\.com$/.test(host) || (config.get().untisHosts || []).map((h) => String(h).toLowerCase()).includes(host);
}
const cleanHost = (s) => String(s || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

/**
 * Returns { userKey, name, schoolNo, host }.
 * userKey identifies the WebUntis user without storing the raw id; schoolNo is the school number (tenant) if WebUntis tells it.
 */
async function verify({ server, school, token, name }) {
  const host = cleanHost(server);
  if (!config.get().verifyUntis) {
    return { userKey: sha(`unverified|${host}|${school}|${String(name || '').toLowerCase()}`), name: str(name, 60), schoolNo: '', host };
  }
  if (!hostAllowed(host)) throw new HttpError(400, 'This WebUntis server is not allowed on this Lessn server.');
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(String(token || ''))) throw new HttpError(401, 'Missing WebUntis token');
  let r;
  try {
    r = await fetch(`https://${host}/WebUntis/api/rest/view/v1/app/data`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch { throw new HttpError(502, 'Could not reach WebUntis to check your login. Try again later.'); }
  if (r.status === 401 || r.status === 403) throw new HttpError(401, 'WebUntis did not accept your login. Open Lessn again and retry.');
  if (!r.ok) throw new HttpError(502, `WebUntis answered ${r.status}`);
  const j = await r.json().catch(() => ({}));
  let claims = {};
  try { claims = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8')); } catch { /* ignore */ }
  if (claims.sn && school && String(claims.sn).toLowerCase() !== String(school).toLowerCase()) throw new HttpError(401, 'The token is for another school.');
  const tenant = String(claims.tenant_id || j.tenant?.id || '');
  const userId = String(j.user?.id ?? claims.user_id ?? claims.sub ?? claims.username ?? '');
  if (!userId) throw new HttpError(401, 'WebUntis did not tell who you are.');
  return {
    userKey: sha(`${host}|${tenant}|${userId}`),
    name: str(j.user?.person?.displayName || j.user?.name || name || '', 60),
    schoolNo: tenant,
    host,
  };
}

/** WebUntis school directory (for the website's sign-up). */
async function searchSchools(q) {
  const r = await fetch('https://mobile.webuntis.com/ms/schoolquery2', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: String(Date.now()), method: 'searchSchool', params: [{ search: String(q).slice(0, 60) }], jsonrpc: '2.0' }), signal: AbortSignal.timeout(10000) });
  const j = await r.json();
  if (j.error) throw new HttpError(400, j.error.code === -6003 ? 'Too many results. Type a bit more.' : (j.error.message || 'Search failed'));
  return (j.result?.schools || []).slice(0, 30).map((s) => {
    let host = ''; try { host = new URL(/^https?:/.test(s.serverUrl || '') ? s.serverUrl : `https://${s.serverUrl || s.server}`).hostname; } catch { /* keep empty */ }
    return { name: s.displayName, address: s.address, school: s.loginName, server: host };
  });
}
/**
 * Website sign-up: signs in to WebUntis on the server (the password is used once and never stored),
 * returns the same info the app sends (class + short-lived token).
 */
async function loginForSignup({ server, school, user, password }) {
  const host = cleanHost(server);
  if (!hostAllowed(host)) throw new HttpError(400, 'This WebUntis server is not allowed on this Lessn server.');
  const base = `https://${host}/WebUntis`;
  const rpc = async (method, params, cookie) => {
    const r = await fetch(`${base}/jsonrpc.do?school=${encodeURIComponent(school)}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify({ id: String(Date.now()), method, params, jsonrpc: '2.0' }), signal: AbortSignal.timeout(12000) });
    const j = await r.json().catch(() => ({}));
    if (j.error) throw new HttpError(401, j.error.code === -8504 ? 'Wrong WebUntis username or password.' : (j.error.message || 'WebUntis error'));
    return j.result;
  };
  let a;
  try { a = await rpc('authenticate', { user: String(user), password: String(password), client: 'Lessn' }); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, 'Could not reach WebUntis. Try again later.'); }
  const cookie = `JSESSIONID=${a.sessionId}; schoolname="_${Buffer.from(school).toString('base64')}"`;
  let klasseName = '';
  try { const list = await rpc('getKlassen', {}, cookie); klasseName = (list || []).find((k) => k.id === a.klasseId)?.name || ''; } catch { /* not allowed for some roles */ }
  let token = '';
  try { token = (await (await fetch(`${base}/api/token/new`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(10000) })).text()).trim(); } catch { /* none */ }
  rpc('logout', {}, cookie).catch(() => {});
  if (!a.klasseId || !klasseName) throw new HttpError(400, 'WebUntis did not tell your class. Create the account in the Lessn app instead.');
  return { server: host, school, klasseId: a.klasseId, klasseName, token, name: String(user) };
}

module.exports = { verify, cleanHost, searchSchools, loginForSignup };
