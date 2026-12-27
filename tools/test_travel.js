// Test of the trip mode (travel.html): headless Chromium, weather and city search mocked.
// python3 -m http.server 8765   then   node tools/test_travel.js
const { chromium } = require('playwright');
const BASE = process.env.APP || 'http://127.0.0.1:8765/';
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
const pad = n => String(n).padStart(2, '0'), ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d) };
const FLO = { name: 'Φλώρινα', admin1: 'Δυτική Μακεδονία', country: 'Ελλάδα', latitude: 40.78, longitude: 21.4 };
const mk = (id, cat, color, o = {}) => ({ id, img: null, color, cat, occ: ['casual'], t: 1e12 + +id.slice(1), ...o });
const ITEMS = [mk('i1', 'top', 'white'), mk('i2', 'top', 'blue'), mk('i3', 'top', 'red'), mk('i4', 'top', 'black'), mk('i5', 'top', 'beige'), mk('i6', 'top', 'green'),
  mk('i7', 'bottom', 'black'), mk('i8', 'bottom', 'navy'), mk('i9', 'bottom', 'beige'), mk('i10', 'shoes', 'white'), mk('i11', 'shoes', 'black'),
  mk('i12', 'outer', 'black'), mk('i13', 'outer', 'navy'), mk('i14', 'bag', 'brown'), mk('i15', 'watch', 'black'), mk('i16', 'top', 'pink', { clo: 'c2' })];
