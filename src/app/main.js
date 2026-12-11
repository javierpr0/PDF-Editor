// Aplicación: herramientas, acciones sobre el documento, atajos y exportación.
import { PDFDocument, degrees } from 'pdf-lib';
import { DocController } from './doc.js';
import { Viewer } from './viewer.js';
import { Panels } from './panels.js';
import { icon } from './icons.js';
import { h, safeUrl } from './dom.js';
import { createObject, bakeObjects, pdfRect, newId } from './objects.js';
import { analyzeDocument } from '../core/analyze.js';
import { EditSession, redactAnnotations } from '../core/edit.js';

const TOOLS = [
  ['select', 'Editar', 'V'], ['text', 'Texto', 'T'], ['image', 'Imagen', 'I'], ['sign', 'Firmar', 'S'],
  ['draw', 'Dibujar', 'D'], ['rect', 'Rectángulo', 'R'], ['ellipse', 'Elipse', 'O'], ['line', 'Línea', 'L'], ['arrow', 'Flecha', 'A'],
  ['highlight', 'Resaltar', 'H'], ['whiteout', 'Tapar', 'W'], ['redact', 'Censurar', 'X'], ['link', 'Enlace', 'K'],
];

const store = { items: [], assets: new Map() };
const app = {
  store, assets: store.assets, tool: 'select', sel: null, pendingAsset: null,
  style: { color: '#d00000', width: 2, fill: '#ffe600', fillOn: false, highlight: '#ffe600', font: 'Helvetica', fontSize: 14 },
};
app.doc = new DocController(store);
app.viewer = new Viewer(app);
app.panels = new Panels(app);

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- avisos y utilidades
let toastTimer;
app.toast = (msg, ms = 4200) => {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
};
const fail = (e) => { console.error(e); app.toast(e?.message || String(e), 6000); };
const busy = (on, msg = 'Aplicando cambio') => {
  document.body.style.cursor = on ? 'progress' : '';
  $('status').textContent = on ? `${msg}...` : '';
};

function modal(title, body, actions) {
  const root = $('modalRoot');
  root.textContent = '';
  const close = () => { root.hidden = true; root.textContent = ''; };
  const foot = h('div', { class: 'foot' }, actions.map((a) => h('button', { class: `btn${a.primary ? ' primary' : ''}`, on: { click: () => a.run(close) } }, a.label)));
  root.append(h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), body, foot));
  root.hidden = false;
  root.onclick = (e) => { if (e.target === root) close(); };
  return close;
}

// ---------------------------------------------------------------- barra de herramientas
const toolsEl = $('tools');
// grupos: editar | insertar | dibujo | marcado | enlace
const GROUP_END = new Set(['select', 'sign', 'arrow', 'redact']);
for (const [id, label, key] of TOOLS) {
  const b = h('button', { class: 'tool', dataset: { tool: id }, title: `${label} (${key})`, innerHTML: icon(id === 'sign' ? 'sign' : id) + `<span>${label}</span>` });
  b.addEventListener('click', () => app.setTool(id));
  toolsEl.append(b);
  if (GROUP_END.has(id)) toolsEl.append(h('span', { class: 'tsep', 'aria-hidden': 'true' }));
}
$('undo').innerHTML = icon('undo');
$('redo').innerHTML = icon('redo');

