'use strict';
// Jarvis PC — mali program za Windows računalo (7, 10, 11).
// Svakih nekoliko sekundi pita Jarvisov posrednik (Cloudflare) ima li naredbu za ovo računalo,
// izvrši je i vrati odgovor. Javlja se samo prema van — na ruteru ne treba ništa otvarati.
// Izvršava samo naredbe s popisa ispod; nikad proizvoljne naredbe ni programe izvan postavki.
// Pisano za Node 12 (zadnji koji radi na Windowsu 7): bez ?. i ??, bez fetch.
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const cp = require('child_process');
const net = require('net');
const dgram = require('dgram');

const VERSION = 7; // 7: sam otvara samo bezopasne vrste datoteka (slike, video, glazba, PDF, tekst, dokumenti), nikad programe ni skripte; 6: buđenje drugog računala (Wake-on-LAN), javljanje posredniku; 5: 5: daljinski za film (MPC-HC), međuspremnik; 4: 4: točna glasnoća u postocima, izbor playera za video; 3: 3: videozapisi (datoteke, YouTube, poveznice s mobitela) preko cijelog ekrana; 2: 2: prave mape iz registra (OneDrive na Windowsu 11), oštra slika ekrana uz povećanje prikaza, disk bez wmic
let IS_WIN = process.platform === 'win32';
const DIR = process.pkg ? path.dirname(process.execPath) : __dirname;
const CFG_FILE = path.join(DIR, 'jarvis-pc.json');
const LOG_FILE = path.join(DIR, 'jarvis-pc.log');
const MAX_FILE = 20 * 1024 * 1024;
const HOME = os.homedir();

// ---------- config & log ----------
function loadCfg() { try { return JSON.parse(fs.readFileSync(CFG_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return {}; } }
function saveCfg(c) { fs.writeFileSync(CFG_FILE, JSON.stringify(c, null, 2)); }
function log(msg) {
  const line = new Date().toISOString() + ' ' + msg + '\n';
  if (!HIDDEN) process.stdout.write(line);
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    fs.appendFileSync(LOG_FILE, line);
  } catch (e) { /* ignore */ }
}
const HIDDEN = process.argv.indexOf('--hidden') >= 0;

// ---------- HTTP (signed) ----------
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function request(cfg, method, p, body, extra) {
  return new Promise(function (resolve, reject) {
    const u = new URL(cfg.proxy.replace(/\/+$/, '') + p);
    const buf = body == null ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const headers = Object.assign({ 'User-Agent': 'JarvisPC/' + VERSION }, extra || {});
    if (cfg.key && cfg.name) {
      const t = String(Date.now());
      headers['x-pc-name'] = encodeURIComponent(cfg.name);
      headers['x-pc-t'] = t;
      headers['x-pc-sign'] = crypto.createHmac('sha256', cfg.key).update([t, method, u.pathname + u.search, sha256(buf)].join('\n')).digest('hex').toUpperCase();
    }
    if (buf.length) { headers['Content-Length'] = buf.length; if (!headers['Content-Type']) headers['Content-Type'] = 'application/json'; }
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.request({ method: method, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, headers: headers }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () { resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }); });
    });
    req.setTimeout(60000, function () { req.destroy(new Error('timeout')); });
    req.on('error', reject);
    if (buf.length) req.write(buf);
    req.end();
  });
}
async function api(cfg, method, p, body, extra) {
  const r = await request(cfg, method, p, body, extra);
  let j = null;
  try { j = JSON.parse(r.buf.toString('utf8')); } catch (e) { throw new Error('posrednik je vratio neočekivan odgovor (HTTP ' + r.status + ')'); }
  if (!j.success) { const e = new Error(j.msg || ('HTTP ' + r.status)); e.status = r.status; throw e; }
  return j.result;
}

// ---------- folders the phone may see ----------
// Windows keeps the real locations in the registry — on Windows 11 they are often in OneDrive.
const SHELL_KEYS = { 'Desktop': 'radna površina', 'Personal': 'dokumenti', '{374DE290-123F-4565-9164-39C4925E467B}': 'preuzimanja', 'My Pictures': 'slike', 'My Music': 'glazba', 'My Video': 'videozapisi' };
let SHELL_DIRS = {};
function expandEnv(v) { return String(v).replace(/%([^%]+)%/g, function (m, k) { const e = Object.keys(process.env).find(function (x) { return x.toLowerCase() === k.toLowerCase(); }); return e ? process.env[e] : m; }); }
function parseShellFolders(text) {
  const out = {};
  String(text || '').split(/\r?\n/).forEach(function (line) {
    const m = /^\s+(.+?)\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/.exec(line);
    if (m && SHELL_KEYS[m[1]]) out[SHELL_KEYS[m[1]]] = expandEnv(m[2]);
  });
  return out;
}
async function initShellFolders() {
  if (!IS_WIN) return;
  try { SHELL_DIRS = parseShellFolders(await execOut('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders'], 8000)); }
  catch (e) { log('mape iz registra nisu pročitane: ' + e.message); }
}
function folderPath(name, def) { return SHELL_DIRS[name] || path.join(HOME, def); }
function knownFolders() {
  const f = [
    ['radna površina', folderPath('radna površina', 'Desktop')],
    ['dokumenti', folderPath('dokumenti', 'Documents')],
    ['preuzimanja', folderPath('preuzimanja', 'Downloads')],
    ['slike', folderPath('slike', 'Pictures')],
    ['glazba', folderPath('glazba', 'Music')],
    ['videozapisi', folderPath('videozapisi', 'Videos')],
  ];
  const od = process.env.OneDrive || process.env.OneDriveConsumer;
  if (od) f.push(['onedrive', od]);
  const cfg = loadCfg();
  (cfg.folders || []).forEach(function (p) { if (typeof p === 'string') f.push([path.basename(p) || p, p]); });
  return f.filter(function (x) { try { return fs.statSync(x[1]).isDirectory(); } catch (e) { return false; } })
    .map(function (x) { return { name: x[0], path: path.resolve(x[1]) }; });
}
function insideRoots(p) {
  const full = path.resolve(p);
  return knownFolders().some(function (r) {
    const a = r.path.toLowerCase(), b = full.toLowerCase();
    return b === a || b.indexOf(a.endsWith(path.sep) ? a : a + path.sep) === 0;
  });
}
function resolveFolder(name) {
  if (!name) return null;
  const n = norm(name);
  const roots = knownFolders();
  const hit = roots.find(function (r) { return norm(r.name) === n || norm(r.name).indexOf(n) === 0 || n.indexOf(norm(r.name)) === 0; })
    || roots.find(function (r) { return ALIAS_FOLDERS[n] && norm(r.name) === ALIAS_FOLDERS[n]; });
  if (hit) return hit.path;
  if (insideRoots(name)) return path.resolve(name);
  return null;
}
const ALIAS_FOLDERS = { desktop: 'radna povrsina', 'radnu povrsinu': 'radna povrsina', documents: 'dokumenti', downloads: 'preuzimanja', pictures: 'slike', fotografije: 'slike', music: 'glazba', muzika: 'glazba', videos: 'videozapisi', video: 'videozapisi', filmovi: 'videozapisi' };
function norm(s) { return String(s || '').toLowerCase().replace(/[čć]/g, 'c').replace(/đ/g, 'd').replace(/š/g, 's').replace(/ž/g, 'z').trim(); }

