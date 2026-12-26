// Test of the background removal with the real model (models/), on drawn photos: finding the item, the frame, the taps, restoring, no connection.
// Needs the runtime once: npm pack onnxruntime-web@1.22.0, unpack it, ORT=<folder>/package/dist (without ORT it comes from jsDelivr).
// python3 -m http.server 8765   then   node tools/test_cutout.js        PHOTOS=<folder> OUT=<folder> also cuts real photos and saves pictures of the result.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const URL_ = process.env.APP || 'http://127.0.0.1:8765/index.html', ORT = process.env.ORT;
let bad = 0; const ok = (c, m, x) => { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c || x === undefined ? '' : '  -> ' + JSON.stringify(x))) };
(async () => {
  const br = await chromium.launch(), errs = [];
  const mk = async (offline) => {
    const c = await br.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await c.route(/huggingface/, r => r.abort());
    await c.route(/jsdelivr/, r => { const f = ORT && path.join(ORT, path.basename(new URL(r.request().url()).pathname)); return !offline && f && fs.existsSync(f) ? r.fulfill({ path: f, contentType: f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript', headers: { 'access-control-allow-origin': '*' } }) : offline || ORT ? r.abort() : r.continue() });
    const p = await c.newPage(); p.setDefaultTimeout(60000); p.on('pageerror', e => errs.push(e.stack)); p.on('dialog', d => d.accept());
    await p.addInitScript(() => { localStorage.setItem('ml', '0'); localStorage.setItem('bg', '1') });
    await p.goto(URL_); await p.waitForSelector('nav'); return p };
  const add = async (p, file) => { await p.evaluate(() => { draft = newDraft(); sheet() }); await p.locator('[data-in]:not([capture])').first().setInputFiles(file); await p.waitForFunction(() => draft && draft.img && !draft.busy) };
  const done = p => p.waitForFunction(() => draft && draft.img && draft.orig && !draft.cutting);
  // a red square with a hole, right of the middle, and a blue disc on the left, on a light wall
  const draw = p => p.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 1200; const x = c.getContext('2d'); x.fillStyle = '#e9e4d8'; x.fillRect(0, 0, 900, 1200); x.fillStyle = '#b3202a'; x.fillRect(360, 380, 420, 460); x.fillStyle = '#1d3f91'; x.beginPath(); x.arc(150, 1040, 95, 0, 7); x.fill(); return c.toDataURL('image/png') });
  const seen = p => p.evaluate(async () => { const i = await imgFromUrl(draft.img), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, r = 0, b = 0, w = 0; for (let k = 0; k < d.length; k += 4) { if (d[k + 3] < 200) continue; n++; if (d[k] > 140 && d[k + 1] < 90) r++; else if (d[k + 2] > 110 && d[k] < 80) b++; else w++ } return { w: c.width, h: c.height, r: r / n, b: b / n, other: w / n } });
  let p = await mk();
  const png = Buffer.from((await draw(p)).split(',')[1], 'base64'), F = { name: 'a.png', mimeType: 'image/png', buffer: png };
  await add(p, F); let t = Date.now(); await done(p); console.log('     first cut with loading', ((Date.now() - t) / 1000).toFixed(1) + 's');
  let s = await seen(p); ok(s.r > .97, 'the item near the middle is found by itself', s); ok(s.w <= 480 && s.h <= 480, 'saved size unchanged', s);
  ok(await p.evaluate(() => draft.det === 'red' || fam(draft.det) === 'red'), 'colour is read from the item');
  // frame around the other thing
  const open = async () => { await p.click('[data-act=fixcut]'); await p.waitForFunction(() => FIX && !FIX.busy) };
  const drag = async (a, b) => { const r = await p.locator('#fix canvas').boundingBox(), P = q => [r.x + q[0] * r.width, r.y + q[1] * r.height]; await p.mouse.move(...P(a)); await p.mouse.down(); await p.mouse.move(...P([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])); await p.mouse.move(...P(b)); await p.mouse.up(); await p.waitForFunction(() => !FIX.busy) };
  const tap = async a => { const r = await p.locator('#fix canvas').boundingBox(); await p.mouse.click(r.x + a[0] * r.width, r.y + a[1] * r.height); await p.waitForFunction(() => !FIX.busy) };
  await open(); await drag([.04, .77], [.3, .96]); if (process.env.OUT) await p.screenshot({ path: path.join(process.env.OUT, 'fix.png') });
  await p.click('#fix [data-f=no]'); ok((await seen(p)).r > .97, 'Cancel changes nothing');
  await open(); await drag([.04, .77], [.3, .96]); await p.click('#fix [data-f=ok]'); s = await seen(p); ok(s.b > .95, 'the frame picks the other item', s); await open(); await p.click('#fix [data-f=ok]'); ok((await seen(p)).b > .95, 'fixing again starts from the last fix');
  await open(); await p.click('#fix [data-f=add]'); await tap([.63, .5]); await p.click('#fix [data-f=ok]'); s = await seen(p); ok(s.r > .3 && s.b > .05 && s.other < .06, 'a tap adds the other item', s);
  await open(); await p.click('#fix [data-f=auto]'); await p.waitForFunction(() => !FIX.busy); await p.click('#fix [data-f=add]'); await tap([.166, .866]); await p.click('#fix [data-f=del]'); await tap([.63, .5]); await p.click('#fix [data-f=ok]'); s = await seen(p); ok(s.b > .95, 'a tap removes', s);
  await open(); await p.keyboard.press('Escape'); ok(await p.evaluate(() => !FIX && !!draft), 'Esc closes only the fix');
  await open(); await p.goBack(); await p.waitForTimeout(200); ok(await p.evaluate(() => !FIX && !!draft), 'Back closes only the fix');
  await open(); await p.click('#fix [data-f=auto]'); await p.waitForFunction(() => !FIX.busy); await p.click('#fix [data-f=ok]'); ok((await seen(p)).r > .97, 'Automatic brings the first cut back');
  await p.click('[data-act=uncut]'); ok(await p.evaluate(() => draft.img === draft.orig && !draft.cut), 'the original photo comes back');
  for (const w of [320, 390]) { await p.setViewportSize({ width: w, height: 640 }); await p.click('[data-act=cut]'); await done(p); await open(); const o = await p.evaluate(() => { const r = [...document.querySelectorAll('#fix button,#fix canvas')].map(e => e.getBoundingClientRect()); return r.every(b => b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight) }); ok(o, 'fix screen fits ' + w + 'x640'); await p.click('#fix [data-f=no]'); await p.click('[data-act=uncut]') }
  p = await mk(true); await add(p, F); await done(p); ok(await p.evaluate(() => draft.cutErr === 'load' && draft.img === draft.orig), 'no connection: the photo stays, with a message');
  if (process.env.PHOTOS) {
    p = await mk(); for (const f of fs.readdirSync(process.env.PHOTOS).filter(f => /\.(jpe?g|png)$/i.test(f)).sort()) {
      await add(p, path.join(process.env.PHOTOS, f)); t = Date.now(); await done(p); console.log('     ' + f, ((Date.now() - t) / 1000).toFixed(1) + 's', await p.evaluate(() => draft.cutErr || 'cut'));
      if (process.env.OUT) fs.writeFileSync(path.join(process.env.OUT, f.replace(/\.\w+$/, '.webp')), Buffer.from((await p.evaluate(() => draft.img)).split(',')[1], 'base64')) } }
  ok(!errs.length, 'no page errors', errs); await br.close(); console.log(bad ? bad + ' FAILED' : 'all good'); process.exit(bad ? 1 : 0) })().catch(e => { console.error(e); process.exit(1) });
