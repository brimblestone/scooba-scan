// Scooba Scan page script (loaded by index.html).
import { extractCas, isValidCas, casConfirmer } from './src/cas.js?v=170202611301811';
import { Inventory, normTag, ageInDays, STALE_DAYS } from './src/inventory.js?v=170202611301811';
import { findAbbreviation } from './src/abbrev.js?v=170202611301811';

// Absolute URLs (relative to this page) so it works from a subfolder like user.github.io/repo/
const abs = (p) => new URL(p, location.href).href;
const $ = (id) => document.getElementById(id);
const video = $('video');
const status = (t) => ($('status').textContent = t);
// Stamped by `npm run build`; the dev server leaves the placeholder, shown as "dev".
const BUILD = $('build').dataset.build.startsWith('__') ? 'dev' : $('build').dataset.build;
$('build').textContent = `Scooba Scan · build ${BUILD}`;

// ---- lab inventory (stays on this device: kept in memory and in this browser's IndexedDB) ----
let inventory = null;
const idb = () => new Promise((res, rej) => { const r = indexedDB.open('scooba', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
// Resolves only once a change is really committed, and rejects when storage fails (full, blocked, private mode), so
// success is never claimed falsely.
async function kv(mode, key, value) {
  const db = await idb();
  try {
    return await new Promise((res, rej) => {
      const tx = db.transaction('kv', mode === 'get' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('kv');
      const q = mode === 'get' ? store.get(key) : mode === 'put' ? store.put(value, key) : store.delete(key);
      tx.oncomplete = () => res(q.result);
      tx.onabort = tx.onerror = () => rej(tx.error || q.error || new Error('storage failed'));
    });
  } finally { db.close(); }
}
// Only the details the app shows are saved, never the file itself.
const saveInventory = (inv, name, savedAt) => kv('put', 'inventory', { containers: inv.toSaved(), name, savedAt });
let invMeta = null;  // { name, savedAt } of the loaded file, or { demo: true }
let invError = '';   // why the last file was refused (shown until a good one is loaded)
let restored = false; // true once the saved inventory has been looked for
// The inventory's size, load date and file name, on the start screen and in settings.
function showInventoryInfo() {
  let text = 'No inventory loaded. Load your lab’s CSV to see chemical names and locations.', warn = false;
  const demo = !!(invMeta && invMeta.demo);
  if (inventory && demo) {
    text = `Demo: ${inventory.size} made-up containers, not saved on this phone. Scan the demo barcodes, or load your own CSV.`;
  } else if (inventory && invMeta) {
    const days = ageInDays(invMeta.savedAt);
    const when = new Date(invMeta.savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    warn = days >= STALE_DAYS;
    text = `${inventory.size} containers · loaded ${when} (${days === 0 ? 'today' : days === 1 ? '1 day ago' : days + ' days ago'}) from ${invMeta.name}`
      + (warn ? '. It may be out of date: load a fresh export.' : '');
    if (invMeta.problem) { text += '. ⚠ ' + invMeta.problem; warn = true; }
  }
  if (invError) { text = invError + (inventory ? ' Your current inventory was kept: ' + text : ''); warn = true; }
  for (const id of ['invSummary', 'invInfo']) { $(id).textContent = text; $(id).classList.toggle('warn', warn); }
  document.querySelectorAll('.invLabel').forEach((el) => (el.textContent = inventory && !demo ? 'Replace inventory CSV' : 'Load inventory CSV'));
  $('demoBtn').hidden = !restored || !!inventory;
  $('demoLink').hidden = !demo;
}
// The made-up inventory that goes with demo.html. It is held in memory only: nothing saved is touched.
async function loadDemo() {
  try {
    const res = await fetch('demo-inventory.csv');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const inv = Inventory.fromCsv(await res.text());
    if (inventory) return; // a real file was loaded meanwhile: never replace it
    setInventory(inv, { demo: true }, 'Demo loaded: made-up inventory. Open the demo barcodes on a second screen.');
  } catch (e) { invError = 'The demo could not be loaded (' + reason(e) + ').'; status(invError); showInventoryInfo(); }
}
function setInventory(inv, meta, label) {
  inventory = inv; invMeta = meta; invError = '';
  $('s-inv').textContent = inv ? String(inv.size) : 'none';
  if (label) status(label);
  showInventoryInfo();
  if (target) $('tgtInfo').textContent = targetInfo(target);
  render();
}
const reason = (e) => (e && (e.message || e.name)) || String(e);
async function loadInventoryText(text, name) {
  const inv = Inventory.fromCsv(text); // throws for a wrong file, before anything is replaced
  const savedAt = Date.now();
  try {
    await saveInventory(inv, name, savedAt);
    setInventory(inv, { name, savedAt }, 'Inventory loaded: ' + inv.size + ' containers. Saved on this device only.');
  } catch (e) { // usable now, but say plainly that it will not be there next time
    setInventory(inv, { name, savedAt, problem: 'NOT saved on this phone (' + reason(e) + '). It will be gone when the app closes, and an older saved file may come back.' },
      'Inventory loaded for now, but it could not be saved.');
  }
}
async function restoreInventory() {
  let saved;
  try { saved = await kv('get', 'inventory'); }
  catch (e) { invError = 'The saved inventory could not be opened (' + reason(e) + '). Load the export again.'; status(invError); showInventoryInfo(); return; }
  if (!saved) return;
  // Versions before 1.5.2 saved the whole file. Keep only what the app shows and overwrite that saved copy.
  const wholeFile = typeof saved.text === 'string';
  let inv;
  try { inv = wholeFile ? Inventory.fromCsv(saved.text) : Inventory.fromSaved(saved.containers); }
  catch (e) {
    invError = 'The saved inventory could not be read. ' + reason(e) + ' Load the export again.';
    if (wholeFile) await kv('del', 'inventory').catch(() => { invError += ' The old saved file is still on this phone.'; });
    status(invError); showInventoryInfo(); return;
  }
  const meta = { name: saved.name, savedAt: saved.savedAt };
  if (wholeFile) {
    try { await saveInventory(inv, meta.name, meta.savedAt); }
    catch (e) { meta.problem = 'An older full copy of your file is still saved on this phone (' + reason(e) + '). Load the export again.'; }
  }
  setInventory(inv, meta, 'Inventory restored: ' + saved.name);
}
// What the inventory says about a detection: { lines: [...], unknown: bool } or null
function describe(d) {
  if (!inventory) return null;
  if (d.kind === 'barcode') {
    const rows = inventory.lookupBarcode(d.value);
    if (rows.length) {
      const c = rows[0];
      const lines = [[c.name, c.cas].filter(Boolean).join(' · '), [c.where, c.amount].filter(Boolean).join(' · ')].filter(Boolean);
      if (rows.length > 1) lines.push('⚠ ' + rows.length + ' containers share this number');
      return { lines };
    }
    return /^[0-9]{5,11}$/.test(d.value) ? { lines: ['Not in inventory'], unknown: true } : null; // vendor 2D codes etc. are not lab tags
  }
  const rows = inventory.lookupCas(d.value);
  if (!rows.length) return { lines: ['CAS not in inventory'], unknown: true };
  const places = [...new Set(rows.map((r) => r.where).filter(Boolean))].slice(0, 2).join(' | ');
  return { lines: [rows[0].name, rows.length + ' container' + (rows.length > 1 ? 's' : '') + ' in inventory' + (places ? ': ' + places : '')] };
}

let stream = null, running = false, t0 = 0, skipped = 0;

// ---- scan modes ---------------------------------------------------------------
// The text reader (Tesseract) is the slow, power-hungry part, so the modes are mostly about how much it runs.
//   fast:     tags only. No text reader is even loaded. Fastest, coolest; cannot read a bottle without a tag.
//   balanced: tags first. One text reader that only works when no lab tag has been read for a moment.
//   cas:      reads printed CAS text all the time with two readers (plus tags). Slowest, most thorough.
const MODES = {
  fast:     { workers: 0, gated: false, hint: 'Tags only. Fastest and coolest, but a bottle without a tag is not read.' },
  balanced: { workers: 1, gated: true,  hint: 'Tags first. Reads the printed CAS only when no tag is in view.' },
  cas:      { workers: 2, gated: false, hint: 'Reads printed CAS text all the time, plus tags. Slowest, most thorough.' },
};
let mode = 'balanced';
try { const saved = localStorage.getItem('scooba.mode'); if (saved && MODES[saved]) mode = saved; } catch {}
let lastTagAt = -1e9; // when a lab tag was last read (balanced mode pauses the text reader while tags are being read)
const lanes = [];     // running text readers: { worker, stop }
let ocrLoading = false;
const detections = new Map(); // key -> {kind, value, tier, count, firstMs, lastMs}
const barTimes = [], barMs = [], ocrTimes = [];
const log = []; // every OCR/barcode event, for "Copy log"

// ---- camera ---------------------------------------------------------------
async function startCamera() {
  const [w, h] = $('camRes').value.split('x').map(Number);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: w }, height: { ideal: h } }, audio: false,
  });
  video.srcObject = stream;
  await video.play();
  await new Promise((r) => (video.videoWidth ? r() : video.addEventListener('loadedmetadata', r, { once: true })));
  $('s-cam').textContent = `${video.videoWidth}×${video.videoHeight}`;
  // The system can take the camera away (a call, another app). Get it back when the page is in front again.
  const mine = stream;
  mine.getVideoTracks()[0].addEventListener('ended', () => setTimeout(() => { if (stream === mine) resumeCamera(); }, 500));
}

// ---- keeping the screen on, and recovering after switching apps -------------
// Hands-free scanning must not let the screen dim and lock. The browser drops the lock whenever the page is hidden,
// so it is requested again on return (and on the next tap, if the first request was refused).
let wakeLock = null, wakePending = false;
async function keepAwake() {
  if (!running || wakeLock || wakePending || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  wakePending = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch {} // e.g. refused in low-power mode: scanning still works
  wakePending = false;
}

let restarting = false, restarts = 0;
const scanMessage = () => (target ? 'Scanning for ' + target.label + '…' : 'Scanning. Hold a bottle in view, tag or label facing the camera.');
// After switching apps an iPhone can come back with the picture frozen or the camera gone. Try to resume it, and
// start the camera afresh if no new picture arrives. `force` restarts without checking (the "Restart camera" button).
async function resumeCamera(force = false) {
  // While a FOUND frame is frozen, leave it; "Keep looking" calls this again.
  if (!running || restarting || document.visibilityState !== 'visible' || (scanPaused && !force)) return;
  restarting = true;
  try {
    const track = stream && stream.getVideoTracks()[0];
    let dead = force || !track || track.readyState === 'ended';
    if (!dead) {
      video.play().catch(() => {});
      const before = video.currentTime;
      await new Promise((r) => setTimeout(r, 1500));
      if (document.visibilityState !== 'visible' || scanPaused) return;
      dead = video.currentTime === before || track.muted || track.readyState === 'ended';
    }
    if (dead) {
      status('Restarting the camera…');
      await startCamera();
      restarts++;
      $('startScreen').style.display = 'none';
      status(scanMessage());
    }
  } catch (e) {
    $('startScreen').style.display = ''; $('start').disabled = false; $('start').textContent = 'Restart camera';
    status('The camera stopped: ' + (e && e.message || e));
  } finally { restarting = false; }
}

// ---- barcode (zxing-cpp compiled to WebAssembly) ------------------------------
// The older pure-JS ZXing port could not read the lab's Code 128 tags; zxing-cpp can.
ZXingWASM.prepareZXingModule({
  overrides: { locateFile: (p, prefix) => (p.endsWith('.wasm') ? abs('vendor/zxing-wasm/reader/zxing_reader.wasm') : prefix + p) },
  fireImmediately: true,
});
const bcanvas = document.createElement('canvas');
const bctx = bcanvas.getContext('2d', { willReadFrequently: true });
// Lab tags are 1D codes, which are cheap to search for (all five together cost ~2 ms extra). Vendor 2D codes
// (QR, Data Matrix) are about 2.5x slower to search for and nothing uses them yet, so they are opt-in.
const TAG_FORMATS = ['Code128', 'Code39', 'ITF', 'Codabar', 'Code93'];
const VENDOR_FORMATS = ['QRCode', 'DataMatrix'];

async function decodeBarcodes() {
  // Decode at the camera's own resolution: shrinking the frame loses tags (measured: 1440 px read 5 of 8, 960 px read 1).
  // Choose 4K in settings to read smaller or farther tags.
  if (bcanvas.width !== video.videoWidth || bcanvas.height !== video.videoHeight) { bcanvas.width = video.videoWidth; bcanvas.height = video.videoHeight; }
  bctx.drawImage(video, 0, 0);
  const img = bctx.getImageData(0, 0, bcanvas.width, bcanvas.height);
  const formats = $('useVendor').checked ? [...TAG_FORMATS, ...VENDOR_FORMATS] : TAG_FORMATS;
  return ZXingWASM.readBarcodes(img, { tryHarder: true, maxNumberOfSymbols: 8, formats });
}

// Resolves on the camera's next new frame, so decoding lines up with fresh pictures instead of repeating the last one.
// It never waits longer than 30 ms: if the browser does not deliver frame callbacks (or the camera is frozen),
// the loop still polls about 30 times a second rather than stalling.
function nextFrame() {
  return new Promise((resolve) => {
    if (!video.requestVideoFrameCallback) { setTimeout(resolve, 16); return; }
    let done = false, timer = 0, id = 0;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
    id = video.requestVideoFrameCallback(finish);
    timer = setTimeout(() => { video.cancelVideoFrameCallback(id); finish(); }, 30);
  });
}

async function barcodeLoop() {
  while (running) {
    if (!scanPaused && $('useBar').checked && video.readyState >= 2) {
      const t = performance.now();
      try {
        const hits = await decodeBarcodes();
        barMs.push(performance.now() - t); while (barMs.length > 20) barMs.shift();
        for (const h of hits) record('barcode', h.text, h.format, { canvas: bcanvas, at: t, boxed: false });
      } catch (e) { status('Barcode error: ' + (e && e.message || e)); await new Promise((r) => setTimeout(r, 1000)); }
      barTimes.push(performance.now()); while (barTimes.length > 20) barTimes.shift();
    }
    await nextFrame(); // wait for a fresh camera frame (also yields to the browser and the OCR callbacks)
  }
}

// ---- OCR region + sharpness --------------------------------------------------
// Where the on-screen reticle sits, in video-pixel coordinates (the video is shown with object-fit: cover).
function reticleRect() {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!$('useCrop').checked) return { x: 0, y: 0, w: vw, h: vh };
  const stage = $('stage'), r = $('reticle');
  const sw = stage.clientWidth, sh = stage.clientHeight;
  const scale = Math.max(sw / vw, sh / vh);
  const offX = (vw * scale - sw) / 2, offY = (vh * scale - sh) / 2;
  const x = Math.max(0, (r.offsetLeft + offX) / scale), y = Math.max(0, (r.offsetTop + offY) / scale);
  return { x, y, w: Math.min(vw - x, r.offsetWidth / scale), h: Math.min(vh - y, r.offsetHeight / scale) };
}

const tiny = document.createElement('canvas');
const tctx = tiny.getContext('2d', { willReadFrequently: true });
const sharpHist = [];
// Variance of a Laplacian on a small grayscale copy: higher = sharper.
function sharpness(src, sx, sy, sw, sh) {
  tiny.width = 160; tiny.height = Math.max(8, Math.round(160 * sh / sw));
  tctx.drawImage(src, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height);
  const { data, width, height } = tctx.getImageData(0, 0, tiny.width, tiny.height);
  const g = new Float32Array(width * height);
  for (let i = 0; i < g.length; i++) g[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11;
  let sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - width] - g[i + width];
    sum += l; sum2 += l * l; n++;
  }
  return sum2 / n - (sum / n) ** 2;
}
let blurStreak = 0;
function tooBlurry(s) {
  sharpHist.push(s); while (sharpHist.length > 40) sharpHist.shift();
  if (!$('useBlur').checked || sharpHist.length < 8) return false;
  const sorted = [...sharpHist].sort((a, b) => a - b);
  const typicalSharp = sorted[Math.floor(sorted.length * 0.8)];
  if (s < 0.45 * typicalSharp && blurStreak < 5) { blurStreak++; return true; } // never starve: force a frame every 6th
  blurStreak = 0; return false;
}

