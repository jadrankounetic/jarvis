// Posrednik v2 (proxy/jarvis-posrednik.js) — Cloudflare Worker: Tuya prolaz, raspored (Cron), hOn klima.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'proxy', 'jarvis-posrednik.js'), 'utf8').replace('https://<korisnik>.github.io', 'https://example.github.io');
const tmp = join(mkdtempSync(join(tmpdir(), 'posrednik-')), 'w.mjs'); writeFileSync(tmp, src);
const { default: w } = await import(pathToFileURL(tmp).href);
import { createHash, createHmac } from 'node:crypto';
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const O = 'https://example.github.io', P = 'https://jarvis-tuya.x.workers.dev';
const kvStore = new Map(); let cronMarks = 0;
const env = { TUYA_ID: 'tid', TUYA_SECRET: 'tsecret', HON_EMAIL: 'a@b.c', HON_PASSWORD: 'pw', JARVIS_KV: { get: async k => kvStore.get(k) ?? null, put: async (k, v) => { if (k === 'cron_at') cronMarks++; kvStore.set(k, v); } } };
// ---- fake hOn ----
const AC = { macAddress: 'aa-bb', applianceTypeName: 'AC', nickName: 'Klima dnevni', modelName: 'AS71PEPHRA', applianceModelId: 123, serialNumber: '1234567890ABCDEFGH', eepromId: 'E1', fwVersion: '1.0' };
const SETTINGS = { description: 'x', protocolType: 'y',
  parameters: {
    onOffStatus: { typology: 'enum', enumValues: ['0', '1'], defaultValue: '0', mandatory: 1 },
    machMode: { typology: 'enum', enumValues: ['0', '1', '2', '4', '6'], defaultValue: '1', mandatory: 1 },
    tempSel: { typology: 'range', minimumValue: '16', maximumValue: '30', incrementValue: '1', defaultValue: '24', mandatory: 1 },
    windSpeed: { typology: 'enum', enumValues: ['1', '2', '3', '5'], defaultValue: '5' },
    silentSleepStatus: { typology: 'enum', enumValues: ['0', '1'] }, // no default, not mandatory → not sent unless in state
    prStr: { typology: 'fixed', fixedValue: 'SETTINGS' },
  },
  ancillaryParameters: { programRules: { typology: 'fixed', fixedValue: 'x' }, remoteActionable: { typology: 'fixed', fixedValue: '1' } } };
