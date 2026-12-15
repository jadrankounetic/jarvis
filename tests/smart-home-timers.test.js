// v11.1: Smart Life — naredbe s vremenom (odbrojavanje uređaja, Tuya cloud timer, Jarvisov timer).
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

(async () => {
  await sleep(3600); // device list loads 3 s after start
  pass(JSON.parse(w.localStorage.getItem('jarvis_tuya_devices') || '[]').length === 4, 'Uređaji učitani pri pokretanju');
  pass(JSON.parse(w.localStorage.getItem('jarvis_tuya_devices')).find(x => x.id === 'd1').sw[0].cd === 'countdown_1', 'Prepoznato odbrojavanje uređaja (countdown_1)');
  pass($('versionLabel') && true, 'Start');

  console.log('--- 1. Za X minuta: odbrojavanje na samom uređaju ---');
  await say('upali svjetlo u kuhinji');
  await say('ugasi svjetlo u kuhinji za 30 minuta');
  let c = lastCmd();
  pass(c && JSON.stringify(c.body) === '{"commands":[{"code":"countdown_1","value":1800}]}' && swOf('d1', 'switch_1') === true, 'Upaljeno svjetlo + "ugasi za 30 minuta" → countdown_1 = 1800 s, svjetlo još gori');
  pass(lastSpeak().startsWith('Svjetlo kuhinja će se ugasiti za 30 minuta (u '), 'Potvrda: "… će se ugasiti za 30 minuta (u HH:MM)"');
  pass(timers().length === 1 && timers()[0].kind === 'countdown', 'Zapamćeno kao odbrojavanje uređaja');

  console.log('--- 2. Tuya cloud timer ---');
  await say('upali svjetlo kuhinja za 10 minuta'); // already on → countdown would switch it off → cloud timer
  let ct = cloudTimers[cloudTimers.length - 1];
  const t10 = new Date(Date.now() + 10 * 60000);
  pass(ct && ct.dev === 'd1' && ct.time === `${pad(t10.getHours())}:${pad(t10.getMinutes())}` && ct.date === ymd(t10) && ct.loops === '0000000', 'Već upaljeno + "upali za 10 minuta" → cloud timer s točnim vremenom i datumom');
  pass(ct.functions.length === 1 && ct.functions[0].code === 'switch_1' && ct.functions[0].value === true && ct.timezone_id, 'Timer: switch_1 = true, vremenska zona');
  pass(timers().find(t => t.kind === 'cloud').timerId === ct.timer_id, 'ID Tuya timera pronađen i zapamćen');
  await say('upali dnevni boravak u 19 sati');
  ct = cloudTimers[cloudTimers.length - 1]; let exp = nextAt(19, 0);
  pass(ct.dev === 'd2' && ct.time === '19:00' && ct.date === ymd(exp) && ct.functions.length === 2, '"upali dnevni boravak u 19 sati" → 19:00, oba prekidača');
  await say('ugasi dnevni boravak svaki dan u 23 sata');
  ct = cloudTimers[cloudTimers.length - 1];
  pass(ct.time === '23:00' && ct.loops === '1111111' && !ct.date && ct.functions[0].value === false, '"svaki dan u 23 sata" → ponavljanje 1111111');
  pass(lastSpeak().includes('svaki dan u 23:00'), 'Potvrda: "svaki dan u 23:00"');
  await say('ugasi dnevni boravak radnim danima u 7 i 30 ujutro');
  ct = cloudTimers[cloudTimers.length - 1];
  pass(ct.time === '07:30' && ct.loops === '0111110', '"radnim danima u 7 i 30 ujutro" → 07:30, pon–pet');
  await say('za pola sata ugasi dnevni boravak');
  ct = cloudTimers[cloudTimers.length - 1]; const t30 = new Date(Date.now() + 30 * 60000);
  pass(ct.time === `${pad(t30.getHours())}:${pad(t30.getMinutes())}` && ct.functions[0].value === false, '"za pola sata ugasi …" (vrijeme na početku) → +30 min (bez odbrojavanja na uređaju → cloud)');
  await say('upali dnevni boravak u pola osam navečer');
  ct = cloudTimers[cloudTimers.length - 1]; exp = nextAt(19, 30);
  pass(ct.time === '19:30' && ct.date === ymd(exp), '"u pola osam navečer" → 19:30');
  await say('upali dnevni boravak sutra u 6');
  ct = cloudTimers[cloudTimers.length - 1]; const tm = new Date(); tm.setDate(tm.getDate() + 1);
  pass(ct.time === '06:00' && ct.date === ymd(tm), '"sutra u 6" → sutra 06:00');

  console.log('--- 3. Bojler s vremenom traži potvrdu ---');
  let n = cloudTimers.length;
  await say('upali bojler u 5 ujutro');
  pass(cloudTimers.length === n && lastSpeak().includes('upaliti') && lastSpeak().includes('05:00'), 'Prvo pita (s vremenom u pitanju)');
  await say('da');
  ct = cloudTimers[cloudTimers.length - 1];
  pass(ct.dev === 'd3' && ct.time === '05:00' && ct.functions[0].code === 'switch', '"da" → timer za bojler u 05:00');
  await say('ugasi bojler za 2 sata');
  ct = cloudTimers[cloudTimers.length - 1];
  pass(ct.dev === 'd3' && ct.functions[0].value === false, 'Gašenje s vremenom ne pita');

  console.log('--- 4. Pregled i otkazivanje ---');
  await say('koji su timeri');
  pass(lastSpeak().startsWith('Zakazano:') && lastSpeak().includes('Svjetlo dnevni boravak: upali') && lastSpeak().includes('svaki dan u 23:00'), '"koji su timeri" → popis');
  const d2Count = cloudTimers.filter(t => t.dev === 'd2').length;
  await say('otkaži timer za dnevni boravak');
  pass(cloudTimers.filter(t => t.dev === 'd2').length === 0 && lastSpeak() === `Otkazano: ${d2Count}.`, `"otkaži timer za dnevni boravak" → obrisano ${d2Count} Tuya timera`);
  pass(/timer_ids/.test(lastDeleteBody), 'Brisanje šalje timer_ids i u tijelu zahtjeva (kako Tuya traži)');
  await say('otkaži timer za kuhinju');
  c = lastCmd();
  pass(JSON.stringify(c.body) === '{"commands":[{"code":"countdown_1","value":0}]}' && !cloudTimers.some(t => t.dev === 'd1'), 'Kuhinja: odbrojavanje vraćeno na 0 i cloud timer obrisan');

  console.log('--- 5. Kartica ---');
  await say('pokaži uređaje');
  await waitFor(() => card(), 'card');
  pass(card().textContent.includes('ZAKAZANO') && card().querySelectorAll('.sh-x').length === 2, 'Kartica: odjeljak ZAKAZANO s 2 timera (bojler)');
  click(card().querySelector('.sh-x')); await sleep(50);
  pass($('pwModal').dataset.open === 'true', '✕ traži lozinku');
  $('pwInput').value = '1234'; click($('pwConfirm')); await sleep(150);
  pass(card().querySelectorAll('.sh-x').length === 1 && timers().length === 1, 'Lozinka 1234 → timer otkazan');

  console.log('--- 6. Kad Tuya odbije novi API timera ---');
  timerForbid = true;
  await say('upali dnevni boravak u 23 sata');
  let v1 = v1Timers[v1Timers.length - 1];
  pass(v1 && v1.dev === 'd2' && v1.instruct[0].time === '23:00' && v1.instruct[0].date === ymd(nextAt(23, 0)) && v1.loops === '0000000' && /^[+-]\d{1,2}:\d{2}$/.test(v1.time_zone) && v1.category.startsWith('jarvis_'), 'Novi API odbijen → stari Tuya timer (v1.0): vrijeme, datum, vremenska zona, kategorija');
  pass(timers().some(t => t.kind === 'cloud1') && lastSpeak() === `Svjetlo dnevni boravak će se upaliti ${nextAt(23, 0).getDate() === new Date().getDate() ? 'danas' : 'sutra'} u 23:00.`, 'Bez napomene — i dalje u Tuyinom oblaku');
  await say('otkaži timer za dnevni boravak');
  pass(v1Timers.length === 0, 'Otkazivanje briše stari Tuya timer (po kategoriji)');
  console.log('--- 7. Kad Tuya odbije oba ---');
  v1Forbid = true;
  await say('ugasi svjetlo u kuhinji u 23 sata'); // kuhinja upaljena, ima odbrojavanje, < 24 h
  let cc = lastCmd(); const sec = Math.round((nextAt(23, 0) - Date.now()) / 1000);
  pass(cc.body.commands[0].code === 'countdown_1' && Math.abs(cc.body.commands[0].value - sec) < 5 && timers().some(t => t.kind === 'countdown'), 'Oba odbijena → "u 23 sata" ide na odbrojavanje uređaja (unutar 24 h)');
  await say('upali dnevni boravak u 23 sata');
  pass(lastSpeak().includes('ne dopušta timere') && lastSpeak().includes('samo ako je Jarvis tada otvoren') && !lastSpeak().includes('IoT Core') && timers().some(t => t.kind === 'local'), 'Bez odbrojavanja → Jarvis pamti sam; poruka ne spominje IoT Core');
  await say('ugasi dnevni boravak svaki dan u 22 sata');
  pass(lastSpeak().includes('ponavljanje ne mogu'), 'Ponavljajući timer bez Tuye: jasna poruka');
  timerForbid = false; v1Forbid = false;
  await say('otkaži sve timere');
  pass(lastSpeak().includes('Otkazati svih 3'), '"otkaži sve timere" → prvo pita');
  await say('da');
  pass(timers().length === 0 && cloudTimers.length === 0, '"da" → sve otkazano');
  await say('upali svjetlo u kuhinji');

  console.log('--- 8. AI alati ---');
  modelPlan = (fr) => fr.length === 0 ? { name: 'smart_home_switch', args: { device: 'dnevni boravak', on: false, in_minutes: 45 } } : null;
  await say('hej moraš mi isključiti dnevni kad prođe 45 minuta');
  ct = cloudTimers[cloudTimers.length - 1];
  pass(ct && ct.dev === 'd2' && ct.functions[0].value === false, 'smart_home_switch s in_minutes → zakazano');
  modelPlan = (fr) => fr.length === 0 ? { name: 'smart_home_switch', args: { device: 'dnevni boravak', on: true, at: '06:15', repeat: 'weekdays' } } : null;
  await say('neka mi se dnevni pali radnim danom u šest i petnaest');
  ct = cloudTimers[cloudTimers.length - 1];
  pass(ct.time === '06:15' && ct.loops === '0111110', 'smart_home_switch s at + repeat → ponavljanje');
  modelPlan = (fr) => fr.length === 0 ? { name: 'smart_home_timers', args: { action: 'cancel', device: 'all' } } : null;
  await say('makni sve što si zakazao');
  pass(cloudTimers.length === 0 && timers().length === 0, 'smart_home_timers cancel → sve otkazano');
  modelPlan = null;

  console.log('--- 9. Bez vremena i dalje odmah ---');
  await say('upali svjetlo u kuhinji');
  pass(swOf('d1', 'switch_1') === true && timers().length === 0, '"upali svjetlo u kuhinji" (riječ "u" bez vremena) → odmah');
  click($('settingsBtn')); await sleep(40);
  pass($('versionLabel').textContent === 'Verzija 15.11.1', 'Verzija 15.11.1');
  process.exit(0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
