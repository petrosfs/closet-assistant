/* Cuts an item out of its photo. Runs as a worker, so the app stays responsive. Nothing is uploaded.
   Model: MobileSAM (Apache-2.0), made smaller by tools/build_cutout.py. It answers "which object is here?" for a point or a frame.
   Messages in:  {id, op:'load'} | {id, op:'image', w, h, px} (RGBA, long side 1024) | {id, op:'auto'} | {id, op:'use', cut} (go on from an earlier cut) | {id, op:'cut', box:[x0,y0,x1,y1]} | {id, op:'tap', pt:[x,y,1 add|0 remove]}
   Positions are 0..1 of the photo. Messages out: {id, ok, ...} and {pct} while downloading.
   A cut is {w, h, m}: m holds one number per pixel of a w x h grid over the photo, above 0 = item. */
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const STORE = 'cutout-model-1'; // new name when the model files change
const FILES = [['models/cutout-encoder.onnx', 14273500], ['models/cutout-decoder.onnx', 4700000]];
let ort = null, enc = null, dec = null, loading = null, emb = null, W = 0, H = 0, last = null, held = [];

async function getFile(path, prog) {
  const url = new URL(path, self.location.href).href; let store = null;
  try { store = await caches.open(STORE); const hit = await store.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer()) } catch (_) { store = null }
  const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error('http ' + r.status);
  const parts = []; let n = 0;
  if (r.body && r.body.getReader) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; prog(n) } }
  else { const b = new Uint8Array(await r.arrayBuffer()); parts.push(b); n = b.length; prog(n) }
  const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length }
  if (store) try { await store.put(url, new Response(all)) } catch (_) { } // no room: it is downloaded again next time
  return all }
function load() {
  return loading || (loading = (async () => {
    const got = FILES.map(() => 0), tot = FILES.reduce((a, f) => a + f[1], 0); let pct = -1;
    const prog = k => n => { got[k] = n; const p = Math.min(100, Math.floor(got.reduce((a, b) => a + b) / tot * 100)); if (p !== pct) { pct = p; postMessage({ pct }) } };
    const lib = import(ORT + 'ort.wasm.min.mjs'); lib.catch(() => { });
    const [e, d] = await Promise.all(FILES.map((f, k) => getFile(f[0], prog(k))));
    ort = await lib; ort.env.wasm.wasmPaths = ORT; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
    enc = await ort.InferenceSession.create(e, { executionProviders: ['wasm'] });
    dec = await ort.InferenceSession.create(d, { executionProviders: ['wasm'] });
  })().catch(e => { loading = null; throw e })) }

async function setImage(m) {
  W = m.w; H = m.h; emb = null; last = null;
  const px = m.px, f = new Float32Array(W * H * 3);
  for (let i = 0, j = 0; i < px.length; i += 4) { f[j++] = px[i]; f[j++] = px[i + 1]; f[j++] = px[i + 2] }
  emb = (await enc.run({ input_image: new ort.Tensor('float32', f, [H, W, 3]) })).image_embeddings }

// The model answers on a 256x256 grid of which the photo fills the top left part: gw x gh.
const grid = () => [Math.max(1, Math.round(W / 4)), Math.max(1, Math.round(H / 4))];
async function ask(box, pts, prev) {
  const c = [], l = [];
  if (box) { c.push(box[0] * W, box[1] * H, box[2] * W, box[3] * H); l.push(2, 3) }
  for (const p of pts) { c.push(p[0] * W, p[1] * H); l.push(p[2]) }
  if (!box) { c.push(0, 0); l.push(-1) }
  const r = await dec.run({
    image_embeddings: emb, point_coords: new ort.Tensor('float32', Float32Array.from(c), [1, l.length, 2]), point_labels: new ort.Tensor('float32', Float32Array.from(l), [1, l.length]),
    mask_input: new ort.Tensor('float32', prev || new Float32Array(65536), [1, 1, 256, 256]), has_mask_input: new ort.Tensor('float32', [prev ? 1 : 0], [1])
  });
  const m = r.low_res_masks.data; return { q: Array.from(r.iou_predictions.data), m: k => m.slice(k * 65536, (k + 1) * 65536) } }
// Best of the three answers to a prompt (answer 0 is meant for several prompts at once).
const best = r => { let k = 1; for (const j of [2, 3]) if (r.q[j] > r.q[k]) k = j; return r.m(k) };

/* How much a shape looks like the item of the photo: the model is sure of it, its outline is stable, it is near the middle,
   it is not tiny, and it does not run along the edges of the photo as a background does. */