// ---- OCR (Tesseract.js), several workers in parallel -------------------------
async function ocrLane(lane, canvas) {
  const worker = lane.worker;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let lastPsm = $('psm').value;
  const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  while (running && !lane.stop) {
    if (scanPaused || video.readyState < 2) { await nap(200); continue; }
    // Balanced mode: the text reader only works when no lab tag has been read lately, so tags get the whole processor.
    if (MODES[mode].gated && performance.now() - lastTagAt < 1500) { await nap(150); continue; }
    const rect = reticleRect();
    const s = sharpness(video, rect.x, rect.y, rect.w, rect.h);
    if (tooBlurry(s)) { skipped++; await new Promise((r) => setTimeout(r, 30)); continue; }
    if ($('psm').value !== lastPsm) { lastPsm = $('psm').value; await worker.setParameters({ tessedit_pageseg_mode: lastPsm }); }
    // Zoom only pays off on a small box; enlarging a whole frame is slow, so the full frame is read at native size.
    const boxed = $('useCrop').checked;
    const zoom = boxed ? Number($('ocrScale').value) : 1;
    const outW = Math.min(2600, Math.round(rect.w * zoom));
    canvas.width = outW; canvas.height = Math.round(outW * rect.h / rect.w);
    const takenAt = performance.now();
    ctx.drawImage(video, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
    const t = performance.now();
    let data;
    try { ({ data } = await worker.recognize(canvas)); } catch { if (lane.stop) break; await nap(500); continue; } // a reader being shut down by a mode change
    if (lane.stop) break;
    const ms = performance.now() - t;
    ocrTimes.push({ at: performance.now(), ms }); while (ocrTimes.length > 12) ocrTimes.shift();
    const found = extractCas(data.text);
    log.push({ t: Math.round(performance.now() - t0), ms: Math.round(ms), size: `${canvas.width}x${canvas.height}`, sharp: Math.round(s), cas: found.map((f) => `${f.cas}${f.tier === 'fuzzy' ? '?' : ''}`) });
    for (const f of found) record('cas', f.cas, f.tier, { canvas, at: takenAt, boxed });
  }
}

// ---- detections list + HUD ---------------------------------------------------
// frame: the picture this was read from, { canvas, at: when it was taken, boxed: only the on-screen box }
function record(kind, value, sub, frame) {
  if (kind === 'barcode' && TAG_FORMATS.includes(sub)) lastTagAt = performance.now();
  if (target && !scanPaused && frame.at >= matchSince) {
    const m = evalMatch(kind, value);
    // A tag counts at once. Printed text must be read twice, from two different pictures.
    if (m && (kind === 'barcode' || textReads.add(value, frame.at))) onFound(m, kind, value, frame);
    else if (m) status('Read ' + value + ' once. Hold the label steady to confirm…');
  }
  const key = `${kind}:${value}`;
  const now = Math.round(performance.now() - t0);
  const d = detections.get(key);
  if (d) { d.count++; d.lastMs = now; if (kind === 'cas' && sub === 'exact') d.tier = 'exact'; scheduleRender(); }
  else {
    detections.set(key, { kind, value, tier: sub, count: 1, firstMs: now, lastMs: now });
    $('flash').classList.add('on'); setTimeout(() => $('flash').classList.remove('on'), 80);
    if (navigator.vibrate) navigator.vibrate(60);
    $('list').scrollTop = 0;
    render(); // a new bottle: show it immediately
  }
}

// Repeat reads of the same bottle only bump a counter, so redraw at most ~8 times a second.
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  setTimeout(() => { renderQueued = false; render(); }, 120);
}

