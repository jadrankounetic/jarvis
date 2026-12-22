// v12.0: posrednik v2 — raspored na Cloudflareu (radi i kad je Jarvis zatvoren) i Haier hOn klima.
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
let cloudTimers = [], timerSeq = 0, timerForbid = false, v1Forbid = false, lastDeleteBody = '', v1Timers = [];
const tuyaLog = [];
// --- fake posrednik v2 ---
let srvVersion = 5, oldWorker = false, honSecrets = true, srvTimers = [], honCalls = [], badSigns = 0;
let secondAc = false;
let ac = { mac: 'aa-bb', type: 'AC', name: 'Klima dnevni', model: 'AS71PEPHRA', limits: { min: 16, max: 30, modes: ['0', '1', '2', '4', '6'] }, state: { online: true, on: false, mode: 4, temp: 21, room: 19.5, fan: 3 } };
function worker(url, opts) {
  const u = new URL(url), method = opts.method || 'GET', body = opts.body || '';
  if (oldWorker) return res({ success: false, code: 400, msg: 'bad X-Tuya-Base' }, 400);
  const h = opts.headers || {};
  const expect = nodeCrypto.createHmac('sha256', SECRET).update([h['x-jarvis-t'], method, u.pathname + u.search, nodeCrypto.createHash('sha256').update(body).digest('hex')].join('\n')).digest('hex').toUpperCase();
  if (h['x-jarvis-sign'] !== expect) { badSigns++; return res({ success: false, msg: 'neispravan potpis' }, 401); }
  const b = body ? JSON.parse(body) : null;
  if (u.pathname === '/jarvis/ping') return res({ success: true, result: { version: srvVersion, kv: true, tuya: true, hon: honSecrets, cron: Date.now() - 4 * 60000 } });
  if (u.pathname === '/jarvis/timers') {
    if (method === 'POST') { srvTimers.push(b); return res({ success: true, result: true }); }
    if (method === 'DELETE') { const ids = u.searchParams.get('id').split(','); srvTimers = srvTimers.filter(t => !ids.includes(t.id)); return res({ success: true, result: true }); }
    return res({ success: true, result: { timers: srvTimers, log: [{ t: Date.now() - 60000, label: 'Svjetlo kuhinja', ok: true, msg: '' }] } });
  }
  if (u.pathname === '/jarvis/hon/devices') return res({ success: true, result: [JSON.parse(JSON.stringify(ac)), ...(secondAc ? [{ ...JSON.parse(JSON.stringify(ac)), mac: 'cc-dd', name: 'Klima spavaća' }] : []), { mac: 'wm', type: 'WM', name: 'Perilica' }] });
  if (u.pathname === '/jarvis/hon/set') {
    honCalls.push(b);
    if (b.temp != null && (b.temp < 16 || b.temp > 30)) return res({ success: false, msg: 'tempSel: vrijednost nije dopuštena' });
    if (b.on === false) ac.state.on = false; else Object.assign(ac.state, { on: true }, b.mode != null ? { mode: b.mode } : {}, b.temp != null ? { temp: b.temp } : {}, b.fan != null ? { fan: b.fan } : {});
    return res({ success: true, result: { ...ac.state } });
  }
  return res({ success: false, msg: 'nepoznata putanja' });
} let badSign = 0, forbidDevices = false, corsBlock = false, tokenCount = 0;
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
  m = /^\/v2\.0\/cloud\/timer\/device\/(\w+)(\/batch)?$/.exec(u.pathname);
  if (m) {
    if (timerForbid) return res({ success: false, code: 28841105, msg: 'No permissions. This project is not authorized to call this API' });
    const id = m[1];
    if ((opts.method || 'GET') === 'POST') { const b = JSON.parse(body); cloudTimers.push({ dev: id, timer_id: String(++timerSeq), ...b }); return res({ success: true, result: true }); }
    if (opts.method === 'GET' || !opts.method) return res({ success: true, result: cloudTimers.filter(t => t.dev === id) });
    if (opts.method === 'DELETE' && m[2]) { const ids = u.searchParams.get('timer_ids').split(','); lastDeleteBody = body; cloudTimers = cloudTimers.filter(t => !(t.dev === id && ids.includes(t.timer_id))); return res({ success: true, result: true }); }
  }
  m = /^\/v1\.0\/devices\/(\w+)\/timers(?:\/categories\/(\w+))?$/.exec(u.pathname);
  if (m) {
    if (v1Forbid) return res({ success: false, code: 1106, msg: 'permission deny' });
    if (opts.method === 'POST') { const b = JSON.parse(body); v1Timers.push({ dev: m[1], ...b }); return res({ success: true, result: true }); }
    if (opts.method === 'DELETE' && m[2]) { v1Timers = v1Timers.filter(x => !(x.dev === m[1] && x.category === m[2])); return res({ success: true, result: true }); }
  }
  return res({ success: false, code: 1108, msg: 'uri path invalid' });
}
const calls = []; let modelPlan = null;
async function fakeFetch(url, opts = {}) {
  url = String(url);
  if (url.startsWith('https://proxy.example/jarvis/')) return worker(url, opts);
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
    w.localStorage.setItem('jarvis_gemini_key', 'g'); w.localStorage.setItem('jarvis_tuya_id', ID); w.localStorage.setItem('jarvis_tuya_secret', SECRET); w.localStorage.setItem('jarvis_tuya_proxy', 'https://proxy.example'); w.localStorage.setItem('jarvis_boot_sequence', 'false'); w.localStorage.setItem('jarvis_lang', 'hr-HR');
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


const lastCmd = () => [...tuyaLog].reverse().find(x => x.method === 'POST' && /commands$/.test(x.path));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
function nextAt(h, mi) { const d = new Date(); d.setSeconds(0, 0); d.setHours(h, mi); if (d <= new Date()) d.setDate(d.getDate() + 1); return d; }
const timers = () => JSON.parse(w.localStorage.getItem('jarvis_tuya_timers') || '[]');


const lastHon = () => honCalls[honCalls.length - 1];

(async () => {
  await sleep(3800);
  pass(JSON.parse(w.localStorage.getItem('jarvis_proxy_info') || '{}').version === 5, 'Pri pokretanju: posrednik v5 prepoznat');
  pass(JSON.parse(w.localStorage.getItem('jarvis_hon_devices') || '[]').length === 1, 'Pri pokretanju: klima učitana (perilica preskočena)');

  console.log('--- 1. Klima glasom ---');
  await say('kolika je temperatura u sobi');
  pass(lastSpeak() === 'Klima dnevni: ugašena, u sobi 19,5 °C.', '"kolika je temperatura u sobi" → stanje i sobna temperatura');
  await say('kolika je vanjska temperatura na klimi');
  pass(/ne javlja vanjsku temperaturu/.test(lastSpeak()) && /v10/.test(lastSpeak()), 'Vanjska temperatura s klime: stari posrednik bez podatka → objašnjenje');
  ac.state.outdoor = 4.5;
  await say('kolika je vanjska temperatura na klimi');
  pass(lastSpeak() === 'Prema klimi vani je 4,5 °C.', '"kolika je vanjska temperatura na klimi" → 4,5 °C s vanjske jedinice');
  await say('koliko je vani prema klimi');
  pass(lastSpeak() === 'Prema klimi vani je 4,5 °C.', '"koliko je vani prema klimi" → isto');
  await say('stanje klime');
  pass(lastSpeak() === 'Klima dnevni: ugašena, u sobi 19,5 °C, vani 4,5 °C.', '"stanje klime" uključuje i vanjsku temperaturu');
  delete ac.state.outdoor;
  await say('upali klimu na grijanje 23');
  pass(JSON.stringify(lastHon()) === '{"mac":"aa-bb","on":true,"mode":4,"temp":23}' && lastSpeak() === 'Klima je upaljena — grijanje, 23 °C.', '"upali klimu na grijanje 23" → grijanje 23 °C');
  await say('klima na 22');
  pass(lastHon().temp === 22 && lastHon().on === true && lastHon().mode === undefined, '"klima na 22" → samo temperatura');
  await say('prebaci klimu na hlađenje');
  pass(lastHon().mode === 1, '"prebaci klimu na hlađenje" → način 1');
  await say('upali klimu na ventilator jako');
  pass(lastHon().mode === 6 && lastHon().fan === 1, '"na ventilator jako" → ventilator, brzina 1');
  await say('postavi klimu na 22,5 stupnja');
  pass(lastHon().temp === 22.5, '"22,5 stupnja" → 22.5');
  await say('ugasi klimu');
  pass(lastHon().on === false && lastSpeak() === 'Klima je ugašena.', '"ugasi klimu"');
  let n = honCalls.length;
  await say('upali klimu na 40');
  pass(honCalls.length === n && lastSpeak().includes('od 16 do 30'), 'Temperatura izvan raspona: poruka bez slanja');
  await say('je li klima upaljena');
  pass(lastSpeak().startsWith('Klima dnevni: ugašena'), '"je li klima upaljena"');
  // two ACs: the name is spoken again, because it tells them apart
  secondAc = true;
  await say('stanje klime');
  await say('ugasi klimu dnevni');
  pass(lastSpeak() === 'Klima dnevni je ugašena.', 'Dvije klime: ime se izgovara da se zna koja je');
  secondAc = false;
  await say('stanje klime');

  console.log('--- 2. Raspored na posredniku ---');
  await say('upali klimu sutra u 7 na grijanje 22');
  let st = srvTimers[srvTimers.length - 1]; const tm = new Date(); tm.setDate(tm.getDate() + 1); tm.setHours(7, 0, 0, 0);
  pass(st && st.kind === 'hon' && st.at === tm.getTime() && st.hon.on === true && st.hon.mode === 4 && st.hon.temp === 22 && st.tz, 'Klima sutra u 7 → timer na posredniku (hOn, grijanje 22)');
  pass(lastSpeak().includes('sutra u 07:00') && !lastSpeak().includes('otvoren'), 'Potvrda bez napomene "samo dok je Jarvis otvoren"');
  await say('ugasi klimu svaki dan u 23 sata');
  st = srvTimers[srvTimers.length - 1];
  pass(st.repeat && st.time === '23:00' && st.loops === '1111111' && st.hon.on === false, 'Klima svaki dan u 23 → ponavljanje na posredniku');
  await say('upali svjetlo u kuhinji u 23 sata');
  st = srvTimers[srvTimers.length - 1];
  pass(st.kind === 'tuya' && st.devId === 'd1' && st.base === 'https://openapi.tuyaeu.com' && st.commands[0].code === 'switch_1' && st.commands[0].value === true && !cloudTimers.length && !v1Timers.length, 'Svjetlo u 23 → posrednik (bez Tuyinih plaćenih timera)');
  await say('upali svjetlo u kuhinji');
  await say('ugasi svjetlo u kuhinji za 5 minuta');
  pass(lastCmd().body.commands[0].code === 'countdown_1' && timers().some(t => t.kind === 'countdown'), '"za 5 minuta" na uređaju s odbrojavanjem i dalje ide na uređaj');
  await say('koji su timeri');
  pass(lastSpeak().includes('Klima dnevni: upali (grijanje, 22 °C) sutra u 07:00') && lastSpeak().includes('Klima dnevni: ugasi svaki dan u 23:00'), '"koji su timeri" → klima s opisom');
  await say('otkaži timer za klimu');
  pass(!srvTimers.some(t => t.kind === 'hon') && lastSpeak() === 'Otkazano: 2.', '"otkaži timer za klimu" → obrisana oba na posredniku');

  console.log('--- 3. Kartica ---');
  await say('pokaži uređaje');
  await waitFor(() => card() && card().textContent.includes('KLIMA'), 'card');
  await sleep(200);
  pass(card().textContent.includes('Klima dnevni') && card().textContent.includes('u sobi 19,5 °C'), 'Kartica: odjeljak KLIMA sa stanjem');
  pass(card().textContent.includes('IZVRŠENO (POSREDNIK)'), 'Kartica: što je posrednik izvršio');
  click(card().querySelector('[data-ac][data-op="power"]')); await waitFor(() => lastHon().on === true && honCalls.length > n, 'power'); await sleep(100);
  pass(lastHon().on === true && card().querySelector('[data-op="power"]').textContent === 'UPALJENA', 'Tipka: upali klimu');
  const t0 = ac.state.temp;
  click(card().querySelector('[data-op="plus"]')); await sleep(150);
  pass(lastHon().temp === t0 + 1, 'Tipka +: temperatura +1');
  click(card().querySelector('[data-op="mode"]')); await sleep(150);
  pass(lastHon().mode != null, 'Tipka načina: sljedeći način');

  console.log('--- 4. AI alati ---');
  modelPlan = (fr) => fr.length === 0 ? { name: 'climate_control', args: { on: true, mode: 'cool', temp: 21 } } : null;
  await say('malo mi je vruće ohladi sobu');
  pass(lastHon().mode === 1 && lastHon().temp === 21, 'climate_control → hlađenje 21');
  modelPlan = (fr) => fr.length === 0 ? { name: 'climate_control', args: { on: false, in_minutes: 60 } } : null;
  await say('neka se klima sama ugasi kad prođe sat');
  st = srvTimers[srvTimers.length - 1];
  pass(st.kind === 'hon' && st.hon.on === false && Math.abs(st.at - (Date.now() - 1000 + 3600000)) < 15000, 'climate_control s in_minutes → timer na posredniku');
  modelPlan = (fr) => fr.length === 0 ? { name: 'climate_status', args: {} } : null;
  await say('kakva je klima');
  pass(/room/.test(JSON.stringify(calls[calls.length - 1].fr)), 'climate_status vraća stanje');
  modelPlan = null;

  console.log('--- 5. Postavke i stari posrednik ---');
  click($('settingsBtn')); await sleep(40);
  pass($('versionLabel').textContent === 'Verzija 15.20', 'Verzija 15.20');
  click($('tuyaTestBtn')); await waitFor(() => /klima/.test($('tuyaStatus').textContent), 'test');
  pass($('tuyaStatus').textContent.includes('Posrednik v5: raspored ✓ (Cron radi, zadnja oznaka prije 4 min)') && $('tuyaStatus').textContent.includes('klima ✓ Klima dnevni'), 'Test veze: posrednik v5, raspored ✓ (Cron prije 4 min), klima ✓');
  srvVersion = 2;
  click($('tuyaTestBtn')); await waitFor(() => /noviji kod/.test($('tuyaStatus').textContent), 'v2 warn');
  pass($('tuyaStatus').textContent.includes('zalijepi noviji kod (v4)'), 'Posrednik v2: upozorenje da treba noviji kod');
  srvVersion = 5;
  pass(badSigns === 0, 'Svi zahtjevi posredniku ispravno potpisani');
  oldWorker = true;
  click($('tuyaTestBtn')); await waitFor(() => /stara verzija/.test($('tuyaStatus').textContent), 'old');
  pass($('tuyaStatus').textContent.includes('stara verzija posrednika'), 'Stari posrednik: jasna poruka da treba novi kod');
  click($('saveSettings')); await sleep(60);
  oldWorker = false; honSecrets = false; w.localStorage.removeItem('jarvis_proxy_info');
  await say('upali klimu');
  pass(lastSpeak().includes('HON_EMAIL'), 'Bez hOn tajni na posredniku: jasna poruka');
  process.exit(0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
