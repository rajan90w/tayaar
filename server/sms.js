// Real text messages, when a gateway is configured. Without one, messages appear only on the
// on-screen duty phone (/phone). Phone numbers stay in a private file that is never committed.
//   SMS_BOOK    phones.json, e.g. {"LILA": "+91..."}
//   SMS_URL     any gateway that accepts POST {"to","text"}, such as an Android phone with a SIM
//   SMS_AUTH    optional Authorization header for it
//   TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM   or use Twilio instead
//   SMS_KEY     secret that incoming replies must carry: POST /api/sms?key=...
import fs from 'node:fs';
const digits = s => String(s ?? '').replace(/\D/g, '').slice(-10);

export function createSMS(env = process.env) {
  const book = env.SMS_BOOK ? JSON.parse(fs.readFileSync(env.SMS_BOOK, 'utf8')) : {};
  const twilio = env.TWILIO_SID && env.TWILIO_TOKEN && env.TWILIO_FROM, on = !!(Object.keys(book).length && (twilio || env.SMS_URL));
  async function send(h, text) {
    const to = book[h]; if (!on || !to) return false;
    const req = twilio
      ? [`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_SID}/Messages.json`, { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(env.TWILIO_SID + ':' + env.TWILIO_TOKEN).toString('base64') }, String(new URLSearchParams({ To: to, From: env.TWILIO_FROM, Body: text }))]
      : [env.SMS_URL, { 'content-type': 'application/json', ...(env.SMS_AUTH && { authorization: env.SMS_AUTH }) }, JSON.stringify({ to, text })];
    for (let i = 0; i < 3; i++) {
      try { const r = await fetch(req[0], { method: 'POST', headers: req[1], body: req[2], signal: AbortSignal.timeout(8000) }); if (r.ok) return true; if (r.status < 500) break; } catch { /* try again */ }
      await new Promise(r => setTimeout(r, 1000 * (i + 1)));
    }
    console.error(`SMS to ${h} was not accepted by the gateway`); return false;
  }
  // Turns a gateway's callback into { h, text, id }. Understands Twilio's form fields and plain JSON.
  function read(type, body) {
    let m; try { m = type.includes('json') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body)); } catch { return null; }
    const from = digits(m.From ?? m.from), h = from && Object.keys(book).find(k => digits(book[k]) === from);
    return h ? { h, text: String(m.Body ?? m.text ?? ''), id: m.MessageSid ?? m.id } : null;
  }
  return { on, key: env.SMS_KEY, send, read };
}
