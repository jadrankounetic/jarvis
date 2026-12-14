// v15.0: vrijeme, jutarnji brifing, pravila po vanjskoj temperaturi, obavijesti (Web Push), tjedni izvještaj.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path'), nodeCrypto = require('crypto');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
const pad = n => String(n).padStart(2, '0');
const today = new Date(), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
let toolNames = [], lastToolResult = '', acOut = null;
const proxy = []; let rules = [], queue = null, subs = [], report = null, ai = 0, meteo = 0;
async function fakeFetch(url, opts = {}) {
  const u = new URL(String(url));
  if (u.host === 'api.open-meteo.com') {
    meteo++;
    const t0 = new Date(), t1 = new Date(Date.now() + 86400000);
    return res({ current: { temperature_2m: 4.4, apparent_temperature: 1.2, weather_code: 3, wind_speed_10m: 12 },
      daily: { time: [iso(t0), iso(t1)], temperature_2m_max: [9.2, 11], temperature_2m_min: [1.1, 3], precipitation_probability_max: [60, 10], weather_code: [61, 1] } });
  }
  if (u.host === 'proxy.example') {
    const b = opts.body ? JSON.parse(opts.body) : null; proxy.push({ m: opts.method || 'GET', p: u.pathname + u.search, b });
    const ok = r => res({ success: true, result: r });
    if (u.pathname === '/jarvis/ping') return ok({ version: 9, kv: true, tuya: true, hon: true, shop: true });
    if (u.pathname === '/jarvis/hon/devices') return ok([{ mac: 'ac-1', type: 'AC', name: 'Klima', limits: { min: 16, max: 30, modes: ['0'] }, state: { online: true, on: false, outdoor: acOut } }]);
    if (u.pathname === '/jarvis/rules') {
      if (opts.method === 'POST') { rules.push(b); return ok(b); }
      if (opts.method === 'DELETE') { const ids = u.searchParams.get('id').split(','); rules = rules.filter(r => !ids.includes(r.id)); return ok(true); }
      return ok({ rules });
    }
    if (u.pathname === '/jarvis/push/key') return ok({ key: Buffer.alloc(65, 4).toString('base64url'), subs: subs.length });
    if (u.pathname === '/jarvis/push/subscribe') { subs.push(b); return ok({ subs: 1 }); }
    if (u.pathname === '/jarvis/push/queue') { queue = b.items; return ok({ queued: b.items.length }); }
    if (u.pathname === '/jarvis/push/test') return ok({ sent: subs.length });
    if (u.pathname === '/jarvis/report') return ok(report);
    if (u.pathname === '/jarvis/timers') return ok({ timers: [], log: [] });
    return res({ success: false, msg: 'nije u testu ' + u.pathname });
  }
  if (u.host.includes('tuya')) return res({ success: true, result: u.pathname === '/v1.0/token' ? { access_token: 't', expire_time: 7200 } : { devices: [], has_more: false } });
  ai++;
  const gb = JSON.parse(opts.body), flat = JSON.stringify(gb.contents);
  toolNames = (gb.tools || []).flatMap(t => t.functionDeclarations || []).map(f => f.name);
  if (flat.includes('noćas') && !flat.includes('functionResponse')) return res({ candidates: [{ content: { parts: [{ functionCall: { name: 'temperature_rule', args: { condition: 'below', degrees: -1, action: 'upali klimu na 22', from: '22:00', to: '07:00' } } }] } }] });
  if (flat.includes('functionResponse')) { lastToolResult = flat; return res({ candidates: [{ content: { parts: [{ text: 'Predložio sam pravilo, recite da.' }] } }] }); }
  return res({ candidates: [{ content: { parts: [{ text: 'U redu.' }] } }] });
}
const later = new Date(Date.now() + 2 * 3600000);
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    const ls = { jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR', jarvis_text_open: 'true', jarvis_tuya_id: 'tid', jarvis_tuya_secret: 'ts', jarvis_tuya_region: 'eu', jarvis_tuya_proxy: 'https://proxy.example',
      jarvis_proxy_info: JSON.stringify({ version: 9, kv: true, tuya: true, hon: true }),
      jarvis_tuya_devices: JSON.stringify([{ id: 'd2', name: 'Ventilator', online: true, category: 'cz', sw: [{ code: 'switch_1', on: false }] }]),
      jarvis_hon_devices: JSON.stringify([{ mac: 'ac-1', name: 'Klima', limits: { min: 16, max: 30, modes: ['0', '1', '2', '4', '6'] }, state: {} }]),
      jarvis_reminders: JSON.stringify([{ id: 'r1', message: 'nazovi zubara', fireAt: later.getTime() }]),
      jarvis_shopping: JSON.stringify([{ id: 's1', text: 'mlijeko', done: false }, { id: 's2', text: 'kruh', done: true }]),
      jarvis_warranties: JSON.stringify([{ id: 'w1', product: 'Perilica', purchaseDate: iso(new Date(today.getFullYear() - 2, today.getMonth(), today.getDate() + 10)), months: 24 }]),
      jarvis_dates: JSON.stringify([{ id: 'dt1', name: 'Ana', type: 'rođendan', month: new Date(Date.now() + 3 * 86400000).getMonth() + 1, day: new Date(Date.now() + 3 * 86400000).getDate() }]) };
    for (const [k, v] of Object.entries(ls)) w.localStorage.setItem(k, v);
    Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
    w.TextEncoder = TextEncoder; w.fetch = fakeFetch;
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(x) { setTimeout(() => x.onend && x.onend(), 5); } };
    Object.defineProperty(w.navigator, 'geolocation', { value: { getCurrentPosition: (ok) => setTimeout(() => ok({ coords: { latitude: 45.8150108, longitude: 15.9819189, accuracy: 20 } }), 5) }, configurable: true });
    w.Notification = function () {}; w.Notification.permission = 'default'; w.Notification.requestPermission = async () => { w.Notification.permission = 'granted'; return 'granted'; };
    w.PushManager = function () {};
    const sub = { endpoint: 'https://push.example/x', toJSON: () => ({ endpoint: 'https://push.example/x', keys: { p256dh: 'P', auth: 'A' } }), unsubscribe: async () => true, options: {} };
    let has = null;
    Object.defineProperty(w.navigator, 'serviceWorker', { value: { register: async () => ({}), ready: Promise.resolve({ pushManager: { getSubscription: async () => has, subscribe: async (o) => { has = sub; sub.options = o; return sub; } } }) }, configurable: true });
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const type = async (t) => { const n = d.querySelectorAll('.msg-assistant').length; $('textInput').value = t; click($('textSend')); await waitFor(() => d.querySelectorAll('.msg-assistant').length > n, t, 6000); await sleep(150); };
const cardBy = t => [...d.querySelectorAll('.card-util')].filter(c => c.querySelector('.card-header').textContent.includes(t)).pop();
(async () => {
  await sleep(300);
  // weather
  await type('kakvo je vrijeme');
  pass(lastA() === 'Vani je 4°, oblačno. Danas slaba kiša, od 1° do 9°, kiša 60 %.' && cardBy('VRIJEME') && JSON.parse(w.localStorage.getItem('jarvis_home_coords')).lat === 45.82, 'Vrijeme: sada i danas; lokacija doma zapamćena (zaokružena)');
  await type('hoće li sutra padati kiša');
  pass(lastA() === 'Sutra je šansa za oborine 10 posto.', '"hoće li sutra padati kiša"');
  pass(ai === 0, 'Vrijeme bez AI modela');
  // weather: outdoor temperature from the AC sensor
  acOut = 7.6;
  await type('koliko je stupnjeva vani');
  pass(lastA().startsWith('Vani je 8°,') && ai === 0, 'Vani: temperatura sa senzora klime (ne prognoze)');
  acOut = null;
  await type('koliko je stupnjeva vani');
  pass(lastA().startsWith('Vani je 4°,'), 'Klima ne javlja: prognoza');
  // briefing
  await type('Dobro jutro, Jarvis!');
  const b = lastA(), bc = cardBy('PREGLED DANA');
  pass(/^(Dobro jutro|Dobar dan|Dobra večer)\. Danas je \w+, \d+\. \w+\./.test(b) && b.includes('Vani je 4°') && b.includes('Podsjetnici: u') && b.includes('nazovi zubara'), 'Brifing: pozdrav, datum, vrijeme, podsjetnici');
  pass(b.includes('Ana — rođendan za 3 dana') && b.includes('Garancija uskoro ističe: Perilica (za 10 dana)') && b.includes('Na popisu za kupovinu: mlijeko.') && !b.includes('kruh'), 'Brifing: rođendan, garancija, popis (samo nekupljeno)');
  pass(bc && bc.textContent.includes('⏰ Podsjetnici') && bc.textContent.includes('🛒 Popis'), 'Kartica "PREGLED DANA"');
  // rules
  await type('ako je vani iznad 28 stupnjeva, upali klimu na 24 radnim danima od 14 do 20 h');
  pass(cardBy('NOVO PRAVILO') && lastA().startsWith('Spremiti pravilo: ako je vani iznad 28°: Klima — upali') && lastA().includes('24 °C') && lastA().includes('radnim danima, 14:00–20:00') && !rules.length, 'Pravilo: kartica i pitanje (klima na 24, radnim danima 14–20)');
  await type('da');
  const r = rules[0];
  pass(r && r.op === '>' && r.value === 28 && r.loops === '0111110' && r.from === '14:00' && r.to === '20:00' && r.action.kind === 'hon' && r.action.hon.temp === 24 && r.action.hon.on === true && r.lat === 45.82, '"da": pravilo na posredniku (klima, 24 °C, lokacija doma)');
  await type('ako je vani ispod 5, upali ventilator');
  await type('da');
  pass(rules[1] && rules[1].op === '<' && rules[1].action.kind === 'tuya' && rules[1].action.devId === 'd2' && rules[1].action.commands[0].value === true && rules[1].loops === '1111111' && rules[1].from === '08:00', 'Pravilo za Smart Life uređaj (zadano: svaki dan 8–22)');
  await type('ako je vani iznad 30, napravi kavu');
  pass(lastA().startsWith('Ne znam što da napravim') && rules.length === 2, 'Nepoznata radnja: objašnjenje, ništa se ne sprema');
  await type('pokaži pravila');
  pass(lastA().startsWith('Imaš 2 pravila') && cardBy('PRAVILA'), 'Popis pravila');
  $('textInput').value = 'obriši pravilo 2'; click($('textSend'));
  await waitFor(() => $('pwModal').dataset.open === 'true', 'pw');
  $('pwInput').value = '1234'; click($('pwConfirm')); await waitFor(() => lastA() === 'Pravilo je obrisano.', 'deleted');
  pass(rules.length === 1 && rules[0].action.kind === 'hon', 'Brisanje pravila (lozinka)');
  // the same through the AI model, as the second half of a longer sentence, overnight
  await type('spusti klimu na 20 ali ako noćas vani padne ispod minus jedan onda podigni na 22');
  pass(toolNames.includes('temperature_rule') && cardBy('NOVO PRAVILO').textContent.includes('22:00–07:00 (preko noći)') && cardBy('NOVO PRAVILO').textContent.includes('ispod -1 °C') && lastToolResult.includes('NOT saved yet') && rules.length === 1, 'AI alat temperature_rule: kartica noćnog pravila (ispod −1, 22–07), još nije spremljeno');
  await type('da');
  const nr = rules[rules.length - 1];
  pass(rules.length === 2 && nr.op === '<' && nr.value === -1 && nr.from === '22:00' && nr.to === '07:00' && nr.action.hon.temp === 22, '"da" sprema noćno pravilo (klima na 22)');
  await type('ako je vani ispod 0, noću upali klimu na 23');
  pass(lastA().includes('22:00–07:00'), 'Lokalno: "noću" → prozor 22–07');
  await type('ne');
  rules.pop();
  // push
  await type('uključi obavijesti');
  const pc = cardBy('OBAVIJESTI');
  click([...pc.querySelectorAll('button')].find(x => x.textContent.includes('Uključi')));
  await waitFor(() => queue, 'queue', 6000);
  pass(subs.length === 1 && subs[0].sub.endpoint === 'https://push.example/x' && w.localStorage.getItem('jarvis_push_on') === '1', 'Obavijesti: pretplata poslana posredniku');
  pass(queue.some(x => x.id === 'rem_r1' && x.body === 'nazovi zubara' && x.at === later.getTime()) && queue.some(x => x.id === 'date_dt1_0' && x.body.startsWith('Ana — rođendan')) && queue.some(x => x.id === 'war_w1_7' && x.title.includes('Garancija')), 'Red obavijesti: podsjetnik, rođendan, garancija (7 dana prije)');
  pass(!queue.some(x => x.id === 'war_w1_30') && queue.every(x => x.at > Date.now()), 'Samo budući događaji (30 dana prije je već prošlo)');
  queue = null;
  w.eval(`void 0`);
  await type('podsjeti me da kupim kruh za 2 sata'); // goes to AI in this test → add directly instead
  w.localStorage.setItem('jarvis_reminders', JSON.stringify([]));
  await type('pošalji probnu obavijest');
  pass(lastA() === 'Poslao sam probnu obavijest.', 'Probna obavijest');
  // report
  report = { at: Date.now(), from: Date.now() - 7 * 86400000, ran: 12, failed: 1, rules: 1, timers: 2, changes: [{ text: 'dodaj sat', state: 'merged' }],
    items: [{ level: 'error', text: 'Klima — HON_EMAIL nije postavljen', fix: 'Popravi poruku o grešci klime.' }, { level: 'warn', text: 'Računalo Win7 se nije javilo 5 dana.' }] };
  await type('tjedni izvještaj');
  const rc = cardBy('TJEDNI IZVJEŠTAJ');
  pass(lastA().startsWith('Ovaj tjedan: 12 radnji po rasporedu, 1 s greškom.') && lastA().includes('Win7') && rc && rc.textContent.includes('dodaj sat') && rc.textContent.includes('⛔'), 'Tjedni izvještaj: brojke, problemi, izmjene koda');
  const fix = [...rc.querySelectorAll('button')].find(x => x.textContent.includes('Popravi'));
  pass(!!fix, 'Tipka "Popravi" za grešku');
  click(fix); await sleep(400);
  pass(/Izmjena koda još nije postavljena|Da pokrenem izmjenu koda/.test(lastA()), '"Popravi" pokreće izmjenu koda (uz potvrdu)');
  click($('settingsBtn')); await sleep(80);
  pass($('pushStatus').textContent.includes('uključene'), 'Settings → Obavijesti: uključene');
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
