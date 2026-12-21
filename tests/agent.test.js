// AI agent u pozadini: prijedlog zadatka, potvrda, lozinka, popis i brisanje (posrednik v13 je lažni).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (obj, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(obj ?? null)), text: async () => JSON.stringify(obj ?? null), clone() { return this; } });
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tool = (name, input) => ({ content: [{ type: 'tool_use', id: 't' + Math.random().toString(36).slice(2), name, input }], stop_reason: 'tool_use', usage: {} });
const text = t => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage: {} });
const STRONG = 'Dugacka-Lozinka-2026';
const info = { version: 13, kv: true, tuya: true, ai: true, aiWeb: true, admin: true };
const S = { tasks: [], posts: [], runs: [], deleted: [], today: 0 };
const queue = [], A = [], speech = [], spoken = [];
async function fakeFetch(url, opts = {}) {
  const u = new URL(String(url)), m = opts.method || 'GET', body = opts.body ? JSON.parse(opts.body) : null;
  if (u.host === 'api.anthropic.com') { A.push(body); return res(queue.shift() || text('U redu.')); }
  if (u.host !== 'p.workers.dev') throw new Error('Unexpected fetch ' + url);
  const pw = decodeURIComponent((opts.headers || {})['x-jarvis-pw'] || '');
  if (u.pathname === '/jarvis/ping') return res({ success: true, result: info });
  if (u.pathname === '/jarvis/auth/check') return res(pw === STRONG ? { success: true, result: { ok: true } } : { success: false, msg: 'pogrešna jaka lozinka' });
  if (u.pathname === '/jarvis/ai/tasks' && m === 'GET') return res({ success: true, result: { tasks: S.tasks, log: [], today: S.today, cap: 20, ai: true, web: true } });
  if (u.pathname === '/jarvis/ai/tasks' && m === 'POST') { if (pw !== STRONG) return res({ success: false, msg: 'za ovu radnju treba jaka lozinka' }); S.posts.push(body); S.tasks.push(body); return res({ success: true, result: body }); }
  if (u.pathname === '/jarvis/ai/tasks' && m === 'DELETE') { S.deleted.push(u.searchParams.get('id')); S.tasks = S.tasks.filter(t => t.id !== u.searchParams.get('id')); return res({ success: true, result: true }); }
  if (u.pathname === '/jarvis/ai/run') { const id = u.searchParams.get('id'); S.runs.push(id); S.today++; const t = S.tasks.find(x => x.id === id); t.last = { t: Date.now(), ok: true, msg: 'Bojler je ugašen, ništa nisam mijenjao.' }; return res({ success: true, result: { ok: true, msg: t.last.msg } }); }
  return res({ success: true, result: {} });
}
class FakeSR { start() { setTimeout(() => { this.onstart && this.onstart(); const r = [{ transcript: speech.shift() }]; r.isFinal = true;
  this.onresult && this.onresult({ resultIndex: 0, results: [r] }); this.onend && this.onend(); }, 5); } stop() {} abort() {} }
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    const ls = { jarvis_anthropic_key: 'a', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR',
      jarvis_tuya_id: 'tid', jarvis_tuya_secret: 'tsecret', jarvis_tuya_proxy: 'https://p.workers.dev', jarvis_proxy_info: JSON.stringify(info),
      jarvis_tuya_devices: JSON.stringify([{ id: 'bojler123', name: 'Bojler', online: true, sw: [{ code: 'switch_1', on: false }] }, { id: 'lampa456', name: 'Lampa hodnik', online: true, sw: [{ code: 'switch_1', on: false }] }]) };
    for (const k in ls) w.localStorage.setItem(k, ls[k]);
    w.fetch = fakeFetch; w.webkitSpeechRecognition = FakeSR; w.TextEncoder = TextEncoder;
    Object.defineProperty(w, 'crypto', { value: require('crypto').webcrypto, configurable: true });
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } };
    w.HTMLMediaElement.prototype.play = () => Promise.resolve();
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
async function waitFor(fn, label, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + label); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const idle = () => $('stateLabel').textContent === 'STANDBY';
const say = async t => { await waitFor(idle, 'idle'); speech.push(t); click($('micBtn')); await sleep(70); await waitFor(idle, 'after ' + t); await sleep(60); };
const cards = title => [...d.querySelectorAll('.card-util')].filter(c => c.querySelector('.card-header').textContent.includes(title));
const lastResult = () => JSON.stringify(A[A.length - 1].messages.slice(-1));

