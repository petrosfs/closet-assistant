// Test of the suggestions (warmth, variety, "change only this"), of the diary for another day, the laundry and the bin. No photos or network needed.
// python3 -m http.server 8765   then   node tools/test_suggest.js        SHOTS=<folder> also saves pictures.
const { chromium } = require('playwright');
const BASE = new URL('.', process.env.APP || 'http://127.0.0.1:8765/index.html').href, SHOTS = process.env.SHOTS;
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
const mk = (id, cat, sub, color, o = {}) => ({ id, img: null, cat, sub, color, occ: ['casual', 'smart'], t: 1e12 + +id.slice(1), ...o });
const ITEMS = [mk('i1', 'top', 'tshirt', 'white'), mk('i2', 'top', 'shirt', 'blue'), mk('i3', 'top', 'sweater', 'grey', { mat: 'wool' }), mk('i4', 'top', 'polo', 'navy'), mk('i5', 'top', 'hoodie', 'black'), mk('i6', 'top', 'tshirt', 'red'),
  mk('i7', 'bottom', 'jeans', 'blue'), mk('i8', 'bottom', 'shorts', 'beige'), mk('i9', 'bottom', 'trousers', 'black'), mk('i10', 'bottom', 'chinos', 'beige'), mk('i11', 'shoes', 'sneakers', 'white'), mk('i12', 'shoes', 'loafers', 'brown'), mk('i13', 'shoes', 'sneakers', 'black'),
  mk('i14', 'outer', 'puffercoat', 'black'), mk('i15', 'outer', 'denimjacket', 'blue'), mk('i16', 'bag', 'tote', 'brown'), mk('i17', 'watch', undefined, 'black'), mk('i18', 'hat', 'beanie', 'grey'), mk('i19', 'tie', 'necktie', 'navy')];