app.setTool = (t) => {
  if (t !== 'select' && !app.doc.loaded) { app.toast('Abre un PDF primero'); return; }
  if (t !== 'select' && app.doc.readOnly) { app.toast(app.doc.readOnlyReason); return; }
  app.viewer.closeEditor(true);
  app.tool = t;
  toolsEl.querySelectorAll('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  app.viewer.updateToolClass();
  if (t === 'image') pickImage();
  if (t === 'sign') openSignature();
  if (t === 'highlight') app.toast('Arrastra sobre el texto que quieres resaltar');
  if (t === 'redact') app.toast('Arrastra sobre lo que quieres censurar. Al descargar se elimina el contenido cubierto.');
};

app.select = (sel) => {
  app.sel = sel;
  app.viewer.refreshSelectionClasses();
  app.panels.renderProps();
  app.panels.showTab('props');
};

app.pickColor = (cb) => {
  app.viewer.startPick(cb);
  app.toast('Haz clic en la página para tomar ese color. Esc cancela.');
};

app.setShowDetect = (on) => {
  app.viewer.showDetect = on;
  app.viewer.pagesEl.classList.toggle('show-detect', on);
};

app.findLine = (id) => {
  for (const p of app.doc.analysis?.pages || []) for (const l of p.lines) if (l.id === id) return l;
  return null;
};
app.focusLine = (line) => {
  app.viewer.scrollToPage(line.page, 0);
  setTimeout(() => {
    const vp = app.viewer.vp(line.page);
    const [, y] = vp.convertToViewportPoint(line.origin[0], line.origin[1]);
    app.viewer.stageEl.scrollTo({ top: app.viewer.pageEls[line.page].el.offsetTop + y - 120, behavior: 'smooth' });
    app.select({ kind: 'line', id: line.id, page: line.page });
  }, 50);
};
app.focusImage = (page, idx) => {
  app.viewer.scrollToPage(page);
  app.select({ kind: 'image', page, idx });
};

// ---------------------------------------------------------------- abrir
async function openFile(file) {
  if (!file) return;
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { app.toast('Ese archivo no es un PDF'); return; }
  busy(true, 'Abriendo');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await app.doc.open(bytes, file.name);
  } catch (e) {
    if (e?.name === 'PasswordException') fail(new Error('El PDF pide contraseña para abrirse. Quita la contraseña y vuelve a intentarlo.'));
    else fail(e);
  } finally { busy(false); }
}
$('fileInput').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
$('openBtn').addEventListener('click', () => $('fileInput').click());
$('openBtn2').addEventListener('click', () => $('fileInput').click());

let dragDepth = 0;
window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { dragDepth++; $('dropveil').hidden = false; } });
window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('dropveil').hidden = true; });
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => {
  dragDepth = 0;
  $('dropveil').hidden = true;
  const f = e.dataTransfer?.files?.[0];
  if (f) { e.preventDefault(); openFile(f); }
});

