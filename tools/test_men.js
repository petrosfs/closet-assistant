// Test of the menswear types, the automatic description and the first-photo question (no photos or network needed).
// The recognition itself needs the CLIP model; here only its rules are checked, with stand-in embeddings: the results say nothing about accuracy.
// python3 -m http.server 8765   then   node tools/test_men.js
const { chromium } = require('playwright');
const URL = process.env.APP || 'http://127.0.0.1:8765/index.html';
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
(async () => {
  const br = await chromium.launch(), errs = [];
  const mk = async set => {
    const c = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }); await c.route(/jsdelivr|huggingface/, r => r.abort());
    await c.addInitScript(s => { if (!localStorage.getItem('init')) { localStorage.setItem('init', '1'); for (const k in s) localStorage.setItem(k, s[k]) } }, set);
    const p = await c.newPage(); p.setDefaultTimeout(4000); p.on('pageerror', e => errs.push(e.stack)); await p.goto(URL); await p.waitForSelector('nav'); await p.evaluate(() => { document.querySelector('.emp [data-act=fab]').classList.add('fab') }); return p;
  };
  let p = await mk({ gender: 'male', ml: '0' });
  const cats = () => p.locator('#sheet [data-act=cat]').evaluateAll(a => a.map(e => e.dataset.v)), subs = () => p.locator('#sheet [data-act=sub]').evaluateAll(a => a.map(e => e.dataset.v));
  await p.click('.fab'); await p.click('[data-act=nophoto]');
  let c = await cats(); ok(c.includes('tie') && c.includes('cufflinks') && !c.includes('dress'), 'men: ties offered, dresses not', c);
  await p.click('[data-act=alltypes]'); ok((await cats()).includes('dress'), 'all types on request'); await p.click('[data-x]');
  await p.click('.fab'); await p.click('[data-act=nophoto]'); await p.click('[data-act=cat][data-v=shoes]'); let s = await subs(); ok(s.includes('oxford') && !s.includes('heels'), 'men: dress shoes offered, heels not', s);
  await p.click('[data-act=sub][data-v=oxford]'); await p.click('[data-act=color][data-v=black]');
  const d = () => p.inputValue('#desc');
  ok(/^Δετά σε μαύρο χρώμα\. Για τη δουλειά, βραδινή έξοδο και επίσημες περιστάσεις\.$/.test(await d()), 'description in Greek', await d());
  await p.click('[data-act=fold][data-v=mat]').catch(() => {}); await p.click('[data-act=mat][data-v=leather]'); ok(/από δέρμα/.test(await d()), 'it follows the details', await d());
  await p.click('[data-act=save]'); await p.waitForFunction(() => S.items.length === 1);
  ok(await p.evaluate(() => S.items[0].desc === undefined), 'the automatic text is not stored');
  await p.locator('#gridwrap [data-act=item]').first().click(); ok(/Δετά σε μαύρο/.test(await p.innerText('.vdesc')), 'shown on the item');
  await p.click('[data-act=editview]'); await p.fill('#desc', 'Του γάμου <b>&"'); await p.click('[data-act=save]'); await p.waitForFunction(() => S.items[0].desc);
  await p.locator('#gridwrap [data-act=item]').first().click(); ok(await p.innerText('.vdesc') === 'Του γάμου <b>&"', 'own text is kept and shown as text');
  ok(await p.evaluate(() => cleanItem(JSON.parse(JSON.stringify(S.items[0]))).desc === 'Του γάμου <b>&"'), 'and survives a backup');
  await p.click('[data-act=editview]'); await p.click('[data-act=descauto]'); ok(/^Δετά/.test(await d()), 'back to automatic'); await p.click('[data-act=save]'); await p.waitForFunction(() => !S.items[0].desc);
  ok(await p.evaluate(() => { LANG = 'en'; T = I18N.en; const x = autoDesc({ cat: 'top', sub: 'shirt', color: 'white', cols: ['blue'], pat: 'stripes', mat: 'cotton', occ: ['smart'], ssn: ['spring', 'summer'], brand: 'X' }); LANG = 'el'; T = I18N.el; return x }) === 'Shirt in white and blue, with stripes, made of cotton. For work. Season: spring, summer. Brand: X.', 'description in English');
  const miss = await p.evaluate(() => { const o = []; for (const l of ['el', 'en']) { for (const x in SUBT) { if (x !== 'dress' && !I18N[l].subQs[x]) o.push(l + ':' + x); for (const k of SUBT[x]) { if (!I18N[l].subs[k]) o.push(l + ':' + k); if (!HINT[k] && x !== 'bag') o.push('hint:' + k) } } for (const m of MATS) if (m !== 'other' && !DESC[l].mat[m]) o.push(l + ':' + m); for (const m of PATS) if (m !== 'solid' && !DESC[l].pat[m]) o.push(l + ':' + m); for (const m of OCC) if (!DESC[l].occ[m]) o.push(l + ':' + m) } return o });
  ok(!miss.length, 'every type has its texts and usual use', miss);
  // recognition rules
  const rec = await p.evaluate(() => { zsLoad(); const bad = [], men = new Set(Object.keys(I18N.el.cats).filter(c => c !== 'jewelry' && !catHid(c)));
    SEEDS.forEach(x => { const e = dq8(x.e); for (const c of Object.keys(SUBT)) for (const r of rankSubs(e, c, []) || []) if (subHid(r.id) || !(r.score >= 0 && r.score <= 1)) bad.push(c + ':' + r.id + ':' + r.score); for (const r of rankCats(e, [], men).ranked) if (catHid(r.cat)) bad.push(r.cat) });
    const v = k => ZS.of('s:' + k)[0]; return { bad, denim: rankSubs(v('denimjacket'), 'outer', []), own: (() => { LEARN.cat.push({ e: q8(v('heels')), c: 'shoes', s: 'heels' }); const r = !subHid('heels'); LEARN.cat.pop(); return r })() } });
  ok(!rec.bad.length, 'men: hidden types are never proposed', rec.bad); ok(rec.own, 'a type the user has saved is proposed again');
  // outfits
  const n = await p.evaluate(() => { const I = (id, cat, sub, color) => ({ id, cat, sub, color, img: null, t: 1, occ: OCC }), L = [I('a', 'top', 'shirt', 'white'), I('b', 'bottom', 'suitpants', 'navy'), I('c', 'shoes', 'oxford', 'black'), I('c2', 'shoes', 'athletic', 'black'), I('d', 'tie', 'necktie', 'navy'), I('e', 'belt', undefined, 'black'), I('f', 'suspenders', undefined, 'black'), I('g', 'top', 'tshirt', 'white')], r = { tie: 0, teeTie: 0, casualTie: 0, both: 0, ox: 0, must: 0, N: 60 };
    for (let k = 0; k < r.N; k++) { for (const o of suggest(L, { occ: 'formal', mood: '' })) { const a = [...o.main, ...o.acc], h = x => a.some(i => i.id === x); if (h('a') && h('d')) r.tie++; if (h('g') && h('d')) r.teeTie++; if (h('e') && h('f')) r.both++ } if (suggest(L, { occ: 'formal', mood: '' })[0].main.some(i => i.id === 'c')) r.ox++; if (suggest(L, { occ: 'casual', mood: '' }).some(o => o.acc.some(i => i.id === 'd'))) r.casualTie++; if (suggest(L, { occ: 'formal', mood: '' }, L[4]).every(o => o.main.some(i => i.id === 'a'))) r.must++ } return r });
  ok(n.tie > 0 && !n.teeTie && !n.casualTie, 'tie with a shirt, for formal occasions only', n); ok(!n.both, 'never belt and braces together', n); ok(n.ox === n.N, 'dress shoes first for formal', n); ok(n.must === n.N, 'a chosen tie brings a shirt', n);
  const f = await p.evaluate(() => { const I = (id, cat, sub) => ({ id, cat, sub, color: 'black', img: null, t: 1, occ: OCC }), L = [I('a', 'top', 'hoodie'), I('b', 'bottom', 'jeans'), I('m', 'hat', 'balaclava')], n = o => { let k = 0; for (let i = 0; i < 40; i++) if (suggest(L, o).some(x => x.acc.some(y => y.id === 'm'))) k++; return k }; return [n({ occ: 'outdoor', mood: '' }), n({ occ: 'outdoor', mood: '', cold: true }), cleanItem({ cat: 'hat', sub: 'beanie', color: 'black' }).sub, T.cats.hat] });
  ok(f[0] === 0 && f[1] > 0, 'face coverings only when it is cold', f); ok(f[2] === 'beanie' && f[3] === 'Κεφάλι & πρόσωπο', 'saved hats stay valid under the new title', f);
  // women and unset
  p = await mk({ gender: 'female', ml: '0' }); await p.click('.fab'); await p.click('[data-act=nophoto]'); c = await cats(); ok(c.includes('dress') && !c.includes('tie'), 'women: as before', c);
  // question with the first photo, once
  for (const yes of [true, false]) {
    p = await mk({ gender: 'male' }); let asked = 0; p.on('dialog', x => { asked++; yes ? x.accept() : x.dismiss() });
    const png = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 200, 200); x.fillStyle = '#c22'; x.fillRect(60, 40, 80, 120); return c.toDataURL().split(',')[1] }), 'base64');
    await p.click('.fab'); await p.locator('input[data-in][multiple]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png }); await p.click('[data-act=yes]'); await p.waitForSelector('[data-act=save]');
    ok(asked === 1 && await p.evaluate(() => ls.get('ml')) === (yes ? '1' : '0'), `first photo asks once about recognition (${yes ? 'yes' : 'no'}); without the model the form still opens`, asked);
  }
  // trip page knows the new categories
  await p.goto(URL.replace('index.html', 'travel.html')); ok(await p.evaluate(() => ACC.includes('tie') && !!EMOJI.tie), 'trip page');
  ok(!errs.length, 'no script errors', errs);
  console.log(bad ? `\n${bad} FAILED` : '\nall passed'); await br.close(); process.exit(bad ? 1 : 0);
})();
