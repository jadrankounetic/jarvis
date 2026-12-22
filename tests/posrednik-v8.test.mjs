// Posrednik v8: pravila po vanjskoj temperaturi, obavijesti (Web Push, provjereno dešifriranjem), tjedni izvještaj.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, createHmac, createECDH, createDecipheriv, hkdfSync, createPublicKey, verify, randomBytes } from 'node:crypto';
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'proxy', 'jarvis-posrednik.js'), 'utf8').replace('https://<korisnik>.github.io', 'https://example.github.io');
const tmp = join(mkdtempSync(join(tmpdir(), 'posrednik-v8-')), 'w.mjs'); writeFileSync(tmp, src);
const { default: w } = await import(pathToFileURL(tmp).href);
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const O = 'https://example.github.io', P = 'https://jarvis-tuya.x.workers.dev';
const kv = new Map();
const env = { TUYA_ID: 'tid', TUYA_SECRET: 'tsecret', HON_EMAIL: 'e', HON_PASSWORD: 'p', JARVIS_KV: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); } } };
let outTemp = 30; const pushes = [], tuyaCmds = [], meteo = []; let pushStatus = 201;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.host === 'api.open-meteo.com') { meteo.push(u.search); return new Response(JSON.stringify({ current: { temperature_2m: outTemp } })); }
  if (u.host === 'fcm.googleapis.com') { pushes.push({ url: String(url), headers: init.headers, body: new Uint8Array(init.body) }); return new Response('', { status: pushStatus }); }
  if (u.host === 'openapi.tuyaeu.com') {
    if (u.pathname === '/v1.0/token') return new Response(JSON.stringify({ success: true, result: { access_token: 'tok' } }));
    tuyaCmds.push({ path: u.pathname, body: JSON.parse(init.body || 'null') }); return new Response(JSON.stringify({ success: true, result: true }));
  }
  throw new Error('unexpected ' + url);
};
async function jreq(method, path, body) {
  const t = String(Date.now()), b = body ? JSON.stringify(body) : '';
  const sign = createHmac('sha256', 'tsecret').update([t, method, path, createHash('sha256').update(b).digest('hex')].join('\n')).digest('hex').toUpperCase();
  const r = await w.fetch(new Request(P + path, { method, body: b || undefined, headers: { Origin: O, 'x-jarvis-t': t, 'x-jarvis-sign': sign, 'Content-Type': 'application/json' } }), env);
  return (await r.json());
}
// a time in Zagreb: Date for given local y-m-d h:m
const zg = (y, mo, d, h, mi) => { const guess = Date.UTC(y, mo - 1, d, h, mi); const off = new Date(guess).toLocaleString('en-US', { timeZone: 'Europe/Zagreb', hour12: false }).match(/(\d+):(\d+):/); const lh = +off[1] % 24, lm = +off[2]; return guess - (((lh - h) * 60 + (lm - mi)) * 60000); };
async function cron(ms) { const real = Date.now; Date.now = () => ms; try { await new Promise((res, rej) => w.scheduled({}, env, { waitUntil: p => p.then(res, rej) })); } finally { Date.now = real; } }

let x = await jreq('GET', '/jarvis/ping');
pass(x.result.version === 16, 'Ping: verzija 16');
// ---- rules ----
const rule = { id: 'rule_a', op: '>', value: 28, loops: '0111110', from: '14:00', to: '20:00', lat: 45.81, lon: 15.98, tz: 'Europe/Zagreb',
  action: { kind: 'tuya', base: 'https://openapi.tuyaeu.com', devId: 'dev1', commands: [{ code: 'switch_1', value: true }], label: 'Ventilator', desc: 'upali' } };
