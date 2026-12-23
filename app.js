/* Eilu Metziot – tapar palabras sobre el daf, numerarlas, banco de palabras y PDF */
(() => {
'use strict';

const AMUDIM = ['24b','25a','25b','26a','26b','27a','27b','28a','28b','29a','29b','30a','30b','31a','31b','32a','32b','33a','33b'];
const HEB = {24:'כד',25:'כה',26:'כו',27:'כז',28:'כח',29:'כט',30:'ל',31:'לא',32:'לב',33:'לג'};
const label = a => HEB[parseInt(a, 10)] + (a.endsWith('a') ? '.' : ':');
// Páginas: Jabrutouch (edición Vilna compuesta), con el texto de cada palabra en img/jt/<amud>.json
const DIM = {'24b':[1983,2641],'25a':[1983,2599],'25b':[1985,2759],'26a':[1983,2605],'26b':[1985,2611],'27a':[1983,2659],'27b':[1983,2653],'28a':[1983,2543],'28b':[1985,2451],'29a':[1983,2715],'29b':[1983,2653],'30a':[1983,2843],'30b':[1985,2535],'31a':[1983,2535],'31b':[1983,2789],'32a':[1983,2535],'32b':[1983,2567],'33a':[1983,2761],'33b':[1983,2733]};
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const NIK = /[֑-ֽֿ-ׇ]/g;
const norm = s => (s || '').replace(NIK, '').replace(/[^א-ת]/g, '');

function toast(msg, ms = 2600, action) {
  const t = $('#toast'); t.textContent = msg;
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-btn'; b.textContent = action.label;
    b.onclick = () => { t.hidden = true; action.run(); }; t.append(b);
  }
  t.hidden = true; void t.offsetWidth; t.hidden = false; // reinicia la animación
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms);
}
function busy(text) { $('#busyText').textContent = text || 'Trabajando…'; $('#busy').hidden = !text; }

// ---------------------------------------------------------------- estado (se guarda en el dispositivo)
const KEY = 'eiluMetziot.v3';
let S;
try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
S = Object.assign({ amud: '24b', boxes: {}, cboxes: {}, done: {}, theme: 'auto', numbers: true, bank: true, tool: 'word' }, S || {});
const STYLE0 = { kind: 'fill', tone: 12, edge: false, gap: 4, lw: 100, round: 25, num: 100, pos: 'c', fmt: '1' };
if (S.styleV !== 2) { S.style = {}; S.styleV = 2; } // el gris suave pasa a ser el estilo de entrada
S.style = Object.assign({}, STYLE0, S.style);
if (S.pages !== 'jt1') { S.boxes = {}; S.pages = 'jt1'; } // páginas nuevas: los recuadros viejos no coinciden
if (!AMUDIM.includes(S.amud)) S.amud = '24b';
S.cboxes = S.cboxes || {};
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('No se pudo guardar'); } };

// ---------------------------------------------------------------- páginas propias (IndexedDB)
const CUSTOM = {}; // amud -> { url, w, h, words, name }
const idb = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('eilu-metziot', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pages', { keyPath: 'a' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => {
    const t = db.transaction('pages', mode), st = t.objectStore('pages'); const out = fn(st);
    t.oncomplete = () => res(out && out.result); t.onerror = () => rej(t.error); }); };
  return { all: () => tx('readonly', st => st.getAll()), put: v => tx('readwrite', st => st.put(v)), del: a => tx('readwrite', st => st.delete(a)) };
})();
function setCustom(rec) {
  if (CUSTOM[rec.a]) URL.revokeObjectURL(CUSTOM[rec.a].url);
  CUSTOM[rec.a] = { url: URL.createObjectURL(rec.blob), w: rec.w, h: rec.h, words: rec.words || [], name: rec.name || '' };
}
const isCustom = (a = S.amud) => !!CUSTOM[a];
const dim = (a = S.amud) => CUSTOM[a] ? [CUSTOM[a].w, CUSTOM[a].h] : DIM[a];
const srcOf = (a = S.amud) => CUSTOM[a] ? CUSTOM[a].url : `img/jt/${a}.png`;
// palabras de cada página (texto + posición), para tapar exacto y encontrar las sugeridas
const WORDS = {};
async function loadWords(a = S.amud) {
  if (CUSTOM[a]) return CUSTOM[a].words;
  if (!WORDS[a]) { try { WORDS[a] = (await (await fetch(`img/jt/${a}.json`)).json()).map(([x, y, w, h, t]) => ({ x, y, w, h, t: t.replace(/\x10/g, 'נ') })); } catch (e) { WORDS[a] = []; } }
  return WORDS[a];
}
const pageWords = (a = S.amud) => CUSTOM[a] ? CUSTOM[a].words : (WORDS[a] || []);
const store = (a = S.amud) => isCustom(a) ? S.cboxes : S.boxes;
const boxes = (a = S.amud) => (store(a)[a] = store(a)[a] || []);

// ---------------------------------------------------------------- deshacer
const undoStack = [];
const pushUndo = (a = S.amud) => { undoStack.push({ a, c: isCustom(a), list: JSON.stringify(boxes(a)) }); if (undoStack.length > 150) undoStack.shift(); updateUndo(); };
function undo() {
  const u = undoStack.pop(); if (!u) return;
  (u.c ? S.cboxes : S.boxes)[u.a] = JSON.parse(u.list); save(); sel = -1;
  if (u.a !== S.amud) goAmud(u.a); else { drawBoxes(); renderBank(); updateSuggBtn(); }
  updateUndo();
}
const updateUndo = () => { $('#undoBtn').disabled = !undoStack.length; $('#undoAllBtn').disabled = !boxes().length; };

