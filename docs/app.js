// Scooba Scan page script (loaded by index.html).
import { extractCas, isValidCas, casConfirmer } from './src/cas.js?v=231202612031647';
import { Inventory, normTag, ageInDays, STALE_DAYS } from './src/inventory.js?v=231202612031647';
import { findAbbreviation } from './src/abbrev.js?v=231202612031647';
import { ShelfCheck, listPlaces, searchPlaces, placeLabel, roomLabel, placeFields, addMove, groupMoves, idsText, applyMoves } from './src/shelf.js?v=231202612031647';
import { emptyBatch, checkRecord, addCheck, checkCounts, batchRows, toCsv, fileName } from './src/batch.js?v=231202612031647';
import { defaultChoices as uploadChoices, noteFor, uploadRows, toUploadCsv, uploadName } from './src/upload.js?v=231202612031647';

// Absolute URLs (relative to this page) so it works from a subfolder like user.github.io/repo/
const abs = (p) => new URL(p, location.href).href;
const $ = (id) => document.getElementById(id);
const video = $('video');
// A short message, shown only when something happens. ms = 0 keeps it until it is replaced or cleared ('').
let toastTimer = 0;
function status(text, ms = 3500) {
  const el = $('status');
  clearTimeout(toastTimer);
  el.textContent = text; el.hidden = !text;
  if (text && ms) toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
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
let shelf = null;     // the ShelfCheck under way, if any
let places = null;    // the inventory's named places, listed when Shelf check is first opened
let moves = [];       // bottles moved in Shelf check, waiting to be entered in SciShield (saved on this phone)
let demoMoves = [];   // the same while the demo is open: kept apart and never saved
let batch = emptyBatch();     // shelf checks finished since the last new batch (saved on this phone)
let demoBatch = emptyBatch(); // the demo's, never saved
// The inventory's size and age on the start screen; settings also names the file.
function showInventoryInfo() {
  let text = 'No inventory loaded', file = '', warn = false;
  const demo = !!(invMeta && invMeta.demo);
  if (inventory && demo) {
    text = `Demo: ${inventory.size} made-up containers, not saved`;
  } else if (inventory && invMeta) {
    const days = ageInDays(invMeta.savedAt);
    const when = new Date(invMeta.savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    warn = days >= STALE_DAYS;
    text = `${plural(inventory.size, 'container')} · loaded ${days === 0 ? 'today' : `${when} (${days} d ago)`}`
      + (warn ? '. May be out of date: load a fresh export.' : '');
    file = invMeta.name;
    if (invMeta.problem) { text += '. ' + invMeta.problem; warn = true; }
  }
  if (invError) { text = invError + (inventory ? ' Kept your current inventory: ' + text : ''); warn = true; }
  $('invSummary').textContent = text;
  $('invInfo').textContent = file ? `${text} · ${file}` : text;
  for (const id of ['invSummary', 'invInfo']) $(id).classList.toggle('warn', warn);
  document.querySelectorAll('.invLabel').forEach((el) => (el.textContent = inventory && !demo ? 'Replace CSV' : 'Load CSV'));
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
    demoMoves = []; demoBatch = emptyBatch();
    setInventory(inv, { demo: true }, 'Demo loaded');
  } catch (e) { invError = 'The demo could not be loaded (' + reason(e) + ').'; showInventoryInfo(); }
}
function setInventory(inv, meta, label) {
  inventory = inv; invMeta = meta; invError = '';
  if (shelf) endShelf(); // a shelf check belongs to the inventory it started with
  places = null;
  showShelfButtons();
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
  // Moves not yet in this export still apply; ones it already shows (entered in SciShield) are done.
  const left = applyMoves(inv, moves);
  if (left.length !== moves.length) { moves = left; await kv('put', 'moves', moves).catch(() => {}); }
  try {
    await saveInventory(inv, name, savedAt);
    setInventory(inv, { name, savedAt }, `Loaded ${inv.size} containers`);
  } catch (e) { // usable now, but say plainly that it will not be there next time
    setInventory(inv, { name, savedAt, problem: 'NOT saved on this phone (' + reason(e) + '). It will be gone when the app closes, and an older saved file may come back.' },
      'Loaded, but NOT saved');
  }
}
async function restoreInventory() {
  let saved;
  try { saved = await kv('get', 'inventory'); }
  catch (e) { invError = 'The saved inventory could not be opened (' + reason(e) + '). Load the export again.'; showInventoryInfo(); return; }
  if (!saved) return;
  // Versions before 1.5.2 saved the whole file. Keep only what the app shows and overwrite that saved copy.
  const wholeFile = typeof saved.text === 'string';
  let inv;
  try { inv = wholeFile ? Inventory.fromCsv(saved.text) : Inventory.fromSaved(saved.containers); }
  catch (e) {
    invError = 'The saved inventory could not be read. ' + reason(e) + ' Load the export again.';
    if (wholeFile) await kv('del', 'inventory').catch(() => { invError += ' The old saved file is still on this phone.'; });
    showInventoryInfo(); return;
  }
  const meta = { name: saved.name, savedAt: saved.savedAt };
  if (wholeFile) {
    try { await saveInventory(inv, meta.name, meta.savedAt); }
    catch (e) { meta.problem = 'An older full copy of your file is still saved on this phone (' + reason(e) + '). Load the export again.'; }
  }
  setInventory(inv, meta);
}
// What the inventory says about a detection: { name, cas, place, note, unknown } or null
function describe(d) {
  if (!inventory) return null;
  if (d.kind === 'barcode') {
    const rows = inventory.lookupBarcode(d.value);
    if (rows.length) {
      const c = rows[0];
      return { name: c.name || c.cas || d.value, cas: c.cas, place: [c.where, c.amount].filter(Boolean).join(' · '),
        note: rows.length > 1 ? rows.length + ' containers share this number' : '' };
    }
    return /^[0-9]{5,11}$/.test(d.value) ? { name: d.value, note: 'Not in inventory', unknown: true } : null; // vendor 2D codes etc. are not lab tags
  }
  const rows = inventory.lookupCas(d.value);
  if (!rows.length) return { name: d.value, note: 'Not in inventory', unknown: true };
  return { name: rows[0].name || d.value, cas: d.value, place: [plural(rows.length, 'container'), whereOf(rows, 2)].filter(Boolean).join(' · ') };
}

let stream = null, running = false, t0 = 0, skipped = 0;

// ---- scan modes ---------------------------------------------------------------
// The text reader (Tesseract) is the slow, power-hungry part, so the modes are mostly about how much it runs.
//   fast:     tags only. No text reader is even loaded. Fastest, coolest; cannot read a bottle without a tag.
//   balanced: tags first. One text reader that only works when no lab tag has been read for a moment.
//   cas:      reads printed CAS text all the time with two readers (plus tags). Slowest, most thorough.
const MODES = {
  fast:     { workers: 0, gated: false, hint: 'Fast: tags only' },
  balanced: { workers: 1, gated: true,  hint: 'Balanced: tags first, then CAS text' },
  cas:      { workers: 2, gated: false, hint: 'CAS: reads text and tags, slower' },
};
const LOADING_TEXT_READER = 'Loading text reader…';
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
      status('Restarting camera…', 0);
      await startCamera();
      restarts++;
      $('startScreen').style.display = 'none';
      status('');
    }
  } catch (e) {
    $('startScreen').style.display = ''; $('start').disabled = false; $('start').textContent = 'Restart camera';
    status('Camera stopped: ' + (e && e.message || e), 0);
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
  if (shelf && kind === 'barcode' && !scanPaused && frame.at >= matchSince) onShelfScan(value, frame);
  if (target && !scanPaused && frame.at >= matchSince) {
    const m = evalMatch(kind, value);
    // A tag counts at once. Printed text must be read twice, from two different pictures.
    if (m && (kind === 'barcode' || textReads.add(value, frame.at))) onFound(m, kind, value, frame);
    else if (m) status(value + ' read once. Hold steady.');
  }
  const key = `${kind}:${value}`;
  const now = Math.round(performance.now() - t0);
  const d = detections.get(key);
  if (d) { d.count++; d.lastMs = now; if (kind === 'cas' && sub === 'exact') d.tier = 'exact'; scheduleRender(); }
  else {
    detections.set(key, { kind, value, tier: sub, count: 1, firstMs: now, lastMs: now });
    $('flash').classList.add('on'); setTimeout(() => $('flash').classList.remove('on'), 80);
    if (navigator.vibrate) navigator.vibrate(60);
    $('dets').scrollTop = 0;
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
  if (items.length < 2) $('sheet').classList.remove('open');
  $('more').hidden = items.length < 2;
  $('more').textContent = $('sheet').classList.contains('open') ? 'Hide earlier' : plural(items.length - 1, 'earlier read');
  // Each read is a small label: what it is, where it lives, its CAS number.
  const add = (parent, tag, className, text) => { const n = document.createElement(tag); n.className = className; n.textContent = text; parent.append(n); return n; };
  for (const d of items) {
    const info = describe(d);
    const li = add(ul, 'li', info && info.unknown ? 'unknown' : '', '');
    add(li, 'b', info && !info.unknown ? '' : 'num', info ? info.name : d.value);
    const line = add(li, 'div', 'line', '');
    add(line, 'span', '', info ? (info.unknown ? info.note : info.place) : d.kind === 'barcode' ? 'Barcode' : 'CAS read from label');
    if (info && info.cas) add(line, 'span', 'cas', info.cas);
    if (d.kind === 'cas' && d.tier === 'fuzzy') add(li, 'em', '', 'CAS? Compare with the label');
    if (info && !info.unknown && info.note) add(li, 'em', '', info.note);
    const s = shelf && d.kind === 'barcode' ? shelf.seen.get(normTag(d.value)) : null;
    if (s && s.status !== 'unknown') {
      const ok = s.status === 'here' || s.status === 'moved';
      add(li, 'em', ok ? 'ok' : 'bad', s.status === 'here' ? 'On this shelf' : s.status === 'moved' ? 'Moved here' : 'Goes in ' + placeLabel(s.home));
    }
  }
}
function showEarlier(open) {
  $('sheet').classList.toggle('open', open);
  render();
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
  const want = () => (running && !shelf ? MODES[mode].workers : 0); // Shelf check goes by tags alone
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
      status('Text reader unavailable (' + (e && e.message || e) + '). Tags still work.', 8000);
    }
    ocrLoading = false;
    if ($('status').textContent === LOADING_TEXT_READER) status('');
  })();
}

