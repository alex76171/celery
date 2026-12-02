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

module.exports = { verify, cleanHost };
