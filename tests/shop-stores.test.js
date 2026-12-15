// Popis za kupovinu razdvojen po dućanima.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const pass = (c, m) => { console.log((c ? 'PASS' : 'FAIL') + ' — ' + m); if (!c) process.exitCode = 1; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
    beforeParse(w) {
      for (const [k, v] of Object.entries({ jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR', jarvis_text_open: 'true' })) w.localStorage.setItem(k, v);
      w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'U redu.' }] } }] }), text: async () => '{}', clone() { return this; } });
      w.SpeechSynthesisUtterance = function (t) { this.text = t; };
      w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(x) { setTimeout(() => x.onend && x.onend(), 5); } };
    } });
  const w = dom.window, d = w.document, $ = id => d.getElementById(id);
  const type = async t => { $('textInput').value = t; $('textSend').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await sleep(200); };
  const shop = () => JSON.parse(w.localStorage.getItem('jarvis_shopping') || '[]');
  const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
  await sleep(300);
  await type('dodaj mlijeko, jaja na popis za Konzum');
  await type('dodaj aspirin na popis za ljekarna');
  await type('dodaj kruh na popis');
  const s = shop();
  pass(s.length === 4 && s.filter(i => i.store === 'Konzum').length === 2 && s.find(i => i.text === 'aspirin').store === 'Ljekarna' && !s.find(i => i.text === 'kruh').store, 'Stavke se spremaju s dućanom');
  const heads = [...d.querySelectorAll('#shoppingList .shop-store')].map(e => e.textContent);
  pass(heads.length === 3 && heads[0].includes('Konzum') && heads[2].includes('Ostalo'), 'Popis u postavkama je razdvojen po dućanima: ' + heads.join(' | '));
  await type('što imam na popisu');
  pass(/Konzum: mlijeko, jaja\./.test(lastA()), 'Jarvis čita popis po dućanima: ' + lastA());
  await type('dodaj sir na popis');
  pass(shop().length === 5 && !shop().find(i => i.text === 'sir').store, 'Dodavanje bez dućana i dalje radi');
  pass(!w.localStorage.getItem('jarvis_shopping').includes('undefined'), 'Nema neispravnih vrijednosti');
  process.exit(process.exitCode || 0);
})();
