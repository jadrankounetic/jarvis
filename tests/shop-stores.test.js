// Popisi za kupovinu po dućanima.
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
  const type = async t => { $('textInput').value = t; $('textSend').dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await sleep(150); };
  const shop = () => JSON.parse(w.localStorage.getItem('jarvis_shopping') || '[]');
  const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
  await sleep(300);
  await type('dodaj mlijeko, kruh na popis za Konzum');
  await type('dodaj šampon na popis za dm');
  await type('dodaj mlijeko na popis za dm');
  await type('dodaj jaja na popis za kupovinu');
  const s = shop();
  pass(s.filter(i => i.store === 'Konzum').length === 2 && s.filter(i => i.store === 'Dm').length === 2, 'Stavke se spremaju uz dućan (mlijeko može biti u oba)');
  pass(s.find(i => i.text === 'jaja') && !s.find(i => i.text === 'jaja').store, 'Običan popis ostaje bez dućana');
  await type('što imam na popisu za Konzum');
  pass(/Konzum/.test(lastA()) && /kruh/.test(lastA()) && !/šampon/.test(lastA()), 'Čita samo popis tog dućana: ' + lastA());
  pass(/Konzum/.test(d.body.textContent) && /Općenito/.test(d.body.textContent), 'Prikaz je grupiran po dućanima');
  process.exit(process.exitCode || 0);
})();
