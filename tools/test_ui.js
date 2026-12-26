// Test of the interface itself: sheets, side menu, Back button, keyboard, messages, narrow and wide screens (no photos or network needed).
// python3 -m http.server 8765   then   node tools/test_ui.js
const { chromium } = require('playwright');
const URL = process.env.APP || 'http://127.0.0.1:8765/index.html';
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
const CATS = ['top', 'top', 'top', 'bottom', 'bottom', 'bottom', 'outer', 'shoes', 'dress', 'bag', 'belt', 'hat', 'watch'];
const COLORS = ['white', 'blue', 'red', 'black', 'navy', 'grey'];
(async () => {
  const br = await chromium.launch(), errs = []; let accept = true, asked = 0;
  const mk = async (o = {}) => {
    const c = await br.newContext({ viewport: { width: o.w || 390, height: o.h || 844 }, serviceWorkers: 'block' });
    await c.route(/open-meteo/, r => r.fulfill({ json: { daily: { temperature_2m_max: [20, 12], temperature_2m_min: [14, 5], precipitation_probability_max: [0, 60] }, hourly: { temperature_2m: Array(48).fill(18) } } }));
    const p = await c.newPage(); p.setDefaultTimeout(4000);
    p.on('pageerror', e => errs.push(e.stack)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()) });
    p.on('dialog', d => { asked++; accept ? d.accept() : d.dismiss() });
    await p.goto(URL); await p.waitForSelector('nav');
    if (o.empty) return p;
    await p.evaluate(async ([cats, cols, lang, skin]) => { localStorage.setItem('skin', skin); localStorage.setItem('lang', lang); localStorage.setItem('ml', '0'); localStorage.setItem('loc', JSON.stringify({ name: 'Αθήνα', lat: 38, lon: 23.7, mine: false })); for (let i = 0; i < 39; i++) await dbPut({ id: 'u' + i, img: null, cat: cats[i % 13], color: cols[i % 6], occ: ['casual', 'smart'], t: 1e12 + i }) }, [CATS, COLORS, o.lang || 'el', o.skin || 'auto']);
    await p.reload(); await p.waitForSelector('#gridwrap .tile'); return p;
  };
  const t1 = async () => {
    const p = await mk(), sheet = () => p.locator('#sheet .sheet').count(), wait = () => p.waitForTimeout(120), url = p.url();
    await p.evaluate(() => scrollTo(0, 500)); await p.locator('#gridwrap [data-act=item]').nth(7).click(); ok(await sheet() === 1, 'item opens');
    ok(await p.evaluate(() => $('#app').inert && document.querySelector('#sheet').contains(document.activeElement)), 'focus is inside the sheet, the page behind is inert');
    await p.goBack(); await wait(); ok(await sheet() === 0 && p.url() === url && await p.locator('nav').count() === 1, 'Back closes the sheet and stays in the app');
    ok(await p.evaluate(() => document.activeElement.dataset.act === 'item' && scrollY > 200), 'focus and scroll return to the item');
    await p.keyboard.press('Enter'); await wait(); ok(await sheet() === 1, 'opens again with the keyboard'); await p.keyboard.press('Escape'); await wait(); ok(await sheet() === 0, 'Esc closes it');
    ok(await p.evaluate(() => !hOn && !hWait), 'no history entry left behind');
    await p.click('header [data-act=menu]'); await p.waitForTimeout(260); ok(/^Έκδοση \d+\.\d+\.\d+$/.test(await p.innerText('.drawer .ver')) && await p.evaluate(() => { const r = $('.drawer .ver').getBoundingClientRect(); return r.bottom <= innerHeight && r.bottom > innerHeight - 40 }), 'version at the bottom of the menu'); await p.goBack(); await p.waitForTimeout(260); ok(await p.evaluate(() => !S.menu) && !await p.locator('.drawer [data-act=stats]').isVisible(), 'Back closes the side menu');
    await p.click('header [data-act=menu]'); await p.waitForTimeout(260); await p.click('.drawer [data-act=stats]'); await wait(); ok(await sheet() === 1, 'menu to panel'); await p.goBack(); await wait(); ok(await sheet() === 0, 'one Back is enough');
    for (let i = 0; i < 4; i++) { await p.locator('#gridwrap [data-act=item]').first().click(); await p.click('[data-x]') } await wait(); ok(await p.evaluate(() => !isOver() && !hOn && !hWait), 'quick open and close stays in step');
    // form
    await p.locator('#gridwrap [data-act=item]').first().click(); await p.click('[data-act=editview]'); ok(await p.locator('[data-act=save]').isVisible() && await p.evaluate(() => document.querySelector('[data-act=save]').getBoundingClientRect().bottom <= innerHeight), 'Save is always in view');
    await p.click('[data-act=save]'); await wait(); ok(/Αποθηκεύτηκε/.test(await p.innerText('#toast')), 'saving is confirmed');
    await p.click('.fab'); await p.click('[data-act=nophoto]'); ok(await p.locator('[data-act=save]').isDisabled() && /Διάλεξε είδος και χρώμα/.test(await p.innerText('.sfoot')), 'says what is missing'); await p.locator('[data-act=cat]').first().click(); ok(/Διάλεξε χρώμα/.test(await p.innerText('.sfoot')), 'and updates it'); await p.click('[data-x]'); await wait();
    // a photo being added is not lost
    const png = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 200, 200); x.fillStyle = '#c22'; x.fillRect(60, 40, 80, 120); return c.toDataURL().split(',')[1] }), 'base64');
    await p.click('.fab'); await p.locator('input[data-in][multiple]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png }); await p.waitForSelector('[data-act=yes]');
    accept = false; asked = 0; await p.goBack(); await wait(); ok(asked === 1 && await sheet() === 1, 'Back asks before dropping a new photo'); await p.keyboard.press('Escape'); await wait(); ok(asked === 2 && await sheet() === 1, 'so does Esc'); accept = true; await p.goBack(); await wait(); ok(await sheet() === 0, 'and closes when confirmed');
    // sideways list keeps its place
    await p.locator('#app [data-act=nav][data-v=acc]').first().click(); ok(await p.evaluate(() => { const r = document.querySelector('.chips.scroll .on').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth }), 'chosen category stays in view');
  };
  const t2 = async () => {
    const p = await mk(), wait = () => p.waitForTimeout(100);
    await p.click('nav [data-v=suggest]'); await p.waitForFunction(() => S.wxAll);
    ok(await p.evaluate(() => { const g = document.querySelector('.gobar').getBoundingClientRect(), n = document.querySelector('nav').getBoundingClientRect(); return document.documentElement.scrollHeight <= innerHeight + 4 && g.bottom <= n.top + 4 }), 'all the options fit on one screen');
    await p.click('[data-act=go]'); await wait(); ok(await p.locator('.outfit').count() > 0, 'suggestions');
    ok(await p.evaluate(() => [...document.querySelectorAll('.outfit .piece')].every(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth })), 'every piece is visible without sideways scrolling');
    await p.click('[data-act=setocc][data-v=smart]'); ok(await p.locator('.outfit').count() > 0 && await p.evaluate(() => S.occ === 'smart'), 'changing the occasion refreshes the suggestions');
    await p.locator('[data-act=favsave]').first().click(); ok(await p.locator('[data-act=favsave][aria-pressed=true]').count() >= 1, 'favourite is marked');
    await p.locator('[data-act=wore]').first().click(); await wait(); ok(await p.locator('[data-act=wore]').first().isDisabled() && /ημερολόγιο/.test(await p.innerText('#toast')), 'worn today: button and message');
    await p.locator('[data-act=planopen]').first().click(); await p.click('[data-act=plansave]'); await wait(); ok(/Προγραμματίστηκε/.test(await p.innerText('#toast')), 'planned');
    await p.click('[data-act=noloc]'); await p.click('[data-act=chloc]'); ok(await p.locator('#q').isVisible(), 'city search on request'); await p.click('[data-act=chcancel]'); ok(await p.locator('#q').count() === 0, 'and it closes');
  };
  const t3 = async () => {
    const p = await mk({ empty: true }); ok(await p.locator('.emp [data-act=fab]').isVisible() && await p.locator('#cs').count() === 0, 'empty closet: one clear step'); await p.click('.emp [data-act=fab]'); ok(await p.locator('.pick2 .big').count() === 2, 'camera and gallery');
    await p.click('[data-x]'); await p.click('nav [data-v=diary]'); await p.click('.emp [data-act=tab]'); ok(await p.evaluate(() => S.tab === 'suggest'), 'empty diary leads to the suggestions');
  };
  const t4 = async () => {
    const p = await mk(), css = v => p.evaluate(v => getComputedStyle(document.documentElement).getPropertyValue(v).trim(), v), seen = new Set();
    await p.click('header [data-act=menu]'); await p.waitForTimeout(260); await p.click('.drawer [data-act=settings]');
    ok(await p.locator('.skp [data-act=setskin]').count() === 6, 'six styles to choose from');
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f']) for (const th of ['light', 'dark']) {
      await p.click(`[data-act=setskin][data-v=${k}]`); await p.click(`[data-act=settheme][data-v=${th}]`); seen.add(await css('--bg') + await css('--acc'));
      if (await p.locator(`[data-act=setskin][data-v=${k}][aria-pressed=true]`).count() !== 1) ok(false, 'style ' + k + ' is marked') }
    ok(seen.size === 12, 'every style has its own light and dark colours', [...seen]);
    await p.click('[data-act=setskin][data-v=f]'); await p.click('[data-x]'); await p.reload(); await p.waitForSelector('#gridwrap .rail'); ok(await p.evaluate(() => document.documentElement.dataset.skin === 'f'), 'the choice is kept');
    ok(await p.evaluate(() => { const o = cleanSettings({ skin: 'e' }), x = cleanSettings({ skin: 'zz' }); return o.skin === 'e' && !x.skin }), 'and is accepted from a backup');
    const at = () => p.evaluate(() => document.querySelector('.rail').scrollLeft);
    await p.evaluate(() => { document.querySelector('.rail').scrollLeft = 300; render() }); ok(await at() === 300, 'a rail keeps its place'); 
    await p.click('[data-act=nav][data-v=top]'); ok(await p.locator('.rail').count() === 0, 'a single category is a plain grid');
    ok(await p.evaluate(async () => { await document.fonts.load('16px "CA Commissioner"', 'Ντουλάπα'); return document.fonts.check('16px "CA Commissioner"', 'Ντουλάπα') }), 'Greek font loads');
    await p.goto(URL.replace('index.html', 'travel.html')); ok(await p.evaluate(() => document.documentElement.dataset.skin === 'f') && await css('--acc') === '#7fd0b6', 'the trip page follows the style');
  };
  const wide = async (w, h, lang, skin = 'a') => {
    const p = await mk({ w, h, lang, skin }), over = () => p.evaluate(() => { const s = document.querySelector('.sheet'); return [document.documentElement.scrollWidth - innerWidth, s ? s.scrollWidth - s.clientWidth : 0] }), res = {};
    const chk = async n => { const o = await over(); if (o.some(x => x > 0)) res[n] = o };
    await chk('closet'); await p.click('[data-act=fxopen]'); await chk('filters'); await p.locator('#gridwrap [data-act=item]').first().click(); await chk('item'); await p.click('[data-act=editview]'); await chk('edit'); await p.click('[data-x]');
    await p.click('.fab'); await chk('add'); await p.click('[data-x]'); await p.click('nav [data-v=suggest]'); await p.click('[data-act=go]'); await chk('suggest'); await p.click('nav [data-v=diary]'); await chk('diary');
    for (const a of ['closets', 'pack', 'stats', 'audit', 'profile', 'settings']) { await p.click('header [data-act=menu]'); await p.waitForTimeout(230); await p.click(`.drawer [data-act=${a}]`); await chk(a); await p.click('[data-x]'); await p.waitForTimeout(40) }
    ok(!Object.keys(res).length, `nothing is cut off at ${w}px (${lang}, ${skin})`, res);
  };
  await Promise.all([t1(), t2(), t3(), t4(), wide(320, 640, 'el'), wide(360, 740, 'en'), wide(1280, 800, 'el'), wide(320, 640, 'el', 'd'), wide(320, 640, 'el', 'e'), wide(320, 640, 'el', 'f')].map((x, i) => x.catch(e => { ok(false, 'part ' + (i + 1) + ' stopped: ' + e.message.split('\n').slice(0, 3).join(' ')) })));
  ok(!errs.length, 'no script errors', errs);
  console.log(bad ? `\n${bad} FAILED` : '\nall passed'); await br.close(); process.exit(bad ? 1 : 0);
})();