// ---- wiring -----------------------------------------------------------------
$('start').addEventListener('click', async () => {
  unlockAudio(); // sounds need a tap to be allowed on iPhone
  if (running) { resumeCamera(true); keepAwake(); return; } // "Restart camera": the scan loops are still running
  $('start').disabled = true; status('Starting camera…', 0);
  try {
    await startCamera();
    $('startScreen').style.display = 'none';
    $('stage').classList.add('running');
    running = true; t0 = performance.now();
    status(MODES[mode].workers && !shelf ? LOADING_TEXT_READER : '', 0);
    keepAwake();
    barcodeLoop();  // tags are read right away...
    applyMode();    // ...while the text reader (if this mode uses one) loads in the background and joins in when ready
  } catch (e) {
    $('start').disabled = false; status('Camera error: ' + (e && e.message || e), 0);
  }
});
$('camRes').addEventListener('change', async () => { if (stream) { await startCamera(); } });
document.querySelectorAll('.invFile').forEach((input) => input.addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { await loadInventoryText(await f.text(), f.name); }
  catch (err) {
    invError = 'Could not load ' + f.name + '. ' + (err && err.message || err); showInventoryInfo();
    if (running) status(invError, 8000);
  }
  e.target.value = '';
}));
$('demoBtn').addEventListener('click', loadDemo);
$('invClear').addEventListener('click', async () => {
  if (invMeta && invMeta.demo) { setInventory(null, null, 'Demo closed'); return; } // nothing of it was saved
  if (inventory && !confirm('Clear the inventory from this phone? You would need the CSV file to load it again.')) return;
  try { await kv('del', 'inventory'); setInventory(null, null, 'Inventory cleared'); }
  catch (e) { invError = 'Could not clear the inventory: it is still saved on this phone (' + reason(e) + ').'; showInventoryInfo(); }
});
$('reset').addEventListener('click', () => { detections.clear(); log.length = 0; skipped = 0; t0 = performance.now(); render(); });
$('copy').addEventListener('click', async () => {
  const h = hud();
  const text = JSON.stringify({ build: BUILD, ua: navigator.userAgent, camera: $('s-cam').textContent,
    settings: { mode, textReaders: lanes.length, zoom: $('ocrScale').value, psm: $('psm').value, boxOnly: $('useCrop').checked, skipBlurry: $('useBlur').checked, vendorCodes: $('useVendor').checked },
    speed: { barcodeFps: h.bfps, barcodeMsPerFrame: h.bMs, ocrMsAvgLatency: h.ocrMs, ocrFramesPerSec: h.ocrFps, skippedBlurry: skipped },
    screenLock: !navigator.wakeLock ? 'unsupported' : wakeLock ? 'held' : 'not held', cameraRestarts: restarts,
    inventoryContainers: inventory ? inventory.size : 0, // inventory contents are never included in the log
    shelfCheck: shelf ? shelf.counts() : null, movesWaiting: pendingMoves().length, checksInBatch: currentBatch().checks.length,
    detections: [...detections.values()].map((d) => { const i = describe(d); return { ...d, inInventory: i ? !i.unknown : null }; }), ocrFrames: log.slice(-60) }, null, 1);
  try { await navigator.clipboard.writeText(text); status('Log copied'); } catch { status('Copy blocked by the browser'); }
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
  const W = cv.width, H = cv.height, colors = ['#1d6b47', '#2f9e69', '#8fd1b0', '#f7f6f1', '#e8ad63'];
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
  return [t.casLabel, n > 1 ? plural(n, 'container') : '', whereOf(t.containers), t.rule,
    mode === 'fast' && t.cas.size && 'Fast mode misses untagged bottles'].filter(Boolean).join(' · ');
}

function setTarget(t) {
  if (t && shelf) endShelf(); // Find and Shelf check do not run together
  target = t; scanPaused = false; seenTags = new Set(); casQuietUntil = 0; matchSince = performance.now(); textReads.clear();
  endCelebration();
  detections.clear(); render();
  $('stage').classList.remove('found'); $('found').classList.remove('show');
  resumeCamera(); // in case the camera was lost while a FOUND frame was frozen
  status('');
  $('targetCard').classList.toggle('show', !!t);
  showPick();
  if (t) {
    $('tgtName').textContent = 'Finding ' + t.label;
    $('tgtInfo').textContent = targetInfo(t);
  }
}
// The start screen names what the camera will look for: a chemical (Find) or a shelf (Shelf check).
function showPick() {
  const text = target ? 'Finding ' + target.label : shelf ? 'Shelf check: ' + shelf.label : '';
  $('startTarget').hidden = !text;
  $('startTargetName').textContent = text;
  if (!running) $('start').textContent = text ? 'Start scanning' : 'Start camera';
}
// What counts as found. A tag-number search means that one bottle. A chemical with a CAS means any bottle of it, by
// tag or printed CAS. A chemical without a CAS can only be recognised by its containers' tags.
function targetFromResult(r) {
  const byTag = r.kind === 'tag' || !r.cas;
  const tags = byTag ? r.containers.map((c) => c.id).filter(Boolean).map(normTag) : [];
  return { label: r.label, casLabel: r.cas || '', cas: new Set(byTag ? [] : [r.cas]), tags: new Set(tags), containers: r.containers,
    rule: r.kind === 'tag' ? 'Only tag ' + r.tag : !r.cas ? 'No CAS: tag only' : '' };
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
  $('foundName').textContent = c ? c.name || c.cas : target.label;
  $('foundWhere').textContent = c ? c.where : whereOf(target.containers);
  $('foundDetail').textContent = c ? [c.id, c.amount].filter(Boolean).join(' · ') : 'CAS ' + value + ' read from the label';
  const others = c ? target.containers.filter((x) => x.id !== c.id) : [];
  $('foundOthers').textContent = others.length ? '+' + others.length + ' more' + (whereOf(others) ? ': ' + whereOf(others) : '') : '';
  // Show the picture the match came from, not the live camera: reading text takes long enough for the phone to have
  // moved on to a neighbouring bottle. (toDataURL runs now, before the reader reuses this canvas.)
  $('snap').classList.toggle('boxed', frame.boxed);
  $('snap').src = frame.canvas.toDataURL('image/jpeg', 0.85);
  $('found').classList.add('show'); $('stage').classList.add('found');
  status('');
}

function openFind() {
  unlockAudio();
  $('findPanel').classList.add('open');
  $('findInput').value = ''; $('findResults').textContent = '';
  $('findHint').textContent = findPrompt();
  setTimeout(() => $('findInput').focus(), 60);
}
const closeFind = () => $('findPanel').classList.remove('open');
const findPrompt = () => (inventory ? '' : 'No inventory: type an abbreviation or a full CAS number.');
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
      ? 'Not a valid CAS number: check for a typo.'
      : 'No match. Check the spelling, or type a full CAS number.';
  }
  else $('findHint').textContent = ambiguous ? '“' + meanings[0].abbr + '” has more than one meaning. Pick one.' : findPrompt();
  for (const r of results) {
    const li = document.createElement('li'), b = document.createElement('button');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = r.label;
    const d = document.createElement('small');
    d.textContent = r.kind === 'tag'
      ? ['Tag ' + r.tag, r.cas, r.containers[0].where].filter(Boolean).join(' · ')
      : [r.abbr, r.cas, r.containers.length ? plural(r.containers.length, 'container') : r.abbr && inventory ? 'not in inventory' : '', whereOf(r.containers, 1)].filter(Boolean).join(' · ');
    b.append(n, d);
    if (ambiguous) b.dataset.pick = '1';
    b.addEventListener('click', () => { if (!okToLeaveShelf()) return; setTarget(targetFromResult(r)); closeFind(); });
    li.append(b); ul.append(li);
  }
}
$('findBtn').addEventListener('click', openFind);
$('findStart').addEventListener('click', openFind);
$('startTargetClear').addEventListener('click', () => { if (!shelf) setTarget(null); else if (okToLeaveShelf()) endShelf(); });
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
  status('');
  resumeCamera();
});

