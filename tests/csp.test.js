// Zaštita stranica (CSP): otisak skripte mora odgovarati, a u stranicama nema koda koji bi zaštita blokirala.
const fs = require('fs');
const path = require('path');
const { PAGES, withCsp } = require('../tools/csp.js');
const pass = (c, m) => console.log((c ? 'PASS' : 'FAIL') + ' — ' + m);
for (const p of PAGES) {
  const html = fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  pass(withCsp(p, html) === html, `${p}: otisak skripte odgovara (ako ne: node tools/csp.js)`);
  const m = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html), csp = m ? m[1] : '';
  pass(m && m.index < html.indexOf('<script') && !/script-src[^;]*'unsafe-(inline|eval)'/.test(csp) && /base-uri 'none'/.test(csp), `${p}: zaštita je prije prve skripte i ne dopušta ubačeni kod`);
  pass(!/<[a-z][^<>]*\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script>[\s\S]*<\/script>/, '')) && !/href="javascript:/i.test(html), `${p}: nema koda u atributima`);
}
const changed = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace("'use strict'", "'use strict' ").replace('JARVIS_VERSION =', 'JARVIS_VERSION  =');
pass(withCsp('index.html', changed) !== changed, 'Izmjena skripte bez osvježenog otiska se otkriva');
const wf = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'jarvis-izmjena.yml'), 'utf8');
const [first, second] = [wf.slice(0, wf.indexOf('  prijedlog:')), wf.slice(wf.indexOf('  prijedlog:'))];
pass(/persist-credentials: false/.test(first) && /contents: read/.test(first) && !/: write/.test(first) && !/github\.token/.test(first), 'GitHub: posao u kojem Claude radi nema pravo pisanja ni token');
pass(/contents: write/.test(second) && !/\bnode \b|npm |run-all|ANTHROPIC/.test(second), 'GitHub: posao koji smije pisati ne pokreće ništa iz izmjene');
pass([...wf.matchAll(/uses: \S+@(\S+)/g)].every(x => /^[0-9a-f]{40}$/.test(x[1])) && /claude-code@\d+\.\d+\.\d+/.test(wf) && /node tools\/csp\.js/.test(first), 'GitHub: točne verzije alata; otisak skripte se osvježava');
pass(!fs.existsSync(path.join(__dirname, '..', 'backups')), 'Stare verzije nisu na javnoj stranici');