x = await jreq('POST', '/jarvis/rules', { ...rule, op: '>=' });
pass(!x.success && /uvjet/.test(x.msg), 'Neispravno pravilo se odbija');
x = await jreq('POST', '/jarvis/rules', { ...rule, action: { ...rule.action, base: 'https://evil.example' } });
pass(!x.success, 'Radnja na nepoznatu adresu se odbija');
x = await jreq('POST', '/jarvis/rules', rule);
pass(x.success && JSON.parse(kv.get('rules')).length === 1, 'Pravilo spremljeno');
await cron(zg(2026, 12, 14, 15, 3)); // Monday 15:03 — not a 10-minute mark
pass(!meteo.length && !tuyaCmds.length, 'Između provjera (svakih 10 min) nema dohvaćanja vremena');
outTemp = 25; await cron(zg(2026, 12, 14, 15, 10));
pass(meteo.length === 1 && meteo[0].includes('latitude=45.81') && !tuyaCmds.length, 'Vani 25 °C (ispod 28): ništa');
outTemp = 29.4; await cron(zg(2026, 12, 14, 15, 20));
pass(tuyaCmds.length === 1 && tuyaCmds[0].path === '/v1.0/iot-03/devices/dev1/commands' && tuyaCmds[0].body.commands[0].value === true, 'Vani 29 °C: ventilator upaljen');
pass(JSON.parse(kv.get('log'))[0].msg.includes('vani 29 °C'), 'Zapis u dnevniku s temperaturom');
await cron(zg(2026, 12, 14, 15, 30));
pass(tuyaCmds.length === 1, 'Najviše jednom dnevno');
await cron(zg(2026, 12, 15, 21, 0)); // Tuesday 21:00 — outside the window
pass(tuyaCmds.length === 1, 'Izvan vremenskog prozora: ništa');
await cron(zg(2026, 12, 19, 15, 0)); // Saturday
pass(tuyaCmds.length === 1, 'Radnim danima: subotom ništa');
await cron(zg(2026, 12, 15, 14, 0));
pass(tuyaCmds.length === 2, 'Sljedeći radni dan opet');
// overnight window 22:00–07:00, below −1
await jreq('POST', '/jarvis/rules', { ...rule, id: 'rule_n', op: '<', value: -1, loops: '1111111', from: '22:00', to: '07:00' });
let nc = tuyaCmds.length;
outTemp = -3; await cron(zg(2026, 12, 16, 21, 50));
pass(tuyaCmds.length === nc, 'Noćno pravilo: prije 22 h ništa');
outTemp = 0; await cron(zg(2026, 12, 16, 23, 0));
pass(tuyaCmds.length === nc, 'Noćno pravilo: 0 °C nije ispod −1');
outTemp = -2.5; await cron(zg(2026, 12, 17, 2, 30));
pass(tuyaCmds.length === nc + 1, 'Noćno pravilo: u 2:30 je −2,5 °C → izvršeno (prozor preko ponoći)');
await cron(zg(2026, 12, 17, 5, 0));
pass(tuyaCmds.length === nc + 1, 'Noćno pravilo: iste noći ne ponavlja');
await cron(zg(2026, 12, 17, 12, 0));
pass(tuyaCmds.length === nc + 1, 'Noćno pravilo: danju ništa');
await cron(zg(2026, 12, 17, 22, 10));
pass(tuyaCmds.length === nc + 2, 'Noćno pravilo: sljedeće noći opet');
await jreq('DELETE', '/jarvis/rules?id=rule_n');
x = await jreq('DELETE', '/jarvis/rules?id=rule_a');
pass(JSON.parse(kv.get('rules')).length === 0, 'Brisanje pravila');

