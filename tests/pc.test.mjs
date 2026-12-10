// Računala: posrednik (/jarvis/pc/*, /agent/*) + program Jarvis PC (pc/jarvis-pc.js), stvarni HTTP na localhostu.
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash, createHmac } from 'node:crypto';
import http from 'node:http';
const here = dirname(fileURLToPath(import.meta.url));
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const ORIGIN = 'https://example.github.io';
// --- worker with an in-memory KV (incl. metadata, binary values) ---
const src = readFileSync(join(here, '..', 'proxy', 'jarvis-posrednik.js'), 'utf8').replace('https://<korisnik>.github.io', ORIGIN);
const wdir = mkdtempSync(join(tmpdir(), 'pcw-')); writeFileSync(join(wdir, 'w.mjs'), src);
const { default: worker } = await import(pathToFileURL(join(wdir, 'w.mjs')).href);
const kv = new Map(); let writes = 0;
const env = { TUYA_ID: 'tid', TUYA_SECRET: 'tsecret', JARVIS_KV: {
  get: async (k) => (kv.has(k) ? (typeof kv.get(k).v === 'string' ? kv.get(k).v : null) : null),
  getWithMetadata: async (k) => (kv.has(k) ? { value: kv.get(k).v, metadata: kv.get(k).m || null } : { value: null, metadata: null }),
  put: async (k, v, o) => { writes++; kv.set(k, { v: typeof v === 'string' ? v : (v.buffer ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v), m: o && o.metadata }); },
  delete: async (k) => { kv.delete(k); },
} };
const server = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const r = await worker.fetch(new Request('http://x' + req.url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PROXY = `http://127.0.0.1:${server.address().port}`;
// --- Jarvis-side signed calls ---
async function jarvis(method, path, body, extraHeaders) {
  const t = String(Date.now());
  const buf = body == null ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const sign = createHmac('sha256', 'tsecret').update([t, method, path, createHash('sha256').update(buf).digest('hex')].join('\n')).digest('hex').toUpperCase();
  const r = await fetch(PROXY + path, { method, headers: { Origin: ORIGIN, 'x-jarvis-t': t, 'x-jarvis-sign': sign, ...(extraHeaders || {}) }, body: buf.length ? buf : undefined });
  return r;
}
const jj = async (...a) => (await jarvis(...a)).json();
// --- the PC program in a temp "home" ---
const home = mkdtempSync(join(tmpdir(), 'pchome-'));
for (const d of ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos']) mkdirSync(join(home, d));
mkdirSync(join(home, 'Documents', 'Računi'));
writeFileSync(join(home, 'Documents', 'Računi', 'Račun struja studeni.pdf'), '%PDF-1.4 struja');
writeFileSync(join(home, 'Documents', 'popis.txt'), 'mlijeko, kruh');
writeFileSync(join(home, 'Pictures', 'more.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
writeFileSync(join(home, 'Music', 'pjesma.mp3'), 'ID3');
writeFileSync(join(home, 'tajno.txt'), 'nije za mobitel');
writeFileSync(join(home, 'Videos', 'Avatar.2009.1080p.mkv'), 'v'); writeFileSync(join(home, 'Downloads', 'Ljeto na moru.mp4'), 'v'); writeFileSync(join(home, 'Videos', 'avatar-opis.txt'), 't');
process.env.HOME = home; process.env.USERPROFILE = home;
const adir = mkdtempSync(join(tmpdir(), 'pcagent-'));
copyFileSync(join(here, '..', 'pc', 'jarvis-pc.js'), join(adir, 'jarvis-pc.js'));
const agent = createRequire(import.meta.url)(join(adir, 'jarvis-pc.js'));
const spawned = [], scripts = [];
agent._set({ win: true,
  exec: async (file, args) => { spawned.push([file, ...(args || [])]); },
  execOut: async (file, args) => { if (file === 'cscript.exe') scripts.push(readFileSync(args[args.length - 1], 'utf8')); return ''; } });

// 1. pairing
let r = await jj('POST', '/jarvis/pc/pair', { name: 'Staro' });
pass(r.success && /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(r.result.code), 'Jarvis: "Dodaj računalo" daje kod oblika XXXX-XXXX');
const cfg = { proxy: PROXY };
let err = null; try { await agent.claim(cfg, 'AAAA-BBBB'); } catch (e) { err = e; }
pass(err && /istekao/.test(err.message), 'Krivi kod: odbijen');
await agent.claim(cfg, r.result.code.toLowerCase());
pass(cfg.name === 'Staro' && /^[0-9a-f]{64}$/.test(cfg.key) && existsSync(join(adir, 'jarvis-pc.json')), 'Program na računalu: kod prihvaćen (i malim slovima), ključ spremljen u jarvis-pc.json');
err = null; try { await agent.claim({ proxy: PROXY }, r.result.code); } catch (e) { err = e; }
pass(err, 'Isti kod ne vrijedi drugi put');
pass(JSON.stringify((await jj('GET', '/jarvis/pc/list')).result) === '["Staro"]', 'Popis računala: Staro');

// helper: command → agent tick → result
async function cmd(type, args) {
  const c = await jj('POST', '/jarvis/pc/cmd', { pc: 'Staro', type, args });
  if (!c.success) return { ok: false, error: c.msg };
  await agent.tick(cfg);
  const res = (await jj('GET', '/jarvis/pc/result?id=' + c.result.id)).result;
  return res;
}
// 2. status
let s = await cmd('status');
pass(s.done && s.ok && s.data.cpu >= 0 && s.data.memTotal > 0 && s.data.agent === 4, 'Stanje: procesor, memorija, verzija programa');
// 3. power / media / open
s = await cmd('power', { action: 'shutdown' });
pass(s.ok && JSON.stringify(spawned.pop()).includes('"shutdown.exe","/s","/t","30"'), 'Ugasi: shutdown /s /t 30 (30 s upozorenja)');
s = await cmd('power', { action: 'cancel' });
pass(s.ok && JSON.stringify(spawned.pop()) === '["shutdown.exe","/a"]', 'Otkaži gašenje: shutdown /a');
s = await cmd('power', { action: 'lock' });
pass(s.ok && spawned.pop()[1] === 'user32.dll,LockWorkStation', 'Zaključaj');
s = await cmd('power', { action: 'format' });
pass(!s.ok, 'Nepoznata radnja odbijena');
s = await cmd('media', { action: 'up', steps: 5 });
pass(s.ok && /For i = 1 To 5/.test(scripts.pop()) , 'Pojačaj: 5 koraka tipke za glasnoću');
s = await cmd('media', { action: 'play' });
pass(s.ok && /ChrW\(179\)/.test(scripts.pop()), 'Play/pauza');
s = await cmd('open', { target: 'notepad' });
pass(s.ok && spawned.pop()[0] === 'notepad.exe', 'Otvori notepad');
s = await cmd('open', { target: 'https://www.youtube.com' });
pass(s.ok && JSON.stringify(spawned.pop()) === '["explorer.exe","https://www.youtube.com"]', 'Otvori adresu u pregledniku');
s = await cmd('open', { target: 'dokumenti' });
pass(s.ok && spawned.pop()[1] === join(home, 'Documents'), 'Otvori mapu Dokumenti');
s = await cmd('open', { target: 'cmd.exe /c del' });
pass(!s.ok && spawned.length === 0, 'Proizvoljna naredba se ne izvršava');
s = await cmd('music');
pass(s.ok && s.data.tracks === 1 && /jarvis-glazba\.m3u$/.test(spawned.pop()[1]), 'Pusti glazbu: popis pjesama iz mape Glazba');
// 3b. video
const ytPages = [];
agent._set({ webGet: async (url) => { ytPages.push(url); return url.includes('nema') ? '<html>consent</html>'
  : '..."videoRenderer":{"videoId":"dQw4w9WgXcQ","thumbnail":{},"title":{"runs":[{"text":"Sarma \\u2014 recept"}]}...' ; } });
s = await cmd('video', { what: 'avatar' });
let sp = spawned.pop();
pass(s.ok && s.data.kind === 'file' && s.data.playing === 'Avatar.2009.1080p.mkv' && s.data.player === 'default' && sp[0] === 'explorer.exe' && sp[1].endsWith('Avatar.2009.1080p.mkv'), 'Video s računala: "avatar" nađe Avatar.2009.1080p.mkv (ne .txt) i pusti ga zadanim programom');
s = await cmd('video', { what: 'avatar', player: 'vlc' });
pass(!s.ok && /nije instaliran player "vlc"/.test(s.error) && !spawned.length, 'Odabrani player koji nije instaliran: jasna greška');
s = await cmd('video', { what: 'avatar', player: 'mojplayer' });
pass(!s.ok && /mojplayer/.test(s.error), 'Nepoznati player: greška');
s = await cmd('video', { what: 'ljeto more' });
pass(s.ok && s.data.playing === 'Ljeto na moru.mp4' && spawned.pop()[1].endsWith('Ljeto na moru.mp4'), 'Video iz Preuzimanja po riječima');
s = await cmd('video', { what: 'titanik' });
pass(!s.ok && /ne nalazim video "titanik"/.test(s.error) && !spawned.length, 'Nepostojeći video: jasna greška');
s = await cmd('video', { youtube: true, what: 'recept za sarmu' });
sp = spawned.pop();
pass(s.ok && s.data.kind === 'youtube' && s.data.playing === 'Sarma — recept' && sp[1] === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' && ytPages[0].includes('search_query=recept%20za%20sarmu'), 'YouTube: prvi rezultat pretrage se pušta');
s = await cmd('video', { youtube: true, what: 'nema rezultata' });
pass(s.ok && s.data.kind === 'youtube_results' && spawned.pop()[1].startsWith('https://www.youtube.com/results?search_query='), 'YouTube bez prepoznatog rezultata: otvori stranicu rezultata');
s = await cmd('video', { url: 'https://youtu.be/abc' });
pass(s.ok && JSON.stringify(spawned.pop()) === '["explorer.exe","https://youtu.be/abc"]', 'Poveznica s mobitela se otvara');
s = await cmd('video', { url: 'file:///C:/Windows/system32/cmd.exe' });
pass(!s.ok && !spawned.length, 'Samo http(s) poveznice');
await new Promise(r => setTimeout(r, 50)); scripts.length = 0;
// 3c. exact volume
let psScripts = [], vol = 37;
agent._set({ execOut: async (file, args) => {
  if (file === 'cscript.exe') { scripts.push(readFileSync(args[args.length - 1], 'utf8')); return ''; }
  if (file === 'powershell.exe') { const sc = Buffer.from(args[args.length - 1], 'base64').toString('utf16le'); psScripts.push(sc); const m = /\[JarvisAudio\]::Set\((\d+)\)/.exec(sc); if (m) vol = +m[1]; return 'VOL=' + vol + ';MUTE=False\r\n'; }
  return ''; } });
s = await cmd('media', { action: 'set', level: 95 });
pass(s.ok && s.data.level === 95 && s.data.muted === false && /SetMasterVolumeLevelScalar/.test(psScripts[0]) && /\[JarvisAudio\]::Set\(95\)/.test(psScripts[0]), 'Glasnoća 95 %: Core Audio, vraća stvarnu razinu');
s = await cmd('media', { action: 'set', level: 140 });
pass(s.ok && s.data.level === 100, 'Glasnoća iznad 100 se ograniči na 100');
s = await cmd('media', { action: 'get' });
pass(s.ok && s.data.level === 100 && !/::Set\(/.test(psScripts[psScripts.length - 1]), 'Čitanje glasnoće ne mijenja ništa');
s = await cmd('media', { action: 'set', level: 'puno' });
pass(!s.ok && /broj od 0 do 100/.test(s.error), 'Glasnoća mora biti broj');
agent._set({ execOut: async () => '' });
s = await cmd('media', { action: 'get' });
pass(!s.ok && /nema zvučnog uređaja/.test(s.error), 'Bez zvučnog uređaja: jasna greška');
agent._set({ execOut: async (file, args) => { if (file === 'cscript.exe') scripts.push(readFileSync(args[args.length - 1], 'utf8')); return ''; } });
// 4. files: PC → phone
s = await cmd('list');
pass(s.ok && s.data.roots && s.data.items.map(i => i.name).join(',') === 'radna površina,dokumenti,preuzimanja,slike,glazba,videozapisi', 'Mape: samo osobne mape korisnika');
s = await cmd('list', { folder: 'dokumenti' });
pass(s.ok && s.data.items[0].name === 'Računi' && s.data.items[0].dir && s.data.items.some(i => i.name === 'popis.txt'), 'Sadržaj Dokumenata (mape prve)');
s = await cmd('list', { folder: home });
pass(!s.ok, 'Korisnička mapa iznad dopuštenih: odbijeno');
s = await cmd('find', { name: 'racun struja' });
pass(s.ok && s.data.items.length === 1 && s.data.items[0].name === 'Račun struja studeni.pdf', 'Traži "racun struja" (bez kvačica) → nađe "Račun struja studeni.pdf"');
s = await cmd('send_file', { path: s.data.items[0].path });
pass(s.ok && s.data.type === 'application/pdf', 'Pošalji datoteku na mobitel');
let fr = await jarvis('GET', '/jarvis/pc/file?id=' + s.data.fileId);
pass(fr.status === 200 && (await fr.text()) === '%PDF-1.4 struja' && decodeURIComponent(fr.headers.get('x-file-name')) === 'Račun struja studeni.pdf', 'Mobitel preuzme točan sadržaj i ime');
s = await cmd('send_file', { path: join(home, 'tajno.txt') });
pass(!s.ok && /dopuštenim/.test(s.error), 'Datoteka izvan dopuštenih mapa: odbijeno');
s = await cmd('send_file', { path: join(home, 'Documents', '..', 'tajno.txt') });
pass(!s.ok, 'Trik s ".." ne prolazi');
// 5. phone → PC
r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Staro&open=0', Buffer.from('slika s mobitela'), { 'x-file-name': encodeURIComponent('Slika 1.jpg'), 'x-file-type': 'image/jpeg', 'Content-Type': 'application/octet-stream' })).json();
pass(r.success && r.result.cmdId, 'Mobitel šalje datoteku (binarno, potpisano)');
await agent.tick(cfg);
s = (await jj('GET', '/jarvis/pc/result?id=' + r.result.cmdId)).result;
pass(s.ok && s.data.path === join(home, 'Downloads', 'Jarvis', 'Slika 1.jpg') && readFileSync(s.data.path, 'utf8') === 'slika s mobitela', 'Spremljeno u Preuzimanja\\Jarvis');
r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Staro', Buffer.from('druga'), { 'x-file-name': encodeURIComponent('Slika 1.jpg') })).json();
await agent.tick(cfg);
s = (await jj('GET', '/jarvis/pc/result?id=' + r.result.cmdId)).result;
pass(s.data.path.endsWith('Slika 1 (1).jpg'), 'Isto ime: ne prepisuje, dodaje (1)');
// 6. security & housekeeping
const bad = await fetch(PROXY + '/agent/poll?since=0', { headers: { 'x-pc-name': 'Staro', 'x-pc-t': String(Date.now()), 'x-pc-sign': 'X' } });
pass(bad.status === 401, 'Program s krivim ključem: 401');
const nocors = await fetch(PROXY + '/jarvis/pc/list');
pass(nocors.status === 403, '/jarvis/* bez Jarvisove stranice: Forbidden');
r = await jj('POST', '/jarvis/pc/cmd', { pc: 'Nepoznato', type: 'status' });
pass(!r.success && /nije povezano/.test(r.msg), 'Naredba nepovezanom računalu: jasna poruka');
const q = JSON.parse(kv.get('pcq:Staro').v); q.forEach(c => { c.ts -= 4 * 60000; }); kv.set('pcq:Staro', { v: JSON.stringify(q) });
const before = spawned.length; await agent.tick(cfg);
pass(spawned.length === before, 'Naredbe starije od 3 min se ne izvršavaju');
const big = Buffer.alloc(21 * 1024 * 1024);
r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Staro', big, { 'x-file-name': 'velika.bin' })).json();
pass(!r.success && /20 MB/.test(r.msg), 'Datoteka veća od 20 MB: odbijena');
pass((await jj('DELETE', '/jarvis/pc?name=Staro')).success && !kv.has('pc:Staro'), 'Uklanjanje računala briše i njegov ključ');
s = await jj('POST', '/jarvis/pc/cmd', { pc: 'Staro', type: 'status' });
pass(!s.success, 'Nakon uklanjanja naredbe se ne primaju');
// 6b. the PC sleeps: a file waits (24 h), an ordinary command does not
r = await (await jarvis('POST', '/jarvis/pc/pair', { name: 'Spava' })).json();
const cfg2 = { proxy: PROXY }; await agent.claim(cfg2, r.result.code);
r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Spava', Buffer.from('za kasnije'), { 'x-file-name': encodeURIComponent('kasnije.txt') })).json();
const lateCmd = (await jj('POST', '/jarvis/pc/cmd', { pc: 'Spava', type: 'power', args: { action: 'lock' } })).result.id;
{ const q2 = JSON.parse(kv.get('pcq:Spava').v); q2.forEach(c => { c.ts -= 5 * 3600000; }); kv.set('pcq:Spava', { v: JSON.stringify(q2) }); }
const sp0 = spawned.length;
await agent.tick(cfg2);
s = (await jj('GET', '/jarvis/pc/result?id=' + r.result.cmdId)).result;
pass(s.done && s.ok && readFileSync(s.data.path, 'utf8') === 'za kasnije', 'Računalo se javi nakon 5 sati: datoteka koja je čekala se spremi');
pass(spawned.length === sp0 && !(await jj('GET', '/jarvis/pc/result?id=' + lateCmd)).result.done, '… a stara naredba (zaključaj) se NE izvrši');
pass(!JSON.parse(kv.get('pcq:Spava').v).some(c => c.keep), 'Isporučena datoteka maknuta iz reda čekanja');
// 7. Windows 11: real folders from the registry (OneDrive)
const regOut = '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders\r\n    Desktop    REG_EXPAND_SZ    %USERPROFILE%\\OneDrive\\Radna površina\r\n    Personal    REG_EXPAND_SZ    %USERPROFILE%\\OneDrive\\Dokumenti\r\n    {374DE290-123F-4565-9164-39C4925E467B}    REG_EXPAND_SZ    %USERPROFILE%\\Downloads\r\n    My Pictures    REG_EXPAND_SZ    D:\\Slike\r\n    Favorites    REG_EXPAND_SZ    %USERPROFILE%\\Favorites\r\n';
const sf = agent.parseShellFolders(regOut);
pass(sf['radna površina'] === home + '\\OneDrive\\Radna površina' && sf.dokumenti === home + '\\OneDrive\\Dokumenti' && sf.slike === 'D:\\Slike' && sf.preuzimanja === home + '\\Downloads' && !('Favorites' in sf), 'Windows 11: prave mape iz registra (OneDrive, druga particija), %USERPROFILE% raspisan');
mkdirSync(join(home, 'OneDrive', 'Dokumenti'), { recursive: true });
writeFileSync(join(home, 'OneDrive', 'Dokumenti', 'ugovor.pdf'), 'x');
agent._set({ execOut: async (file) => (file === 'reg.exe' ? regOut.replace(/%USERPROFILE%\\OneDrive\\Dokumenti/, join(home, 'OneDrive', 'Dokumenti')) : '') });
await agent.initShellFolders();
pass(agent.find('ugovor').items.length === 1 && agent.knownFolders().find(f => f.name === 'dokumenti').path === join(home, 'OneDrive', 'Dokumenti'), 'Dokumenti u OneDriveu: vidljivi i pretraživi');
server.close();
