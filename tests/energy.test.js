// v14.4: potrošnja uređaja — Tuya utičnice s mjerenjem × cijena struje.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path'), nodeCrypto = require('crypto');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
const pad = n => String(n).padStart(2, '0');
const now = new Date(), ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const devices = [
  { id: 'd1', name: 'Lampice', online: true, category: 'kg', status: [{ code: 'switch_1', value: true }] },
  { id: 'd2', name: 'Perilica', online: true, category: 'cz', status: [{ code: 'switch_1', value: true }, { code: 'cur_power', value: 1234 }, { code: 'add_ele', value: 5 }] },
  { id: 'd3', name: 'Grijalica', online: true, category: 'cz', status: [{ code: 'switch_1', value: false }, { code: 'cur_power', value: 0 }] },
];
let statsOk = true; const log = []; let ai = 0;
function tuya(u) {
  log.push(u.pathname + u.search);
  if (u.pathname === '/v1.0/token') return res({ success: true, result: { access_token: 'tok', expire_time: 7200, uid: 'u' } });
  if (u.pathname === '/v1.0/iot-01/associated-users/devices') return res({ success: true, result: { devices: JSON.parse(JSON.stringify(devices)), has_more: false } });
  let m = /^\/v1\.0\/iot-03\/devices\/(\w+)\/status$/.exec(u.pathname);
  if (m) return res({ success: true, result: devices.find(d => d.id === m[1]).status });
  m = /^\/v1\.0\/iot-03\/devices\/(\w+)\/specification$/.exec(u.pathname);
  if (m) { const d = devices.find(x => x.id === m[1]); return res({ success: true, result: { status: d.status.map(s => ({ code: s.code, values: s.code === 'cur_power' ? '{"unit":"W","scale":1}' : '{}' })) } }); }
  m = /^\/v1\.0\/devices\/(\w+)\/statistics\/days$/.exec(u.pathname);
  if (m) {
    if (!statsOk) return res({ success: false, code: 1106, msg: 'permission deny' });
    const days = {}; const first = new Date(now.getFullYear(), now.getMonth(), 1);
    if (m[1] === 'd2') { days[ymd(first)] = '10.5'; days[ymd(now)] = '1.25'; if (ymd(first) === ymd(now)) days[ymd(now)] = '11.75'; }
    if (m[1] === 'd3') days[ymd(now)] = '0.40';
    return res({ success: true, result: { days } });
  }
  return res({ success: false, code: 1108, msg: 'uri path invalid ' + u.pathname });
}
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    for (const [k, v] of Object.entries({ jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR', jarvis_text_open: 'true', jarvis_tuya_id: 'tid', jarvis_tuya_secret: 'ts', jarvis_tuya_region: 'eu' })) w.localStorage.setItem(k, v);
    Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
    w.TextEncoder = TextEncoder;
    w.fetch = async (url) => { const u = new URL(String(url)); if (u.host.includes('tuya')) return tuya(u); ai++; return res({ candidates: [{ content: { parts: [{ text: 'U redu.' }] } }] }); };
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(x) { setTimeout(() => x.onend && x.onend(), 5); } };
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const type = async (t) => { const n = d.querySelectorAll('.msg-assistant').length; $('textInput').value = t; click($('textSend')); await waitFor(() => d.querySelectorAll('.msg-assistant').length > n, t, 6000); await sleep(100); };
const card = () => [...d.querySelectorAll('.card-util')].filter(c => c.textContent.includes('POTROŠNJA UREĐAJA')).pop();
(async () => {
  await sleep(300);
  const price = (0.091324 + 0.037608 + 0.014716 + 0.013239 + 0.003982 - 0.003982) * 1.13;
  const monthKwh = ymd(new Date(now.getFullYear(), now.getMonth(), 1)) === ymd(now) ? 11.75 : 11.75;
  await type('koliko troši perilica');
  const eur = (monthKwh * price).toLocaleString('hr-HR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  pass(lastA() === `Perilica trenutno troši 123 W, ovaj mjesec ${monthKwh.toLocaleString('hr-HR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} kWh, otprilike ${eur} eura.`, `"koliko troši perilica": snaga sada (scale 1 → 123 W) i mjesec u kWh i eurima (${lastA()})`);
  pass(card() && card().textContent.includes('sad 123 W') && card().textContent.includes('(zadana HEP Plavi)') && ai === 0, 'Kartica: snaga, kWh, cijena struje (zadana HEP Plavi); bez AI modela');
  await type('koliko troši lampice');
  pass(lastA() === 'Lampice ne mjeri potrošnju — za to treba utičnica s mjerenjem potrošnje (energy monitoring).', 'Uređaj bez mjerenja: jasno objašnjenje');
  await type('koji uređaj najviše troši');
  pass(lastA().startsWith('Ovaj mjesec najviše troši Perilica') && card().textContent.includes('Lampice') && card().textContent.includes('ne mjeri potrošnju') && card().textContent.includes('Grijalica'), 'Koji uređaj najviše troši + kartica svih');
  statsOk = false;
  await type('potrošnja perilica');
  pass(lastA().startsWith('Perilica trenutno troši 123 W, kad radi ovako, sat košta oko'), 'Bez Tuya statistike: samo trenutna snaga i cijena sata');
  devices.forEach(x => { x.status = x.status.filter(s => s.code.startsWith('switch')); });
  w.localStorage.removeItem('jarvis_tuya_energy_spec');
  await type('koji uređaj najviše troši');
  pass(lastA().startsWith('Nijedan tvoj uređaj (') && lastA().includes('energy monitoring'), 'Nijedan uređaj ne mjeri: što kupiti');
  await type('koliko sam potrošio struje na režijama');
  pass(ai > 0, 'Pitanje o režijama ne ide na potrošnju uređaja');
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
