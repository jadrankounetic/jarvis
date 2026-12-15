// v11.0: Smart Life / Tuya — prekidači (pali / gasi) glasom, tekstom, karticom i preko AI alata.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const nodeCrypto = require('crypto');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o, status = 200) => ({ ok: status < 400, status, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
const ID = 'testaccessid123', SECRET = 'testsecret456';
// --- fake Tuya cloud ---
const devices = [
  { id: 'd1', name: 'Svjetlo kuhinja', online: true, category: 'kg', status: [{ code: 'switch_1', value: false }, { code: 'countdown_1', value: 0 }] },
  { id: 'd2', name: 'Svjetlo dnevni boravak', online: true, category: 'kg', status: [{ code: 'switch_1', value: true }, { code: 'switch_2', value: false }] },
  { id: 'd3', name: 'Bojler', online: true, category: 'cz' }, // no status in list → batch status call
  { id: 'd4', name: 'Utičnica terasa', online: false, category: 'cz', status: [{ code: 'switch', value: false }, { code: 'switch_backlight', value: true }] },
];
const extraStatus = { d3: [{ code: 'switch', value: false }, { code: 'cur_power', value: 0 }] };
const tuyaLog = []; let badSign = 0, forbidDevices = false, corsBlock = false, tokenCount = 0;
function sign(str) { return nodeCrypto.createHmac('sha256', SECRET).update(str).digest('hex').toUpperCase(); }
function sortedPath(u) { const q = [...u.searchParams.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, v]) => `${k}=${v}`).join('&'); return u.pathname + (q ? '?' + q : ''); }
function tuya(url, opts) {
  const u = new URL(url), h = opts.headers || {}, body = opts.body || '';
  const sts = [opts.method || 'GET', nodeCrypto.createHash('sha256').update(body).digest('hex'), '', sortedPath(u)].join('\n');
  const expect = sign(h.client_id + (h.access_token || '') + h.t + sts);
  tuyaLog.push({ method: opts.method, path: u.pathname + u.search, host: u.host, body: body ? JSON.parse(body) : null, okSign: h.sign === expect, base: h['X-Tuya-Base'] });
  if (h.client_id !== ID || h.sign !== expect) { badSign++; return res({ success: false, code: 1004, msg: 'sign invalid' }); }
  if (u.pathname === '/v1.0/token') { tokenCount++; return res({ success: true, result: { access_token: 'tok' + tokenCount, expire_time: 7200, uid: 'u' } }); }
  if (h.access_token !== 'tok' + tokenCount) return res({ success: false, code: 1010, msg: 'token invalid' });
  if (u.pathname === '/v1.0/iot-01/associated-users/devices') {
    if (forbidDevices) return res({ success: false, code: 28841105, msg: 'No permissions. This project is not authorized to call this API' });
    return res({ success: true, result: { devices: JSON.parse(JSON.stringify(devices)), has_more: false } });
  }
  if (u.pathname === '/v1.0/iot-03/devices/status') return res({ success: true, result: u.searchParams.get('device_ids').split(',').map(id => ({ id, status: extraStatus[id] || [] })) });
  let m = /^\/v1\.0\/iot-03\/devices\/(\w+)\/status$/.exec(u.pathname);
  if (m) { const d = devices.find(x => x.id === m[1]); return res({ success: true, result: d.status || extraStatus[d.id] }); }
  m = /^\/v1\.0\/iot-03\/devices\/(\w+)\/commands$/.exec(u.pathname);
  if (m) {
    const d = devices.find(x => x.id === m[1]);
    if (!d.online) return res({ success: false, code: 2001, msg: 'device is offline' });
    for (const c of JSON.parse(body).commands) { const st = (d.status || extraStatus[d.id]).find(s => s.code === c.code); st.value = c.value; }
    return res({ success: true, result: true });
  }
  return res({ success: false, code: 1108, msg: 'uri path invalid' });
}
const calls = []; let modelPlan = null;
async function fakeFetch(url, opts = {}) {
  url = String(url);
  if (url.includes('tuyaeu.com') || url.startsWith('https://proxy.example')) {
    if (corsBlock && !url.startsWith('https://proxy.example')) throw new TypeError('Failed to fetch');
    if (url.startsWith('https://proxy.example')) url = opts.headers['X-Tuya-Base'] + url.slice('https://proxy.example'.length);
    return tuya(url, opts);
  }
  if (!url.includes('generativelanguage')) throw new Error('Unexpected fetch ' + url);
  const b = JSON.parse(opts.body);
  const contents = b.contents || [];
  let li = -1; contents.forEach((c, i) => { if (c.role === 'user' && (c.parts || []).some(p => p.text)) li = i; });
  const lastUser = contents[li];
  const fr = contents.slice(li + 1).flatMap(c => (c.parts || []).filter(p => p.functionResponse).map(p => p.functionResponse));
  calls.push({ user: lastUser ? lastUser.parts.map(p => p.text || '').join('') : '', fr, tools: (b.tools || []).flatMap(t => t.functionDeclarations || []).map(f => f.name) });
  const text = t => res({ candidates: [{ content: { parts: [{ text: t }] } }] });
  if (modelPlan) { const step = modelPlan(fr); if (step) return res({ candidates: [{ content: { parts: [{ functionCall: step }] } }] }); }
  return text(fr.length ? 'Gotovo: ' + JSON.stringify(fr[fr.length - 1].response).slice(0, 200) : 'U redu.');
}
const events = []; const speechQueue = [];
class FakeSR { start() { setTimeout(() => { this.onstart && this.onstart();
  if (speechQueue.length) { const r = [{ transcript: speechQueue.shift() }]; r.isFinal = true; this.onresult && this.onresult({ resultIndex: 0, results: [r] }); }
  this.onend && this.onend(); }, 5); } stop() {} abort() {} }
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    w.localStorage.setItem('jarvis_gemini_key', 'g'); w.localStorage.setItem('jarvis_boot_sequence', 'false'); w.localStorage.setItem('jarvis_lang', 'hr-HR');
    Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
    w.TextEncoder = TextEncoder;
    w.fetch = fakeFetch; w.webkitSpeechRecognition = FakeSR;
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { events.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } };
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const idle = () => $('stateLabel').textContent === 'STANDBY';
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const say = async (u) => { await waitFor(idle, 'idle'); speechQueue.push(u); click($('micBtn')); await sleep(80); await waitFor(() => idle() && !speechQueue.length, 'after ' + u); await sleep(200); await waitFor(idle, 'idle2'); };
const lastSpeak = () => events[events.length - 1] || '';
const dev = id => devices.find(x => x.id === id);
const swOf = (id, code) => (dev(id).status || extraStatus[id]).find(s => s.code === code).value;
const card = () => [...d.querySelectorAll('.card-util')].filter(c => c.textContent.includes('PAMETNA KUĆA')).pop();