// ---- Shelf check -------------------------------------------------------------------
// Pick a place, then scan along it. Bottles the inventory puts there tick; one that belongs elsewhere stops the camera
// on a red screen until it is put back or moved here. Finished checks collect in a batch that is exported as one file;
// moves also wait in a list for entering in SciShield by hand (ChemTracker > Bulk Edit).
const isDemo = () => !!(invMeta && invMeta.demo);
const pendingMoves = () => (isDemo() ? demoMoves : moves);
const currentBatch = () => (isDemo() ? demoBatch : batch);
async function setMoves(list) {
  if (isDemo()) demoMoves = list;
  else {
    moves = list;
    try { await kv('put', 'moves', list); }
    catch (e) { status('The move list was NOT saved on this phone (' + reason(e) + ')', 8000); }
  }
  showShelfButtons();
}
async function setBatch(next) {
  if (isDemo()) demoBatch = next;
  else batch = next;
  showShelfButtons();
  if (isDemo()) return;
  try { await kv('put', 'batch', next); }
  catch (e) { status('The check results were NOT saved on this phone (' + reason(e) + '). Export them before closing.', 8000); }
}
// The batch and move buttons on the start screen, the summary and the batch screen.
function showShelfButtons() {
  const n = pendingMoves().length, b = currentBatch(), checks = b.checks.length;
  document.querySelectorAll('.movesBtn').forEach((el) => { el.hidden = !n; el.textContent = 'Enter ' + plural(n, 'move') + ' by hand'; });
  // With a batch, the start screen offers only it (the batch screen has the move list).
  if (checks) $('startMoves').hidden = true;
  document.querySelectorAll('.batchBtn').forEach((el) => { el.hidden = !checks; el.textContent = 'Batch: ' + plural(checks, 'place') + ' checked'; });
  document.querySelectorAll('.exportBtn').forEach((el) => (el.hidden = !checks));
  $('uploadBtn').hidden = !checks;
  document.querySelectorAll('.batchNote').forEach((el) => (el.textContent = !checks ? ''
    : b.exportedAt ? exportedText(b.exportedAt) : plural(checks, 'place') + ' in this batch'));
  $('exportNote').textContent = !checks ? '' : b.exportedAt ? exportedText(b.exportedAt) : 'Not exported yet';
}
const exportedText = (t) => 'Exported ' + new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// A check that has scans but was never finished is not in the batch: say so before dropping it.
const okToLeaveShelf = () => !shelf || shelf.finished || !shelf.seen.size
  || confirm(`${shelf.label} is not finished, so it will not be in the check file. Leave it?`);

