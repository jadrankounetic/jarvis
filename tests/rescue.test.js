// v13.5: protokol "spas od punice" — tiho aktiviranje, lažni dolazni poziv, "pozivatelj" govori razlog.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const events = []; let vib = [], aiCalls = 0;
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    w.localStorage.setItem('jarvis_gemini_key', 'g'); w.localStorage.setItem('jarvis_boot_sequence', 'false'); w.localStorage.setItem('jarvis_lang', 'hr-HR'); w.localStorage.setItem('jarvis_text_open', 'true');
    w.fetch = async () => { aiCalls++; return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }), clone() { return this; } }; };
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { events.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } };
    w.navigator.vibrate = (p) => { vib.push(p); return true; };
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const type = async (t) => { $('textInput').value = t; click($('textSend')); await sleep(150); };
const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const card = () => [...d.querySelectorAll('.card-util')].filter(c => c.textContent.includes('PROTOKOL P')).pop();
(async () => {
  await sleep(300);
  await type('spas od punice za 5 minuta');
  pass(lastA() === 'Protokol aktiviran. "Ured" zove za 5 min.' && card() && /PROTOKOL P · [45]:\d\d/.test(card().textContent), 'Aktiviranje s vremenom: kartica s odbrojavanjem');
  pass(events.length === 0 && aiCalls === 0, 'Tiho: ništa se ne izgovara, bez AI modela');
  await type('otkaži spas');
  pass(!card() && lastA() === 'Protokol je otkazan.', '"otkaži spas"');
  click($('settingsBtn')); await sleep(40); $('rescueCallerInput').value = 'Šef Marko'; click($('saveSettings')); await sleep(60);
  await type('spas od punice odmah');
  pass(lastA().includes('"Šef Marko" zove za 5 s'), 'Ime pozivatelja iz postavki; "odmah" = 5 s');
  await waitFor(() => $('rescueCall'), 'call', 8000);
  const ov = $('rescueCall');
  pass(ov && ov.textContent.includes('Dolazni poziv') && ov.textContent.includes('Šef Marko') && $('rcAccept') && $('rcDecline'), 'Lažni dolazni poziv preko cijelog ekrana: ime, Prihvati, Odbij');
  pass(vib.length > 0 && !card(), 'Mobitel vibrira (zvoni); kartica odbrojavanja nestala');
  click($('rcAccept'));
  await waitFor(() => events.length === 1, 'speaks', 4000);
  pass(events.length === 1 && /hitan|odmah|što prije|osobno preuzeti/.test(events[0]), 'Nakon javljanja "pozivatelj" izgovara hitan razlog (i u tihom načinu pisanja)');
  pass($('rcEnd') && /\d\d:\d\d/.test($('rcSub').textContent), 'Tijekom poziva: trajanje i tipka Završi');
  click($('rcEnd')); await sleep(50);
  pass(!$('rescueCall'), 'Završi zatvara poziv');
  // second run right after the first: the first run's 45 s "nobody answered" timer must not end it
  await type('spas od punice odmah'); await waitFor(() => $('rescueCall'), 'call3', 8000);
  const ev2 = events.length; click($('rcAccept'));
  await waitFor(() => events.length === ev2 + 1, 'speaks2', 5000);
  pass(events.length === ev2 + 1 && events[ev2] !== events[0], 'Drugo pokretanje bez osvježavanja: poziv stiže, pozivatelj govori (drugi razlog)');
  click($('rcEnd')); await sleep(50);
  await type('spas od punice odmah'); await waitFor(() => $('rescueCall'), 'call4', 8000);
  await sleep(1500);
  pass(!!$('rescueCall') && !!$('rcAccept'), 'Treće pokretanje: i dalje zvoni');
  click($('rcDecline')); await sleep(50);
  await type('spas od punice dvije minute'); pass(lastA().includes('zove za 2 min'), '"spas od punice dvije minute" (bez "za") → 2 minute');
  await type('spas od punice 3 min'); pass(lastA().includes('zove za 3 min'), '"3 min"');
  await type('spas od punice pola sata'); pass(lastA().includes('zove za 30 min'), '"pola sata"');
  await type('otkaži spas');
  await type('spas od punice kad dođe'); pass(lastA().includes('NIJE aktiviran') && !card(), 'Nerazumljivo vrijeme: jasno kaže da nije aktiviran (ne pogađa 1 minutu)');
  await type('spasi me'); pass(lastA().includes('zove za 1 min'), '"spasi me" → zadano 1 minuta');
  await type('otkaži spas od punice');
  await type('spas od punice odmah'); await waitFor(() => $('rescueCall'), 'call2', 8000);
  click($('rcDecline')); await sleep(50);
  pass(!$('rescueCall'), 'Odbij zatvara poziv');
  const n = aiCalls; await type('kako spasiti biljku koja vene'); await sleep(300);
  pass(aiCalls === n + 1, 'Obično pitanje sa "spasiti" nije protokol');
  click($('settingsBtn')); await sleep(40);
  pass($('versionLabel').textContent === 'Verzija 13.6', 'Verzija 13.6');
  process.exit(0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