// ---------- programs ----------
function programs() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const cand = {
    'chrome': [path.join(pf, 'Google\\Chrome\\Application\\chrome.exe'), path.join(pf86, 'Google\\Chrome\\Application\\chrome.exe'), path.join(local, 'Google\\Chrome\\Application\\chrome.exe')],
    'firefox': [path.join(pf, 'Mozilla Firefox\\firefox.exe'), path.join(pf86, 'Mozilla Firefox\\firefox.exe')],
    'edge': [path.join(pf86, 'Microsoft\\Edge\\Application\\msedge.exe'), path.join(pf, 'Microsoft\\Edge\\Application\\msedge.exe')],
    'word': [], 'excel': [], 'powerpoint': [], 'outlook': [],
    'vlc': [path.join(pf, 'VideoLAN\\VLC\\vlc.exe'), path.join(pf86, 'VideoLAN\\VLC\\vlc.exe')],
    'spotify': [path.join(process.env.APPDATA || '', 'Spotify\\Spotify.exe')],
    'windows media player': [path.join(pf, 'Windows Media Player\\wmplayer.exe'), path.join(pf86, 'Windows Media Player\\wmplayer.exe')],
    'mpc-hc': [path.join(pf, 'MPC-HC\\mpc-hc64.exe'), path.join(pf86, 'MPC-HC\\mpc-hc.exe'), path.join(pf86, 'K-Lite Codec Pack\\MPC-HC64\\mpc-hc64.exe'), path.join(pf, 'K-Lite Codec Pack\\MPC-HC64\\mpc-hc64.exe')],
    'potplayer': [path.join(pf, 'DAUM\\PotPlayer\\PotPlayerMini64.exe'), path.join(pf86, 'DAUM\\PotPlayer\\PotPlayerMini.exe')],
  };
  ['Office16', 'Office15', 'Office14', 'Office12', 'root\\Office16'].forEach(function (o) {
    [pf, pf86].forEach(function (base) {
      cand.word.push(path.join(base, 'Microsoft Office', o, 'WINWORD.EXE'));
      cand.excel.push(path.join(base, 'Microsoft Office', o, 'EXCEL.EXE'));
      cand.powerpoint.push(path.join(base, 'Microsoft Office', o, 'POWERPNT.EXE'));
      cand.outlook.push(path.join(base, 'Microsoft Office', o, 'OUTLOOK.EXE'));
    });
  });
  const out = { 'notepad': 'notepad.exe', 'kalkulator': 'calc.exe', 'paint': 'mspaint.exe', 'explorer': 'explorer.exe', 'upravitelj zadataka': 'taskmgr.exe' };
  Object.keys(cand).forEach(function (k) { const f = cand[k].find(function (p) { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }); if (f) out[k] = f; });
  const cfg = loadCfg();
  Object.keys(cfg.programs || {}).forEach(function (k) { out[norm(k)] = cfg.programs[k]; });
  return out;
}
const PROGRAM_ALIASES = { 'blok za pisanje': 'notepad', 'biljeznica': 'notepad', 'calc': 'kalkulator', 'digitron': 'kalkulator', 'google chrome': 'chrome', 'preglednik': 'chrome', 'mozilla': 'firefox', 'media player': 'windows media player', 'task manager': 'upravitelj zadataka', 'microsoft word': 'word', 'microsoft excel': 'excel' };

