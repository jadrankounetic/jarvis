// Dvije lozinke: jednostavna (popis za kupovinu i sitna brisanja) i jaka (provjerava je posrednik).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/<script src="https:\/\/accounts\.google\.com[^>]*><\/script>/, '');
const res = (obj, status = 200) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(obj ?? null)), text: async () => JSON.stringify(obj ?? null), clone() { return this; } });
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const STRONG = 'Dugacka-Lozinka-2026';

function makeJarvis(info) {
  const calls = [];
  async function fakeFetch(url, opts = {}) {
    const u = new URL(String(url));
    if (u.host !== 'p.workers.dev') throw new Error('Unexpected fetch ' + url);
    const pw = decodeURIComponent((opts.headers || {})['x-jarvis-pw'] || '');
    calls.push({ m: opts.method || 'GET', p: u.pathname + u.search, pw });
    if (u.pathname === '/jarvis/ping') return res({ success: true, result: info });
    if (u.pathname === '/jarvis/auth/check') return res(pw === STRONG ? { success: true, result: { ok: true } } : { success: false, msg: 'pogrešna jaka lozinka' });
    if (u.pathname === '/jarvis/pc' && opts.method === 'DELETE') return res(pw === STRONG ? { success: true, result: true } : { success: false, msg: 'za ovu radnju treba jaka lozinka' });
    return res({ success: true, result: {} });
  }
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.github.io/jarvis/',
    beforeParse(w) {
      const ls = { jarvis_anthropic_key: 'a', jarvis_boot_sequence: 'false', jarvis_lang: 'hr-HR',
        jarvis_tuya_id: 'tid', jarvis_tuya_secret: 'tsecret', jarvis_tuya_proxy: 'https://p.workers.dev', jarvis_proxy_info: JSON.stringify(info),
        jarvis_contacts: JSON.stringify([{ id: 'c1', name: 'Ana', phone: '+385911111111' }]),
        jarvis_shopping: JSON.stringify([{ id: 's1', text: 'kruh', done: false }]),
        jarvis_pcs: JSON.stringify([{ name: 'NUC', rd: 'none' }]) };
      for (const k in ls) w.localStorage.setItem(k, ls[k]);
      w.fetch = fakeFetch; w.HTMLMediaElement.prototype.play = () => Promise.resolve();
      w.TextEncoder = TextEncoder;
      Object.defineProperty(w, 'crypto', { value: require('crypto').webcrypto, configurable: true });
    } });
  const w = dom.window, d = w.document, $ = id => d.getElementById(id);
  const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const type = async pw => { $('pwInput').value = pw; click($('pwConfirm')); await sleep(120); };
  const open = () => $('pwModal').dataset.open === 'true';
  const list = k => JSON.parse(w.localStorage.getItem(k) || '[]');
  return { w, d, $, click, type, open, list, calls };
}

(async () => {
  console.log('--- 1. Jaka lozinka postavljena (posrednik v12) ---');
  const j = makeJarvis({ version: 12, kv: true, tuya: true, admin: true });
  await sleep(300);
  j.click(j.$('settingsBtn')); await sleep(60);
  j.click(j.$('shoppingClearAllBtn')); await sleep(40);
  pass(j.open() && /Potvrda brisanja/.test(j.$('pwTitle').textContent), 'Popis za kupovinu: i dalje jednostavna lozinka');
  await j.type('1234');
  pass(!j.open() && j.list('jarvis_shopping').length === 0 && !j.calls.some(c => c.p === '/jarvis/auth/check'), '1234 briše popis, bez pitanja posredniku');
  j.click(j.d.querySelector('#contactsList .reminder-delete') || [...j.d.querySelectorAll('.reminder-delete')].find(b => b.dataset.id === 'c1')); await sleep(40);
  pass(j.open() && /Jaka lozinka/.test(j.$('pwTitle').textContent) && j.$('pwInput').getAttribute('inputmode') === 'text', 'Brisanje kontakta: traži jaku lozinku');
  await j.type('1234');
  pass(j.open() && j.$('pwError').textContent === 'Pogrešna lozinka.' && j.list('jarvis_contacts').length === 1, 'Jednostavna lozinka tu više ne vrijedi');
  await j.type(STRONG);
  pass(!j.open() && j.list('jarvis_contacts').length === 0, 'Jaka lozinka (provjerio posrednik) → kontakt obrisan');
  pass(!JSON.stringify(Object.entries({ ...j.w.localStorage })).includes(STRONG), 'Jaka lozinka se nigdje ne sprema na uređaju');
  j.click(j.d.querySelector('.pc-del')); await sleep(40);
  await j.type(STRONG);
  const del = j.calls.find(c => c.m === 'DELETE' && c.p.startsWith('/jarvis/pc?name=NUC'));
  pass(del && del.pw === STRONG && j.list('jarvis_pcs').length === 0, 'Uklanjanje računala: lozinka ide i posredniku, koji je sam provjerava');
  j.w.close();

  console.log('--- 2. Jaka lozinka još nije postavljena ---');
  const k = makeJarvis({ version: 11, kv: true, tuya: true });
  await sleep(300);
  k.click(k.$('settingsBtn')); await sleep(60);
  k.click([...k.d.querySelectorAll('.reminder-delete')].find(b => b.dataset.id === 'c1')); await sleep(40);
  pass(k.open() && /Jaka lozinka još nije postavljena/.test(k.$('pwMessage').textContent), 'Poruka kaže da jaka lozinka nije postavljena');
  await k.type('1234');
  pass(!k.open() && k.list('jarvis_contacts').length === 0, 'Do tada vrijedi jednostavna lozinka');
  k.w.close();
  process.exit(0);
})().catch(e => { console.log('TEST ERROR: ' + e.stack); process.exit(1); });