function tone(freqs, type, len, gap) {
  try {
    unlockAudio();
    freqs.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * gap;
      o.type = type; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.start(t); o.stop(t + len + 0.02);
    });
  } catch {}
}
const tick = () => tone([1320], 'sine', 0.08, 0);
const buzz = () => tone([220, 165, 220, 165], 'square', 0.18, 0.2);

function openShelfPicker() {
  unlockAudio();
  if (!inventory) { status('Load your inventory first'); return; }
  if (inventory.noPlaces) { status('Load the export again to use Shelf check', 6000); return; }
  places = places || listPlaces(inventory.all);
  $('shelfInput').value = '';
  renderShelfResults();
  $('shelfPanel').classList.add('open');
  setTimeout(() => $('shelfInput').focus(), 60);
}
const closeShelfPicker = () => $('shelfPanel').classList.remove('open');
function renderShelfResults() {
  const ul = $('shelfResults'); ul.textContent = '';
  const hits = searchPlaces(places, $('shelfInput').value);
  $('shelfHint').textContent = hits.length ? '' : 'No place by that name in the inventory.';
  for (const p of hits) {
    const li = document.createElement('li'), b = document.createElement('button');
    const n = document.createElement('span'); n.className = 'n'; n.textContent = p.label;
    const checked = currentBatch().checks.some((c) => c.key === p.key);
    const d = document.createElement('small'); d.textContent = [p.room, plural(p.count, 'bottle'), checked && 'checked in this batch'].filter(Boolean).join(' · ');
    b.append(n, d);
    b.addEventListener('click', () => { if (!okToLeaveShelf()) return; closeShelfPicker(); startShelf(p.place); });
    li.append(b); ul.append(li);
  }
}