(async () => {
  const br = await chromium.launch(), errs = [];
  const open = async (page, tmax, tmin, rain = 0) => {
    const c = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOTS ? 2 : 1, serviceWorkers: 'block', locale: 'el-GR' });
    await c.route(/open-meteo/, r => r.fulfill({ json: { daily: { temperature_2m_max: [tmax, tmax], temperature_2m_min: [tmin, tmin], precipitation_probability_max: [rain, rain] }, hourly: { temperature_2m: Array(48).fill(tmax) } } }));
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.stack)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()) }); p.on('dialog', d => d.accept());
    await p.goto(BASE + 'index.html'); await p.waitForSelector('nav');
    await p.evaluate(async l => { localStorage.setItem('ml', '0'); localStorage.setItem('loc', JSON.stringify({ name: 'Αθήνα', lat: 38, lon: 23.7, mine: false })); for (const i of l) await dbPut(i) }, ITEMS);
    await p.goto(BASE + page); await p.waitForSelector('nav'); return p };
  const p = await open('index.html', 24, 18), wait = () => p.waitForTimeout(120), shot = async n => { if (SHOTS) { await p.waitForTimeout(300); await p.screenshot({ path: SHOTS + '/' + n + '.png' }) } };

  /* ---- warmth ---- */
  const rate = (w, ids, o = {}) => p.evaluate(([w, ids, o]) => { let n = 0; const pool = S.items.filter(i => !(o.without || []).includes(i.id)); for (let k = 0; k < 150; k++) n += plan(pool, 'casual', w, !!o.cold, '', null, 0).outfits.filter(x => [...x.main, ...x.acc].some(i => ids.includes(i.id))).length; return n }, [w, ids, o]);
  const W = (tmax, tmin, rain = 0) => ({ tmax, tmin, rain });
  ok(await rate(W(36, 26), ['i3', 'i5', 'i14', 'i18']) === 0, 'at 36 degrees no wool, hoodie, winter coat or beanie');
  ok(await rate(W(24, 18), ['i3', 'i5', 'i18']) === 0, 'at 24 degrees no wool, hoodie or beanie');
  ok(await rate(W(5, 0), ['i8']) === 0, 'at 5 degrees no shorts');
  { const n = await rate(W(5, 0), ['i14']); ok(n === 450, 'at 5 degrees the winter coat, not the denim jacket', n) }
  ok(await rate(W(28, 21, 80), ['i14']) === 0, 'warm rain does not bring a winter coat');
  ok(await p.evaluate(() => { const l = S.items.filter(i => ['i3', 'i7'].includes(i.id)), r = plan(l, 'casual', { tmax: 36, tmin: 26, rain: 0 }, false, '', null, 0); return r.outfits.length === 1 && r.msgs.includes('wxBad') }), 'only a woollen jumper at 36 degrees: suggested, but it says that it does not suit');
  ok(await p.evaluate(() => { const m = S.items.find(i => i.id === 'i3'); return plan(S.items, 'casual', { tmax: 36, tmin: 26, rain: 0 }, false, '', m, 0).outfits.every(o => o.main.includes(m)) }), 'a piece the person asked for always stays');
  ok(await p.evaluate(() => Object.keys(SUBCAT).filter(k => ['top', 'bottom', 'dress', 'jumpsuit', 'outer'].includes(SUBCAT[k]) && !Warm.range({ cat: 'x', sub: k })).join()) === '', 'every type of clothing has a temperature range');

  /* ---- variety ---- */
  const v = await p.evaluate(() => { let t = 0, s = 0, same = 0; for (let k = 0; k < 300; k++) { const r = plan(S.items, 'casual', { tmax: 21, tmin: 16, rain: 0 }, false, '', null, 0).outfits, f = c => new Set(r.map(o => (o.main.find(i => i.cat === c) || {}).id)).size; if (f('top') < 3) t++; if (f('shoes') < 3) s++; if (new Set(r.map(o => o.main.map(i => i.id).sort().join())).size < 3) same++ } return { t, s, same } });
  ok(v.t <= 15 && v.s <= 30 && !v.same, 'three suggestions rarely share a top or shoes', v);
  await p.click('nav [data-v=suggest]'); await p.waitForFunction(() => S.wxAll); await p.click('[data-act=go]'); await wait(); await p.locator('.outfit').first().scrollIntoViewIfNeeded(); await shot('1-protaseis');
  { const keys = () => p.evaluate(() => S.outfits.map(o => baseKey(o.main))); const a = await keys(); await p.click('[data-act=go]'); await wait(); const b = await keys(); ok(!b.some(k => a.includes(k)), '"more suggestions" brings other ones', [a, b]) }

  /* ---- change only this ---- */
  const ids = () => p.evaluate(() => S.outfits.map(o => [...o.main, ...o.acc].map(i => i.id)));
  { const a = await ids(); await p.locator('[data-act=swap][data-v="0:0"]').click(); await wait(); const b = await ids();
    ok(a[0][0] !== b[0][0] && JSON.stringify(a[0].slice(1)) === JSON.stringify(b[0].slice(1)) && JSON.stringify(a.slice(1)) === JSON.stringify(b.slice(1)), 'only that piece changes', [a, b]);
    const seen = new Set([a[0][0], b[0][0]]); for (let k = 0; k < 2; k++) { await p.locator('[data-act=swap][data-v="0:0"]').click(); seen.add((await ids())[0][0]) } ok(seen.size === 4, 'each press brings a piece not seen yet', [...seen]) }
  ok(await p.evaluate(() => { const r = S.items.find(i => i.id === 'i2'), pool = S.items.filter(i => i.cat !== 'top' || ['i2', 'i6'].includes(i.id)), o = { occ: 'smart', w: null, ts: [], shown: [], mood: '' }, tie = S.items.find(i => i.id === 'i19'), of = { main: [r, S.items.find(i => i.id === 'i9')], acc: [tie] }; const n = swapPiece(of, 0, { pool, o, must: null }); return n.main[0].id === 'i6' && !n.acc.length }), 'a tie does not stay on a T-shirt');
  await p.click('nav [data-v=closet]'); await p.locator('[data-act=item][data-v=i1]').click(); await p.click('[data-act=wantwear]'); await p.click('[data-act=go]'); await wait();
  ok(await p.evaluate(() => S.outfits.every((o, k) => { const j = o.main.findIndex(i => i.id === 'i1'); return j >= 0 && !document.querySelector(`[data-act=swap][data-v="${k}:${j}"]`) })), 'the piece the person asked for has no change button'); await p.click('[data-act=clearmust]');

  /* ---- diary ---- */
  const day = n => p.evaluate(n => { const d = new Date(); d.setDate(d.getDate() + n); return dayStr(d) }, n), y = await day(-1), y5 = await day(-5), worn = id => p.evaluate(id => S.items.find(i => i.id === id).w || [], id);
  await p.click('nav [data-v=diary]'); await p.click('[data-act=past]'); ok(await p.inputValue('[data-past]') === y && await p.locator('[data-act=pastsave]').isDisabled(), 'opens on yesterday, nothing chosen yet');
  await p.fill('[data-past]', y5); await p.click('[data-act=pastpick][data-v=i1]'); await p.click('[data-act=pastpick][data-v=i7]'); await shot('2-allh-mera'); await p.click('[data-act=pastsave]'); await wait();
  ok((await worn('i1')).join() === y5 && (await worn('i7')).join() === y5 && !(await worn('i2')).length, 'the chosen pieces are written on that day'); await shot('3-imerologio');
  await p.locator(`.dayh [data-act=past][data-v="${y5}"]`).click(); ok(await p.locator('.pickg [disabled]').count() === 2, 'pieces already written are fixed'); await p.fill('[data-past]', await day(2)); await p.click('[data-act=pastpick][data-v=i2]'); ok(await p.locator('[data-act=pastsave]').isDisabled(), 'a future day is refused'); await p.click('[data-x]');
  await p.click('nav [data-v=closet]'); await p.locator('[data-act=item][data-v=i1]').click(); await p.click('[data-act=past][data-v=item]'); await p.click('[data-act=pastsave]'); await wait(); ok((await worn('i1')).join() === [y5, y].join(), 'from the page of a piece; days stay in order');

  /* ---- laundry ---- */
  await p.locator('[data-act=item][data-v=i1]').click(); await shot('4-kommati'); await p.click('[data-act=washone]'); await wait(); await p.click('[data-act=editview]'); await p.click('[data-act=save]'); await wait();
  ok(await p.evaluate(() => S.items.find(i => i.id === 'i1').wash === true) && await p.locator('[data-v=i1] .wb').count() === 1, 'marked, kept after an edit, shown on the photo');
  await p.click('nav [data-v=suggest]'); let seen = 0; for (let k = 0; k < 8; k++) { await p.click('[data-act=go]'); if ((await ids()).flat().includes('i1')) seen++ } ok(!seen && /1 κομμάτι είναι στο πλυντήριο/.test(await p.innerText('main')), 'not suggested, and the page says why');
  ok(await p.evaluate(() => cleanItem(S.items.find(i => i.id === 'i1')).wash === true), 'travels with the backup');
  const menu = async k => { await p.click('header [data-act=menu]'); await p.waitForTimeout(260); await p.click(`.drawer [data-act=${k}]`); await wait() };
  await menu('wash'); await shot('5-plyntirio'); await p.click('[data-act=washall]'); await wait(); ok(await p.evaluate(() => !S.items.some(i => i.wash)), 'all clean');

  /* ---- bin ---- */
  await p.click('nav [data-v=closet]'); const del = async id => { await p.locator(`[data-act=item][data-v=${id}]`).click(); await p.click('[data-act=editview]'); await p.click('[data-act=del]'); await wait() }, has = id => p.evaluate(id => S.items.some(i => i.id === id), id);
  await del('i6'); ok(!await has('i6') && await p.locator('[data-act=item][data-v=i6]').count() === 0, 'deleted'); await shot('6-anairesi'); await p.click('#toast [data-act=unbin]'); await wait(); ok(await has('i6'), 'undo');
  await del('i6'); await p.reload(); await p.waitForSelector('nav'); ok(!await has('i6') && await p.evaluate(() => S.trash.length === 1), 'still in the bin after a restart');
  { const t = await br.contexts()[0].newPage(); await t.goto(BASE + 'travel.html'); await t.waitForFunction(() => window.__ready); ok(await t.evaluate(() => S.items.length === 18), 'the trip page does not see it');
    const r = await t.evaluate(() => { S.items.forEach(i => { delete i.ssn }); let n = 0; for (let k = 0; k < 60; k++) { const a = today(), tr = { a, b: addD(a, 1), occs: ['casual'], from: CLO[0].id, wx: {} }; for (const d of rangeD(tr.a, tr.b)) tr.wx[d] = { tmax: 34, tmin: 25, rain: 0 }; for (const id of Object.values(plan(tr).days).flat()) if (['i3', 'i5'].includes(id)) n++ } return n }); ok(r === 0, 'trip: no wool or hoodie at 34 degrees', r); await t.close() }
  await menu('bin'); await shot('7-kados'); await p.click('[data-act=unbin]'); await wait(); ok(await has('i6') && await p.evaluate(() => S.trash.length === 0 && !('del' in S.items.find(i => i.id === 'i6'))), 'restored from the bin'); await p.click('[data-x]');
  await del('i6'); await menu('bin'); await p.click('[data-act=binall]'); await wait(); ok(await p.evaluate(async () => !(await dbAll()).some(i => i.id === 'i6')), 'emptied'); await p.click('[data-x]');
  await p.evaluate(async () => { const o = S.items.find(i => i.id === 'i5'); await dbPut({ ...o, del: Date.now() - 31 * 864e5 }); const q = S.items.find(i => i.id === 'i4'); await dbPut({ ...q, del: Date.now() - 29 * 864e5 }) }); await p.reload(); await p.waitForSelector('nav'); await wait();
  ok(await p.evaluate(async () => { const a = await dbAll(); return !a.some(i => i.id === 'i5') && S.trash.map(i => i.id).join() === 'i4' }), 'gone for good after 30 days, not before');
  { const b = await p.evaluate(async () => { const it = { ...(await dbAll()).find(i => i.id === 'i4') }; delete it.del; await importData(new File([JSON.stringify({ items: [it] })], 'b.json')); return S.items.some(i => i.id === 'i4') && !S.trash.length }); ok(b, 'a backup brings back a piece that is in the bin') }

  ok(!errs.length, 'no errors', errs.slice(0, 3));
  await br.close(); console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0)
})().catch(e => { console.log(e); process.exit(1) });