// ---------------------------------------------------------------- eventos del documento
app.doc.addEventListener('open', () => {
  app.sel = null;
  app.tool = 'select';
  toolsEl.querySelectorAll('.tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === 'select'));
  $('fileName').textContent = app.doc.name;
  $('fileName').title = app.doc.name;
  $('saveBtn').disabled = false;
  app.viewer.zoom = 1;
  app.viewer.rebuild({ keepScroll: false });
  app.viewer.fitWidth();
  app.panels.renderProps();
  app.panels.renderInspect();
  app.panels.renderThumbs();
  if (app.doc.readOnly) app.toast(app.doc.readOnlyReason, 7000);
  else if (app.doc.analysis.pages.every((p) => !p.lines.length) && app.doc.analysis.pages.some((p) => p.images.length)) {
    app.toast('Este PDF parece un escaneo: no tiene texto que editar. Puedes añadir texto, imágenes y marcas.', 7000);
  }
});
app.doc.addEventListener('change', (ev) => {
  const keepSel = ev.detail?.keepSel;
  if (!keepSel) app.sel = null;
  app.viewer.rebuild();
  app.panels.renderProps();
  app.panels.renderThumbs();
  if (!$('panel-inspect').hidden) app.panels.renderInspect();
});
app.doc.addEventListener('objects', () => {
  app.sel = null;
  app.viewer.pageEls.forEach((_, i) => app.viewer.buildOverlay(i));
  app.panels.renderProps();
});
app.doc.addEventListener('history', () => {
  $('undo').disabled = !app.doc.canUndo;
  $('redo').disabled = !app.doc.canRedo;
});
app.onCurrentPage = (i) => app.panels.markCurrent(i);
app.onZoom = (z) => { $('zoomFit').textContent = `${Math.round(z * 100)}%`; };

$('undo').addEventListener('click', () => app.doc.undo().catch(fail));
$('redo').addEventListener('click', () => app.doc.redo().catch(fail));
$('zoomIn').addEventListener('click', () => app.viewer.setZoom(app.viewer.zoom * 1.15));
$('zoomOut').addEventListener('click', () => app.viewer.setZoom(app.viewer.zoom / 1.15));
$('zoomFit').addEventListener('click', () => app.viewer.fitWidth());
$('saveBtn').addEventListener('click', () => downloadPdf().catch(fail));

// ---------------------------------------------------------------- edición de texto existente
const reportEdit = (res) => {
  if (!res) return;
  const parts = [];
  if (res.mode === 'in-place') parts.push('Texto cambiado con la fuente original.');
  if (res.mode === 'substituted') parts.push(`Se usó ${res.substitute} porque la fuente original no incluye algún carácter.`);
  for (const w of res.warnings || []) if (!parts.includes(w) && res.mode !== 'substituted') parts.push(w);
  if (parts.length) app.toast(parts.join(' '), 6000);
};

app.applyLineText = async (line, text) => {
  busy(true);
  try {
    const res = await app.doc.mutate('Editar texto', (s) => s.setLineText(line, text));
    reportEdit(res);
  } catch (e) { fail(e); } finally { busy(false); }
};
app.restyleLine = async (line, opts) => {
  busy(true);
  try {
    const o = {};
    if (opts.size && Math.abs(opts.size - line.size) > 0.01) o.size = opts.size;
    if (opts.color) o.color = opts.color;
    reportEdit(await app.doc.mutate('Cambiar estilo', (s) => s.restyleLine(line, o)));
  } catch (e) { fail(e); } finally { busy(false); }
};
app.moveLine = async (line, dx, dy) => {
  busy(true);
  try { reportEdit(await app.doc.mutate('Mover texto', (s) => s.restyleLine(line, { dx, dy }))); } catch (e) { fail(e); } finally { busy(false); }
};
app.deleteLine = async (line) => {
  try { await app.doc.mutate('Borrar texto', (s) => s.deleteLine(line)); } catch (e) { fail(e); }
};

// ---------------------------------------------------------------- imágenes y vectores existentes
app.moveImage = async (page, idx, matrix) => {
  try {
    await app.doc.mutate('Mover imagen', (s, an) => s.placeImage(an.pages[page].images[idx], matrix));
  } catch (e) { fail(e); }
};
app.deleteImage = async (sel) => {
  try { await app.doc.mutate('Eliminar imagen', (s, an) => s.deleteImage(an.pages[sel.page].images[sel.idx])); } catch (e) { fail(e); }
};
app.deletePath = async (sel) => {
  try { await app.doc.mutate('Eliminar forma', (s, an) => s.deletePath(an.pages[sel.page].paths[sel.idx])); } catch (e) { fail(e); }
};
app.replaceImage = (sel) => {
  const input = $('imageInput');
  input.onchange = async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    try {
      const im = app.doc.analysis.pages[sel.page].images[sel.idx];
      const vp = app.viewer.vp(sel.page, 1);
      const [x0, y0] = vp.convertToViewportPoint(im.bbox[0], im.bbox[3]);
      const [x1, y1] = vp.convertToViewportPoint(im.bbox[2], im.bbox[1]);
      const asset = await loadAsset(f);
      await app.doc.mutate('Reemplazar imagen', (s, an) => s.deleteImage(an.pages[sel.page].images[sel.idx]));
      const o = createObject('image', sel.page, Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0), { assetId: asset });
      app.addObject(o, 'Reemplazar imagen');
    } catch (e) { fail(e); }
  };
  input.click();
};

// ---------------------------------------------------------------- formularios
app.setField = async (name, kind, value) => {
  try {
    await app.doc.mutateLib('Rellenar campo', (lib) => {
      const form = lib.getForm();
      if (kind === 'text') form.getTextField(name).setText(value);
      else if (kind === 'check') { const c = form.getCheckBox(name); if (value) c.check(); else c.uncheck(); }
      else if (kind === 'select') { const f = form.getField(name); f.select(value); }
      else if (kind === 'radio') form.getRadioGroup(name).select(value);
    });
  } catch (e) { fail(new Error(`No se pudo escribir el campo "${name}": ${e.message}`)); }
};

// ---------------------------------------------------------------- metadatos
app.setMetadata = async (info) => {
  try {
    await app.doc.mutateLib('Metadatos', (lib) => {
      lib.setTitle(info.Title || '');
      lib.setAuthor(info.Author || '');
      lib.setSubject(info.Subject || '');
      lib.setKeywords(info.Keywords ? info.Keywords.split(/[,;]\s*/) : []);
    });
    app.panels.showTab('inspect');
    app.toast('Metadatos guardados en el documento');
  } catch (e) { fail(e); }
};

