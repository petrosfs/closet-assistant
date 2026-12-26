// Test of several closets (headless Chromium, weather and city search are mocked, no photos needed).
// python3 -m http.server 8765   then   node tools/test_closets.js
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const URL = process.env.APP || 'http://127.0.0.1:8765/index.html', OUT = process.env.OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'closets-'));
fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
const ATH = { name: 'Αθήνα', country: 'Ελλάδα', latitude: 37.98, longitude: 23.72 }, FLO = { name: 'Φλώρινα', country: 'Ελλάδα', latitude: 40.78, longitude: 21.4 };
const old = (id, cat, color, o = {}) => ({ id, img: null, color, cat, occ: ['casual'], t: 1e12 + +id.slice(1), ...o });
// records exactly as the previous version saved them: no closet on the items, one location in localStorage
const ITEMS = [old('i1', 'top', 'white', { sub: 'tshirt' }), old('i2', 'top', 'blue'), old('i3', 'bottom', 'black'), old('i4', 'bottom', 'navy'), old('i5', 'shoes', 'white'), old('i6', 'watch', 'black'),
  old('i7', 'outer', 'black'), old('i8', 'top', 'red'), old('i9', 'bottom', 'grey'), old('i10', 'outer', 'navy'), old('i11', 'shoes', 'black'), old('i12', 'top', 'green', { w: ['2026-01-05'] })];

