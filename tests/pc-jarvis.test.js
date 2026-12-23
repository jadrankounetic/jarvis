// v13.0: računala — Jarvis PC preko posrednika (naredbe, datoteke u oba smjera, ekran, daljinski pristup).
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
let pcs = new Set(), pcCmds = [], pcResults = {}, cmdSeq = 0, pcOnline = true, uploads = [];
const files = { f1: { body: '%PDF račun', name: 'Račun struja.pdf', type: 'application/pdf' }, f2: { body: 'JPEGDATA', name: 'ekran.jpg', type: 'image/jpeg' } };
function binRes(body, name, type) { return { ok: true, status: 200, headers: { get: k => ({ 'x-file-name': encodeURIComponent(name), 'x-file-type': type })[k.toLowerCase()] || null }, blob: async () => new Blob([body], { type }), json: async () => ({}) }; }
const asleep = new Set(), pendingSleep = {}; let wakeOld = false;
function fakeAgent(c) {
  if (c.type === 'wake') {
    if (wakeOld && c.pc === 'Radno') return { ok: false, error: 'nepoznata naredba wake' };
    const t = c.args.mac === '1c:69:7a:0a:12:34' ? 'NUC' : null;
    if (t && asleep.has(t)) setTimeout(() => { asleep.delete(t); for (const q of pendingSleep[t] || []) pcResults[q.id] = fakeAgent(q.b); pendingSleep[t] = []; }, 2000);
    return { ok: true, data: { sent: 12, to: ['255.255.255.255', '192.168.1.255'], by: c.pc } };
  }
  const a = c.args || {};
  if (c.type === 'status' && c.pc === 'NUC') return { ok: true, data: { os: 'Windows 11 Pro', cpu: 3, memUsed: 4e9, memTotal: 16e9, uptime: 600, agent: 6, net: [{ ifname: 'Wi-Fi', mac: 'aa:aa:aa:aa:aa:aa', ip: '192.168.1.40', mask: '255.255.255.0' }, { ifname: 'Ethernet', mac: '1c:69:7a:0a:12:34', ip: '192.168.1.23', mask: '255.255.255.0' }] } };
  if (c.type === 'status') return { ok: true, data: { name: 'STARO-PC', os: 'Windows 7', cpu: 12, memUsed: 3.2 * 1073741824, memTotal: 8 * 1073741824, diskFree: 120 * 1073741824, diskTotal: 500 * 1073741824, uptime: 3 * 3600 + 20 * 60, agent: 1 } };
  if (c.type === 'media' && (a.action === 'set' || a.action === 'get')) {
    if (c.pc === 'Staro') return { ok: false, error: 'nepoznata radnja ' + a.action };
    return { ok: true, data: { action: a.action, level: a.action === 'set' ? a.level : 64, muted: a.action === 'get' } };
  }
  if (c.type === 'power' || c.type === 'media') return { ok: true, data: { action: a.action } };
  if (c.type === 'music') return { ok: true, data: { tracks: 42 } };
  if (c.type === 'film') {
    if (c.pc === 'Staro') return { ok: false, error: 'nepoznata naredba film' };
    if (a.action === 'close') { film.state = 'closed'; return { ok: true, data: { state: 'closed' } }; }
    if (a.action === 'seek') film.position = Math.max(0, film.position + a.seconds);
    if (a.action === 'goto') film.position = a.position;
    if (a.action === 'pause') film.state = 'paused';
    if (a.action === 'play') film.state = 'playing';
    return { ok: true, data: { ...film } };
  }
  if (c.type === 'clipboard') {
    if (c.pc === 'Staro') return { ok: false, error: 'nepoznata naredba clipboard' };
    if (a.action === 'set') { clipText = a.text; return { ok: true, data: { set: a.text.length } }; }
    return { ok: true, data: { text: clipText, length: clipText.length } };
  }
  if (c.type === 'video') {
    if (c.pc === 'Staro') return { ok: false, error: 'nepoznata naredba video' }; // old Jarvis PC 2
    if (a.url) return { ok: true, data: { kind: 'url', playing: a.url } };
    if (a.youtube) return { ok: true, data: { kind: 'youtube', playing: 'Sarma — recept', id: 'abcdefghijk' } };
    if (c.pc === 'Radno' && a.player === 'mpc-hc') return { ok: false, error: 'na računalu nije instaliran player "mpc-hc"' };
    return { ok: true, data: { kind: 'file', playing: 'Avatar 2009.mkv', player: a.player || 'default', others: ['Avatar 2.mp4'], total: 2 } };
  }
  if (c.type === 'open') return a.target === 'nesto cudno' ? { ok: false, error: 'ne znam otvoriti "nesto cudno"' } : { ok: true, data: { opened: a.target, kind: 'program' } };
  if (c.type === 'find') return { ok: true, data: { items: a.name === 'racun struja' ? [{ name: 'Račun struja.pdf', path: 'C:\\D\\Račun struja.pdf', size: 10 }] : a.name === 'slika' ? [{ name: 'slika1.jpg', path: 'C:\\P\\slika1.jpg', size: 5 }, { name: 'slika2.jpg', path: 'C:\\P\\slika2.jpg', size: 6 }] : [] } };
  if (c.type === 'send_file') return { ok: true, data: { fileId: 'f1', name: 'Račun struja.pdf', size: 10, type: 'application/pdf' } };
  if (c.type === 'screenshot') return { ok: true, data: { fileId: 'f2', name: 'ekran.jpg', size: 8, type: 'image/jpeg' } };
  if (c.type === 'list') return { ok: true, data: a.folder ? { path: 'C:\\Users\\J\\Documents', parent: '', items: [{ name: 'Računi', path: 'C:\\Users\\J\\Documents\\Računi', dir: true }, { name: 'Račun struja.pdf', path: 'C:\\D\\Račun struja.pdf', dir: false, size: 10 }], total: 2 } : { path: '', roots: true, items: [{ name: 'dokumenti', path: 'C:\\Users\\J\\Documents', dir: true }] } };
  return { ok: false, error: 'nepoznato' };
}
let srvVersion = 5, oldWorker = false, honSecrets = true, srvTimers = [], honCalls = [], badSigns = 0;
let ac = { mac: 'aa-bb', type: 'AC', name: 'Klima dnevni', model: 'AS71PEPHRA', limits: { min: 16, max: 30, modes: ['0', '1', '2', '4', '6'] }, state: { online: true, on: false, mode: 4, temp: 21, room: 19.5, fan: 3 } };
function worker(url, opts) {
  const u = new URL(url), method = opts.method || 'GET';
  const body = opts.body == null ? '' : typeof opts.body === 'string' ? opts.body : Buffer.from(opts.body.buffer ? opts.body.buffer.slice(opts.body.byteOffset, opts.body.byteOffset + opts.body.byteLength) : opts.body);
  if (oldWorker) return res({ success: false, code: 400, msg: 'bad X-Tuya-Base' }, 400);
  const h = opts.headers || {};
  const expect = nodeCrypto.createHmac('sha256', SECRET).update([h['x-jarvis-t'], method, u.pathname + u.search, nodeCrypto.createHash('sha256').update(body).digest('hex')].join('\n')).digest('hex').toUpperCase();
  if (h['x-jarvis-sign'] !== expect) { badSigns++; return res({ success: false, msg: 'neispravan potpis' }, 401); }
  const b = body && typeof body === 'string' ? JSON.parse(body) : null;
  if (u.pathname === '/jarvis/ping') return res({ success: true, result: { version: srvVersion, kv: true, tuya: true, hon: honSecrets, cron: Date.now() - 4 * 60000 } });
  if (u.pathname === '/jarvis/timers') {
    if (method === 'POST') { srvTimers.push(b); return res({ success: true, result: true }); }
    if (method === 'DELETE') { const ids = u.searchParams.get('id').split(','); srvTimers = srvTimers.filter(t => !ids.includes(t.id)); return res({ success: true, result: true }); }
    return res({ success: true, result: { timers: srvTimers, log: [{ t: Date.now() - 60000, label: 'Svjetlo kuhinja', ok: true, msg: '' }] } });
  }
  if (u.pathname === '/jarvis/pc/pair') { pcs.add(b.name); return res({ success: true, result: { code: 'ABCD-EF23' } }); }
  if (u.pathname === '/jarvis/pc' && method === 'DELETE') { pcs.delete(u.searchParams.get('name')); return res({ success: true, result: true }); }
  if (u.pathname === '/jarvis/pc/cmd') {
    if (!pcs.has(b.pc)) return res({ success: false, msg: `računalo "${b.pc}" nije povezano` });
    const id = 'c' + (++cmdSeq); pcCmds.push({ id, ...b });
    if (asleep.has(b.pc)) (pendingSleep[b.pc] = pendingSleep[b.pc] || []).push({ id, b });
    else if (pcOnline) pcResults[id] = fakeAgent(b);
    return res({ success: true, result: { id } });
  }
  if (u.pathname === '/jarvis/pc/result') { const r = pcResults[u.searchParams.get('id')]; return res({ success: true, result: r ? { done: true, ...r } : { done: false } }); }
  if (u.pathname === '/jarvis/pc/upload') {
    const name = decodeURIComponent(h['x-file-name']); uploads.push({ name, body, pc: u.searchParams.get('pc') });
    const cmdId = 'c' + (++cmdSeq); if (pcOnline) pcResults[cmdId] = { ok: true, data: { path: 'C:\\Users\\J\\Downloads\\Jarvis\\' + name, size: body.length } };
    return res({ success: true, result: { fileId: 'up' + uploads.length, cmdId } });
  }
  if (u.pathname === '/jarvis/pc/file') { const f = files[u.searchParams.get('id')]; return f ? binRes(f.body, f.name, f.type) : res({ success: false, msg: 'nema' }, 404); }
  if (u.pathname === '/jarvis/hon/devices') return res({ success: true, result: [JSON.parse(JSON.stringify(ac)), { mac: 'wm', type: 'WM', name: 'Perilica' }] });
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
const say = async (u, ms) => { await waitFor(idle, 'idle'); speechQueue.push(u); click($('micBtn')); await sleep(80); await waitFor(() => idle() && !speechQueue.length, 'after ' + u, ms); await sleep(200); await waitFor(idle, 'idle2', ms); };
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


const lastCmd2 = () => pcCmds[pcCmds.length - 1];
let film = { file: 'Avatar 2009.mkv', state: 'playing', position: 600, duration: 9000, volume: 80, muted: false };
let clipText = 'Lozinka za wifi: Tajna123';
const lastAssistant = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const cardBy = t => [...d.querySelectorAll('.card-util')].filter(c => c.querySelector('.card-header').textContent.includes(t)).pop();
if (!w.Blob.prototype.arrayBuffer) w.Blob.prototype.arrayBuffer = function () { return new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsArrayBuffer(this); }); };
w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
let downloaded = null; w.HTMLAnchorElement.prototype.click = function () { downloaded = this.download; };