function startShelf(place) {
  setTarget(null);
  shelf = new ShelfCheck(inventory, place);
  closeWrong();
  $('shelfDone').classList.remove('open');
  $('shelfName').textContent = shelf.label + (shelf.room ? ' · ' + shelf.room : '');
  $('moveHere').textContent = 'Move to ' + shelf.label + ' in inventory';
  $('shelfCard').classList.add('show');
  detections.clear(); render();
  showShelfCounts(); showPick();
  applyMode(); // the text reader is not needed: places are checked by tag
  if (running) status('Scan along ' + shelf.label);
}
function endShelf() {
  shelf = null;
  $('shelfCard').classList.remove('show'); $('shelfDone').classList.remove('open');
  closeWrong();
  detections.clear(); render(); showPick();
  applyMode();
}
function showShelfCounts() {
  const n = shelf.counts(), el = $('shelfCounts');
  el.textContent = '';
  const parts = [[n.here, 'here'], [n.moved, 'moved'], [n.toGo, 'to go']];
  if (n.unknown) parts.push([n.unknown, 'not in inventory']);
  parts.forEach(([k, w], i) => { const b = document.createElement('b'); b.textContent = k; el.append(i ? ' · ' : '', b, ' ' + w); });
}

let wrongFor = null; // the container on the red screen
function onShelfScan(value) {
  const r = shelf.scan(value);
  if (!r || r.repeat) return;
  if (r.status === 'here') { tick(); if (navigator.vibrate) navigator.vibrate(40); }
  else if (r.status === 'unknown') status('Not in inventory: ' + r.code);
  else if (r.status === 'wrong') showWrong(r);
  showShelfCounts();
}
function showWrong(r) {
  scanPaused = true; wrongFor = r.container;
  video.pause();
  const c = r.container;
  $('wrongName').textContent = c.name || c.cas || c.id;
  $('wrongDetail').textContent = [c.id, c.cas, c.amount].filter(Boolean).join(' · ');
  $('wrongHome').textContent = placeLabel(r.home) || 'No spot named';
  $('wrongRoom').textContent = roomLabel(r.home.space);
  $('wrong').classList.add('show');
  buzz();
  if (navigator.vibrate) navigator.vibrate([300, 100, 300, 100, 300]);
  status('');
}
function closeWrong() {
  wrongFor = null;
  $('wrong').classList.remove('show');
  resumeScan();
}
// Scan again after the red screen or the summary. Pictures from before cannot count.
function resumeScan() {
  scanPaused = false; matchSince = performance.now();
  if (running) { video.play().catch(() => {}); resumeCamera(); }
}
$('putBack').addEventListener('click', () => {
  shelf.decide(wrongFor, 'back');
  closeWrong(); showShelfCounts(); render();
});
$('moveHere').addEventListener('click', async () => {
  const c = wrongFor;
  shelf.decide(c, 'move');
  closeWrong();
  const next = addMove(pendingMoves(), c, shelf.place); // before the move, so it records where the bottle was
  // The inventory on this phone shows the new place at once, so later checks agree with it.
  inventory.move(c.id, shelf.place); places = null;
  if (!isDemo() && invMeta) saveInventory(inventory, invMeta.name, invMeta.savedAt).catch((e) => status('The move was NOT saved on this phone (' + reason(e) + ')', 8000));
  await setMoves(next);
  showShelfCounts(); render();
  status('Move noted');
});

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
// "1 move here, 1 put back"
const answerText = (n) => [n.move && plural(n.move, 'move') + ' here', n.back && n.back + ' put back'].filter(Boolean).join(', ');

