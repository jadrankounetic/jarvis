// Jarvis posrednik v2 (Cloudflare Worker)
// 1) Tuya: prosljeđuje Jarvisove potpisane zahtjeve (preglednik ne smije izravno — CORS).
// 2) Raspored: pamti timere (KV) i izvršava ih svake minute (Cron) — i kad je Jarvis zatvoren.
// 3) hOn (Haier klima): prijava tvojim hOn računom i slanje naredbi klimi.
// Potrebno na Cloudflareu: KV veza JARVIS_KV, tajne TUYA_ID, TUYA_SECRET, HON_EMAIL, HON_PASSWORD, Cron "* * * * *".
const ALLOWED_ORIGINS = ['https://<korisnik>.github.io'];
const TUYA_HOST = /^https:\/\/openapi(-[a-z]+)?\.tuya(eu|us|cn|in)\.com$/;
const PASS = ['client_id', 'sign', 't', 'sign_method', 'access_token', 'nonce', 'content-type'];
const VERSION = 3; // 3: Cron writes KV only every ~10 min (free KV: 1000 writes/day)

// hOn (kao službena aplikacija; prema otvorenom projektu pyhOn)
const HON_API = 'https://api-iot.he.services';
const HON_KEY = 'GRCqFhC6Gk@ikWXm1RmnSmX1cm,MxY-configuration';
const HON_APP = '2.27.9';
const HON_MOBILE = 'pyhOn';
const HON_UA = 'Chrome/999.999.999.999';

const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg))).toUpperCase();
}
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const json = (o, status, cors) => new Response(JSON.stringify(o), { status: status || 200, headers: { ...(cors || {}), 'Content-Type': 'application/json' } });

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (!ALLOWED_ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403 });
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': PASS.join(', ') + ', x-tuya-base, x-jarvis-t, x-jarvis-sign',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    if (url.pathname.startsWith('/jarvis/')) {
      const body = ['GET', 'HEAD'].includes(request.method) ? '' : await request.text();
      try {
        const who = await checkJarvis(request, env, url, body);
        if (who) return json({ success: false, msg: who }, 401, cors);
        return json(await jarvisRoute(request.method, url, body ? JSON.parse(body) : null, env), 200, cors);
      } catch (e) {
        return json({ success: false, msg: String(e && e.message || e) }, 200, cors);
      }
    }
    // Tuya passthrough (unchanged from v1)
    const base = request.headers.get('X-Tuya-Base') || '';
    if (!TUYA_HOST.test(base)) return json({ success: false, code: 400, msg: 'bad X-Tuya-Base' }, 400, cors);
    const headers = new Headers();
    for (const h of PASS) { const v = request.headers.get(h); if (v !== null) headers.set(h, v); }
    const init = { method: request.method, headers };
    if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.text();
    const r = await fetch(base + url.pathname + url.search, init);
    return new Response(await r.text(), { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDue(env, Date.now()));
  },
};

// Only Jarvis may use /jarvis/*: it signs each request with the Tuya Access Secret both sides know.
async function checkJarvis(request, env, url, body) {
  if (!env.TUYA_SECRET) return 'TUYA_SECRET nije postavljen na Cloudflareu';
  const t = request.headers.get('x-jarvis-t') || '', sign = request.headers.get('x-jarvis-sign') || '';
  if (!/^\d{13}$/.test(t) || Math.abs(Date.now() - Number(t)) > 5 * 60000) return 'neispravno vrijeme zahtjeva';
  const expect = await hmac(env.TUYA_SECRET, [t, request.method, url.pathname + url.search, await sha256(body)].join('\n'));
  return sign === expect ? '' : 'neispravan potpis (Access Secret u Jarvisu i na Cloudflareu nije isti)';
}

