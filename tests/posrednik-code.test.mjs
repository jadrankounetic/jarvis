// Posrednik v6: izmjena koda preko GitHuba (/jarvis/code/*) — lažni GitHub API.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, createHmac } from 'node:crypto';
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'proxy', 'jarvis-posrednik.js'), 'utf8').replace('https://<korisnik>.github.io', 'https://example.github.io');
const tmp = join(mkdtempSync(join(tmpdir(), 'posrednik-code-')), 'w.mjs'); writeFileSync(tmp, src);
const { default: w } = await import(pathToFileURL(tmp).href);
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
const O = 'https://example.github.io', P = 'https://jarvis-tuya.x.workers.dev';
const kv = new Map();
const env = { TUYA_ID: 'tid', TUYA_SECRET: 'tsecret', GITHUB_TOKEN: 'ghtok', GITHUB_REPO: 'vlasnik/jarvis',
  JARVIS_KV: { get: async k => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); }, delete: async k => { kv.delete(k); } } };
// ---- fake GitHub ----
const log = [];
let dispatched = null, runs = [], pulls = [], prFiles = {}, refs = { 'heads/main': 'c2' };
const commits = { c1: { tree: 't1', parents: [] }, c2: { tree: 't2', parents: [{ sha: 'c1' }] } };
const contents = { 'index.html@c1': 'blob-old-index', 'tests/a.test.js@c1': 'blob-old-a' };
let newTree = null, newCommit = null, merges = [];
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url)); const m = init.method || 'GET'; const b = init.body ? JSON.parse(init.body) : null;
  const R = (o, s = 200) => new Response(o === null ? null : JSON.stringify(o), { status: s });
  if (u.host !== 'api.github.com') throw new Error('unexpected ' + url);
  log.push({ m, p: u.pathname + u.search, h: init.headers, b });
  if (init.headers.Authorization !== 'Bearer ghtok' || !init.headers['User-Agent']) return R({ message: 'Bad credentials' }, 401);
  const p = u.pathname.replace('/repos/vlasnik/jarvis', '');
  if (p === '/actions/workflows/jarvis-izmjena.yml/dispatches' && m === 'POST') { dispatched = b; return R(null, 204); }
  if (p === '/actions/workflows/jarvis-izmjena.yml/runs') return R({ workflow_runs: runs });
  if (p === '/pulls' && m === 'GET') { const head = u.searchParams.get('head'); return R(pulls.filter(x => 'vlasnik:' + x.head.ref === head)); }
  let mm = /^\/pulls\/(\d+)\/files$/.exec(p); if (mm) return R(prFiles[mm[1]] || []);
  mm = /^\/pulls\/(\d+)\/merge$/.exec(p);
  if (mm && m === 'PUT') { const pr = pulls.find(x => x.number === +mm[1]); merges.push(b); pr.state = 'closed'; pr.merged_at = 'now'; pr.merge_commit_sha = 'c2'; return R({ sha: 'c2', merged: true }); }
  mm = /^\/pulls\/(\d+)$/.exec(p);
  if (mm && m === 'PATCH') { pulls.find(x => x.number === +mm[1]).state = b.state; return R({}); }
  mm = /^\/git\/refs\/heads\/(.+)$/.exec(p);
  if (mm && m === 'DELETE') { refs['deleted:' + mm[1]] = true; return R(null, 204); }
  if (mm && m === 'PATCH') { refs['heads/' + mm[1]] = b.sha; return R({}); }
  if (p === '/git/ref/heads/main') return R({ object: { sha: refs['heads/main'] } });
  mm = /^\/git\/commits\/(\w+)$/.exec(p); if (mm) return R({ sha: mm[1], tree: { sha: commits[mm[1]].tree }, parents: commits[mm[1]].parents });
  mm = /^\/contents\/(.+)$/.exec(p);
  if (mm) { const k = decodeURIComponent(mm[1]) + '@' + u.searchParams.get('ref'); return contents[k] ? R({ sha: contents[k] }) : R({ message: 'Not Found' }, 404); }
  if (p === '/git/trees' && m === 'POST') { newTree = b; return R({ sha: 't3' }); }
  if (p === '/git/commits' && m === 'POST') { newCommit = b; commits.c3 = { tree: 't3', parents: [{ sha: b.parents[0] }] }; return R({ sha: 'c3' }); }
  return R({ message: 'Not Found ' + p }, 404);
};
async function jreq(method, path, body, secret = 'tsecret') {
  const t = String(Date.now()), b = body ? JSON.stringify(body) : '';
  const sign = createHmac('sha256', secret).update([t, method, path, createHash('sha256').update(b).digest('hex')].join('\n')).digest('hex').toUpperCase();
  const r = await w.fetch(new Request(P + path, { method, body: b || undefined, headers: { Origin: O, 'x-jarvis-t': t, 'x-jarvis-sign': sign, 'Content-Type': 'application/json' } }), env);
  return { status: r.status, j: await r.json() };
}
let x = await jreq('GET', '/jarvis/ping');
pass(x.j.result.version === 17 && x.j.result.code === true, 'Ping: v17, izmjena koda postavljena');
x = await jreq('POST', '/jarvis/code/request', { text: 'dodaj sat' }, 'krivo');
pass(x.status === 401 && !dispatched, 'Bez Jarvisovog potpisa nema izmjene koda');
x = await jreq('POST', '/jarvis/code/request', { text: 'dodaj sat na ekran' });
const id = x.j.result && x.j.result.id;
pass(x.j.success && /^[a-z0-9]{4,20}$/.test(id) && dispatched && dispatched.ref === 'main' && dispatched.inputs.zahtjev === 'dodaj sat na ekran' && dispatched.inputs.id === id, 'Zahtjev pokreće GitHub workflow (main, zahtjev, oznaka)');
pass(log[0].h['X-GitHub-Api-Version'] && log[0].h.Accept === 'application/vnd.github+json', 'GitHub API zaglavlja');
x = await jreq('GET', '/jarvis/code/status?id=' + id);
pass(x.j.result.state === 'queued', 'Prije pokretanja: čeka');
runs = [{ display_title: 'Jarvis izmjena drugo', status: 'completed', conclusion: 'failure' }, { display_title: 'Jarvis izmjena ' + id, status: 'in_progress', html_url: 'https://gh/run/1' }];
x = await jreq('GET', '/jarvis/code/status?id=' + id);
pass(x.j.result.state === 'running' && x.j.result.run_url === 'https://gh/run/1', 'Workflow radi: "running" s poveznicom (pronađen po oznaci)');
runs[1].status = 'completed'; runs[1].conclusion = 'failure';
x = await jreq('GET', '/jarvis/code/status?id=' + id);
pass(x.j.result.state === 'failed' && x.j.result.conclusion === 'failure', 'Testovi pali: "failed"');
x = await jreq('POST', '/jarvis/code/approve', { id });
pass(!x.j.success && /nije spremna/.test(x.j.msg) && !merges.length, 'Neuspjela izmjena se ne može odobriti');
// a second request that passes
x = await jreq('POST', '/jarvis/code/request', { text: 'dodaj šalu dana' });
const id2 = x.j.result.id;
pulls.push({ number: 7, state: 'open', html_url: 'https://gh/pr/7', body: 'Sažetak izmjene', head: { ref: 'jarvis-izmjena-' + id2, sha: 'h7' } });
prFiles[7] = [{ filename: 'index.html', additions: 10, deletions: 2, status: 'modified' }, { filename: 'tests/a.test.js', additions: 5, deletions: 0, status: 'modified' }, { filename: 'tests/novi.test.js', additions: 20, deletions: 0, status: 'added' }];
x = await jreq('GET', '/jarvis/code/status?id=' + id2);
pass(x.j.result.state === 'ready' && x.j.result.number === 7 && x.j.result.summary === 'Sažetak izmjene' && x.j.result.files.length === 3 && x.j.result.allowed, 'Pull request postoji: "ready", sažetak, datoteke');
x = await jreq('GET', '/jarvis/code/list');
pass(x.j.result.length === 2 && x.j.result[0].id === id2 && x.j.result[0].state === 'ready' && x.j.result[1].state === 'failed', 'Popis izmjena (najnovija prva)');
// a PR touching a forbidden file is never merged
prFiles[7].push({ filename: 'proxy/jarvis-posrednik.js', additions: 1, deletions: 0 });
x = await jreq('POST', '/jarvis/code/approve', { id: id2 });
pass(!x.j.success && /nedopuštene datoteke: proxy\/jarvis-posrednik\.js/.test(x.j.msg) && !merges.length, 'Izmjena koja dira posrednik se ne odobrava');
prFiles[7].pop();
x = await jreq('POST', '/jarvis/code/approve', { id: id2 });
pass(x.j.success && x.j.result.state === 'merged' && merges[0].merge_method === 'squash' && merges[0].sha === 'h7' && refs['deleted:jarvis-izmjena-' + id2], 'Odobrenje: squash merge točno pregledanog commita, grana obrisana');
x = await jreq('GET', '/jarvis/code/status?id=' + id2);
pass(x.j.result.state === 'merged', 'Nakon odobrenja: "merged"');
// rollback: changed files back to their blobs before the merge; the new test file removed
x = await jreq('POST', '/jarvis/code/rollback', { id: id2 });
const t = newTree && Object.fromEntries(newTree.tree.map(e => [e.path, e.sha]));
pass(x.j.success && x.j.result.state === 'rolled_back' && newTree.base_tree === 't2' && t['index.html'] === 'blob-old-index' && t['tests/a.test.js'] === 'blob-old-a' && t['tests/novi.test.js'] === null,
  'Vraćanje: datoteke kakve su bile prije izmjene, nova datoteka uklonjena');
