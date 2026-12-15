// v10.9: upit tekstom (dodatak glasu) — tihi odgovor, bez automatskog mikrofona.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
const QUIZ = [{ q: 'Koji je glavni grad Austrije?', a: ['Beč', 'Graz', 'Salzburg', 'Linz'], c: 0, e: 'Beč.' }, { q: 'Koliko nogu ima pauk?', a: ['6', '8', '10', '12'], c: 1, e: 'Osam.' }, { q: 'Koja je najduža rijeka u Hrvatskoj?', a: ['Drava', 'Kupa', 'Sava', 'Neretva'], c: 2, e: 'Sava.' }];
const calls = [];
async function fakeFetch(url, opts) {
  if (!String(url).includes('generativelanguage')) throw new Error('Unexpected fetch ' + url);
  const body = JSON.parse(opts.body);
  const system = body.systemInstruction ? body.systemInstruction.parts.map(p => p.text).join('') : '';
  const lastUser = [...(body.contents || [])].reverse().find(c => c.role === 'user');
  const user = lastUser ? lastUser.parts.map(p => p.text || '').join('') : '';
  calls.push({ system, user });
  const text = system.includes('pub-quiz') ? JSON.stringify(QUIZ) : 'Odgovor na: ' + user.slice(0, 40);
  return res({ candidates: [{ content: { parts: [{ text }] } }] });
}
const events = []; const speechQueue = []; let srStarts = 0;
class FakeSR { start() { srStarts++; setTimeout(() => { this.onstart && this.onstart();
  if (speechQueue.length) { const r = [{ transcript: speechQueue.shift() }]; r.isFinal = true; this.onresult && this.onresult({ resultIndex: 0, results: [r] }); }
  this.onend && this.onend(); }, 5); } stop() {} abort() {} }
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    w.localStorage.setItem('jarvis_gemini_key', 'g'); w.localStorage.setItem('jarvis_boot_sequence', 'false'); w.localStorage.setItem('jarvis_lang', 'hr-HR');
    w.localStorage.setItem('jarvis_continuous_conv', 'true');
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
const type = async (t) => { await waitFor(idle, 'idle'); $('textInput').value = t; click($('textSend')); await sleep(80); await waitFor(idle, 'after ' + t); await sleep(500); };
const say = async (u) => { await waitFor(idle, 'idle'); speechQueue.push(u); click($('micBtn')); await sleep(80); await waitFor(() => idle() && !speechQueue.length, 'after ' + u); await sleep(150); await waitFor(idle, 'idle2'); };
const lastText = sel => { const m = [...d.querySelectorAll(sel + ' .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };

(async () => {
  await sleep(300);
  console.log('--- 1. Tipka ⌨ PIŠI ---');
  pass($('typeBtn') && $('textBar').style.display === 'none', 'Glas je glavni: polje za pisanje je skriveno, ispod mikrofona tipka ⌨ PIŠI');
  click($('typeBtn')); await sleep(30);
  pass($('textBar').style.display !== 'none' && d.body.classList.contains('typing') && d.activeElement === $('textInput'), 'Dodir: polje se otvori, kursor u polju, reaktor se smanji');
  pass(w.localStorage.getItem('jarvis_text_open') === 'true', 'Otvoreno polje se pamti na uređaju');

  console.log('--- 2. Napisani upit: tihi odgovor ---');
  let n = calls.length, ev = events.length, sr = srStarts;
  await type('Tko je napisao Hamleta?');
  pass(calls.length > n && calls[calls.length - 1].user.includes('Tko je napisao Hamleta?'), 'Upit ide modelu kao i izgovoreni');
  pass(lastText('.msg-user') === 'Tko je napisao Hamleta?' && lastText('.msg-assistant').startsWith('Odgovor na:'), 'Upit i odgovor vidljivi u razgovoru');
  pass(events.length === ev, 'Jarvis ne govori naglas');
  pass(srStarts === sr, 'Mikrofon se ne otvara sam (iako je uključen "Automatski nastavi slušati")');
  pass($('textInput').value === '' && idle(), 'Polje se isprazni, Jarvis je spreman za sljedeći upit');

  console.log('--- 3. Lokalne naredbe i kviz tekstom ---');
  await type('budi sarkastični butler');
  pass(w.localStorage.getItem('jarvis_mode') === 'butler' && events.length === ev, 'Naredba "budi sarkastični butler" radi i napisana, bez govora');
  await type('normalni način');
  w.localStorage.setItem('jarvis_quiz_voice', 'true'); // čak i glasovni kviz šuti dok se piše
  await type('igrajmo kviz od 3 pitanja');
  pass(d.querySelector('.card-quiz .quiz-q') && d.querySelector('.card-quiz .quiz-q').textContent === QUIZ[0].q, 'Kviz pokrenut tekstom');
  await type('Beč');
  const qc = [...d.querySelectorAll('.card-quiz')].pop();
  pass(qc.querySelector('.quiz-stats').textContent.includes('✓ 1') && qc.querySelector('.quiz-q').textContent === QUIZ[1].q, 'Napisani odgovor "Beč" prihvaćen');
  pass(events.length === ev && srStarts === sr, 'Dok se piše ni glasovni kviz ne govori i ne otvara mikrofon');
  click([...qc.querySelectorAll('.util-actions button')].find(b => b.textContent === 'Kraj')); await sleep(50);
  w.localStorage.removeItem('jarvis_quiz_voice');

  console.log('--- 4. Mikrofon vraća glas ---');
  await say('Tko je napisao Hamleta?');
  pass(events.length > ev && events[events.length - 1].startsWith('Odgovor na:'), 'Nakon dodira mikrofona Jarvis opet odgovara glasom');
  await sleep(600); await waitFor(idle, 'idle');
  ev = events.length;
  await type('A sutra?');
  pass(events.length === ev, 'Novi napisani upit: opet tiho');

  console.log('--- 5. Postavka "Čitaj odgovore naglas i kad pišem" ---');
  click($('settingsBtn')); await sleep(40);
  pass($('versionLabel').textContent === 'Verzija 15.11.1', 'Verzija 15.11.1');
  pass($('textSpeakToggle').checked === false, 'Zadano isključeno');
  $('textSpeakToggle').checked = true; click($('saveSettings')); await sleep(60);
  pass(w.localStorage.getItem('jarvis_text_speak') === 'true', 'Spremljeno');
  ev = events.length; sr = srStarts;
  await type('Reci nešto');
  pass(events.length === ev + 1, 'Uključeno: napisani upit dobiva i izgovoren odgovor');
  pass(srStarts === sr, '… ali se mikrofon ne otvara sam');
  click($('settingsBtn')); await sleep(40); $('textSpeakToggle').checked = false; click($('saveSettings')); await sleep(60);

  console.log('--- 6. Zatvaranje ---');
  $('textInput').value = '   '; click($('textSend')); await sleep(60);
  pass(lastText('.msg-user') === 'Reci nešto', 'Prazan upit se ne šalje');
  click($('textClose')); await sleep(30);
  pass($('textBar').style.display === 'none' && !d.body.classList.contains('typing') && w.localStorage.getItem('jarvis_text_open') === 'false', '✕ zatvara polje i vraća normalan izgled');
  click($('typeBtn')); await sleep(30);
  $('textInput').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(30);
  pass($('textBar').style.display === 'none', 'Esc zatvara polje (laptop)');
  process.exit(0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
