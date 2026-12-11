// Visor: render de páginas con pdf.js y capas interactivas (texto detectado, imágenes, campos, objetos añadidos).
import { createObject, buildObjectEl, setBox, refit } from './objects.js';
import { t, tr } from './i18n.js';

const DRAW_TOOLS = new Set(['rect', 'ellipse', 'line', 'arrow', 'draw', 'highlight', 'whiteout', 'redact', 'link', 'text', 'image', 'sign']);
const MAX_RENDERED = 10;

export class Viewer {
  constructor(app) {
    this.app = app;
    this.zoom = 1;
    this.pageEls = [];
    this.stageEl = document.getElementById('stage');
    this.pagesEl = document.getElementById('pages');
    this.rendered = new Set();
    this.tcCache = new Map();
    this.current = 0;
    this.io = null;
    this.editor = null;
    this.showDetect = false;
    this.stageEl.addEventListener('scroll', () => this._trackCurrent(), { passive: true });
  }

  get doc() { return this.app.doc; }
  vp(i, scale = this.zoom) { return this.doc.pdfPages[i].getViewport({ scale }); }

  // ---------- construcción ----------
  rebuild({ keepScroll = true } = {}) {
    const top = this.stageEl.scrollTop;
    this.closeEditor(false);
    this.io?.disconnect();
    this.rendered.clear();
    this.tcCache.clear();
    this.pagesEl.textContent = '';
    this.pageEls = [];
    this.pagesEl.hidden = !this.doc.loaded;
    document.getElementById('empty').hidden = this.doc.loaded;
    this.pagesEl.classList.toggle('show-detect', this.showDetect);
    if (!this.doc.loaded) return;
    this.io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) this.ensureRendered(+e.target.dataset.i);
    }, { root: this.stageEl, rootMargin: '700px 0px' });
    for (let i = 0; i < this.doc.pageCount; i++) {
      const vp = this.vp(i);
      const el = document.createElement('div');
      el.className = 'page loading';
      el.dataset.i = i;
      el.style.width = `${vp.width}px`;
      el.style.height = `${vp.height}px`;
      const canvas = document.createElement('canvas');
      canvas.className = 'render';
      const ov = document.createElement('div');
      ov.className = 'ov';
      el.append(canvas, ov);
      this._bindPage(el, i);
      this.pagesEl.appendChild(el);
      this.pageEls.push({ el, canvas, ov, task: null, key: '' });
      this.io.observe(el);
    }
    if (keepScroll) this.stageEl.scrollTop = top;
    this.updateToolClass();
  }

  async ensureRendered(i) {
    const p = this.pageEls[i];
    if (!p) return;
    const key = `${this.doc.rev}:${this.zoom}`;
    if (p.key === key) return;
    p.key = key;
    this.rendered.add(i);
    p.task?.cancel?.();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const page = this.doc.pdfPages[i];
    const vp = page.getViewport({ scale: this.zoom * dpr });
    const canvas = p.canvas;
    const buf = document.createElement('canvas');
    buf.width = Math.floor(vp.width);
    buf.height = Math.floor(vp.height);
    try {
      const task = page.render({ canvasContext: buf.getContext('2d'), canvas: buf, viewport: vp });
      p.task = task;
      await task.promise;
    } catch (e) {
      if (e?.name === 'RenderingCancelledException') return;
      p.key = '';
      console.error(e);
      return;
    }
    if (p.key !== key) return;
    canvas.width = buf.width;
    canvas.height = buf.height;
    canvas.getContext('2d').drawImage(buf, 0, 0);
    p.el.classList.remove('loading');
    this.buildOverlay(i);
    this._trim();
  }

  _trim() {
    if (this.rendered.size <= MAX_RENDERED) return;
    const far = [...this.rendered].sort((a, b) => Math.abs(b - this.current) - Math.abs(a - this.current));
    while (this.rendered.size > MAX_RENDERED) {
      const i = far.shift();
      const p = this.pageEls[i];
      if (!p || i === this.current) continue;
      p.canvas.width = p.canvas.height = 0;
      p.ov.textContent = '';
      p.key = '';
      p.el.classList.add('loading');
      this.rendered.delete(i);
    }
  }

  _trackCurrent() {
    const mid = this.stageEl.scrollTop + this.stageEl.clientHeight * 0.35;
    let cur = 0;
    for (let i = 0; i < this.pageEls.length; i++) if (this.pageEls[i].el.offsetTop <= mid) cur = i;
    if (cur !== this.current) {
      this.current = cur;
      this.app.onCurrentPage?.(cur);
    }
  }

  /** Cuentagotas: el siguiente clic sobre una página devuelve el color de ese píxel. */
  startPick(cb) {
    this.cancelPick();
    const handler = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.cancelPick();
      const pe = ev.target.closest?.('.page');
      if (!pe) return;
      const cv = this.pageEls[+pe.dataset.i].canvas;
      const r = pe.getBoundingClientRect();
      const x = Math.min(cv.width - 1, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * cv.width)));
      const y = Math.min(cv.height - 1, Math.max(0, Math.floor(((ev.clientY - r.top) / r.height) * cv.height)));
      const d = cv.getContext('2d').getImageData(x, y, 1, 1).data;
      cb('#' + [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, '0')).join(''));
    };
    this._pick = handler;
    this.pagesEl.classList.add('picking');
    this.pagesEl.addEventListener('pointerdown', handler, { capture: true });
  }

  cancelPick() {
    if (!this._pick) return;
    this.pagesEl.removeEventListener('pointerdown', this._pick, { capture: true });
    this.pagesEl.classList.remove('picking');
    this._pick = null;
  }

  scrollToPage(i, y = 0) {
    const p = this.pageEls[i];
    if (!p) return;
    this.stageEl.scrollTo({ top: p.el.offsetTop - 16 + y * this.zoom, behavior: 'smooth' });
  }

  setZoom(z) {
    z = Math.min(4, Math.max(0.25, z));
    const ratio = z / this.zoom;
    const top = this.stageEl.scrollTop * ratio;
    this.zoom = z;
    this.rebuild({ keepScroll: false });
    this.stageEl.scrollTop = top;
    this.app.onZoom?.(z);
  }

  fitWidth() {
    if (!this.doc.loaded) return;
    const w = this.vp(0, 1).width;
    this.setZoom(Math.min(2.5, (this.stageEl.clientWidth - 64) / w));
  }

  updateToolClass() {
    const t = this.app.tool;
    for (const p of this.pageEls) {
      p.ov.classList.toggle('draw', DRAW_TOOLS.has(t) && t !== 'text');
      p.ov.classList.toggle('textmode', t === 'text');
    }
    this.pagesEl.classList.toggle('tool-drawing', DRAW_TOOLS.has(t));
  }

  // ---------- capas ----------
  buildOverlay(i) {
    const p = this.pageEls[i];
    if (!p) return;
    const ov = p.ov;
    ov.textContent = '';
    const vp = this.vp(i);
    const an = this.doc.analysis?.pages[i];
    const sel = this.app.sel;
    if (an && !this.doc.readOnly) {
      const area = (im) => (im.bbox[2] - im.bbox[0]) * (im.bbox[3] - im.bbox[1]);
      // las más grandes debajo: así una firma o sello pequeño queda por encima del fondo y la marca de agua
      an.images.map((im, k) => [im, k]).sort((a, b) => area(b[0]) - area(a[0])).forEach(([im, k]) => {
        const h = this._rectHit(vp, im.bbox, 'image');
        h.dataset.k = k;
        if (area(im) > 0.85 * (vp.width / vp.scale) * (vp.height / vp.scale)) h.classList.add('bg'); // fondo de página: no captura clics salvo en modo detección
        h.title = t('img.hit');
        if (sel?.kind === 'image' && sel.page === i && sel.idx === k) h.classList.add('sel');
        h.addEventListener('pointerdown', (ev) => this._imageDown(ev, i, k, h));
        ov.appendChild(h);
      });
      an.paths.forEach((pa, k) => {
        const h = this._rectHit(vp, pa.bbox, 'path');
        h.title = t('path.hit');
        if (sel?.kind === 'path' && sel.page === i && sel.idx === k) h.classList.add('sel');
        h.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); this.app.select({ kind: 'path', page: i, idx: k }); });
        ov.appendChild(h);
      });
      for (const line of an.lines) ov.appendChild(this._lineHit(vp, line, i));
      this._buildFields(i, vp, ov);
    }
    for (const o of this.app.store.items) if (o.page === i) ov.appendChild(this._objEl(o));
    if (sel?.kind === 'image' && sel.page === i) this._showImageHandles(i);
    if (sel?.kind === 'obj') this.showObjHandles();
  }

  refreshSelectionClasses() {
    const sel = this.app.sel;
    this.pageEls.forEach((p, i) => {
      p.ov.querySelectorAll('.hit.sel').forEach((e) => e.classList.remove('sel'));
      p.ov.querySelectorAll('.handle, .selbox').forEach((e) => e.remove());
      p.ov.querySelectorAll('.obj.sel').forEach((e) => e.classList.remove('sel'));
      if (!sel) return;
      if (sel.kind === 'line' && sel.page === i) p.ov.querySelector(`.hit.text[data-id="${sel.id}"]`)?.classList.add('sel');
      if (sel.kind === 'image' && sel.page === i) {
        p.ov.querySelector(`.hit.image[data-k="${sel.idx}"]`)?.classList.add('sel');
        this._showImageHandles(i);
      }
      if (sel.kind === 'path' && sel.page === i) p.ov.querySelectorAll('.hit.path')[sel.idx]?.classList.add('sel');
    });
    if (sel?.kind === 'obj') this.showObjHandles();
  }

  _rectHit(vp, bbox, cls) {
    const [x0, y0] = vp.convertToViewportPoint(bbox[0], bbox[1]);
    const [x1, y1] = vp.convertToViewportPoint(bbox[2], bbox[3]);
    const h = document.createElement('div');
    h.className = `hit ${cls}`;
    Object.assign(h.style, { left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` });
    return h;
  }

  _lineGeom(vp, line) {
    const [ox, oy] = vp.convertToViewportPoint(line.origin[0], line.origin[1]);
    const dx = Math.cos(line.angle), dy = Math.sin(line.angle);
    const [tx, ty] = vp.convertToViewportPoint(line.origin[0] + dx, line.origin[1] + dy);
    const theta = Math.atan2(ty - oy, tx - ox);
    const s = vp.scale;
    return { ox, oy, theta, size: line.size * s, width: line.width * s, asc: 0.82 * line.size * s, h: 1.04 * line.size * s };
  }

  _lineHit(vp, line, i) {
    const g = this._lineGeom(vp, line);
    const h = document.createElement('div');
    h.className = `hit text${line.editable ? '' : ' ro'}`;
    h.dataset.id = line.id;
    h.title = line.editable ? `${line.font.baseFont} · ${line.size.toFixed(1)} pt` : tr(line.reason);
    Object.assign(h.style, {
      left: `${g.ox}px`, top: `${g.oy}px`, width: `${Math.max(4, g.width)}px`, height: `${g.h}px`,
      transform: `rotate(${g.theta}rad) translateY(${-g.asc}px)`,
    });
    if (this.app.sel?.kind === 'line' && this.app.sel.id === line.id) h.classList.add('sel');
    h.addEventListener('pointerdown', (ev) => {
      if (this.app.tool !== 'select' || ev.button !== 0) return;
      ev.stopPropagation();
      ev.preventDefault();
      this.app.select({ kind: 'line', id: line.id, page: i });
      if (!line.editable) { this.app.toast(tr(line.reason) || t('hit.readOnly')); return; }
      const sx = ev.clientX, sy = ev.clientY;
      let moved = false;
      const base = h.style.transform;
      const move = (e) => {
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;
        h.style.transform = `translate(${dx}px, ${dy}px) ${base}`;
        h.style.background = 'color-mix(in srgb, var(--accent) 15%, transparent)';
        this._dragDelta = [dx, dy];
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (!moved) { this.startEdit(i, line); return; }
        const a = this.vp(i);
        const p0 = a.convertToPdfPoint(0, 0), p1 = a.convertToPdfPoint(...this._dragDelta);
        this.app.moveLine(line, p1[0] - p0[0], p1[1] - p0[1]);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    return h;
  }

  // ---------- editor de texto ----------
  async _fontFamily(i, line) {
    let tc = this.tcCache.get(i);
    if (!tc) {
      tc = await this.doc.pdfPages[i].getTextContent();
      this.tcCache.set(i, tc);
    }
    let best = null, bd = 3;
    for (const it of tc.items) {
      if (!it.transform) continue;
      const d = Math.hypot(it.transform[4] - line.origin[0], it.transform[5] - line.origin[1]);
      if (d < bd) { bd = d; best = it; }
    }
    const fam = best && tc.styles[best.fontName]?.fontFamily;
    return fam ? `"${best.fontName}", ${fam}` : null;
  }

  _sampleBg(i, x, y) {
    const c = this.pageEls[i].canvas;
    const r = c.width / this.pageEls[i].el.clientWidth;
    try {
      const px = c.getContext('2d').getImageData(Math.max(0, Math.min(c.width - 1, Math.round(x * r))), Math.max(0, Math.min(c.height - 1, Math.round(y * r))), 1, 1).data;
      return `rgb(${px[0]},${px[1]},${px[2]})`;
    } catch { return '#fff'; }
  }

  async startEdit(i, line) {
    this.closeEditor(true);
    const vp = this.vp(i);
    const g = this._lineGeom(vp, line);
    const fam = await this._fontFamily(i, line);
    const ed = document.createElement('div');
    ed.className = 'editor';
    ed.contentEditable = 'plaintext-only';
    ed.spellcheck = false;
    ed.textContent = line.text;
    const [r, gg, b] = line.fill.map((v) => Math.round(v * 255));
    Object.assign(ed.style, {
      left: `${g.ox}px`, top: `${g.oy}px`, minWidth: `${g.width}px`, height: `${g.h}px`, fontSize: `${g.size}px`, lineHeight: `${g.h}px`,
      color: `rgb(${r},${gg},${b})`, fontFamily: fam || (line.font.mono ? 'monospace' : line.font.serif ? 'serif' : 'sans-serif'),
      fontWeight: fam ? 'normal' : line.font.bold ? '700' : '400', fontStyle: fam ? 'normal' : line.font.italic ? 'italic' : 'normal',
      transform: `rotate(${g.theta}rad) translateY(${-g.asc}px)`,
      background: this._sampleBg(i, Math.max(1, g.ox - 3), g.oy - g.h * 0.3),
    });
    this.pageEls[i].ov.appendChild(ed);
    this.editor = { el: ed, line, page: i, done: false };
    ed.focus();
    const sel = getSelection();
    const range = document.createRange();
    range.selectNodeContents(ed);
    sel.removeAllRanges();
    sel.addRange(range);
    ed.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); this.closeEditor(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); this.closeEditor(false); }
    });
    ed.addEventListener('blur', () => this.closeEditor(true));
    ed.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  }

  closeEditor(commit) {
    const e = this.editor;
    if (!e || e.done) return;
    e.done = true;
    this.editor = null;
    const text = e.el.textContent.replace(/\n/g, ' ');
    e.el.remove();
    if (commit && text !== e.line.text) this.app.applyLineText(e.line, text);
  }

  // ---------- imágenes detectadas ----------
  _imageDown(ev, i, k, hitEl) {
    if (this.app.tool !== 'select' || ev.button !== 0) return;
    ev.stopPropagation();
    ev.preventDefault();
    // imágenes superpuestas bajo el puntero, de arriba hacia abajo
    const stack = document.elementsFromPoint(ev.clientX, ev.clientY)
      .filter((e) => e.classList.contains('hit') && e.classList.contains('image') && this.pageEls[i].ov.contains(e))
      .map((e) => +e.dataset.k);
    const cur = this.app.sel;
    const wasSel = cur?.kind === 'image' && cur.page === i && stack.includes(cur.idx);
    const target = wasSel ? cur.idx : (stack[0] ?? k);
    this.app.select({ kind: 'image', page: i, idx: target });
    const im = this.doc.analysis.pages[i].images[target];
    const el0 = this.pageEls[i].ov.querySelector(`.hit.image[data-k="${target}"]`) || hitEl;
    const sx = ev.clientX, sy = ev.clientY;
    const startRect = { left: el0.offsetLeft, top: el0.offsetTop };
    let moved = false;
    const move = (e) => {
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      const el = this.pageEls[i].ov.querySelector(`.hit.image[data-k="${target}"]`) || el0;
      el.style.left = `${startRect.left + dx}px`;
      el.style.top = `${startRect.top + dy}px`;
      this._dragDelta = [dx, dy];
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) {
        // segundo clic en el mismo punto: pasa a la imagen de abajo
        if (wasSel && stack.length > 1) this.app.select({ kind: 'image', page: i, idx: stack[(stack.indexOf(target) + 1) % stack.length] });
        return;
      }
      const [dx, dy] = this._dragDelta;
      const a = this.vp(i);
      const p0 = a.convertToPdfPoint(0, 0), p1 = a.convertToPdfPoint(dx, dy);
      this.app.moveImage(i, target, [im.ctm[0], im.ctm[1], im.ctm[2], im.ctm[3], im.ctm[4] + p1[0] - p0[0], im.ctm[5] + p1[1] - p0[1]]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  _showImageHandles(i) {
    const sel = this.app.sel;
    if (!sel || sel.kind !== 'image') return;
    const im = this.doc.analysis?.pages[i]?.images[sel.idx];
    if (!im || im.ctm[1] !== 0 || im.ctm[2] !== 0 || im.ctm[0] <= 0 || im.ctm[3] <= 0) return;
    const hit = this.pageEls[i].ov.querySelector(`.hit.image[data-k="${sel.idx}"]`);
    if (!hit) return;
    const ov = this.pageEls[i].ov;
    const rot = this.doc.pdfPages[i].rotate;
    if (rot % 360 !== 0) return;
    const pos = { nw: [0, 0], ne: [1, 0], sw: [0, 1], se: [1, 1] };
    for (const [name, [fx, fy]] of Object.entries(pos)) {
      const hd = document.createElement('div');
      hd.className = 'handle';
      hd.style.cursor = name === 'nw' || name === 'se' ? 'nwse-resize' : 'nesw-resize';
      hd.style.left = `${hit.offsetLeft + fx * hit.offsetWidth - 5}px`;
      hd.style.top = `${hit.offsetTop + fy * hit.offsetHeight - 5}px`;
      hd.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        const x0 = hit.offsetLeft, y0 = hit.offsetTop, w0 = hit.offsetWidth, h0 = hit.offsetHeight;
        const sx = ev.clientX, sy = ev.clientY;
        let box = [x0, y0, w0, h0];
        const move = (e) => {
          let dx = e.clientX - sx, dy = e.clientY - sy;
          const ratio = w0 / h0;
          if (!e.shiftKey) { // proporcional por defecto
            const sgnx = fx ? 1 : -1, sgny = fy ? 1 : -1;
            const d = (dx * sgnx + dy * sgny * ratio) / 2;
            dx = d * sgnx; dy = (d * sgny) / ratio;
          }
          let nx = x0, ny = y0, nw = w0, nh = h0;
          if (fx) nw = Math.max(8, w0 + dx); else { nw = Math.max(8, w0 - dx); nx = x0 + w0 - nw; }
          if (fy) nh = Math.max(8, h0 + dy); else { nh = Math.max(8, h0 - dy); ny = y0 + h0 - nh; }
          box = [nx, ny, nw, nh];
          Object.assign(hit.style, { left: `${nx}px`, top: `${ny}px`, width: `${nw}px`, height: `${nh}px` });
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          const a = this.vp(i);
          const p0 = a.convertToPdfPoint(box[0], box[1] + box[3]);
          const p1 = a.convertToPdfPoint(box[0] + box[2], box[1]);
          this.app.moveImage(i, sel.idx, [p1[0] - p0[0], 0, 0, p1[1] - p0[1], p0[0], p0[1]]);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      ov.appendChild(hd);
    }
  }

  // ---------- campos de formulario ----------
  _buildFields(i, vp, ov) {
    const fields = this.doc.inspection?.fields || [];
    for (const f of fields) {
      f.widgets.forEach((w, wi) => {
        if (w.page !== i) return;
        const [x0, y0] = vp.convertToViewportPoint(w.rect[0], w.rect[1]);
        const [x1, y1] = vp.convertToViewportPoint(w.rect[2], w.rect[3]);
        let inp;
        if (f.type === 'TextField') {
          inp = document.createElement('input');
          inp.type = 'text';
          inp.value = f.value ?? '';
          inp.addEventListener('change', () => this.app.setField(f.name, 'text', inp.value));
        } else if (f.type === 'CheckBox') {
          inp = document.createElement('input');
          inp.type = 'checkbox';
          inp.className = 'check';
          inp.checked = !!f.value;
          inp.addEventListener('change', () => this.app.setField(f.name, 'check', inp.checked));
        } else if (f.type === 'Dropdown' || f.type === 'OptionList') {
          inp = document.createElement('select');
          for (const op of f.options || []) {
            const o = document.createElement('option');
            o.value = o.textContent = op;
            inp.appendChild(o);
          }
          inp.value = Array.isArray(f.value) ? f.value[0] ?? '' : f.value ?? '';
          inp.addEventListener('change', () => this.app.setField(f.name, 'select', inp.value));
        } else if (f.type === 'RadioGroup') {
          inp = document.createElement('input');
          inp.type = 'radio';
          inp.className = 'check';
          inp.checked = !!f.options && f.options[wi] === f.value;
          inp.addEventListener('change', () => this.app.setField(f.name, 'radio', f.options?.[wi]));
        } else return;
        if (f.readOnly) inp.disabled = true;
        inp.classList.add('field');
        inp.title = `${f.name} (${f.type})`;
        Object.assign(inp.style, { left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` });
        inp.addEventListener('pointerdown', (e) => e.stopPropagation());
        ov.appendChild(inp);
      });
    }
  }

  // ---------- objetos añadidos ----------
  _objEl(o) {
    const el = buildObjectEl(o, this.zoom, this.app.assets);
    el.addEventListener('pointerdown', (ev) => this._objDown(ev, o, el));
    if (o.type === 'text') el.addEventListener('dblclick', () => this.editObjText(o.id));
    if (this.app.sel?.kind === 'obj' && this.app.sel.id === o.id) el.classList.add('sel');
    return el;
  }

  objEl(id) { return this.pagesEl.querySelector(`.obj[data-id="${id}"]`); }

  redrawObject(o) {
    const old = this.objEl(o.id);
    if (!old) return;
    const el = this._objEl(o);
    old.replaceWith(el);
    if (this.app.sel?.kind === 'obj' && this.app.sel.id === o.id) this.showObjHandles();
  }

  _objDown(ev, o, el) {
    if (this.app.tool !== 'select' || ev.button !== 0) return;
    if (ev.target.isContentEditable) return;
    ev.stopPropagation();
    this.app.select({ kind: 'obj', id: o.id });
    const sx = ev.clientX, sy = ev.clientY, ox = o.x, oy = o.y;
    let moved = false;
    const move = (e) => {
      const dx = (e.clientX - sx) / this.zoom, dy = (e.clientY - sy) / this.zoom;
      if (!moved && Math.hypot(dx, dy) * this.zoom < 3) return;
      moved = true;
      o.x = ox + dx; o.y = oy + dy;
      const cur = this.objEl(o.id);
      setBox(cur, o, this.zoom);
      this.showObjHandles();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) this.app.objectsChanged('Move object');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  showObjHandles() {
    for (const p of this.pageEls) p.ov.querySelectorAll('.handle, .selbox').forEach((e) => e.remove());
    const sel = this.app.sel;
    if (sel?.kind !== 'obj') return;
    const o = this.app.store.items.find((x) => x.id === sel.id);
    if (!o) return;
    const el = this.objEl(o.id);
    if (!el) return;
    el.classList.add('sel');
    const ov = this.pageEls[o.page].ov;
    const z = this.zoom;
    const addHandle = (cx, cy, cursor, onDrag) => {
      const hd = document.createElement('div');
      hd.className = 'handle';
      hd.style.cursor = cursor;
      hd.style.left = `${cx - 5}px`;
      hd.style.top = `${cy - 5}px`;
      hd.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        const sx = ev.clientX, sy = ev.clientY;
        const snap = JSON.parse(JSON.stringify(o));
        const move = (e) => {
          onDrag((e.clientX - sx) / z, (e.clientY - sy) / z, snap, e);
          this.redrawObject(o);
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          this.app.objectsChanged('Change object');
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      ov.appendChild(hd);
    };
    if (o.type === 'line' || o.type === 'arrow') {
      const pts = [['p1', 'p1'], ['p2', 'p2']];
      for (const [k] of pts) {
        addHandle((o.x + o[k][0]) * z, (o.y + o[k][1]) * z, 'crosshair', (dx, dy, snap) => {
          const abs = [snap.x + snap[k][0] + dx, snap.y + snap[k][1] + dy];
          const other = k === 'p1' ? 'p2' : 'p1';
          const oa = [snap.x + snap[other][0], snap.y + snap[other][1]];
          o.x = Math.min(abs[0], oa[0]); o.y = Math.min(abs[1], oa[1]);
          o[k] = [abs[0] - o.x, abs[1] - o.y];
          o[other] = [oa[0] - o.x, oa[1] - o.y];
          refit(o);
        });
      }
    } else if (['rect', 'ellipse', 'highlight', 'whiteout', 'redact', 'image', 'link'].includes(o.type)) {
      const corners = { nw: [0, 0], ne: [1, 0], sw: [0, 1], se: [1, 1] };
      for (const [name, [fx, fy]] of Object.entries(corners)) {
        addHandle((o.x + fx * o.w) * z, (o.y + fy * o.h) * z, name === 'nw' || name === 'se' ? 'nwse-resize' : 'nesw-resize', (dx, dy, snap, e) => {
          const ratio = snap.w / snap.h;
          if (o.type === 'image' && !e.shiftKey) {
            const sgnx = fx ? 1 : -1, sgny = fy ? 1 : -1;
            const d = (dx * sgnx + dy * sgny * ratio) / 2;
            dx = d * sgnx; dy = (d * sgny) / ratio;
          }
          let nx = snap.x, ny = snap.y, nw = snap.w, nh = snap.h;
          if (fx) nw = Math.max(4, snap.w + dx); else { nw = Math.max(4, snap.w - dx); nx = snap.x + snap.w - nw; }
          if (fy) nh = Math.max(4, snap.h + dy); else { nh = Math.max(4, snap.h - dy); ny = snap.y + snap.h - nh; }
          o.x = nx; o.y = ny; o.w = nw; o.h = nh;
        });
      }
    }
  }

  editObjText(id) {
    const o = this.app.store.items.find((x) => x.id === id);
    const el = this.objEl(id);
    if (!o || !el) return;
    const t = el.querySelector('.txt');
    t.contentEditable = 'plaintext-only';
    t.focus();
    const r = document.createRange();
    r.selectNodeContents(t);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    const finish = () => {
      t.contentEditable = 'false';
      const text = t.innerText.replace(/\n$/, '');
      if (!text.trim()) { this.app.deleteObject(id); return; }
      if (text !== o.text) { o.text = text; this.app.objectsChanged('Edit added text'); }
      this.redrawObject(o);
    };
    t.addEventListener('blur', finish, { once: true });
    t.addEventListener('keydown', (e) => { if (e.key === 'Escape') t.blur(); e.stopPropagation(); });
  }

  // ---------- herramientas de dibujo ----------
  _bindPage(el, i) {
    el.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      const tool = this.app.tool;
      if (tool === 'select') {
        if (ev.target.closest('.hit, .obj, .field, .handle, .editor')) return;
        this.app.select(null);
        return;
      }
      if (!DRAW_TOOLS.has(tool)) return;
      ev.preventDefault();
      this._startDraw(ev, i, el, tool);
    });
  }

  _pt(ev, el) {
    const r = el.getBoundingClientRect();
    return [(ev.clientX - r.left) / this.zoom, (ev.clientY - r.top) / this.zoom];
  }

  _startDraw(ev, i, pageEl, tool) {
    const [x0, y0] = this._pt(ev, pageEl);
    const app = this.app;
    if (tool === 'text') {
      const o = createObject('text', i, x0, y0, 0, 0, { color: app.style.color, size: app.style.fontSize, font: app.style.font });
      o.text = t('obj.defaultText');
      app.addObject(o, 'Add text');
      this.editObjText(o.id);
      app.setTool('select');
      return;
    }
    if (tool === 'image' || tool === 'sign') {
      app.placeAsset(i, x0, y0, tool);
      return;
    }
    const color = tool === 'highlight' ? app.style.highlight : app.style.color;
    const o = createObject(tool === 'draw' ? 'draw' : tool, i, x0, y0, 0, 0, {});
    if (['rect', 'ellipse'].includes(tool)) { o.stroke = app.style.color; o.width = app.style.width; o.fill = app.style.fillOn ? app.style.fill : ''; }
    if (['line', 'arrow', 'draw'].includes(tool)) { o.stroke = app.style.color; o.width = app.style.width; }
    if (tool === 'highlight') o.fill = color;
    if (tool === 'draw') o.pts = [[0, 0]];
    app.store.items.push(o);
    const ov = this.pageEls[i].ov;
    let el = this._objEl(o);
    ov.appendChild(el);
    const move = (e) => {
      const [x, y] = this._pt(e, pageEl);
      if (tool === 'draw') {
        o.pts.push([x - x0, y - y0]);
      } else if (tool === 'line' || tool === 'arrow') {
        let ex = x, ey = y;
        if (e.shiftKey) { const ang = Math.round(Math.atan2(y - y0, x - x0) / (Math.PI / 4)) * (Math.PI / 4); const len = Math.hypot(x - x0, y - y0); ex = x0 + len * Math.cos(ang); ey = y0 + len * Math.sin(ang); }
        o.x = Math.min(x0, ex); o.y = Math.min(y0, ey); o.w = Math.abs(ex - x0); o.h = Math.abs(ey - y0);
        o.p1 = [x0 - o.x, y0 - o.y]; o.p2 = [ex - o.x, ey - o.y];
      } else {
        o.x = Math.min(x0, x); o.y = Math.min(y0, y); o.w = Math.abs(x - x0); o.h = Math.abs(y - y0);
      }
      if (['line', 'arrow'].includes(tool)) { const t = { ...o }; refit(t); Object.assign(o, t); }
      if (tool === 'draw') { o.x = x0; o.y = y0; const t = { ...o, pts: o.pts.map((p) => [...p]) }; refit(t); o._tmp = t; }
      const view = tool === 'draw' ? o._tmp : o;
      const n = buildObjectEl(view, this.zoom, app.assets);
      n.addEventListener('pointerdown', (e2) => this._objDown(e2, o, n));
      el.replaceWith(n);
      el = n;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (tool === 'draw' && o._tmp) { Object.assign(o, { x: o._tmp.x, y: o._tmp.y, w: o._tmp.w, h: o._tmp.h, pts: o._tmp.pts }); delete o._tmp; }
      const tooSmall = tool === 'draw' ? o.pts.length < 2 : (tool === 'line' || tool === 'arrow' ? Math.hypot(o.p2[0] - o.p1[0], o.p2[1] - o.p1[1]) < 3 : o.w < 3 && o.h < 3);
      app.store.items.splice(app.store.items.indexOf(o), 1);
      el.remove();
      if (tooSmall) return;
      if (tool === 'link') { app.askLinkUrl(o); return; }
      app.addObject(o, 'Add object');
      if (tool !== 'draw') app.setTool('select');
      app.select({ kind: 'obj', id: o.id });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
}