pass(newCommit.parents[0] === 'c2' && refs['heads/main'] === 'c3' && /Vraćena izmjena/.test(newCommit.message), 'Vraćanje je novi commit na main (povijest ostaje)');
x = await jreq('POST', '/jarvis/code/rollback', { id: id2 });
pass(!x.j.success, 'Ista izmjena se ne vraća dvaput');
x = await jreq('POST', '/jarvis/code/reject', { id: id });
pass(x.j.success && x.j.result.state === 'rejected', 'Odbijanje');
x = await jreq('GET', '/jarvis/code/status?id=../../x');
pass(!x.j.success && /neispravna oznaka/.test(x.j.msg), 'Neispravna oznaka se odbija');
const env2 = { ...env, GITHUB_TOKEN: '' };
const t2 = String(Date.now()), s2 = createHmac('sha256', 'tsecret').update([t2, 'GET', '/jarvis/code/list', createHash('sha256').update('').digest('hex')].join('\n')).digest('hex').toUpperCase();
const r2 = await (await w.fetch(new Request(P + '/jarvis/code/list', { headers: { Origin: O, 'x-jarvis-t': t2, 'x-jarvis-sign': s2 } }), env2)).json();
pass(!r2.success && /GITHUB_TOKEN/.test(r2.msg), 'Bez GitHub tajni: jasna poruka');