function render() {
  const ul = $('dets'); ul.textContent = '';
  // Newest *new* bottle first, so the list does not reshuffle while the same bottle keeps being read.
  const items = [...detections.values()].sort((a, b) => b.firstMs - a.firstMs);
  $('empty').style.display = items.length ? 'none' : '';
  $('count').textContent = items.length ? items.length + ' read' : '';
  for (const d of items) {
    const li = document.createElement('li');
    const kind = document.createElement('span');
    const fuzzy = d.kind === 'cas' && d.tier === 'fuzzy';
    kind.className = 'kind ' + (d.kind === 'barcode' ? 'k-bar' : fuzzy ? 'k-fz' : 'k-cas');
    kind.textContent = d.kind === 'barcode' ? d.tier : fuzzy ? 'CAS?' : 'CAS';
    const val = document.createElement('span'); val.className = 'val'; val.textContent = d.value;
    const meta = document.createElement('span'); meta.className = 'meta';
    meta.textContent = `first ${(d.firstMs / 1000).toFixed(1)}s · ×${d.count}`;
    li.append(kind, val, meta);
    const info = describe(d);
    if (info) {
      const el = document.createElement('div'); el.className = 'info' + (info.unknown ? ' unk' : '');
      info.lines.forEach((t, i) => { const n = document.createElement(i ? 'small' : 'span'); n.textContent = t; el.append(n); });
      li.append(el);
    }
    ul.append(li);
  }
}