const CL = [{ id: 'c1', name: 'Αθήνα' }, { id: 'c2', name: 'Εξοχικό' }];
(async () => {
  const br = await chromium.launch({ headless: true }), errs = [];
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'el-GR' });
  await ctx.route(/open-meteo\.com/, r => {
    const u = new (require('url').URL)(r.request().url());
    if (u.hostname.startsWith('geocoding')) return r.fulfill({ json: { results: /φλ/i.test(u.searchParams.get('name')) ? [FLO] : [] } });
    const time = Array.from({ length: 16 }, (_, k) => plus(k));
    r.fulfill({ json: { daily: { time, temperature_2m_max: time.map(() => 9), temperature_2m_min: time.map(() => 2), precipitation_probability_max: time.map((_, k) => k === 3 ? 80 : 10) } } });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.stack)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()) }); p.on('dialog', d => d.accept());
  await p.goto(BASE + 'index.html'); await p.waitForSelector('nav');
  await p.evaluate(async ([items, cl]) => { localStorage.setItem('closets', JSON.stringify(cl)); localStorage.setItem('clo', 'c1'); for (const i of items) await dbPut(i) }, [ITEMS, CL]);
  await p.reload(); await p.waitForSelector('nav');
  await p.click('header [data-act=menu]'); await p.waitForTimeout(260);
  ok(await p.locator('.drawer a[href="travel.html"]').count() === 1, 'main app: one link to the trip mode');
  ok(await p.locator('[href^="travel.html#trip"]').count() === 0, 'main app: no reminder without a trip');

  await p.goto(BASE + 'travel.html'); await p.waitForFunction(() => window.__ready);
  const act = async (a, v) => { await p.locator(`[data-act="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}`).last().click(); await p.waitForTimeout(80) };
  const trips = () => p.evaluate(() => JSON.parse(localStorage.getItem('trips') || '[]'));
  const dbItems = () => p.evaluate(() => dbAll());
  ok(/Δεν έχεις ταξίδια/.test(await p.innerText('#app')), 'empty list');
  await act('new'); ok(await p.locator('[data-act=create][disabled]').count() === 1, 'create is disabled until filled in');
  await p.fill('#q', 'ξξξξ'); await act('find'); await p.waitForTimeout(200); ok(/δεν βρέθηκε/i.test(await p.innerText('#app')), 'unknown city says so');
  await p.fill('#q', 'Φλώρινα'); await act('find'); await p.waitForSelector('[data-act=pickdest]'); await act('pickdest', 0);
  await p.fill('#da', plus(2)); await p.dispatchEvent('#da', 'change'); await p.fill('#db', plus(1)); await p.dispatchEvent('#db', 'change');
  ok(await p.inputValue('#db') >= await p.inputValue('#da') || await p.locator('[data-act=create][disabled]').count() === 1, 'return before departure is not accepted');
  await p.fill('#db', plus(5)); await p.dispatchEvent('#db', 'change');
  await act('from', 'c1'); await act('create'); await p.waitForSelector('.wx');
  let t = (await trips())[0];
  ok(t && t.dest.name.startsWith('Φλώρινα') && t.a === plus(2) && t.b === plus(5), 'trip saved with destination and dates', t && [t.dest, t.a, t.b]);
  ok(Object.keys(t.days).length === 4 && Object.values(t.days).every(d => d.length >= 3), 'an outfit for each of the 4 days');
  ok(Object.keys(t.wx).length === 4, 'forecast for the trip days only');
  const byId = Object.fromEntries(ITEMS.map(i => [i.id, i]));
  ok(!t.ids.includes('i16'), 'a piece from the other closet is not packed');
  ok(Object.values(t.days).every(d => d.some(id => byId[id].cat === 'outer')), 'cold: every day has a coat or jacket');
  ok(Object.values(t.days).every(d => d.some(id => byId[id].cat === 'shoes')), 'shoes every day');
  const key = d => d.slice().sort().join(); ok(new Set(Object.values(t.days).map(key)).size === 4, 'no outfit repeats');
  ok(new Set(Object.values(t.days).map(d => d.find(id => byId[id].cat === 'top'))).size === 4, 'no top repeats while another is free');
  ok(t.ids.length < ITEMS.length - 1, 'the suitcase is smaller than the closet', t.ids.length);
  ok(/2–9°|2-9°/.test(await p.innerText('.wx')) || /2–9/.test(await p.innerText('.wx')), 'forecast strip shows the temperatures');
  await act('tab', 'days'); ok(await p.locator('.card .strip').count() === 4, 'days tab: 4 cards'); 
  const before = key((await trips())[0].days[plus(3)]);
  await p.locator(`[data-act=regenday][data-v="${plus(3)}"]`).click(); await p.waitForTimeout(100);
  const after = (await trips())[0].days[plus(3)]; ok(after.length >= 3, 'changing a day keeps a full outfit');
  const body = d => key(d.filter(id => ['top', 'bottom'].includes(byId[id].cat))), dayList = async () => Object.values((await trips())[0].days);
  ok(key(after) !== before && new Set((await dayList()).map(body)).size === 4, 'a changed day differs from before and from the other days');
  await act('tab', 'bag');
  // taking a piece out
  t = (await trips())[0]; const was = t.days, gone = t.days[plus(3)].find(id => byId[id].cat === 'top'); await act('out', gone); t = (await trips())[0];
  ok(!t.ids.includes(gone) && Object.values(t.days).every(d => !d.includes(gone)), 'a removed piece leaves the list and the days');
  ok(Object.values(t.days).every(d => d.length >= 3), 'days refilled without it');
  ok(Object.values(t.days).every(d => ['top', 'bottom', 'shoes', 'outer'].every(c => d.filter(id => byId[id].cat === c).length === 1)), 'every day still has a top, bottom, shoes and coat', t.days);
  ok(Object.keys(was).every(d => was[d].includes(gone) || key(was[d]) === key(t.days[d])), 'days without the removed piece stay as they were');
  await act('addp'); const n = await p.locator('.sheet .grid button').count(); ok(n > 0, 'add-piece sheet lists other pieces'); await p.locator('.sheet .grid button').first().click(); await act('sclose');
  ok((await trips())[0].ids.length === t.ids.length + 1, 'added piece joins the suitcase');
  // other things
  await act('tab', 'more'); ok(await p.locator('.card > .pk').count() === 7, 'default non-clothing list'); 
  await p.fill('#xn', 'Αντηλιακό'); await act('xadd'); await act('xdel', (await trips())[0].extras[0].id);
  await p.reload(); await p.waitForFunction(() => window.__ready); await act('open', (await trips())[0].id); await act('tab', 'more');
  ok(await p.locator('.card > .pk').count() === 7 && /Αντηλιακό/.test(await p.innerText('#app')), 'list edits are kept after reload');
  await act('xchk', (await trips())[0].extras[0].id); ok((await trips())[0].extras[0].d === true, 'ticking an item');
  // with me + return
  await act('tab', 'bag'); const packed = (await trips())[0].ids.length; await act('mark');
  let di = await dbItems(); t = (await trips())[0];
  ok(t.ids.every(id => di.find(i => i.id === id).clo === 'me') && Object.keys(t.moved).length === packed, 'marked "with me"');
  ok(di.find(i => i.id === 'i16').clo === 'c2', 'other pieces untouched');
  await p.goto(BASE + 'index.html'); await p.waitForSelector('nav'); ok(await p.locator('[href^="travel.html#trip"]').count() === 0, 'main app: no reminder while the trip is still ahead');
  await p.evaluate(() => { const a = JSON.parse(localStorage.getItem('trips')); const d = new Date(); d.setDate(d.getDate() - 1); const s = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); a[0].a = s; a[0].b = s; localStorage.setItem('trips', JSON.stringify(a)) });
  await p.reload(); await p.waitForSelector('nav'); ok(await p.locator('[href^="travel.html#trip"]').count() === 1, 'main app: reminder after the trip');
  await p.screenshot({ path: '/tmp/travel-main-reminder.png' });
  await p.click('[href^="travel.html#trip"]'); await p.waitForFunction(() => window.__ready); await p.waitForSelector('[data-act=giveback]');
  ok(/τελείωσε/.test(await p.innerText('#app')), 'trip page opens with the reminder');
  await p.screenshot({ path: '/tmp/travel-return.png' });
  await act('giveback'); di = await dbItems();
  ok(t.ids.every(id => { const c = di.find(i => i.id === id).clo; return c === undefined || c === 'c1' }), 'pieces are back in their closet');
  ok((await trips())[0].back === true && await p.locator('[data-act=giveback]').count() === 0, 'return recorded');
  await p.goto(BASE + 'index.html'); await p.waitForSelector('nav'); ok(await p.locator('[href^="travel.html#trip"]').count() === 0, 'main app: reminder gone');
  // far in the future: no forecast
  await p.goto(BASE + 'travel.html'); await p.waitForFunction(() => window.__ready); await act('new');
  await p.fill('#q', 'Φλώρινα'); await act('find'); await p.waitForSelector('[data-act=pickdest]'); await act('pickdest', 0);
  await p.fill('#da', plus(60)); await p.dispatchEvent('#da', 'change'); await p.fill('#db', plus(62)); await p.dispatchEvent('#db', 'change'); await act('create'); await p.waitForSelector('.wx');
  ok(/Δεν υπάρχει ακόμα πρόγνωση/.test(await p.innerText('#app')), 'far-away trip says there is no forecast yet');
  ok(Object.keys((await trips()).at(-1).days).length === 3, 'still plans 3 days');
  await p.screenshot({ path: '/tmp/travel-far.png' });
  // backup carries the trips
  await p.goto(BASE + 'index.html'); await p.waitForSelector('nav');
  const bk = await p.evaluate(async () => { let txt = ''; const orig = URL.createObjectURL; URL.createObjectURL = b => { b.text().then(x => { window.__bk = x }); return orig(b) }; exportData(); await new Promise(r => setTimeout(r, 300)); return window.__bk });
  const bj = JSON.parse(bk); ok(bj.settings && bj.settings.trips && JSON.parse(bj.settings.trips).length === 2, 'backup contains the trips');
  const okImp = await p.evaluate(async b => { const r = cleanSettings(JSON.parse(b).settings); return !!r.trips && !!r.tripExtras }, bk); ok(okImp, 'trips and the extras list pass the import check');
  ok(await p.evaluate(() => !cleanSettings({ trips: '[{"id":"x","name":"<b>","dest":{"lat":"a"}}]' }).trips), 'a malformed trip is refused on import');
  await p.goto(BASE + 'travel.html'); await p.waitForFunction(() => window.__ready); await act('open', (await trips()).at(-1).id);
  // delete
  await act('tab', 'more'); await act('delask'); await act('delyes'); ok((await trips()).length === 1, 'trip deleted');
  ok((await dbItems()).length === ITEMS.length, 'deleting a trip leaves the clothes alone');
  ok(errs.length === 0, 'no console errors', errs);
  console.log(bad ? `\n${bad} FAILED` : '\nall passed'); await br.close(); process.exit(bad ? 1 : 0);
})();
