// v14.1: video podijeljen s mobitela → pusti ga na računalu (tipka na kartici i glasom).
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path'), nodeCrypto = require('crypto');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
const cmds = []; const results = {};
async function fakeFetch(url, opts = {}) {
  const u = new URL(String(url));
  if (u.host === 'proxy.example') {
    if (u.pathname === '/jarvis/ping') return res({ success: true, result: { version: 6, kv: true, tuya: true } });
    if (u.pathname === '/jarvis/pc/cmd') { const b = JSON.parse(opts.body); const id = 'c' + cmds.length; cmds.push(b); results[id] = { done: true, ok: true, data: { kind: 'url', playing: b.args.url } }; return res({ success: true, result: { id } }); }
    if (u.pathname === '/jarvis/pc/result') return res({ success: true, result: results[u.searchParams.get('id')] || { done: false } });
    return res({ success: false, msg: 'nije u testu' });
  }
  return res({ candidates: [{ content: { parts: [{ text: 'U redu.' }] } }] });
}
const meta = { title: 'Smiješni psi', text: 'Pogledaj ovo https://youtu.be/xyz123', url: '', files: [] };
const events = [];
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/?shared=v1',
  beforeParse(w) {
    for (const [k, v] of Object.entries({ jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR', jarvis_text_open: 'true', jarvis_tuya_id: 'tid', jarvis_tuya_secret: 'ts', jarvis_tuya_proxy: 'https://proxy.example',
      jarvis_pcs: JSON.stringify([{ name: 'NUC' }]), jarvis_proxy_info: JSON.stringify({ version: 6, kv: true, tuya: true }) })) w.localStorage.setItem(k, v);
    Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
    w.TextEncoder = TextEncoder; w.fetch = fakeFetch;
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(x) { events.push(x.text); setTimeout(() => x.onend && x.onend(), 5); } };
    w.caches = { open: async () => ({ match: async (k) => String(k).endsWith('shared/v1/meta') ? { json: async () => meta } : undefined, delete: async () => true }) };
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const type = async (t) => { $('textInput').value = t; click($('textSend')); await sleep(100); };
(async () => {
  await waitFor(() => [...d.querySelectorAll('.card-util')].some(c => c.textContent.includes('PODIJELJENO')), 'shared card');
  const card = [...d.querySelectorAll('.card-util')].find(c => c.textContent.includes('PODIJELJENO'));
  const btn = [...card.querySelectorAll('button')].find(b => b.textContent.includes('Na računalu'));
  pass(!!btn && card.textContent.includes('https://youtu.be/xyz123'), 'Podijeljena poveznica: kartica s tipkom "▶ Na računalu"');
  click(btn);
  await waitFor(() => lastA() === 'Puštam poveznicu na računalu NUC.', 'button play', 8000);
  pass(cmds.length === 1 && cmds[0].pc === 'NUC' && cmds[0].type === 'video' && cmds[0].args.url === 'https://youtu.be/xyz123', 'Tipka šalje poveznicu računalu NUC (naredba video)');
  await sleep(300);
  await type('pusti ovo na NUC-u');
  await waitFor(() => cmds.length === 2, 'voice play', 8000); await sleep(1800); if (cmds.length < 2) console.log('DBG', lastA());
  pass(cmds[1].args.url === 'https://youtu.be/xyz123' && lastA() === 'Puštam poveznicu na računalu NUC.', '"pusti ovo na NUC-u" glasom/tekstom');
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