function fps(times) {
  if (times.length < 2) return '–';
  return ((times.length - 1) / ((times.at(-1) - times[0]) / 1000)).toFixed(1);
}
const hud = () => ({
  bfps: fps(barTimes),
  bMs: barMs.length ? Math.round(barMs.reduce((x, y) => x + y, 0) / barMs.length) : null,
  ocrMs: ocrTimes.length ? Math.round(ocrTimes.reduce((s, x) => s + x.ms, 0) / ocrTimes.length) : null,
  ocrFps: fps(ocrTimes.map((x) => x.at)),
});
setInterval(() => {
  const h = hud();
  $('s-bfps').textContent = running && $('useBar').checked ? h.bfps : '–';
  if (!lanes.length) { $('s-oms').textContent = '–'; $('s-ofps').textContent = '–'; ocrTimes.length = 0; } // no text reader running (Fast mode)
  else if (h.ocrMs !== null) { $('s-oms').textContent = h.ocrMs; $('s-ofps').textContent = h.ocrFps; }
  $('s-skip').textContent = skipped;
}, 500);

// Bring the number of running text readers in line with the current mode. Readers load in the background (they must
// never delay tag scanning) and are shut down when a mode needs fewer, which frees memory and processor time.
function applyMode() {
  const want = () => (running ? MODES[mode].workers : 0);
  while (lanes.length > want()) { const l = lanes.pop(); l.stop = true; l.worker.terminate().catch(() => {}); }
  if (lanes.length >= want() || ocrLoading) return;
  ocrLoading = true;
  (async () => {
    try {
      while (lanes.length < want()) {
        const w = await Tesseract.createWorker('eng', 1, {
          workerPath: abs('vendor/tesseract/worker.min.js'),
          corePath: abs('vendor/tesseract-core/'),
          langPath: abs('vendor/lang/'),
          gzip: false,
          logger: () => {},
        });
        await w.setParameters({ tessedit_pageseg_mode: $('psm').value });
        if (lanes.length >= want()) { w.terminate().catch(() => {}); break; } // the mode changed while this one was loading
        const lane = { worker: w, stop: false };
        lanes.push(lane);
        ocrLane(lane, document.createElement('canvas')); // start reading as soon as this one is ready
      }
    } catch (e) {
      status('Text reader unavailable (' + (e && e.message || e) + '). Tag scanning still works.');
    }
    ocrLoading = false;
    if ($('status').textContent.includes('text reader loading')) status($('status').textContent.replace(' (text reader loading…)', ''));
  })();
}