(async () => {
  await sleep(300);
  console.log('--- 1. Novi zadatak ---');
  queue.push(tool('background_agent', { action: 'create', task: 'Svaki dan u 23 provjeri je li bojler upaljen; ako je, ugasi ga i javi mi.', daily_time: '23:00', use_home: true, control_devices: ['bojler'] }), text('Recite da ili ne.'));
  await say('neka agent svaku večer u 23 ugasi bojler ako je ostao upaljen');
  const nc = cards('NOVI AGENT')[0];
  pass(nc && /svaki dan u 23:00/.test(nc.textContent) && /Smije upravljati\s*Bojler/.test(nc.textContent.replace(/\s+/g, ' ')) && S.posts.length === 0, 'Kartica s rasporedom i uređajima; ništa još nije spremljeno');
  speech.push('da'); click($('micBtn'));
  await waitFor(() => $('pwModal').dataset.open === 'true', 'password');
  pass(/Jaka lozinka/.test($('pwTitle').textContent), '"da" → traži jaku lozinku');
  $('pwInput').value = STRONG; click($('pwConfirm'));
  await waitFor(() => S.runs.length === 1, 'first run'); await sleep(150);
  const t = S.posts[0];
  pass(t && t.time === '23:00' && t.home === true && !t.web && t.devices.length === 1 && t.devices[0].devId === 'bojler123' && t.devices[0].control === true && t.devices[0].base === 'https://openapi.tuyaeu.com' && t.devices[0].codes.join() === 'switch_1',
    'Spremljen zadatak: vrijeme, stanje kuće, samo Bojler za upravljanje');
  pass(S.runs[0] === t.id && spoken.some(x => /Prva provjera: Bojler je ugašen/.test(x)) && cards('AGENT U POZADINI').length === 1, 'Prva provjera odmah; rezultat izgovoren; kartica agenta');
  pass(/1 od 20 provjera/.test(cards('AGENT U POZADINI')[0].textContent), 'Kartica pokazuje današnju potrošnju provjera');

  console.log('--- 2. Ograničenja ---');
  queue.push(tool('background_agent', { action: 'create', task: 'Provjeri cijenu struje na webu i upali bojler kad je jeftina.', every_hours: 6, use_web: true, control_devices: ['bojler'] }), text('Ne može oboje.'));
  await say('neka agent prati cijenu struje na webu i pali bojler');
  pass(/cannot also switch devices/.test(lastResult()) && !cards('NOVI AGENT').length && S.posts.length === 1, 'Web + upravljanje u istom zadatku se odbija');
  queue.push(tool('background_agent', { action: 'create', task: 'Javi mi ako pećnica radi dulje od dva sata.', every_hours: 1, watch_devices: ['pećnica'] }), text('Koja pećnica?'));
  await say('neka agent pazi na pećnicu');
  pass(/no device named pećnica/.test(lastResult()) && S.posts.length === 1, 'Nepoznat uređaj: ne sprema, traži točno ime');
  queue.push(tool('background_agent', { action: 'create', task: 'Svako jutro provjeri cijenu lož ulja i javi ako padne ispod 0,90 €.', every_hours: 0.1, use_web: true }), text('Recite da.'));
  await say('neka agent prati cijenu lož ulja');
  await waitFor(idle, 'idle'); speech.push('da'); click($('micBtn'));
  await waitFor(() => $('pwModal').dataset.open === 'true', 'password 2');
  $('pwInput').value = STRONG; click($('pwConfirm'));
  await waitFor(() => S.posts.length === 2, 'second task'); await sleep(150);
  pass(S.posts[1].every === 60 && S.posts[1].web === true && S.posts[1].devices.length === 0, 'Češće od jednom na sat postaje jednom na sat; web zadatak samo javlja');

  console.log('--- 3. Popis i brisanje ---');
  const a0 = A.length;
  await say('pokaži agente');
  pass(A.length === a0 && /Agent ima 2 zadatka, danas 2 od 20 provjera/.test(spoken[spoken.length - 1]), '"pokaži agente" čita zadatke bez AI-ja');
  const card = cards('AGENT U POZADINI').pop();
  click(card.querySelector('[data-del]'));
  await waitFor(() => $('pwModal').dataset.open === 'true', 'delete password');
  pass(/Potvrda brisanja/.test($('pwTitle').textContent), 'Brisanje zadatka: jednostavna lozinka');
  $('pwInput').value = '1234'; click($('pwConfirm'));
  await waitFor(() => S.deleted.length === 1, 'deleted');
  pass(S.deleted[0] === S.posts[0].id, 'Zadatak obrisan na posredniku');
  w.close();
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
