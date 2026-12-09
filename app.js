/* Eilu Metziot – tapar palabras sobre el daf y descargar en PDF */
(() => {
'use strict';

const AMUDIM = ['24b','25a','25b','26a','26b','27a','27b','28a','28b','29a','29b','30a','30b','31a','31b','32a','32b','33a','33b'];
const HEB = {24:'כד',25:'כה',26:'כו',27:'כז',28:'כח',29:'כט',30:'ל',31:'לא',32:'לב',33:'לג'};
const label = a => HEB[parseInt(a, 10)] + (a.endsWith('a') ? '.' : ':');
// Imágenes: escaneo Romm-Vilna (Sefaria), recortado, ampliado x1.5 y llevado a blanco puro / negro.
const DIM = {'24b':[1845,2796],'25a':[1877,2985],'25b':[1835,2922],'26a':[1805,2636],'26b':[1832,2738],'27a':[1820,2697],
  '27b':[1821,2639],'28a':[1835,2613],'28b':[1833,2642],'29a':[1827,2901],'29b':[1848,2733],'30a':[1839,2945],'30b':[1847,2553],
  '31a':[1820,2613],'31b':[1824,2856],'32a':[1820,2690],'32b':[1833,2600],'33a':[1853,3117],'33b':[1859,2657]};
const src = a => `img/vilna/${a}.png`;

const $ = s => document.querySelector(s);
function toast(msg, ms = 2400, action) {
  const t = $('#toast'); t.textContent = msg;
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-btn'; b.textContent = action.label;
    b.onclick = () => { t.hidden = true; action.run(); }; t.append(b);
  }
  t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms);
}

// ---------------------------------------------------------------- estado (se guarda en el dispositivo)
const KEY = 'eiluMetziot.v3';
let S;
try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
if (!S || !S.boxes) S = { amud: '24b', boxes: {} };
if (!AMUDIM.includes(S.amud)) S.amud = '24b';
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('No se pudo guardar'); } };
const boxes = (a = S.amud) => (S.boxes[a] = S.boxes[a] || []);
const undoStack = [];
const pushUndo = () => { undoStack.push({ a: S.amud, list: JSON.stringify(boxes()) }); if (undoStack.length > 100) undoStack.shift(); };

// ---------------------------------------------------------------- dibujar la página
function render() {
  const a = S.amud, [W, H] = DIM[a];
  $('#imgClip').style.aspectRatio = `${W} / ${H}`;
  const img = $('#dafImg');
  if (img.dataset.a !== a) { img.dataset.a = a; img.src = src(a); }
  drawBoxes();
  const i = AMUDIM.indexOf(a), prev = AMUDIM[i - 1], next = AMUDIM[i + 1];
  $('#amudSel').value = a;
  $('#prevBtn').disabled = $('#prevBtn2').disabled = !prev;
  $('#nextBtn').disabled = $('#nextBtn2').disabled = !next;
  $('#prevBtn2 span').innerHTML = prev ? `<small>Anterior</small>${label(prev)}` : '';
  $('#nextBtn2 span').innerHTML = next ? `<small>Siguiente</small>${label(next)}` : '';
  // precargar el siguiente para que cambiar de amud sea instantáneo
  if (next) { const p = new Image(); p.src = src(next); }
  renderSugg();
}
function drawBoxes(flashLast = false) {
  const ov = $('#overlay'), [W, H] = DIM[S.amud];
  ov.querySelectorAll('.box:not(.temp)').forEach(b => b.remove());
  boxes().forEach((b, k) => {
    const d = document.createElement('div');
    d.className = 'box' + (flashLast && k === boxes().length - 1 ? ' flash' : '');
    d.dataset.k = k;
    Object.assign(d.style, { left: b.x / W * 100 + '%', top: b.y / H * 100 + '%', width: b.w / W * 100 + '%', height: b.h / H * 100 + '%' });
    ov.append(d);
  });
  $('#undoBtn').disabled = !undoStack.length;
}
function goAmud(a) {
  if (!AMUDIM.includes(a)) return;
  S.amud = a; save(); render();
  window.scrollTo({ top: 0 });
}