(async () => {
  await sleep(300);
  console.log('--- 1. Postavke i test veze ---');
  let n = calls.length;
  await say('upali svjetlo u kuhinji');
  pass(calls.length === n + 1 && tuyaLog.length === 0, 'Bez Tuya ključeva naredba ide modelu (Smart Life nije podešen)');
  pass(calls[n].tools.includes('smart_home_switch') && calls[n].tools.includes('smart_home_devices'), 'Model ima alate smart_home_devices i smart_home_switch');
  click($('settingsBtn')); await sleep(40);
  pass($('versionLabel').textContent === 'Verzija 15.11.1', 'Verzija 15.11.1');
  pass($('tuyaRegionSelect').value === 'eu' && $('tuyaSecretInput').type === 'password', 'Postavke: Pametna kuća — zadano Srednja Europa, tajni ključ skriven');
  $('tuyaIdInput').value = ID; $('tuyaSecretInput').value = 'kriva-tajna';
  click($('tuyaTestBtn')); await waitFor(() => $('tuyaStatus').textContent.startsWith('✕'), 'bad sign');
  pass($('tuyaStatus').textContent.includes('potpis nije ispravan'), 'Krivi Secret: jasna poruka (potpis nije ispravan)');
  $('tuyaSecretInput').value = SECRET;
  click($('tuyaTestBtn')); await waitFor(() => $('tuyaStatus').textContent.startsWith('✓'), 'test ok');
  pass($('tuyaStatus').textContent.includes('4 uređaja, 5 prekidača') && $('tuyaStatus').textContent.includes('Bojler'), 'Test veze: 4 uređaja, 5 prekidača (switch_backlight nije prekidač)');
  pass(tuyaLog.filter(x => x.path !== '/v1.0/token?grant_type=1' || true).every(x => x.okSign || x.path.startsWith('/v1.0/token')) && tuyaLog.slice(-3).every(x => x.okSign), 'Potpis HMAC-SHA256 odgovara Tuyinom algoritmu');
  pass(tuyaLog.some(x => x.path.startsWith('/v1.0/iot-03/devices/status?device_ids=d3')), 'Stanje uređaja bez statusa dohvaćeno skupno');
  pass(tuyaLog.every(x => x.host === 'openapi.tuyaeu.com'), 'Zahtjevi idu na podatkovni centar Srednja Europa');
  click($('saveSettings')); await sleep(80);
  pass(w.localStorage.getItem('jarvis_tuya_id') === ID && JSON.parse(w.localStorage.getItem('jarvis_tuya_devices')).length === 4, 'Ključevi i popis uređaja spremljeni na uređaju');

  console.log('--- 2. Glasom ---');
  n = calls.length;
  await say('upali svjetlo u kuhinji');
  pass(swOf('d1', 'switch_1') === true && calls.length === n, '"upali svjetlo u kuhinji" → Svjetlo kuhinja upaljeno, bez AI modela');
  pass(lastSpeak() === 'Upalio sam: Svjetlo kuhinja.', 'Potvrda glasom');
  pass(tuyaLog[tuyaLog.length - 1].method === 'POST' && JSON.stringify(tuyaLog[tuyaLog.length - 1].body) === '{"commands":[{"code":"switch_1","value":true}]}', 'Naredba Tuyi: switch_1 = true');
  await say('ugasi svjetlo u dnevnom boravku');
  pass(swOf('d2', 'switch_1') === false && swOf('d2', 'switch_2') === false, '"ugasi svjetlo u dnevnom boravku" → oba prekidača ugašena');
  await say('upali dnevni boravak dva');
  pass(swOf('d2', 'switch_2') === true && swOf('d2', 'switch_1') === false && lastSpeak().includes('(2)'), '"upali dnevni boravak dva" → samo drugi prekidač');
  await say('upali svjetlo');
  pass(lastSpeak().startsWith('Koji:') && lastSpeak().includes('Svjetlo kuhinja') && lastSpeak().includes('Svjetlo dnevni boravak'), 'Dvosmisleno "upali svjetlo" → pita koji');
  await say('je li svjetlo u kuhinji upaljeno');
  pass(lastSpeak() === 'Svjetlo kuhinja je upaljen.' || lastSpeak().includes('Svjetlo kuhinja je upaljen'), 'Stanje: "je li svjetlo u kuhinji upaljeno"');

  console.log('--- 3. Opasniji uređaji traže potvrdu ---');
  await say('upali bojler');
  pass(swOf('d3', 'switch') === false && lastSpeak().includes('upaliti?'), '"upali bojler" → prvo pita');
  await say('ne');
  pass(swOf('d3', 'switch') === false, '"ne" → bojler ostaje ugašen');
  await say('upali bojler'); await say('da');
  pass(swOf('d3', 'switch') === true && lastSpeak() === 'Upalio sam: Bojler.', '"da" → bojler upaljen');
  await say('ugasi bojler');
  pass(swOf('d3', 'switch') === false, 'Gašenje bez pitanja');
  await say('upali utičnicu na terasi');
  pass(lastSpeak().includes('offline'), 'Offline uređaj: jasna poruka');

  console.log('--- 4. Nepoznat naziv ide dalje ---');
  n = calls.length;
  await say('uključi wake word');
  pass(w.localStorage.getItem('jarvis_wake_word') === 'true' || calls.length === n, '"uključi wake word" i dalje je postavka, ne uređaj');
  await say('isključi wake word');
  n = calls.length;
  await say('upali muziku na radiju');
  pass(calls.length === n + 1, 'Nepoznat uređaj ("upali muziku na radiju") → AI model');

  console.log('--- 5. Sve ---');
  await say('ugasi sve');
  pass(!swOf('d1', 'switch_1') && !swOf('d2', 'switch_2') && !swOf('d3', 'switch') && lastSpeak().startsWith('Ugasio sam 3 uređaja'), '"ugasi sve" → svi dostupni ugašeni (offline preskočen)');
  await say('upali sve');
  pass(lastSpeak().includes('Upaliti svih 3') && !swOf('d1', 'switch_1'), '"upali sve" → prvo pita');
  await say('ne');

  console.log('--- 6. Kartica ---');
  await say('pokaži uređaje');
  await waitFor(() => card(), 'card');
  pass(card() && card().querySelectorAll('.sh-row').length === 4 && card().querySelectorAll('.sh-sw').length === 5, 'Kartica: 4 uređaja, 5 tipki');
  pass(card().querySelector('.sh-sw[data-id="d4"]').disabled && card().textContent.includes('offline'), 'Offline uređaj: tipka onemogućena');
  click(card().querySelector('.sh-sw[data-id="d1"]')); await waitFor(() => swOf('d1', 'switch_1'), 'tap d1');
  await sleep(50);
  pass(swOf('d1', 'switch_1') && card().querySelector('.sh-sw[data-id="d1"]').classList.contains('on'), 'Dodir: Svjetlo kuhinja upaljeno, tipka označena');
  click(card().querySelector('.sh-sw[data-id="d3"]')); await sleep(50);
  pass(!swOf('d3', 'switch') && card().querySelector('.sh-sw[data-id="d3"]').textContent === 'SIGURNO?', 'Bojler: prvi dodir pita "SIGURNO?"');
  click(card().querySelector('.sh-sw[data-id="d3"]')); await waitFor(() => swOf('d3', 'switch'), 'tap2 d3');
  pass(swOf('d3', 'switch'), 'Drugi dodir: bojler upaljen');
  click(card().querySelector('.sh-sw[data-id="d3"]')); await waitFor(() => !swOf('d3', 'switch'), 'tap off');
  pass(!swOf('d3', 'switch'), 'Gašenje jednim dodirom');

  console.log('--- 7. Tekstom ---');
  click($('typeBtn')); $('textInput').value = 'ugasi svjetlo kuhinja'; click($('textSend'));
  await waitFor(() => !swOf('d1', 'switch_1'), 'typed off'); await sleep(100);
  pass(!swOf('d1', 'switch_1'), 'Napisano "ugasi svjetlo kuhinja" radi');
  click($('textClose'));

  console.log('--- 8. AI alati ---');
  modelPlan = (fr) => fr.length === 0 ? { name: 'smart_home_switch', args: { device: 'bojler', on: true } } : null;
  await say('hej zagrij mi vodu za tuširanje');
  let lastCall = calls[calls.length - 1];
  pass(!swOf('d3', 'switch') && JSON.stringify(lastCall.fr).includes('NOT done'), 'Alat: bojler bez potvrde se ne pali — model mora pitati');
  modelPlan = (fr) => fr.length === 0 ? { name: 'smart_home_switch', args: { device: 'bojler', on: true, confirmed: true } } : null;
  await say('da upali ga');
  pass(swOf('d3', 'switch'), 'Alat s confirmed: true → bojler upaljen');
  modelPlan = (fr) => fr.length === 0 ? { name: 'smart_home_devices', args: {} } : null;
  await say('koji su mi uređaji upaljeni');
  lastCall = calls[calls.length - 1];
  pass(JSON.stringify(lastCall.fr).includes('Bojler') && /on\\*":true/.test(JSON.stringify(lastCall.fr)), 'Alat smart_home_devices vraća uređaje sa stanjem');
  modelPlan = null;

  console.log('--- 9. Istekao token, zabrana, CORS, posrednik ---');
  const before = tokenCount; tokenCount++; // server-side the old token is no longer valid
  await say('ugasi bojler');
  pass(!swOf('d3', 'switch') && tokenCount === before + 2, 'Istekao token: Jarvis sam uzme novi i ponovi naredbu');
  forbidDevices = true;
  await say('osvježi uređaje');
  pass(lastSpeak().includes('IoT Core'), 'Istekao besplatni period / bez dozvole: poruka spominje uslugu IoT Core');
  forbidDevices = false;
  corsBlock = true;
  await say('upali svjetlo u kuhinji');
  pass(lastSpeak().includes('CORS') && lastSpeak().includes('posrednik'), 'Blokada preglednika (CORS): jasna poruka o posredniku');
  w.localStorage.setItem('jarvis_tuya_proxy', 'https://proxy.example/');
  await say('upali svjetlo u kuhinji');
  const lp = tuyaLog[tuyaLog.length - 1];
  pass(swOf('d1', 'switch_1') && lp.base === 'https://openapi.tuyaeu.com' && lp.okSign, 'S posrednikom: zahtjev prolazi, potpis isti, posrednik zna podatkovni centar');
  corsBlock = false; w.localStorage.removeItem('jarvis_tuya_proxy');

  console.log('--- 10. Privatnost ---');
  const cloudLines = html.split('\n').filter(l => /const CLOUD_(DATA|SETTING|SECRET)_KEYS/.test(l)).join(' ');
  pass(cloudLines.length > 0 && !/tuya/i.test(cloudLines), 'Tuya ključevi i uređaji se ne sinkroniziraju u oblak');
  process.exit(0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