// The summary of a finished check, which also adds it to the batch.
function finishShelf() {
  if (!shelf.seen.size && shelf.expected.length
    && !confirm(`Nothing scanned. Add all ${plural(shelf.expected.length, 'bottle')} to the batch as not found?`)) return;
  scanPaused = true; video.pause();
  const record = checkRecord(shelf, pendingMoves());
  shelf.finished = true;
  setBatch(addCheck(currentBatch(), record));
  $('doneTitle').textContent = shelf.label + ' checked';
  const tally = $('tally'); tally.textContent = '';
  const count = checkCounts(record);
  const bottle = (b) => {
    const li = el('li', '', b.name || b.cas || b.id);
    const where = b.result === 'wrong' && [b.place ? 'recorded in ' + b.place : 'no spot recorded', { move: 'move here', back: 'put back' }[b.answer]];
    li.append(el('small', '', [b.id, b.amount, ...(where || [])].filter(Boolean).join(' · ')));
    return li;
  };
  // A row of the summary; it opens to the list of bottles when there are any.
  const row = (label, result, cls, note, always) => {
    const list = record.bottles.filter((b) => b.result === result);
    if (!list.length && !always) return;
    const name = el('span', '', label);
    if (note) name.append(el('small', '', note));
    const head = [name, el('b', '', String(list.length))];
    if (!list.length) { const t = el('div', 't ' + cls); t.append(...head); tally.append(t); return; }
    const d = el('details', cls), sm = el('summary'), ul = el('ul');
    sm.append(...head); ul.append(...list.map(bottle));
    d.append(sm, ul); tally.append(d);
  };
  row('Correct', 'correct', 'ok', '', true);
  row('Wrong place', 'wrong', '', answerText(count));
  row('Not found', 'missing', 'warn', '', true);
  row('Not in inventory', 'unknown', 'warn');
  $('shelfDone').classList.add('open');
}

function openBatch() { renderBatch(); $('batchPanel').classList.add('open'); }
const closeBatch = () => $('batchPanel').classList.remove('open');
function renderBatch() {
  const ul = $('batchList'); ul.textContent = '';
  const { checks } = currentBatch();
  for (const c of checks) {
    const n = checkCounts(c), li = el('li');
    const twice = checks.some((o) => o !== c && o.label === c.label); // the same name in two rooms
    li.append(el('b', '', twice ? c.label + ' · ' + c.room : c.label));
    li.append(el('small', '', [n.correct + ' correct', n.wrong && n.wrong + ' wrong', n.missing && n.missing + ' not found'].filter(Boolean).join(', ')));
    if (n.unknown) li.append(el('small', '', plural(n.unknown, 'tag') + ' not in inventory'));
    ul.append(li);
  }
}

// Give a file to the user: shared from a phone (Files, AirDrop, mail), downloaded on a computer.
// Returns false when they closed the share sheet without choosing.
async function deliver(text, name) {
  const file = new File([text], name, { type: 'text/csv' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e && e.name === 'AbortError') return false; } // any other failure: download it
  }
  const a = el('a'); a.href = URL.createObjectURL(file); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  status('Saved ' + name);
  return true;
}
// The check file: every bottle of the batch, as a record.
async function exportBatch() {
  const b = currentBatch();
  if (!b.checks.length) return;
  const now = Date.now();
  if (await deliver(toCsv(batchRows(b, pendingMoves())), fileName(now)) && currentBatch() === b) await setBatch({ ...b, exportedAt: now });
}

