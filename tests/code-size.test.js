// v14.2: veličina koda — Jarvis broji svoje linije i pamti ih po verzijama.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const ver = /const JARVIS_VERSION = '([\d.]+)'/.exec(html)[1];
const lines = f => { const t = fs.readFileSync(path.join(root, f), 'utf8'); const n = t.split('\n').length; return t.endsWith('\n') ? n - 1 : n; };
const fetched = []; let aiCalls = 0;
async function fakeFetch(url, opts = {}) {
  const u = new URL(String(url));
  if (u.host === 'example.github.io') {
    const f = u.pathname.replace('/jarvis/', '');
    fetched.push({ f, cache: opts.cache });
    const p = path.join(root, f);
    if (!fs.existsSync(p)) return { ok: false, status: 404, text: async () => '' };
    const t = fs.readFileSync(p, 'utf8');
    return { ok: true, status: 200, text: async () => t };
  }
  aiCalls++;
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'U redu.' }] } }] }) };
}
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    for (const [k, v] of Object.entries({ jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR', jarvis_text_open: 'true' })) w.localStorage.setItem(k, v);
    w.fetch = fakeFetch;
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(x) { setTimeout(() => x.onend && x.onend(), 5); } };
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const type = async (t) => { $('textInput').value = t; click($('textSend')); await sleep(100); };
const fmt = n => n.toLocaleString('hr-HR');
(async () => {
  await sleep(300);
  const app = lines('index.html');
  const total = ['index.html', 'proxy/jarvis-posrednik.js', 'pc/jarvis-pc.js', 'sw.js', 'rollback.html', 'shop.html', 'ekran.html'].reduce((a, f) => a + lines(f), 0);
  await type('koliko linija koda imaš?');
  await waitFor(() => lastA().startsWith('Cijeli sustav'), 'reply');
  pass(lastA().startsWith(`Cijeli sustav ima ${fmt(total)} linija koda. Sama aplikacija ima ${fmt(app)} linija; od verzije 8.4 narasla je s ${fmt(5238)} linija`), 'Odgovor: cijeli sustav i aplikacija, rast od prve zapamćene verzije');
  pass(aiCalls === 0 && fetched.every(x => x.cache === 'no-cache'), 'Lokalno, bez AI modela; čita svježe datoteke');
  const card = [...d.querySelectorAll('.card-util')].pop();
  pass(card.textContent.includes('VELIČINA KODA') && card.textContent.includes('Posrednik (Cloudflare)') && card.textContent.includes('Jarvis PC (računala)') && card.textContent.includes(fmt(total) + ' linija'),
    'Kartica: dijelovi sustava i ukupno');
  pass(card.textContent.includes('v' + ver) && card.textContent.includes('v15.5') && card.textContent.includes(`(+${fmt(app - 11980)})`), 'Kartica: zadnje verzije s porastom');
  pass(JSON.parse(w.localStorage.getItem('jarvis_code_stats'))[ver] === app, 'Nova verzija zapamćena na uređaju');
  for (const q of ['kolika je veličina tvog koda', 'statistika koda', 'koliko linija ima jarvis']) {
    const n = d.querySelectorAll('.card-util').length;
    await type(q); await waitFor(() => d.querySelectorAll('.card-util').length > n, q);
    pass(d.querySelectorAll('.card-util').length > n, `"${q}"`);
  }
  await type('dodaj liniju papira na popis'); await sleep(200);
  pass(!lastA().startsWith('Cijeli sustav'), 'Obična rečenica s "linija" nije pitanje o kodu');
  click($('settingsBtn')); await sleep(60);
  pass($('codeSizeList').textContent.includes('v8.4') === false && $('codeSizeList').textContent.includes('v' + ver), 'Settings → Veličina koda: zadnjih 10 verzija');
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