// ---- wiring -----------------------------------------------------------------
$('start').addEventListener('click', async () => {
  unlockAudio(); // sounds need a tap to be allowed on iPhone
  if (running) { resumeCamera(true); keepAwake(); return; } // "Restart camera": the scan loops are still running
  $('start').disabled = true; status('Starting camera…');
  try {
    await startCamera();
    $('startScreen').style.display = 'none';
    running = true; t0 = performance.now();
    status(scanMessage() + (MODES[mode].workers ? ' (text reader loading…)' : ''));
    keepAwake();
    barcodeLoop();  // tags are read right away...
    applyMode();    // ...while the text reader (if this mode uses one) loads in the background and joins in when ready
  } catch (e) {
    $('start').disabled = false; status('Error: ' + (e && e.message || e));
  }
});
$('camRes').addEventListener('change', async () => { if (stream) { await startCamera(); } });
document.querySelectorAll('.invFile').forEach((input) => input.addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { await loadInventoryText(await f.text(), f.name); }
  catch (err) { invError = 'Could not load ' + f.name + '. ' + (err && err.message || err); status(invError); showInventoryInfo(); }
  e.target.value = '';
}));
$('demoBtn').addEventListener('click', loadDemo);
$('invClear').addEventListener('click', async () => {
  if (invMeta && invMeta.demo) { setInventory(null, null, 'Demo closed.'); return; } // nothing of it was saved
  if (inventory && !confirm('Clear the inventory from this phone? You would need the CSV file to load it again.')) return;
  try { await kv('del', 'inventory'); setInventory(null, null, 'Inventory cleared.'); }
  catch (e) { invError = 'Could not clear the inventory: it is still saved on this phone (' + reason(e) + ').'; status(invError); showInventoryInfo(); }
});
$('reset').addEventListener('click', () => { detections.clear(); log.length = 0; skipped = 0; t0 = performance.now(); render(); });
$('copy').addEventListener('click', async () => {
  const h = hud();
  const text = JSON.stringify({ build: BUILD, ua: navigator.userAgent, camera: $('s-cam').textContent,
    settings: { mode, textReaders: lanes.length, zoom: $('ocrScale').value, psm: $('psm').value, boxOnly: $('useCrop').checked, skipBlurry: $('useBlur').checked, vendorCodes: $('useVendor').checked },
    speed: { barcodeFps: h.bfps, barcodeMsPerFrame: h.bMs, ocrMsAvgLatency: h.ocrMs, ocrFramesPerSec: h.ocrFps, skippedBlurry: skipped },
    screenLock: !navigator.wakeLock ? 'unsupported' : wakeLock ? 'held' : 'not held', cameraRestarts: restarts,
    inventoryContainers: inventory ? inventory.size : 0, // inventory contents are never included in the log
    detections: [...detections.values()].map((d) => { const i = describe(d); return { ...d, inInventory: i ? !i.unknown : null }; }), ocrFrames: log.slice(-60) }, null, 1);
  try { await navigator.clipboard.writeText(text); status('Log copied.'); } catch { status('Copy blocked by browser.'); }
});
// ---- Find mode -------------------------------------------------------------------
// Pick a chemical (by name, CAS or tag), then scan until a bottle that matches is seen.
let target = null;       // { label, casLabel, cas: Set, tags: Set, containers: [] }
let scanPaused = false;  // true after a match, until "Keep looking"
let seenTags = new Set(); // tags already found for this target, skipped after "Keep looking" so the same bottle isn't re-found
let casQuietUntil = 0;    // after a find by CAS text, ignore further CAS-text matches for a few seconds
let matchSince = 0;       // pictures taken before this (an earlier search, or before "Keep looking") cannot match
const textReads = casConfirmer(); // printed-CAS reads waiting for a second, agreeing one
let actx = null;
const unlockAudio = () => { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch {} };
// A short rising fanfare (C-E-G-C) played with Web Audio; the last note rings out.
function fanfare() {
  try {
    unlockAudio();
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i, a) => {
      const last = i === a.length - 1, o = actx.createOscillator(), g = actx.createGain();
      o.type = 'triangle'; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime + i * 0.11, len = last ? 0.6 : 0.16;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.start(t); o.stop(t + len + 0.02);
    });
  } catch {}
}