// ---- v12: jaka lozinka (tajna JARVIS_PASSWORD) ----
const kv3 = new Map();
const env3 = { ...env, JARVIS_PASSWORD: 'Dugacka-Lozinka-2026', JARVIS_KV: { get: async k => kv3.get(k) ?? null, put: async (k, v) => { kv3.set(k, v); }, delete: async k => { kv3.delete(k); } } };
async function areq(method, path, body, pw, e = env3) {
  const t = String(Date.now()), b = body ? JSON.stringify(body) : '';
  const sign = createHmac('sha256', 'tsecret').update([t, method, path, createHash('sha256').update(b).digest('hex')].join('\n')).digest('hex').toUpperCase();
  const headers = { Origin: O, 'x-jarvis-t': t, 'x-jarvis-sign': sign, 'Content-Type': 'application/json' };
  if (pw != null) headers['x-jarvis-pw'] = encodeURIComponent(pw);
  return (await w.fetch(new Request(P + path, { method, body: b || undefined, headers }), e)).json();
}
let a = await areq('GET', '/jarvis/ping');
pass(a.result.admin === true && a.result.adminShort === false, 'Ping javlja da je jaka lozinka postavljena');
a = await areq('POST', '/jarvis/code/approve', { id: 'x1' });
pass(!a.success && /treba jaka lozinka/.test(a.msg) && !kv3.has('auth_fail'), 'Odobrenje bez jake lozinke: odbijeno (i ne broji se kao pokušaj)');
a = await areq('POST', '/jarvis/code/request', { text: 'zahtjev bez lozinke' });
const badReq = await areq('POST', '/jarvis/code/request', { text: 'zahtjev s krivom' }, 'kriva');
pass(!a.success && /treba jaka lozinka/.test(a.msg) && !badReq.success && !(dispatched && /zahtjev (bez|s)/.test(dispatched.inputs.zahtjev)), 'Zahtjev za izmjenu koda bez jake lozinke ili s krivom ne stiže do GitHuba');
kv3.delete('auth_fail');
a = await areq('POST', '/jarvis/pc/pair', { name: 'Radno' });
pass(!a.success && /jaka lozinka/.test(a.msg) && !kv3.has('pc:Radno'), 'Dodavanje računala bez jake lozinke: odbijeno');
a = await areq('DELETE', '/jarvis/pc?name=Radno');
pass(!a.success && /jaka lozinka/.test(a.msg), 'Uklanjanje računala bez jake lozinke: odbijeno');
a = await areq('POST', '/jarvis/code/rollback', { id: 'x1' }, '1234');
pass(!a.success && a.msg === 'pogrešna jaka lozinka', 'Vraćanje s pogrešnom lozinkom: odbijeno');
a = await areq('POST', '/jarvis/auth/check', null, 'Dugacka-Lozinka-2026');
pass(a.success && a.result.ok === true && !kv3.has('auth_fail'), 'Točna lozinka prolazi i briše brojač pogrešaka');
a = await areq('POST', '/jarvis/pc/pair', { name: 'Radno' }, 'Dugacka-Lozinka-2026');
pass(a.success && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(a.result.code), 'Dodavanje računala s točnom lozinkom radi');
a = await areq('GET', '/jarvis/code/list');
pass(a.success, 'Obične radnje (popis izmjena) ne traže jaku lozinku');
for (let i = 0; i < 5; i++) a = await areq('POST', '/jarvis/auth/check', null, 'kriva' + i);
a = await areq('POST', '/jarvis/auth/check', null, 'Dugacka-Lozinka-2026');
pass(!a.success && /previše pogrešnih pokušaja/.test(a.msg), 'Nakon 5 pogrešnih pokušaja i točna lozinka čeka 15 minuta');
const st3 = JSON.parse(kv3.get('auth_fail')); kv3.set('auth_fail', JSON.stringify({ ...st3, until: Date.now() - 1000, at: Date.now() - 16 * 60000 }));
a = await areq('POST', '/jarvis/auth/check', null, 'Dugacka-Lozinka-2026');
pass(a.success, 'Nakon isteka pauze točna lozinka opet radi');
a = await areq('GET', '/jarvis/ping', null, null, { ...env3, JARVIS_PASSWORD: 'kratka' });
pass(a.result.adminShort === true, 'Ping upozorava na lozinku kraću od 10 znakova');
a = await areq('POST', '/jarvis/pc/pair', { name: 'Staro' }, null, { ...env3, JARVIS_PASSWORD: '' });
pass(a.success, 'Dok tajna nije postavljena, posrednik radi kao prije');