const STOP = { description: 'x', protocolType: 'y', parameters: { onOffStatus: { typology: 'fixed', fixedValue: '0', mandatory: 1 } } };
let shadow = { onOffStatus: { parNewVal: '0' }, machMode: { parNewVal: '4' }, tempSel: { parNewVal: '21' }, tempIndoor: { parNewVal: '19.5' }, tempOutdoor: { parNewVal: '3' }, windSpeed: { parNewVal: '3' }, silentSleepStatus: { parNewVal: '0' } };
const honLog = []; let sessions = 0, tokenOk = true, expireCognito = '';
const tuyaLog = []; let meteoCalls = 0;
globalThis.fetch = async (url, init = {}) => {
  url = String(url); const u = new URL(url); const h = init.headers || {};
  const R = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (u.host === 'api-iot.he.services') {
    honLog.push({ path: u.pathname, h, body: init.body ? JSON.parse(init.body) : null, q: u.searchParams });
    if (u.pathname === '/ciam/authorize') {
      if (h['x-api-key'] !== 'GRCqFhC6Gk@ikWXm1RmnSmX1cm,MxY-configuration') return R({}, 403);
      if (u.searchParams.get('username') !== 'a@b.c' || u.searchParams.get('password') !== 'pw') return R({ error: 'bad' }, 401);
      return R({ session_id: 'S' + (++sessions) });
    }
    if (u.pathname === '/ciam/token') {
      const b = JSON.parse(init.body);
      const okv = createHash('sha256').update(b.code_verifier).digest('base64url');
      if (!tokenOk || !b.session_id) return R({}, 400);
      return R({ tokens: { cognito_token: 'COG-' + b.session_id + '-' + okv.slice(0, 4), id_token: 'ID', access_token: 'A', refresh_token: 'R' } });
    }
    if (!h['cognito-token'] || h['cognito-token'] === expireCognito) return R({ message: 'expired' }, 401);
    if (u.pathname === '/unified-api/v1/view/appliance-list') return R({ modules: { applianceList: { payload: { appliances: [AC, { macAddress: 'wm', applianceTypeName: 'WM', nickName: 'Perilica' }] } } } });
    if (u.pathname === '/commands/v1/retrieve') return R({ payload: { resultCode: '0', applianceModel: { options: { opt: 1 } }, settings: SETTINGS, stopProgram: { 'PROGRAMS.AC.STOP': STOP } } });
    if (u.pathname === '/commands/v1/context') return R({ payload: { shadow: { parameters: shadow }, lastConnEvent: { category: 'CONNECTED' } } });
    if (u.pathname === '/commands/v1/send') { const b = JSON.parse(init.body); for (const [k, v] of Object.entries(b.parameters)) shadow[k] = { parNewVal: v }; return R({ payload: { resultCode: '0' } }); }
    return R({}, 404);
  }
  if (u.host === 'api.open-meteo.com') { meteoCalls++; return R({ current: { temperature_2m: 20 } }); }
  if (/tuyaeu\.com$/.test(u.host)) { tuyaLog.push({ path: u.pathname + u.search, h, body: init.body }); if (u.pathname === '/v1.0/token') return R({ success: true, result: { access_token: 'tk' } }); return R({ success: true, result: true }); }
  throw new Error('unexpected ' + url);
};
async function jreq(method, path, body, secret = 'tsecret') {
  const t = String(Date.now()), b = body ? JSON.stringify(body) : '';
  const sign = createHmac('sha256', secret).update([t, method, path, createHash('sha256').update(b).digest('hex')].join('\n')).digest('hex').toUpperCase();
  const r = await w.fetch(new Request(P + path, { method, body: b || undefined, headers: { Origin: O, 'x-jarvis-t': t, 'x-jarvis-sign': sign, 'Content-Type': 'application/json' } }), env);
  return { status: r.status, j: await r.json(), cors: r.headers.get('access-control-allow-origin') };
}
// ---- tests ----
let r = await w.fetch(new Request(P + '/jarvis/ping', { method: 'OPTIONS', headers: { Origin: O } }), env);
pass(r.status === 204 && /x-jarvis-sign/.test(r.headers.get('access-control-allow-headers')), 'Preflight dopušta x-jarvis-* zaglavlja');
r = await w.fetch(new Request(P + '/jarvis/ping', { headers: { Origin: 'https://evil.example' } }), env);
pass(r.status === 403, 'Tuđa stranica: Forbidden');
let x = await jreq('GET', '/jarvis/ping', null, 'krivo');
pass(x.status === 401 && /Access Secret/.test(x.j.msg), 'Krivi potpis: 401 s jasnom porukom');
x = await jreq('GET', '/jarvis/ping');
pass(x.j.success && x.j.result.version === 18 && x.j.result.kv && x.j.result.tuya && x.j.result.hon && x.j.result.shop && x.cors === O, 'Ping: verzija 18, KV, Tuya i hOn tajne postoje');
// hOn devices
x = await jreq('GET', '/jarvis/hon/devices');
const ac = x.j.result && x.j.result.find(d => d.type === 'AC');
pass(x.j.success && ac && ac.name === 'Klima dnevni' && ac.state.room === 19.5 && ac.state.outdoor === 3 && ac.state.temp === 21 && ac.state.mode === 4 && ac.state.on === false && ac.limits.min === 16 && ac.limits.max === 30, 'hOn: prijava, popis uređaja, stanje klime (soba 19,5 °C, vani 3 °C, zadano 21, grijanje, ugašena)');
const auth = honLog.find(l => l.path === '/ciam/authorize');
pass(auth && auth.q.get('code_challenge') && auth.q.get('code_challenge').length === 43, 'Prijava s PKCE (code_challenge)');
const rq = honLog.find(l => l.path === '/commands/v1/retrieve');
pass(rq.q.get('code') === '1234567890A' && rq.q.get('applianceModelId') === '123' && rq.q.get('firmwareId') === 'E1', 'Naredbe: code iz serijskog broja (11 znakova), model, firmware');
// turn on, cool 22
x = await jreq('POST', '/jarvis/hon/set', { on: true, mode: 1, temp: 22 });
let send = [...honLog].reverse().find(l => l.path === '/commands/v1/send');
pass(x.j.success && send.body.commandName === 'settings' && send.body.parameters.onOffStatus === '1' && send.body.parameters.machMode === '1' && send.body.parameters.tempSel === '22', 'Upali, hlađenje, 22 °C → naredba settings');
pass(send.body.parameters.windSpeed === '3' && send.body.parameters.silentSleepStatus === '0' && send.body.parameters.prStr === 'SETTINGS', 'Ostale postavke zadržane iz trenutnog stanja (ventilator, noćni način)');
pass(send.body.ancillaryParameters.remoteActionable === '1' && !('programRules' in send.body.ancillaryParameters), 'Pomoćni parametri bez programRules');
pass(send.body.applianceOptions.opt === 1 && send.body.device.mobileOs === 'android' && send.body.attributes.channel === 'mobileApp' && send.body.applianceType === 'AC', 'Oblik naredbe kao u aplikaciji');
pass(send.h['cognito-token'] && send.h['id-token'] === 'ID', 'Zaglavlja cognito-token i id-token');
x = await jreq('POST', '/jarvis/hon/set', { temp: 40 });
pass(!x.j.success && /tempSel/.test(x.j.msg), 'Temperatura izvan raspona (40) odbijena');
x = await jreq('POST', '/jarvis/hon/set', { on: false });
send = [...honLog].reverse().find(l => l.path === '/commands/v1/send');
pass(x.j.success && send.body.commandName === 'stopProgram' && send.body.parameters.onOffStatus === '0', 'Ugasi → stopProgram');
// expired token → re-login once
const sessBefore = sessions; expireCognito = JSON.parse(kvStore.get('hon_auth')).cognito;
x = await jreq('GET', '/jarvis/hon/devices');
pass(x.j.success && sessions === sessBefore + 1, 'Istekao token: nova prijava i ponovljen zahtjev');
expireCognito = '';
// timers
const now = Date.now();
x = await jreq('POST', '/jarvis/timers', { id: 't1', kind: 'tuya', label: 'Lampice', base: 'https://openapi.tuyaeu.com', devId: 'd1', commands: [{ code: 'switch_1', value: true }], at: now + 60000, tz: 'Europe/Zagreb' });
pass(x.j.success, 'Timer spremljen');
x = await jreq('POST', '/jarvis/timers', { id: 't2', kind: 'hon', label: 'Klima', hon: { on: true, mode: 4, temp: 23 }, at: now + 120000, tz: 'Europe/Zagreb' });
const zg = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now + 180000));
x = await jreq('POST', '/jarvis/timers', { id: 't3', kind: 'tuya', label: 'Ventilator', base: 'https://openapi.tuyaeu.com', devId: 'd2', commands: [{ code: 'switch_1', value: false }], repeat: true, time: zg, loops: '1111111', tz: 'Europe/Zagreb' });
x = await jreq('POST', '/jarvis/timers', { id: 'bad', kind: 'tuya' });
pass(!x.j.success, 'Neispravan timer odbijen');
x = await jreq('GET', '/jarvis/timers');
pass(x.j.result.timers.length === 3, 'Popis: 3 timera');
const ctx = { waitUntil: p => p };
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p;
pass(tuyaLog.length === 0 && JSON.parse(kvStore.get('timers')).length === 3, 'Cron prije vremena: ništa');
const fakeNow = Date.now;
Date.now = () => now + 61000;
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p;
const cmd = tuyaLog.find(l => l.path.endsWith('/commands'));
pass(cmd && JSON.parse(cmd.body).commands[0].value === true && cmd.h.client_id === 'tid' && cmd.h.access_token === 'tk', 'Cron: Tuya timer izvršen potpisano tajnama s Cloudflarea');
const expSign = createHmac('sha256', 'tsecret').update('tid' + 'tk' + cmd.h.t + ['POST', createHash('sha256').update(cmd.body).digest('hex'), '', cmd.path].join('\n')).digest('hex').toUpperCase();
pass(cmd.h.sign === expSign, 'Tuya potpis iz Workera ispravan');
pass(JSON.parse(kvStore.get('timers')).length === 2 && JSON.parse(kvStore.get('log'))[0].ok, 'Jednokratni timer obrisan, zapis u dnevniku');
Date.now = () => now + 121000;
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p;
send = [...honLog].reverse().find(l => l.path === '/commands/v1/send');
pass(send.body.parameters.machMode === '4' && send.body.parameters.tempSel === '23' && send.body.parameters.onOffStatus === '1', 'Cron: klima upaljena na grijanje 23 °C');
Date.now = () => now + 181000;
const before = tuyaLog.length;
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p;
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p; // same minute again
pass(tuyaLog.filter(l => l.path.endsWith('/commands')).length === 2 && JSON.parse(kvStore.get('timers')).length === 1 && JSON.parse(kvStore.get('timers'))[0].lastRun, 'Ponavljajući timer: izvršen jednom u toj minuti i ostaje za sutra');
pass(cronMarks === 1, 'Oznaka "Cron radi" upisana samo jednom u 3 minute (besplatni KV: 1000 upisa dnevno)');
Date.now = () => now + 11 * 60000;
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p;
pass(cronMarks === 2, 'Nakon 10 minuta oznaka se obnovi');
Date.now = fakeNow;
x = await jreq('DELETE', '/jarvis/timers?id=t3');
pass(JSON.parse(kvStore.get('timers')).length === 0, 'Brisanje timera');
x = await jreq('GET', '/jarvis/ping');
pass(x.j.result.cron > 0, 'Ping javlja kad je Cron zadnji put radio');
// Pravila (v11): vanjska temperatura s klime (hOn tempOutdoor), prognoza samo kad je klima ne javlja
const rk = { id: 'rk', op: '<', value: 5, loops: '1111111', from: '00:00', to: '23:59', lat: 45.8, lon: 15.9, tz: 'Europe/Zagreb',
  action: { kind: 'tuya', base: 'https://openapi.tuyaeu.com', devId: 'grij', commands: [{ code: 'switch_1', value: true }], label: 'Grijalica', desc: 'upali' } };