// ---------------------------------------------------------------- páginas
async function flattenObjects() {
  if (!store.items.length) return;
  app.toast('Los objetos añadidos se incorporaron al PDF antes de reorganizar las páginas.', 5000);
  const items = store.items.slice();
  store.items.length = 0;
  await app.doc.mutateLib('Incorporar objetos', (lib) => bakeInto(lib, items));
}
async function bakeInto(lib, items) {
  const reds = items.filter((o) => o.type === 'redact');
  if (reds.length) await applyRedactions(lib, reds);
  const vps = app.doc.pdfPages.map((p) => p.getViewport({ scale: 1 }));
  const warns = await bakeObjects(lib, items, store.assets, vps, app.doc.customFonts);
  for (const w of new Set(warns)) app.toast(w, 7000);
}
async function applyRedactions(lib, reds) {
  const an = analyzeDocument(lib);
  const s = new EditSession(lib, an);
  const rects = reds.map((o) => [o.page, pdfRect(o, app.doc.pdfPages[o.page].getViewport({ scale: 1 }))]);
  for (const [pg, r] of rects) s.redactRect(pg, r);
  await s.commit();
  for (const [pg, r] of rects) redactAnnotations(lib, pg, r);
}

app.insertBlank = async () => {
  try {
    await flattenObjects();
    const at = Math.min(app.doc.pageCount, app.viewer.current + 1);
    await app.doc.mutateLib('Página en blanco', (lib) => {
      const ref = lib.getPage(Math.min(app.viewer.current, lib.getPageCount() - 1)).getSize();
      lib.insertPage(at, [ref.width, ref.height]);
    });
  } catch (e) { fail(e); }
};
app.mergeInput = () => {
  const input = $('mergeInput');
  input.onchange = async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) return;
    try {
      await flattenObjects();
      const other = await PDFDocument.load(new Uint8Array(await f.arrayBuffer()), { updateMetadata: false });
      await app.doc.mutateLib('Unir PDF', async (lib) => {
        const pages = await lib.copyPages(other, other.getPageIndices());
        pages.forEach((p) => lib.addPage(p));
      });
      app.toast(`Se agregaron ${other.getPageCount()} páginas al final`);
    } catch (e) { fail(new Error(/encrypted/i.test(e.message) ? 'Ese PDF está cifrado y no se puede unir' : e.message)); }
  };
  input.click();
};
app.rotatePage = async (i) => {
  try {
    await flattenObjects();
    await app.doc.mutateLib('Girar página', (lib) => { const p = lib.getPage(i); p.setRotation(degrees((p.getRotation().angle + 90) % 360)); });
  } catch (e) { fail(e); }
};
app.duplicatePage = async (i) => {
  try {
    await flattenObjects();
    await app.doc.mutateLib('Duplicar página', async (lib) => {
      const [copy] = await lib.copyPages(lib, [i]);
      lib.insertPage(i + 1, copy);
    });
  } catch (e) { fail(e); }
};
app.deletePage = async (i) => {
  if (app.doc.pageCount < 2) { app.toast('Un PDF necesita al menos una página'); return; }
  try {
    await flattenObjects();
    await app.doc.mutateLib('Eliminar página', (lib) => lib.removePage(i));
  } catch (e) { fail(e); }
};
app.movePage = async (from, to) => {
  try {
    await flattenObjects();
    await app.doc.mutateLib('Mover página', (lib) => {
      const p = lib.getPage(from);
      lib.removePage(from);
      lib.insertPage(to, p);
    });
  } catch (e) { fail(e); }
};

// ---------------------------------------------------------------- objetos añadidos
app.addObject = (o, label) => {
  store.items.push(o);
  app.doc.pushObjectsState(label);
  app.viewer.buildOverlay(o.page);
  app.select({ kind: 'obj', id: o.id });
};
app.objectsChanged = (label) => { app.doc.pushObjectsState(label); app.panels.renderProps(); };
app.deleteObject = (id) => {
  const k = store.items.findIndex((o) => o.id === id);
  if (k < 0) return;
  const page = store.items[k].page;
  store.items.splice(k, 1);
  app.sel = null;
  app.doc.pushObjectsState('Eliminar objeto');
  app.viewer.buildOverlay(page);
  app.panels.renderProps();
};
app.duplicateObject = (id) => {
  const o = store.items.find((x) => x.id === id);
  if (!o) return;
  const c = structuredClone(o);
  c.id = newId();
  c.x += 12; c.y += 12;
  app.addObject(c, 'Duplicar objeto');
};
app.reorderObject = (id, dir) => {
  const k = store.items.findIndex((o) => o.id === id);
  if (k < 0) return;
  const [o] = store.items.splice(k, 1);
  store.items.splice(dir > 0 ? store.items.length : 0, 0, o);
  app.doc.pushObjectsState('Reordenar');
  app.viewer.buildOverlay(o.page);
  app.viewer.showObjHandles();
};

