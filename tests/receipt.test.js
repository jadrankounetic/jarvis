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
const meta = obj => () => ({ json: async () => obj });
const fileRes = (w, data, type) => ({ blob: async () => new w.Blob([data], { type }) });

const today = new Date(); const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const yday = new Date(Date.now() - 86400000);
(async () => {
  // 1. Camera: "slikaj račun"
  let ph = makePhone({ ls: { jarvis_shopping: [{ id: 's1', text: 'mlijeko', done: false, at: 1 }, { id: 's2', text: 'kruh', done: false, at: 2 }, { id: 's3', text: 'baterije', done: false, at: 3 }] } });
  await sleep(200);
  ph.P.visionQueue.push(JSON.stringify({ is_receipt: true, store: 'Konzum', date: iso(yday), total: '23,47', currency: 'EUR', category: 'Hrana',
    items: [{ name: 'Mlijeko Dukat 2,8 % 1 l', price: 1.29 }, { name: 'Kruh polubijeli', price: 1.8 }, { name: 'Vodeni kuhalo Gorenje', price: 20.38 }],
    bought_from_list: ['mlijeko', 'kruh', 'sir'], warranty_item: { product: 'Kuhalo za vodu Gorenje', price: 20.38, warranty_months: null } }));
  ph.P.speech.push('slikaj račun'); ph.click(ph.$('micBtn'));
  await ph.capture();
  await ph.waitFor(() => ph.cards('RAČUN').length, 'receipt card', 6000); await ph.waitFor(ph.idle, 'idle');
  const vr = ph.P.gemini.find(b => b.contents[0].parts.some(p => p.inlineData));
  pass(JSON.stringify(vr.systemInstruction).includes('bought_from_list') && vr.contents[0].parts.some(p => p.text && p.text.includes('["mlijeko","kruh","baterije"]')), 'AI dobije sliku i otvorene stavke popisa');
  const ex = ph.list('jarvis_expenses');
  pass(ex.length === 1 && ex[0].amount === 23.47 && ex[0].currency === 'EUR' && ex[0].category === 'Hrana' && ex[0].note.startsWith('Konzum') && new Date(ex[0].timestamp).getDate() === yday.getDate(),
    'Trošak upisan: 23,47 €, Hrana, Konzum, s datumom s računa');
  const shop = ph.list('jarvis_shopping');
  pass(shop.find(i => i.text === 'mlijeko').done && shop.find(i => i.text === 'kruh').done && !shop.find(i => i.text === 'baterije').done, 'S popisa prekriženo mlijeko i kruh (sir nije bio na popisu, baterije nisu kupljene)');
  const rc = ph.cards('RAČUN')[0];
  pass(rc.textContent.includes('Konzum') && rc.textContent.includes('23,47 €') && rc.textContent.includes('Vodeni kuhalo Gorenje') && rc.textContent.includes('✓ mlijeko, kruh'), 'Kartica računa: trgovina, ukupno, stavke, prekriženo');
  pass(ph.cards('GARANCIJA').length && ph.lastSpoken().includes('Za Kuhalo za vodu Gorenje predlažem garanciju') && ph.lastSpoken().includes('reci potvrdi'), 'Uređaj na računu: prijedlog garancije (2 godine, čeka potvrdu)');
  pass(ph.lastSpoken().startsWith('Račun iz Konzum: 23,47 eura, upisao sam u troškove (Hrana). S popisa sam prekrižio: mlijeko, kruh.'), 'Izgovoreni sažetak');
  await ph.say('potvrdi');
  const war = ph.list('jarvis_warranties');
  pass(war.length === 1 && war[0].product === 'Kuhalo za vodu Gorenje' && war[0].purchaseDate === iso(yday), '"potvrdi" sprema garanciju s datumom s računa');
  ph.click(ph.btn(ph.cards('RAČUN')[0], 'Poništi')); await sleep(100);
  pass(ph.list('jarvis_expenses').length === 0 && !ph.list('jarvis_shopping').find(i => i.text === 'mlijeko').done && ph.cards('RAČUN')[0].textContent.includes('poništeno'), '"Poništi": trošak obrisan, popis vraćen');
  // 2. not a receipt
  ph.P.visionQueue.push(JSON.stringify({ is_receipt: false, total: null }));
  ph.P.speech.push('skeniraj račun'); ph.click(ph.$('micBtn'));
  await ph.capture(); await sleep(300); await ph.waitFor(ph.idle, 'idle');
  pass(ph.lastSpoken().startsWith('Na slici ne vidim račun') && ph.list('jarvis_expenses').length === 0, 'Slika koja nije račun: ništa se ne upisuje');
  // 3. shared photo + button; food-only receipt → no warranty; future date ignored
  ph = makePhone({ url: 'https://example.github.io/jarvis/?shared=r1', cache: {
    'shared/r1/meta': meta({ title: '', text: '', url: '', files: [{ name: 'racun.jpg', type: 'image/jpeg' }] }),
    'shared/r1/0': w => fileRes(w, 'JPG', 'image/jpeg') } });
  await ph.waitFor(() => ph.cards('PODIJELJENO').length, 'shared');
  ph.P.visionQueue.push(JSON.stringify({ is_receipt: true, store: 'Lidl', date: '2030-01-01', total: 8.5, currency: 'EUR', category: 'Hrana', items: [{ name: 'Jabuke', price: 8.5 }], bought_from_list: [], warranty_item: null }));
  ph.click(ph.btn(ph.cards('PODIJELJENO')[0], 'Račun u troškove')); await sleep(100);
  await ph.waitFor(() => ph.cards('RAČUN').length, 'receipt2', 6000); await ph.waitFor(ph.idle, 'idle');
  const ex2 = ph.list('jarvis_expenses');
  pass(!ph.d.querySelector('.camera-btn-capture') && ex2.length === 1 && ex2[0].amount === 8.5 && Math.abs(ex2[0].timestamp - Date.now()) < 60000, 'Podijeljena slika + tipka "Račun u troškove": bez kamere; datum iz budućnosti se ne koristi');
  pass(!ph.cards('GARANCIJA').length && ph.cards('RAČUN')[0].textContent.includes('danas (datum nije pročitan)'), 'Samo hrana: bez prijedloga garancije');
  process.exit(0);
})().catch(e => { console.error('TEST ERROR', e); process.exit(1); });
