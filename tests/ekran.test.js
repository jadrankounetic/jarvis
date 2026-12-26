// v15.23: kućni ekran — Jarvis spaja tablet (ekran.html) preko pravog koda posrednika (lažni KV, Tuya i hOn).
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path'), os = require('os'), nodeCrypto = require('crypto');
const { pathToFileURL } = require('url');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const wallHtml = fs.readFileSync(path.join(root, 'ekran.html'), 'utf8');
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const PW = 'Dugacka-Lozinka-2026', kv = new Map(), sent = [], hon = []; let worker, tuyaDown = false;
const env = { TUYA_ID: 'tid', TUYA_SECRET: 'tsecret', JARVIS_PASSWORD: PW, HON_EMAIL: 'a@b.c', HON_PASSWORD: 'x', JARVIS_KV: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); } } };
const light = { lampice001: false };
const shadow = { onOffStatus: { parNewVal: '0' }, machMode: { parNewVal: '4' }, tempSel: { parNewVal: '21' }, tempIndoor: { parNewVal: '19.5' }, tempOutdoor: { parNewVal: '3' }, windSpeed: { parNewVal: '5' } };
const E = (v, d) => ({ typology: 'enum', enumValues: v, defaultValue: d, mandatory: 1 });
const SET = { description: 'x', protocolType: 'y', parameters: { onOffStatus: E(['0', '1'], '0'), machMode: E(['0', '1', '2', '4', '6'], '1'), tempSel: { typology: 'range', minimumValue: '16', maximumValue: '30', incrementValue: '1', defaultValue: '24', mandatory: 1 }, windSpeed: E(['1', '2', '3', '5'], '5') }, ancillaryParameters: {} };
async function outside(url, init = {}) { // what the proxy reaches
  const u = new URL(String(url)), R = o => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } }), b = init.body && /^\{/.test(init.body) ? JSON.parse(init.body) : null;
  if (u.host === 'api-iot.he.services') {
    if (u.pathname === '/ciam/authorize') return R({ session_id: 'S' });
    if (u.pathname === '/ciam/token') return R({ tokens: { cognito_token: 'C', id_token: 'I' } });
    if (u.pathname.endsWith('appliance-list')) return R({ modules: { applianceList: { payload: { appliances: [{ macAddress: 'aa-bb', applianceTypeName: 'AC', nickName: 'Klima <b>dnevni</b>', modelName: 'AS', applianceModelId: 1, serialNumber: '1234567890ABCDEFGH' }] } } } });
    if (u.pathname.endsWith('/retrieve')) return R({ payload: { resultCode: '0', applianceModel: { options: {} }, settings: SET, stopProgram: { description: 'x', protocolType: 'y', parameters: { onOffStatus: { typology: 'fixed', fixedValue: '0', mandatory: 1 } } } } });
    if (u.pathname.endsWith('/context')) return R({ payload: { shadow: { parameters: shadow }, lastConnEvent: { category: 'CONNECTED' } } });
    if (u.pathname.endsWith('/send')) { hon.push(b.parameters); for (const [k, v] of Object.entries(b.parameters)) shadow[k] = { parNewVal: v }; return R({ payload: { resultCode: '0' } }); }
  }
  if (u.pathname === '/v1.0/token') return R({ success: true, result: { access_token: 'tk', expire_time: 7200 } });
  if (u.pathname.endsWith('associated-users/devices')) return R({ success: true, result: { devices: devs, has_more: false } }); // the list goes the real way: Tuya → proxy → Jarvis
  if (tuyaDown) return R({ success: false, code: 2001, msg: 'device is offline' });
  if (u.pathname.endsWith('/lampice001/status')) return R({ success: true, result: [{ code: 'switch_1', value: light.lampice001 }] });
  const m = /devices\/(\w+)\/commands$/.exec(u.pathname);
  if (m) { sent.push(m[1]); light[m[1]] = b.commands[0].value; return R({ success: true, result: true }); }
  throw new Error('unexpected ' + url);
}
const proxy = async (url, o = {}) => { const r = await worker.fetch(new Request(String(url), { method: o.method || 'GET', headers: { ...(o.headers || {}), Origin: 'https://example.github.io' }, body: o.body || undefined }), env); const t = await r.text(); return { ok: r.ok, status: r.status, text: async () => t, json: async () => JSON.parse(t) }; };
const S = { v: true, code: 'switch_1' };
const devs = [['kuhinja001', 'Kuhinja'], ['lampice001', 'Lampice'], ['bojler0001', 'Bojler'], ['garaza0001', 'Garaža'], ['ograda0001', 'Ograda']].map(([id, name]) => ({ id, name, online: true, category: 'kg', status: [{ code: S.code, value: S.v }] }));
function jarvis() {
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/', beforeParse(w) {
    for (const [k, v] of Object.entries({ jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR', jarvis_text_open: 'true', jarvis_tuya_id: 'tid', jarvis_tuya_secret: 'tsecret', jarvis_tuya_proxy: 'https://proxy.example', })) w.localStorage.setItem(k, v);
    Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true }); w.TextEncoder = TextEncoder;
    w.fetch = async (url, o) => { url = String(url); if (url.startsWith('https://proxy.example')) return proxy(url, o); const R = x => ({ ok: true, status: 200, json: async () => x, text: async () => JSON.stringify(x), clone() { return this; } });
      return R({ candidates: [{ content: { parts: [{ text: 'AI' }] } }] }); };
    w.SpeechSynthesisUtterance = function (t) { this.text = t; }; w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(x) { setTimeout(() => x.onend && x.onend(), 5); } };
  } });
  return dom.window;
}
const FORECAST = { current: { time: '2026-12-26T13:15', temperature_2m: 4.4, apparent_temperature: 1.2, weather_code: 3, wind_speed_10m: 11.6 },
  hourly: { time: Array.from({ length: 144 }, (_, i) => `2026-12-${26 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`), temperature_2m: Array.from({ length: 144 }, (_, i) => i % 24 - 5), precipitation_probability: Array.from({ length: 144 }, (_, i) => i === 16 ? 70 : 0), weather_code: Array.from({ length: 144 }, (_, i) => i === 16 ? 61 : 2) },
  daily: { time: ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'], weather_code: [3, 61, 0, 71, 2, 95], temperature_2m_max: [6.4, 8, 3, 1, 5, 9], temperature_2m_min: [-1.6, 2, -3, -4, 0, 4], precipitation_probability_max: [10, 80, 0, 60, 15, 90] } };
function tablet(hash, saved, query, app) {
  const dom = new JSDOM(wallHtml, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/ekran.html' + (query || '') + (hash || ''), beforeParse(w) {
    if (saved) w.localStorage.setItem('jarvis_wall', saved);
    if (app) w.ekranApp = app; // the Android app keeps a copy of the pairing
    const now = w.Date.now; w.ahead = 0; w.Date.now = () => now() + w.ahead; // the test moves the clock
    w.XMLHttpRequest = function () { const x = this, h = {}; let m, u; x.open = (a, b) => { m = a; u = b; }; x.setRequestHeader = (k, v) => { h[k] = v; }; x.send = body => { w.sentTo = (w.sentTo || []).concat(m + ' ' + u); if (/open-meteo/.test(u)) { x.status = 200; x.responseText = JSON.stringify(FORECAST); setTimeout(() => x.onload(), 5); return; } proxy(u, { method: m, headers: h, body }).then(async r => { x.status = r.status; x.responseText = await r.text(); x.onload(); }, () => x.onerror()); }; };
  } });
  return dom.window;
}
(async () => {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ekran-')), 'w.mjs'); fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'proxy', 'jarvis-posrednik.js'), 'utf8').replace('https://<korisnik>.github.io', 'https://example.github.io'));
  worker = (await import(pathToFileURL(tmp).href)).default; globalThis.fetch = outside;
  const w = jarvis(), d = w.document, $ = id => d.getElementById(id), click = (win, el) => el.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
  const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
  const type = async t => { $('textInput').value = t; click(w, $('textSend')); await sleep(100); };
  const card = () => [...d.querySelectorAll('.card-util')].filter(c => c.querySelector('.card-header').textContent.includes('KUĆNI EKRAN')).pop();
  await sleep(300);
  await type('spoj kućni ekran'); // the microphone often drops the last letter
 
  await waitFor(() => $('pwModal').dataset.open === 'true', 'password'); $('pwInput').value = PW; click(w, $('pwConfirm'));
  await waitFor(card, 'card'); await sleep(100);
  const code = /[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(card().textContent)[0];
  pass(card().textContent.includes('example.github.io/jarvis/ekran.html') && card().textContent.includes('proxy.example'), '"spoj(i) kućni ekran" → jaka lozinka → adresa i kod');
  pass(JSON.parse(kv.get('wall')).lamp.name === 'Lampice', 'Uređaj "Lampice" odabran sam');
  const t = tablet(`#p=${encodeURIComponent('https://proxy.example')}&k=${code}`), T = id => t.document.getElementById(id);
  await waitFor(() => T('temp').textContent === '21°', 'tablet');
  const saved = t.localStorage.getItem('jarvis_wall');
  pass(!T('app').hidden && T('pair').hidden && !/tsecret|"k":"[A-Z0-9]{4}-/.test(saved) && !t.location.hash, 'Tablet se spoji poveznicom; čuva samo svoj ključ, kod nestaje iz adrese');
  await waitFor(() => /tablet je spojen/.test(card().textContent), 'connected', 9000);
  pass(lastA() === 'Kućni ekran je spojen.', 'Jarvis javi da je tablet spojen');
  const t2 = tablet('', saved), U = id => t2.document.getElementById(id); await waitFor(() => U('temp').textContent === '21°', 'reopen');
  pass(/Vani 3°/.test(U('out').textContent) && U('mode').textContent === 'ugašena' && U('lampState').textContent === 'ugašene' && U('from').value === '17:00', 'Ponovno otvaranje: vanjska temperatura, klima, lampice');
  const tap = id => click(t2, U(id));
  const has = (el, c) => (' ' + el.className + ' ').includes(' ' + c + ' ');
  pass(has(U('lampState'), 'out') && has(U('lampBox'), 'is-off') && has(U('lampOff'), 'sel') && has(U('acBox'), 'is-off') && !has(U('acBox'), 'is-on'), 'Ugašeno je označeno crveno: lampice i klima');
  tap('lampOn'); pass(U('lampState').textContent === 'upaljene', 'Upali: odmah se vidi');
  pass(has(U('lampState'), 'lit') && has(U('lampBox'), 'is-on') && has(U('lampOn'), 'sel') && !has(U('lampOff'), 'sel'), 'Upaljeno je označeno zeleno');
  await waitFor(() => light.lampice001, 'light'); await sleep(50); pass(sent.join() === 'lampice001', 'Lampice upaljene preko posrednika');
  tuyaDown = true; tap('lampOff'); await waitFor(() => /nije prihvatio/.test(U('msg').textContent), 'err'); tuyaDown = false;
  pass(U('lampState').textContent === 'upaljene' && light.lampice001, 'Kad naredba ne prođe, prikaz se vrati i piše greška');
  tap('up'); tap('up'); await sleep(1500);
  pass(hon.length === 0 && U('temp').textContent === '23°', 'Ugašena klima: promjena temperature je ne pali');
  tap('power'); await waitFor(() => hon.length === 1, 'power'); await sleep(100);
  pass(hon[0].onOffStatus === '1' && hon[0].tempSel === '23' && U('mode').textContent === 'grijanje' && U('power').getAttribute('aria-checked') === 'true', 'Paljenje klime s odabranom temperaturom; piše način rada');
  pass(has(U('acBox'), 'is-on') && !has(U('acBox'), 'is-off'), 'Upaljena klima je označena zeleno');
  tap('down'); tap('down'); tap('down'); await waitFor(() => hon.length === 2, 'temp'); await sleep(300);
  pass(hon.length === 2 && hon[1].tempSel === '20' && U('temp').textContent === '20°', 'Tri dodira na − šalju jednu naredbu');
  click(t2, U('modes').querySelector('[data-mode="1"]')); await waitFor(() => hon.length === 3, 'mode'); await sleep(50);
  pass(hon[2].machMode === '1' && hon[2].tempSel === '20' && U('mode').textContent === 'hlađenje', 'Promjena načina rada');
  U('from').value = '18:30'; U('from').dispatchEvent(new t2.Event('change')); await waitFor(() => JSON.parse(kv.get('wall')).from === '18:30', 'from'); await sleep(50);
  pass(!kv.get('timers') || JSON.parse(kv.get('timers')).length === 0, 'Vrijeme se pamti, a ne pali dok raspored nije uključen');
  tap('plan'); await waitFor(() => JSON.parse(kv.get('timers') || '[]').length === 2, 'plan'); await sleep(50);
  pass(U('plan').getAttribute('aria-checked') === 'true' && JSON.parse(kv.get('timers'))[0].time === '18:30', 'Raspored uključen');
  U('to').value = '18:30'; U('to').dispatchEvent(new t2.Event('change')); await waitFor(() => /isto vrijeme/.test(U('msg').textContent), 'same'); pass(U('to').value === '23:00', 'Isto vrijeme paljenja i gašenja se odbija');
  // voice in the Android app: the app passes on what it heard
  const tv = tablet('', saved, '?app=3&uski=1&glas=1'), V = id => tv.document.getElementById(id); await waitFor(() => V('temp').textContent === '20°', 'voice tablet');
  pass(!V('voice').hidden && U('voice').hidden && tv.location.search === '?app=3&uski=1&glas=1', 'Tipka Glas samo u aplikaciji koja sluša');
  let h0 = hon.length, s0 = sent.length;
  pass(tv.ekranGlas('upali lampice u dnevnom') === '' && tv.ekranGlas('') === '' && sent.length === s0 && V('msg').hidden, 'Glas: bez imena "Jarvis" se ne radi ništa');
  pass(tv.ekranGlas('Jarvis, ugasi lampice') === 'Gasim lampice.' && V('msg').textContent === 'Gasim lampice.', 'Glas: "Jarvis, ugasi lampice"'); await waitFor(() => !light.lampice001, 'voice lamp off');
  pass(tv.ekranGlas('Džarvis upali svjetlo') === 'Palim lampice.', 'Glas: "Džarvis upali svjetlo"'); await waitFor(() => light.lampice001, 'voice lamp on'); pass(light.lampice001 && sent.length === s0 + 2, 'Lampice stvarno ugašene pa upaljene');
  pass(tv.ekranGlas('Đarvis klima na 23') === 'Klima na 23.', 'Glas: "Đarvis klima na 23"'); await waitFor(() => hon.length === h0 + 1, 'voice temp'); await sleep(80);
  pass(hon[h0].tempSel === '23' && hon[h0].onOffStatus === '1' && V('temp').textContent === '23°', 'Klima postavljena na 23');
  pass(tv.ekranGlas('jarvis stavi temperaturu na dvadeset četiri stupnja') === 'Klima na 24.', 'Glas: broj izgovoren riječima'); await waitFor(() => hon.length === h0 + 2, 'voice words'); await sleep(80); pass(hon[h0 + 1].tempSel === '24', 'Klima na 24');
  pass(tv.ekranGlas('Jarvis hladnije') === 'Klima na 23.', 'Glas: "hladnije" spušta za jedan'); await waitFor(() => hon.length === h0 + 3, 'voice step', 5000); await sleep(80); pass(hon[h0 + 2].tempSel === '23', 'Klima na 23');
  pass(tv.ekranGlas('Jarvis klima na 45') === 'Klima na 30.', 'Glas: temperatura ostaje u granicama klime'); await waitFor(() => hon.length === h0 + 4, 'voice max'); await sleep(80);
  pass(tv.ekranGlas('Jarvis ugasi klimu') === 'Gasim klimu.', 'Glas: "Jarvis ugasi klimu"'); await waitFor(() => hon.length === h0 + 5, 'voice off'); await sleep(80); pass(hon[h0 + 4].onOffStatus === '0' && V('mode').textContent === 'ugašena', 'Klima ugašena');
  pass(tv.ekranGlas('Jarvis grijanje') === 'Klima grije.', 'Glas: "Jarvis grijanje" pali i grije'); await waitFor(() => hon.length === h0 + 6, 'voice heat'); await sleep(80); pass(hon[h0 + 5].machMode === '4' && hon[h0 + 5].onOffStatus === '1', 'Klima grije');
  pass(tv.ekranGlas(['jarvis kimono 22', 'Jarvis klima na 22', 'jarvis klima na 23']) === 'Klima na 22.', 'Glas: od više čitanja istih riječi uzima se prvo razumljivo'); await waitFor(() => hon.length === h0 + 7, 'voice alt'); await sleep(80); pass(hon.length === h0 + 7 && hon[h0 + 6].tempSel === '22', 'i izvrši se samo jednom');
  pass(tv.ekranGlas('Garvis ugasi lampice') === 'Gasim lampice.', 'Glas: krivo čuto ime vrijedi kad slijedi cijela naredba'); await waitFor(() => !light.lampice001, 'loose off'); await sleep(80);
  pass(tv.ekranGlas('Jarvi upali lampice') === 'Palim lampice.', 'Glas: "Jarvi upali lampice"'); await waitFor(() => light.lampice001, 'loose on'); await sleep(80);
  const s1 = sent.length; pass(tv.ekranGlas('servis dolazi sutra') === '' && tv.ekranGlas('otvori servis') === '' && tv.ekranGlas('servis za klimu je skup') !== undefined && sent.length === s1, 'Glas: slična riječ bez naredbe ne pali i ne gasi ništa');
  const n1 = hon.length, n2 = sent.length; pass(/^Nisam razumio/.test(tv.ekranGlas('Jarvis otvori garažu')) && /^Nisam razumio/.test(tv.ekranGlas('Jarvis')) && hon.length === n1 && sent.length === n2, 'Glas: nepoznata naredba ne radi ništa');
  tv.ekranGlasStanje(true); pass(V('voice').getAttribute('aria-pressed') === 'true' && V('voiceText').textContent === 'Sluša', 'Tipka pokazuje da aplikacija sluša');
  // the Android app keeps a copy of the pairing: an update that empties the page's memory does not ask for the code again
  const box = { v: '', citaj() { return this.v; }, pisi(x) { this.v = x; } };
  const k1 = tablet('', saved, '?app=3&uski=1', box); await waitFor(() => k1.document.getElementById('temp').textContent !== '–', 'keep 1');
  pass(box.v === saved, 'Aplikacija dobije kopiju spajanja čim se stranica otvori');
  const k2 = tablet('', '', '?app=3&uski=1', box); await waitFor(() => k2.document.getElementById('temp').textContent !== '–', 'keep 2');
  pass(k2.document.getElementById('pair').hidden && k2.localStorage.getItem('jarvis_wall') === saved, 'Prazna memorija stranice nakon nadogradnje: spajanje se vrati iz aplikacije, bez koda');
  const k3 = tablet('', '', '?app=3&uski=1', { citaj: () => '{"p":"http://zlo.example","k":"x"}', pisi() {} }); await sleep(100);
  pass(!k3.document.getElementById('pair').hidden, 'Neispravna kopija se ne koristi');
  // the weather on "Jarvis, vremenska prognoza", the usual screen on "Jarvis, kamera"
  const wideLog = [], wxApp = { v: saved, citaj() { return this.v; }, pisi(x) { this.v = x; }, mjesto: () => '{"n":"Mjesto","lat":45.5,"lon":16.5}', cijeli: on => wideLog.push(on) };
  const tw = tablet('', saved, '?app=3&uski=1&glas=1', wxApp), W = id => tw.document.getElementById(id); await waitFor(() => W('temp').textContent !== '–', 'wx tablet');
  pass(W('wx').hidden && !(tw.sentTo || []).some(u => /open-meteo/.test(u)) && wideLog.join() === 'false', 'Prognoza se sama ne prikazuje i ne učitava');
  pass(tw.ekranGlas('Jarvis vremenska prognoza') === 'Prognoza za Mjesto.' && !W('wx').hidden && wideLog.join() === 'false,true' && tw.document.documentElement.className === 'vrijeme', 'Glas: "Jarvis vremenska prognoza" otvara prognozu preko cijelog zaslona');
  await waitFor(() => W('wxTemp').textContent === '4°', 'forecast');
  pass((tw.sentTo || []).some(u => /open-meteo.*latitude=45\.5&longitude=16\.5/.test(u)) && W('wxPlace').textContent === 'Mjesto' && W('wxText').textContent === 'oblačno' && /osjećaj 1° · vjetar 12 km\/h · danas -2° do 6°/.test(W('wxMore').textContent), 'Prognoza za mjesto iz aplikacije: sada, osjećaj, vjetar');
  const hours = [...W('wxHours').children].map(c => c.textContent), days = [...W('wxDays').children].map(c => c.querySelector('span').textContent + ' ' + c.querySelector('b').textContent);
  pass(hours.length === 8 && /^16 h.*11°.*70 %$/.test(hours[0]) && /^19 h/.test(hours[1]) && days.length === 6 && days[0] === 'danas -2° / 6°' && days[1] === 'sutra 2° / 8°' && days[2] === 'pon -3° / 3°', 'Sljedeća 24 sata i šest dana');
  const asked = tw.sentTo.filter(u => /open-meteo/.test(u)).length;
  pass(tw.ekranGlas('Jarvis, vrati se na kameru') === 'Vraćam kameru.' && W('wx').hidden && wideLog.join() === 'false,true,false' && tw.document.documentElement.className === 'uski', 'Glas: "Jarvis, vrati se na kameru" vraća kameru, klimu i lampice');
  tw.ekranGlas('Jarvis prognoza'); pass(!W('wx').hidden && tw.sentTo.filter(u => /open-meteo/.test(u)).length === asked, 'Ponovno otvaranje unutar 10 minuta ne pita iznova');
  pass(tw.ekranGlas('Jarvis kamera') === 'Vraćam kameru.' && W('wx').hidden, 'Glas: "Jarvis kamera"'); tw.ekranGlas('Jarvis prognoza'); click(tw, W('wxBack')); pass(W('wx').hidden && wideLog.slice(-1)[0] === false, 'Tipka "Kamera" radi isto');
  click(w, $('settingsBtn')); await waitFor(() => /pali 18:30, gasi 23:00/.test($('wallStatus').textContent), 'status');
  const opts = [...$('wallLampSelect').options].map(o => o.textContent).join();
  pass(/Spojeno ekrana: 1/.test($('wallStatus').textContent) && opts === 'Kuhinja,Lampice' && $('wallLampSelect').selectedOptions[0].textContent === 'Lampice', 'Postavke: stanje, raspored i izbor; bojler, garaža i ograda se ne nude');
  $('wallLampSelect').value = 'kuhinja001 switch_1'; $('wallLampSelect').dispatchEvent(new w.Event('change')); await waitFor(() => JSON.parse(kv.get('wall')).lamp.name === 'Kuhinja', 'pick');
  pass(JSON.parse(kv.get('timers')).every(x => x.devId === 'kuhinja001'), 'Drugi uređaj: raspored ga prati');
  click(w, $('closeSettings'));
  await type('odspoji kućni ekran'); await waitFor(() => $('pwModal').dataset.open === 'true', 'pw2'); $('pwInput').value = '1234'; click(w, $('pwConfirm')); await waitFor(() => /odspojen/.test(lastA()), 'off');
  const app = tablet('', saved, '?app=3&izgled=traka'), A = id => app.document.getElementById(id), html = app.document.documentElement;
  pass(U('look').hidden && !A('look').hidden && html.className === 'traka' && /^\d+:\d\d$/.test(A('barTime').textContent), 'Tipka za izgled samo u Android aplikaciji; traka sa satom');
  await waitFor(() => /Provjeravam još jednom/.test(A('msg').textContent), 'first no'); pass(A('pair').hidden && !!app.localStorage.getItem('jarvis_wall'), 'Jedno "nije spojen" još ne briše ključ');
  app.ahead = 61000; await waitFor(() => !A('pair').hidden, 'app unpaired', 9000);
  pass(html.className === '' && app.location.search === '?app=3', 'Obrazac za kod ne stane u traku: vraća se običan izgled');
  app.ekranIzgled('traka'); pass(html.className === 'traka' && /izgled=traka/.test(app.location.search), 'Aplikacija prebacuje izgled');
  const slim = tablet('', saved, '?app=3&uski=1');
  pass(slim.document.documentElement.className === 'uski' && slim.location.search === '?app=3&uski=1', 'Uži desni dio: sve 20 % manje, samo kad to traži aplikacija');
  tap('lampOff'); await waitFor(() => /Provjeravam još jednom/.test(U('msg').textContent), 'first no 2'); pass(U('pair').hidden && U('lampState').textContent === 'upaljene', 'Prikaz se vrati, ekran ostaje spojen');
  t2.ahead = 50000; tap('lampOff'); await waitFor(() => !U('pair').hidden, 'pair again');
  pass(/više nije spojen/.test(U('pairMsg').textContent) && !t2.localStorage.getItem('jarvis_wall'), 'Odspojeno: tablet to pokaže i zaboravi ključ');
  const k4 = tablet('', saved, '?app=3&uski=1', box); await waitFor(() => /Provjeravam/.test(k4.document.getElementById('msg').textContent), 'k4'); k4.ahead = 61000; await waitFor(() => !k4.document.getElementById('pair').hidden, 'k4 pair', 9000);
  pass(box.v === '', 'Odspojeno: i kopija u aplikaciji se obriše');
  process.exit(0);
})().catch(e => { console.log('FAIL — ' + e.stack); process.exit(1); });