async function loadAsset(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xff ? 'image/jpeg' : null;
  if (!mime) throw new Error('Solo se admiten imágenes PNG o JPEG');
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const dim = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => rej(new Error('No se pudo leer la imagen')); im.src = url; });
  const id = newId();
  store.assets.set(id, { bytes, mime, url, w: dim[0], h: dim[1] });
  return id;
}
function pickImage() {
  const input = $('imageInput');
  input.onchange = async () => {
    const f = input.files[0];
    input.value = '';
    if (!f) { app.setTool('select'); return; }
    try {
      app.pendingAsset = await loadAsset(f);
      app.toast('Haz clic en la página donde quieres colocar la imagen');
    } catch (e) { fail(e); app.setTool('select'); }
  };
  input.oncancel = () => { if (!app.pendingAsset) app.setTool('select'); };
  input.click();
}
app.placeAsset = (page, x, y, kind) => {
  if (!app.pendingAsset) { app.toast(kind === 'sign' ? 'Dibuja primero tu firma' : 'Elige primero una imagen'); return; }
  const a = store.assets.get(app.pendingAsset);
  const maxW = kind === 'sign' ? 160 : 300;
  const w = Math.min(maxW, a.w), hgt = w * (a.h / a.w);
  const o = createObject('image', page, x - w / 2, y - hgt / 2, w, hgt, { assetId: app.pendingAsset });
  app.pendingAsset = null;
  app.setTool('select');
  app.addObject(o, kind === 'sign' ? 'Añadir firma' : 'Añadir imagen');
};

app.askLinkUrl = (o) => {
  const inp = h('input', { type: 'text', class: 'inp', value: 'https://', style: { width: '100%' } });
  const close = modal('Dirección del enlace', h('div', {}, h('p', { class: 'muted' }, 'El área marcada abrirá esta dirección al hacer clic en el PDF.'), inp), [
    { label: 'Cancelar', run: (c) => { c(); app.setTool('select'); } },
    { label: 'Crear enlace', primary: true, run: (c) => {
      if (!safeUrl(inp.value)) { app.toast('Escribe una dirección que empiece por https://, http://, mailto: o tel:'); return; }
      o.url = inp.value;
      c();
      app.addObject(o, 'Añadir enlace');
      app.setTool('select');
    } },
  ]);
  inp.focus();
  inp.setSelectionRange(8, 8);
  void close;
};

function openSignature() {
  const canvas = h('canvas', { class: 'sigpad', width: 920, height: 360 });
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#1b1b3a';
  let drawing = false, any = false;
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * (canvas.width / r.width), (e.clientY - r.top) * (canvas.height / r.height)]; };
  canvas.addEventListener('pointerdown', (e) => { drawing = true; any = true; canvas.setPointerCapture(e.pointerId); const [x, y] = pos(e); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 0.1, y); ctx.stroke(); });
  canvas.addEventListener('pointermove', (e) => { if (!drawing) return; const [x, y] = pos(e); ctx.lineTo(x, y); ctx.stroke(); });
  canvas.addEventListener('pointerup', () => { drawing = false; });
  modal('Dibuja tu firma', h('div', {}, h('p', { class: 'muted' }, 'Usa el ratón, el dedo o un lápiz. La firma queda como imagen sobre la página; no es una firma digital con certificado.'), canvas), [
    { label: 'Borrar', run: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); any = false; } },
    { label: 'Cancelar', run: (c) => { c(); app.setTool('select'); } },
    { label: 'Usar firma', primary: true, run: async (c) => {
      if (!any) { app.toast('Dibuja la firma primero'); return; }
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      c();
      app.pendingAsset = await loadAsset(new File([blob], 'firma.png', { type: 'image/png' }));
      app.toast('Haz clic en la página donde va la firma');
    } },
  ]);
}