(async () => {
  await sleep(3800);
  console.log('--- 1. Dodavanje računala ---');
  click($('settingsBtn')); await sleep(40);
  pass($('versionLabel').textContent === 'Verzija 15.23', 'Verzija 15.23');
  pass($('pcList').textContent.includes('Još nema povezanih računala'), 'Postavke: još nema računala');
  $('pcNameInput').value = 'Staro'; click($('addPcBtn'));
  // adding a computer asks for a password (the simple one here: this fake proxy has no strong password set)
  await waitFor(() => $('pwModal').dataset.open === 'true', 'password for pairing');
  $('pwInput').value = '1234'; click($('pwConfirm'));
  await waitFor(() => $('pcStatus').textContent.includes('ABCD-EF23'), 'pair');
  pass($('pcStatus').textContent.includes('ABCD-EF23') && $('pcStatus').textContent.includes('jarvis-pc.exe'), 'Kod za povezivanje i uputa');
  $('pcNameInput').value = 'Radno'; click($('addPcBtn'));
  await waitFor(() => $('pwModal').dataset.open === 'true', 'password for pairing 2');
  $('pwInput').value = '1234'; click($('pwConfirm'));
  await waitFor(() => JSON.parse(w.localStorage.getItem('jarvis_pcs')).length === 2, 'pair2');
  pass(d.querySelectorAll('#pcList .pc-set').length === 2, 'Dva računala na popisu');
  const sel = d.querySelector('#pcList .pc-rd[data-i="0"]'); sel.value = 'rustdesk'; sel.dispatchEvent(new w.Event('change'));
  pass(JSON.parse(w.localStorage.getItem('jarvis_pcs'))[0].rd === 'rustdesk', 'Daljinski ekran: RustDesk odabran za Staro');
  srvVersion = 3;
  $('pcNameInput').value = 'Treće'; click($('addPcBtn')); await waitFor(() => /v4/.test($('pcStatus').textContent), 'v3');
  pass($('pcStatus').textContent.includes('zalijepi noviji kod (v4)'), 'Stari posrednik: traži v4');
  srvVersion = 5;
  click($('saveSettings')); await sleep(60);

  console.log('--- 2. Naredbe ---');
  await say('je li staro računalo upaljeno');
  pass(lastCmd2().type === 'status' && lastCmd2().pc === 'Staro' && lastSpeak().startsWith('Računalo Staro je upaljeno (Windows 7). Procesor 12 %, memorija 3,2 od 8,0 GB, na disku C slobodno 120,0 GB, radi 3 h 20 min.'), 'Stanje računala (ime iz rečenice)');
  await say('kako je radno računalo');
  pass(lastCmd2().pc === 'Radno', 'Drugo računalo po imenu');
  let n = pcCmds.length;
  await say('ugasi staro računalo');
  pass(pcCmds.length === n && lastSpeak().includes('Ugasiti računalo Staro?'), 'Gašenje prvo pita');
  await say('da');
  pass(lastCmd2().type === 'power' && lastCmd2().args.action === 'shutdown' && lastSpeak().includes('30 sekundi'), '"da" → gasi za 30 s');
  await say('otkaži gašenje staro računala');
  pass(lastCmd2().args.action === 'cancel', 'Otkaži gašenje');
  n = pcCmds.length;
  await say('ugasi staro računalo za 10 minuta');
  pass(pcCmds.length === n, 'Gašenje s vremenom: ne gasi odmah (ide AI modelu)');
  await say('zaključaj staro računalo');
  pass(lastCmd2().args.action === 'lock', 'Zaključaj');
  await say('uspavaj staro računalo');
  pass(lastCmd2().args.action === 'sleep', 'Uspavaj');
  await say('pojačaj zvuk na starom računalu');
  pass(lastCmd2().type === 'media' && lastCmd2().args.action === 'up' && lastCmd2().args.steps === 8, 'Pojačaj zvuk');
  await say('stišaj jako zvuk na starom računalu');
  pass(lastCmd2().args.action === 'down' && lastCmd2().args.steps === 15, 'Stišaj jako');
  await say('ugasi glazbu na starom računalu');
  pass(lastCmd2().type === 'media' && lastCmd2().args.action === 'play', '"ugasi glazbu" = pauza, ne gašenje računala');
  await say('sljedeća pjesma na starom računalu');
  pass(lastCmd2().args.action === 'next', 'Sljedeća pjesma');
  await say('pusti glazbu na starom računalu');
  pass(lastCmd2().type === 'music' && lastSpeak().includes('42 pjesme'), 'Pusti glazbu');
  await say('otvori chrome na starom računalu');
  pass(lastCmd2().type === 'open' && lastCmd2().args.target === 'chrome' && lastSpeak().includes('Otvoreno'), 'Otvori chrome');
  await say('otvori nešto čudno na starom računalu');
  pass(lastSpeak().includes('ne znam otvoriti'), 'Nepoznato: poruka s računala');

  console.log('--- 3. Datoteke ---');
  await say('pošalji mi račun struja sa starog računala');
  await waitFor(() => cardBy('S RAČUNALA'), 'file card');
  pass(lastCmd2().type === 'send_file' && cardBy('S RAČUNALA').textContent.includes('Račun struja.pdf'), '"pošalji mi račun struja s računala" → nađe i prenese na mobitel');
  click([...cardBy('S RAČUNALA').querySelectorAll('.util-actions button')].find(b => b.textContent.includes('Spremi')));
  pass(downloaded === 'Račun struja.pdf', 'Spremi na mobitel s pravim imenom');
  await say('nađi slika na starom računalu');
  await waitFor(() => cardBy('RAČUNALO · Staro') && cardBy('RAČUNALO · Staro').querySelectorAll('.pc-item').length === 2, 'list');
  pass(lastSpeak().includes('Našao sam 2'), 'Više pogodaka: popis za dodir');
  await say('pokaži dokumente sa starog računala');
  await waitFor(() => cardBy('DOCUMENTS'), 'browse');
  const br = cardBy('DOCUMENTS');
  pass(br && br.querySelector('.pc-item').textContent.includes('📁') && br.textContent.includes('Račun struja.pdf'), 'Preglednik mapa: Dokumenti');
  click([...br.querySelectorAll('.pc-item')].find(b => b.textContent.includes('Račun struja.pdf')));
  await waitFor(() => lastCmd2().type === 'send_file', 'tap file'); await sleep(300);
  pass(lastCmd2().type === 'send_file', 'Dodir datoteke → prijenos na mobitel');

  console.log('--- 4. Mobitel → računalo ---');
  let picks = [];
  const file1 = new w.File(['abc'], 'Slika 1.jpg', { type: 'image/jpeg' }), file2 = new w.File(['defg'], 'Slika 2.jpg', { type: 'image/jpeg' });
  const origCreate = d.createElement.bind(d);
  d.createElement = (tag) => { const el = origCreate(tag); if (tag === 'input') { el.click = () => { picks.push({ multiple: el.multiple, accept: el.accept }); Object.defineProperty(el, 'files', { value: [file1, file2] }); el.dispatchEvent(new w.Event('change')); }; } return el; };
  await say('pošalji slike na staro računalo');
  await waitFor(() => cardBy('NA RAČUNALO') && cardBy('NA RAČUNALO').textContent.includes('Mapa'), 'upload');
  await sleep(300);
  pass(picks.length === 1 && picks[0].multiple && picks[0].accept === 'image/*,video/*', 'Glasom: galerija se odmah otvara (dodir mikrofona), više slika odjednom');
  pass(uploads.length === 2 && uploads[0].name === 'Slika 1.jpg' && uploads[1].name === 'Slika 2.jpg' && String(uploads[1].body) === 'defg' && uploads.every(u => u.pc === 'Staro'), 'Obje slike poslane na računalo (binarno, potpisano)');
  pass([...d.querySelectorAll('.msg-assistant .msg-text')].some(m => m.textContent.includes('Poslano na računalo Staro: 2 datoteke')), 'Potvrda: "Poslano na računalo Staro: 2 datoteke"');
  pass(badSigns === 0, 'Svi zahtjevi ispravno potpisani (i binarni)');
  picks = [];
  await say('otvori galeriju za staro računalo');
  await waitFor(() => uploads.length === 4 && cardBy('NA RAČUNALO').textContent.includes('Mapa'), 'gal2'); await sleep(200);
  pass(picks.length === 1 && uploads.length === 4, '"otvori galeriju za računalo" → isto');
  picks = [];
  const sc = cardBy('NA RAČUNALO');
  pass([...sc.querySelectorAll('button')].some(b => b.textContent.includes('Još slika')), 'Nakon slanja: tipka "Još slika"');
  pcOnline = false; picks = [];
  const upBefore = uploads.length;
  await waitFor(idle, 'idle'); speechQueue.push('pošalji slike na staro računalo'); click($('micBtn'));
  await waitFor(() => cardBy('NA RAČUNALO').textContent.includes('čekaju do 24 sata'), 'pending', 40000); await sleep(300); await waitFor(idle, 'idle');
  pass(uploads.length === upBefore + 2 && cardBy('NA RAČUNALO').querySelectorAll('.util-row').length === 2 && cardBy('NA RAČUNALO').textContent.includes('⏳'), 'Računalo spava: obje slike predane posredniku i označene "čeka računalo"');
  pass([...d.querySelectorAll('.msg-assistant .msg-text')].some(m => m.textContent.includes('2 datoteke čeka') && m.textContent.includes('24 sata')), 'Poruka: čekaju i spremit će se kad se računalo probudi');
  pcOnline = true;
  d.createElement = origCreate;

  console.log('--- 5. Ekran i daljinski ---');
  await say('pokaži ekran starog računala');
  await waitFor(() => cardBy('EKRAN'), 'screen');
  pass(cardBy('EKRAN') && cardBy('EKRAN').querySelector('img') && lastCmd2().type === 'screenshot', 'Slika ekrana u kartici');
  await say('daljinski pristup starom računalu');
  pass(lastSpeak().startsWith('Otvaram RustDesk'), 'Daljinski pristup: RustDesk');
  let opened = null; w.open = (u) => { opened = u; };
  const l = JSON.parse(w.localStorage.getItem('jarvis_pcs')); l[1].rd = 'crd'; w.localStorage.setItem('jarvis_pcs', JSON.stringify(l));
  await say('spoji se na radno računalo');
  pass(opened === 'https://remotedesktop.google.com/access' && lastSpeak() === 'Otvaram Chrome Remote Desktop.', 'Daljinski pristup: Chrome Remote Desktop (na računalu web, na Androidu aplikacija)');
  l[1].rd = 'rdp'; w.localStorage.setItem('jarvis_pcs', JSON.stringify(l));
  await say('spoji se na radno računalo');
  pass(lastSpeak().includes('Windows App') && lastSpeak().includes('samo kod kuće'), 'Daljinski pristup: Windows App (RDP, Windows Pro)');

  console.log('--- 6. Ugašeno računalo i AI alat ---');
  pcOnline = false;
  const t0 = Date.now();
  await waitFor(idle, 'idle'); speechQueue.push('je li radno računalo upaljeno'); click($('micBtn'));
  await waitFor(() => /ne javlja/.test(lastSpeak()), 'offline', 35000); await sleep(300); await waitFor(idle, 'idle');
  pass(lastSpeak().includes('se ne javlja'), 'Ugašeno računalo: "se ne javlja" nakon čekanja');
  pcOnline = true;
  modelPlan = (fr) => fr.length === 0 ? { name: 'pc_control', args: { action: 'shutdown', pc: 'Staro' } } : null;
  n = pcCmds.length;
  await say('hej ugasi mi onaj stari kompić kad stigneš');
  pass(pcCmds.length === n, 'AI alat: gašenje bez potvrde se ne izvršava');
  modelPlan = (fr) => fr.length === 0 ? { name: 'pc_control', args: { action: 'open', pc: 'Staro', target: 'word' } } : null;
  await say('treba mi word na kompiću');
  pass(lastCmd2().type === 'open' && lastCmd2().args.target === 'word', 'AI alat: otvori word');
  modelPlan = null;
  n = calls.length;
  await say('koliko košta dobro računalo');
  pass(calls.length === n + 1 && $('stateLabel').textContent === 'STANDBY', '"računalo" u običnom pitanju više ne otvara kameru za dokument ("račun" ≠ "računalo")');
  n = calls.length; const pcN = pcCmds.length, honN = honCalls.length, upN = uploads.length;
  await say('pošalji poruku Martini da sam na računalu');
  await say('stavi filter klime na popis');
  await say('kako je nastalo prvo računalo na svijetu i tko ga je izumio');
  pass(pcCmds.length === pcN && honCalls.length === honN && uploads.length === upN && !cardBy('NA RAČUNALO · Staro') === false || pcCmds.length === pcN, 'Poruka, popis i opće pitanje koji spominju računalo/klimu nisu naredbe uređajima');
  pass(JSON.parse(w.localStorage.getItem('jarvis_shopping') || '[]').some(i => i.text === 'filter klime') && honCalls.length === honN, '"stavi filter klime na popis" ide na popis, klima se ne pali');
  // ---- video (v14.1) ----
  { const l = JSON.parse(w.localStorage.getItem('jarvis_pcs')); l.push({ name: 'NUC' }); w.localStorage.setItem('jarvis_pcs', JSON.stringify(l)); pcs.add('NUC'); }
  await say('pusti film avatar na NUC-u');
  pass(lastCmd2().pc === 'NUC' && lastCmd2().type === 'video' && lastCmd2().args.what === 'avatar' && lastCmd2().args.player === 'mpc-hc' && lastSpeak().startsWith('Puštam Avatar 2009 na računalu NUC u MPC-HC-u.') && lastSpeak().includes('Avatar 2.mp4'),
    '"pusti film avatar na NUC-u": računalo po imenu, zadano MPC-HC, spominje i druge pogotke');
  await say('pusti film avatar u VLC-u na NUC-u');
  pass(lastCmd2().args.what === 'avatar' && lastCmd2().args.player === 'vlc' && lastSpeak().startsWith('Puštam Avatar 2009 na računalu NUC u VLC-u.'), '"… u VLC-u": player za taj put');
  { const l = JSON.parse(w.localStorage.getItem('jarvis_pcs')); l.find(p => p.name === 'NUC').player = 'potplayer'; w.localStorage.setItem('jarvis_pcs', JSON.stringify(l)); }
  await say('pusti video avatar na NUC-u');
  pass(lastCmd2().args.player === 'potplayer', 'Player odabran u postavkama računala');
  await say('pusti video avatar na NUC-u u zadanom playeru');
  { const v = [...pcCmds].reverse().find(c => c.type === 'video'); pass(v.args.player === 'default' && v.args.what === 'avatar', '"u zadanom playeru" nadjača postavku'); }
  // exact volume
  await say('stavi glasnoću na 95% na NUC-u');
  pass(lastCmd2().pc === 'NUC' && lastCmd2().type === 'media' && lastCmd2().args.action === 'set' && lastCmd2().args.level === 95 && lastSpeak() === 'Glasnoća na računalu NUC je sad 95 %.', 'Glasnoća 95 %');
  await say('zvuk na radnom računalu 40 posto');
  pass(lastCmd2().pc === 'Radno' && lastCmd2().args.level === 40, '"zvuk na radnom računalu 40 posto"');
  await say('pojačaj zvuk na NUC-u do kraja');
  pass(lastCmd2().args.level === 100, '"do kraja" = 100 %');
  await say('kolika je glasnoća na NUC-u');
  pass(lastCmd2().args.action === 'get' && lastSpeak() === 'Glasnoća na računalu NUC je 64 % (zvuk je utišan).', 'Čitanje glasnoće');
  await say('pojačaj zvuk na NUC-u');
  pass(lastCmd2().args.action === 'up', 'Obično "pojačaj" i dalje pojačava korakom');
  await say('stavi glasnoću na 30 na starom računalu');
  pass(lastSpeak().includes('treba novi Jarvis PC (verzija 4)'), 'Stari Jarvis PC: kaže da treba verzija 4');
  await say('stavi glasnoću na 20 na Win7');
  pass(!(lastCmd2().args.level === 7), 'Ime računala s brojem ("Win7") ne postaje glasnoća');
  await say('pusti na NUC-u na youtubeu recept za sarmu');
  pass(lastCmd2().args.youtube === true && lastCmd2().args.what === 'recept za sarmu' && lastSpeak() === 'Puštam na YouTubeu: Sarma — recept.', 'YouTube: traži "recept za sarmu" i pusti prvi rezultat');
  await say('pokreni youtube video mačke na nucu');
  pass(lastCmd2().args.youtube === true && lastCmd2().args.what === 'macke', '"pokreni youtube video mačke na nucu"');
  await say('pusti video godišnji odmor 2025 na radnom računalu');
  pass(lastCmd2().pc === 'Radno' && lastCmd2().args.what === 'godisnji odmor 2025' && lastCmd2().args.player === 'default' && pcCmds[pcCmds.length - 2].args.player === 'mpc-hc'
    && lastSpeak().startsWith('Puštam Avatar 2009 na računalu Radno. MPC-HC nije instaliran'), 'Video na "radnom računalu"; bez MPC-HC-a pusti programom iz Windowsa i kaže to');
  n = pcCmds.length;
  await say('pusti ovaj video na NUC-u');
  pass(pcCmds.length === n && lastSpeak().includes('Podijeli video'), 'Bez podijeljene poveznice: objašnjava kako (ništa ne šalje)');
  await say('pusti glazbu na NUC-u');
  pass(lastCmd2().pc === 'NUC' && lastCmd2().type === 'music', 'Glazba na računalu po imenu (bez riječi "računalo")');
  modelPlan = (fr) => fr.length === 0 ? { name: 'pc_control', args: { action: 'play_video', pc: 'NUC', target: 'lego filmovi', youtube: true } } : null;
  await say('a možeš li mi na onom malom kompjuteru naći lego filmove');
  pass(lastCmd2().type === 'video' && lastCmd2().args.youtube && lastCmd2().args.what === 'lego filmovi', 'AI alat: play_video');
  modelPlan = null;
  // ---- film remote (v14.4) ----
  { const l = JSON.parse(w.localStorage.getItem('jarvis_pcs')); delete l.find(p => p.name === 'NUC').player; w.localStorage.setItem('jarvis_pcs', JSON.stringify(l)); }
  await say('pusti film avatar na NUC-u');
  await waitFor(() => cardBy('DALJINSKI ZA FILM'), 'film card', 8000);
  await sleep(4500); // the remote's first refresh, a few seconds after the film starts
  const fc = cardBy('DALJINSKI ZA FILM');
  pass(fc && fc.textContent.includes('Avatar 2009') && fc.textContent.includes('10:00 / 2:30:00') && [...fc.querySelectorAll('button')].map(b => b.textContent).join('|').includes('⏩ 5 min'), 'Nakon puštanja u MPC-HC-u: kartica daljinskog (naziv, vrijeme, gumbi)');
  n = events.length;
  click([...fc.querySelectorAll('button')].find(b => b.textContent === '⏩ 5 min'));
  await waitFor(() => cardBy('DALJINSKI ZA FILM').textContent.includes('15:00 / 2:30:00'), 'film card refresh', 6000); await sleep(200);
  pass(lastCmd2().pc === 'NUC' && lastCmd2().type === 'film' && lastCmd2().args.seconds === 300 && cardBy('DALJINSKI ZA FILM').textContent.includes('15:00 / 2:30:00') && events.length === n, 'Gumb ⏩ 5 min: premota, kartica se osvježi, Jarvis ništa ne govori');
  await say('pauziraj film');
  pass(lastCmd2().pc === 'NUC' && lastCmd2().args.action === 'pause' && lastSpeak() === 'Pauzirano.', '"pauziraj film" ide na računalo gdje film ide (bez imena)');
  await say('premotaj film 10 minuta');
  pass(lastCmd2().args.action === 'seek' && lastCmd2().args.seconds === 600 && lastSpeak() === 'Premotavam 10 min — sad je 25:00.', '"premotaj film 10 minuta"');
  await say('vrati film pola minute');
  pass(lastCmd2().args.seconds === -30, '"vrati film pola minute"');
  await say('vrati film dvije minute nazad');
  pass(lastCmd2().args.seconds === -120, '"vrati film dvije minute nazad"');
  await say('idi u filmu na 1:20:00');
  pass(lastCmd2().args.action === 'goto' && lastCmd2().args.position === 4800, '"idi u filmu na 1:20:00"');
  await say('skoči na 45. minutu filma');
  pass(lastCmd2().args.action === 'goto' && lastCmd2().args.position === 2700, '"skoči na 45. minutu filma"');
  await say('uključi titlove');
  pass(lastCmd2().args.action === 'subs', '"uključi titlove"');
  await say('promijeni titlove');
  pass(lastCmd2().args.action === 'subnext', '"promijeni titlove"');
  await say('koliko je još do kraja filma');
  pass(lastCmd2().args.action === 'status' && lastSpeak().startsWith('Film je pauziran na 45:00 od 2:30:00 — do kraja još 1 h 45 min'), 'Koliko je do kraja');
  await say('nastavi film');
  pass(lastCmd2().args.action === 'play', '"nastavi film"');
  await say('zatvori film');
  pass(lastCmd2().args.action === 'close' && lastSpeak() === 'Film je zatvoren.', '"zatvori film"');
  await say('pauziraj film na starom računalu');
  pass(lastCmd2().pc === 'Staro' && lastSpeak().includes('verzija 5'), 'Stari Jarvis PC: treba verzija 5');
  w.localStorage.removeItem('jarvis_last_film');
  n = pcCmds.length;
  await say('pauziraj film');
  pass(pcCmds.length === n, 'Bez filma u zadnjih 12 sati "pauziraj film" ne ide na računalo');
  // ---- clipboard and links (v14.4) ----
  await say('pošalji na NUC: Kupiti mlijeko, ćevape i kruh');
  pass(lastCmd2().pc === 'NUC' && lastCmd2().type === 'clipboard' && lastCmd2().args.text === 'Kupiti mlijeko, ćevape i kruh' && lastSpeak().includes('Ctrl+V'), '"pošalji na NUC: …" → međuspremnik (s kvačicama, velikim slovima)');
  await say('što je na međuspremniku NUC-a');
  pass(lastCmd2().args.action === 'get' && lastSpeak() === 'Na međuspremniku računala NUC piše: Kupiti mlijeko, ćevape i kruh' && cardBy('MEĐUSPREMNIK RAČUNALA'), 'Čitanje međuspremnika + kartica s "Kopiraj na mobitel"');
  n = pcCmds.length;
  await say('pošalji poruku Ivanu na WhatsApp: na računalu sam');
  pass(pcCmds.length === n || lastCmd2().type !== 'clipboard', 'Poruka koja spominje računalo nije međuspremnik');
  await say('otvori index.hr na NUC-u');
  pass(lastCmd2().pc === 'NUC' && lastCmd2().type === 'open' && lastCmd2().args.target === 'https://index.hr', '"otvori index.hr na NUC-u" → https://index.hr');
  // ---- Wake-on-LAN (v15.0) ----
  await say('probudi NUC');
  pass(lastSpeak().startsWith('Ne znam MAC adresu računala NUC') || lastSpeak() === 'Računalo NUC je već budno.' || /već budno/.test(lastSpeak()), 'Budno računalo: "već budno" (ili traži MAC)');
  await say('stanje računala NUC');
  const nucW = JSON.parse(w.localStorage.getItem('jarvis_pcs')).find(p => p.name === 'NUC').wake;
  pass(nucW && nucW.mac === '1c:69:7a:0a:12:34' && nucW.ip === '192.168.1.23', 'Iz stanja računala Jarvis zapamti MAC (kabelska kartica ima prednost)');
  asleep.add('NUC');
  n = pcCmds.length;
  await say('probudi NUC', 30000);
  const wk = pcCmds.slice(n).filter(c => c.type === 'wake');
  pass(wk.length === 2 && wk.every(c => c.args.mac === '1c:69:7a:0a:12:34' && c.args.ip === '192.168.1.23') && wk.map(c => c.pc).sort().join() === 'Radno,Staro', 'Signal za buđenje šalju ostala računala (MAC, IP, maska)');
  pass(/^Računalo NUC je budno\.|NUC je budno\./.test(lastSpeak()) && [...d.querySelectorAll('.msg-assistant .msg-text')].some(m => /Poslao sam signal za buđenje preko računala (Staro|Radno)/.test(m.textContent)), 'Čeka da se NUC javi: "NUC je budno"');
  pass(!asleep.has('NUC'), 'NUC se probudio');
  n = pcCmds.length;
  await say('upali glazbu na NUC-u');
  pass(!pcCmds.slice(n).some(c => c.type === 'wake' || (c.type === 'status' && c.pc === 'NUC')), '"upali glazbu na NUC-u" nije buđenje');
  click($('settingsBtn')); await sleep(80);
  const macIn = [...d.querySelectorAll('.pc-mac')].find(i => i.value === '1c:69:7a:0a:12:34');
  pass(!!macIn, 'Settings → Računala: MAC za buđenje');
  click($('closeSettings') || $('saveSettings')); await sleep(60);
  modelPlan = (fr) => fr.length === 0 ? { name: 'pc_control', args: { action: 'set_volume', pc: 'NUC', level: 55 } } : null;
  await say('namjesti onaj mali kompjuter da bude ugodno za gledanje');
  pass(lastCmd2().args.action === 'set' && lastCmd2().args.level === 55, 'AI alat: set_volume');
  modelPlan = null;
  click($('settingsBtn')); await sleep(80);
  const psel = [...d.querySelectorAll('.pc-player')];
  pass(psel.length === 3 && psel[2].value === 'mpc-hc' && psel[0].value === 'mpc-hc' && [...psel[0].options].map(o => o.value).join() === 'mpc-hc,vlc,windows media player,potplayer,default' && psel[0].options[0].textContent === 'MPC-HC (zadano)', 'Settings → Računala: izbor playera po računalu');
  process.exit(0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
