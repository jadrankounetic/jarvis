// v14.0: vlastite naredbe (razina 1) i izmjena vlastitog koda preko GitHuba (razina 2).
const { JSDOM } = require('jsdom');
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const nodeCrypto = require('crypto');
const events = []; let aiCalls = 0;
const proxyLog = []; let status = null;
const res = (o) => ({ ok: true, status: 200, json: async () => o, text: async () => JSON.stringify(o), clone() { return this; } });
async function fakeFetch(url, opts = {}) {
  url = String(url);
  if (url.startsWith('https://proxy.example/jarvis/')) {
    const u = new URL(url), body = opts.body ? JSON.parse(opts.body) : null;
    proxyLog.push({ method: opts.method, path: u.pathname + u.search, body, signed: !!(opts.headers && opts.headers['x-jarvis-sign']) });
    const p = u.pathname;
    if (p === '/jarvis/code/request') { status = { id: 'abc123', text: body.text, at: Date.now(), state: 'queued' }; return res({ success: true, result: status }); }
    if (p === '/jarvis/code/status') return res({ success: true, result: status });
    if (p === '/jarvis/code/approve') { status = { ...status, state: 'merged' }; return res({ success: true, result: status }); }
    if (p === '/jarvis/code/rollback') { status = { ...status, state: 'rolled_back' }; return res({ success: true, result: status }); }
    if (p === '/jarvis/code/reject') { status = { ...status, state: 'rejected' }; return res({ success: true, result: status }); }
    return res({ success: false, msg: 'nepoznato' });
  }
  if (!url.includes('generativelanguage')) return res({ success: false, msg: 'nije u testu' });
  aiCalls++;
  return res({ candidates: [{ content: { parts: [{ text: 'U redu.' }] } }] });
}
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
  beforeParse(w) {
    w.localStorage.setItem('jarvis_gemini_key', 'g'); w.localStorage.setItem('jarvis_boot_sequence', 'false'); w.localStorage.setItem('jarvis_lang', 'hr-HR'); w.localStorage.setItem('jarvis_text_open', 'true');
    w.localStorage.setItem('jarvis_tuya_id', 'tid'); w.localStorage.setItem('jarvis_tuya_secret', 'tsecret'); w.localStorage.setItem('jarvis_tuya_proxy', 'https://proxy.example');
    Object.defineProperty(w, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
    w.TextEncoder = TextEncoder;
    w.fetch = fakeFetch;
    w.open = () => null;
    w.SpeechSynthesisUtterance = function (t) { this.text = t; };
    w.speechSynthesis = { getVoices: () => [], cancel() {}, speak(u) { events.push(u.text); setTimeout(() => u.onend && u.onend(), 5); } };
  } });