// ---------------------------------------------------------------- detectar la palabra tocada
let lum = null;
async function loadImg(a) { const img = new Image(); img.src = src(a); await img.decode(); return img; }
async function getLum() {
  const a = S.amud;
  if (lum && lum.a === a) return lum;
  const img = await loadImg(a);
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  const L = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = d[i];
  return (lum = { a, L, W: c.width, H: c.height });
}
const DET = { gapF: 0.42, colExt: 0.3 }; // ajustados probando cientos de toques sobre las páginas
/** Rectángulo {x,y,w,h} (px de la imagen) de la palabra en (px,py), o null. */
function detectWord(px, py) {
  const { L, W, H } = lum;
  const k = W / 1028; // las medidas se pensaron para 1028 px de ancho
  const ink = (x, y) => x >= 0 && y >= 0 && x < W && y < H && L[y * W + x] < 140;
  // 1) la tinta más cercana al toque
  let fx = -1, fy = -1;
  const R = Math.round(9 * k);
  search: for (let r = 0; r <= R; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
      if ((Math.abs(dx) === r || Math.abs(dy) === r) && ink(px + dx, py + dy)) { fx = px + dx; fy = py + dy; break search; }
  if (fx < 0) return null;
  // 2) el renglón: proyección horizontal alrededor del toque
  const win = Math.round(40 * k);
  const rowInk = y => { let n = 0; for (let x = fx - win; x <= fx + win; x++) if (ink(x, y)) n++; return n; };
  let peak = 0; for (let y = fy - Math.round(6 * k); y <= fy + Math.round(6 * k); y++) peak = Math.max(peak, rowInk(y));
  // núcleo del renglón (sin las puntas de ל/ק, que se agregan después): así no se pegan dos renglones juntos de Rashi
  const thr = Math.max(1, peak * 0.22), lim = Math.round(30 * k);
  let top = fy, bot = fy;
  while (top > fy - lim && rowInk(top - 1) > thr) top--;
  while (bot < fy + lim && rowInk(bot + 1) > thr) bot++;
  const bandH = bot - top + 1;
  if (bandH < 4 * k) return null;
  // 3) la palabra: varias columnas vacías seguidas = espacio entre palabras.
  //    Se mira un poco por encima y por debajo del núcleo para no partir letras como ל o ק.
  const P = DET;
  const yA = top - Math.round(bandH * P.colExt), yB = bot + Math.round(bandH * P.colExt);
  const colInk = x => { for (let y = yA; y <= yB; y++) if (ink(x, y)) return true; return false; };
  const gap = Math.min(Math.max(Math.round(bandH * P.gapF), Math.round(3 * k)), Math.round(16 * k));
  const maxW = bandH * 16;
  let left = fx, right = fx, run = 0;
  for (let x = fx + 1; x < W && x - fx < maxW; x++) { if (colInk(x)) { right = x; run = 0; } else if (++run >= gap) break; }
  run = 0;
  for (let x = fx - 1; x >= 0 && fx - x < maxW; x--) { if (colInk(x)) { left = x; run = 0; } else if (++run >= gap) break; }
  // 4) incluir trazos que suben o bajan (ל, ק, ך...) dentro de esas columnas
  const rowHas = y => { for (let x = left; x <= right; x++) if (ink(x, y)) return true; return false; };
  const ext = Math.round(Math.max(bandH * 0.65, 14 * k)); // mínimo fijo: si se tocó una marca chica (ˣ, ״) igual cubre la letra entera
  for (let i = 1; i <= ext && rowHas(top - 1); i++) top--;
  for (let i = 1; i <= ext && rowHas(bot + 1); i++) bot++;
  const pad = Math.round(2 * k);
  return { x: left - pad, y: top - pad, w: right - left + 1 + 2 * pad, h: bot - top + 1 + 2 * pad };
}

// ---------------------------------------------------------------- tocar / arrastrar
const ov = $('#overlay');
function imgPoint(e) {
  const r = ov.getBoundingClientRect(), [W, H] = DIM[S.amud];
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H, sx: e.clientX, sy: e.clientY };
}
let ptr = null;
ov.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  ptr = { p0: imgPoint(e), id: e.pointerId, drag: false, onBox: e.target.closest('.box:not(.temp)') };
  getLum(); // precargar para que el toque responda rápido
});
ov.addEventListener('pointermove', e => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const p = imgPoint(e);
  if (!ptr.drag && Math.hypot(p.sx - ptr.p0.sx, p.sy - ptr.p0.sy) > 7) {
    ptr.drag = true;
    ov.setPointerCapture(e.pointerId); ov.classList.add('drawing');
    ptr.temp = document.createElement('div'); ptr.temp.className = 'box temp'; ov.append(ptr.temp);
  }
  if (ptr.drag) {
    const [W, H] = DIM[S.amud];
    const x = Math.min(p.x, ptr.p0.x), y = Math.min(p.y, ptr.p0.y), w = Math.abs(p.x - ptr.p0.x), h = Math.abs(p.y - ptr.p0.y);
    ptr.rect = { x, y, w, h };
    Object.assign(ptr.temp.style, { left: x / W * 100 + '%', top: y / H * 100 + '%', width: w / W * 100 + '%', height: h / H * 100 + '%' });
  }
});
ov.addEventListener('pointercancel', () => { if (ptr && ptr.temp) ptr.temp.remove(); ptr = null; ov.classList.remove('drawing'); });
ov.addEventListener('pointerup', async e => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const P = ptr; ptr = null; ov.classList.remove('drawing');
  if (P.drag) {
    P.temp.remove();
    const r = P.rect;
    if (r && r.w > 6 && r.h > 6) { pushUndo(); boxes().push(roundBox(r)); save(); drawBoxes(true); }
    return;
  }
  if (P.onBox) { pushUndo(); boxes().splice(+P.onBox.dataset.k, 1); save(); drawBoxes(); return; } // destapar
  await getLum();
  const r = detectWord(Math.round(P.p0.x), Math.round(P.p0.y));
  if (!r) return toast('Ahí no hay una palabra. Podés arrastrar para tapar un área.');
  pushUndo(); boxes().push(roundBox(r)); save(); drawBoxes(true);
});
const roundBox = r => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) });