// ---------- running things (Windows) ----------
let exec = function (file, args) { // detached, no console window, never through cmd.exe
  return new Promise(function (resolve, reject) {
    const ch = cp.spawn(file, args || [], { detached: true, stdio: 'ignore', windowsHide: true });
    ch.on('error', reject);
    ch.unref();
    setTimeout(resolve, 300);
  });
};
let execOut = function (file, args, timeoutMs) {
  return new Promise(function (resolve, reject) {
    cp.execFile(file, args || [], { windowsHide: true, timeout: timeoutMs || 20000, maxBuffer: 4 * 1024 * 1024 }, function (err, out) { if (err) reject(err); else resolve(String(out)); });
  });
};
// PowerShell script as -EncodedCommand (UTF-16LE base64): no quoting problems, works from PowerShell 2 (Windows 7) on.
function psSta(script, timeoutMs) { // clipboard needs a single-threaded PowerShell (also on Windows 7's PowerShell 2)
  return execOut('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], timeoutMs || 30000);
}
function ps(script, timeoutMs) {
  return execOut('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], timeoutMs || 30000);
}
function tmp(name) { return path.join(os.tmpdir(), 'jarvis-pc-' + process.pid + '-' + name); }
async function vbs(code) { // small VBScript (works on every Windows from 7 on)
  const f = tmp(Date.now() + '.vbs');
  fs.writeFileSync(f, code);
  try { await execOut('cscript.exe', ['//nologo', '//B', f], 15000); } finally { setTimeout(function () { try { fs.unlinkSync(f); } catch (e) { /* */ } }, 3000); }
}
async function sendKeys(code, times) { // media keys: 173 mute, 174 vol-, 175 vol+, 176 next, 177 prev, 179 play/pause
  await vbs('Set s = CreateObject("WScript.Shell")\r\nFor i = 1 To ' + Math.max(1, Math.min(50, times | 0)) + '\r\n s.SendKeys ChrW(' + code + ')\r\n WScript.Sleep 30\r\nNext\r\n');
}

// ---------- commands ----------
function windowsName() {
  const r = os.release().split('.');
  const major = +r[0], minor = +r[1], build = +r[2];
  if (major === 6 && minor === 1) return 'Windows 7';
  if (major === 6 && minor === 2) return 'Windows 8';
  if (major === 6 && minor === 3) return 'Windows 8.1';
  if (major === 10) return build >= 22000 ? 'Windows 11' : 'Windows 10';
  return os.type() + ' ' + os.release();
}
function cpuSample() { return os.cpus().map(function (c) { const t = c.times; return { idle: t.idle, total: t.user + t.nice + t.sys + t.idle + t.irq }; }); }
async function status() {
  const a = cpuSample();
  await new Promise(function (r) { setTimeout(r, 1000); });
  const b = cpuSample();
  let idle = 0, total = 0;
  b.forEach(function (x, i) { idle += x.idle - a[i].idle; total += x.total - a[i].total; });
  const out = {
    name: os.hostname(), os: IS_WIN ? windowsName() : os.type(), user: (os.userInfo() || {}).username,
    cpu: total ? Math.round(100 * (1 - idle / total)) : 0,
    memUsed: os.totalmem() - os.freemem(), memTotal: os.totalmem(), uptime: Math.round(os.uptime()), agent: VERSION,
    players: ['vlc', 'windows media player', 'mpc-hc', 'potplayer'].filter(function (k) { return !!programs()[k]; }),
    net: lanInfo(),
  };
  if (IS_WIN) {
    try {
      const w = await execOut('wmic', ['logicaldisk', 'where', 'DeviceID="C:"', 'get', 'FreeSpace,Size', '/value'], 8000);
      const fsz = /FreeSpace=(\d+)/.exec(w), sz = /Size=(\d+)/.exec(w);
      if (fsz && sz) { out.diskFree = +fsz[1]; out.diskTotal = +sz[1]; }
    } catch (e) { /* wmic is removed on newer Windows 11 — PowerShell below */ }
    if (!out.diskTotal) {
      try {
        const p = (await ps('$d = Get-WmiObject Win32_LogicalDisk -Filter "DeviceID=\'C:\'"; "$($d.FreeSpace) $($d.Size)"', 15000)).trim().split(/\s+/);
        if (+p[1]) { out.diskFree = +p[0]; out.diskTotal = +p[1]; }
      } catch (e) { /* no disk info */ }
    }
  }
  return out;
}
async function power(action) {
  if (!IS_WIN) throw new Error('samo na Windowsu');
  if (action === 'shutdown') return exec('shutdown.exe', ['/s', '/t', '30', '/c', 'Jarvis: računalo se gasi za 30 sekundi.']);
  if (action === 'restart') return exec('shutdown.exe', ['/r', '/t', '30', '/c', 'Jarvis: računalo se ponovno pokreće za 30 sekundi.']);
  if (action === 'cancel') return exec('shutdown.exe', ['/a']);
  if (action === 'lock') return exec('rundll32.exe', ['user32.dll,LockWorkStation']);
  if (action === 'sleep') return new Promise(function (resolve) { // answer first, then sleep
    setTimeout(function () { exec('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']).catch(function () {}); }, 3000);
    resolve();
  });
  throw new Error('nepoznata radnja ' + action);
}
// Exact volume through the Windows Core Audio API (works from Windows 7 on; PowerShell compiles a tiny C# helper).
const AUDIO_CS = [
  'using System; using System.Runtime.InteropServices;',
  '[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'interface IAudioEndpointVolume { int f(); int g(); int h(); int i(); int SetMasterVolumeLevelScalar(float level, Guid ctx); int j();',
  '  int GetMasterVolumeLevelScalar(out float level); int k(); int l(); int m(); int n();',
  '  int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, Guid ctx); int GetMute(out bool mute); }',
  '[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }',
  '[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }',
  '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }',
  'public class JarvisAudio {',
  '  static IAudioEndpointVolume V() { IMMDevice d; Marshal.ThrowExceptionForHR(((IMMDeviceEnumerator)new MMDeviceEnumerator()).GetDefaultAudioEndpoint(0, 1, out d));',
  '    Guid g = typeof(IAudioEndpointVolume).GUID; object o; Marshal.ThrowExceptionForHR(d.Activate(ref g, 23, IntPtr.Zero, out o)); return (IAudioEndpointVolume)o; }',
  '  public static int Get() { float v; Marshal.ThrowExceptionForHR(V().GetMasterVolumeLevelScalar(out v)); return (int)Math.Round(v * 100); }',
  '  public static bool Muted() { bool m; Marshal.ThrowExceptionForHR(V().GetMute(out m)); return m; }',
  '  public static void Set(int pct) { IAudioEndpointVolume a = V(); Marshal.ThrowExceptionForHR(a.SetMasterVolumeLevelScalar(pct / 100f, Guid.Empty)); Marshal.ThrowExceptionForHR(a.SetMute(false, Guid.Empty)); }',
  '}'].join('\n');
async function volume(level) {
  const set = level !== undefined && level !== null;
  const pct = set ? Math.max(0, Math.min(100, Math.round(Number(level)))) : 0;
  if (set && !isFinite(Number(level))) throw new Error('glasnoća mora biti broj od 0 do 100');
  const out = await ps("Add-Type -TypeDefinition @'\r\n" + AUDIO_CS + "\r\n'@\r\n" + (set ? '[JarvisAudio]::Set(' + pct + ')\r\n' : '') +
    "Write-Output ('VOL=' + [JarvisAudio]::Get() + ';MUTE=' + [JarvisAudio]::Muted())", 30000);
  const m = /VOL=(\d+);MUTE=(\w+)/.exec(String(out || ''));
  if (!m) throw new Error('glasnoću nije moguće ' + (set ? 'postaviti' : 'pročitati') + ' (nema zvučnog uređaja?)');
  return { level: Number(m[1]), muted: /true/i.test(m[2]) };
}
async function media(action, steps) {
  const map = { up: 175, down: 174, mute: 173, play: 179, next: 176, prev: 177 };
  if (!map[action]) throw new Error('nepoznata radnja ' + action);
  await sendKeys(map[action], action === 'up' || action === 'down' ? (steps || 5) : 1); // one key = 2 %
}
// Files Jarvis PC may open by itself: things that are shown or played. Programs, scripts, shortcuts, installers,
// archives, web pages and documents with macros are never opened on a command — they would run code.
const SAFE_OPEN = /\.(jpe?g|png|gif|bmp|webp|heic|tiff?|mp4|mkv|avi|mov|wmv|m4v|webm|mpg|mpeg|ts|flv|mp3|wma|wav|flac|m4a|aac|ogg|m3u|pdf|txt|csv|docx|xlsx|pptx|odt|ods|odp|srt)$/i;
function safeToOpen(file) { return SAFE_OPEN.test(String(file || '').replace(/[ .]+$/, '')); }
async function open(target) {
  const t = String(target || '').trim();
  if (!t) throw new Error('što otvoriti?');
  if (/^https?:\/\//i.test(t)) { await exec('explorer.exe', [t]); return { opened: t, kind: 'url' }; }
  const n = norm(t).replace(/^(program|aplikacij\w*|mapu|mapa|folder)\s+/, '');
  const progs = programs();
  const key = progs[n] ? n : PROGRAM_ALIASES[n] && progs[PROGRAM_ALIASES[n]] ? PROGRAM_ALIASES[n] : Object.keys(progs).find(function (k) { return k.indexOf(n) === 0 || n.indexOf(k) === 0; });
  if (key) { await exec(progs[key], []); return { opened: key, kind: 'program' }; }
  const folder = resolveFolder(t);
  const hit = folder || (insideRoots(t) && fs.existsSync(t) ? path.resolve(t) : '');
  if (hit) { // a path inside the allowed folders: a folder, or a file of a harmless kind
    const isDir = fs.statSync(hit).isDirectory();
    if (!isDir && !safeToOpen(hit)) throw new Error('tu vrstu datoteke ne otvaram sam (programi i skripte) — otvori je ručno na računalu');
    await exec('explorer.exe', [hit]); return { opened: hit, kind: isDir ? 'folder' : 'file' };
  }
  const e = new Error('ne znam otvoriti "' + t + '". Programi koje znam: ' + Object.keys(progs).join(', ')); throw e;
}
// ---------- video ----------
const VIDEO = /\.(mp4|mkv|avi|mov|wmv|m4v|webm|mpg|mpeg|ts|flv)$/i;
const YT = /^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i;
let webGet = function (url, hops) { // plain GET of a public page (YouTube search); follows a few redirects
  return new Promise(function (resolve, reject) {
    const u = new URL(url);
    const req = https.request({ method: 'GET', hostname: u.hostname, path: u.pathname + u.search, headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      'Accept-Language': 'hr,en;q=0.8', Cookie: 'SOCS=CAI; CONSENT=YES+' } }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 3) { res.resume(); resolve(webGet(new URL(res.headers.location, url).href, (hops || 0) + 1)); return; }
      const chunks = []; res.on('data', function (c) { chunks.push(c); }); res.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    });
    req.setTimeout(15000, function () { req.destroy(new Error('timeout')); });
    req.on('error', reject); req.end();
  });
};
function ytFirst(html) { // first real video in a YouTube results page
  const m = /"videoRenderer":\{"videoId":"([\w-]{11})"[\s\S]{0,4000}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/.exec(html || '');
  if (!m) return null;
  let title = m[2]; try { title = JSON.parse('"' + m[2] + '"'); } catch (e) { /* keep raw */ }
  return { id: m[1], title: title };
}
// Full screen: wait until a browser window shows YouTube, bring it to front and press "f" (YouTube's own full-screen key).
function ytFullscreen() {
  if (!IS_WIN) return;
  ps([
    '$end = (Get-Date).AddSeconds(25); $p = $null',
    'while ((Get-Date) -lt $end -and -not $p) { Start-Sleep -Milliseconds 700; $p = Get-Process chrome,msedge,firefox,brave,opera -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match "YouTube" } | Select-Object -First 1 }',
    'if ($p) { Start-Sleep -Seconds 3; $w = New-Object -ComObject WScript.Shell; if ($w.AppActivate($p.Id)) { Start-Sleep -Milliseconds 400; $w.SendKeys("f") } }',
  ].join('\r\n'), 40000).catch(function () { /* best effort */ });
}
async function playVideo(a) {
  const url = String(a.url || '').trim(), what = String(a.what || '').trim();
  if (url) {
    if (!/^https?:\/\//i.test(url)) throw new Error('to nije internetska adresa');
    await exec('explorer.exe', [url]);
    if (YT.test(url) && a.fullscreen !== false) ytFullscreen();
    return { kind: 'url', playing: url };
  }
  if (a.youtube) {
    if (what.length < 2) throw new Error('što da potražim na YouTubeu?');
    const results = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(what);
    let hit = null; try { hit = ytFirst(await webGet(results)); } catch (e) { log('  YouTube pretraga: ' + e.message); }
    if (!hit) { await exec('explorer.exe', [results]); return { kind: 'youtube_results', playing: what }; }
    await exec('explorer.exe', ['https://www.youtube.com/watch?v=' + hit.id]);
    if (a.fullscreen !== false) ytFullscreen();
    return { kind: 'youtube', playing: hit.title, id: hit.id };
  }
  const q = norm(what).replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Croatian endings change ("more" → "moru"), so only the start of each longer word has to match.
  const words = q ? q.split(' ').filter(function (w) { return w.length > 1 || /\d/.test(w); }).map(function (w) { return /\d/.test(w) ? w : w.length > 5 ? w.slice(0, -2) : w.length > 3 ? w.slice(0, -1) : w; }) : [];
  const deadline = Date.now() + 10000;
  let hits = [];
  knownFolders().forEach(function (r) {
    hits = hits.concat(walk(r.path, function (f) {
      if (!VIDEO.test(f)) return false;
      const n = norm(f).replace(/[._-]+/g, ' ');
      return words.every(function (w) { return n.indexOf(w) >= 0; });
    }, 60, 6, deadline));
  });
  const seen = {}; hits = hits.filter(function (h) { return seen[h.path] ? false : (seen[h.path] = true); });
  if (!hits.length) throw new Error(words.length ? 'ne nalazim video "' + what + '"' : 'na računalu nema videozapisa');
  hits.sort(function (x, y) { return y.mtime - x.mtime; });
  const f = hits[0];
  // Player: what the user chose (Jarvis sends it), else jarvis-pc.json "videoPlayer", else the program Windows
  // has assigned to that file type. Players that can be told to, start in full screen.
  const cfg = loadCfg();
  const want = norm(String(a.player || cfg.videoPlayer || 'default')).replace(/^(wmp|media player)$/, 'windows media player');
  let player = 'default';
  if (want === 'default' || want === 'zadani') await exec('explorer.exe', [f.path]);
  else {
    const exe = programs()[want];
    if (!exe) throw new Error('na računalu nije instaliran player "' + (a.player || cfg.videoPlayer) + '"');
    if (want === 'mpc-hc') await mpcPrepare(exe);
    const args = { vlc: ['--fullscreen', '--play-and-exit', f.path], 'mpc-hc': [f.path, '/fullscreen', '/play', '/webport', String(MPC_PORT)], 'windows media player': ['/fullscreen', f.path] }[want] || [f.path];
    await exec(exe, args); player = want;
  }
  return { kind: 'file', playing: f.name, path: f.path, player: player, others: hits.slice(1, 6).map(function (h) { return h.name; }), total: hits.length };
}
// ---------- Wake-on-LAN ----------
// This computer's wired/Wi-Fi adapters (MAC, IP, mask) — Jarvis keeps them so another computer can wake this one.
function lanInfo() {
  const out = [];
  const ifs = os.networkInterfaces();
  Object.keys(ifs).forEach(function (n) {
    (ifs[n] || []).forEach(function (a) {
      if (a.family !== 'IPv4' && a.family !== 4) return;
      if (a.internal || !a.mac || /^00(:00){5}$/.test(a.mac) || /virtual|vmware|vbox|hyper-v|vethernet|loopback|bluetooth|tap|tun/i.test(n)) return;
      out.push({ ifname: n, mac: a.mac.toLowerCase(), ip: a.address, mask: a.netmask });
    });
  });
  return out;
}
function broadcastOf(ip, mask) {
  const a = String(ip || '').split('.').map(Number), m = String(mask || '').split('.').map(Number);
  if (a.length !== 4 || m.length !== 4 || a.concat(m).some(function (x) { return !(x >= 0 && x <= 255); })) return null;
  return a.map(function (x, i) { return (x & m[i]) | (~m[i] & 255); }).join('.');
}
function magicPacket(mac) {
  const hex = String(mac || '').toLowerCase().replace(/[^0-9a-f]/g, '');
  if (hex.length !== 12) throw new Error('neispravna MAC adresa');
  const m = Buffer.from(hex, 'hex'), buf = Buffer.alloc(102, 0xff);
  for (let i = 0; i < 16; i++) m.copy(buf, 6 + i * 6);
  return buf;
}
let udpSend = function (buf, port, addr) {
  return new Promise(function (resolve, reject) {
    const sock = dgram.createSocket('udp4');
    sock.on('error', function (e) { try { sock.close(); } catch (x) {} reject(e); });
    sock.bind(function () {
      try { sock.setBroadcast(true); } catch (e) { /* some adapters */ }
      sock.send(buf, 0, buf.length, port, addr, function (err) { try { sock.close(); } catch (x) {} if (err) reject(err); else resolve(); });
    });
  });
};
async function wake(a) {
  const pkt = magicPacket(a.mac);
  const targets = ['255.255.255.255'];
  const b = broadcastOf(a.ip, a.mask); if (b && targets.indexOf(b) < 0) targets.push(b);
  lanInfo().forEach(function (n) { const x = broadcastOf(n.ip, n.mask); if (x && targets.indexOf(x) < 0) targets.push(x); });
  let sent = 0;
  for (let round = 0; round < 3; round++) {
    for (const t of targets) for (const port of [9, 7]) { try { await udpSend(pkt, port, t); sent++; } catch (e) { log('  WoL ' + t + ':' + port + ' — ' + e.message); } }
    await new Promise(function (r) { setTimeout(r, 300); });
  }
  if (!sent) throw new Error('paket za buđenje nije poslan (mreža?)');
  return { sent: sent, to: targets, by: os.hostname() };
}

// ---------- film remote: MPC-HC's own web interface, only on this computer (127.0.0.1) ----------
const MPC_PORT = 13579;
const MPC = { playpause: 889, play: 887, pause: 888, stop: 890, fullscreen: 830, volup: 907, voldown: 908, mute: 909,
  subs: 956, subnext: 954, audionext: 952, nextfile: 920, prevfile: 919, close: 816 };
let mpcGet = function (p) {
  return new Promise(function (resolve, reject) {
    const req = http.request({ host: '127.0.0.1', port: MPC_PORT, path: p, method: 'GET' }, function (res) {
      const chunks = []; res.on('data', function (c) { chunks.push(c); }); res.on('end', function () { resolve(Buffer.concat(chunks).toString('utf8')); });
    });
    req.setTimeout(6000, function () { req.destroy(new Error('timeout')); });
    req.on('error', reject); req.end();
  });
};
// Before MPC-HC starts: web interface on, but only for this computer. MPC-HC rewrites its settings when it
// closes, so this is only done while it is not running (the /webport switch covers the rest).
async function mpcPrepare(exe) {
  if (!IS_WIN) return;
  try {
    const t = await execOut('tasklist.exe', ['/FI', 'IMAGENAME eq ' + path.basename(exe), '/NH'], 8000);
    if (new RegExp(path.basename(exe).replace('.', '\\.'), 'i').test(String(t || ''))) return;
    const ini = exe.replace(/\.exe$/i, '.ini');
    if (fs.existsSync(ini)) {
      let txt = fs.readFileSync(ini, 'utf8');
      ['EnableWebServer=1', 'WebServerLocalhostOnly=1', 'WebServerPort=' + MPC_PORT].forEach(function (kv) {
        const k = kv.split('=')[0], re = new RegExp('^' + k + '=.*$', 'm');
        txt = re.test(txt) ? txt.replace(re, kv) : txt.replace(/^\[Settings\]\s*$/m, '[Settings]\r\n' + kv);
      });
      fs.writeFileSync(ini, txt);
    }
    const key = 'HKCU\\Software\\MPC-HC\\MPC-HC\\Settings';
    await execOut('reg.exe', ['add', key, '/v', 'EnableWebServer', '/t', 'REG_DWORD', '/d', '1', '/f'], 8000);
    await execOut('reg.exe', ['add', key, '/v', 'WebServerLocalhostOnly', '/t', 'REG_DWORD', '/d', '1', '/f'], 8000);
    await execOut('reg.exe', ['add', key, '/v', 'WebServerPort', '/t', 'REG_DWORD', '/d', String(MPC_PORT), '/f'], 8000);
  } catch (e) { log('  MPC-HC postavke: ' + e.message); }
}
async function mpcState() {
  let html;
  try { html = await mpcGet('/variables.html'); }
  catch (e) { throw new Error('MPC-HC nije pokrenut (ili mu je isključen web pristup) — pusti film preko Jarvisa'); }
  const v = function (id) { const m = new RegExp('<p id="' + id + '">([\\s\\S]*?)</p>').exec(html); return m ? m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() : ''; };
  const st = Number(v('state'));
  return { file: v('file'), state: st === 2 ? 'playing' : st === 1 ? 'paused' : st === 0 ? 'stopped' : 'none',
    position: Math.round(Number(v('position')) / 1000) || 0, duration: Math.round(Number(v('duration')) / 1000) || 0,
    volume: Number(v('volumelevel')) || 0, muted: v('muted') === '1', subtitles: v('subtitletrack'), audio: v('audiotrack') };
}
const hms = function (t) { t = Math.max(0, Math.round(t)); return Math.floor(t / 3600) + ':' + ('0' + Math.floor(t / 60) % 60).slice(-2) + ':' + ('0' + t % 60).slice(-2); };
async function filmControl(a) {
  const act = String(a.action || 'status');
  if (act === 'status') return mpcState();
  const before = await mpcState();
  if (act === 'seek' || act === 'goto') {
    if (!before.duration) throw new Error('u MPC-HC-u nije otvoren film');
    const to = act === 'goto' ? Number(a.position) : before.position + Number(a.seconds);
    if (!isFinite(to)) throw new Error('za koliko premotati?');
    await mpcGet('/command.html?wm_command=-1&position=' + encodeURIComponent(hms(Math.min(Math.max(0, to), before.duration - 1))));
  } else if (act === 'volume') {
    await mpcGet('/command.html?wm_command=-2&volume=' + Math.max(0, Math.min(100, Math.round(Number(a.level) || 0))));
  } else if (MPC[act]) {
    await mpcGet('/command.html?wm_command=' + MPC[act]);
    if (act === 'close') return { state: 'closed' };
  } else throw new Error('nepoznata radnja ' + act);
  await new Promise(function (r) { setTimeout(r, 300); });
  return mpcState();
}
// ---------- clipboard (text only) ----------
async function clipboard(a) {
  if (!IS_WIN) throw new Error('međuspremnik radi samo na Windowsu');
  if (a.action === 'set') {
    const text = String(a.text || '');
    if (!text) throw new Error('nema teksta za međuspremnik');
    if (text.length > 100000) throw new Error('tekst je predug');
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    await psSta('Add-Type -AssemblyName System.Windows.Forms\r\n[System.Windows.Forms.Clipboard]::SetText([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String(\'' + b64 + '\')))\r\nWrite-Output OK', 20000);
    return { set: text.length };
  }
  const out = await psSta('Add-Type -AssemblyName System.Windows.Forms\r\n$t = [System.Windows.Forms.Clipboard]::GetText()\r\nWrite-Output (\'B64=\' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string]$t)))', 20000);
  const m = /B64=([A-Za-z0-9+/=]*)/.exec(String(out || ''));
  if (!m) throw new Error('međuspremnik nije moguće pročitati');
  const text = Buffer.from(m[1], 'base64').toString('utf8');
  return { text: text.slice(0, 20000), length: text.length };
}
const AUDIO = /\.(mp3|wma|wav|flac|m4a|aac|ogg)$/i;
async function playMusic(what) {
  const cfg = loadCfg();
  let src = what ? resolveFolder(what) : (cfg.music || resolveFolder('glazba'));
  if (!src) throw new Error('ne nalazim mapu s glazbom');
  if (fs.statSync(src).isFile()) { if (!AUDIO.test(src) && !/\.m3u$/i.test(src)) throw new Error('to nije glazbena datoteka'); await exec('explorer.exe', [src]); return { playing: src }; }
  const files = walk(src, function (f) { return AUDIO.test(f); }, 500, 6);
  if (!files.length) throw new Error('u mapi ' + src + ' nema glazbe');
  for (let i = files.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const x = files[i]; files[i] = files[j]; files[j] = x; }
  const pl = path.join(os.tmpdir(), 'jarvis-glazba.m3u');
  fs.writeFileSync(pl, '#EXTM3U\r\n' + files.map(function (f) { return f.path; }).join('\r\n') + '\r\n');
  await exec('explorer.exe', [pl]);
  return { playing: src, tracks: files.length };
}
function walk(root, test, limit, depth, deadline) {
  const out = [];
  const end = deadline || Date.now() + 8000;
  (function go(dir, d) {
    if (out.length >= limit || d > depth || Date.now() > end) return;
    let items; try { items = fs.readdirSync(dir); } catch (e) { return; }
    for (let i = 0; i < items.length && out.length < limit; i++) {
      const p = path.join(dir, items[i]);
      let st; try { st = fs.statSync(p); } catch (e) { continue; }
      if (st.isDirectory()) { if (!/^(\.|\$|node_modules$|AppData$)/.test(items[i])) go(p, d + 1); }
      else if (test(items[i])) out.push({ name: items[i], path: p, size: st.size, mtime: st.mtimeMs });
    }
  })(root, 0);
  return out;
}
function list(folder) {
  if (!folder) return { path: '', roots: true, items: knownFolders().map(function (r) { return { name: r.name, path: r.path, dir: true }; }) };
  const dir = resolveFolder(folder);
  if (!dir) throw new Error('mapa nije dopuštena ili ne postoji: ' + folder);
  const items = [];
  fs.readdirSync(dir).forEach(function (n) {
    if (/^(desktop\.ini|thumbs\.db|~\$)/i.test(n) || n[0] === '.' || n[0] === '$') return;
    try { const st = fs.statSync(path.join(dir, n)); items.push({ name: n, path: path.join(dir, n), dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs }); } catch (e) { /* */ }
  });
  items.sort(function (a, b) { return a.dir !== b.dir ? (a.dir ? -1 : 1) : b.mtime - a.mtime; });
  const parent = path.dirname(dir);
  return { path: dir, parent: insideRoots(parent) && parent !== dir ? parent : '', items: items.slice(0, 300), total: items.length };
}
function find(name) {
  const q = norm(name).replace(/\s+/g, ' ');
  if (q.length < 2) throw new Error('upiši barem 2 slova naziva');
  const words = q.split(' ');
  const deadline = Date.now() + 10000;
  let hits = [];
  knownFolders().forEach(function (r) {
    hits = hits.concat(walk(r.path, function (f) { const n = norm(f); return words.every(function (w) { return n.indexOf(w) >= 0; }); }, 40, 6, deadline));
  });
  hits.sort(function (a, b) { return b.mtime - a.mtime; });
  return { query: name, items: hits.slice(0, 20) };
}
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.pdf': 'application/pdf', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.zip': 'application/zip' };
async function sendFile(cfg, p) {
  const full = path.resolve(String(p || ''));
  if (!insideRoots(full)) throw new Error('ta datoteka nije u dopuštenim mapama');
  const st = fs.statSync(full);
  if (!st.isFile()) throw new Error('to nije datoteka');
  if (st.size > MAX_FILE) throw new Error('datoteka je veća od 20 MB');
  const name = path.basename(full), type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
  const r = await api(cfg, 'POST', '/agent/upload', fs.readFileSync(full), { 'Content-Type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name), 'x-file-type': type });
  return { fileId: r.id, name: name, size: st.size, type: type };
}
async function saveFile(cfg, args) {
  const r = await request(cfg, 'GET', '/agent/file?id=' + encodeURIComponent(args.fileId || ''));
  if (r.status !== 200) { let m = 'HTTP ' + r.status; try { m = JSON.parse(r.buf.toString()).msg || m; } catch (e) { /* */ } throw new Error(m); }
  const dir = path.join(folderPath('preuzimanja', 'Downloads'), 'Jarvis');
  fs.mkdirSync(dir, { recursive: true });
  let name = path.basename(String(args.name || 'datoteka')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'datoteka';
  let full = path.join(dir, name), i = 1;
  while (fs.existsSync(full)) { const ext = path.extname(name); full = path.join(dir, path.basename(name, ext) + ' (' + (i++) + ')' + ext); }
  fs.writeFileSync(full, r.buf);
  // Mark it as "from the internet" so Windows warns before running it (real Windows only: NTFS stream).
  if (process.platform === 'win32') { try { fs.writeFileSync(full + ':Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n'); } catch (e) { /* not NTFS */ } }
  const out = { path: full, size: r.buf.length };
  if (args.open && IS_WIN) {
    if (safeToOpen(full)) { await exec('explorer.exe', [full]); out.opened = true; }
    else { out.opened = false; out.note = 'Spremljeno, ali ovu vrstu datoteke ne otvaram sam (programi i skripte).'; }
  }
  return out;
}
async function screenshot(cfg) {
  if (!IS_WIN) throw new Error('samo na Windowsu');
  const out = tmp('ekran.jpg');
  const script = [
    // without DPI awareness a screen scaled to 125–150 % (usual on Windows 11) would come out cropped
    'Add-Type -TypeDefinition \'using System; using System.Runtime.InteropServices; public class JarvisDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }\'',
    '[void][JarvisDpi]::SetProcessDPIAware()',
    'Add-Type -AssemblyName System.Windows.Forms', 'Add-Type -AssemblyName System.Drawing',
    '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
    '$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
    '$g = [System.Drawing.Graphics]::FromImage($bmp)',
    '$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)',
    "$bmp.Save('" + out.replace(/'/g, "''") + "', [System.Drawing.Imaging.ImageFormat]::Jpeg)",
  ].join('\r\n');
  await ps(script, 30000);
  try {
    const buf = fs.readFileSync(out);
    const r = await api(cfg, 'POST', '/agent/upload', buf, { 'Content-Type': 'application/octet-stream', 'x-file-name': encodeURIComponent('ekran-' + os.hostname() + '.jpg'), 'x-file-type': 'image/jpeg' });
    return { fileId: r.id, name: 'ekran.jpg', size: buf.length, type: 'image/jpeg' };
  } finally { try { fs.unlinkSync(out); } catch (e) { /* */ } }
}
async function run(cfg, c) {
  const a = c.args || {};
  switch (c.type) {
    case 'status': return status();
    case 'power': await power(a.action); return { action: a.action };
    case 'media':
      if (a.action === 'set') return Object.assign({ action: 'set' }, await volume(a.level));
      if (a.action === 'get') return Object.assign({ action: 'get' }, await volume());
      await media(a.action, a.steps); return { action: a.action };
    case 'open': return open(a.target);
    case 'music': return playMusic(a.what);
    case 'video': return playVideo(a);
    case 'film': return filmControl(a);
    case 'wake': return wake(a);
    case 'net': return { net: lanInfo() };
    case 'clipboard': return clipboard(a);
    case 'programs': return { programs: Object.keys(programs()), folders: knownFolders().map(function (f) { return f.name; }) };
    case 'list': return list(a.folder);
    case 'find': return find(a.name);
    case 'send_file': return sendFile(cfg, a.path);
    case 'save_file': return saveFile(cfg, a);
    case 'screenshot': return screenshot(cfg);
    default: throw new Error('nepoznata naredba ' + c.type);
  }
}

// ---------- main loop ----------
const done = [];
let since = 0, fastUntil = 0, stopped = false, lastHb = 0, lastTick = 0;
async function tick(cfg) {
  // Every 15 minutes (and right after waking from sleep) tell the proxy "I am here" — for the weekly report.
  const now = Date.now(), hb = now - lastHb > 15 * 60000 || now - lastTick > 120000;
  lastTick = now;
  const r = await api(cfg, 'GET', '/agent/poll?since=' + since + (hb ? '&hb=1' : ''));
  if (hb) lastHb = now;
  for (const c of r.cmds || []) {
    since = Math.max(since, c.ts);
    if (done.indexOf(c.id) >= 0) continue;
    done.push(c.id); if (done.length > 200) done.shift();
    fastUntil = Date.now() + 90000;
    log('naredba ' + c.type + ' ' + JSON.stringify(c.args || {}).slice(0, 200));
    let res;
    try { res = { id: c.id, ok: true, data: await run(cfg, c) }; }
    catch (e) { res = { id: c.id, ok: false, error: String(e && e.message || e) }; log('  greška: ' + res.error); }
    try { await api(cfg, 'POST', '/agent/result', res); } catch (e) { log('  odgovor nije poslan: ' + e.message); }
  }
  return r;
}
async function loop() {
  const cfg = loadCfg();
  await initShellFolders();
  log('Jarvis PC ' + VERSION + ' radi kao "' + cfg.name + '" (' + (IS_WIN ? windowsName() : os.type()) + ').');
  since = Date.now() - 60000;
  let errors = 0;
  while (!stopped) {
    try { await tick(cfg); errors = 0; }
    catch (e) {
      errors++;
      if (e.status === 401) log('Posrednik ne prepoznaje ovo računalo: ' + e.message + ' — pokreni s --povezi za novi kod.');
      else if (errors === 1 || errors % 20 === 0) log('nema veze s posrednikom: ' + e.message);
    }
    const wait = errors ? Math.min(60000, 5000 * errors) : Date.now() < fastUntil ? 2000 : 6000;
    await new Promise(function (r) { setTimeout(r, wait); });
  }
}
function ask(q) {
  return new Promise(function (resolve) {
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    rl.question(q, function (a) { rl.close(); resolve(String(a || '').trim()); });
  });
}
async function claim(cfg, code) {
  const r = await api({ proxy: cfg.proxy }, 'POST', '/agent/claim', { code: code });
  cfg.name = r.name; cfg.key = r.key; saveCfg(cfg);
  return r;
}
function startupVbs() { return path.join(process.env.APPDATA || '', 'Microsoft\\Windows\\Start Menu\\Programs\\Startup\\Jarvis PC.vbs'); }
async function setup(cfg) {
  console.log('\n=== Jarvis PC — povezivanje ===\n');
  while (!cfg.proxy) cfg.proxy = await ask('Adresa posrednika (https://...workers.dev): ');
  for (;;) {
    const code = await ask('Upiši kod iz Jarvisa (Settings -> Računala -> Dodaj računalo): ');
    try {
      const r = await claim(cfg, code);
      console.log('\nPovezano! Ovo računalo se u Jarvisu zove "' + r.name + '".');
      break;
    } catch (e) { console.log('Nije uspjelo: ' + e.message + '\n'); }
  }
  if (IS_WIN) {
    const a = norm(await ask('Pokretati Jarvis PC automatski kad se upali računalo? (D/N): '));
    if (a[0] !== 'n') {
      const exe = process.pkg ? process.execPath : process.execPath + '" "' + __filename;
      fs.writeFileSync(startupVbs(), 'CreateObject("WScript.Shell").Run """' + exe + '"" --hidden", 0, False\r\n');
      console.log('Dodano u automatsko pokretanje.');
    }
  }
  console.log('\nGotovo. Jarvis PC sada radi. Ovaj prozor možeš smanjiti (ne zatvarati) —');
  console.log('nakon sljedećeg paljenja računala radit će skriveno, bez prozora.\n');
}
function singleInstance() { // a second copy exits quietly
  return new Promise(function (resolve) {
    const srv = net.createServer();
    srv.once('error', function () { resolve(false); });
    srv.listen(47911, '127.0.0.1', function () { resolve(true); });
  });
}
async function main() {
  const cfg = loadCfg();
  if (process.argv.indexOf('--povezi') >= 0) { delete cfg.key; delete cfg.name; }
  if (!(await singleInstance())) { if (!HIDDEN) { console.log('Jarvis PC već radi na ovom računalu.'); await new Promise(function (r) { setTimeout(r, 4000); }); } return; }
  if (!cfg.key || !cfg.name) {
    if (HIDDEN) { log('Nije povezano — pokreni jarvis-pc.exe dvoklikom.'); return; }
    await setup(cfg);
  }
  await loop();
}
if (require.main === module) main().catch(function (e) { log('greška: ' + (e && e.stack || e)); if (!HIDDEN) setTimeout(function () {}, 10000); });
module.exports = { magicPacket: magicPacket, broadcastOf: broadcastOf, ytFirst: ytFirst, run: run, tick: tick, list: list, find: find, open: open, playMusic: playMusic, status: status, knownFolders: knownFolders, insideRoots: insideRoots,
  claim: claim, loadCfg: loadCfg, saveCfg: saveCfg, parseShellFolders: parseShellFolders, initShellFolders: initShellFolders,
  _set: function (o) { if (o.exec) exec = o.exec; if (o.execOut) execOut = o.execOut; if (o.webGet) webGet = o.webGet; if (o.mpcGet) mpcGet = o.mpcGet; if (o.udpSend) udpSend = o.udpSend; if (o.win !== undefined) IS_WIN = o.win; }, _stop: function () { stopped = true; }, VERSION: VERSION };