// ---- Web Push ----
x = await jreq('GET', '/jarvis/push/key');
const vapidPub = Buffer.from(x.result.key.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
pass(vapidPub.length === 65 && vapidPub[0] === 4, 'VAPID javni ključ (P-256, 65 bajtova)');
const ua = createECDH('prime256v1'); ua.generateKeys();
const auth = randomBytes(16);
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
x = await jreq('POST', '/jarvis/push/subscribe', { sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(auth) } }, label: 'mobitel' });
pass(x.success && x.result.subs === 1, 'Pretplata spremljena');
x = await jreq('POST', '/jarvis/push/test');
pass(x.result.sent === 1 && pushes.length === 1, 'Probna obavijest poslana');
// decrypt like a browser would (RFC 8291)
function decrypt(body) {
  const salt = body.subarray(0, 16), rs = body.readUInt32BE ? body.readUInt32BE(16) : new DataView(body.buffer, body.byteOffset).getUint32(16), idlen = body[20];
  const asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const shared = ua.computeSecret(asPub);
  const ikm = Buffer.from(hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return { rs, text: pt.subarray(0, pt.lastIndexOf(2)).toString('utf8'), delim: pt[pt.length - 1] };
}
const p0 = pushes[0], dec = decrypt(Buffer.from(p0.body));
pass(dec.rs === 4096 && dec.delim === 2 && JSON.parse(dec.text).body === 'Obavijesti rade. ✓', 'Sadržaj se ispravno dešifrira (aes128gcm, RFC 8291) — i hrvatski znakovi');
pass(p0.headers['Content-Encoding'] === 'aes128gcm' && p0.headers.TTL === '86400', 'Zaglavlja: aes128gcm, TTL');
{ // VAPID JWT, signed with the proxy's key
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(p0.headers.Authorization);
  const [h, c, sg] = m[1].split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  const jwkPub = { kty: 'EC', crv: 'P-256', x: b64u(vapidPub.subarray(1, 33)), y: b64u(vapidPub.subarray(33)) };
  const ok = verify('sha256', Buffer.from(h + '.' + c), { key: createPublicKey({ key: jwkPub, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url'));
  pass(ok && claims.aud === 'https://fcm.googleapis.com' && claims.sub === O && claims.exp > Date.now() / 1000 && m[2] === b64u(vapidPub), 'VAPID potpis ispravan (aud, sub, exp, k)');
}
// queue: reminder at a time
const t0 = Date.now();
x = await jreq('POST', '/jarvis/push/queue', { items: [{ id: 'r1', at: t0 + 5 * 60000, title: '⏰ Podsjetnik', body: 'Nazovi zubara' }, { id: 'old', at: t0 - 3600000, body: 'staro' }] });
pass(x.result.queued === 1, 'Red obavijesti: prošle se odbacuju');
pushes.length = 0;
await cron(t0 + 60000);
pass(!pushes.length, 'Prije vremena ništa');
await cron(t0 + 6 * 60000);
pass(pushes.length === 1 && JSON.parse(decrypt(Buffer.from(pushes[0].body)).text).body === 'Nazovi zubara' && JSON.parse(kv.get('push_queue')).length === 0, 'Podsjetnik stigne na vrijeme i makne se iz reda');
// failed timer → notification
kv.set('timers', JSON.stringify([{ id: 't9', kind: 'hon', at: t0 + 7 * 60000, label: 'Klima', hon: {} }]));
pushes.length = 0;
const realHon = env.HON_EMAIL; env.HON_EMAIL = '';
await cron(t0 + 7 * 60000 + 1000);
env.HON_EMAIL = realHon;
pass(pushes.some(p => /HON_EMAIL/.test(JSON.parse(decrypt(Buffer.from(p.body)).text).body)), 'Greška rasporeda stigne kao obavijest');
// gone subscription is removed
pushStatus = 410;
x = await jreq('POST', '/jarvis/push/test');
pass(x.result.sent === 0 && JSON.parse(kv.get('push_subs')).length === 0, 'Ugašena pretplata (410) se briše');
pushStatus = 201;
await jreq('POST', '/jarvis/push/subscribe', { sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(auth) } } });

// ---- weekly report ----
kv.set('pcs', JSON.stringify(['NUC', 'Win7'])); kv.set('seen:NUC', String(zg(2026, 12, 20, 17, 50))); kv.set('seen:Win7', String(zg(2026, 12, 13, 10, 0)));
kv.set('cron_at', String(zg(2026, 12, 20, 17, 55)));
kv.set('log', JSON.stringify([{ t: zg(2026, 12, 19, 7, 0), id: 't9', label: 'Klima', ok: false, msg: 'HON_EMAIL / HON_PASSWORD nisu postavljeni na Cloudflareu' }, { t: zg(2026, 12, 18, 7, 0), id: 't8', label: 'Lampice', ok: true, msg: 'upali' }]));
pushes.length = 0;
await cron(zg(2026, 12, 20, 17, 59));
pass(!kv.has('report'), 'Izvještaj tek u nedjelju u 18:00');
await cron(zg(2026, 12, 20, 18, 0));
const rep = JSON.parse(kv.get('report') || 'null');
pass(rep && rep.items.some(i => /Win7 se nije javilo 7 dana/.test(i.text)) && !rep.items.some(i => /NUC/.test(i.text)), 'Izvještaj: računalo koje se nije javilo');
pass(rep.items.some(i => i.level === 'error' && i.fix && /HON_EMAIL/.test(i.text)), 'Izvještaj: greška s prijedlogom popravka');
const rp = pushes.map(p => JSON.parse(decrypt(Buffer.from(p.body)).text)).find(m => m.tag === 'report');
pass(rp && /^📋/.test(rp.title) && rp.open === 'report', 'Izvještaj stigne kao obavijest koja otvara Jarvisa');
x = await jreq('GET', '/jarvis/report');
pass(x.result && x.result.at === rep.at, 'Jarvis može dohvatiti zadnji izvještaj');