// ---------------------------------------------------------------- PDF (sin pérdida: gris 8 bits comprimido)
async function deflate(bytes) {
  const cs = new CompressionStream('deflate');
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function pageImage(a) {
  const img = await loadImg(a);
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  x.fillStyle = '#fff';
  boxes(a).forEach(b => x.fillRect(b.x, b.y, b.w, b.h)); // tapado blanco puro, igual que la hoja
  if ('CompressionStream' in window) {
    const d = x.getImageData(0, 0, W, H).data;
    const g = new Uint8Array(W * H);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = d[i];
    return { bytes: await deflate(g), w: W, h: H, filter: 'FlateDecode', cs: 'DeviceGray' };
  }
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.92)); // navegadores viejos
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: W, h: H, filter: 'DCTDecode', cs: 'DeviceRGB' };
}
/** PDF mínimo: una hoja A4 por imagen, ocupando toda la hoja. */
function buildPdf(imgs) {
  const enc = new TextEncoder();
  const chunks = []; let len = 0; const offs = [];
  const push = s => { const b = typeof s === 'string' ? enc.encode(s) : s; chunks.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${imgs.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${imgs.length} >>`));
  const PW = 595.28, PH = 841.89, M = 10; // margen mínimo (≈3,5 mm) para que la impresora no corte
  imgs.forEach((im, i) => {
    const P = 3 + 3 * i, C = P + 1, I = P + 2;
    const s = Math.min((PW - 2 * M) / im.w, (PH - 2 * M) / im.h);
    const w = im.w * s, h = im.h * s, x = (PW - w) / 2, y = (PH - h) / 2;
    obj(P, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im${i} ${I} 0 R >> >> /Contents ${C} 0 R >>`));
    const cs = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im${i} Do Q`;
    obj(C, () => push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(I, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.cs} /BitsPerComponent 8 /Interpolate true /Filter /${im.filter} /Length ${im.bytes.length} >>\nstream\n`);
      push(im.bytes); push('\nendstream');
    });
  });
  const total = 3 + 3 * imgs.length, xref = len;
  let t = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let k = 1; k < total; k++) t += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
  push(t + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
// Dentro de claude.ai la página corre en un marco protegido: las descargas pasan por la capacidad "downloads".
const IN_CLAUDE = !!(window.claude && typeof window.claude.use === 'function');
let dlApi = null;
if (IN_CLAUDE) window.claude.use('downloads').then(d => { dlApi = d; }).catch(() => {});
async function saveFile(blob, name) {
  window.__lastPdf = blob; // para pruebas
  if (IN_CLAUDE) {
    const d = dlApi || await window.claude.use('downloads');
    if (!d) throw { code: 'unavailable' };
    await d.save({ filename: name, data: blob });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
/** ZIP sin compresión (los PDF ya vienen comprimidos): para bajar los 19 archivos de una vez. */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function buildZip(files) { // files: [{name, bytes}]
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const u16 = v => [v & 255, (v >>> 8) & 255], u32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.bytes), sz = f.bytes.length;
    const head = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0)];
    parts.push(new Uint8Array(head), nm, f.bytes);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
    off += head.length + nm.length + sz;
  }
  const cSize = central.reduce((s, p) => s + p.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cSize), ...u32(off), ...u16(0)]);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