// ---- Export for SciShield ------------------------------------------------------------------------------------------
// Choose what to write for each group of bottles; the file has one row for each bottle to change, for SciShield's
// "Import & Edit Chemicals by Spreadsheet".
let up = null; // { rows, choices }
function openUpload() {
  const rows = batchRows(currentBatch(), pendingMoves());
  up = { rows, choices: uploadChoices(rows) };
  $('uploadPanel').querySelector('h2').textContent = 'Export for SciShield';
  $('closeUpload').textContent = 'Cancel';
  renderUpload();
  $('uploadPanel').classList.add('open');
}
const closeUpload = () => $('uploadPanel').classList.remove('open');
function renderUpload() {
  const { rows, choices } = up, root = $('uploadBody'), y = $('uploadPanel').scrollTop;
  root.textContent = '';
  const of = (kind) => rows.filter((r) => r.result === kind);
  const previews = []; // [element, row]: what each row would write, refreshed as choices change
  $('uploadGo').hidden = false; $('uploadWarn').hidden = false;
  const refresh = () => {
    const out = uploadRows(rows, choices);
    $('uploadGo').textContent = out.rows.length ? 'Export ' + plural(out.rows.length, 'row') : 'Nothing to export';
    $('uploadGo').disabled = !out.rows.length;
    const notes = [];
    if (out.noName) notes.push(plural(out.noName, 'bottle') + ' with no name or CAS left out.');
    if (out.noRoom.length) notes.push('Left out, room cannot be split into building and room number: ' + out.noRoom.join(', ') + '.');
    $('uploadWarn').textContent = notes.join(' ');
    $('uploadWarn').classList.toggle('warn', notes.length > 0);
    for (const [element, row] of previews) element.textContent = noteFor(row, choices) || 'Type a note above';
  };
  const tick = (row, detail, onchange = refresh) => {
    const box = el('input'); box.type = 'checkbox'; box.checked = choices.ticked.has(row);
    box.addEventListener('change', () => { if (box.checked) choices.ticked.add(row); else choices.ticked.delete(row); onchange(); });
    const label = el('label', 'utick'), text = el('span', '', row.name || row.cas || row.id);
    text.append(detail); label.append(box, text);
    return label;
  };
  const redraw = () => renderUpload();

  const wrong = of('wrong');
  if (wrong.length) {
    const card = el('div', 'ucard'), list = el('div', 'list');
    card.append(el('b', '', `Wrong place (${wrong.length})`), list);
    for (const row of wrong) {
      const moved = choices.ticked.has(row), other = row.room && row.checkedRoom && row.room !== row.checkedRoom;
      const detail = moved ? 'Move to ' + row.checkedPlace + (other ? ' (room changes from ' + row.room + ')' : '')
        : row.answer === 'back' ? 'You put it back: unchanged' : 'Unchanged';
      list.append(tick(row, el('small', '', detail + ' · ' + row.id), redraw));
    }
    root.append(card);
  }
  // Not found and Correct: choose an action for the group, then the bottles it applies to.
  const group = (kind, title, actions) => {
    const list = of(kind);
    if (!list.length) return;
    const card = el('div', 'ucard'), select = el('select');
    select.setAttribute('aria-label', title);
    for (const [value, label] of actions) { const o = el('option', '', label); o.value = value; select.append(o); }
    select.value = choices[kind];
    select.addEventListener('change', () => { choices[kind] = select.value; redraw(); });
    card.append(el('b', '', `${title} (${list.length})`), select);
    if (kind === 'missing' && choices.missing === 'custom') {
      const input = el('input'); input.type = 'text'; input.value = choices.custom; input.placeholder = 'Note to write, e.g. Borrowed';
      input.setAttribute('aria-label', 'Note to write'); input.autocomplete = 'off';
      input.addEventListener('input', () => { choices.custom = input.value; refresh(); });
      card.append(input);
    }
    if (choices[kind] !== 'leave') {
      const box = el('div', 'list');
      for (const row of list) { const preview = el('small', 'mono', ''); previews.push([preview, row]); box.append(tick(row, preview)); }
      card.append(box);
    }
    root.append(card);
  };
  group('missing', 'Not found', [['leave', 'Leave unchanged'], ['note', 'Write "Not found" note'], ['custom', 'Type a note']]);
  group('correct', 'Correct', [['leave', 'Leave unchanged'], ['date', 'Add checked date']]);
  const unknown = of('unknown').length;
  if (unknown) root.append(el('div', 'hint', plural(unknown, 'tag') + ' not in inventory ' + (unknown === 1 ? 'is' : 'are') + ' left out.'));
  refresh();
  $('uploadPanel').scrollTop = y;
}
async function exportUpload() {
  const out = uploadRows(up.rows, up.choices);
  if (!out.rows.length) return;
  const now = Date.now(), name = uploadName(now), b = currentBatch();
  if (!(await deliver(toUploadCsv(out.rows), name))) return;
  if (currentBatch() === b) await setBatch({ ...b, exportedAt: now });
  // What to do with the file, and the one way it can go wrong.
  const root = $('uploadBody'), moves = out.rows.filter((r) => r.kind === 'move').length;
  root.textContent = '';
  $('uploadGo').hidden = true; $('uploadWarn').hidden = true;
  $('uploadPanel').querySelector('h2').textContent = name;
  $('closeUpload').textContent = 'Close';
  const steps = el('div', 'ucard'), warn = el('div', 'ucard warn');
  steps.append(el('b', '', plural(out.rows.length, 'row') + ': ' + [moves && plural(moves, 'move'), out.rows.length - moves && plural(out.rows.length - moves, 'note')].filter(Boolean).join(', ')));
  const list = el('ol');
  for (const t of ['In SciShield, open your lab’s Chemical Containers page', 'Choose Import, then this file', 'Check the preview grid, then Finish']) list.append(el('li', '', t));
  steps.append(list);
  warn.append(el('b', '', 'Don’t open it in Excel'), el('small', '', 'Saving it there drops the zeros from Container IDs, and SciShield would add new containers instead of editing yours.'));
  root.append(steps, warn);
  const done = el('button', 'green', 'Done'); done.type = 'button'; done.addEventListener('click', closeUpload);
  root.append(done);
}
function newBatch() {
  if (!currentBatch().exportedAt && !confirm('This batch has not been exported. Start a new one and lose its check results?')) return;
  setBatch(emptyBatch());
  if ($('shelfPanel').classList.contains('open')) renderShelfResults(); // drop its "checked in this batch" marks
  closeBatch();
  status('New batch');
}

