// Zadani AI model: bez spremljenih postavki sve ide Claudeu Opus 5.5 (automatski odabir isključen).
// Spremljeni izbor ("uključen automatski odabir") ostaje kakav je.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (obj, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(obj ?? null)), text: async () => JSON.stringify(obj ?? null), clone() { return this; } });
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeJarvis(extraStorage) {
  const A = [], G = [];
  const speechQueue = [];
  class FakeSR { start() { setTimeout(() => { this.onstart && this.onstart(); const r = [{ transcript: speechQueue.shift() }]; r.isFinal = true;
    this.onresult && this.onresult({ resultIndex: 0, results: [r] }); this.onend && this.onend(); }, 5); } stop() {} }
  async function fakeFetch(url, opts = {}) {
    url = String(url); const body = opts.body ? JSON.parse(opts.body) : null;
    if (url.includes('api.anthropic.com')) { A.push(body); return res({ content: [{ type: 'text', text: 'Claude odgovor.' }], stop_reason: 'end_turn', usage: {} }); }
    if (url.includes('generativelanguage')) { G.push(body); return res({ candidates: [{ content: { parts: [{ text: 'Gemini odgovor.' }] } }], usageMetadata: {} }); }
    throw new Error('Unexpected fetch ' + url);
  }
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
    beforeParse(w) {
      const ls = { jarvis_anthropic_key: 'a', jarvis_gemini_key: 'g', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR', ...extraStorage };
      for (const k in ls) w.localStorage.setItem(k, ls[k]);
      w.fetch = fakeFetch; w.webkitSpeechRecognition = FakeSR;
      w.HTMLMediaElement.prototype.play = () => Promise.resolve();
    } });
  const w = dom.window, d = w.document, $ = id => d.getElementById(id);
  async function waitFor(fn, label, ms = 3000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + label); return false; }
  const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const idle = () => $('stateLabel').textContent === 'STANDBY';
  const say = async t => { await waitFor(idle, 'idle'); speechQueue.push(t); click($('micBtn')); await sleep(60); await waitFor(idle, 'after ' + t); await sleep(30); };
  return { w, $, click, say, A, G };
}

(async () => {
  await sleep(100);
  console.log('--- 1. Novi korisnik: sve ide Claudeu Opus 5.5 ---');
  const j1 = makeJarvis({});
  await sleep(300);
  j1.click(j1.$('settingsBtn')); await sleep(30);
  pass(j1.$('autoRoutingToggle').checked === false, 'Automatski odabir po zadanom isključen');
  pass(j1.$('forcedProviderSelect').value === 'anthropic' && j1.$('anthropicModel').value === 'claude-opus-5-5', 'Zadano: Anthropic Claude, model Opus 5.5');
  j1.click(j1.$('closeSettings')); await sleep(30);
  await j1.say('koliko je sati u Tokiju');
  pass(j1.A.length >= 1 && j1.G.length === 0, 'Kratko pitanje ide Claudeu, ne Geminiju');
  pass(j1.A[0] && j1.A[0].model === 'claude-opus-5-5', 'Korišten model claude-opus-5-5');
  j1.w.close();

  console.log('--- 2. Spremljen "automatski odabir uključen" ostaje ---');
  const j2 = makeJarvis({ jarvis_auto_routing: 'true' });
  await sleep(300);
  j2.click(j2.$('settingsBtn')); await sleep(30);
  pass(j2.$('autoRoutingToggle').checked === true, 'Spremljena postavka poštovana');
  j2.click(j2.$('closeSettings')); await sleep(30);
  await j2.say('koliko je sati u Tokiju');
  pass(j2.G.length >= 1 && j2.A.length === 0, 'S automatskim odabirom kratko pitanje i dalje ide Geminiju');
  j2.w.close();
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