// Confetti burst on a canvas over the camera (skipped if the phone asks for reduced motion).
let celebrating = false;
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = $('confetti'), ctx = cv.getContext('2d'), dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(cv.clientWidth * dpr); cv.height = Math.round(cv.clientHeight * dpr);
  const W = cv.width, H = cv.height, colors = ['#3ddc97', '#58a6ff', '#ffb454', '#ff6b9d', '#ffe66d', '#b388ff'];
  const bits = Array.from({ length: 150 }, () => ({
    x: W * 0.5 + (Math.random() - 0.5) * W * 0.3, y: H * 0.3,
    vx: (Math.random() - 0.5) * 15 * dpr, vy: (-6 - Math.random() * 11) * dpr, g: (0.28 + Math.random() * 0.16) * dpr,
    s: (6 + Math.random() * 8) * dpr, a: Math.random() * 6.28, spin: (Math.random() - 0.5) * 0.4, c: colors[(Math.random() * colors.length) | 0],
  }));
  const start = performance.now(), LIFE = 3500;
  (function frame(now) {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    if (!celebrating || t > LIFE) return;
    for (const p of bits) {
      p.vy += p.g; p.vx *= 0.992; p.x += p.vx; p.y += p.vy; p.a += p.spin;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.globalAlpha = Math.max(0, 1 - t / LIFE);
      ctx.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.6); ctx.restore();
    }
    requestAnimationFrame(frame);
  })(start);
}

// Found it: freeze the camera on the bottle, play the fanfare, vibrate (not on iPhone), and throw confetti.
function celebrate() {
  celebrating = true;
  video.pause();
  fanfare();
  if (navigator.vibrate) navigator.vibrate([120, 60, 120, 60, 240]);
  confetti();
}
function endCelebration() {
  celebrating = false;
  $('snap').removeAttribute('src');
  const cv = $('confetti'); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  if (running) video.play().catch(() => {}); // un-freeze the camera
}
const whereOf = (cs, n = 3) => [...new Set(cs.map((c) => c.where).filter(Boolean))].slice(0, n).join(' | ');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