const pageName = a => `Bava Metzia ${a}.pdf`; // sin ":" ni "." hebreos, que Windows no acepta en nombres
/** mode: 'all' = un PDF con todo · 'one' = solo la página actual · 'each' = un PDF por amud */
async function downloadPdf(mode) {
  const list = mode === 'one' ? [S.amud] : AMUDIM;
  $('#busy').hidden = false;
  try {
    const imgs = [], singles = [];
    for (let i = 0; i < list.length; i++) {
      $('#busyText').textContent = list.length > 1 ? `Armando el PDF… página ${i + 1} de ${list.length}` : 'Armando el PDF…';
      const im = await pageImage(list[i]);
      if (mode === 'each') singles.push({ name: pageName(list[i]), blob: buildPdf([im]) });
      else imgs.push(im);
    }
    $('#busy').hidden = true;
    if (mode === 'all') await saveFile(buildPdf(imgs), 'Bava Metzia - Eilu Metziot (completo).pdf');
    if (mode === 'one') await saveFile(buildPdf(imgs), pageName(S.amud));
    if (mode === 'each') {
      if (IN_CLAUDE) { // un solo archivo .zip con los 19 PDF: una sola confirmación
        const files = [];
        for (const s of singles) files.push({ name: s.name, bytes: new Uint8Array(await s.blob.arrayBuffer()) });
        await saveFile(buildZip(files), 'Bava Metzia - Eilu Metziot (por pagina).zip');
      } else {
        for (const s of singles) { await saveFile(s.blob, s.name); await new Promise(r => setTimeout(r, 350)); }
        toast('Listo: 19 archivos. Si el navegador pregunta, permití "descargar varios archivos".', 5000);
      }
    }
  } catch (err) {
    const code = err && err.code;
    if (code === 'declined') return;
    console.error(err);
    toast(code === 'host_unavailable' ? 'Esta app no puede guardar archivos: abrí la página en un navegador o en la computadora.'
      : code === 'rate_limited' ? 'Ya hay una descarga esperando confirmación.'
      : 'No se pudo descargar el PDF', 5000);
  } finally { $('#busy').hidden = true; }
}

// menú del botón PDF
const dlMenu = $('#dlMenu');
function toggleMenu(open = dlMenu.hidden) {
  dlMenu.hidden = !open;
  $('#pdfBtn').setAttribute('aria-expanded', String(open));
  if (open) $('#dlOneLabel').innerHTML = `El amud <bdi dir="rtl">${label(S.amud)}</bdi> que estás viendo`;
  if (open && IN_CLAUDE) $('#dlEachLabel').textContent = 'Un .zip con un PDF por amud (19 archivos)';
}
$('#pdfBtn').onclick = e => { e.stopPropagation(); toggleMenu(); };
dlMenu.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => { toggleMenu(false); downloadPdf(b.dataset.dl); });
document.addEventListener('click', e => { if (!dlMenu.hidden && !e.target.closest('.dl')) toggleMenu(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !dlMenu.hidden) toggleMenu(false); });

