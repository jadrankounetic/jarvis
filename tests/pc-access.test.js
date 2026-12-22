// Računala isključena dok ih korisnik ne uključi jakom lozinkom (posrednik v15 je lažni).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (obj, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(obj ?? null)), text: async () => JSON.stringify(obj ?? null), clone() { return this; } });
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const STRONG = 'Dugacka-Lozinka-2026';

const speech = [], spoken = [], A = [], queue = [];
class FakeSR { start() { setTimeout(() => { this.onstart && this.onstart(); const r = [{ transcript: speech.shift() }]; r.isFinal = true;
  this.onresult && this.onresult({ resultIndex: 0, results: [r] }); this.onend && this.onend(); }, 5); } stop() {} abort() {} }
function makeJarvis(info) {
  const calls = [];
  async function fakeFetch(url, opts = {}) {
    const u = new URL(String(url));
    if (u.host === 'api.anthropic.com') { A.push(JSON.parse(opts.body)); return res(queue.shift() || { content: [{ type: 'text', text: 'U redu.' }], stop_reason: 'end_turn', usage: {} }); }
    if (u.host !== 'p.workers.dev') throw new Error('Unexpected fetch ' + url);
    const pw = decodeURIComponent((opts.headers || {})['x-jarvis-pw'] || '');
    calls.push({ m: opts.method || 'GET', p: u.pathname + u.search, pw });
    if (u.pathname === '/jarvis/ping') return res({ success: true, result: info });
    if (u.pathname === '/jarvis/auth/check') return res(pw === STRONG ? { success: true, result: { ok: true } } : { success: false, msg: 'pogrešna jaka lozinka' });
    if (u.pathname === '/jarvis/pc' && opts.method === 'DELETE') return res(pw === STRONG ? { success: true, result: true } : { success: false, msg: 'za ovu radnju treba jaka lozinka' });
    if (u.pathname === '/jarvis/pc/access') {
      if (opts.method === 'DELETE') { info.pcUntil = 0; return res({ success: true, result: { until: 0 } }); }
      if (pw !== STRONG) return res({ success: false, msg: 'za ovu radnju treba jaka lozinka' });
      info.pcUntil = Date.now() + JSON.parse(opts.body).minutes * 60000; return res({ success: true, result: { until: info.pcUntil } });
    }
    if (u.host === 'p.workers.dev' && u.pathname === '/jarvis/pc/cmd') return res({ success: true, result: { id: 'c1' } });
    if (u.pathname === '/jarvis/pc/result') return res({ success: true, result: { done: true, ok: true, data: { name: 'NUC', os: 'Windows 11', cpu: 5, memUsed: 1, memTotal: 2, uptime: 60, agent: 7 } } });
    return res({ success: true, result: {} });
  }
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
    beforeParse(w) {
      const ls = { jarvis_anthropic_key: 'a', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR',
        jarvis_tuya_id: 'tid', jarvis_tuya_secret: 'tsecret', jarvis_tuya_proxy: 'https://p.workers.dev', jarvis_proxy_info: JSON.stringify(info),
        jarvis_contacts: JSON.stringify([{ id: 'c1', name: 'Ana', phone: '+385911111111' }]),
        jarvis_shopping: JSON.stringify([{ id: 's1', text: 'kruh', done: false }]),
        jarvis_pcs: JSON.stringify([{ name: 'NUC', rd: 'none' }]) };
      for (const k in ls) w.localStorage.setItem(k, ls[k]);
      w.fetch = fakeFetch; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextEncoder = TextEncoder; w.webkitSpeechRecognition = FakeSR;
      w.SpeechSynthesisUtterance = function (t) { this.text = t; };
      w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } };
      Object.defineProperty(w, 'crypto', { value: require('crypto').webcrypto, configurable: true });
    } });
  const w = dom.window, d = w.document, $ = id => d.getElementById(id);
  const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const type = async pw => { $('pwInput').value = pw; click($('pwConfirm')); await sleep(120); };
  const open = () => $('pwModal').dataset.open === 'true';
  const list = k => JSON.parse(w.localStorage.getItem(k) || '[]');
  return { w, d, $, click, type, open, list, calls };
}

const last = () => spoken[spoken.length - 1] || '';
(async () => {
  const info = { version: 15, kv: true, tuya: true, admin: true, pcUntil: 0 }, j = makeJarvis(info);
  await sleep(300);
  const idle = async () => { for (let i = 0; i < 200 && j.$('stateLabel').textContent !== 'STANDBY'; i++) await sleep(20); };
  const say = async (t, wait = 250) => { await idle(); speech.push(t); j.click(j.$('micBtn')); await sleep(wait); };
  const cmds = () => j.calls.filter(c => c.p === '/jarvis/pc/cmd').length;
  await say('stanje računala NUC');
  pass(/je isključeno/.test(last()) && /uključi upravljanje računalima/.test(last()) && cmds() === 0, 'Isključeno: naredba se ne šalje, Jarvis kaže kako uključiti');
  queue.push({ content: [{ type: 'tool_use', id: 't1', name: 'pc_control', input: { action: 'screenshot' } }], stop_reason: 'tool_use', usage: {} });
  await say('razmisli i napravi ono od jučer'); await idle();
  pass(/switched off/.test(JSON.stringify(A[A.length - 1].messages.slice(-1))) && cmds() === 0, 'AI ne može do računala ni uključiti ih sam');
  await say('uključi upravljanje računalima na 2 sata');
  pass(j.open() && /Jaka lozinka/.test(j.$('pwTitle').textContent) && info.pcUntil === 0, 'Uključivanje traži jaku lozinku');
  await j.type(STRONG); await idle();
  pass(Math.abs(info.pcUntil - Date.now() - 7200000) < 10000 && /uključeno do \d\d:\d\d/.test(last()), 'Uključeno na 2 sata; Jarvis kaže do kada');
  await say('stanje računala NUC', 2200); await idle();
  pass(cmds() === 1, 'Dok je uključeno, naredbe rade kao prije');
  await say('isključi upravljanje računalima'); await idle();
  pass(!j.open() && info.pcUntil === 0 && last() === 'Upravljanje računalima je isključeno.' && cmds() === 1, 'Isključivanje odmah, bez lozinke i bez gašenja računala');
  j.click(j.$('settingsBtn')); await sleep(80);
  pass(/isključeno/.test(j.$('pcAccessState').textContent) && j.$('pcAccessBtn').textContent === 'Uključi na 1 sat', 'Postavke pokazuju stanje i gumb');
  j.w.close();
  const old = makeJarvis({ version: 14, kv: true, tuya: true, admin: true }); await sleep(300);
  j.w = old.w; speech.push('uključi upravljanje računalima'); old.click(old.$('micBtn')); await sleep(300);
  pass(/posrednik v15/.test(last()), 'Stariji posrednik: jasna poruka');
  old.w.close();
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
