// Test of the closet suggestion from the device position (headless Chromium, position and weather mocked).
// python3 -m http.server 8765   then   node tools/test_geo.js
const { chromium } = require('playwright');
const URL = process.env.APP || 'http://127.0.0.1:8765/index.html';
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
const ATH = { lat: 37.98, lon: 23.72 }, FLO = { lat: 40.78, lon: 21.4 };
const CL = [{ id: 'c1', name: 'Αθήνα', loc: { name: 'Αθήνα, Ελλάδα', ...ATH, mine: false } }, { id: 'c2', name: 'Εξοχικό', loc: { name: 'Φλώρινα, Ελλάδα', ...FLO, mine: false } }, { id: 'c3', name: 'Χωρίς πόλη' }];
(async () => {
  const br = await chromium.launch({ headless: true }), errs = [], dialogs = [];
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'el-GR', permissions: [], geolocation: { latitude: ATH.lat, longitude: ATH.lon } });
  await ctx.route(/open-meteo\.com/, r => r.fulfill({ json: { daily: { temperature_2m_max: [20, 20], temperature_2m_min: [12, 12], precipitation_probability_max: [0, 0] }, hourly: { temperature_2m: Array(48).fill(20) } } }));
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.stack)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()) }); p.on('dialog', d => { dialogs.push(d.message()); d.accept() });
  await p.goto(URL); await p.waitForSelector('nav');
  const seed = async (extra = {}) => { await p.evaluate(([c, x]) => { localStorage.setItem('closets', JSON.stringify(c)); localStorage.setItem('clo', 'c1'); for (const k in x) localStorage.setItem(k, x[k]) }, [CL, extra]); await p.reload(); await p.waitForSelector('nav'); };
  const act = async (a, v) => { await p.locator(`[data-act="${a}"]${v === undefined ? '' : `[data-v="${v}"]`}`).last().click(); await p.waitForTimeout(60) };
  const banner = () => p.locator('[data-act=sugyes]').count();
  const at = async pos => { await ctx.setGeolocation({ latitude: pos.lat, longitude: pos.lon }); };
  const check = async () => { await p.evaluate(() => checkNear(true)); await p.waitForTimeout(400) };

  await seed();
  ok(await p.evaluate(() => S.sug) === false, 'off by default');
  await ctx.grantPermissions(['geolocation']); await at(FLO); await p.reload(); await p.waitForSelector('nav'); await p.waitForTimeout(400);
  ok(await banner() === 0, 'off: nothing is asked even when at another closet');

  // enable from Settings
  await p.click('header [data-act=menu]'); await p.waitForTimeout(260); await p.click('.drawer [data-act=settings]').catch(() => {});
  const hasSwitch = await p.locator('[data-act=togglesug]').count();
  ok(hasSwitch === 1, 'switch is in Settings');
  await act('togglesug'); await at(FLO); await p.waitForFunction(() => S.cloSug, null, { timeout: 4000 }).catch(() => {});
  ok(await p.evaluate(() => S.sug && localStorage.getItem('cloGeo') === '1'), 'switched on');
  await p.evaluate(() => { panel = null; render() });
  await check();
  ok(await banner() === 1, 'at Florina while in the Athens closet: suggests the second closet');
  ok(/Εξοχικό/.test(await p.innerText('.small:has([data-act=sugyes])')), 'names the closet');
  ok(await p.evaluate(() => S.clo) === 'c1', 'not switched by itself');

  // not now
  await act('sugno'); ok(await banner() === 0 && await p.evaluate(() => S.clo) === 'c1', 'not now: hidden, closet unchanged');
  await check(); ok(await banner() === 0, 'not now: not asked again at the same place');
  await p.reload(); await p.waitForSelector('nav'); await p.waitForTimeout(500); ok(await banner() === 0, 'not now: still hidden after reopening');
  await at({ lat: 38.5, lon: 22.0 }); await check(); ok(await banner() === 0, 'far from every closet: nothing asked');
  await at(FLO); await check(); ok(await banner() === 1, 'back at the same closet after being elsewhere: asked again');

  // accept
  await act('sugyes'); ok(await p.evaluate(() => S.clo) === 'c2' && await banner() === 0, 'accepted: switched to the suggested closet');
  await check(); ok(await banner() === 0, 'already in that closet: no banner');
  await at(ATH); await check(); ok(await banner() === 1 && /Αθήνα/.test(await p.innerText('.small:has([data-act=sugyes])')), 'at the first closet: suggests going back');

  // precision rules
  await p.evaluate(() => { CLO[0].loc.mine = true; CLO[1].loc.mine = false; saveClo() });
  await at({ lat: ATH.lat + 0.1, lon: ATH.lon }); // ~11 km: outside 3 km for a "my location" closet
  await p.evaluate(() => { S.clo = 'c2'; ls.del('cloNo') }); await check();
  ok(await banner() === 0, 'place set with "my location": needs to be within 3 km');
  ok(await p.evaluate(() => nearClo({ lat: 37.99, lon: 23.72 })) === 'c1', 'within 3 km: suggested');
  ok(await p.evaluate(() => nearClo({ lat: 39.4, lon: 22.5 })) === '', 'city without a match: empty');
  ok(await p.evaluate(() => nearClo({ lat: 37.98, lon: 23.72 })) !== 'c3', 'closet without a city is never suggested');

  // two closets in the same city: nearer must be twice as near
  await p.evaluate(() => { CLO[1].loc = { name: 'Αθήνα β', lat: 37.99, lon: 23.80, mine: false }; CLO[0].loc.mine = false });
  ok(await p.evaluate(() => nearClo({ lat: 37.98, lon: 23.72 })) === 'c1', 'two near closets: clearly nearer one wins');
  ok(await p.evaluate(() => nearClo({ lat: 37.985, lon: 23.76 })) === '', 'two near closets, similar distance: no suggestion');

  // storage and denial
  ok(await p.evaluate(() => !Object.keys(localStorage).some(k => /lat|pos/i.test(k)) && !/37\.98\d{3}/.test(JSON.stringify(Object.assign({}, localStorage)).replace(/37\.98/g, ''))), 'no position stored');
  await p.evaluate(() => { S.sug = false; ls.set('cloGeo', '0'); S.cloSug = null; render() });
  await p.evaluate(() => { S.sug = true }); await check();
  ok(errs.length === 0, 'no console errors', errs);
  console.log(bad ? `\n${bad} FAILED` : '\nall passed'); await br.close(); process.exit(bad ? 1 : 0);
})();
