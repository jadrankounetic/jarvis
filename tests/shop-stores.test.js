// Popis za kupovinu po dućanima (košarice).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');

// One simulated phone. `opts.ls` = localStorage, `opts.url` = page address, `opts.cache` = share cache content.
function makePhone(opts = {}) {
  const P = { gemini: [], visionQueue: [], links: [], speech: [], spoken: [] };
  async function fakeFetch(url, o = {}) {
    if (!String(url).includes('generativelanguage')) throw new Error('Unexpected fetch ' + url);
    const body = JSON.parse(o.body); P.gemini.push(body);
    const parts0 = body.contents[0].parts;
    if (parts0.some(p => p.inlineData)) return res({ candidates: [{ content: { parts: [{ text: P.visionQueue.shift() || 'Opis.' }] } }] });
    const last = body.contents[body.contents.length - 1];
    const fr = last.parts.find(p => p.functionResponse);
    if (fr) return res({ candidates: [{ content: { parts: [{ text: 'Rezultat: ' + fr.functionResponse.response.content }] } }] });
    const text = last.parts.map(p => p.text || '').join(' ');
    if (/trebam za bauhaus/.test(text)) return res({ candidates: [{ content: { parts: [{ functionCall: { name: 'shopping_list', args: { action: 'add', items: ['bušilica'], store: 'bauhaus' } } }] } }] });
    if (/na listu staviti sir/.test(text)) return res({ candidates: [{ content: { parts: [{ functionCall: { name: 'shopping_list', args: { action: 'add', items: ['sir'] } } }] } }] });
    if (/garancija za perilicu/.test(text)) return res({ candidates: [{ content: { parts: [{ functionCall: { name: 'get_warranties', args: {} } }] } }] });
    return res({ candidates: [{ content: { parts: [{ text: 'OK.' }] } }] });
  }
  class FakeSR { start() { setTimeout(() => { this.onstart && this.onstart();
    if (P.speech.length) { const r = [{ transcript: P.speech.shift() }]; r.isFinal = true; this.onresult && this.onresult({ resultIndex: 0, results: [r] }); }
    this.onend && this.onend(); }, 5); } stop() {} }
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: opts.url || 'https://example.github.io/jarvis/',
    beforeParse(w) {
      const ls = Object.assign({ jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR' }, opts.ls || {});
      for (const k in ls) w.localStorage.setItem(k, typeof ls[k] === 'string' ? ls[k] : JSON.stringify(ls[k]));
      w.fetch = fakeFetch; w.webkitSpeechRecognition = FakeSR;
      w.SpeechSynthesisUtterance = function (t) { this.text = t; };
      w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { P.spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } };
      w.HTMLAnchorElement.prototype.click = function () { P.links.push(this.getAttribute('href')); };
      w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.navigator.mediaDevices = { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) };
      w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
      w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,IMG';
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => {};
      w.Image = class { set src(v) { this.width = 2000; this.height = 1000; setTimeout(() => this.onload && this.onload(), 1); } };
      const store = new Map(Object.entries(opts.cache || {}));
      P.cacheStore = store;
      w.caches = { open: async () => ({
        match: async (k) => { const k2 = String(k).replace(/^.*?(shared\/)/, '$1'); return store.has(k2) ? store.get(k2)(w) : undefined; },
        delete: async (k) => store.delete(String(k).replace(/^.*?(shared\/)/, '$1')),
      }) };
    } });
  const w = dom.window, d = w.document, $ = id => d.getElementById(id);
  async function waitFor(fn, l, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
  const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const idle = () => $('stateLabel').textContent === 'STANDBY';
  const say = async t => { await waitFor(idle, 'idle'); P.speech.push(t); click($('micBtn')); await sleep(70); await waitFor(idle, 'after ' + t); await sleep(50); };
  const list = k => JSON.parse(w.localStorage.getItem(k) || '[]');
  const lastSpoken = () => P.spoken[P.spoken.length - 1] || '';
  const cards = title => [...d.querySelectorAll('.card-util')].filter(c => c.querySelector('.card-header').textContent.includes(title));
  const btn = (card, label) => [...card.querySelectorAll('.util-actions button')].find(b => b.textContent.includes(label));
  const capture = async () => { await waitFor(() => d.querySelector('.camera-btn-capture'), 'camera'); await sleep(30); click(d.querySelector('.camera-btn-capture')); };
  return { P, w, d, $, waitFor, click, idle, say, list, lastSpoken, cards, btn, capture };
}