function rate(m, q) {
  const [w, h] = grid(); let n = 0, hi = 0, lo = 0, sx = 0, sy = 0, ed = 0; const x0 = [w, h, -1, -1];
  for (let y = 0; y < h; y++)for (let x = 0; x < w; x++) {
    const v = m[y * 256 + x]; if (v > -1) lo++; if (v > 1) hi++; if (v <= 0) continue;
    n++; sx += x; sy += y; if (x < x0[0]) x0[0] = x; if (y < x0[1]) x0[1] = y; if (x > x0[2]) x0[2] = x; if (y > x0[3]) x0[3] = y;
    ed += (x === 0) + (x === w - 1) + (y === 0) + (y === h - 1) }
  const a = n / (w * h), e = ed / (2 * (w + h)); if (a < .01 || a > .85 || e > .3) return null;
  const cx = (sx / n / w - .5) / .3, cy = (sy / n / h - .5) / .35;
  return { s: Math.min(q, 1) ** 2 * (hi / lo) ** 2 * Math.exp(-(cx * cx + cy * cy) / 2) * (1 - e) ** 2 * a ** .35, box: [x0[0] / w, x0[1] / h, (x0[2] + 1) / w, (x0[3] + 1) / h] } }
function overlap(a, b) { const [w, h] = grid(); let i = 0, u = 0; for (let y = 0; y < h; y++)for (let x = 0; x < w; x++) { const p = a[y * 256 + x] > 0, q = b[y * 256 + x] > 0; i += p && q; u += p || q } return u ? i / u : 0 }
// Without any hint: ask at 15 points around the middle, keep the best shape, then ask once more with its frame for a cleaner outline.
async function auto() {
  let top = null;
  for (const y of [.2, .35, .5, .65, .8]) for (const x of [.25, .5, .75]) {
    const r = await ask(null, [[x, y, 1]]);
    for (let k = 1; k < 4; k++) { const m = r.m(k), t = rate(m, r.q[k]); if (t && (!top || t.s > top.s)) top = { s: t.s, box: t.box, m, p: [x, y, 1] } } }
  if (!top) return null;
  const m = best(await ask(top.box, [top.p], top.m));
  return overlap(m, top.m) > .7 ? m : top.m }

// Photo-sized part of the answer, without loose specks and pinholes.
function clean(m, keep) {
  const [w, h] = grid(), o = new Float32Array(w * h), id = new Int32Array(w * h), size = [0];
  for (let y = 0; y < h; y++)for (let x = 0; x < w; x++)o[y * w + x] = m[y * 256 + x];
  const fg = Uint8Array.from(o, v => v > 0 ? 1 : 0);
  for (let i = 0; i < w * h; i++) {
    if (id[i]) continue; const k = size.length, st = [i]; let n = 0; id[i] = k;
    while (st.length) { const p = st.pop(), x = p % w; n++; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < w * h && !id[q] && fg[q] === fg[i]) { id[q] = k; st.push(q) } }
    size.push(n) }
  let big = 0; for (let i = 0; i < w * h; i++)if (fg[i] && size[id[i]] > big) big = size[id[i]];
  if (!big) return null;
  const held = new Set(); for (const p of keep) if (p[2]) held.add(id[Math.min(h - 1, Math.floor(p[1] * h)) * w + Math.min(w - 1, Math.floor(p[0] * w))]);
  const good = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { if (fg[i]) good[i] = size[id[i]] >= big * .04 || held.has(id[i]) ? 1 : 0; else if (size[id[i]] <= 12) { o[i] = Math.max(o[i], 4); good[i] = 1 } }
  // the soft rim stays only next to the item
  for (let y = 0; y < h; y++)for (let x = 0; x < w; x++) { const i = y * w + x; if (!good[i] && !(x && good[i - 1] || x < w - 1 && good[i + 1] || y && good[i - w] || y < h - 1 && good[i + w])) o[i] = -20 }
  return { w, h, m: o } }

let line = Promise.resolve();
onmessage = ({ data: q }) => { line = line.then(async () => {
  try {
    await load(); let out = null;
    if (q.op === 'image') await setImage(q);
    else if (q.op === 'auto') { last = await auto(); held = []; out = last && clean(last, []) }
    else if (q.op === 'use') { const { w, h, m } = q.cut; last = new Float32Array(65536).fill(-20); held = []; for (let y = 0; y < h; y++)for (let x = 0; x < w; x++)last[y * 256 + x] = m[y * w + x]; out = q.cut }
    else if (q.op === 'cut') { last = best(await ask(q.box, [])); held = []; out = clean(last, held) }
    else if (q.op === 'tap' && last) {
      // what lies under the finger is joined to the cut that is on the screen, or taken out of it
      const [x, y, add] = q.pt, r = await ask(null, [[x, y, 1]]), area = m => { let n = 0; for (const v of m) n += v > 0; return n }, now = area(last);
      const l = [1, 2, 3].map(k => ({ m: r.m(k), q: r.q[k] })).filter(c => { if (add) return area(c.m) < 40000; let n = 0; for (let i = 0; i < 65536; i++)n += c.m[i] > 0 && last[i] > 0; return n > 0 && n < now * .95 }).sort((a, b) => b.q - a.q);
      if (l.length) { const m = l[0].m; last = last.map((v, i) => add ? Math.max(v, m[i]) : Math.min(v, -m[i])); if (add) held.push([x, y, 1]); }
      out = clean(last, held) }
    postMessage({ id: q.id, ok: true, cut: out });
  } catch (e) { postMessage({ id: q.id, ok: false, err: String(e && e.message || e) }) } }) };