function targetInfo(t) {
  const n = t.containers.length;
  return [t.casLabel, n ? plural(n, 'container') + ' in inventory' : '', whereOf(t.containers) && 'Try: ' + whereOf(t.containers), t.rule,
    mode === 'fast' && t.cas.size && 'Fast mode reads tags only, so a bottle with no tag will not be found.'].filter(Boolean).join(' · ');
}

function setTarget(t) {
  target = t; scanPaused = false; seenTags = new Set(); casQuietUntil = 0; matchSince = performance.now(); textReads.clear();
  endCelebration();
  if (!running) $('start').textContent = t ? 'Start scanning' : 'Start camera';
  detections.clear(); render();
  $('stage').classList.remove('found'); $('found').classList.remove('show');
  resumeCamera(); // in case the camera was lost while a FOUND frame was frozen
  $('findBtn').classList.toggle('on', !!t);
  $('findLabel').textContent = t ? 'Looking for: ' + t.label : 'Find a chemical — name or CAS';
  $('targetCard').classList.toggle('show', !!t);
  if (t) {
    $('tgtName').textContent = 'Looking for: ' + t.label;
    $('tgtInfo').textContent = targetInfo(t);
    status(running ? 'Scanning for ' + t.label + '…' : 'Tap “Start camera” to begin looking.');
  } else {
    status(running ? 'Scanning. Hold a bottle in view, tag or label facing the camera.' : 'Idle. Tap “Start camera”.');
  }
}
// What counts as found. A tag-number search means that one bottle. A chemical with a CAS means any bottle of it, by
// tag or printed CAS. A chemical without a CAS can only be recognised by its containers' tags.
function targetFromResult(r) {
  const byTag = r.kind === 'tag' || !r.cas;
  const tags = byTag ? r.containers.map((c) => c.id).filter(Boolean).map(normTag) : [];
  return { label: r.label, casLabel: r.cas || '', cas: new Set(byTag ? [] : [r.cas]), tags: new Set(tags), containers: r.containers,
    rule: r.kind === 'tag' ? 'Only tag ' + r.tag + ' counts' : !r.cas ? 'No CAS number: found by tag only' : '' };
}

// Does this read identify the target? Returns { container? } or null.
function evalMatch(kind, value) {
  if (kind === 'barcode') {
    if (seenTags.has(normTag(value))) return null;
    const rows = inventory ? inventory.lookupBarcode(value) : [];
    const hit = rows.find((c) => target.tags.has(normTag(c.id)) || (c.cas && target.cas.has(c.cas)));
    return hit ? { container: hit } : null;
  }
  // A CAS text read must equal the target exactly (repaired "fuzzy" reads are safe to accept because the target is known).
  return target.cas.has(value) && performance.now() > casQuietUntil ? {} : null;
}

function onFound(m, kind, value, frame) {
  if (scanPaused) return;
  scanPaused = true;
  if (kind === 'barcode') seenTags.add(normTag(value)); else casQuietUntil = performance.now() + 5000;
  celebrate();
  const c = m.container;
  $('foundName').textContent = c ? c.name : target.label;
  $('foundWhere').textContent = c ? [c.id, c.where, c.amount].filter(Boolean).join(' · ')
    : 'Matched the CAS text ' + value + (whereOf(target.containers) ? ' · Try: ' + whereOf(target.containers) : '');
  const others = target.containers.filter((x) => !c || x.id !== c.id);
  $('foundOthers').textContent = others.length ? plural(others.length, 'other container') + (target.casLabel ? ' with this CAS' : ' of this chemical') + (whereOf(others) ? ': ' + whereOf(others) : '') : '';
  // Show the picture the match came from, not the live camera: reading text takes long enough for the phone to have
  // moved on to a neighbouring bottle. (toDataURL runs now, before the reader reuses this canvas.)
  $('snap').classList.toggle('boxed', frame.boxed);
  $('snap').src = frame.canvas.toDataURL('image/jpeg', 0.85);
  $('found').classList.add('show'); $('stage').classList.add('found');
  status('Found it. Tap “Keep looking” for another, or “Done”.');
}

function openFind() {
  unlockAudio();
  $('findPanel').classList.add('open');
  $('findInput').value = ''; $('findResults').textContent = '';
  $('findHint').textContent = findPrompt();
  setTimeout(() => $('findInput').focus(), 60);
}
const closeFind = () => $('findPanel').classList.remove('open');
const findPrompt = () => (inventory ? 'Type a name, abbreviation (like DBU) or CAS number. Hyphens are optional.'
  : 'Load your inventory (gear) to search by name. You can still type an abbreviation (like DBU) or a full CAS number.');