(async () => {
  console.log('--- Košarice po dućanima ---');
  const ph = makePhone({ ls: { jarvis_contacts: [{ id: 'c1', name: 'Martina', phone: '+385911112222' }] } });
  await sleep(300);
  const items = () => ph.list('jarvis_shopping').map(i => (i.store || '-') + ':' + i.text + (i.done ? '✓' : '')).join('|');
  await ph.say('dodaj mlijeko na popis');
  await ph.say('stavi u košaricu za Pevec čavle i ljepilo');
  pass(items() === '-:mlijeko|Pevec:čavle|Pevec:ljepilo' && ph.lastSpoken() === 'Dodao sam u košaricu za Pevec: čavle, ljepilo.', '"stavi u košaricu za Pevec čavle i ljepilo" → dvije stavke u košarici Pevec');
  await ph.say('dodaj vijke u košaricu za pevec');
  pass(items().endsWith('Pevec:vijke') && ph.list('jarvis_shopping').filter(i => i.store === 'Pevec').length === 3, '"dodaj vijke u košaricu za pevec" → ista košarica (isti zapis imena)');
  await ph.say('stavi u košaricu za Lidl mlijeko');
  pass(ph.list('jarvis_shopping').filter(i => i.text === 'mlijeko').length === 2, 'Ista stavka u drugom dućanu je zasebna stavka');
  await ph.say('dodaj čavle u košaricu za Pevec');
  pass(ph.lastSpoken().includes('Već u košarici: čavle') && ph.list('jarvis_shopping').filter(i => i.text === 'čavle').length === 1, 'Ista stavka u istoj košarici se ne udvostručuje');
  await ph.say('što imam u košarici za Pevec');
  pass(ph.lastSpoken() === 'U košarici za Pevec imaš 3 stavke: čavle, ljepilo, vijke.', '"što imam u košarici za Pevec" čita samo tu košaricu');
  await ph.say('što imam na popisu');
  pass(ph.lastSpoken() === 'Na popisu imaš 5 stavki. Bez dućana: mlijeko. Pevec: čavle, ljepilo, vijke. Lidl: mlijeko.', '"što imam na popisu" čita sve, po dućanima');
  const card = ph.cards('POPIS ZA KUPOVINU').pop();
  const heads = [...card.querySelectorAll('.shop-store')].map(e => e.textContent.replace(/\s+/g, ' ').trim());
  pass(JSON.stringify(heads) === '["Bez dućana (1)","Pevec (3)","Lidl (1)"]', 'Kartica: odjeljak po dućanu s brojem nekupljenih');
  await ph.say('makni ljepilo iz košarice za Pevec');
  pass(!items().includes('ljepilo') && ph.lastSpoken() === 'Maknuo sam iz košarice za Pevec: ljepilo.', '"makni ljepilo iz košarice za Pevec"');
  await ph.say('kupio sam čavle');
  pass(items().includes('Pevec:čavle✓'), '"kupio sam čavle" označava stavku u košarici');
  await ph.say('pošalji popis Martini');
  const txt = decodeURIComponent([...ph.d.querySelectorAll('.card-link')].pop().getAttribute('href'));
  pass(/• mlijeko\n\nPevec:\n• vijke\n\nLidl:\n• mlijeko$/.test(txt) && !txt.includes('čavle'), 'Poslani popis je složen po dućanima, bez kupljenog');
  await ph.say('trebam za bauhaus bušilicu, može?');
  pass(items().endsWith('Bauhaus:bušilica'), 'Slobodna rečenica → alat shopping_list s dućanom');
  await ph.say('isprazni košaricu za Pevec');
  pass(ph.lastSpoken().startsWith('Obrisati košaricu za Pevec, 2 stavke?') && items().includes('Pevec:'), '"isprazni košaricu za Pevec" traži potvrdu');
  await ph.say('potvrdi');
  pass(!items().includes('Pevec:') && items() === '-:mlijeko|Lidl:mlijeko|Bauhaus:bušilica' && ph.lastSpoken() === 'Košarica za Pevec je obrisana.', '"potvrdi" → obrisana samo ta košarica');
  await ph.say('dodaj kruh na popis');
  pass(items().endsWith('-:kruh') && ph.lastSpoken() === 'Dodao sam: kruh.', 'Običan popis radi kao i prije');
  ph.w.close();
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