async function jarvisRoute(method, url, body, env) {
  const p = url.pathname;
  if (p === '/jarvis/ping') {
    return { success: true, result: { version: VERSION, kv: !!env.JARVIS_KV, tuya: !!(env.TUYA_ID && env.TUYA_SECRET), hon: !!(env.HON_EMAIL && env.HON_PASSWORD),
      cron: env.JARVIS_KV ? Number(await env.JARVIS_KV.get('cron_at')) || 0 : 0 } };
  }
  if (p === '/jarvis/timers') {
    if (!env.JARVIS_KV) throw new Error('KV baza JARVIS_KV nije povezana');
    const list = await kvGet(env, 'timers', []);
    if (method === 'GET') return { success: true, result: { timers: list, log: await kvGet(env, 'log', []) } };
    if (method === 'POST') {
      const t = body || {};
      if (!t.id || !t.kind || !(t.at || (t.repeat && t.time && t.loops))) throw new Error('neispravan timer');
      await env.JARVIS_KV.put('timers', JSON.stringify([...list.filter(x => x.id !== t.id), { ...t, created: Date.now() }]));
      return { success: true, result: true };
    }
    if (method === 'DELETE') {
      const ids = (url.searchParams.get('id') || '').split(',');
      await env.JARVIS_KV.put('timers', JSON.stringify(list.filter(x => !ids.includes(x.id))));
      return { success: true, result: true };
    }
  }
  if (p === '/jarvis/hon/devices') return { success: true, result: await honDevices(env, url.searchParams.get('refresh') === '1') };
  if (p === '/jarvis/hon/set' && method === 'POST') return { success: true, result: await honSet(env, body || {}) };
  throw new Error('nepoznata putanja ' + p);
}

async function kvGet(env, key, def) {
  try { const v = await env.JARVIS_KV.get(key); return v ? JSON.parse(v) : def; } catch { return def; }
}

// ---------- Schedule ----------
function localParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/Zagreb', weekday: 'short', hour: '2-digit', minute: '2-digit', year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23' });
  const o = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { hm: `${o.hour}:${o.minute}`, day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday), date: `${o.year}${o.month}${o.day}` };
}
async function runDue(env, now) {
  if (!env.JARVIS_KV) return;
  // Free KV allows 1000 writes a day — the "Cron is alive" mark is written only every ~10 minutes.
  const last = Number(await env.JARVIS_KV.get('cron_at')) || 0;
  if (now - last > 9 * 60000) { try { await env.JARVIS_KV.put('cron_at', String(now)); } catch {} } // never let the mark block the timers
  const list = await kvGet(env, 'timers', []);
  if (!list.length) return;
  const keep = [], log = [];
  let changed = false;
  for (const t of list) {
    let due = false;
    if (t.repeat) {
      const lp = localParts(now, t.tz);
      const stamp = lp.date + ' ' + lp.hm;
      if (t.loops[lp.day] === '1' && lp.hm === t.time && t.lastRun !== stamp) { due = true; t.lastRun = stamp; changed = true; }
      keep.push(t);
    } else if (t.at <= now) {
      due = now - t.at < 15 * 60000; // more than 15 min late (Cloudflare outage): skip rather than surprise
      changed = true;
      if (!due) log.push({ t: now, id: t.id, label: t.label, ok: false, msg: 'preskočeno — prekasno' });
    } else keep.push(t);
    if (!due) continue;
    try { await runTimer(env, t); log.push({ t: now, id: t.id, label: t.label, ok: true, msg: t.desc || '' }); }
    catch (e) { log.push({ t: now, id: t.id, label: t.label, ok: false, msg: String(e.message || e) }); }
  }
  if (changed) await env.JARVIS_KV.put('timers', JSON.stringify(keep));
  if (log.length) await env.JARVIS_KV.put('log', JSON.stringify([...log, ...await kvGet(env, 'log', [])].slice(0, 30)));
}
async function runTimer(env, t) {
  if (t.kind === 'tuya') {
    if (!TUYA_HOST.test(t.base || '')) throw new Error('bad Tuya base');
    await tuyaCall(env, t.base, 'POST', `/v1.0/iot-03/devices/${t.devId}/commands`, { commands: t.commands });
  } else if (t.kind === 'hon') {
    await honSet(env, t.hon || {});
  } else throw new Error('nepoznata vrsta timera');
}