x = await jreq('POST', '/jarvis/rules', rk);
const ruleNow = Math.floor(Date.now() / 600000) * 600000 + 600000; // a whole 10 minutes (rules run every 10 min)
let tuyaBefore = tuyaLog.filter(l => l.path.includes('/grij/')).length;
Date.now = () => ruleNow;
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p;
Date.now = fakeNow;
let rlog = JSON.parse(kvStore.get('log') || '[]').find(l => l.id === 'rk');
pass(x.j.success && tuyaLog.filter(l => l.path.includes('/grij/')).length === tuyaBefore + 1 && rlog && rlog.ok && /vani 3 °C \(klima\)/.test(rlog.msg) && meteoCalls === 0,
  'Pravilo: klima javlja 3 °C (prognoza bi bila 20 °C) → izvršeno po klimi, prognoza se ne pita');
delete shadow.tempOutdoor;
x = await jreq('POST', '/jarvis/rules', { ...rk, id: 'rk2', value: 25 });
Date.now = () => ruleNow + 600000;
await w.scheduled({}, env, { waitUntil: p => ctx.p = p }); await ctx.p;
Date.now = fakeNow;
rlog = JSON.parse(kvStore.get('log') || '[]').find(l => l.id === 'rk2');
pass(rlog && rlog.ok && /vani 20 °C \(prognoza\)/.test(rlog.msg) && meteoCalls === 1, 'Klima ne javlja vanjsku temperaturu → pravilo koristi prognozu');
await jreq('DELETE', '/jarvis/rules?id=rk,rk2');
// Tuya passthrough still works
r = await w.fetch(new Request(P + '/v1.0/token?grant_type=1', { headers: { Origin: O, client_id: 'a', sign: 'S', t: '1', sign_method: 'HMAC-SHA256', 'X-Tuya-Base': 'https://openapi.tuyaeu.com' } }), env);
pass(r.status === 200 && (await r.json()).success, 'Stari Tuya prolaz i dalje radi');
// hOn wrong password
expireCognito = JSON.parse(kvStore.get('hon_auth')).cognito; kvStore.delete('hon_auth');
const env2 = { ...env, HON_PASSWORD: 'krivo' };
const t = String(Date.now()); const sign = createHmac('sha256', 'tsecret').update([t, 'GET', '/jarvis/hon/devices', createHash('sha256').update('').digest('hex')].join('\n')).digest('hex').toUpperCase();
r = await w.fetch(new Request(P + '/jarvis/hon/devices', { headers: { Origin: O, 'x-jarvis-t': t, 'x-jarvis-sign': sign } }), env2);
const jj = await r.json();
pass(jj.result[0].error && /HON_EMAIL i HON_PASSWORD/.test(jj.result[0].error), 'Kriva hOn lozinka: jasna poruka uz klimu');

// --- v16: neispravan zapis ne zaustavlja raspored ---
for (const [t, why] of [[{ id: 'x1', kind: 'tuya', at: 1, repeat: true }, 'ponavljanje bez vremena'], [{ id: 'x2', kind: 'tuya', base: 'https://evil.example', devId: 'd', commands: [{ code: 'a', value: 1 }], at: Date.now() + 1e6 }, 'tuđa adresa'],
  [{ id: 'x3', kind: 'tuya', base: 'https://openapi.tuyaeu.com', devId: '../../x', commands: [{ code: 'a', value: 1 }], at: Date.now() + 1e6 }, 'oznaka uređaja s putanjom'], [{ id: '<b>', kind: 'hon', hon: {}, at: 5 }, 'neispravna oznaka']]) {
  x = await jreq('POST', '/jarvis/timers', t);
  pass(!x.j.success && /neispravan timer/.test(x.j.msg), 'Raspored odbija: ' + why);
}