const w = dom.window, d = w.document, $ = id => d.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, l, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await sleep(20); } console.log('TIMEOUT: ' + l); return false; }
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const type = async (t, ms = 250) => { $('textInput').value = t; click($('textSend')); await sleep(ms); };
const lastA = () => { const m = [...d.querySelectorAll('.msg-assistant .msg-text')]; return m.length ? m[m.length - 1].textContent : ''; };
const cardOf = (title) => [...d.querySelectorAll('.card-util')].filter(c => c.querySelector('.card-header').textContent.includes(title)).pop();
const cmds = () => JSON.parse(w.localStorage.getItem('jarvis_custom_cmds') || '[]');
const shop = () => JSON.parse(w.localStorage.getItem('jarvis_shopping') || '[]').map(i => i.text);
const password = async (pw = '1234') => { await waitFor(() => $('pwModal').dataset.open === 'true', 'pw'); $('pwInput').value = pw; click($('pwConfirm')); await sleep(150); };
(async () => {
  await sleep(300);
  // ---------- Razina 1 ----------
  await type('kad kažem laku noć, dodaj mlijeko na popis, reci Laku noć gospodine i dodaj kruh na popis');
  const nc = cardOf('NOVA NAREDBA');
  pass(nc && nc.textContent.includes('"laku noć"') && nc.textContent.includes('1.dodaj mlijeko na popis') && nc.textContent.includes('2.reci Laku noć gospodine') && nc.textContent.includes('3.dodaj kruh na popis'),
    'Učenje: kartica s okidačem i tri numerirana koraka ("i" ispred glagola dijeli korake)');
  pass(lastA().includes('Spremiti naredbu "laku noć" s 3 koraka?') && cmds().length === 0 && aiCalls === 0, 'Pita prije spremanja; ništa nije spremljeno; bez AI modela');
  await type('da');
  pass(cmds().length === 1 && cmds()[0].trigger === 'laku noć' && cmds()[0].steps.length === 3 && lastA().includes('Zapamtio sam'), '"da" sprema naredbu');
  await type('Laku noć!', 100);
  await waitFor(() => shop().includes('kruh'), 'steps run', 8000);
  await sleep(200);
  pass(shop().join('|') === 'mlijeko|kruh', 'Izgovoreni okidač (veliko slovo, uskličnik) izvršava korake redom — oba proizvoda na popisu');
  pass([...d.querySelectorAll('.msg-assistant .msg-text')].some(m => m.textContent === 'Laku noć gospodine'), 'Korak "reci …" Jarvis kaže');
  pass(aiCalls === 0, 'Koraci koje Jarvis zna lokalno ne idu AI modelu');

  await type('kad kažem kino: upali lampice i ventilator, pa reci uživaj');
  await type('da');
  const kino = cmds().find(c => c.trigger === 'kino');
  pass(kino && kino.steps.join('|') === 'upali lampice i ventilator|reci uživaj', '"upali lampice i ventilator" ostaje jedan korak; "pa" dijeli');
  await type('nauči naredbu dobro jutro: reci Dobro jutro');
  await type('ne');
  pass(!cmds().some(c => c.trigger === 'dobro jutro') && lastA() === 'U redu, ništa nisam spremio.', '"nauči naredbu X: …" pa "ne" — ništa se ne sprema');
  await type('kad kažem laku noć, reci Spavaj');
  pass(cardOf('ZAMJENA NAREDBE') && lastA().startsWith('Zamijeniti postojeću naredbu'), 'Isti okidač: pita za zamjenu');
  await type('ne');
  pass(cmds().find(c => c.trigger === 'laku noć').steps.length === 3, '"ne" ostavlja staru naredbu');

  await type('pokaži moje naredbe');
  pass(lastA().includes('2 vlastite naredbe') && lastA().includes('laku noć') && lastA().includes('kino'), '"pokaži moje naredbe" nabroji naredbe');
  click($('settingsBtn')); await sleep(60);
  pass($('customCmdsList').textContent.includes('"laku noć"') && $('customCmdsList').textContent.includes('1. dodaj mlijeko na popis'), 'Settings → Vlastite naredbe prikazuje naredbe i korake');
  click($('closeSettings') || $('saveSettings')); await sleep(60);

  await type('kad kažem nadogradnja, promijeni svoj kod: dodaj sat na ekran');
  pass(lastA().includes('ne može biti dio vlastite naredbe') && !cmds().some(c => c.trigger === 'nadogradnja') && !proxyLog.some(x => x.path.startsWith('/jarvis/code')), 'Izmjena koda ne može biti korak vlastite naredbe');
  await type('kad kažem čisto, obriši popis za kupnju');
  pass(lastA().includes('ne može biti dio vlastite naredbe') && !cmds().some(c => c.trigger === 'čisto'), 'Brisanje ne može biti korak vlastite naredbe');

  await type('obriši naredbu kino', 50);
  await password('0000');
  pass($('pwError').textContent === 'Pogrešna lozinka.' && cmds().length === 2, 'Brisanje naredbe traži lozinku (pogrešna ne briše)');
  $('pwInput').value = '1234'; click($('pwConfirm')); await sleep(200);
  pass(cmds().length === 1 && lastA() === 'Naredba "kino" je obrisana.', 'Točna lozinka briše naredbu');

  // ---------- Razina 2 ----------
  await type('promijeni svoj kod: dodaj šalu dana u jutarnji pozdrav');
  pass(lastA().includes('Izmjena koda još nije postavljena') && !proxyLog.some(x => x.path.startsWith('/jarvis/code')), 'Bez posrednika v6 s GitHub tajnama: objašnjenje, ništa se ne šalje');
  w.localStorage.setItem('jarvis_proxy_info', JSON.stringify({ version: 6, kv: true, tuya: true, code: true }));
  await type('promijeni svoj kod: dodaj šalu dana u jutarnji pozdrav');
  pass(cardOf('NOVA IZMJENA KODA') && lastA().includes('Da pokrenem izmjenu koda?') && !proxyLog.some(x => x.path.startsWith('/jarvis/code')), 'Zahtjev: kartica i pitanje; ništa se ne pokreće prije "da"');
  await type('da', 300);
  pass($('pwModal').dataset.open === 'true' && !proxyLog.some(x => x.path === '/jarvis/code/request'), '"da" najprije traži lozinku; zahtjev još nije poslan');
  await password(); await sleep(300);
  const req = proxyLog.find(x => x.path === '/jarvis/code/request');
  pass(req && req.signed && req.method === 'POST' && req.body.text === 'dodaj šalu dana u jutarnji pozdrav', 'Nakon lozinke šalje potpisan zahtjev posredniku s točnim tekstom');
  pass(cardOf('IZMJENA KODA') && cardOf('IZMJENA KODA').textContent.includes('čeka GitHub') && lastA().includes('Pokrenuo sam izmjenu'), 'Kartica stanja: čeka GitHub');
  pass(aiCalls === 0, 'Izmjena koda nikad ne prolazi kroz AI model u Jarvisu');

  status = { ...status, state: 'ready', number: 7, url: 'https://github.example/pr/7', summary: 'Dodana šala dana.\nReci: dobro jutro.', files: [{ f: 'index.html', a: 12, d: 1 }, { f: 'tests/sala.test.js', a: 30, d: 0 }] };
  await type('stanje izmjene koda', 400);
  const rc = cardOf('IZMJENA KODA');
  pass(rc && rc.textContent.includes('spremna — čeka tvoje odobrenje') && rc.textContent.includes('tests/sala.test.js') && rc.textContent.includes('+12 / −1') && rc.textContent.includes('Dodana šala dana.'), 'Spremna izmjena: opis i popis promijenjenih datoteka');
  const approve = [...rc.querySelectorAll('button')].find(b => b.textContent.includes('Odobri'));
  pass(!!approve, 'Tipka "Odobri (lozinka)"');
  click(approve); await password('0000');
  pass(!proxyLog.some(x => x.path === '/jarvis/code/approve'), 'Pogrešna lozinka ne odobrava');
  $('pwInput').value = '1234'; click($('pwConfirm')); await sleep(300);
  const ap = proxyLog.find(x => x.path === '/jarvis/code/approve');
  pass(ap && ap.body.id === 'abc123' && lastA().includes('Izmjena je odobrena'), 'Lozinka 1234 odobrava izmjenu');
  pass(JSON.parse(w.localStorage.getItem('jarvis_code_jobs'))[0].state === 'merged', 'Stanje izmjene zapamćeno na uređaju');

  // spoken, without a colon (v15.5)
  let nReq = proxyLog.filter(x => x.path === '/jarvis/code/request').length;
  await type('promijeni svoj kod vezano za prikaz temperature u kući');
  const sc = cardOf('NOVA IZMJENA KODA');
  pass(sc && sc.textContent.includes('vezano za prikaz temperature u kući') && lastA().includes('Da pokrenem izmjenu koda?') && aiCalls === 0, 'Izgovoreno bez dvotočke: "promijeni svoj kod vezano za …" → zahtjev (bez AI-ja)');
  await type('ne');
  await type('Promijeni svoj kod.');
  pass(lastA() === 'Što da promijenim? Opiši promjenu.' && aiCalls === 0, 'Samo "promijeni svoj kod": Jarvis pita što');
  await type('dodaj prikaz temperature u kući na početni ekran');
  pass(cardOf('NOVA IZMJENA KODA').textContent.includes('dodaj prikaz temperature u kući na početni ekran') && lastA().includes('Da pokrenem izmjenu koda?'), 'Sljedeća rečenica je zahtjev');
  await type('ne');
  await type('nadogradi se tako da pozdraviš na engleskom');
  pass(cardOf('NOVA IZMJENA KODA').textContent.includes('pozdraviš na engleskom'), '"nadogradi se tako da …"');
  await type('ne');
  pass(proxyLog.filter(x => x.path === '/jarvis/code/request').length === nReq, 'Bez "da" ništa nije pokrenuto');
  await type('vrati prethodnu verziju', 50);
  await password();
  await sleep(200);
  pass(proxyLog.some(x => x.path === '/jarvis/code/rollback' && x.body.id === 'abc123') && lastA().includes('Vraćeno je stanje'), '"vrati prethodnu verziju" (lozinka) vraća odobrenu izmjenu');
  click($('settingsBtn')); await sleep(60);
  pass($('codeJobsList').textContent.includes('dodaj šalu dana') && $('codeJobsList').textContent.includes('vraćena'), 'Settings → Izmjena koda prikazuje povijest');
  pass($('codeStatus').textContent.includes('spreman'), 'Settings prikazuje je li posrednik spreman');
  pass(d.querySelector('a[href="rollback.html"]'), 'Poveznica na rollback.html (radi i kad se Jarvis ne otvara)');
  pass($('versionLabel').textContent === 'Verzija 15.25', 'Verzija 15.25');

  const rb = fs.readFileSync(path.join(__dirname, '..', 'rollback.html'), 'utf8');
  pass(rb.includes("'/jarvis/code/list'") && rb.includes("'/jarvis/code/rollback'") && rb.includes('jarvis_tuya_secret') && !/index\.html|<script src/.test(rb), 'rollback.html je samostalna (ne učitava Jarvisa)');
  const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'jarvis-izmjena.yml'), 'utf8');
  pass(wf.includes('workflow_dispatch') && wf.includes("run-name: Jarvis izmjena ${{ inputs.id }}") && wf.includes('ZAHTJEV: ${{ inputs.zahtjev }}') && !/run:.*\$\{\{ inputs\.zahtjev/.test(wf),
    'Workflow: zahtjev ide kroz varijablu okruženja (ne umeće se u naredbu)');
  pass(/\^\(index\\\.html\|tests\/\[A-Za-z0-9_-\]\+\\\.test\\\.m\?js\)\$/.test(wf) && (wf.match(/node tests\/run-all\.js/g) || []).length === 2 && wf.includes('gh pr create'), 'Workflow: samo index.html i testovi, testovi prije i poslije, pull request za odobrenje');
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
