// Sign-in without passwords. Every role has a private link; opening it once signs that device in.
// A key is derived from the server's secret, so there is no list of passwords to store or leak.
import { createHmac, timingSafeEqual } from 'node:crypto';
const ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O or 1/I, so a key can be read out over the phone
const HOURS = 12, TRIES = 10, WINDOW = 10 * 60e3;

export function createAuth(secret) {
  const mac = s => createHmac('sha256', secret).update(s).digest();
  const same = (a, b) => { const x = mac('eq' + a), y = mac('eq' + b); return timingSafeEqual(x, y); };
  const keyFor = who => [...mac('key:' + who)].slice(0, 12).map(b => ABC[b % 32]).join('');
  const sign = o => { const p = Buffer.from(JSON.stringify(o)).toString('base64url'); return p + '.' + mac('cookie:' + p).toString('base64url'); };
  const misses = new Map();

  // Which roles this device has signed in for, e.g. ['crew', 'hospital:LILA'].
  function grants(req) {
    const v = /(?:^|;\s*)tayaar=([\w-]+)\.([\w-]+)/.exec(req.headers.cookie || ''); if (!v) return [];
    if (!same(v[2], mac('cookie:' + v[1]).toString('base64url'))) return [];
    try { const o = JSON.parse(Buffer.from(v[1], 'base64url')); return o.until > Date.now() ? o.who : []; } catch { return []; }
  }
  // Returns the cookie to set, null for a wrong key, or false when this address must wait.
  function login(req, who, key) {
    const ip = req.socket.remoteAddress, m = misses.get(ip);
    if (m && m.n >= TRIES && Date.now() - m.t < WINDOW) return false;
    if (typeof who !== 'string' || typeof key !== 'string' || !same(key.trim().toUpperCase(), keyFor(who))) {
      misses.set(ip, { n: m && Date.now() - m.t < WINDOW ? m.n + 1 : 1, t: Date.now() }); return null;
    }
    misses.delete(ip);
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    return `tayaar=${sign({ who: [...new Set([...grants(req), who])], until: Date.now() + HOURS * 3600e3 })}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${HOURS * 3600}${secure}`;
  }
  return { keyFor, grants, login };
}

// The control room may see and do everything; everyone else only their own part.
export const maySee = (who, role, id) => role === 'family' || who.includes('ops') || (role === 'crew' && who.includes('crew')) || (role === 'hospital' && who.includes('hospital:' + id));
export const mayDo = (who, e) => who.includes('ops') || (e.type.startsWith('case.') && who.includes('crew')) || ((e.type.startsWith('hosp.') || e.type === 'sms.in') && who.includes('hospital:' + e.h));