function openMoves() { renderMoves(); $('movesPanel').classList.add('open'); }
function renderMoves() {
  const root = $('moveGroups'); root.textContent = '';
  const list = pendingMoves();
  if (!list.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Nothing waiting.'; root.append(p); return; }
  for (const g of groupMoves(list)) {
    const card = document.createElement('section'); card.className = 'mg';
    const h = document.createElement('h3'); h.textContent = plural(g.moves.length, 'bottle') + ' to ' + g.label;
    const dl = document.createElement('dl');
    for (const [k, v] of placeFields(g.place, g.needsRoom)) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }
    const ids = document.createElement('textarea'); ids.readOnly = true; ids.value = idsText(g); ids.setAttribute('aria-label', 'Container IDs for ' + g.label);
    const names = document.createElement('div'); names.className = 'names'; names.textContent = g.moves.map((m) => m.name).join(', ');
    const row = document.createElement('div'); row.className = 'row';
    const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'green'; copy.textContent = 'Copy IDs';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(ids.value); status('IDs copied: paste into Bulk Edit'); }
      catch { ids.focus(); ids.select(); status('Copy blocked: the IDs are selected, copy them by hand'); }
    });
    const done = document.createElement('button'); done.type = 'button'; done.textContent = 'Saved in SciShield';
    done.addEventListener('click', async () => {
      if (!confirm('Take ' + plural(g.moves.length, 'move') + ' to ' + g.label + ' off this list? Only do this once they are saved in SciShield.')) return;
      await setMoves(pendingMoves().filter((m) => !g.moves.includes(m)));
      renderMoves();
    });
    row.append(copy, done);
    card.append(h, dl, ids, names, row);
    root.append(card);
  }
}

$('shelfStart').addEventListener('click', openShelfPicker);
$('shelfBtn').addEventListener('click', openShelfPicker);
$('closeShelf').addEventListener('click', closeShelfPicker);
$('shelfInput').addEventListener('input', renderShelfResults);
$('shelfInput').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const first = $('shelfResults').querySelector('button');
  if (first) first.click();
});
$('shelfFinish').addEventListener('click', finishShelf);
$('anotherShelf').addEventListener('click', () => { endShelf(); openShelfPicker(); });
$('shelfClose').addEventListener('click', endShelf);
document.querySelectorAll('.movesBtn').forEach((b) => b.addEventListener('click', openMoves));
$('closeMoves').addEventListener('click', () => $('movesPanel').classList.remove('open'));
document.querySelectorAll('.batchBtn').forEach((b) => b.addEventListener('click', openBatch));
$('closeBatch').addEventListener('click', closeBatch);
document.querySelectorAll('.exportBtn').forEach((b) => b.addEventListener('click', exportBatch));
$('uploadBtn').addEventListener('click', openUpload);
$('uploadGo').addEventListener('click', exportUpload);
$('closeUpload').addEventListener('click', closeUpload);
$('newBatch').addEventListener('click', newBatch);
Promise.all([kv('get', 'moves'), kv('get', 'batch')]).then(([m, b]) => {
  if (Array.isArray(m)) moves = m;
  if (b && Array.isArray(b.checks)) batch = b;
  showShelfButtons();
}).catch(() => {});

// ---- scan mode picker ---------------------------------------------------------
function showMode() {
  document.querySelectorAll('#modes button').forEach((b) => {
    b.classList.toggle('on', b.dataset.mode === mode);
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  });
  if (target) $('tgtInfo').textContent = targetInfo(target);
}
function setMode(m) {
  if (!MODES[m] || m === mode) return;
  mode = m;
  try { localStorage.setItem('scooba.mode', m); } catch {}
  showMode();
  status(MODES[m].hint);
  applyMode(); // starts or stops text readers to match the new mode
}
document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
showMode();

// ---- screen controls ----------------------------------------------------------
$('gear').addEventListener('click', () => $('panel').classList.add('open'));
$('closePanel').addEventListener('click', () => $('panel').classList.remove('open'));
$('more').addEventListener('click', () => showEarlier(!$('sheet').classList.contains('open')));
// Swipe up on the labels to see earlier reads, down to put them away.
let swipeFrom = null;
$('sheet').addEventListener('pointerdown', (e) => { swipeFrom = e.clientY; });
$('sheet').addEventListener('pointerup', (e) => {
  const moved = swipeFrom === null ? 0 : e.clientY - swipeFrom;
  swipeFrom = null;
  if (moved < -40 && detections.size > 1) showEarlier(true);
  else if (moved > 40 && !$('dets').scrollTop) showEarlier(false);
});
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