// ---------------------------------------------------------------- tema
const mq = matchMedia('(prefers-color-scheme: dark)');
/** Mueve la burbuja del segmentado al botón elegido (la transición elástica la hace el CSS). */
function moveBubble(seg, instant) {
  const on = seg && seg.querySelector('button.on'), bub = seg && seg.querySelector('.bubble');
  if (!on || !bub || !on.offsetWidth) return;
  if (instant) bub.style.transition = 'none';
  bub.style.width = on.offsetWidth + 'px'; bub.style.transform = `translateX(${on.offsetLeft}px)`;
  if (instant) { void bub.offsetWidth; bub.style.transition = ''; }
}
function setTool(t, instant) {
  S.tool = t; save();
  $$('#toolSeg button').forEach(b => { const on = b.dataset.tool === t; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  document.body.classList.toggle('tool-area', t === 'area');
  moveBubble($('#toolSeg'), instant);
}
function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'auto' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $$('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.theme === S.theme));
  moveBubble($('#themeSeg'));
}
mq.addEventListener('change', applyTheme);

// ---------------------------------------------------------------- dibujar la página
let sel = -1; // índice del recuadro elegido
function render(dir = 0) {
  const a = S.amud, [W, H] = dim(a);
  $('#imgClip').style.aspectRatio = `${W} / ${H}`;
  const img = $('#dafImg'), src = srcOf(a);
  if (img.dataset.src !== src) { img.dataset.src = src; img.src = src; }
  sel = -1; drawBoxes(); renderBank();
  const i = AMUDIM.indexOf(a);
  $('#amudSel').value = a;
  updateSuggBtn(); updateUndo(); loadWords(a);
  refit(a).then(ch => { if (ch && a === S.amud) { drawBoxes(); renderBank(); } }).catch(() => {});
  [AMUDIM[i + 1], AMUDIM[i - 1]].forEach(n => { if (n) { const p = new Image(); p.src = srcOf(n); } }); // precargar vecinas
  // libro hebreo: la hoja siguiente entra desde la izquierda
  if (dir) pageEls().forEach(el => el.animate([{ transform: `translateX(${-dir * 60}px) scale(.985)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 380, easing: 'cubic-bezier(.3,1.18,.5,1)' }));
  if (!$('#suggSheet').hidden) renderSugg();
}
const pageEls = () => [$('#sheet'), $('#bank')].filter(el => !el.hidden);
// el recuadro b es lo que se borra; el marco se dibuja encima según el estilo elegido (igual en pantalla, vista previa y PDF)
function hebNum(n) { let t = ''; for (; n >= 100; n -= 100) t += 'ק'; if (n === 15 || n === 16) return t + (n === 15 ? 'טו' : 'טז'); return t + ' יכלמנסעפצ'[Math.floor(n / 10)].trim() + ' אבגדהוזחט'[n % 10].trim(); }
const numText = k => S.style.fmt === 'א' ? hebNum(k + 1) : S.style.fmt === '(1)' ? `(${k + 1})` : String(k + 1);
/** El marco llena el lugar libre alrededor de lo borrado y deja siempre el mismo margen con las letras vecinas.
    b.r = blanco disponible [izquierda, derecha, arriba, abajo]. Hacia arriba y abajo llega hasta la mitad del interlineado, así todos quedan parejos. */
const VCAP = .24;
const isGray = kind => kind === 'fill' || kind === 'write';
function reach(b, kind) {
  const g = S.style.gap, r = b.r && b.r.length === 4 ? b.r : [g * 1.6, g * 1.6, g, g], v = b.h * VCAP + STYLE0.gap - g;
  const ext = (room, cap, m = g) => Math.max(-8, Math.min(cap, room - m)), s = g * 1.6; // a los costados, como un espacio entre palabras
  // adentro ya está en blanco: si la vecina está pegada, el marco se achica
  // sobre el gris sin borde las puntas de las letras vecinas no molestan: todos llevan exactamente el mismo alto
  const even = kind === 'write' || kind === 'fill' && !S.style.edge;
  return { x0: b.x - ext(r[0], 99, s), x1: b.x + b.w + ext(r[1], 99, s), y0: b.y - (even ? v : ext(r[2], v)),
    y1: b.y + b.h + (kind === 'write' ? 1 : kind === 'line' ? Math.min(0, ext(r[3], 0)) : even ? v : ext(r[3], v)) };
}
function frameOf(b, k, W, list, kind = S.style.kind) {
  const q = reach(b, kind), g = S.style.gap / 2;
  for (const o of list || []) { // dos recuadros vecinos se reparten el espacio
    if (o === b) continue;
    const p = reach(o, kind), ox = Math.min(q.x1, p.x1) - Math.max(q.x0, p.x0), oy = Math.min(q.y1, p.y1) - Math.max(q.y0, p.y0);
    if (ox <= -2 * g || oy <= -2 * g) continue;
    const mid = (e, s) => (e + s) / 2; // entre el final de uno y el comienzo del otro
    if (Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y) > b.h * .5) {
      if (o.x >= b.x + b.w - 2) q.x1 = Math.min(q.x1, Math.max(b.x + b.w - 2, mid(b.x + b.w, o.x) - g));
      else if (o.x + o.w <= b.x + 2) q.x0 = Math.max(q.x0, Math.min(b.x + 2, mid(o.x + o.w, b.x) + g));
    } else if (o.y >= b.y + b.h - 2) q.y1 = Math.min(q.y1, Math.max(b.y + b.h - 2, mid(b.y + b.h, o.y) - g));
    else if (o.y + o.h <= b.y + 2) q.y0 = Math.max(q.y0, Math.min(b.y + 2, mid(o.y + o.h, b.y) + g));
  }
  const st = S.style, f = { x: q.x0, y: q.y0, w: Math.max(8, q.x1 - q.x0), h: Math.max(6, q.y1 - q.y0) };
  f.lw = Math.max(1, W / 1100 * st.lw / 100);
  f.rad = kind === 'write' ? 0 : Math.min(f.h, f.w) / 2 * st.round / 100;
  f.text = numText(k); f.corner = st.pos === 'r'; f.side = st.pos === 's'; f.tone = isGray(kind) ? st.tone / 100 : 0; f.ink = f.tone >= .5 ? '#fff' : '#161616';
  f.edge = kind === 'box' || kind === 'dash' || kind === 'fill' && st.edge; f.base = kind === 'line' || kind === 'write';
  const row = Math.min(b.h * 1.1, 60) * (f.corner ? .56 : f.side ? .7 : .94) * st.num / 100;
  f.fs = Math.max(4, Math.min(row, (f.h - 2 * f.lw - 3) / .74, (f.w - 2 * f.lw - 4) / (.62 * f.text.length))); // siempre entra en el cuadro
  return f;
}
/** Marco y número en un canvas (vista previa y PDF). */
function drawMark(x, b, k, W, list, outlineOnly) {
  const kind = outlineOnly ? 'box' : S.style.kind, f = frameOf(b, k, W, list, kind), l = f.lw;
  const path = o => { x.beginPath(); if (x.roundRect) x.roundRect(f.x + o, f.y + o, f.w - 2 * o, f.h - 2 * o, Math.max(0, f.rad - o)); else x.rect(f.x + o, f.y + o, f.w - 2 * o, f.h - 2 * o); };
  x.save(); x.strokeStyle = '#333'; x.lineWidth = l;
  if (f.tone) { x.fillStyle = `rgba(0,0,0,${f.tone})`; path(0); x.fill(); }
  if (kind === 'dash') x.setLineDash([l * 3, l * 2.4]);
  if (f.edge) { path(l / 2); x.stroke(); }
  if (f.base) { x.beginPath(); x.moveTo(f.x, f.y + f.h - l / 2); x.lineTo(f.x + f.w, f.y + f.h - l / 2); x.stroke(); }
  if (S.numbers && !outlineOnly) {
    x.fillStyle = f.ink; x.font = `700 ${f.fs}px Arial, sans-serif`; x.direction = 'ltr'; x.textBaseline = 'alphabetic';
    const m = x.measureText(f.text), up = m.actualBoundingBoxAscent, dn = m.actualBoundingBoxDescent;
    if (f.corner) { x.textAlign = 'right'; x.fillText(f.text, f.x + f.w - l - f.h * .1, f.y + l + f.h * .08 + up); }
    else if (f.side) { x.textAlign = 'right'; x.fillText(f.text, f.x + f.w - l - f.h * .14, f.y + f.h / 2 + (up - dn) / 2); }
    else { x.textAlign = 'center'; x.fillText(f.text, f.x + f.w / 2, f.y + f.h / 2 + (up - dn) / 2); }
  }
  x.restore();
}
/** Lo mismo en la página en pantalla. */
function paintFrame(d, b, k) {
  const [W] = dim(), f = frameOf(b, k, W, boxes()), cq = v => v / W * 100 + 'cqw', kind = S.style.kind, line = `max(.6px, ${cq(f.lw)})`;
  let e = d.querySelector('.fr'); if (!e) { e = document.createElement('div'); d.prepend(e); }
  e.className = 'fr f-' + kind + (f.corner ? ' corner' : f.side ? ' side' : ''); e.textContent = '';
  Object.assign(e.style, { left: cq(f.x - b.x), top: cq(f.y - b.y), width: cq(f.w), height: cq(f.h), borderRadius: f.base ? 0 : cq(f.rad), background: f.tone ? `rgba(0,0,0,${f.tone})` : 'none', color: f.ink,
    borderStyle: kind === 'dash' ? 'dashed' : 'solid', borderWidth: f.edge ? line : f.base ? `0 0 ${line}` : 0, padding: f.corner ? `${cq(f.h * .06)} ${cq(f.h * .1)}` : f.side ? `0 ${cq(f.h * .14)}` : 0 });
  if (S.numbers) { const n = document.createElement('span'); n.className = 'num'; n.dir = 'ltr'; n.textContent = f.text; n.style.fontSize = cq(f.fs); e.append(n); }
}
function drawBoxes(fresh = []) { // fresh = los recién agregados, que entran con el rebote
  const ov = $('#overlay'), [W, H] = dim();
  ov.querySelectorAll('.box:not(.temp), .wipe').forEach(b => b.remove());
  boxes().forEach(b => (b.m || []).forEach(([x, y, w, h]) => {
    const d = document.createElement('div'); d.className = 'wipe';
    Object.assign(d.style, { left: x / W * 100 + '%', top: y / H * 100 + '%', width: w / W * 100 + '%', height: h / H * 100 + '%' }); ov.append(d);
  }));
  boxes().forEach((b, k) => {
    const d = document.createElement('div');
    d.className = 'box' + (k === sel ? ' sel' : '');
    if (!fresh.includes(b) && k !== sel) d.style.animation = 'none';
    d.dataset.k = k;
    Object.assign(d.style, { left: b.x / W * 100 + '%', top: b.y / H * 100 + '%', width: b.w / W * 100 + '%', height: b.h / H * 100 + '%' });
    paintFrame(d, b, k);
    if (k === sel) ['tl', 'tr', 'bl', 'br'].forEach(c => { const h = document.createElement('span'); h.className = 'h ' + c; h.dataset.h = c; d.append(h); });
    ov.append(d);
  });
  placePill(); updateUndo();
}
function placePill() {
  const pill = $('#boxPill');
  const el = sel >= 0 && $(`#overlay .box[data-k="${sel}"]`);
  if (!el) { pill.hidden = true; return; }
  const r = el.getBoundingClientRect();
  $('#boxNum').textContent = sel + 1;
  pill.hidden = false;
  const pw = pill.offsetWidth, ph = pill.offsetHeight;
  let top = r.top - ph - 14; if (top < 70) top = r.bottom + 14;
  pill.style.left = clamp(r.left + r.width / 2 - pw / 2, 8, innerWidth - pw - 8) + 'px';
  pill.style.top = top + 'px';
}
addEventListener('scroll', placePill, { passive: true }); addEventListener('resize', placePill);
function select(k) { sel = k; drawBoxes(); if (k >= 0 && navigator.vibrate) navigator.vibrate(8); }
function goAmud(a) {
  if (!AMUDIM.includes(a) || a === S.amud) return;
  const dir = AMUDIM.indexOf(a) > AMUDIM.indexOf(S.amud) ? 1 : -1;
  S.amud = a; save(); render(dir);
  scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------------------------------------------------------------- detectar la palabra tocada
let lum = null;
async function loadImg(a = S.amud) { const img = new Image(); img.src = srcOf(a); await img.decode(); return img; }
async function getLum(a = S.amud) {
  const src = srcOf(a);
  if (lum && lum.src === src) return lum;
  const img = await loadImg(a);
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  const L = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; j < L.length; i += 4, j++) L[j] = (d[i] * 3 + d[i + 1] * 4 + d[i + 2]) >> 3;
  return (lum = { src, L, W: c.width, H: c.height });
}
const DET = { gapF: 0.42, colExt: 0.3 };
/** Palabra por la tinta de la imagen. touch = buscar más lejos (el dedo es impreciso). */
function detectWord(px, py, touch) {
  const { L, W, H } = lum;
  const k = W / 1028;
  const ink = (x, y) => x >= 0 && y >= 0 && x < W && y < H && L[y * W + x] < 140;
  let fx = -1, fy = -1;
  const R = Math.round((touch ? 18 : 9) * k);
  search: for (let r = 0; r <= R; r++)
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++)
      if ((Math.abs(dx) === r || Math.abs(dy) === r) && ink(px + dx, py + dy)) { fx = px + dx; fy = py + dy; break search; }
  if (fx < 0) return null;
  const win = Math.round(40 * k);
  const rowInk = y => { let n = 0; for (let x = fx - win; x <= fx + win; x++) if (ink(x, y)) n++; return n; };
  let peak = 0; for (let y = fy - Math.round(6 * k); y <= fy + Math.round(6 * k); y++) peak = Math.max(peak, rowInk(y));
  const thr = Math.max(1, peak * 0.22), lim = Math.round(30 * k);
  let top = fy, bot = fy;
  while (top > fy - lim && rowInk(top - 1) > thr) top--;
  while (bot < fy + lim && rowInk(bot + 1) > thr) bot++;
  const bandH = bot - top + 1;
  if (bandH < 4 * k) return null;
  const yA = top - Math.round(bandH * DET.colExt), yB = bot + Math.round(bandH * DET.colExt);
  const colInk = x => { for (let y = yA; y <= yB; y++) if (ink(x, y)) return true; return false; };
  const gap = Math.min(Math.max(Math.round(bandH * DET.gapF), Math.round(3 * k)), Math.round(16 * k));
  const maxW = bandH * 16;
  let left = fx, right = fx, run = 0;
  for (let x = fx + 1; x < W && x - fx < maxW; x++) { if (colInk(x)) { right = x; run = 0; } else if (++run >= gap) break; }
  run = 0;
  for (let x = fx - 1; x >= 0 && fx - x < maxW; x--) { if (colInk(x)) { left = x; run = 0; } else if (++run >= gap) break; }
  const rowHas = y => { for (let x = left; x <= right; x++) if (ink(x, y)) return true; return false; };
  const ext = Math.round(Math.max(bandH * 0.65, 14 * k));
  for (let i = 1; i <= ext && rowHas(top - 1); i++) top--;
  for (let i = 1; i <= ext && rowHas(bot + 1); i++) bot++;
  const pad = Math.round(2 * k);
  return { x: left - pad, y: top - pad, w: right - left + 1 + 2 * pad, h: bot - top + 1 + 2 * pad };
}
/** Palabra por el texto del PDF subido (exacto). tol = tolerancia en px de la imagen. */
function wordAt(px, py, tol) {
  const words = pageWords();
  if (!words || !words.length) return null;
  let best = null, bd = Infinity;
  for (const w of words) {
    const dx = Math.max(w.x - px, 0, px - (w.x + w.w)), dy = Math.max(w.y - py, 0, py - (w.y + w.h));
    const d = Math.hypot(dx, dy);
    if (d <= tol && d < bd) { bd = d; best = w; }
  }
  return best ? boxOfWord(S.amud, best) : null;
}
// ---------------------------------------------------------------- recuadros parejos: misma altura en todo el renglón, sin pisar vecinas
const isInk = (x, y) => x >= 0 && y >= 0 && x < lum.W && y < lum.H && lum.L[y * lum.W + x] < 140;
const median = v => v.sort((p, q) => p - q)[v.length >> 1];
/** Agrupa las palabras en renglones y mide la franja de las letras (sin las puntas de ל ק ך ן). Se calcula una vez por página. */
function linesOf(a) {
  if (lum.lines) return lum.lines;
  const words = lum.words = pageWords(a), used = new Set(), lines = [];
  for (const w of words) {
    if (used.has(w)) continue;
    const mates = words.filter(v => !used.has(v) && Math.abs(v.y - w.y) <= w.h * .08 + 1 && Math.abs(v.h - w.h) <= w.h * .06 + 1).sort((p, q) => p.x - q.x);
    let k = mates.indexOf(w), i = k, j = k;
    const near = (l, r) => r.x - (l.x + l.w) < w.h * 1.2;
    while (i > 0 && near(mates[i - 1], mates[i])) i--;
    while (j < mates.length - 1 && near(mates[j], mates[j + 1])) j++;
    const ws = mates.slice(i, j + 1); ws.forEach(v => used.add(v));
    const y = median(ws.map(v => v.y)), h = median(ws.map(v => v.h));
    const prof = yy => { let n = 0; for (const v of ws) for (let x = Math.round(v.x); x < v.x + v.w; x++) if (isInk(x, yy)) n++; return n; };
    const mid = Math.round(y + h * .55), r = Math.round(h * .32), P = new Map();
    for (let yy = mid - r; yy <= mid + r; yy++) P.set(yy, prof(yy));
    const thr = Math.max(...P.values()) * .25;
    let t = mid - r, b = mid + r; // del techo a la base de las letras (en el medio puede haber poca tinta)
    while (t < mid && P.get(t) <= thr) t++;
    while (b > mid && P.get(b) <= thr) b--;
    lines.push({ ws, y, h, t, b });
  }
  // la misma letra lleva siempre el mismo alto
  const groups = {};
  lines.forEach(l => (groups[Math.round(l.h / 2)] = groups[Math.round(l.h / 2)] || []).push(l));
  Object.values(groups).forEach(g => {
    const big = g.filter(l => l.ws.length > 2), ref = big.length ? big : g;
    const ot = median(ref.map(l => l.t - l.y)), hh = median(ref.map(l => l.b - l.t + 1));
    g.forEach(l => { const off = Math.abs(l.t - l.y - ot) <= hh * .3 ? l.y + ot : l.t; l.top = off; l.bh = hh; });
  });
  return (lum.lines = lines);
}
const lineOfWord = (a, w) => linesOf(a).find(l => l.ws.includes(w));
/** Espacio blanco entre palabras más cercano a x: devuelve [desde, hasta] sin tinta. */
function gapNear(line, x, reach) {
  const y0 = line.top, y1 = line.top + line.bh - 1;
  const white = c => { for (let y = y0; y <= y1; y++) if (isInk(c, y)) return false; return true; };
  let best = null, bs = -Infinity;
  for (let c = Math.round(x - reach); c <= x + reach; c++) {
    if (!white(c)) continue;
    let l = c, r = c;
    while (white(l - 1) && c - l < line.h * 2) l--;
    while (white(r + 1) && r - c < line.h * 2) r++;
    const dist = x < l ? l - x : x > r ? x - r : 0, sc = Math.min(r - l + 1, line.h * .3) - dist * .5;
    if (r - l + 1 >= 2 && sc > bs) { bs = sc; best = [l, r]; }
    c = r;
  }
  return best;
}
/** Recuadro de una o más palabras seguidas (i..j) de un renglón. */
function wordsBox(line, i, j) {
  const { ws, h } = line, L = ws[i], R = ws[j], pl = ws[i - 1], pr = ws[j + 1];
  const xl = pl ? (pl.x + pl.w + L.x) / 2 : L.x - 2, xr = pr ? (R.x + R.w + pr.x) / 2 : R.x + R.w + 2;
  const gl = gapNear(line, xl, Math.min(h * .4, L.w * .45)), gr = gapNear(line, xr, Math.min(h * .4, R.w * .45));
  let x1 = gl ? gl[1] + 1 : Math.round(xl), x2 = gr ? gr[0] - 1 : Math.round(xr), nl = 0, nr = 0;
  // las letritas de las notas (más chicas, pegadas a la palabra) quedan afuera
  for (const v of lum.words) {
    if (v.h > h * .72 || v.y > line.y + h * .7 || v.y + v.h < line.y + h * .3) continue;
    const c = v.x + v.w / 2;
    if (c > x2 - h * .45 && c <= x2 && v.x > x1 + (x2 - x1) * .4) { x2 = Math.floor(v.x) - 1; nr = 1; }
    else if (c < x1 + h * .45 && c >= x1 && v.x + v.w < x2 - (x2 - x1) * .4) { x1 = Math.ceil(v.x + v.w) + 1; nl = 1; }
  }
  const pad = g => g ? clamp(Math.floor((g[1] - g[0] + 1) / 2) - 1, 0, Math.round(h * .1)) : 0; // nunca más de medio espacio
  const pL = nl ? 0 : pad(gl), pR = nr ? 0 : pad(gr);
  return bandBox(line, x1 - pL, x2 + pR);
}
/** Recuadro a la altura del renglón entre x1 y x2, más lo que hay que borrar afuera (puntas de letras de esas palabras). */
function bandBox(line, x1, x2) {
  const pv = Math.max(1, Math.round(line.bh * .1)), y1 = line.top - pv, y2 = line.top + line.bh - 1 + pv;
  const { L, W, H } = lum, lim = Math.round(line.bh * .75), a0 = Math.max(0, x1 - 2), a1 = Math.min(W - 1, x2 + 2), b0 = Math.max(0, y1 - lim), b1 = Math.min(H - 1, y2 + lim);
  const w = a1 - a0 + 1, seen = new Uint8Array(w * (b1 - b0 + 1)), st = [];
  const visit = (x, y) => { if (x < a0 || x > a1 || y < b0 || y > b1) return; const q = (y - b0) * w + x - a0; if (seen[q] || L[y * W + x] > 250) return; seen[q] = 1; st.push(x, y); };
  for (let y = line.top; y < line.top + line.bh; y++) for (let x = x1; x <= x2; x++) visit(x, y);
  while (st.length) { const y = st.pop(), x = st.pop(); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) visit(x + dx, y + dy); }
  const m = [];
  for (const [f, t] of [[b0, y1 - 1], [y2 + 1, b1]]) {
    let run = null;
    for (let x = a0; x <= a1 + 1; x++) {
      let lo = -1, hi = -1;
      if (x <= a1) for (let y = f; y <= t; y++) if (seen[(y - b0) * w + x - a0]) { if (lo < 0) lo = y; hi = y; }
      if (lo >= 0) { if (!run) run = [x, lo, x, hi]; else { run[2] = x; run[1] = Math.min(run[1], lo); run[3] = Math.max(run[3], hi); } }
      else if (run) { m.push([run[0] - 1, run[1] - 1, run[2] - run[0] + 3, run[3] - run[1] + 3]); run = null; }
    }
  }
  return { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1, m };
}
function boxOfWord(a, w) { const l = lineOfWord(a, w), i = l.ws.indexOf(w); return wordsBox(l, i, i); }
/** Ajusta un área a palabras enteras: la que quedó apenas rozada se suelta. start = donde se apoyó el dedo. */
function fitArea(a, r, start) {
  const hits = [];
  if (!pageWords(a).length) return hits;
  const cand = linesOf(a).filter(l => l.ws.some(w => Math.min(w.x + w.w, r.x + r.w) - Math.max(w.x, r.x) > 0));
  const mid = l => l.top + l.bh / 2;
  const y0 = start ? start.y : r.y + r.h / 2;
  let near = null; cand.forEach(l => { if (!near || Math.abs(mid(l) - y0) < Math.abs(mid(near) - y0)) near = l; });
  if (!near || Math.abs(mid(near) - y0) > near.h && r.h < near.h) return hits;
  const rows = r.h < near.h * 1.7 ? cand.filter(l => Math.abs(l.y - near.y) <= 2) : cand.filter(l => mid(l) > r.y && mid(l) < r.y + r.h);
  for (const l of rows) {
    const idx = l.ws.map((w, i) => i).filter(i => { const w = l.ws[i]; return Math.min(w.x + w.w, r.x + r.w) - Math.max(w.x, r.x) >= w.w * .5; });
    if (idx.length) hits.push(wordsBox(l, idx[0], idx[idx.length - 1]));
    else if (rows.length === 1 && r.w > 6) hits.push(bandBox(l, Math.round(r.x), Math.round(r.x + r.w))); // parte de una palabra
  }
  return hits;
}
/** Blanco libre alrededor de un recuadro (sin contar sus propias letras): [izquierda, derecha, arriba, abajo]. */
function roomOf(b) {
  const x0 = Math.round(b.x), x1 = Math.round(b.x + b.w), y0 = Math.round(b.y), y1 = Math.round(b.y + b.h), max = Math.round(Math.min(b.h, 40)), v = Math.min(8, Math.round(b.h * .2));
  const ink = (x, y) => isInk(x, y) && !(b.m || []).some(([X, Y, w, h]) => x >= X && x < X + w && y >= Y && y < Y + h);
  const col = x => { for (let y = y0 - v; y < y1 + v; y++) if (ink(x, y)) return true; return false; };
  let l = 0, r = 0, u = 0, d = 0;
  while (l < max && !col(x0 - 1 - l)) l++;
  while (r < max && !col(x1 + r)) r++;
  if (l >= max) l = 7; if (r >= max) r = 7; // borde de la columna: no se sale
  const row = y => { for (let x = x0 - Math.max(0, l - 2); x < x1 + Math.max(0, r - 2); x++) if (ink(x, y)) return true; return false; };
  while (u < max && !row(y0 - 1 - u)) u++;
  while (d < max && !row(y1 + d)) d++;
  return [l, r, u, d];
}
const withRoom = b => { const q = roundBox(b); q.r = roomOf(q); return q; };
/** Numera en el orden de lectura: primero la guemará; después las columnas de los costados. Devuelve si cambió algo. */
function readingOrder(a) {
  const list = boxes(a), [W] = dim(a), main = b => b.h >= W * .0121;
  const zone = b => main(b) ? 0 : b.x + b.w / 2 > W / 2 ? 1 : 2, before = list.slice(), out = [];
  for (const z of [0, 1, 2]) {
    const L = list.filter(b => zone(b) === z).sort((p, q) => p.y - q.y); let row = [];
    const flush = () => { out.push(...row.sort((p, q) => q.x + q.w - p.x - p.w)); row = []; };
    for (const b of L) { if (row.length && b.y - row[0].y > row[0].h * .5) flush(); row.push(b); }
    flush();
  }
  out.forEach((b, i) => { list[i] = b; });
  return out.some((b, i) => b !== before[i]);
}
/** Los recuadros guardados con el estilo anterior pasan al parejo (una vez por amud). */
async function refit(a) {
  const id = (isCustom(a) ? 'c' : '') + a; S.fit = S.fit || {};
  if (S.fit[id] === 6) return false;
  const list = boxes(a);
  if (list.length) {
    await Promise.all([loadWords(a), getLum(a)]);
    if (lum.src !== srcOf(a)) return false;
    list.forEach((b, k) => { const f = S.fit[id] >= 4 ? [] : fitArea(a, b); list[k] = withRoom(f.length === 1 ? { ...f[0], s: b.s } : b); });
    readingOrder(a);
  }
  S.fit[id] = 6; save(); return list.length > 0;
}
const covered = (w, list) => list.some(b => { const cx = w.x + w.w / 2, cy = w.y + w.h * .55; return cx > b.x && cx < b.x + b.w && cy > b.y - 4 && cy < b.y + b.h + 4; });
/** Recorte de la palabra para el banco: el recuadro más las puntas de sus letras, sin nada de las vecinas. */
function cropOf(img, b) {
  const e = b.m ? Math.round(b.h * .45) : 0, c = document.createElement('canvas');
  c.width = Math.max(1, b.w + 4); c.height = Math.max(1, b.h + 2 * e);
  const x = c.getContext('2d'), put = (X, Y, w, h) => x.drawImage(img, X, Y, w, h, X - b.x + 2, Y - b.y + e, w, h);
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  put(b.x, b.y, b.w, b.h); (b.m || []).forEach(q => put(...q));
  return c;
}

// ---------------------------------------------------------------- tocar, elegir, mover y ajustar recuadros
const ov = $('#overlay');
function imgPoint(e) {
  const r = ov.getBoundingClientRect(), [W, H] = dim();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H, sx: e.clientX, sy: e.clientY, k: W / r.width };
}
const roundBox = r => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), ...(r.m ? { m: r.m } : {}), ...(r.r ? { r: r.r } : {}), ...(r.s ? { s: 1 } : {}) });
function boxAtScreen(sx, sy, pad) { // con margen extra para el dedo
  let best = -1, bd = Infinity;
  $$('#overlay .box:not(.temp)').forEach(el => {
    const r = el.getBoundingClientRect();
    const dx = Math.max(r.left - sx, 0, sx - r.right), dy = Math.max(r.top - sy, 0, sy - r.bottom), d = Math.hypot(dx, dy);
    if (d <= pad && d < bd) { bd = d; best = +el.dataset.k; }
  });
  return best;
}
let ptr = null;
ov.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  const touch = e.pointerType !== 'mouse', p = imgPoint(e);
  const h = e.target.closest('.h');
  if (h && sel >= 0) { ptr = { id: e.pointerId, p0: p, mode: 'resize', corner: h.dataset.h, orig: { ...boxes()[sel] } }; pushUndo(); ov.setPointerCapture(e.pointerId); e.preventDefault(); return; }
  let k = boxAtScreen(e.clientX, e.clientY, touch ? 12 : 2);
  // el margen del dedo no le gana a otra palabra que tocaste de lleno
  if (k >= 0 && sel < 0 && boxAtScreen(e.clientX, e.clientY, 0) < 0 &&
    pageWords().some(w => p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y + w.h * .2 && p.y <= w.y + w.h * .9 && !covered(w, boxes()))) k = -1;
  if (k >= 0 && k === sel) { ptr = { id: e.pointerId, p0: p, mode: 'move-wait', orig: { ...boxes()[sel] } }; return; }
  ptr = { id: e.pointerId, p0: p, mode: k >= 0 ? 'tap-box' : 'tap', k, touch };
  if (!touch || S.tool === 'area') ptr.canDraw = true;
  else ptr.lp = setTimeout(() => { if (ptr && ptr.mode === 'tap') { ptr.canDraw = true; ptr.mode = 'draw-wait'; navigator.vibrate && navigator.vibrate(12); } }, 380);
  getLum();
});
ov.addEventListener('pointermove', e => {
  if (!ptr || e.pointerId !== ptr.id || (sw && sw.active)) return;
  const p = imgPoint(e), moved = Math.hypot(p.sx - ptr.p0.sx, p.sy - ptr.p0.sy);
  const [W, H] = dim();
  if (ptr.mode === 'tap' && moved > 10) { clearTimeout(ptr.lp); ptr.mode = ptr.canDraw ? 'draw' : 'scroll'; }
  if (ptr.mode === 'draw-wait' && moved > 4) ptr.mode = 'draw';
  if (ptr.mode === 'move-wait' && moved > 6) { ptr.mode = 'move'; pushUndo(); ov.setPointerCapture(e.pointerId); }
  if (ptr.mode === 'draw') {
    if (!ptr.temp) { ptr.temp = document.createElement('div'); ptr.temp.className = 'box temp'; ov.append(ptr.temp); ov.setPointerCapture(e.pointerId); ov.classList.add('drawing'); }
    const x = Math.min(p.x, ptr.p0.x), y = Math.min(p.y, ptr.p0.y), w = Math.abs(p.x - ptr.p0.x), h = Math.abs(p.y - ptr.p0.y);
    ptr.rect = { x, y, w, h };
    Object.assign(ptr.temp.style, { left: x / W * 100 + '%', top: y / H * 100 + '%', width: w / W * 100 + '%', height: h / H * 100 + '%' });
  } else if (ptr.mode === 'move') {
    const b = boxes()[sel], o = ptr.orig;
    b.x = clamp(o.x + p.x - ptr.p0.x, 0, W - b.w); b.y = clamp(o.y + p.y - ptr.p0.y, 0, H - b.h);
    moveEl(sel);
  } else if (ptr.mode === 'resize') {
    const b = boxes()[sel], o = ptr.orig, dx = p.x - ptr.p0.x, dy = p.y - ptr.p0.y, min = 8;
    let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
    if (ptr.corner[1] === 'l') x1 = Math.min(o.x + dx, x2 - min); else x2 = Math.max(x2 + dx, x1 + min);
    if (ptr.corner[0] === 't') y1 = Math.min(o.y + dy, y2 - min); else y2 = Math.max(y2 + dy, y1 + min);
    Object.assign(b, { x: clamp(x1, 0, W), y: clamp(y1, 0, H), w: clamp(x2, 0, W) - clamp(x1, 0, W), h: clamp(y2, 0, H) - clamp(y1, 0, H) });
    moveEl(sel);
  }
});
// en el celular: mientras se dibuja, mueve o ajusta, la página no se desplaza
ov.addEventListener('touchmove', e => { if (ptr && /draw|move|resize/.test(ptr.mode) && ptr.mode !== 'draw-wait') e.preventDefault(); }, { passive: false });
function moveEl(k) {
  const el = $(`#overlay .box[data-k="${k}"]`), b = boxes()[k], [W, H] = dim(); if (!el) return;
  Object.assign(el.style, { left: b.x / W * 100 + '%', top: b.y / H * 100 + '%', width: b.w / W * 100 + '%', height: b.h / H * 100 + '%' });
  paintFrame(el, b, k);
  placePill();
}
ov.addEventListener('pointercancel', () => { if (ptr) { clearTimeout(ptr.lp); if (ptr.temp) ptr.temp.remove(); } ptr = null; ov.classList.remove('drawing'); });
ov.addEventListener('pointerup', async e => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const P = ptr; ptr = null; clearTimeout(P.lp); ov.classList.remove('drawing');
  if (P.mode === 'move' || P.mode === 'resize') {
    const a = S.amud, k = sel, b = boxes()[k]; await Promise.all([getLum(), loadWords()]);
    if (a !== S.amud || sel !== k) return;
    const f = fitArea(a, b); b.m = b.r = undefined;
    boxes()[k] = withRoom(f.length === 1 ? { ...f[0], s: b.s } : b); const it = boxes()[k]; readingOrder(a); sel = boxes().indexOf(it); save(); drawBoxes(); renderBank(); return; }
  if (P.mode === 'move-wait') { select(-1); return; }          // tocar el elegido = soltarlo
  if (P.mode === 'scroll') return;
  if (P.mode === 'draw') {
    if (P.temp) P.temp.remove();
    const r = P.rect;
    if (r && r.w > 6 && (r.h > 6 || r.w > 20)) {
      const a = S.amud; await Promise.all([getLum(), loadWords()]); if (a !== S.amud) return;
      let f = fitArea(a, r, P.p0); if (!f.length || f.length > 3) { if (r.h <= 6) return; f = [r]; } // hasta 3 renglones: un cuadro por renglón
      pushUndo();
      const inside = b => f.some(q => b.x + b.w / 2 > q.x && b.x + b.w / 2 < q.x + q.w && b.y + b.h / 2 > q.y && b.y + b.h / 2 < q.y + q.h);
      store()[a] = boxes().filter(b => !inside(b)); const add = f.map(withRoom); boxes().push(...add); readingOrder(a); save(); updateSuggBtn(); sel = -1; drawBoxes(add); renderBank(); }
    return;
  }
  if (P.mode === 'tap-box') { select(P.k); return; }              // tocar un recuadro = elegirlo
  if (sel >= 0) { select(-1); return; }                            // tocar afuera = soltar el elegido
  // tocar una palabra = taparla
  const tolScreen = P.touch ? 16 : 6;
  await Promise.all([getLum(), loadWords()]);
  let r = wordAt(P.p0.x, P.p0.y, tolScreen * P.p0.k);
  if (!r) r = detectWord(Math.round(P.p0.x), Math.round(P.p0.y), P.touch);
  if (!r) return toast(P.touch ? 'Ahí no hay una palabra. Mantené apretado y arrastrá para tapar un área.' : 'Ahí no hay una palabra. Arrastrá para tapar un área.');
  pushUndo(); const nb = withRoom(r); boxes().push(nb); readingOrder(S.amud); save(); drawBoxes([nb]); renderBank();
  if (navigator.vibrate) navigator.vibrate(6);
});
// ---------------------------------------------------------------- pasar de hoja deslizando (como un libro en hebreo)
// Deslizar hacia la derecha = hoja siguiente; hacia la izquierda = anterior. La hoja sigue al dedo y rebota.
let sw = null;
const zoomed = () => window.visualViewport && visualViewport.scale > 1.05;
function setX(x) { pageEls().forEach(el => { el.style.transform = x ? `translateX(${x}px) rotate(${x / 90}deg)` : ''; }); }
const stage = $('#stage');
stage.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' || open.length || zoomed()) return;
  if (S.tool === 'area' && e.target.closest('#overlay')) return; // en modo área, el dedo dibuja
  sw = { id: e.pointerId, x0: e.clientX, y0: e.clientY, active: false, hist: [[e.timeStamp, e.clientX]] };
});
stage.addEventListener('pointermove', e => {
  if (!sw || e.pointerId !== sw.id) return;
  const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0;
  if (!sw.active) {
    if (ptr && /move|resize|draw/.test(ptr.mode) && ptr.mode !== 'draw-wait') { sw = null; return; } // está editando un recuadro
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      sw.active = true; sw.x0 = e.clientX; // arranca sin salto
      if (ptr) { clearTimeout(ptr.lp); if (ptr.temp) ptr.temp.remove(); ptr = null; }
      if (sel >= 0) select(-1);
      pageEls().forEach(el => el.getAnimations().forEach(a => a.cancel()));
    } else if (Math.abs(dy) > 14) { sw = null; return; }
    else return;
  }
  const i = AMUDIM.indexOf(S.amud), d = e.clientX - sw.x0;
  const target = AMUDIM[i + (d > 0 ? 1 : -1)];
  sw.dx = target ? d : d * 0.28; // resistencia en la primera y la última hoja
  sw.hist.push([e.timeStamp, e.clientX]); if (sw.hist.length > 6) sw.hist.shift();
  setX(sw.dx);
});
stage.addEventListener('touchmove', e => { if (sw && sw.active) e.preventDefault(); }, { passive: false });
const endSwipe = () => {
  const s = sw; sw = null; if (!s || !s.active) return;
  const dx = s.dx || 0, [t0, x0] = s.hist[0], [t1, x1] = s.hist[s.hist.length - 1];
  const v = (x1 - x0) / Math.max(1, t1 - t0); // px por ms
  const i = AMUDIM.indexOf(S.amud), dir = dx > 0 ? 1 : -1, target = AMUDIM[i + dir];
  const go = target && (Math.abs(dx) > innerWidth * 0.22 || (Math.abs(v) > 0.45 && Math.sign(v) === dir));
  const els = pageEls();
  if (!go) { // vuelve con resorte
    els.forEach(el => { const from = el.style.transform; el.style.transform = ''; el.animate([{ transform: from }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.3,1.25,.5,1)' }); });
    if (!target && Math.abs(dx) > 30) toast(dir > 0 ? 'Es la última hoja' : 'Es la primera hoja', 1400);
    return;
  }
  const out = dir * innerWidth * 1.1;
  els.forEach(el => { const from = el.style.transform; el.animate([{ transform: from }, { transform: `translateX(${out}px) rotate(${out / 90}deg)`, opacity: .4 }],
    { duration: 170, easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'forwards' }); });
  S.amud = target; save(); // el cambio no depende de que termine la animación
  setTimeout(() => {
    els.forEach(el => { el.getAnimations().forEach(a => a.cancel()); el.style.transform = ''; });
    render(0); scrollTo({ top: 0 });
    pageEls().forEach(el => el.animate([{ transform: `translateX(${-dir * innerWidth * 0.45}px)`, opacity: .3 }, { transform: 'none', opacity: 1 }],
      { duration: 400, easing: 'cubic-bezier(.3,1.16,.5,1)' }));
  }, 160);
  if (navigator.vibrate) try { navigator.vibrate(5); } catch (e) {}
};
stage.addEventListener('pointerup', endSwipe);
stage.addEventListener('pointercancel', endSwipe);
// trackpad (dos dedos de costado) en la computadora
let wheelAcc = 0, wheelLock = 0, wheelT = 0;
addEventListener('wheel', e => {
  if (open.length || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
  if (Date.now() < wheelLock) return;
  wheelAcc += e.deltaX;
  if (Math.abs(wheelAcc) > 140) { step(wheelAcc < 0 ? 1 : -1); wheelAcc = 0; wheelLock = Date.now() + 700; }
  clearTimeout(wheelT); wheelT = setTimeout(() => { wheelAcc = 0; }, 200);
}, { passive: true });

function deleteSel() {
  if (sel < 0) return;
  pushUndo(); boxes().splice(sel, 1); save(); sel = -1; drawBoxes(); renderBank(); updateSuggBtn();
}
$('#boxDel').onclick = deleteSel;

// ---------------------------------------------------------------- banco de palabras (recortes de la misma hoja, en desorden)
function shuffledOrder(n, seedStr) {
  let h = 2166136261; for (const c of seedStr) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
  const a = [...Array(n).keys()];
  for (let t = 0; t < 5; t++) {
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (n < 3 || a.filter((v, i) => v === i).length <= n / 4) break; // que no quede casi en el mismo orden
  }
  return a;
}
async function renderBank() {
  const sec = $('#bank'), list = boxes();
  if (!S.bank || !list.length) { sec.hidden = true; return; }
  sec.hidden = false;
  const img = $('#dafImg'); if (!img.complete || !img.naturalWidth) await img.decode().catch(() => {});
  const wrap = $('#bankItems'); wrap.innerHTML = '';
  const dpr = devicePixelRatio || 1;
  shuffledOrder(list.length, S.amud + list.length).forEach((k, i) => {
    const b = list[k];
    const it = document.createElement('div'); it.className = 'bw'; it.style.animationDelay = Math.min(i * 18, 300) + 'ms';
    const src = cropOf(img, b), c = document.createElement('canvas'), hh = 34 * dpr, s = hh / src.height;
    c.width = Math.max(1, Math.round(src.width * s)); c.height = Math.round(hh);
    const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(src, 0, 0, c.width, c.height);
    it.append(document.createElement('i'), c); wrap.append(it);
  });
}

// ---------------------------------------------------------------- PDF
async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/** Arma la hoja: daf con recuadros (numerados) + banco de palabras abajo. */
async function composePage(a, key) {
  await refit(a).catch(() => {});
  const img = await loadImg(a), list = boxes(a);
  const W = img.naturalWidth, H = img.naturalHeight;
  const useBank = (S.bank || key) && list.length; // key = hoja de respuestas
  // medidas del banco: renglones de recortes, de derecha a izquierda
  const unit = Math.max(26, Math.round(W / 62)), pad = Math.round(unit * .5), sq = Math.round(unit * 1.05), M = Math.round(W * .03);
  const order = !useBank ? [] : key ? [...list.keys()] : shuffledOrder(list.length, a + list.length);
  const rows = []; let row = [], rowW = 0;
  for (const k of order) {
    const b = list[k], crop = cropOf(img, b), sc = unit * (b.m ? 1.6 : 1.15) / crop.height, iw = sq + pad + crop.width * sc + pad * 2.2;
    if (row.length && rowW + iw > W - 2 * M) { rows.push(row); row = []; rowW = 0; }
    row.push({ crop, sc, iw, k }); rowW += iw;
  }
  if (row.length) rows.push(row);
  const rowH = Math.round(unit * 2.1), bankH = useBank ? Math.round(unit * 3) + rows.length * rowH + M : 0;
  const c = document.createElement('canvas'); c.width = W; c.height = H + bankH;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0);
  // tapar + numerar
  x.fillStyle = '#fff';
  if (!key) list.forEach(b => { x.fillRect(b.x, b.y, b.w, b.h); (b.m || []).forEach(q => x.fillRect(...q)); });
  list.forEach((b, k) => drawMark(x, b, k, W, list, key));
  if (useBank) {
    let y = H + Math.round(unit * 1.2);
    x.strokeStyle = '#999'; x.lineWidth = Math.max(1, unit / 18);
    x.beginPath(); x.moveTo(M, y); x.lineTo(W - M, y); x.stroke();
    x.fillStyle = '#333'; x.font = `600 ${Math.round(unit * .8)}px Arial, sans-serif`; x.textAlign = 'left'; x.textBaseline = 'middle';
    x.fillText(key ? 'Respuestas' : 'Banco de palabras — escribí el número de cada palabra en su cuadradito', M, y + unit * .9);
    y += Math.round(unit * 1.8);
    rows.forEach(r => {
      let cx = W - M; // de derecha a izquierda
      r.forEach(({ crop, sc, iw, k }) => {
        const cw = crop.width * sc, ch = crop.height * sc, cy = y + (rowH - ch) / 2;
        x.lineWidth = Math.max(1.5, unit / 14); x.strokeStyle = '#555';
        x.strokeRect(cx - sq, y + (rowH - sq) / 2, sq, sq);
        if (key) { x.fillStyle = '#161616'; x.font = `700 ${Math.round(sq * .56)}px Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(numText(k), cx - sq / 2, y + rowH / 2 + 1, sq * .86); }
        x.drawImage(crop, cx - sq - pad - cw, cy, cw, ch);
        cx -= iw;
      });
      y += rowH;
    });
  }
  return c;
}
async function pageImage(a, key) {
  const c = await composePage(a, key), W = c.width, H = c.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  if ('CompressionStream' in window) {
    const d = x.getImageData(0, 0, W, H).data, g = new Uint8Array(W * H);
    for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 3 + d[i + 1] * 4 + d[i + 2]) >> 3;
    return { bytes: await deflate(g), w: W, h: H, filter: 'FlateDecode', cs: 'DeviceGray' };
  }
  const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.92));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: W, h: H, filter: 'DCTDecode', cs: 'DeviceRGB' };
}
function buildPdf(imgs) {
  const enc = new TextEncoder(), chunks = [], offs = []; let len = 0;
  const push = s => { const b = typeof s === 'string' ? enc.encode(s) : s; chunks.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  push('%PDF-1.4\n%âãÏÓ\n');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${imgs.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] /Count ${imgs.length} >>`));
  const PW = 595.28, PH = 841.89, M = 10;
  imgs.forEach((im, i) => {
    const P = 3 + 3 * i, C = P + 1, I = P + 2;
    const s = Math.min((PW - 2 * M) / im.w, (PH - 2 * M) / im.h), w = im.w * s, h = im.h * s, x = (PW - w) / 2, y = (PH - h) / 2;
    obj(P, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im${i} ${I} 0 R >> >> /Contents ${C} 0 R >>`));
    const cs = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im${i} Do Q`;
    obj(C, () => push(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(I, () => { push(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /${im.cs} /BitsPerComponent 8 /Interpolate true /Filter /${im.filter} /Length ${im.bytes.length} >>\nstream\n`); push(im.bytes); push('\nendstream'); });
  });
  const total = 3 + 3 * imgs.length, xref = len;
  let t = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let k = 1; k < total; k++) t += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
  push(t + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
async function saveFile(blob, name) {
  window.__lastPdf = blob;
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const pageName = a => `Bava Metzia ${a}.pdf`;
async function downloadPdf(mode) {
  const list = mode === 'one' ? [S.amud] : AMUDIM;
  try {
    const imgs = [], singles = [];
    for (let i = 0; i < list.length; i++) {
      busy(list.length > 1 ? `Armando el PDF… ${i + 1} de ${list.length}` : 'Armando el PDF…');
      const im = [await pageImage(list[i])];
      if (S.key && boxes(list[i]).length) im.push(await pageImage(list[i], true));
      if (mode === 'each') singles.push({ name: pageName(list[i]), blob: buildPdf(im) }); else imgs.push(...im);
    }
    busy();
    if (mode === 'all') await saveFile(buildPdf(imgs), 'Bava Metzia - Eilu Metziot (completo).pdf');
    if (mode === 'one') await saveFile(buildPdf(imgs), pageName(S.amud));
    if (mode === 'each') { for (const s of singles) { await saveFile(s.blob, s.name); await sleep(350); } toast('Listo: 19 archivos. Si el navegador pregunta, permití descargar varios archivos.', 5000); }
  } catch (err) { console.error(err); toast('No se pudo armar el PDF', 4000); }
  finally { busy(); }
}

// ---------------------------------------------------------------- hojas (sheets) con resorte, botón "atrás" de Android y arrastrar para cerrar
const open = [];
function openSheet(id) {
  const el = $(id); if (!el.hidden) return;
  $('#scrim').hidden = false; requestAnimationFrame(() => $('#scrim').classList.add('on'));
  el.hidden = false; void el.offsetWidth; el.classList.add('on');
  open.push(el); history.pushState({ sheet: id }, '');
  select(-1);
}
function closeSheet(fromPop) {
  const el = open.pop(); if (!el) return;
  el.classList.remove('on'); el.style.transform = '';
  setTimeout(() => { if (!el.classList.contains('on')) el.hidden = true; }, 420);
  if (!open.length) { $('#scrim').classList.remove('on'); setTimeout(() => { if (!open.length) $('#scrim').hidden = true; }, 350); }
  if (!fromPop) history.back();
}
addEventListener('popstate', () => { if (open.length) closeSheet(true); });
$('#scrim').onclick = () => closeSheet();
$$('[data-close]').forEach(b => b.onclick = () => closeSheet());
$$('.sheet').forEach(sh => { // arrastrar hacia abajo para cerrar (celular)
  const grab = sh.querySelector('.grab'), head = sh.querySelector('.sheet-head');
  [grab, head].filter(Boolean).forEach(h => h.addEventListener('pointerdown', e => {
    if (innerWidth > 760 || e.target.closest('button')) return;
    const y0 = e.clientY; let dy = 0; sh.classList.add('dragging'); h.setPointerCapture(e.pointerId);
    const mv = ev => { dy = Math.max(0, ev.clientY - y0); sh.style.transform = `translate(-50%, ${dy}px)`; };
    const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); sh.classList.remove('dragging');
      if (dy > 110) closeSheet(); else sh.style.transform = ''; };
    h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
  }));
});

// ---------------------------------------------------------------- ajustes
function renderSettings() {
  applyTheme();
  $('#optBank').checked = S.bank;
  const pl = $('#pageList'); pl.innerHTML = '';
  AMUDIM.forEach(a => {
    const r = document.createElement('div'); r.className = 'pg';
    const b = document.createElement('b'); b.textContent = label(a);
    const st = document.createElement('span'); st.className = 'st' + (CUSTOM[a] ? ' own' : '');
    st.textContent = CUSTOM[a] ? 'Subida' + (CUSTOM[a].words.length ? ' · con texto' : '') : 'Jabrutouch';
    const up = document.createElement('button'); up.className = 'mini'; up.textContent = CUSTOM[a] ? 'Cambiar' : 'Subir';
    up.onclick = () => pickFile(a);
    r.append(b, st, up);
    if (CUSTOM[a]) { const rs = document.createElement('button'); rs.className = 'mini warn'; rs.textContent = 'Original'; rs.onclick = () => restorePage(a); r.append(rs); }
    pl.append(r);
  });
}
$$('#themeSeg button').forEach(b => b.onclick = () => { S.theme = b.dataset.theme; save(); applyTheme(); });
$$('#toolSeg button').forEach(b => b.onclick = () => { setTool(b.dataset.tool); toast(b.dataset.tool === 'area' ? 'Área: arrastrá para tapar' : 'Palabra: tocá una palabra para taparla', 1500); });
addEventListener('resize', () => { moveBubble($('#toolSeg'), true); moveBubble($('#themeSeg'), true); });
$('#optKey').checked = !!S.key;
$('#optKey').onchange = e => { S.key = e.target.checked; save(); };

// ---------------------------------------------------------------- estilo de los recuadros (con vista previa)
function drawPreview() {
  const img = $('#dafImg'), c = $('#stylePrev'), [W, H] = dim();
  let list = boxes().map((b, k) => ({ b, k })), focus = list[Math.min(1, list.length - 1)];
  if (!focus && lum && lum.src === srcOf() && hasText()) { // todavía no hay nada tapado: se muestra con palabras de ejemplo
    const ws = gemaraWords(S.amud), m = Math.floor(ws.length / 2);
    list = [m, m + 2, m + 5, m + 8].filter(i => ws[i]).map((i, k) => ({ b: withRoom(boxOfWord(S.amud, ws[i])), k })); focus = list[0];
  }
  c.parentElement.hidden = !focus || !img.naturalWidth; if (c.parentElement.hidden) return;
  const w = Math.min(560, W), h = 150, x0 = Math.round(clamp(focus.b.x + focus.b.w / 2 - w / 2, 0, W - w)), y0 = Math.round(clamp(focus.b.y + focus.b.h / 2 - h / 2, 0, H - h));
  c.width = w * 2; c.height = h * 2;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.setTransform(2, 0, 0, 2, -x0 * 2, -y0 * 2);
  x.fillStyle = '#fff'; x.fillRect(x0, y0, w, h); x.drawImage(img, x0, y0, w, h, x0, y0, w, h); x.fillStyle = '#fff';
  list.forEach(({ b }) => { x.fillRect(b.x, b.y, b.w, b.h); (b.m || []).forEach(q => x.fillRect(...q)); });
  const all = list.map(q => q.b); list.forEach(({ b, k }) => drawMark(x, b, k, W, all));
}
function renderStyle(instant) {
  const st = S.style;
  $$('#kinds button').forEach(b => { const on = b.dataset.kind === st.kind; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  $$('[data-st]').forEach(r => { const v = st[r.dataset.st]; r.value = v; r.style.setProperty('--p', (v - r.min) / (r.max - r.min) * 100 + '%'); r.nextElementSibling.textContent = r.dataset.st === 'gap' ? v : v + '%'; });
  $('#stNum').checked = S.numbers;
  const off = (key, v) => $(`[data-st="${key}"]`).closest('.row').classList.toggle('off', v);
  off('gap', st.kind === 'none'); off('lw', st.kind === 'none' || st.kind === 'fill' && !st.edge); off('round', st.kind === 'none' || st.kind === 'line' || st.kind === 'write');
  $('#toneBox').hidden = !isGray(st.kind); $('#edgeRow').hidden = st.kind !== 'fill'; $('#stEdge').checked = st.edge;
  $$('#tones button').forEach(b => { const on = +b.dataset.tone === st.tone; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); off('num', !S.numbers);
  $$('[data-seg]').forEach(g => { g.closest('.row').classList.toggle('off', !S.numbers);
    g.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === st[g.dataset.seg])); moveBubble(g, instant); });
  drawPreview();
}
let styleRaf = 0;
function styleChanged() { save(); renderStyle(); cancelAnimationFrame(styleRaf); styleRaf = requestAnimationFrame(() => drawBoxes()); }
async function openStyle() {
  const go = () => { openSheet('#styleSheet'); renderStyle(true); Promise.all([getLum(), loadWords()]).then(drawPreview).catch(() => {}); };
  if (open.length) { closeSheet(); setTimeout(go, 280); } else go();
}
$$('#kinds button').forEach(b => b.onclick = () => { const st = S.style, was = st.kind; st.kind = b.dataset.kind;
  if (st.kind === 'write' && was !== 'write') st.pos = 's'; else if (was === 'write' && st.kind !== 'write' && st.pos === 's') st.pos = 'c'; // para escribir, el número se corre
  styleChanged(); });
$$('#tones button').forEach(b => { b.style.setProperty('--t', b.dataset.tone / 100); b.onclick = () => { S.style.tone = +b.dataset.tone; styleChanged(); }; });
$('#stEdge').onchange = e => { S.style.edge = e.target.checked; styleChanged(); };
$$('[data-st]').forEach(r => r.oninput = () => { S.style[r.dataset.st] = +r.value; styleChanged(); });
$$('[data-seg] button').forEach(b => b.onclick = () => { S.style[b.parentElement.dataset.seg] = b.dataset.v; styleChanged(); });
$('#stNum').onchange = e => { S.numbers = e.target.checked; styleChanged(); };
$('#stReset').onclick = () => { S.style = { ...STYLE0 }; S.numbers = true; styleChanged(); };
$('#styleBtn').onclick = $('#styleRow').onclick = $('#boxStyle').onclick = openStyle;
$('#optBank').onchange = e => { S.bank = e.target.checked; save(); renderBank(); };
$('#setBtn').onclick = () => { renderSettings(); openSheet('#setSheet'); requestAnimationFrame(() => moveBubble($('#themeSeg'), true)); };
function clearPage() {
  const n = boxes().length; if (!n) return toast('Esta página no tiene nada tapado');
  pushUndo(); store()[S.amud] = []; save(); sel = -1; drawBoxes(); renderBank(); updateSuggBtn();
  toast(n === 1 ? 'Se destapó 1 palabra.' : `Se destaparon ${n} palabras.`, 6000, { label: 'Deshacer', run: undo });
}
$('#suggListBtn').onclick = () => { closeSheet(); setTimeout(() => { renderSugg(); openSheet('#suggSheet'); }, 280); };
$('#undoAllBtn').onclick = clearPage;
$('#clearAll').onclick = () => {
  const n = [S.boxes, S.cboxes].reduce((t, o) => t + Object.values(o).reduce((q, l) => q + l.length, 0), 0);
  closeSheet(); if (!n) return toast('No hay nada tapado');
  const old = JSON.stringify([S.boxes, S.cboxes]);
  const redraw = () => { save(); sel = -1; drawBoxes(); renderBank(); updateSuggBtn(); };
  S.boxes = {}; S.cboxes = {}; redraw();
  toast(`Se destaparon ${n} palabras en todos los amudim.`, 9000, { label: 'Deshacer', run: () => { [S.boxes, S.cboxes] = JSON.parse(old); redraw(); } });
};
$('#clearBtn2').onclick = () => { closeSheet(); setTimeout(clearPage, 300); };

// ---------------------------------------------------------------- subir páginas (PDF o imagen)
let pdfjs = null, pending = null;
async function getPdfjs() {
  if (pdfjs) return pdfjs;
  const m = await import(PDFJS + 'pdf.min.mjs');
  m.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  return (pdfjs = m);
}
function pickFile(target) { const f = $('#fileIn'); f.value = ''; f.dataset.target = target || ''; f.click(); }
$('#upMany').onclick = () => pickFile('');
$('#fileIn').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  const target = e.target.dataset.target;
  try {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      busy('Abriendo el PDF…');
      const lib = await getPdfjs();
      const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
      busy();
      pending = { kind: 'pdf', doc, n: doc.numPages, name: file.name };
    } else if (file.type.startsWith('image/')) pending = { kind: 'img', file, n: 1, name: file.name };
    else return toast('Ese archivo no es un PDF ni una imagen');
    if (target && pending.n === 1) return importPages(target);
    showUpSheet(target || S.amud);
  } catch (err) { console.error(err); busy(); toast('No se pudo abrir el archivo', 4000); }
};
function showUpSheet(from) {
  $('#upTitle').textContent = pending.n > 1 ? `PDF de ${pending.n} páginas` : 'Subir página';
  $('#upInfo').textContent = pending.name;
  const s = $('#upFrom'); s.innerHTML = AMUDIM.map(a => `<option value="${a}">${label(a)}</option>`).join(''); s.value = from;
  const upd = () => {
    const i = AMUDIM.indexOf(s.value), n = Math.min(pending.n, AMUDIM.length - i), last = AMUDIM[i + n - 1];
    $('#upRange').textContent = n === 1 ? `Se reemplaza el amud ${label(s.value)}.` : `Se reemplazan ${n} amudim: de ${label(s.value)} a ${label(last)}.` + (pending.n > n ? ` Sobran ${pending.n - n} páginas del PDF.` : '');
  };
  s.onchange = upd; upd();
  if (!open.includes($('#setSheet'))) select(-1);
  openSheet('#upSheet');
}
$('#upGo').onclick = () => { const from = $('#upFrom').value; closeSheet(); setTimeout(() => importPages(from), 250); };
async function importPages(from) {
  const p = pending; if (!p) return;
  const i0 = AMUDIM.indexOf(from), n = Math.min(p.n, AMUDIM.length - i0);
  try {
    for (let j = 0; j < n; j++) {
      const a = AMUDIM[i0 + j];
      busy(n > 1 ? `Preparando página ${j + 1} de ${n}…` : 'Preparando la página…');
      const rec = p.kind === 'pdf' ? await renderPdfPage(p.doc, j + 1) : await renderImageFile(p.file);
      rec.a = a; rec.name = p.name; rec.at = Date.now();
      await idb.put(rec); setCustom(rec);
      S.cboxes[a] = []; // la página nueva arranca limpia
    }
    save(); busy(); lum = null; pending = null;
    if (AMUDIM.indexOf(S.amud) < i0 || AMUDIM.indexOf(S.amud) >= i0 + n) S.amud = from;
    render(); renderSettings();
    const withText = AMUDIM.slice(i0, i0 + n).some(a => CUSTOM[a].words.length);
    toast(`Listo: ${n === 1 ? 'página reemplazada' : n + ' páginas reemplazadas'}${withText ? ' · tiene texto: tapado exacto' : ''}`, 4000);
  } catch (err) { console.error(err); busy(); toast('No se pudo preparar la página', 4000); }
}
async function renderPdfPage(doc, num) {
  const page = await doc.getPage(num), lib = pdfjs;
  const v1 = page.getViewport({ scale: 1 }), scale = clamp(1900 / v1.width, 1, 4), vp = page.getViewport({ scale });
  const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: x, viewport: vp }).promise;
  const words = [];
  try {
    const tc = await page.getTextContent();
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const tx = lib.Util.transform(vp.transform, it.transform);
      const fh = Math.hypot(tx[2], tx[3]), x0 = tx[4], w = it.width * scale, top = tx[5] - fh * 0.9, h = fh * 1.2;
      if (!(w > 0 && fh > 0)) continue;
      const len = it.str.length, rtl = it.dir === 'rtl' || /[֐-׿]/.test(it.str);
      for (const m of it.str.matchAll(/\S+/g)) {
        const f0 = m.index / len, f1 = (m.index + m[0].length) / len;
        const wx = rtl ? x0 + w * (1 - f1) : x0 + w * f0;
        words.push({ x: Math.round(wx), y: Math.round(top), w: Math.max(2, Math.round(w * (f1 - f0))), h: Math.round(h), t: m[0] });
      }
    }
  } catch (e) { /* sin capa de texto: se usa la detección por imagen */ }
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return { blob, w: c.width, h: c.height, words };
}
async function renderImageFile(file) {
  const bm = await createImageBitmap(file), s = Math.min(1, 2200 / bm.width);
  const c = document.createElement('canvas'); c.width = Math.round(bm.width * s); c.height = Math.round(bm.height * s);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bm, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return { blob, w: c.width, h: c.height, words: [] };
}
async function restorePage(a) {
  await idb.del(a); URL.revokeObjectURL(CUSTOM[a].url); delete CUSTOM[a]; lum = null;
  if (a === S.amud) render(); renderSettings(); toast(`El amud ${label(a)} volvió a la página original`);
}

// ---------------------------------------------------------------- sugerencias
const SUGG = window.SUGG || {};
const TYPE_LABEL = { 'conclusión': 'Conclusión', 'razón': 'Razón', 'lógica': 'Lógica', 'contenido': 'Contenido' };
const hasText = (a = S.amud) => pageWords(a).length > 0;
const autoOn = (a = S.amud) => boxes(a).some(b => b.s);
function updateSuggBtn() { $('#suggBtn').setAttribute('aria-pressed', String(autoOn())); }
/** Solo el texto de la guemará (la letra más grande del cuerpo), en orden de lectura: sin Rashi, Tosafot ni notas. */
function gemaraWords(a) {
  const lines = linesOf(a), n = {};
  lines.forEach(l => { n[l.bh] = (n[l.bh] || 0) + l.ws.length; });
  const total = pageWords(a).length, main = Math.max(...Object.keys(n).map(Number).filter(h => n[h] > total * .06));
  if (!isFinite(main)) return pageWords(a);
  return lines.filter(l => Math.abs(l.bh - main) <= main * .06).sort((p, q) => Math.abs(p.y - q.y) < p.h * .3 ? q.ws[0].x - p.ws[0].x : p.y - q.y)
    .flatMap(l => [...l.ws].reverse());
}
/** Ubica en el texto del PDF cada palabra sugerida, usando la frase alrededor para elegir la correcta. */
function locateSuggestions(a) {
  const words = gemaraWords(a).map(w => ({ w, n: norm(w.t) })).filter(w => w.n), list = SUGG[a] || [], N = words.length;
  const bare = t => t.replace(/^[וד]/, '');
  const near1 = (p, q) => { // a lo sumo una letra de diferencia (ortografía de otra edición)
    if (Math.abs(p.length - q.length) > 1 || Math.min(p.length, q.length) < 3) return false;
    let k = 0; while (k < p.length && p[k] === q[k]) k++;
    return p.slice(k + 1) === q.slice(k + 1) || p.slice(k) === q.slice(k + 1) || p.slice(k + 1) === q.slice(k);
  };
  const same = (p, q) => p === q ? 3 : bare(p) === bare(q) ? 2.5 : near1(p, q) ? 1.5 : p.length > 1 && q.length > 1 && (p.startsWith(q) || q.startsWith(p)) ? 1 : 0;
  // parecido de cada sugerida con cada palabra: la palabra misma + la frase de antes y de después
  const score = list.map(s => {
    const t = norm(s.w), ctx = x => (x || '').split(/\s+/).map(norm).filter(Boolean);
    const before = ctx(s.b).slice(-4), after = ctx(s.a).slice(0, 4);
    return words.map((w, i) => {
      const own = t ? same(w.n, t) : 0; if (!own) return 0;
      const hit = (c, from, to) => { for (let q = Math.max(0, from); q <= Math.min(N - 1, to); q++) if (same(words[q].n, c) >= 1.5) return 1; return 0; };
      let c = 0; before.forEach(v => c += hit(v, i - 5, i - 1)); after.forEach(v => c += hit(v, i + 1, i + 5));
      return c >= 2 || (own === 3 && c >= 1 && t.length > 3) ? own + c : 0;
    });
  });
  // las sugeridas van en el orden del texto: se elige la mejor combinación creciente
  const best = Array.from({ length: list.length + 1 }, () => new Float64Array(N + 1));
  for (let k = 1; k <= list.length; k++) for (let i = 1; i <= N; i++) {
    const sc = score[k - 1][i - 1];
    best[k][i] = Math.max(best[k - 1][i], best[k][i - 1], sc ? best[k - 1][i - 1] + sc : 0);
  }
  const out = [];
  for (let k = list.length, i = N; k > 0 && i > 0;) {
    if (best[k][i] === best[k - 1][i]) k--;
    else if (best[k][i] === best[k][i - 1]) i--;
    else { const w = words[i - 1].w; if (!covered(w, boxes(a))) out.unshift({ ...boxOfWord(a, w), s: 1 }); k--; i--; }
  }
  return out;
}
async function toggleAuto() {
  const a = S.amud;
  await Promise.all([getLum(), loadWords(a)]);
  if (autoOn(a)) {
    pushUndo(); store()[a] = boxes(a).filter(b => !b.s); save(); drawBoxes(); renderBank(); updateSuggBtn();
    return toast('Se destaparon las palabras sugeridas');
  }
  const found = locateSuggestions(a);
  if (!found.length) return toast('No encontré las palabras sugeridas en el texto de esta página', 4000);
  pushUndo(); const add = found.map(withRoom); boxes(a).push(...add); readingOrder(a); save(); drawBoxes(add); renderBank(); updateSuggBtn();
  toast(`Tapé ${found.length} de ${(SUGG[a] || []).length} palabras sugeridas`, 3500);
}
function renderSugg() {
  const list = SUGG[S.amud] || [], done = new Set(S.done[S.amud] || []);
  $('#suggSub').innerHTML = `Amud <bdi dir="rtl">${label(S.amud)}</bdi> · ${list.length} palabras`;
  const ab = $('#suggAuto'); ab.disabled = !hasText(); ab.textContent = autoOn() ? 'Destapar las sugeridas' : 'Tapar las sugeridas';
  $('#suggNote').textContent = hasText() ? 'Se tapan solas porque esta página tiene texto.'
    : 'Para taparlas solas, subí esta página como PDF con texto (Ajustes → Páginas). Mientras, buscá la palabra resaltada y tocala.';
  const ol = $('#suggList'); ol.innerHTML = '';
  list.forEach((s, k) => {
    const li = document.createElement('li'); if (done.has(k)) li.className = 'done';
    const ctx = document.createElement('div'); ctx.className = 's-ctx';
    const mk = document.createElement('mark'); mk.textContent = s.w;
    ctx.append(document.createTextNode(s.b ? s.b + ' ' : ''), mk, document.createTextNode(s.a ? ' ' + s.a : ''));
    const meta = document.createElement('span'); meta.className = 's-meta';
    const tag = document.createElement('span'); tag.className = 'tag t-' + s.t; tag.textContent = TYPE_LABEL[s.t] || s.t;
    meta.append(tag); ctx.append(meta);
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 's-check'; btn.textContent = '✓';
    btn.setAttribute('aria-pressed', String(done.has(k))); btn.title = 'Marcar como tapada';
    btn.onclick = () => { const d = new Set(S.done[S.amud] || []); d.has(k) ? d.delete(k) : d.add(k); S.done[S.amud] = [...d]; save(); renderSugg(); };
    li.append(ctx, btn); ol.append(li);
  });
}
$('#suggAuto').onclick = async () => { await toggleAuto(); renderSugg(); };
// 💡: si la página tiene texto, tapa/destapa las sugeridas de un toque; si no, muestra la lista
$('#suggBtn').onclick = async () => { await loadWords(); if (hasText()) toggleAuto(); else { renderSugg(); openSheet('#suggSheet'); } };
$('#suggBtn').addEventListener('contextmenu', e => { e.preventDefault(); renderSugg(); openSheet('#suggSheet'); });

// ---------------------------------------------------------------- barra
$('#amudSel').innerHTML = AMUDIM.map(a => `<option value="${a}">${label(a)}</option>`).join('');
$('#amudSel').onchange = e => goAmud(e.target.value);
function step(d) { goAmud(AMUDIM[AMUDIM.indexOf(S.amud) + d]); }
$('#undoBtn').onclick = undo;
$('#pdfBtn').onclick = () => { $('#dlOneLabel').innerHTML = `El amud <bdi dir="rtl">${label(S.amud)}</bdi> que estás viendo`; openSheet('#dlSheet'); };
$$('[data-dl]').forEach(b => b.onclick = () => { closeSheet(); setTimeout(() => downloadPdf(b.dataset.dl), 300); });
document.addEventListener('keydown', e => {
  if (e.target.closest('input, select, textarea')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0) { e.preventDefault(); deleteSel(); }
  else if (e.key === 'Escape') { if (open.length) closeSheet(); else select(-1); }
  else if (e.key === 'PageDown' || e.key === 'ArrowLeft') step(1);   // como un libro en hebreo: avanzar hacia la izquierda
  else if (e.key === 'PageUp' || e.key === 'ArrowRight') step(-1);
});

// ---------------------------------------------------------------- arranque
applyTheme(); setTool(S.tool || 'word', true);
(async () => {
  try { (await idb.all() || []).forEach(setCustom); } catch (e) { /* sin IndexedDB: solo páginas originales */ }
  render();
})();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
