// Runs the recognition of index.html (its own functions, nothing copied) on saved image embeddings and counts how often the category and the type are right.
// node tools/eval_men.js <index.html> <data folder of fit_men.py> [male|female] [sources, e.g. hopyxz]
// Only photos that were never used for training: odd ids, and all hand-picked Open Images photos (o, p) except the belts used for the strap views (use = 'no').
const { chromium } = require('playwright'), fs = require('fs');
const [, , html, D, gender = 'male', srcs = 'hopyxz'] = process.argv;
const npy = f => { const b = fs.readFileSync(f), o = 10 + b.readUInt16LE(8); return b.subarray(o) };
(async () => {
  const [hd, ...L] = fs.readFileSync(D + '/photos.csv', 'utf8').trim().split(/\r?\n/).map(l => l.split(',')), col = k => hd.indexOf(k), A = {};
  const rows = L.map(r => Object.fromEntries(hd.map((k, i) => [k, r[i]]))).filter(r => srcs.includes(r.src) && ('op'.includes(r.src) ? r.use !== 'no' : r.id % 2 === 1));
  const emb = r => (A[r.src] = A[r.src] || npy(`${D}/${r.src}.npy`)).subarray(r.row * 2048, r.row * 2048 + 2048).toString('base64');
  const br = await chromium.launch(), c = await br.newContext({ serviceWorkers: 'block' });
  await c.route('**/*', r => r.request().url().endsWith('/index.html') ? r.fulfill({ body: fs.readFileSync(html), contentType: 'text/html' }) : r.abort());
  await c.addInitScript(g => { localStorage.setItem('gender', g); localStorage.setItem('ml', '0') }, gender);
  const p = await c.newPage(); await p.goto('http://app.test/index.html');
  for (let i = 0; i < rows.length; i += 300) {
    const R = await p.evaluate(L => { const cats = new Set(Object.keys(I18N.el.cats).filter(c => c !== 'jewelry' && !catHid(c)));
      return L.map(b => { const e = l2(Array.from(new Float32Array(b64bytes(b).buffer))), nb = neighbours(e, cats), c = rankCats(e, nb, cats).ranked[0]; return [c.cat, ((rankSubs(e, c.cat, nb) || [])[0] || {}).id || ''] }) }, rows.slice(i, i + 300).map(emb));
    R.forEach(([c, s], j) => { const r = rows[i + j]; r.c = r.cat.split('|').includes(c); r.t = r.c && (!r.sub || r.sub.split('|').includes(s)) }) }
  const show = (k, v) => console.log(k.padEnd(34), String(v.length).padStart(5), ...['c', 't'].map(x => (v.filter(r => r[x]).length / v.length * 100).toFixed(0).padStart(8) + '%')), by = f => { const m = {}; for (const r of rows) (m[f(r)] = m[f(r)] || []).push(r); return Object.entries(m) };
  console.log(''.padEnd(34), 'photos category   type'); by(r => r.src + ' ' + r.k).forEach(x => show(...x)); by(r => 'source ' + r.src).forEach(x => show(...x)); show('all', rows); await br.close() })();
