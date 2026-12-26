// Kamera: pitanje bez dodira (odbrojavanje) i tipka "Prevedi".
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const vision = [], chat = [], speech = [], spoken = []; let cameras = 0;
async function fakeFetch(url, o = {}) {
  if (!String(url).includes('generativelanguage')) throw new Error('Unexpected fetch ' + url);
  const body = JSON.parse(o.body);
  if (body.contents[0].parts.some(p => p.inlineData)) { vision.push(body); return res({ candidates: [{ content: { parts: [{ text: 'Odgovor ' + vision.length + '.' }] } }] }); }
  chat.push(body); return res({ candidates: [{ content: { parts: [{ text: 'Razgovor.' }] } }] });
}
class FakeSR { start() { setTimeout(() => { this.onstart && this.onstart();
  if (speech.length) { const r = [{ transcript: speech.shift() }]; r.isFinal = true; this.onresult && this.onresult({ resultIndex: 0, results: [r] }); }
  this.onend && this.onend(); }, 5); } stop() {} }
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    const ls = { jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR' };
    for (const k in ls) w.localStorage.setItem(k, ls[k]);
    w.fetch = fakeFetch; w.webkitSpeechRecognition = FakeSR;
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } };
    w.HTMLMediaElement.prototype.play = () => Promise.resolve();
    w.navigator.mediaDevices = { getUserMedia: async () => { cameras++; return { getTracks: () => [{ stop() {} }] }; } };
    w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
    w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,IMG';
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
async function waitFor(fn, l, ms = 6000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const idle = () => $('stateLabel').textContent === 'STANDBY';
const say = async t => { await waitFor(idle, 'idle'); speech.push(t); click($('micBtn')); await sleep(80); };
const q = s => d.querySelector(s);
const sys = b => b.systemInstruction.parts[0].text, asked = b => b.contents[0].parts.map(p => p.text || '').join('');

(async () => {
  await sleep(300);
  // a spoken question: the camera opens and takes the picture by itself
  await say('što je ovo');
  await waitFor(() => q('.camera-btn-capture'), 'camera');
  pass(cameras === 1 && q('.camera-btn-capture').textContent === '◉ 3' && !q('.camera-btn-translate').hidden, 'Izgovoreno "što je ovo" otvara kameru s odbrojavanjem i tipkom Prevedi');
  await sleep(1150); pass(q('.camera-btn-capture') && q('.camera-btn-capture').textContent === '◉ 2' && vision.length === 0, 'Odbrojava, još ne slika');
  await waitFor(() => vision.length === 1, 'auto capture', 4000); await waitFor(idle, 'idle');
  pass(vision.length === 1 && asked(vision[0]) === 'što je ovo' && /analyzing a photo/.test(sys(vision[0])) && spoken.slice(-1)[0] === 'Odgovor 1.', 'Sam uslika nakon 3 sekunde i odgovori na pitanje');
  // the 📷 button: no countdown; "Prevedi" translates
  click($('cameraBtn')); await waitFor(() => q('.camera-btn-capture'), 'camera 2'); await sleep(1300);
  pass(q('.camera-btn-capture').textContent === '◉ Capture' && vision.length === 1, 'Tipka 📷: bez odbrojavanja, čeka dodir');
  click(q('.camera-btn-translate')); await waitFor(() => vision.length === 2, 'translate'); await waitFor(idle, 'idle');
  pass(/translating text from a photo/.test(sys(vision[1])) && asked(vision[1]) === 'Prevedi tekst sa slike na hrvatski.' && vision[1].generationConfig.maxOutputTokens >= 900, 'Tipka Prevedi: prijevod teksta sa slike na hrvatski');
  // a spoken translation; a tap takes the picture at once and stops the countdown
  await say('prevedi ovaj jelovnik na engleski'); await waitFor(() => q('.camera-btn-capture'), 'camera 3'); await sleep(50);
  click(q('.camera-btn-capture')); await waitFor(() => vision.length === 3, 'translate 2'); await waitFor(idle, 'idle'); await sleep(3300);
  pass(vision.length === 3 && /translating/.test(sys(vision[2])) && asked(vision[2]) === 'prevedi ovaj jelovnik na engleski', '"prevedi ovaj jelovnik na engleski": prijevod, dodir slika odmah, odbrojavanje stane');
  // cancel during the countdown
  await say('što ovdje piše'); await waitFor(() => q('.camera-btn-cancel'), 'camera 4'); await sleep(50); click(q('.camera-btn-cancel')); await sleep(3300);
  pass(vision.length === 3 && !q('.camera-btn-capture') && idle(), 'Cancel za vrijeme odbrojavanja: ništa se ne slika');
  await say('Što vidiš?'); await waitFor(() => q('.camera-btn-capture'), 'camera š'); pass(!!q('.camera-btn-capture'), '"Što vidiš?" s našim slovima otvara kameru'); click(q('.camera-btn-cancel')); await sleep(100);
  // typed: an ordinary question, no camera
  const c0 = cameras, n = chat.length; $('textInput').value = 'što je ovo'; click($('textSend')); await waitFor(() => chat.length > n, 'chat'); await waitFor(idle, 'idle');
  pass(cameras === c0 && chat.length > n, 'Upisano "što je ovo" ostaje obično pitanje, bez kamere');
  $('textInput').value = 'prevedi natpis kamerom'; click($('textSend')); await waitFor(() => q('.camera-btn-capture'), 'camera 5'); await sleep(1200);
  pass(cameras === c0 + 1 && q('.camera-btn-capture').textContent === '◉ Capture', 'Upisano "prevedi natpis kamerom" otvara kameru bez odbrojavanja');
  click(q('.camera-btn-capture')); await waitFor(() => vision.length === 4, 'translate 3');
  pass(/translating/.test(sys(vision[3])), 'i prevodi');
  process.exit(0);
})();
