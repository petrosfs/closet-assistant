// Photo orientation: the rotate button and the "looks upside down" suggestion. Shapes are drawn here, no photos or connection needed.
// Usage: python3 -m http.server 8765 (root) and node tools/test_orient.js   [HAT=<photo of an upside-down beanie> OUT=<folder>]
const { chromium } = require('playwright'); const fs = require('fs');
const URL = process.env.APP || 'http://127.0.0.1:8765/index.html', OUT = process.env.OUT;
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++ };
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  p.on('pageerror', e => ok(false, 'page error: ' + e.message)); p.on('dialog', d => d.accept());
  await p.goto(URL); await p.evaluate(() => { localStorage.setItem('lang', 'el'); localStorage.setItem('ml', '0') }); await p.reload();
  // upright shapes on a plain or transparent background; turned by the test
  const draw = (kind, deg, bg) => p.evaluate(async ([kind, deg, bg]) => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 400; const x = c.getContext('2d');
    if (bg) { x.fillStyle = bg; x.fillRect(0, 0, 300, 400) }
    x.fillStyle = '#1c1c22';
    const poly = a => { x.beginPath(); a.forEach(([X, Y], i) => i ? x.lineTo(X, Y) : x.moveTo(X, Y)); x.fill() };
    if (kind === 'hat') { x.beginPath(); x.ellipse(150, 230, 85, 130, 0, Math.PI, 0); x.fill(); x.fillRect(55, 225, 190, 60) }
    if (kind === 'pants') poly([[100, 40], [200, 40], [225, 360], [165, 360], [150, 130], [135, 360], [75, 360]]);
    if (kind === 'top') poly([[115, 70], [185, 70], [235, 95], [285, 180], [245, 205], [218, 165], [218, 330], [82, 330], [82, 165], [55, 205], [15, 180], [65, 95]]);
    const u = bg ? c.toDataURL('image/jpeg', .9) : c.toDataURL('image/png'); return deg ? (await rotUrl(u, deg, !bg)).img : u }, [kind, deg, bg]);
  const ori = (u, cat, sub) => p.evaluate(async ([u, cat, sub]) => oriOf(await urlCanvas(u), cat, sub), [u, cat, sub]);
  for (const bg of ['#f4f1ec', '']) {
    const n = bg ? 'photo' : 'cut-out';
    ok(await ori(await draw('hat', 0, bg), 'hat', 'beanie') === 0 && await ori(await draw('hat', 180, bg), 'hat', 'beanie') === 180, `beanie, ${n}`);
    for (const [k, cat, sub] of [['pants', 'bottom', 'trousers'], ['top', 'top', 'tshirt']]) {
      const r = []; for (const d of [0, 90, 180, 270]) r.push(await ori(await draw(k, d, bg), cat, sub));
      ok(r.join() === '0,270,180,90', `${k}, ${n}: ${r}`) } }
  ok(await ori(await draw('top', 180, '#f4f1ec'), 'shoes', 'sneakers') === 0, 'types that are not checked stay quiet');

  const put = (img, x = {}) => p.evaluate(async ([img, x]) => { for (const i of await dbAll()) await dbDel(i.id); await dbPut({ id: 'h1', img, color: 'black', cat: 'hat', sub: 'beanie', occ: ['casual'], t: 1, cut: true, em: i8b64(new Array(512).fill(3)), ...x }); await reload(); render() }, [img, x]);
  const edit = async () => { await p.click('[data-act=item][data-v=h1]'); await p.click('[data-act=editview]') };
  const sug = p.locator('#sheet .ntc'), item = () => p.evaluate(() => S.items.find(i => i.id === 'h1'));
  const size = u => p.evaluate(async u => { const i = await imgFromUrl(u); return [i.naturalWidth, i.naturalHeight].join('x') }, u);
  const hat = process.env.HAT ? 'data:image/png;base64,' + fs.readFileSync(process.env.HAT).toString('base64') : await draw('hat', 180, '');
  // saved item: suggestion, one tap, save
  await put(hat); await edit(); await sug.waitFor({ timeout: 3000 }); ok(/ανάποδη/.test(await sug.innerText()), 'saved beanie: "looks upside down"');
  if (OUT) await p.screenshot({ path: OUT + '/1-suggest.png' });
  await sug.locator('[data-act=turn]').click(); await sug.waitFor({ state: 'detached' });
  if (OUT) { await p.waitForTimeout(300); await p.screenshot({ path: OUT + '/2-turned.png' }) }
  await p.click('#sheet [data-act=save]'); await p.waitForFunction(() => !draft);
  let it = await item(); ok(it.img !== hat && it.cut && await ori(it.img, 'hat', 'beanie') === 0, 'turned photo is saved, still a cut-out'); ok(!it.em, 'the numbers of the old photo are dropped');
  await p.reload(); await p.waitForFunction(() => S.items.length); await edit(); await p.waitForTimeout(400); ok(!await sug.count(), 'no suggestion after the turn');
  await p.click('#sheet [data-x]');
  // "it is right" is remembered, also through a backup
  await put(hat); await edit(); await sug.locator('[data-act=oriok]').click(); await p.click('#sheet [data-act=save]'); await p.waitForFunction(() => !draft);
  it = await item(); ok(it.ok && it.ok.includes('ori') && it.img === hat && !!it.em, '"it is right": photo untouched');
  ok(await p.evaluate(() => cleanItem(S.items[0]).ok.includes('ori')), 'kept in a backup'); await edit(); await p.waitForTimeout(400); ok(!await sug.count(), 'does not ask again');
  // by hand: quarter turns, four of them give the very same photo
  const turn = async () => { const o = await p.evaluate(() => draft.turns || 0); await p.click('#sheet .chips [data-act=turn]'); await p.waitForFunction(o => draft.turns > o && !draft.turning, o) };
  await turn(); ok(await size(await p.evaluate(() => draft.img)) === (await size(hat)).split('x').reverse().join('x'), 'quarter turn'); await turn(); await turn(); await turn();
  ok(await p.evaluate(() => draft.img) === hat, 'four turns: the same photo, no loss'); await p.click('#sheet [data-x]');
  // the item's own page: turn without opening the edit form, stored at once
  const turnV = async () => { const o = await p.evaluate(() => S.items[0].img); await p.click('#sheet .chips [data-act=turn]'); await p.waitForFunction(o => S.items[0].img !== o && !draft.turning, o) };
  await put(hat); await p.click('[data-act=item][data-v=h1]'); await sug.waitFor({ timeout: 3000 }); ok(true, 'item page: suggestion');
  if (OUT) await p.screenshot({ path: OUT + '/3-view.png' });
  await sug.locator('[data-act=turn]').click(); await p.waitForFunction(o => S.items[0].img !== o, hat); await p.reload(); await p.waitForFunction(() => S.items.length);
  it = await item(); ok(await ori(it.img, 'hat', 'beanie') === 0 && it.cut && it.cat === 'hat' && it.sub === 'beanie' && !it.em, 'item page: one tap, still turned after a reload, the rest unchanged');
  await p.click('[data-act=item][data-v=h1]'); await turnV(); ok(await size((await item()).img) === (await size(hat)).split('x').reverse().join('x'), 'item page: quarter turn by hand is stored');
  ok(await p.evaluate(() => [...document.querySelectorAll('#app img')].some(i => i.src === S.items[0].img)), 'the closet shows the turned photo'); await p.click('#sheet [data-x]');
  await put(hat); await p.click('[data-act=item][data-v=h1]'); await sug.locator('[data-act=oriok]').click(); await p.waitForFunction(() => (S.items[0].ok || []).includes('ori'));
  ok((await item()).img === hat && !!(await item()).em, 'item page: "it is right" is stored, photo untouched'); await p.click('#sheet [data-x]');
  // new photo
  const file = Buffer.from((await draw('hat', 180, '#f4f1ec')).split(',')[1], 'base64');
  await p.click('[data-act=fab]'); await p.locator('input[data-in][multiple]').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: file });
  await p.click('#sheet [data-act=yes]'); await p.click('#sheet [data-act=cat][data-v=hat]'); await sug.waitFor({ timeout: 3000 }); ok(true, 'new photo: suggestion once the type is known');
  await turn(); ok(!await sug.count(), 'turning by hand ends the suggestion');
  // the original kept for "restore" turns along with the cut-out
  const r = await p.evaluate(async () => { const c = await urlCanvas(draft.img), d = { img: c.toDataURL('image/png'), orig: draft.img, cut: true, h: 'x', hOrig: 'x', cat: 'hat' }; await turnPhoto(d, 90); const a = await imgFromUrl(d.img), o = await imgFromUrl(d.orig); return a.naturalWidth === o.naturalWidth && /jpeg/.test(d.orig) });
  ok(r, 'original turns with the cut-out');
  // turned while the recognition is still looking: only the answer for the turned photo counts (recognition replaced by a stand-in)
  const g = await p.evaluate(async () => { const real = [guessCat, S.ml], im = draft.img; let n = 0; S.ml = true;
    guessCat = () => { const k = ++n; return new Promise(r => setTimeout(() => r({ ranked: [{ cat: k === 1 ? 'top' : 'hat', score: 1 }], emb: [k], nb: [] }), k === 1 ? 300 : 100)) };
    draft = { ...newDraft(), img: im, phase: 'confirm', det: 'black' }; startGuess(); await turnPhoto(draft, 90); await new Promise(r => setTimeout(r, 500));
    const o = [n, draft.guess[0].cat, draft.emb[0]].join(); [guessCat, S.ml] = real; sheet(); return o });
  ok(g === '2,hat,2', 'recognition starts over after a turn');
  await p.setViewportSize({ width: 320, height: 700 }); ok(await p.evaluate(() => { const s = document.querySelector('.sheet'); return s.scrollWidth <= s.clientWidth }), 'fits 320 px');
  await b.close(); console.log(bad ? bad + ' FAILED' : 'ALL OK'); process.exit(bad ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) });