// ---------- Tuya (for the schedule) ----------
async function tuyaSigned(env, base, method, path, body, token) {
  const bodyStr = body ? JSON.stringify(body) : '';
  const t = String(Date.now());
  const sts = [method, await sha256(bodyStr), '', path].join('\n');
  const headers = { client_id: env.TUYA_ID, sign: await hmac(env.TUYA_SECRET, env.TUYA_ID + (token || '') + t + sts), t, sign_method: 'HMAC-SHA256' };
  if (token) headers.access_token = token;
  if (bodyStr) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + path, { method, headers, body: bodyStr || undefined });
  return r.json();
}
async function tuyaCall(env, base, method, path, body) {
  if (!env.TUYA_ID || !env.TUYA_SECRET) throw new Error('TUYA_ID / TUYA_SECRET nisu postavljeni');
  const tok = await tuyaSigned(env, base, 'GET', '/v1.0/token?grant_type=1');
  if (!tok.success) throw new Error(`Tuya token: ${tok.code} ${tok.msg || ''}`);
  const j = await tuyaSigned(env, base, method, path, body, tok.result.access_token);
  if (!j.success) throw new Error(`Tuya: ${j.code} ${j.msg || ''}`);
  return j.result;
}

// ---------- hOn ----------
async function honFetch(env, path, opts, auth) {
  const headers = { 'user-agent': HON_UA, 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (auth) { headers['cognito-token'] = auth.cognito; headers['id-token'] = auth.id; }
  const r = await fetch(HON_API + path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { status: r.status, json: j || {} };
}
async function honLogin(env, reuse) {
  if (!env.HON_EMAIL || !env.HON_PASSWORD) throw new Error('HON_EMAIL / HON_PASSWORD nisu postavljeni na Cloudflareu');
  const tokenFrom = async (sessionId, verifier) => {
    const r = await honFetch(env, '/ciam/token', { method: 'POST', headers: { 'x-api-key': HON_KEY }, body: { session_id: sessionId, code_verifier: verifier } });
    const tk = (r.json && r.json.tokens) || {};
    if (r.status !== 200 || !tk.cognito_token || !tk.id_token) return null;
    return { cognito: tk.cognito_token, id: tk.id_token, session: sessionId, verifier, at: Date.now() };
  };
  if (reuse && reuse.session && reuse.verifier) { const a = await tokenFrom(reuse.session, reuse.verifier); if (a) return a; }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
  const q = new URLSearchParams({ username: env.HON_EMAIL, password: env.HON_PASSWORD, code_challenge: challenge });
  const r = await honFetch(env, '/ciam/authorize?' + q, { headers: { 'x-api-key': HON_KEY } });
  const sid = r.json && r.json.session_id;
  if (r.status !== 200 || !sid) throw new Error(`hOn prijava nije uspjela (HTTP ${r.status}) — provjeri HON_EMAIL i HON_PASSWORD`);
  const a = await tokenFrom(sid, verifier);
  if (!a) throw new Error('hOn nije izdao token');
  return a;
}
let memAuth = null;
async function honAuth(env, force) {
  let a = memAuth || (env.JARVIS_KV ? await kvGet(env, 'hon_auth', null) : null);
  if (force || !a || Date.now() - a.at > 7 * 3600000) {
    a = await honLogin(env, force ? null : a);
    memAuth = a;
    if (env.JARVIS_KV) await env.JARVIS_KV.put('hon_auth', JSON.stringify(a));
  }
  memAuth = a;
  return a;
}
async function honReq(env, path, opts) { // retries once with a fresh login on 401/403
  let a = await honAuth(env, false);
  let r = await honFetch(env, path, opts || {}, a);
  if (r.status === 401 || r.status === 403) { a = await honAuth(env, true); r = await honFetch(env, path, opts || {}, a); }
  if (r.status >= 400) throw new Error(`hOn ${path.split('?')[0]}: HTTP ${r.status}`);
  return r.json;
}
const appCode = a => a.code || (String(a.serialNumber || '').length < 18 ? String(a.serialNumber || '').slice(0, 8) : String(a.serialNumber).slice(0, 11));
async function honAppliances(env, refresh) {
  const cached = !refresh && env.JARVIS_KV ? await kvGet(env, 'hon_appliances', null) : null;
  if (cached && Date.now() - cached.at < 24 * 3600000) return cached.list;
  const j = await honReq(env, '/unified-api/v1/view/appliance-list', { method: 'POST', body: { deviceId: HON_MOBILE } });
  const apps = (((j.modules || {}).applianceList || {}).payload || {}).appliances || [];
  const list = [];
  for (const a of apps) {
    if (!a.macAddress) continue;
    const item = { mac: a.macAddress, type: a.applianceTypeName || '', name: a.nickName || a.modelName || a.macAddress, model: a.modelName || '', modelId: a.applianceModelId, code: appCode(a),
      eepromId: a.eepromId, fwVersion: a.fwVersion, series: a.series };
    if (item.type === 'AC') {
      const q = new URLSearchParams({ applianceType: 'AC', applianceModelId: String(a.applianceModelId || ''), macAddress: a.macAddress, os: 'android', appVersion: HON_APP, code: item.code });
      if (a.eepromId) q.set('firmwareId', a.eepromId);
      if (a.fwVersion) q.set('fwVersion', a.fwVersion);
      if (a.series) q.set('series', a.series);
      const c = await honReq(env, '/commands/v1/retrieve?' + q);
      const pl = (c && c.payload) || {};
      if (pl.resultCode !== '0') throw new Error('hOn: naredbe klime nisu dostupne');
      item.options = (pl.applianceModel || {}).options || {};
      item.commands = { settings: pickCommand(pl.settings), stopProgram: pickCommand(pl.stopProgram) };
    }
    list.push(item);
  }
  if (env.JARVIS_KV) await env.JARVIS_KV.put('hon_appliances', JSON.stringify({ at: Date.now(), list }));
  return list;
}
// A command is { description, protocolType, parameters: {...}, ancillaryParameters: {...} }; categories nest one level deeper.
function pickCommand(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.description !== undefined && data.protocolType !== undefined) return data;
  if (data.setParameters && pickCommand(data.setParameters)) return pickCommand(data.setParameters);
  for (const v of Object.values(data)) { const c = pickCommand(v); if (c) return c; }
  return null;
}
const cleanEnum = v => String(v).replace(/^\[|\]$/g, '').replace(/\|/g, '_').toLowerCase();
const strNum = v => { const n = Number(String(v).replace(',', '.')); return Number.isInteger(n) ? String(n) : String(n); };
// Builds the values the app would send: defaults → current state → requested changes.
function buildGroup(group, shadow, changes) {
  const out = {};
  for (const [name, d] of Object.entries(group || {})) {
    if (!d || typeof d !== 'object' || !['range', 'enum', 'fixed'].includes(d.typology)) continue;
    let value, has = 'defaultValue' in d || 'fixedValue' in d;
    if (d.typology === 'fixed') value = d.fixedValue !== undefined && d.fixedValue !== '' ? String(d.fixedValue) : '0';
    else if (d.typology === 'enum') value = String(d.defaultValue || '0');
    else value = strNum(d.defaultValue !== undefined ? d.defaultValue : (d.minimumValue || 0));
    const ok = v => {
      if (d.typology === 'enum') return (d.enumValues || []).map(cleanEnum).includes(cleanEnum(v)) || cleanEnum(v) === cleanEnum(d.defaultValue || '');
      if (d.typology === 'range') { const n = Number(v), lo = Number(d.minimumValue || 0), hi = Number(d.maximumValue || 0), st = Number(d.incrementValue || 1) || 1; return n >= lo && n <= hi && Math.abs(((n - lo) * 100) % (st * 100)) < 1e-6; }
      return true;
    };
    const cur = shadow && shadow[name] && shadow[name].parNewVal;
    if (cur != null && cur !== '' && d.typology !== 'fixed' && ok(cur)) { value = d.typology === 'range' ? strNum(cur) : String(cur); has = true; }
    if (changes && name in changes) {
      if (!ok(changes[name])) throw new Error(`${name}: vrijednost ${changes[name]} nije dopuštena`);
      value = d.typology === 'range' ? strNum(changes[name]) : String(changes[name]); has = true;
    }
    if (d.mandatory || has) out[name] = value;
  }
  return out;
}
async function honContext(env, mac) {
  const q = new URLSearchParams({ macAddress: mac, applianceType: 'AC', category: 'CYCLE' });
  return ((await honReq(env, '/commands/v1/context?' + q)) || {}).payload || {};
}
function acState(ctx) {
  const p = (ctx.shadow || {}).parameters || {};
  const v = k => (p[k] && p[k].parNewVal !== undefined ? p[k].parNewVal : null);
  const num = k => (v(k) === null || v(k) === '' ? null : Number(v(k)));
  return { online: ((ctx.lastConnEvent || {}).category || '') !== 'DISCONNECTED', on: v('onOffStatus') === '1', mode: num('machMode'), temp: num('tempSel'), room: num('tempIndoor'), fan: num('windSpeed') };
}
async function honDevices(env, refresh) {
  const apps = await honAppliances(env, refresh);
  const out = [];
  for (const a of apps) {
    const item = { mac: a.mac, type: a.type, name: a.name, model: a.model };
    if (a.type === 'AC') {
      const s = (a.commands.settings || {}).parameters || {};
      item.limits = { min: Number((s.tempSel || {}).minimumValue || 16), max: Number((s.tempSel || {}).maximumValue || 30), modes: ((s.machMode || {}).enumValues || []).map(cleanEnum) };
      try { item.state = acState(await honContext(env, a.mac)); } catch (e) { item.error = e.message; }
    }
    out.push(item);
  }
  return out;
}
async function honSend(env, app, name, cmd, parameters) {
  const now = new Date().toISOString();
  const anc = buildGroup(cmd.ancillaryParameters, null, null); delete anc.programRules;
  const body = {
    macAddress: app.mac, timestamp: now, commandName: name, transactionId: `${app.mac}_${now}`,
    applianceOptions: app.options || {},
    device: { appVersion: HON_APP, mobileId: HON_MOBILE, osVersion: 999, deviceModel: HON_MOBILE, mobileOs: 'android' },
    attributes: { channel: 'mobileApp', origin: 'standardProgram', energyLabel: '0' },
    ancillaryParameters: anc, parameters, applianceType: app.type,
  };
  const j = await honReq(env, '/commands/v1/send', { method: 'POST', body });
  if (((j || {}).payload || {}).resultCode !== '0') throw new Error('hOn nije prihvatio naredbu' + (j && j.payload && j.payload.resultCode ? ` (kod ${j.payload.resultCode})` : ''));
}
// body: { mac?, on?: bool, mode?: 0..6, temp?: number, fan?: number }
async function honSet(env, body) {
  const apps = (await honAppliances(env, false)).filter(a => a.type === 'AC');
  const app = body.mac ? apps.find(a => a.mac === body.mac) : apps[0];
  if (!app) throw new Error('U hOn računu nema klime');
  const ctx = await honContext(env, app.mac);
  const shadow = (ctx.shadow || {}).parameters || {};
  const settings = app.commands.settings;
  if (!settings) throw new Error('hOn: klima nema naredbu "settings"');
  if (body.on === false) {
    const stop = app.commands.stopProgram;
    if (stop) await honSend(env, app, 'stopProgram', stop, buildGroup(stop.parameters, shadow, null));
    else await honSend(env, app, 'settings', settings, buildGroup(settings.parameters, shadow, { onOffStatus: '0' }));
    return { ...acState(ctx), on: false };
  }
  const changes = { onOffStatus: '1' };
  if (body.mode !== undefined && body.mode !== null) changes.machMode = String(body.mode);
  if (body.temp !== undefined && body.temp !== null) changes.tempSel = String(body.temp);
  if (body.fan !== undefined && body.fan !== null) changes.windSpeed = String(body.fan);
  await honSend(env, app, 'settings', settings, buildGroup(settings.parameters, shadow, changes));
  const st = acState(ctx);
  return { ...st, on: true, mode: changes.machMode !== undefined ? Number(changes.machMode) : st.mode, temp: changes.tempSel !== undefined ? Number(changes.tempSel) : st.temp, fan: changes.windSpeed !== undefined ? Number(changes.windSpeed) : st.fan };
}
