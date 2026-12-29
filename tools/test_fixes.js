// Test of the fixes of version 1.2.1: search without accents, trips in a backup, full storage, "with me" during a trip, forecast that is asked
// again, one occasion per trip day.  python3 -m http.server 8765   then   node tools/test_fixes.js
const { chromium } = require('playwright');
const BASE = process.env.APP || 'http://127.0.0.1:8765/';
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
const pad = n => String(n).padStart(2, '0'), plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) };
const mk = (id, cat, color, o = {}) => ({ id, img: null, color, cat, occ: ['casual'], t: 1e12 + +id.slice(1), ...o });
const ITEMS = [mk('i1', 'top', 'white'), mk('i2', 'top', 'blue'), mk('i3', 'top', 'grey'), mk('i4', 'bottom', 'black'), mk('i5', 'bottom', 'navy'), mk('i6', 'shoes', 'white')];
const TWO = [{ id: 'c1', name: 'Πόλη', loc: null }, { id: 'c2', name: 'Εξοχικό', loc: null }];
const trip = o => ({ id: 't1', name: 'Test', dest: { name: 'Test', lat: 40, lon: 21 }, a: plus(1), b: plus(3), occs: ['casual'], from: 'c1', ids: [], days: {}, wx: {}, wxState: 'none', extras: [], chk: {}, moved: null, back: false, ...o });
(async () => {
  const br = await chromium.launch(), errs = [];
  const open = async (items, ls = {}, wx = { max: 20, min: 14, rain: 0 }) => {
    const c = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'el-GR' }); const st = { hits: 0, wx, msgs: [] };
    await c.route(/open-meteo\.com/, r => { st.hits++; if (!st.wx) return r.fulfill({ status: 500, body: '' }); const t = Array.from({ length: 16 }, (_, k) => plus(k)), f = v => t.map(() => v); r.fulfill({ json: { daily: { time: t, temperature_2m_max: f(st.wx.max), temperature_2m_min: f(st.wx.min), precipitation_probability_max: f(st.wx.rain) } } }) });
    const p = await c.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.stack)); p.on('dialog', d => { st.msgs.push(d.message()); d.accept() });
    await p.goto(BASE + 'index.html'); await p.waitForSelector('nav');
    await p.evaluate(async ([it, l]) => { localStorage.setItem('ml', '0'); for (const k in l) localStorage.setItem(k, JSON.stringify(l[k])); for (const i of it) await dbPut(i) }, [items, ls]);
    await p.reload(); await p.waitForSelector('nav'); return Object.assign(p, { st }) };
  const go = async (p, h = '') => { await p.goto(BASE + 'travel.html' + h); await p.waitForFunction(() => window.__ready) };
  const trips = p => p.evaluate(() => JSON.parse(localStorage.getItem('trips') || '[]')), clo = p => p.evaluate(async () => Object.fromEntries((await dbAll()).map(i => [i.id, i.clo])));
  const act = async (p, a, v) => { await p.locator(`[data-act="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}`).last().click(); await p.waitForTimeout(120) };

  const search = async () => {
    const p = await open([mk('i1', 'bottom', 'black', { sub: 'skirtmini' }), mk('i2', 'top', 'white', { brand: 'Κώστας' })]);
    for (const [q, n] of [['φούστα', 1], ['φουστα', 1], ['ΦΟΥΣΤΑ', 1], ['μαυρο', 1], ['κωστασ', 1], ['ΚΩΣΤΑΣ', 1], ['παλτο', 0]]) { await p.fill('#cs', q); const g = await p.locator('#gridwrap .tile').count(); ok(g === n, 'search «' + q + '»: ' + n, g) } };

  const backup = async () => {
    const p = await open(ITEMS, { trips: [trip({ id: 'told', name: 'Τώρα' }), trip({ id: 'tnew', name: 'Νέο' })] });
    const f = { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'closet-assistant', v: 5, items: ITEMS, settings: { skin: 'e', trips: JSON.stringify([trip({ id: 'told', name: 'Παλιό' }), trip({ id: 'tgone', name: 'Σβησμένο' })]) } })) };
    await p.setInputFiles('.drawer input[data-imp]', f); await p.waitForFunction(() => localStorage.getItem('skin') === 'e'); await p.waitForSelector('nav');
    const n = (await trips(p)).map(t => t.name); ok(n.join() === 'Τώρα,Νέο,Σβησμένο', 'import keeps the trips that are here and adds the missing one', n) };

  const full = async () => {
    const p = await open(ITEMS);
    const block = how => p.evaluate(h => { const P = IDBObjectStore.prototype, put = P.put; window.__free = () => { P.put = put }; window.__left = 1;
      P.put = function (...a) { if (h === 'later' && window.__left-- > 0) return put.apply(this, a); if (h === 'now') throw new DOMException('full', 'QuotaExceededError');
        const r = put.apply(this, a), t = this.transaction; Object.defineProperty(t, 'error', { value: new DOMException('full', 'QuotaExceededError') }); r.onsuccess = () => t.abort(); return r } }, how);
    for (const how of ['now', 'commit']) {
      await block(how); await p.evaluate(() => { draft = { id: null, clo: S.clo, img: null, color: 'red', cat: 'top', sub: 'crop', brand: 'Zeta', phase: 'form', dupOk: true, openBrand: true }; sheet() });
      await p.click('[data-act=save]'); await p.waitForTimeout(150);
      ok(/γέμισε/.test(await p.innerText('#toast')) && await p.inputValue('#brand') === 'Zeta', 'full storage (' + how + '): it says so and the form stays');
      if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/full.png' });
      await p.evaluate(() => __free()); await p.click('[data-act=save]'); await p.waitForTimeout(150);
      ok(await p.locator('.sheet').count() === 0 && await p.evaluate(() => S.items.filter(i => i.brand === 'Zeta').length) === (how === 'now' ? 1 : 2), 'with space again the same form is saved') }
    await block('later');
    await p.setInputFiles('.drawer input[data-imp]', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ v: 5, items: [mk('i50', 'top', 'red'), mk('i51', 'top', 'red'), mk('i52', 'top', 'red')] })) });
    await p.waitForSelector('#toast div'); await p.waitForTimeout(150); ok(/μπήκαν 1 από τα 3/.test(await p.innerText('#toast')), 'an import that does not fit says how much was added', await p.innerText('#toast')) };

  const withMe = async () => {
    for (const cl of [[{ id: 'c1', name: '', loc: null }], TWO]) {
      const p = await open(ITEMS, { closets: cl, trips: [trip({ ids: ['i1', 'i4'] })] }), n = cl.length + ' closet(s): ';
      const seen = c => p.evaluate(c => { if (c) setClo(c); S.tab = 'suggest'; const s = new Set(); for (let k = 0; k < 15; k++) { runPlan(); (S.outfits || []).forEach(o => o.main.forEach(i => s.add(i.id))) } return { ids: [...s], msg: S.msg } }, c);
      await go(p, '#trip=t1'); await act(p, 'mark'); await act(p, 'addp'); await act(p, 'addone', 'i2');
      let c = await clo(p); ok(c.i1 === 'me' && c.i2 === 'me' && c.i3 !== 'me', n + 'a piece added later also goes "with me"', c);
      await act(p, 'sclose'); await act(p, 'out', 'i1'); c = await clo(p); ok(c.i1 === undefined && c.i4 === 'me', n + 'a piece taken out goes back', c);
      await p.goto(BASE + 'index.html'); await p.waitForSelector('nav'); let s = await seen();
      ok(s.ids.length && !s.ids.includes('i2') && !s.ids.includes('i4') && s.ids.includes('i1') && /2 κομμάτια είναι σε βαλίτσα/.test(s.msg), n + 'pieces in the suitcase are not suggested, and it says so', s);
      if (cl.length > 1) { s = await seen('c2'); ok(s.ids.includes('i2') && s.ids.includes('i4'), 'at the other closet they are', s) }
      await go(p, '#trip=t1'); await act(p, 'tab', 'more'); await act(p, 'delask'); ok(/γυρίζουν/.test(await p.innerText('.sheet')), n + 'deleting says that the pieces go back'); await act(p, 'delyes');
      c = await clo(p); ok(Object.values(c).every(x => x !== 'me') && !(await trips(p)).length, n + 'after deleting, nothing is left "with me"', c) }
    const p = await open([...ITEMS, mk('i7', 'watch', 'black', { clo: 'me' })], { closets: TWO, trips: [trip({ ids: ['i1', 'i4', 'i7'] }), trip({ id: 't2', ids: ['i1'] })] });
    await go(p, '#trip=t1'); await act(p, 'mark'); await go(p); await act(p, 'open', 't2'); await act(p, 'mark');
    await p.evaluate(async () => { const i = itemById('i4'); i.clo = 'c2'; await dbPut(i) });
    await act(p, 'list'); await act(p, 'open', 't1'); await act(p, 'tab', 'more'); await act(p, 'delask'); await act(p, 'delyes');
    let c = await clo(p); ok(c.i7 === 'me' && c.i4 === 'c2', 'what the person put there is not touched', c); ok(c.i1 === 'me', 'a piece of another trip on its way stays', c);
    await act(p, 'open', 't2'); await act(p, 'tab', 'more'); await act(p, 'delask'); await act(p, 'delyes'); c = await clo(p); ok(c.i1 === undefined, 'and goes back with that one', c) };

  const weather = async () => {
    const p = await open([...ITEMS, mk('i8', 'outer', 'black')], { trips: [trip({ ids: ['i1', 'i4', 'i6'], days: { [plus(1)]: ['i1', 'i4', 'i6'] } })] }, { max: 9, min: 2, rain: 0 });
    await go(p); await act(p, 'open', 't1'); await p.waitForSelector('[data-act=wxkeep]'); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '/weather.png' });
    let t = (await trips(p))[0]; ok(Object.keys(t.wx).length === 3 && !t.wxState && /2–9°/.test(await p.innerText('.wx')), 'opening an early trip brings the forecast', t.wx); ok(t.ids.length === 3, 'the suitcase does not change by itself');
    const h = p.st.hits; await act(p, 'list'); await act(p, 'open', 't1'); ok(p.st.hits === h, 'not asked again right away');
    await p.locator('[data-act=regen]').first().click(); await p.waitForTimeout(150); t = (await trips(p))[0]; ok(t.ids.includes('i8') && !t.wxNew && await p.locator('[data-act=wxkeep]').count() === 0, 'adapting packs the coat', t.ids);
    p.st.wx = { max: 21, min: 15, rain: 0 }; await act(p, 'regen'); t = (await trips(p))[0]; ok(t.wx[plus(2)].tmax === 21 && !t.ids.includes('i8'), '"start again" asks for the forecast', t.wx);
    p.st.wx = null; await act(p, 'regen'); t = (await trips(p))[0]; ok(t.wx[plus(2)].tmax === 21 && !t.wxState && await p.locator('[data-act=regen]:not([disabled])').count() === 1, 'a failed request keeps the last forecast', t.wxState);
    const q = await open(ITEMS, { trips: [trip({ ids: ['i1'] })] }, null); await go(q, '#trip=t1'); await q.waitForFunction(() => /Δεν φορτώθηκε/.test(document.querySelector('#app').innerText)); ok(true, 'the first request failed: it says so') };

  const occasions = async () => {
    const F = { occ: ['formal'] }, S = { occ: ['sport'] };
    const p = await open([mk('i1', 'top', 'white', F), mk('i2', 'top', 'blue', F), mk('i3', 'bottom', 'navy', F), mk('i4', 'shoes', 'black', F), mk('i5', 'top', 'grey', S), mk('i6', 'top', 'black', S), mk('i7', 'bottom', 'black', S), mk('i8', 'shoes', 'white', S), mk('i9', 'outer', 'black')]);
    await go(p);
    const run = (t, n = 60) => p.evaluate(([t, n]) => { const r = { mixed: 0, empty: 0, days: 0, seq: new Set(), changed: 0, same: 0 };
      for (let k = 0; k < n; k++) { const x = plan(t), T = { ...t, days: x.days, docc: x.docc }; r.seq.add(Object.values(x.docc).sort().join());
        const all = Object.entries(x.days); const d = all[1][0], y = plan(T, undefined, d); if (y.days[d].join() === x.days[d].join()) r.same++; all.push([d, y.days[d]]);
        r.empty += rangeD(t.a, t.b).length - Object.keys(x.days).length;
        for (const [, v] of all) { r.days++; const l = v.map(itemById).filter(i => i.cat !== 'outer'); if (l.length < 3 || !t.occs.some(o => l.every(i => occOf(i).includes(o)))) r.mixed++ } } return { ...r, seq: [...r.seq] } }, [t, n]);
    let r = await run(trip({ b: plus(4), occs: ['formal', 'sport'] })); ok(!r.mixed && !r.empty && !r.same, 'clothes and shoes of a day share one occasion', r); ok(r.seq.join() === 'formal,formal,sport,sport', 'the occasions take turns', r.seq);
    r = await run(trip({ b: plus(7), occs: ['formal', 'sport'] })); ok(!r.mixed && !r.empty, 'a longer trip than the clothes: no empty and no mixed day', r);
    ok(await p.evaluate(t => { t.wx = Object.fromEntries(rangeD(t.a, t.b).map(d => [d, { tmax: 8, tmin: 2, rain: 0 }])); return Object.values(plan(t).days).every(v => v.includes('i9')) }, trip({ occs: ['casual', 'formal', 'sport'] })), 'in the cold the coat comes along whatever its occasion');
    const m = await p.evaluate(t => { S.items = S.items.filter(i => i.id !== 'i4'); const r = plan(t); return { m: r.missing, d: Object.values(r.days).flat() } }, trip({ occs: ['formal', 'sport'] })); ok(m.m.includes('Παπούτσια') && m.d.includes('i8'), 'no formal shoes: it says so instead of taking trainers', m);
    const q = await open(Array.from({ length: 12 }, (_, k) => mk('i' + (k + 1), ['top', 'bottom', 'shoes'][k % 3], ['white', 'black', 'grey', 'navy'][k >> 2], { occ: k < 9 ? ['casual'] : ['formal'] }))); await go(q);
    ok(await q.evaluate(t => { const c = Object.values(plan(t).docc); return c.filter(x => x === 'casual').length > c.filter(x => x === 'formal').length && c.includes('formal') }, trip({ occs: ['formal', 'casual'] })), 'everyday gets more days than the others') };

  await Promise.all([search, backup, full, withMe, weather, occasions].map(f => f().catch(e => ok(false, f.name + ' stopped: ' + e.message.split('\n').slice(0, 3).join(' ')))));
  ok(!errs.length, 'no script errors', errs);
  console.log(bad ? `\n${bad} FAILED` : '\nall passed'); await br.close(); process.exit(bad ? 1 : 0);
})();
