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

kv.set('pc_access', { v: '4102444800000' }); // computers switched on for these tests; the switch itself is tested in part 8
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
pass(s.done && s.ok && s.data.cpu >= 0 && s.data.memTotal > 0 && s.data.agent === 7, 'Stanje: procesor, memorija, verzija programa');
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
// 3d. film remote (MPC-HC web interface) and clipboard
{
  const mpcLog = []; let pos = 600000, st = 2;
  const vars = () => `<p id="file">Avatar &amp; ja.mkv</p><p id="state">${st}</p><p id="position">${pos}</p><p id="duration">9000000</p><p id="volumelevel">80</p><p id="muted">0</p><p id="subtitletrack">Hrvatski</p><p id="audiotrack">English</p>`;
  agent._set({ mpcGet: async (p) => { mpcLog.push(p); if (p.startsWith('/command.html?wm_command=-1&position=')) { const [h, m, x] = decodeURIComponent(p.split('position=')[1]).split(':').map(Number); pos = ((h * 60 + m) * 60 + x) * 1000; }
    if (p === '/command.html?wm_command=888') st = 1; return p === '/variables.html' ? vars() : 'OK'; } });
  s = await cmd('film', { action: 'status' });
  pass(s.ok && s.data.file === 'Avatar & ja.mkv' && s.data.state === 'playing' && s.data.position === 600 && s.data.duration === 9000 && s.data.volume === 80 && s.data.subtitles === 'Hrvatski', 'Film: stanje iz MPC-HC-a (naziv, pozicija, trajanje, glasnoća, titlovi)');
  s = await cmd('film', { action: 'seek', seconds: 300 });
  pass(s.ok && mpcLog.includes('/command.html?wm_command=-1&position=0%3A15%3A00') && s.data.position === 900, 'Premotaj +5 min → točno 0:15:00');
  s = await cmd('film', { action: 'seek', seconds: -2000 });
  pass(s.ok && s.data.position === 0, 'Vraćanje prije početka → početak');
  s = await cmd('film', { action: 'goto', position: 99999 });
  pass(s.ok && s.data.position === 8999, 'Skok iza kraja → zadnja sekunda');
  s = await cmd('film', { action: 'pause' });
  pass(s.ok && mpcLog.includes('/command.html?wm_command=888') && s.data.state === 'paused', 'Pauza (naredba 888)');
  for (const [act, id] of [['subs', 956], ['subnext', 954], ['audionext', 952], ['fullscreen', 830], ['volup', 907], ['mute', 909]]) await cmd('film', { action: act });
  pass(['956', '954', '952', '830', '907', '909'].every(id => mpcLog.includes('/command.html?wm_command=' + id)), 'Titlovi, drugi titlovi, zvučni zapis, cijeli ekran, glasnoća, utišaj');
  s = await cmd('film', { action: 'close' });
  pass(s.ok && s.data.state === 'closed' && mpcLog.includes('/command.html?wm_command=816'), 'Zatvori MPC-HC');
  s = await cmd('film', { action: 'rm -rf' });
  pass(!s.ok && /nepoznata radnja/.test(s.error), 'Nepoznata radnja se odbija');
  agent._set({ mpcGet: async () => { throw new Error('ECONNREFUSED'); } });
  s = await cmd('film', { action: 'pause' });
  pass(!s.ok && /MPC-HC nije pokrenut/.test(s.error), 'MPC-HC nije pokrenut: jasna greška');
  // MPC-HC is started with its web interface (this computer only)
  const regs = [];
  agent._set({ execOut: async (file, args) => { if (file === 'reg.exe') regs.push(args.join(' ')); return file === 'tasklist.exe' ? 'INFO: No tasks are running' : ''; } });
  const mpcDir = join(home, 'MPC-HC'); mkdirSync(mpcDir); const mpcExe = join(mpcDir, 'mpc-hc64.exe'); writeFileSync(mpcExe, 'x'); writeFileSync(join(mpcDir, 'mpc-hc64.ini'), '[Settings]\r\nWebServerLocalhostOnly=0\r\n');
  { const CFG = join(adir, 'jarvis-pc.json'); writeFileSync(CFG, JSON.stringify({ ...JSON.parse(readFileSync(CFG, 'utf8')), programs: { 'mpc-hc': mpcExe } })); }
  s = await cmd('video', { what: 'avatar', player: 'mpc-hc' });
  sp = spawned.pop();
  const ini = readFileSync(join(mpcDir, 'mpc-hc64.ini'), 'utf8');
  pass(s.ok && s.data.player === 'mpc-hc' && sp[0] === mpcExe && sp.join(' ').includes('/fullscreen /play /webport 13579'), 'MPC-HC kreće preko cijelog ekrana s web pristupom (/webport 13579)');
  pass(regs.some(r => /EnableWebServer \/t REG_DWORD \/d 1/.test(r)) && regs.some(r => /WebServerLocalhostOnly \/t REG_DWORD \/d 1/.test(r)) && /WebServerLocalhostOnly=1/.test(ini) && /EnableWebServer=1/.test(ini), 'Web pristup samo s ovog računala (registar i .ini)');
  // clipboard
  const psRuns = []; let clip = '';
  agent._set({ execOut: async (file, args) => {
    if (file !== 'powershell.exe') return '';
    const sc = Buffer.from(args[args.length - 1], 'base64').toString('utf16le'); psRuns.push(args.join(' ') + '\n' + sc);
    const m = /FromBase64String\('([^']*)'\)/.exec(sc); if (m) { clip = Buffer.from(m[1], 'base64').toString('utf8'); return 'OK'; }
    return 'B64=' + Buffer.from(clip, 'utf8').toString('base64'); } });
  s = await cmd('clipboard', { action: 'set', text: 'Kupiti mlijeko, ćevape i "šampanjac" $(rm)' });
  pass(s.ok && clip === 'Kupiti mlijeko, ćevape i "šampanjac" $(rm)' && psRuns[0].includes('-STA') && !psRuns[0].includes('šampanjac'), 'Međuspremnik: tekst stigne točno (kvačice, navodnici), kroz base64 — ne kao naredba');
  s = await cmd('clipboard', { action: 'get' });
  pass(s.ok && s.data.text === 'Kupiti mlijeko, ćevape i "šampanjac" $(rm)', 'Čitanje međuspremnika s kvačicama');
  s = await cmd('clipboard', { action: 'set', text: '' });
  pass(!s.ok, 'Prazan tekst se odbija');
  agent._set({ execOut: async (file, args) => { if (file === 'cscript.exe') scripts.push(readFileSync(args[args.length - 1], 'utf8')); return ''; } });
}
// 3e. Wake-on-LAN
{
  const sent = [];
  agent._set({ udpSend: async (buf, port, addr) => { sent.push({ buf, port, addr }); } });
  s = await cmd('wake', { mac: '1C-69-7A-0A-12-34', ip: '192.168.1.23', mask: '255.255.255.0' });
  const pkt = sent[0] && sent[0].buf;
  pass(s.ok && pkt && pkt.length === 102 && pkt.slice(0, 6).equals(Buffer.alloc(6, 0xff)) && pkt.slice(6, 12).toString('hex') === '1c697a0a1234' && pkt.slice(96).toString('hex') === '1c697a0a1234', 'Čarobni paket: 6×FF + 16× MAC');
  pass(sent.some(x => x.addr === '255.255.255.255' && x.port === 9) && sent.some(x => x.addr === '192.168.1.255' && x.port === 7) && s.data.sent === sent.length && sent.length >= 12, 'Šalje na opći i mrežni broadcast, portovi 9 i 7, tri puta');
  s = await cmd('wake', { mac: 'nije-mac' });
  pass(!s.ok && /neispravna MAC/.test(s.error), 'Neispravna MAC adresa se odbija');
  agent._set({ udpSend: async () => { throw new Error('EACCES'); } });
  s = await cmd('wake', { mac: '1c:69:7a:0a:12:34' });
  pass(!s.ok && /nije poslan/.test(s.error), 'Mreža ne da slati: jasna greška');
  s = await cmd('status', {});
  pass(s.ok && Array.isArray(s.data.net), 'Stanje računala sadrži mrežne kartice (za buđenje)');
}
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
// Jarvis PC 7: sam otvara samo bezopasne vrste datoteka, nikad programe ni skripte
spawned.length = 0;
r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Staro&open=1', Buffer.from('MZ zlo'), { 'x-file-name': encodeURIComponent('racun.pdf.exe') })).json();
await agent.tick(cfg);
s = (await jj('GET', '/jarvis/pc/result?id=' + r.result.cmdId)).result;
pass(s.ok && s.data.opened === false && /ne otvaram/.test(s.data.note) && spawned.length === 0 && s.data.path.endsWith('racun.pdf.exe'), 'Poslani program (.exe) se sprema, ali se NE otvara');
for (const bad of ['skripta.bat', 'precac.lnk', 'makro.docm', 'stranica.html', 'arhiva.zip', 'trik.jpg.vbs', 'razmak.exe ']) {
  r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Staro&open=1', Buffer.from('x'), { 'x-file-name': encodeURIComponent(bad) })).json();
  await agent.tick(cfg);
}
pass(spawned.length === 0, 'Skripte, prečaci, makro dokumenti, web-stranice i arhive se ne otvaraju');
r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Staro&open=1', Buffer.from('slika'), { 'x-file-name': encodeURIComponent('Ljeto.JPG') })).json();
await agent.tick(cfg);
s = (await jj('GET', '/jarvis/pc/result?id=' + r.result.cmdId)).result;
pass(s.ok && s.data.opened === true && spawned.length === 1 && spawned[0][0] === 'explorer.exe' && spawned[0][1].endsWith('Ljeto.JPG'), 'Slika se i dalje otvara');
spawned.length = 0;
writeFileSync(join(home, 'Downloads', 'instalacija.exe'), 'MZ');
s = await cmd('open', { target: join(home, 'Downloads', 'instalacija.exe') });
pass(!s.ok && /ne otvaram/.test(s.error) && spawned.length === 0, 'Naredba "otvori" ne pokreće program iz dopuštene mape');
s = await cmd('open', { target: join(home, 'Documents', 'popis.txt') });
pass(s.ok && spawned.length === 1, 'Naredba "otvori" i dalje otvara tekstualnu datoteku');
spawned.length = 0;
// 6. security & housekeeping
{ const seen = (await jj('GET', '/jarvis/pc/seen')).result; pass(seen.Staro > Date.now() - 600000, 'Računalo se javlja posredniku (zadnje javljanje za tjedni izvještaj)'); }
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
// 8. posrednik v15: računala su isključena dok ih vlasnik ne uključi jakom lozinkom
kv.delete('pc_access');
r = await (await jarvis('POST', '/jarvis/pc/upload?pc=Spava', Buffer.from('x'), { 'x-file-name': 'a.txt' })).json();
const offFile = await jj('GET', '/jarvis/pc/file?id=nesto'), offCmd = await jj('POST', '/jarvis/pc/cmd', { pc: 'Spava', type: 'screenshot' }), offRes = await jj('GET', '/jarvis/pc/result?id=nesto');
pass([r, offFile, offCmd, offRes].every(x => !x.success && /je isključeno/.test(x.msg)), 'Zadano isključeno: naredbe, odgovori, slanje i preuzimanje datoteka se odbijaju');
pass((await jj('GET', '/jarvis/ping')).result.pcUntil === 0 && (await jj('GET', '/jarvis/pc/list')).success, 'Ping javlja isključeno; popis računala ostaje');
r = await jj('POST', '/jarvis/pc/access', { minutes: 60 });
pass(!r.success && /JARVIS_PASSWORD/.test(r.msg) && !kv.has('pc_access'), 'Bez tajne JARVIS_PASSWORD računala se ne mogu uključiti');
env.JARVIS_PASSWORD = 'Dugacka-Lozinka-2026';
r = await jj('POST', '/jarvis/pc/access', { minutes: 60 });
const badPw = await (await jarvis('POST', '/jarvis/pc/access', { minutes: 60 }, { 'x-jarvis-pw': 'kriva' })).json();
pass(!r.success && /jaka lozinka/.test(r.msg) && !badPw.success && !kv.has('pc_access'), 'Samo s ključem, bez jake lozinke ili s krivom: ostaje isključeno');
const pwH = { 'x-jarvis-pw': 'Dugacka-Lozinka-2026' };
r = await (await jarvis('POST', '/jarvis/pc/access', { minutes: 100000 }, pwH)).json();
pass(!r.success && /12 sati/.test(r.msg), 'Najdulje 12 sati');
r = await (await jarvis('POST', '/jarvis/pc/access', { minutes: 60 }, pwH)).json();
pass(r.success && Math.abs(r.result.until - Date.now() - 3600000) < 5000 && (await jj('POST', '/jarvis/pc/cmd', { pc: 'Spava', type: 'status' })).success, 'Jaka lozinka: uključeno na sat vremena, naredbe opet prolaze');
const pc8 = JSON.parse(kv.get('pc:Spava').v), poll = async () => { const t = String(Date.now()), path = '/agent/poll?since=0';
  const sign = createHmac('sha256', pc8.key).update([t, 'GET', path, createHash('sha256').update('').digest('hex')].join('\n')).digest('hex').toUpperCase();
  return (await (await fetch(PROXY + path, { headers: { 'x-pc-name': 'Spava', 'x-pc-t': t, 'x-pc-sign': sign } })).json()).result; };
const onPoll = await poll();
r = await jj('DELETE', '/jarvis/pc/access');
const offPoll = await poll();
pass(r.success && onPoll.cmds.length === 1 && offPoll.cmds.length === 0 && offPoll.now > 0, 'Isključivanje bez lozinke; računalo tada ne dobiva ni naredbe koje već čekaju');
kv.set('pc_access', { v: String(Date.now() - 1000) });
pass(!(await jj('POST', '/jarvis/pc/cmd', { pc: 'Spava', type: 'status' })).success, 'Nakon isteka vremena samo se isključi');
server.close();