// "67641", "67 64 1" or "67-64-1" (also with typographic dashes) -> "67-64-1" if it is a valid CAS, else ''.
function asCas(q) {
  const t = q.replace(/[‐-―−]/g, '-').trim();
  if (isValidCas(t)) return t;
  const d = t.replace(/[\s.-]/g, '');
  if (/^[1-9][0-9]{4,9}$/.test(d)) {
    const c = d.slice(0, -3) + '-' + d.slice(-3, -1) + '-' + d.slice(-1);
    if (isValidCas(c)) return c;
  }
  return '';
}
function renderFindResults() {
  const q = $('findInput').value.trim();
  const ul = $('findResults'); ul.textContent = '';
  let results = inventory ? inventory.search(q, 8) : [];
  const typed = asCas(q); // a full, valid CAS typed with or without hyphens, even if it is not in the inventory
  if (typed && !results.some((r) => r.cas === typed)) results = [{ kind: 'chemical', label: 'CAS ' + typed, cas: typed, containers: [] }, ...results];
  // An abbreviation can still be searched for when the inventory has none of it (or none is loaded): its CAS is known.
  // Such entries go straight after the matches the inventory does have, so a second meaning is not buried.
  const meanings = findAbbreviation(q);
  const missing = meanings.filter((m) => !results.some((r) => m.cas.includes(r.cas)))
    .map((m) => ({ kind: 'chemical', label: m.name, cas: m.cas[0], abbr: m.abbr, containers: [] }));
  results.splice(results.reduce((end, r, i) => (r.abbr ? i + 1 : end), 0), 0, ...missing);
  // One abbreviation, two chemicals (TEA, DMP...): the user must pick, so Enter does not choose for them.
  const ambiguous = meanings.length > 1;
  const numeric = /^[0-9\s.‐-―−-]+$/.test(q) ? q.replace(/\D/g, '') : '';
  if (q.length >= 2 && !results.length) {
    $('findHint').textContent = numeric.length >= 5 && numeric.length <= 10
      ? 'That is not a valid CAS number (its check digit fails). Check for a typo.'
      : 'No match. Check the spelling, or type a full CAS number.';
  }
  else $('findHint').textContent = ambiguous ? '“' + meanings[0].abbr + '” can mean more than one chemical. Check the full name and pick one.' : findPrompt();
  for (const r of results) {
    const li = document.createElement('li'), b = document.createElement('button');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = r.label;
    const d = document.createElement('small');
    d.textContent = r.kind === 'tag'
      ? ['Tag ' + r.tag, r.cas, r.containers[0].where].filter(Boolean).join(' · ')
      : [r.abbr, r.cas, r.containers.length ? plural(r.containers.length, 'container') : r.abbr && inventory ? 'not in your inventory' : '', whereOf(r.containers, 1)].filter(Boolean).join(' · ');
    b.append(n, d);
    if (ambiguous) b.dataset.pick = '1';
    b.addEventListener('click', () => { setTarget(targetFromResult(r)); closeFind(); });
    li.append(b); ul.append(li);
  }
}
$('findBtn').addEventListener('click', openFind);
$('closeFind').addEventListener('click', closeFind);
$('findInput').addEventListener('input', renderFindResults);
$('findInput').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const first = $('findResults').querySelector('button');
  if (first && first.dataset.pick) $('findInput').blur(); // just put the keyboard away so the choices can be seen
  else if (first) first.click();
});
$('tgtClear').addEventListener('click', () => setTarget(null));
$('doneFind').addEventListener('click', () => setTarget(null));
$('keepLooking').addEventListener('click', () => {
  endCelebration();
  scanPaused = false; matchSince = performance.now(); textReads.clear(); $('found').classList.remove('show'); $('stage').classList.remove('found');
  status(scanMessage());
  resumeCamera();
});

// ---- scan mode picker ---------------------------------------------------------
function showMode() {
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('modeHint').textContent = MODES[mode].hint;
  if (target) $('tgtInfo').textContent = targetInfo(target);
}
function setMode(m) {
  if (!MODES[m] || m === mode) return;
  mode = m;
  try { localStorage.setItem('scooba.mode', m); } catch {}
  showMode();
  applyMode(); // starts or stops text readers to match the new mode
}
document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
showMode();

// ---- screen controls ----------------------------------------------------------
$('gear').addEventListener('click', () => $('panel').classList.add('open'));
$('closePanel').addEventListener('click', () => $('panel').classList.remove('open'));
$('sheetHead').addEventListener('click', () => $('sheet').classList.toggle('open'));
const syncCrop = () => $('stage').classList.toggle('crop', $('useCrop').checked);
$('useCrop').addEventListener('change', syncCrop); syncCrop();
// Keep the camera running when the phone is rotated or the browser bars slide away.
addEventListener('resize', () => { if (running && video.paused && !scanPaused) video.play().catch(() => {}); });
// Coming back from another app or the lock screen.
const onReturn = () => { if (document.visibilityState === 'visible') { keepAwake(); resumeCamera(); showInventoryInfo(); } };
document.addEventListener('visibilitychange', onReturn);
addEventListener('pageshow', (e) => { if (e.persisted) onReturn(); });
document.addEventListener('pointerdown', () => keepAwake());

showInventoryInfo();
restoreInventory().finally(() => { restored = true; showInventoryInfo(); render(); });
render();