// ---------------------------------------------------------------- botones
$('#amudSel').innerHTML = AMUDIM.map(a => `<option value="${a}">${label(a)}</option>`).join('');
$('#amudSel').onchange = e => goAmud(e.target.value);
const step = d => goAmud(AMUDIM[AMUDIM.indexOf(S.amud) + d]);
$('#prevBtn').onclick = $('#prevBtn2').onclick = () => step(-1);
$('#nextBtn').onclick = $('#nextBtn2').onclick = () => step(1);
function undo() {
  const u = undoStack.pop(); if (!u) return;
  S.boxes[u.a] = JSON.parse(u.list); save();
  if (u.a !== S.amud) goAmud(u.a); else drawBoxes();
}
$('#undoBtn').onclick = undo;
$('#clearBtn').onclick = () => {
  if (!boxes().length) return toast('Esta página no tiene nada tapado');
  const n = boxes().length;
  pushUndo(); S.boxes[S.amud] = []; save(); drawBoxes();
  toast(n === 1 ? 'Se destapó 1 palabra.' : `Se destaparon ${n} palabras.`, 6000, { label: 'Deshacer', run: undo });
};
document.addEventListener('keydown', e => {
  if (e.target.closest('input, select, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if (e.key === 'PageDown') step(1);
  else if (e.key === 'PageUp') step(-1);
});

// ---------------------------------------------------------------- sugerencias de palabras para tapar
const SUGG = window.SUGG || {};
const TYPE_LABEL = { 'conclusión': 'Conclusión', 'razón': 'Razón', 'lógica': 'Lógica', 'contenido': 'Contenido' };
S.done = S.done || {}; // palabras sugeridas que el maestro ya marcó como tapadas: { '25a': [0, 3, ...] }
function renderSugg() {
  const panel = $('#sugg'); if (!panel || panel.hidden) return;
  const list = SUGG[S.amud] || [], done = new Set(S.done[S.amud] || []);
  $('#suggSub').innerHTML = `Amud <bdi dir="rtl">${label(S.amud)}</bdi> · ${done.size} de ${list.length} tapadas`;
  const ol = $('#suggList'); ol.innerHTML = '';
  if (!list.length) { ol.innerHTML = '<li class="s-empty">No hay sugerencias para este amud.</li>'; return; }
  list.forEach((s, k) => {
    const li = document.createElement('li'); if (done.has(k)) li.className = 'done';
    const ctx = document.createElement('div'); ctx.className = 's-ctx';
    const mk = document.createElement('mark'); mk.textContent = s.w;
    ctx.append(document.createTextNode(s.b ? s.b + ' ' : ''), mk, document.createTextNode(s.a ? ' ' + s.a : ''));
    const meta = document.createElement('span'); meta.className = 's-meta';
    const tag = document.createElement('span'); tag.className = 'tag t-' + s.t; tag.textContent = TYPE_LABEL[s.t] || s.t;
    meta.append(tag); ctx.append(meta);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 's-check'; btn.textContent = '✓';
    btn.title = 'Marcar como tapada'; btn.setAttribute('aria-pressed', String(done.has(k)));
    btn.onclick = () => {
      const d = new Set(S.done[S.amud] || []); d.has(k) ? d.delete(k) : d.add(k);
      S.done[S.amud] = [...d]; save(); renderSugg();
    };
    li.append(ctx, btn); ol.append(li);
  });
}
function toggleSugg(open = $('#sugg').hidden) {
  $('#sugg').hidden = !open;
  $('#suggBtn').setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('sugg-open', open);
  S.suggOpen = open; save();
  renderSugg();
}
if ($('#suggBtn') && $('#sugg')) { // una copia vieja del HTML en caché puede no tener el panel
  $('#suggBtn').onclick = () => toggleSugg();
  $('#suggClose').onclick = () => toggleSugg(false);
  if (S.suggOpen) toggleSugg(true);
}

render();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
