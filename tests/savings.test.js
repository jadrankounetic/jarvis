// v15.4: štednja API kredita — sitnice bez AI-ja, lokalni podsjetnici, kraći kontekst, jeftin model za prijevod, pamćenje fraza glasa.
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; }, blob: async () => ({ size: 3 }) });
const A = [], E = [];
const long = 'x'.repeat(5000);
const hist = [];
hist.push({ role: 'user', content: 'Sažmi ovo: ' + long });
hist.push({ role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'web_search', input: { query: 'a' } }] });
hist.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: long }] });
hist.push({ role: 'assistant', content: [{ type: 'text', text: 'Sažetak.' }] });
for (let i = 0; i < 14; i++) { hist.push({ role: 'user', content: 'pitanje ' + i }); hist.push({ role: 'assistant', content: [{ type: 'text', text: 'odgovor ' + i }] }); }
const store = new Map();
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    for (const [k, v] of Object.entries({ jarvis_anthropic_key: 'k', jarvis_anthropic_model: 'claude-opus-5-5', jarvis_forced_provider: 'anthropic', jarvis_auto_routing: 'false', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR',
      jarvis_text_open: 'true', jarvis_text_speak: 'true', jarvis_eleven_key: 'el', jarvis_history: JSON.stringify(hist), jarvis_last_turn_at: String(Date.now()) })) w.localStorage.setItem(k, v);
    w.fetch = async (url, opts = {}) => {
      url = String(url);
      if (url.includes('api.anthropic.com')) { const b = JSON.parse(opts.body); A.push(b); return res({ content: [{ type: 'text', text: (b.system + '').includes('royal court') || JSON.stringify(b.system).includes('royal court') ? 'Your Majesty.' : 'Odgovor modela.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }); }
      if (url.includes('api.elevenlabs.io')) { E.push(JSON.parse(opts.body)); return res({}); }
      throw new Error('Unexpected fetch ' + url);
    };
    w.caches = { open: async () => ({ match: async k => store.has(k) ? { blob: async () => store.get(k) } : undefined, put: async (k, r) => { store.set(k, { size: 3 }); }, keys: async () => [...store.keys()], delete: async k => store.delete(k) }) };
    w.Response = function (b) { this.b = b; };
    w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
    w.Audio = function () { setTimeout(() => this.onended && this.onended(), 5); }; w.Audio.prototype.play = async function () {}; w.Audio.prototype.pause = function () {};
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(x) { setTimeout(() => x.onend && x.onend(), 5); } };
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 5000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const type = async (t) => { const n = d.querySelectorAll('.msg-assistant').length; $('textInput').value = t; click($('textSend')); await waitFor(() => d.querySelectorAll('.msg-assistant').length > n, t, 6000); await sleep(250); };
const rems = () => JSON.parse(w.localStorage.getItem('jarvis_reminders') || '[]');
(async () => {
  await sleep(300);
  // 1. small talk without AI
  await type('Hvala, Jarvis!');
  pass(lastA() === 'Nema na čemu.' && A.length === 0, '"hvala" bez AI-ja');
  await type('koliko je sati?');
  pass(/^Sada je \d+ (i \d+|sati)\.$/.test(lastA()) && A.length === 0, '"koliko je sati" bez AI-ja');
  await type('koji je danas datum');
  pass(lastA().startsWith('Danas je ') && A.length === 0, '"koji je danas datum" bez AI-ja');
  // 2. voice cache: the same short phrase is paid once
  const e0 = E.length;
  await type('hvala'); await type('hvala');
  pass(E.length === e0 && E.filter(x => x.text === 'Nema na čemu.').length === 1, 'Ponovljena kratka fraza: ElevenLabs se zove samo prvi put');
  pass(E[0].model_id === 'eleven_multilingual_v2', 'Zadani model glasa nepromijenjen');
  // 3. reminders
  await type('Podsjeti me za 20 minuta da izvadim pizzu iz pećnice.');
  let r = rems()[0];
  pass(r && r.message === 'Podsjetnik: da izvadim pizzu iz pećnice.' && Math.abs(r.fireAt - Date.now() - 20 * 60000) < 5000 && A.length === 0 && lastA().startsWith('Podsjetit ću te za 20 minuta'), 'Podsjetnik "za 20 minuta" lokalno, s kvačicama');
  await type('podsjeti me sutra u 9 na zubara');
  r = rems()[1]; const tm = new Date(Date.now() + 86400000);
  pass(r && r.message === 'Podsjetnik: zubara.' && new Date(r.fireAt).getDate() === tm.getDate() && new Date(r.fireAt).getHours() === 9 && A.length === 0, 'Podsjetnik "sutra u 9" lokalno');
  await type('podsjeti me svaki dan u 8 da popijem tabletu');
  pass(A.length === 1 && rems().length === 2, 'Ponavljajući podsjetnik ide AI-ju (kao prije)');
  // 4. context diet
  const m1 = A[0].messages;
  const tr = m1.flatMap(m => Array.isArray(m.content) ? m.content : []).find(b => b.type === 'tool_result');
  pass(m1.length <= 24, 'Kontekst: najviše 24 poruke');
  pass(!JSON.stringify(m1).includes('x'.repeat(1300)) && (!tr || tr.content.length < 600), 'Stari dugi rezultati alata i tekstovi su skraćeni');
  w.localStorage.setItem('jarvis_last_turn_at', String(Date.now() - 2 * 3600000));
  await type('podsjeti me da kupim kruh');
  const m2 = A[A.length - 1].messages;
  pass(m2.length <= 7 && m2[0].role === 'user' && m2[m2.length - 1].content.includes('kupim kruh'), `Nakon duge stanke šalje se samo kraj razgovora (${m2.length} poruka umjesto 24)`);
  await type('a sad nešto drugo');
  pass(A[A.length - 1].messages.length > m2.length, 'U nastavku razgovora kontekst opet raste normalno');
  // 5. one-off jobs on the cheapest Claude model
  await type('prevedi na dvorski: idem spavati');
  const c = A[A.length - 1];
  pass(c.model === 'claude-haiku-5-5' && !c.tools && lastA() === 'Your Majesty.', 'Dvorski prijevod: Haiku 5.5 bez alata, iako je glavni model Opus');
  pass(A[0].model === 'claude-opus-5-5', 'Razgovor i dalje na odabranom modelu');
  click($('settingsBtn')); await sleep(60);
  pass($('elevenModelSelect').value === 'v2' && $('usageStatsTable').textContent.includes('ušteđeno'), 'Settings: izbor modela glasa; statistika pokazuje ušteđene znakove');
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
