// Aplikacija Claude: spajanje, dubinsko istraživanje i popis za kupovinu (posrednik v18 je lažni).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (obj, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(obj ?? null)), text: async () => JSON.stringify(obj ?? null), clone() { return this; } });
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const STRONG = 'Dugacka-Lozinka-2026';

const X = { sync: [], list: [], devs: null, full: null };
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
    if (u.pathname === '/jarvis/mcp/open') return res(pw === STRONG ? { success: true, result: { code: 'ABCD-2345', url: 'https://p.workers.dev/mcp' } } : { success: false, msg: 'za ovu radnju treba jaka lozinka' });
    if (u.pathname === '/jarvis/mcp/devices') { X.devs = JSON.parse(opts.body); return res({ success: true, result: {} }); }
    if (u.pathname === '/jarvis/mcp') { if (opts.method === 'DELETE') info.mcp = false; return res({ success: true, result: { on: info.mcp ? 5 : 0, last: 0 } }); }
    if (u.pathname === '/jarvis/shop/sync') { const b = JSON.parse(opts.body); X.sync.push(b); return res({ success: true, result: { items: [...b.items, { id: 'c1', text: 'čavli', done: false, u: 9e15, store: 'Pevec' }] } }); }
    if (u.pathname === '/jarvis/research') {
      if (opts.method === 'POST') { X.list.unshift({ id: 'rs_1', q: JSON.parse(opts.body).question, state: 'wait', at: 1 }); return res({ success: true, result: X.list[0] }); }
      if (u.searchParams.get('id')) return res({ success: true, result: X.full });
      return res({ success: true, result: { list: X.list } });
    }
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
        jarvis_tuya_devices: JSON.stringify([{ id: 'bojler123', name: 'Bojler', online: true, sw: [] }]),
        jarvis_pcs: JSON.stringify([{ name: 'NUC', rd: 'none' }]) };
      for (const k in ls) w.localStorage.setItem(k, ls[k]);
      w.fetch = fakeFetch; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.HTMLAnchorElement.prototype.click = function () { X.opened = this.href; };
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
  const info = { version: 18, kv: true, tuya: true, admin: true, mcp: false }, j = makeJarvis(info);
  await sleep(300);
  const idle = async () => { for (let i = 0; i < 200 && j.$('stateLabel').textContent !== 'STANDBY'; i++) await sleep(20); };
  const say = async (t, wait = 250) => { await idle(); speech.push(t); j.click(j.$('micBtn')); await sleep(wait); };
  const card = t => [...j.d.querySelectorAll('.card-util')].filter(c => c.querySelector('.card-header').textContent.includes(t)).pop();
  await say('dubinski istraži toplinske pumpe za stan'); await idle();
  pass(/spoji Claude/.test(last()) && X.list.length === 0, 'Bez spojenog Claudea: Jarvis kaže što prvo napraviti');
  await say('spoji Claude');
  pass(j.open() && /Jaka lozinka/.test(j.$('pwTitle').textContent), '"spoji Claude" traži jaku lozinku');
  await j.type(STRONG); await idle();
  const c = card('SPOJI CLAUDE');
  pass(c && c.textContent.includes('https://p.workers.dev/mcp') && c.textContent.includes('ABCD-2345') && X.devs.list[0].name === 'Bojler', 'Kartica s adresom i kodom; posrednik dobiva imena uređaja');
  info.mcp = true; await sleep(5600);
  pass(card('CLAUDE') && /spojen s Jarvisom/.test(j.$('transcript').textContent) && X.sync.length > 0 && X.sync[0].first === true, 'Kad se Claude spoji, Jarvis to javi i uskladi popis');
  pass(j.list('jarvis_shopping').some(i => i.text === 'čavli' && i.store === 'Pevec'), 'Stavka koju je dodao Claude stiže u košaricu za dućan');
  await say('dubinski istraži toplinske pumpe za stan'); await idle();
  const rc = card('DUBINSKO');
  pass(X.list[0].q === 'toplinske pumpe za stan' && rc && A.length === 0, 'Pitanje je spremljeno, bez poziva API-ja');
  j.click(rc.querySelector('.util-actions button'));
  const u = new URL(X.opened);
  pass(u.origin + u.pathname === 'https://claude.ai/new' && u.searchParams.get('q').includes('rs_1') && u.searchParams.get('q').includes('toplinske pumpe za stan'), 'Gumb otvara Claude s pripremljenim pitanjem');
  X.list[0] = { ...X.list[0], state: 'done', title: 'Pumpe', summary: 'Najbolja je X.', doneAt: Date.now() };
  X.full = { ...X.list[0], report: '## Uvod\n- prva **bitna**\n<img src=x onerror="window.__pwn=1">', sources: [{ title: 'Izvor <b>', url: 'https://example.com/a' }, { title: 'zlo', url: 'javascript:alert(1)' }] };
  await say('pročitaj istraživanje'); await idle();
  const oc = card('ISTRAŽIVANJE');
  pass(last() === 'Pumpe. Najbolja je X.' && oc.querySelector('b') && oc.textContent.includes('prva bitna'), 'Jarvis pročita sažetak i pokaže izvještaj');
  pass(!oc.querySelector('img') && oc.querySelectorAll('a').length === 1 && !oc.innerHTML.includes('javascript:'), 'Tekst izvještaja ne može ubaciti kod ni opasnu poveznicu');
  pass(JSON.parse(j.w.localStorage.getItem('jarvis_history')).slice(-1)[0]._foreign === true, 'Sadržaj istraživanja označen je kao tuđi');
  await say('istraži što je novo u gradu'); await idle();
  pass(X.list.length === 1 && A.length === 1, 'Obično "istraži" i dalje ide AI modelu, ne u dubinsko istraživanje');
  await say('odspoji Claude'); await idle();
  pass(info.mcp === false && /više nema pristup/.test(last()), '"odspoji Claude" prekida pristup');
  j.w.close(); process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