(async () => {
  const br = await chromium.launch({ headless: true }), errs = [], dialogs = [];
  const mk = async seed => {
    const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, serviceWorkers: 'block', locale: 'el-GR' });
    await ctx.route(/open-meteo\.com/, r => {
      const u = new (require('url').URL)(r.request().url());
      if (u.hostname.startsWith('geocoding')) return r.fulfill({ json: { results: [/φλ/i.test(u.searchParams.get('name')) ? FLO : ATH] } });
      const cold = +u.searchParams.get('latitude') > 39, t = cold ? [4, -3] : [28, 20];
      r.fulfill({ json: { daily: { temperature_2m_max: [t[0], t[0]], temperature_2m_min: [t[1], t[1]], precipitation_probability_max: [0, 0] }, hourly: { temperature_2m: Array(48).fill(t[0]) } } });
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(e.stack)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()) });
    await p.addInitScript(() => { if (localStorage.getItem('ml') === null) localStorage.setItem('ml', '0') }); // no recognition question here
    p.on('dialog', d => { dialogs.push(d.message()); d.accept() });
    await p.goto(URL); await p.waitForSelector('nav');
    if (seed) { await p.evaluate(async items => { localStorage.setItem('loc', JSON.stringify({ name: 'Αθήνα, Ελλάδα', lat: 37.98, lon: 23.72, mine: false })); for (const i of items) await dbPut(i) }, seed); await p.reload(); await p.waitForSelector('nav') }
    return p;
  };
  const p = await mk(ITEMS);
  const ev = (f, a) => p.evaluate(f, a), shot = n => p.screenshot({ path: `${OUT}/${n}.png` });
  // every tap is followed by a short wait, because saving to the device's database finishes a moment later
  const act = async (a, v) => { await p.locator(`[data-act="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}`).last().click(); await p.waitForTimeout(50) };
  const menu = async a => { await p.click('header [data-act=menu]'); await p.waitForTimeout(260); await p.click(`.drawer [data-act=${a}]`) };
  const tab = v => p.click(`nav [data-act=tab][data-v=${v}]`);
  const grid = () => p.locator('#gridwrap .tile').count();

  // ---- upgrade from the previous version, single closet ----
  ok(await grid() === 12, 'old items are all there');
  ok(await p.locator('.clobar').count() === 0 && await p.locator('[data-act=selstart]').count() === 0, 'one closet: nothing new on screen');
  ok((await ev(() => S.loc && S.loc.name)) === 'Αθήνα, Ελλάδα', 'old location kept');
  await act('item', 'i1'); ok(await p.locator('[data-act=moveone]').count() === 0, 'one closet: no move button'); await act('close');

  // ---- second closet ----
  await menu('closets'); await shot('1-closets-one');
  await act('cloedit', 'c1'); await p.fill('#cen', 'Αθήνα'); await act('cesave');
  await act('cloedit', ''); await act('cesave'); ok(/όνομα/.test(await p.innerText('#sheet')), 'a name is required');
  await p.fill('#cen', 'αθήνα'); await act('cesave'); ok(/Υπάρχει ήδη/.test(await p.innerText('#sheet')), 'duplicate name refused');
  await p.fill('#cen', '<b>Εξοχικό</b>'); await p.fill('#ceq', 'Φλώρινα'); await p.press('#ceq', 'Enter'); await p.waitForSelector('[data-act=cepick]');
  ok(await p.inputValue('#cen') === '<b>Εξοχικό</b>', 'typed name survives the city search');
  await act('cepick', 0); await shot('2-closet-new'); await act('cesave');
  ok(await p.locator('#sheet .clorow b b').count() === 0, 'name is escaped');
  const B = await ev(() => CLO[1].id);
  await act('cloedit', B); await p.fill('#cen', 'Εξοχικό'); await act('cesave'); await shot('3-closets-two'); await act('close');
  ok(await grid() === 12 && await ev(() => S.clo) === 'c1', 'old items stay in the first closet');

  // ---- bulk move ----
  await act('selstart'); for (const i of ['i8', 'i9', 'i10', 'i11']) await p.click(`#gridwrap [data-v=${i}]`);
  await shot('4-select'); await act('selmove'); await act('moveto', B);
  ok(await grid() === 8, 'four items left the first closet', await grid());
  await act('setclo', B); ok(await grid() === 4, 'and are in the second'); await shot('5-second');
  await act('setclo', 'c1');
  // ---- with me: set by the user ----
  ok(await ev(() => S.items.filter(i => cloOf(i) === 'me').length) === 0, 'nothing is "with me" by itself');
  await act('item', 'i6'); await act('moveone'); await shot('6-move'); await act('moveto', 'me'); ok(/Μαζί μου/.test(await p.innerText('#sheet')), 'item view shows "with me"'); await shot('7-view'); await act('close');
  await act('setclo', B); ok(await grid() === 5, '"with me" is seen in the second closet too');
  await act('cloview', 'me'); ok(await grid() === 1, '"with me" view'); await act('cloview', 'all'); ok(await grid() === 12, '"all" view'); await shot('8-all');
  // ---- search says what the other closets have ----
  await act('setclo', 'c1'); await p.fill('#cs', 'κόκκιν'); ok(await grid() === 0 && /άλλη ντουλάπα/.test(await p.innerText('#gridwrap')), 'search points to the other closet');
  await act('cloview', 'all'); ok(await grid() === 1, 'and shows it'); await p.fill('#cs', ''); await act('setclo', 'c1');

  // ---- suggestions: one closet, its own weather ----
  const run = async id => {
    await tab('suggest'); await act('setclo', id); await p.waitForFunction(() => S.wxAll); const used = new Set(), w = await ev(() => S.wxAll[0].tmax);
    for (let k = 0; k < 25; k++) { await act('go'); (await ev(() => (S.outfits || []).flatMap(o => [...o.main, ...o.acc]).map(cloOf))).forEach(x => used.add(x)) }
    return { w, used: [...used].sort() };
  };
  let r = await run('c1'); ok(r.w === 28 && r.used.every(x => x === 'c1' || x === 'me') && r.used.includes('c1'), 'first closet: own pieces, own weather', r); ok(r.used.includes('me'), '"with me" is suggested in the first', r);
  r = await run(B); ok(r.w === 4 && r.used.every(x => x === B || x === 'me') && r.used.includes(B), 'second closet: own pieces, own weather', r); ok(r.used.includes('me'), '"with me" is suggested in the second', r); await shot('9-suggest');
  await act('openmust'); ok(await p.locator('#sheet .tile').count() === 5, 'piece picker shows the active closet'); await act('pickmust', 'i8');
  await act('setclo', 'c1'); ok(await ev(() => S.must) === null, 'chosen piece is dropped when it is not in the new closet');
  await tab('closet'); await act('cloview', 'all'); await act('item', 'i9'); await act('wantwear'); ok(await ev(() => S.clo + S.must) === B + 'i9', '"suggest with this" follows the piece');

  // ---- saved outfits ----
  await ev(b => { FAV = [{ ids: ['i1', 'i3'] }, { ids: ['i8', 'i9'] }, { ids: ['i1', 'i9'] }]; saveFav(); PLAN = [{ d: today(), ids: ['i1', 'i9'] }]; render() }, B);
  let t = await p.innerText('#app'); ok(/Σε διαφορετικές ντουλάπες: .*Αθήνα \(1\).*Εξοχικό \(1\)/.test(t), 'mixed favourite is flagged'); ok((await p.locator('.outfit [data-act=wofav]').first().getAttribute('data-v')) === '1', 'favourite of the active closet first');
  await tab('diary'); ok(/Σε διαφορετικές/.test(await p.innerText('#app')), 'mixed planned outfit is flagged'); await shot('10-diary');

  // ---- new item and duplicate ----
  await tab('closet'); await act('setclo', B); await p.click('.fab'); await act('nophoto'); await act('cat', 'top'); await act('color', 'yellow'); await shot('11-form'); await act('save');
  ok(await ev(b => S.items.filter(i => i.color === 'yellow' && i.clo === b).length, B) === 1, 'new item goes to the active closet');
  await p.click('.fab'); await act('nophoto'); await act('cat', 'top'); await act('color', 'green'); await act('save');
  ok(/Βρίσκεται στο: Αθήνα/.test(await p.innerText('#sheet')), 'duplicate tells its closet'); await shot('12-dup'); await act('dupmove');
  ok(await ev(b => { const g = S.items.filter(i => i.color === 'green'); return g.length === 1 && g[0].clo === b && g[0].w.length === 1 }, B), 'same item moved, not doubled, diary kept');

  // ---- several photos together: the closet chosen for one is kept for the next ----
  const pics = await ev(() => ['#c81e1e', '#1e8c3a'].map((c, k) => { const v = document.createElement('canvas'); v.width = v.height = 300; const x = v.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 300); x.fillStyle = c; k ? x.fillRect(60, 110, 190, 90) : x.fillRect(110, 40, 80, 220); return v.toDataURL('image/jpeg', .95).split(',')[1] }));
  await act('setclo', 'c1'); const was = await ev(() => S.items.length); await p.click('.fab');
  await p.locator('input[data-in][multiple]').setInputFiles(pics.map((b, k) => ({ name: k + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(b, 'base64') })));
  for (const k of [0, 1]) {
    await p.waitForSelector('#sheet [data-act=yes]'); await act('yes'); await act('cat', 'bag');
    if (!k) { await act('fold', 'clo'); await act('draftclo', B) }
    await act('save'); await p.waitForTimeout(150); if (await p.locator('[data-act=dupadd]').count()) { await act('dupadd'); await p.waitForTimeout(150) }
  }
  ok(await ev(([n, b]) => S.items.length === n + 2 && S.items.slice(0, 2).every(i => i.img && i.clo === b), [was, B]), 'two photos saved, both in the chosen closet');
  for (const id of await ev(() => S.items.slice(0, 2).map(i => i.id))) await ev(i => dbDel(i), id); await ev(() => reload().then(render));

  // ---- packing ----
  await act('setclo', 'c1'); await menu('pack'); await act('packto', B); await shot('13-pack'); await act('packgo'); await p.waitForFunction(() => S.pack.list);
  let L = await ev(() => ({ c: S.pack.list.cond, there: S.pack.list.there, from: S.pack.list.groups.flatMap(g => g.items).map(cloOf) }));
  ok(L.c === 'cold', 'weather of the destination', L); ok(L.there.some(x => x.cat === 'top') && L.there.some(x => x.cat === 'bottom'), 'counts what is already there', L); ok(L.from.every(x => x === 'c1' || x === 'me'), 'packs only from the starting closet', L);
  const n0 = await ev(b => S.items.filter(i => cloOf(i) === b).length, B), list = await ev(() => S.pack.list.groups.flatMap(g => g.items).map(i => i.id));
  for (const i of list) await act('packtick', i);
  await shot('14-pack-list'); const mv = await ev(() => packIds().length);
  if (mv) { await act('packmove'); ok(await ev(b => S.items.filter(i => cloOf(i) === b).length, B) === n0 + mv, 'ticked pieces moved to the destination') } else { ok(false, 'nothing to move', L) }
  ok(await ev(() => cloOf(S.items.find(i => i.id === 'i6'))) === 'me', '"with me" stays as it is');

  // ---- statistics, audit open without errors ----
  await menu('stats'); ok(/Ανά ντουλάπα/.test(await p.innerText('#sheet')), 'statistics per closet'); await act('close'); await menu('audit'); await p.waitForTimeout(300); await act('close');

  // ---- backup ----
  const dl = p.waitForEvent('download'); await p.click('header [data-act=menu]'); await p.waitForTimeout(260); await p.click('.drawer [data-act=export]'); const f = `${OUT}/backup.json`; await (await dl).saveAs(f);
  const state = q => q.evaluate(() => JSON.stringify({ c: CLO, i: S.items.map(i => [i.id, cloOf(i)]).sort() })), A = await state(p);
  const q = await mk(); await q.setInputFiles('[data-imp]', f); await q.waitForTimeout(1200); await q.waitForSelector('nav'); ok(await state(q) === A, 'backup restores closets and places on a new device', [await state(q), A]);
  await q.setInputFiles('[data-imp]', f); await q.waitForTimeout(1200); ok(await state(q) === A, 'importing twice changes nothing');
  const v4 = `${OUT}/v4.json`; fs.writeFileSync(v4, JSON.stringify({ app: 'closet-assistant', v: 4, items: ITEMS, settings: { loc: JSON.stringify({ name: 'Πάτρα', lat: 38.2, lon: 21.7 }) } }));
  const z = await mk(); await z.setInputFiles('[data-imp]', v4); await z.waitForTimeout(1200); await z.waitForSelector('nav'); ok(await z.evaluate(() => S.items.length === 12 && CLO.length === 1 && S.loc.name === 'Πάτρα'), 'older backup (v4) is read, with its location');
  await p.setInputFiles('[data-imp]', v4); await p.waitForTimeout(1200); ok(await ev(() => CLO.length === 2 && S.items.length === 13), 'older backup on top of two closets loses nothing');

  // ---- delete a closet: its items move ----
  await p.reload(); await p.waitForSelector('nav'); const before = await ev(() => S.items.length); await menu('closets'); await act('cloedit', 'c1'); await act('clodel'); await shot('15-delete'); await act('clodelto', B); await act('close');
  ok(await ev(b => CLO.length === 1 && CLO[0].id === b && S.clo === b && S.items.every(i => ['me', b].includes(cloOf(i))), B) && await ev(() => S.items.length) === before, 'deleted closet: every item kept');
  ok(await p.locator('.clobar').count() === 0, 'back to one closet: simple screen again');
  await p.reload(); await p.waitForSelector('nav'); ok(await grid() === before, 'and after a restart');

  // ---- English ----
  await ev(() => { localStorage.setItem('lang', 'en') }); await p.reload(); await p.waitForSelector('nav'); await menu('closets'); t = await p.innerText('#sheet'); ok(/New closet/.test(t) && !/[α-ω]/i.test(t.replace(/Εξοχικό|Φλώρινα, Ελλάδα/g, '')), 'English texts', t);
  ok(!errs.length, 'no script errors', errs);
  console.log(bad ? `\n${bad} FAILED` : '\nall passed', '| screenshots:', OUT); await br.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1) });
