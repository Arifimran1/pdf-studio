import * as pdfjs from './vendor/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const MAX_SIDE = 4096; // keeps canvases within mobile browser limits
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

let pdfPages = [];   // {blob, url, name}
let images = [];     // {blob, url, orig, name}
let pdfBusy = 0;     // id of the latest PDF render, so older ones stop

/* ---------- helpers ---------- */
let statusTimer;
function status(msg, keep) {
  const el = $('#status');
  clearTimeout(statusTimer);
  el.textContent = msg; el.hidden = !msg;
  if (msg && !keep) statusTimer = setTimeout(() => el.hidden = true, 4000);
}
function canvasOf(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function toBlob(canvas, type, q = 0.92) {
  return new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('Picture is too large for this browser')), type, q));
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function decode(blob) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = canvasOf(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}
function button(label, title, fn) {
  const b = document.createElement('button');
  b.textContent = label; b.title = title; b.setAttribute('aria-label', title); b.onclick = fn;
  return b;
}
function card(item, label, buttons) {
  const f = document.createElement('figure');
  const img = new Image(); img.src = item.url; img.alt = label;
  const cap = document.createElement('figcaption');
  const span = document.createElement('span'); span.textContent = label;
  cap.append(span, ...buttons); f.append(img, cap);
  return f;
}
function dropZone(el, input, fn) {
  input.onchange = () => { fn([...input.files]); input.value = ''; };
  el.ondragover = e => { e.preventDefault(); el.classList.add('over'); };
  el.ondragleave = () => el.classList.remove('over');
  el.ondrop = e => { e.preventDefault(); el.classList.remove('over'); fn([...e.dataTransfer.files]); };
}
// a file dropped outside a drop zone must not replace the page
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