// ---------------------------------------------------------------- fuentes del usuario
async function registerFont(name, bytes) {
  const id = newId();
  try {
    const ff = new FontFace(name, bytes.slice().buffer);
    await ff.load();
    document.fonts.add(ff);
  } catch { app.toast(`El navegador no pudo leer la fuente ${name}`); return; }
  app.doc.customFonts.push({ id, name, bytes });
  app.panels.renderProps();
  app.toast(`Fuente ${name} disponible para textos nuevos`);
}
app.pickFont = () => {
  const input = $('fontInput');
  input.onchange = async () => {
    const f = input.files[0];
    input.value = '';
    if (f) await registerFont(f.name.replace(/\.(ttf|otf)$/i, ''), new Uint8Array(await f.arrayBuffer()));
  };
  input.click();
};
app.pickLocalFonts = async () => {
  try {
    const list = await window.queryLocalFonts();
    const families = [...new Set(list.map((f) => f.family))].sort();
    const sel = h('select', { size: 12, style: { width: '100%' } }, families.map((f) => h('option', { value: f }, f)));
    modal('Fuentes del sistema', h('div', {}, h('p', { class: 'muted' }, 'La fuente se lee de tu equipo y se queda en este navegador.'), sel), [
      { label: 'Cancelar', run: (c) => c() },
      { label: 'Usar fuente', primary: true, run: async (c) => {
        const f = list.find((x) => x.family === sel.value && /regular|normal/i.test(x.style)) || list.find((x) => x.family === sel.value);
        c();
        if (!f) return;
        const blob = await f.blob();
        await registerFont(f.family, new Uint8Array(await blob.arrayBuffer()));
      } },
    ]);
  } catch (e) { fail(new Error('El navegador no dio acceso a las fuentes del sistema. Carga un archivo TTF u OTF.')); }
};

// ---------------------------------------------------------------- descargar
async function exportBytes() {
  if (!store.items.length) return app.doc.bytes;
  if (!app.doc.lib) throw new Error('Este PDF es de solo lectura');
  const copy = await PDFDocument.load(app.doc.bytes, { updateMetadata: false });
  await bakeInto(copy, store.items);
  return copy.save({ useObjectStreams: false });
}
async function downloadPdf() {
  busy(true, 'Preparando el PDF');
  try {
    const bytes = await exportBytes();
    const name = app.doc.name.replace(/\.pdf$/i, '') + '-editado.pdf';
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    app.toast(`Descargado: ${name}`);
  } finally { busy(false); }
}
app.exportBytes = exportBytes;

// ---------------------------------------------------------------- teclado
window.addEventListener('keydown', (e) => {
  const inField = e.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]');
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); (e.shiftKey ? app.doc.redo() : app.doc.undo()).catch(fail); return; }
  if (mod && e.key.toLowerCase() === 'y' && !inField) { e.preventDefault(); app.doc.redo().catch(fail); return; }
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (app.doc.loaded) downloadPdf().catch(fail); return; }
  if (inField) return;
  if (e.key === 'Escape') { if (!$('modalRoot').hidden) return; app.viewer.cancelPick(); app.pendingAsset = null; app.setTool('select'); app.select(null); return; }
  const sel = app.sel;
  if ((e.key === 'Delete' || e.key === 'Backspace') && sel) {
    e.preventDefault();
    if (sel.kind === 'obj') app.deleteObject(sel.id);
    else if (sel.kind === 'image') app.deleteImage(sel);
    else if (sel.kind === 'path') app.deletePath(sel);
    else if (sel.kind === 'line') { const l = app.findLine(sel.id); if (l?.editable) app.deleteLine(l); }
    return;
  }
  if (sel?.kind === 'obj' && e.key.startsWith('Arrow')) {
    e.preventDefault();
    const o = store.items.find((x) => x.id === sel.id);
    const d = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowLeft') o.x -= d; if (e.key === 'ArrowRight') o.x += d;
    if (e.key === 'ArrowUp') o.y -= d; if (e.key === 'ArrowDown') o.y += d;
    app.viewer.redrawObject(o);
    return;
  }
  if (mod || e.altKey) return;
  const t = TOOLS.find(([, , k]) => k.toLowerCase() === e.key.toLowerCase());
  if (t && app.doc.loaded) app.setTool(t[0]);
});

for (const [btn, cls] of [['railToggle', 'show-rail'], ['sideToggle', 'show-side']]) {
  $(btn).addEventListener('click', () => {
    const shell = document.querySelector('.shell');
    const on = !shell.classList.contains(cls);
    shell.classList.remove('show-rail', 'show-side');
    if (on) shell.classList.add(cls);
    $('railToggle').setAttribute('aria-expanded', String(shell.classList.contains('show-rail')));
    $('sideToggle').setAttribute('aria-expanded', String(shell.classList.contains('show-side')));
  });
}

window.addEventListener('resize', () => { if (app.doc.loaded && app.viewer.zoom === 0) app.viewer.fitWidth(); });
if (/^(localhost|127\.0\.0\.1|.*\.test)$/.test(location.hostname)) window.app = app; // solo para depurar en desarrollo
