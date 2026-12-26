// Test of the reading of labels and prints (label.js) and of what the form does with it. No photos or network needed: the reader is replaced
// by fixed lines. With real files:  LABEL_NPM=<node_modules with onnxruntime-web@1.14.0 and @gutenye/ocr-models@1.4.2> node tools/test_label.js photo.jpg ...
// also runs the networks on these photos and prints the description of each (screenshots in SHOTS, if set).
// python3 -m http.server 8765   then   node tools/test_label.js
const { chromium } = require('playwright'), fs = require('fs');
const URL = process.env.APP || 'http://127.0.0.1:8765/index.html', NPM = process.env.LABEL_NPM;
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
(async () => {
  const br = await chromium.launch(), errs = [];
  const mk = async () => {
    const c = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
    await c.route(/jsdelivr|huggingface/, (r, q) => { const f = NPM && NPM + '/' + new (globalThis.URL)(q.url()).pathname.replace('/npm/', '').replace(/(.)@\d[^/]*/, '$1');
      f && !/xenova/.test(f) && fs.existsSync(f) ? r.fulfill({ path: f, headers: { 'access-control-allow-origin': '*', 'content-type': /wasm$/.test(f) ? 'application/wasm' : /js$/.test(f) ? 'text/javascript' : 'application/octet-stream' } }) : r.abort() });
    await c.addInitScript(() => { if (!localStorage.getItem('ml')) { localStorage.setItem('ml', '1'); localStorage.setItem('gender', 'male') } });
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.stack)); p.on('dialog', d => d.accept()); await p.goto(URL); await p.waitForSelector('nav'); return p;
  };
  const toForm = async (p, file, cat, sub) => {
    await p.evaluate(() => { draft = newDraft(); sheet() }); await p.locator('input[data-in][multiple]').setInputFiles(file); await p.click('[data-act=yes]'); await p.waitForSelector('[data-act=save]');
    await p.click(`[data-act=cat][data-v=${cat}]`); if (sub) await p.click(`[data-act=sub][data-v=${sub}]`) };
  let p = await mk();
  const L = (t, s = .95, h = .012) => ({ t, s, h, w: .1, x: .5, y: .2 }), facts = a => p.evaluate(a => Label.facts(a), a);
  const T = [
    ['Hollister label', [L('HOLLISTER', .98), L('100%COTTON', .91)], { brand: 'Hollister', mat: 'cotton', words: [] }],
    ['one wrong letter', [L('carhantt.', .91), L('WORKIN PROGRESS', .96), L('Wip', .89, .06)], { brand: 'Carhartt WIP', mat: null, words: ['Wip'] }],
    ['uncertain reading', [L('GUCCI', .6), L('XID', .62, .05)], { brand: null, mat: null, words: [] }],
    ['slogan is not a brand', [L('ONLY THE BRAVE', .97, .05), L('NEXT LEVEL', .97, .05)], { brand: null, mat: null, words: ['ONLY THE BRAVE', 'NEXT LEVEL'] }],
    ['short name needs every letter', [L('BOSE', .97), L('VAN', .97)], { brand: null, mat: null, words: [] }],
    ['largest fibre wins', [L('35% COTTON 65% POLYESTER')], { brand: null, mat: 'synthetic', words: [] }],
    ['other languages', [L('80% LANA'), L('20% SETA')], { brand: null, mat: 'wool', words: [] }],
    ['long name', [L('THE NORTH FACE', .95, .05)], { brand: 'The North Face', mat: null, words: ['THE NORTH FACE'] }]];
  for (const [m, a, e] of T) { const r = await facts(a); ok(JSON.stringify(r) === JSON.stringify(e), 'reads: ' + m, r) }
  // the form
  const draw = big => p.evaluate(big => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const x = c.getContext('2d'); x.fillStyle = '#eee'; x.fillRect(0, 0, 600, 800); x.fillStyle = '#5a4a40'; x.fillRect(120, 120, 360, 560); x.fillStyle = '#e8d8b8'; if (big) x.fillRect(330, 260, 70, 60); return c.toDataURL('image/png').split(',')[1] }, big).then(b => ({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));
  const fake = (lines, ms) => p.evaluate(([l, ms]) => { Label.read = () => new Promise((ok, no) => setTimeout(() => l ? ok(l) : no(new Error('x')), ms)) }, [lines, ms]);
  const d = () => p.inputValue('#desc'), idle = () => p.waitForFunction(() => draft && draft.lb !== 'busy' && draft.mkOf === draft.img), rest = () => p.waitForTimeout(150);
  await fake([L('HOLLISTER'), L('100% COTTON'), L('SURF', .95, .06)], 50); await toForm(p, await draw(true), 'top', 'tshirt'); await idle(); await rest();
  ok(await p.inputValue('#brand') === 'Hollister' && await p.evaluate(() => draft.mat) === 'cotton', 'brand and fabric are filled in');
  ok(/με την επιγραφή «SURF» σε \S+ χρώμα στο στήθος/.test(await d()) && /Μάρκα: Hollister\./.test(await d()), 'description has the print, its colour and place, and the brand', await d());
  await p.click('[data-act=dropread][data-v=t0]'); ok(/με μικρό σχέδιο σε/.test(await d()) && !/SURF/.test(await d()), 'a wrong word can be removed', await d());
  await p.click('[data-act=save]'); await p.waitForFunction(() => S.items.length === 1); ok(await p.evaluate(() => { const i = S.items[0], c = cleanItem(JSON.parse(JSON.stringify(i))); return i.brand === 'Hollister' && c.mk && c.mk.p === 'chest' && !c.file && !i.file }), 'saved, and valid in a backup; the original photo is not stored');
  ok(await p.evaluate(() => { const c = cleanItem({ cat: 'top', color: 'black', txt: ['<b>x', 3, 'a', 'b', 'c'], mk: { c: 'nope' } }); return JSON.stringify(c.txt) === '["bx","a","b"]' && !c.mk }), 'odd values in a backup are cleaned');
  // the user's own brand wins; slow reading completes the saved item; failure is silent
  await p.evaluate(() => dbDel(S.items[0].id).then(reload).then(render)); await fake([L('HOLLISTER')], 1500); await toForm(p, await draw(false), 'top', 'tshirt'); await p.click('[data-act=openbrand]'); await p.fill('#brand', 'Δικό μου'); await p.waitForTimeout(1700);
  ok(await p.inputValue('#brand') === 'Δικό μου' && await p.evaluate(() => document.activeElement.id === 'brand'), 'what the user types is kept and not interrupted'); await p.click('[data-x]');
  await fake([L('HOLLISTER')], 1500); await toForm(p, await draw(false), 'top', 'tshirt'); await p.click('[data-act=save]'); await p.waitForFunction(() => S.items.length === 1 && S.items[0].brand === 'Hollister'); ok(true, 'saved before the reading ended: the item is completed');
  await p.evaluate(() => dbDel(S.items[0].id).then(reload).then(render)); await fake(null, 20); await toForm(p, await draw(false), 'top', 'tshirt'); await idle(); await rest(); ok(!/Μάρκα|επιγραφή|σχέδιο/.test(await d()), 'no reading, nothing invented', await d());
  await fake([L('Zara'), L('100% LINEN')], 20); await p.setInputFiles('[data-lab]', await draw(false)); await p.waitForFunction(() => draft.brand === 'Zara' && draft.mat === 'linen'); ok(await p.evaluate(() => S.items.length === 0 && !!draft.img), 'close-up of the label fills brand and fabric'); await p.click('[data-x]');
  // closer look: a spot in the colour of the fabric, a symbol without letters, a buckle
  const spots = (n, col) => p.evaluate(([n, col]) => { const c = document.createElement('canvas'); c.width = 480; c.height = 640; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 480, 640); x.fillStyle = '#5a4a40'; x.fillRect(80, 80, 320, 480); x.fillStyle = col; for (let i = 0; i < n; i++) { x.fillRect(280, 200 + i * 40, 18, 5); x.fillRect(286, 200 + i * 40, 5, 14) } return Label.spots(c, lab).map(m => [m.tone, m.crop.width]) }, [n, col]);
  { const a = await spots(1, '#3c3028'), b = await spots(1, '#f0e8d0'), c = await spots(0, '#000'); ok(a.length === 1 && a[0][0] && b.length === 1 && !b[0][0] && !c.length, 'finds a small spot, also in the colour of the fabric', [a, b, c]) }
  await p.evaluate(() => { const row = (k, l) => { const q = zsLoad().probes[k], i = q.l.indexOf(l); return l2(Array.from(q.w.slice(i * 512, i * 512 + 512))) }, e = row('spot', '1'), n = row('logo', 'Nike'), b = row('buckle', '1');
    window.emb0 = embedImg; window.fakeE = { logo: l2(e.map((v, i) => v + 2 * n[i])), fold: e.map(v => -v), gold: b, silver: b.map(v => -v) }; ML.ready = true });
  const look = async k => { await p.evaluate(k => { embedImg = async u => { if ((await imgFromUrl(u)).naturalWidth > 200) throw new Error('only the crops'); return fakeE[k] } }, k); await fake([], 20); await toForm(p, await draw(true), 'top', 'tshirt'); await idle(); await p.waitForTimeout(400) };
  await look('logo'); ok(await p.evaluate(() => draft.brand) === 'Nike' && /σχέδιο.*στο στήθος/.test(await d()), 'the symbol of a known brand fills the brand', await d()); await p.click('[data-x]');
  await look('fold'); ok(await p.evaluate(() => !draft.brand) && !/σχέδιο/.test(await d()), 'a fold is not an emblem', await d()); await p.click('[data-x]');
  ok(await p.evaluate(() => { const t = {}; for (const k of ['gold', 'silver']) { draft = newDraft(); Object.assign(draft, { phase: 'form', img: 'x', cat: 'belt', color: 'black', emb: fakeE[k] }); checkMark(draft); t[k] = [draft.bk, autoDesc(draft)] } draft = null; sheet(); return t.gold[0] === 'gold' && /χρυσό/.test(t.gold[1]) && t.silver[0] === 'silver' && /ασημί/.test(t.silver[1]) }), 'metal of the buckle');
  ok(await p.evaluate(() => { const c = o => cleanItem({ color: 'black', ...o }), a = c({ cat: 'belt', bk: 'gold' }), b = c({ cat: 'top', bk: 'gold', mk: { c: 'black', p: 'chest', t: 1 } }), x = c({ cat: 'belt', bk: '<b>' }), L0 = LANG; const el = autoDesc(b); LANG = 'en'; T = I18N.en; const en = autoDesc(b) + autoDesc(a); LANG = L0; T = I18N[L0]; return a.bk === 'gold' && !b.bk && b.mk.t === 1 && !x.bk && /στον τόνο του υφάσματος στο στήθος/.test(el) && /in the colour of the fabric on the chest/.test(en) && /gold-coloured buckle/.test(en) }), 'new details in a backup and in both languages');
  await p.evaluate(() => { embedImg = emb0 });
  // real photos
  const K = { 4143: ['belt'], 4144: ['top', 'tshirt'], 4145: ['top', 'tshirt'], 4146: ['hat', 'beanie'], 4147: ['belt'] };
  if (NPM) for (const f of process.argv.slice(2)) {
    const q = await mk(), k = Object.keys(K).find(x => f.includes(x)); await toForm(q, f, ...(K[k] || ['top'])); const t = Date.now();
    await q.waitForFunction(() => draft.lb !== 'busy', null, { timeout: 60000 }); await q.waitForTimeout(500); console.log((k || f) + ' (' + (Date.now() - t) + ' ms): ' + await q.inputValue('#desc'));
    if (process.env.SHOTS) await q.screenshot({ path: process.env.SHOTS + '/' + (k || 'x') + '.png' }); await q.context().close() }
  ok(!errs.length, 'no script errors', errs);
  console.log(bad ? `\n${bad} FAILED` : '\nall passed'); await br.close(); process.exit(bad ? 1 : 0);
})();