/* ---------- tabs ---------- */
function showTab(id) {
  $$('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
  $$('main section').forEach(s => s.hidden = s.id !== id);
}
$$('nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

/* ---------- PDF -> images ---------- */
let pdfFile;
dropZone($('#pdfDrop'), $('#pdfInput'), files => {
  const f = files.find(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (!f) return status('That is not a PDF file.');
  pdfFile = f; renderPdf();
});
$('#format').onchange = $('#scale').onchange = () => pdfFile && renderPdf();

async function renderPdf() {
  const run = ++pdfBusy;
  pdfPages.forEach(p => URL.revokeObjectURL(p.url));
  pdfPages = []; $('#pages').replaceChildren();
  $('#zip').disabled = $('#toBuilder').disabled = true;
  status('Opening PDF…', true);
  let task;
  try {
    const type = $('#format').value, scale = +$('#scale').value;
    const base = pdfFile.name.replace(/\.pdf$/i, '');
    task = pdfjs.getDocument({
      data: await pdfFile.arrayBuffer(),
      cMapUrl: new URL('vendor/cmaps/', location.href).href, cMapPacked: true,
      standardFontDataUrl: new URL('vendor/standard_fonts/', location.href).href,
      wasmUrl: new URL('vendor/wasm/', location.href).href,
    });
    task.onPassword = (update, reason) => {
      const pw = prompt(reason === 2 ? 'Wrong password, try again:' : 'This PDF has a password:');
      if (pw === null) task.destroy(); else update(pw);
    };
    const doc = await task.promise;
    for (let n = 1; n <= doc.numPages; n++) {
      if (run !== pdfBusy) return;
      status(`Converting page ${n} of ${doc.numPages}…`, true);
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(scale, MAX_SIDE / Math.max(size.width, size.height)) });
      const canvas = canvasOf(Math.floor(vp.width), Math.floor(vp.height));
      await page.render({ canvas, viewport: vp }).promise;
      const blob = await toBlob(canvas, type);
      canvas.width = canvas.height = 0;
      page.cleanup();
      if (run !== pdfBusy) return;
      const item = { blob, url: URL.createObjectURL(blob), name: `${base}-page-${n}.${EXT[blob.type]}` };
      pdfPages.push(item);
      $('#pages').append(card(item, `Page ${n}`, [button('Download', `Download page ${n}`, () => download(item.blob, item.name))]));
    }
    status(`Done: ${doc.numPages} page(s).`);
    $('#zip').disabled = $('#toBuilder').disabled = false;
  } catch (err) {
    if (run === pdfBusy) status('Could not open this PDF. ' + (err.message || ''));
  } finally {
    task?.destroy();
  }
}
$('#zip').onclick = async () => {
  status('Making ZIP…', true);
  const zip = new JSZip();
  pdfPages.forEach(p => zip.file(p.name, p.blob));
  download(await zip.generateAsync({ type: 'blob' }), pdfFile.name.replace(/\.pdf$/i, '') + '-images.zip');
  status('ZIP downloaded.');
};
$('#toBuilder').onclick = () => {
  pdfPages.forEach(p => images.push({ blob: p.blob, orig: p.blob, url: URL.createObjectURL(p.blob), name: p.name }));
  renderImages(); showTab('i2p');
};

/* ---------- images -> PDF ---------- */
dropZone($('#imgDrop'), $('#imgInput'), async files => {
  let skipped = 0;
  for (const f of files) {
    try {
      if (!f.type.startsWith('image/')) throw 0;
      (await decode(f)).width = 0; // check the browser can read it
      images.push({ blob: f, orig: f, url: URL.createObjectURL(f), name: f.name });
      renderImages();
    } catch { skipped++; }
  }
  if (skipped) status(`${skipped} file(s) skipped: not an image this browser can open.`);
});

function move(from, to) {
  if (to < 0 || to >= images.length) return;
  images.splice(to, 0, images.splice(from, 1)[0]);
  renderImages();
}
let dragFrom = null;
function renderImages() {
  $('#images').replaceChildren(...images.map((item, i) => {
    const f = card(item, `${i + 1}`, [
      button('←', 'Move earlier', () => move(i, i - 1)),
      button('✎', 'Edit', () => openEditor(item)),
      button('✕', 'Remove', () => { URL.revokeObjectURL(item.url); images.splice(i, 1); renderImages(); }),
      button('→', 'Move later', () => move(i, i + 1)),
    ]);
    f.draggable = true;
    f.ondragstart = e => { dragFrom = i; e.dataTransfer.setData('text/plain', i); f.classList.add('dragging'); };
    f.ondragend = () => { dragFrom = null; f.classList.remove('dragging'); };
    f.ondragover = e => e.preventDefault();
    f.ondrop = e => { e.preventDefault(); if (dragFrom !== null) move(dragFrom, i); };
    return f;
  }));
  $('#makePdf').disabled = $('#clear').disabled = !images.length;
  $('#hint').hidden = !images.length;
  $('#count').textContent = images.length ? `(${images.length})` : '';
}
$('#clear').onclick = () => {
  if (!confirm('Remove all images?')) return;
  images.forEach(i => URL.revokeObjectURL(i.url)); images = []; renderImages();
};

$('#makePdf').onclick = async () => {
  $('#makePdf').disabled = true;
  try {
    const doc = await PDFLib.PDFDocument.create();
    const sizes = { a4: [595.28, 841.89], letter: [612, 792] };
    const size = $('#size').value, margin = +$('#margin').value;
    for (const [i, item] of images.entries()) {
      status(`Adding page ${i + 1} of ${images.length}…`, true);
      const canvas = await decode(item.blob);
      const png = item.blob.type === 'image/png';
      if (!png) { // JPEG has no transparency: put white behind
        const g = canvas.getContext('2d');
        g.globalCompositeOperation = 'destination-over';
        g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
      }
      const bytes = await (await toBlob(canvas, png ? 'image/png' : 'image/jpeg')).arrayBuffer();
      const img = png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      let pw, ph, w, h;
      if (size === 'fit') {
        w = img.width * 0.75; h = img.height * 0.75; // px -> pt
        pw = w + margin * 2; ph = h + margin * 2;
      } else {
        [pw, ph] = sizes[size];
        if (img.width > img.height) [pw, ph] = [ph, pw];
        const k = Math.min((pw - margin * 2) / img.width, (ph - margin * 2) / img.height);
        w = img.width * k; h = img.height * k;
      }
      doc.addPage([pw, ph]).drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
      canvas.width = canvas.height = 0;
    }
    download(new Blob([await doc.save()], { type: 'application/pdf' }), 'images.pdf');
    status('PDF downloaded.');
  } catch (err) {
    status('Could not create the PDF. ' + (err.message || ''));
  }
  $('#makePdf').disabled = !images.length;
};

/* ---------- editor ---------- */
const editor = $('#editor'), view = $('#view'), cropBox = $('#cropBox');
const vctx = view.getContext('2d', { willReadFrequently: true });
let current, work, history = [], tool = 'crop', sel = null, start = null, last = null, stroke = '#fff', frame = 0;

async function openEditor(item) {
  try { current = item; work = await decode(item.blob); }
  catch (err) { return status('Could not open this picture.'); }
  history = []; resetAdjust(); editor.showModal(); setTool('crop'); render();
}
function resetAdjust() { $('#bright').value = $('#contrast').value = 0; $('#gray').checked = false; }
function snapshot() {
  const c = canvasOf(work.width, work.height);
  c.getContext('2d').drawImage(work, 0, 0);
  history.push(c);
  if (history.length > 10) history.shift();
}
// brightness / contrast / grayscale done by hand: canvas filters are missing in some Safari versions
function adjust(ctx, w, h) {
  const b = +$('#bright').value, c = +$('#contrast').value, gray = $('#gray').checked;
  if (!b && !c && !gray) return;
  const k = (100 + c) / 100, lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = (i - 128) * (c > 0 ? k * k : k) + 128 + b * 1.28;
  const data = ctx.getImageData(0, 0, w, h), d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    if (gray) d[i] = d[i + 1] = d[i + 2] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = lut[d[i]]; d[i + 1] = lut[d[i + 1]]; d[i + 2] = lut[d[i + 2]];
  }
  ctx.putImageData(data, 0, 0);
}
function render() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    const k = Math.min(1, 1400 / Math.max(work.width, work.height));
    view.width = Math.max(1, Math.round(work.width * k));
    view.height = Math.max(1, Math.round(work.height * k));
    vctx.drawImage(work, 0, 0, view.width, view.height);
    adjust(vctx, view.width, view.height);
  });
}
function clearSel() { sel = null; cropBox.hidden = true; $('#doCrop').disabled = true; }
function setTool(t) {
  tool = t; clearSel();
  $$('#toolRow [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
  $$('.opts').forEach(o => o.hidden = !o.dataset.for.split(' ').includes(t));
  if (t === 'erase') $('#color').value = '#ffffff';
  if (t === 'pen') $('#color').value = '#d62828';
  $('#matchWrap').hidden = t !== 'erase';
}
$$('#toolRow [data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
$('#color').oninput = () => $('#match').checked = false;

function point(e) { // pointer position in full-size picture pixels
  const r = view.getBoundingClientRect();
  const clamp = v => Math.min(1, Math.max(0, v));
  return { x: clamp((e.clientX - r.left) / r.width) * work.width, y: clamp((e.clientY - r.top) / r.height) * work.height };
}
function paint(a, b) {
  const g = work.getContext('2d');
  const shown = view.getBoundingClientRect().width;
  g.lineWidth = Math.max(1, +$('#brush').value * (tool === 'pen' ? 0.3 : 1) * work.width / shown);
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = stroke;
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x + 0.01, b.y); g.stroke();
  render();
}
view.onpointerdown = e => {
  if (tool === 'adjust' || !e.isPrimary) return;
  view.setPointerCapture(e.pointerId);
  start = last = point(e);
  if (tool === 'crop') { clearSel(); return; }
  snapshot();
  stroke = $('#color').value;
  if (tool === 'erase' && $('#match').checked) {
    const px = work.getContext('2d').getImageData(Math.min(work.width - 1, start.x | 0), Math.min(work.height - 1, start.y | 0), 1, 1).data;
    stroke = `rgb(${px[0]},${px[1]},${px[2]})`;
  }
  paint(start, start);
};
view.onpointermove = e => {
  if (!start || !e.isPrimary) return;
  const p = point(e);
  if (tool === 'crop') {
    sel = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
    Object.assign(cropBox.style, {
      left: sel.x / work.width * 100 + '%', top: sel.y / work.height * 100 + '%',
      width: sel.w / work.width * 100 + '%', height: sel.h / work.height * 100 + '%',
    });
    cropBox.hidden = false;
    $('#doCrop').disabled = sel.w < 8 || sel.h < 8;
  } else { paint(last, p); last = p; }
};
view.onpointerup = view.onpointercancel = () => start = null;

function transform(w, h, draw) {
  snapshot();
  const c = canvasOf(w, h);
  draw(c.getContext('2d'));
  work = c; clearSel(); render();
}
$('#doCrop').onclick = () => {
  const x = Math.round(sel.x), y = Math.round(sel.y), w = Math.round(sel.w), h = Math.round(sel.h);
  transform(w, h, g => g.drawImage(work, x, y, w, h, 0, 0, w, h));
};
$('#rotate').onclick = () => transform(work.height, work.width, g => { g.translate(work.height, 0); g.rotate(Math.PI / 2); g.drawImage(work, 0, 0); });
$('#flip').onclick = () => transform(work.width, work.height, g => { g.translate(work.width, 0); g.scale(-1, 1); g.drawImage(work, 0, 0); });
$('#bright').oninput = $('#contrast').oninput = $('#gray').onchange = render;
$('#edUndo').onclick = () => { if (history.length) { work = history.pop(); clearSel(); render(); } };
$('#edReset').onclick = async () => { snapshot(); work = await decode(current.orig); resetAdjust(); clearSel(); render(); };
$('#edCancel').onclick = () => editor.close();
$('#edApply').onclick = async () => {
  $('#edApply').disabled = true;
  try {
    adjust(work.getContext('2d'), work.width, work.height);
    resetAdjust();
    const type = current.orig.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const blob = await toBlob(work, type);
    URL.revokeObjectURL(current.url);
    current.blob = blob; current.url = URL.createObjectURL(blob);
    renderImages(); editor.close();
  } catch (err) { status(err.message); }
  $('#edApply').disabled = false;
};
