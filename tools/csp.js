// Content-Security-Policy za Jarvisove stranice.
// Preglednik izvršava samo skriptu čiji je otisak (sha256) upisan u stranici, pa ubačeni kod ne može raditi.
// Nakon SVAKE izmjene skripte u index.html, shop.html, ekran.html ili rollback.html pokreni:  node tools/csp.js
// (GitHub obrazac to radi sam; test tests/csp.test.js pada ako je otisak zastario.)   Samo provjera: node tools/csp.js --check
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const GOOGLE = 'https://accounts.google.com';
// connect-src stays "https:" on purpose: addresses of the proxy, the cloud and the utilities database are typed in by the user.
const PAGES = {
  'index.html': h => `default-src 'none'; script-src ${h} ${GOOGLE}/gsi/; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${GOOGLE}/gsi/; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' https: data: blob:; frame-src https://maps.google.com https://www.google.com ${GOOGLE}; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'`,
  'shop.html': h => `default-src 'none'; script-src ${h}; style-src 'unsafe-inline'; img-src 'self'; connect-src https:; base-uri 'none'; form-action 'none'`,
  'ekran.html': h => `default-src 'none'; script-src ${h}; style-src 'unsafe-inline'; img-src 'self'; connect-src https:; manifest-src 'self'; base-uri 'none'; form-action 'none'`,
  'rollback.html': h => `default-src 'none'; script-src ${h}; style-src 'unsafe-inline'; img-src 'self'; connect-src https:; base-uri 'none'; form-action 'none'`,
};
const TAG = /<meta http-equiv="Content-Security-Policy" content="[^"]*">\n/;
function withCsp(name, html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  if (scripts.length !== 1) throw new Error(`${name}: očekujem točno jednu ugrađenu skriptu, a ima ih ${scripts.length}`);
  const tag = `<meta http-equiv="Content-Security-Policy" content="${PAGES[name](scripts.join(' '))}">\n`;
  const clean = html.replace(TAG, '');
  return clean.replace(/(<meta charset="UTF-8">\n)/, (m, a) => a + tag);
}
module.exports = { PAGES: Object.keys(PAGES), withCsp };
if (require.main === module) {
  let stale = false;
  for (const name of Object.keys(PAGES)) {
    const f = path.join(root, name), old = fs.readFileSync(f, 'utf8'), now = withCsp(name, old);
    if (old === now) continue;
    stale = true;
    if (process.argv.includes('--check')) console.log(name + ': otisak skripte je zastario — pokreni node tools/csp.js');
    else { fs.writeFileSync(f, now); console.log(name + ': otisak skripte osvježen'); }
  }
  if (stale && process.argv.includes('--check')) process.exit(1);
}
