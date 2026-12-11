// Controlador del documento: PDF de trabajo (pdf-lib), render (pdf.js), historial y exportación.
import * as pdfjs from 'pdfjs';
import { PDFDocument } from 'pdf-lib';
import { analyzeDocument } from '../core/analyze.js';
import { inspectDocument } from '../core/inspect.js';
import { EditSession } from '../core/edit.js';

const base = new URL('../../vendor/pdfjs/', import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';

const PDFJS_OPTS = {
  cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/',
  iccUrl: base + 'iccs/', isEvalSupported: false, enableXfa: false, verbosity: 0,
};
const HISTORY_MAX = 40;

export class DocController extends EventTarget {
  constructor(store) {
    super();
    this.store = store; // {items, assets}
    this.customFonts = [];
    this._lock = Promise.resolve();
    this.reset();
  }

  reset() {
    this.name = '';
    this.bytes = null;
    this.lib = null;
    this.analysis = null;
    this.inspection = null;
    this.pdfDoc = null;
    this.pdfPages = [];
    this.history = [];
    this.hIndex = -1;
    this.readOnly = false;
    this.readOnlyReason = '';
    this.rev = 0;
  }

  get loaded() { return !!this.pdfDoc; }
  get pageCount() { return this.pdfPages.length; }

  async open(bytes, name) {
    this.reset();
    this.store.items.length = 0;
    this.name = name;
    this.bytes = bytes;
    try {
      this.lib = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (e) {
      if (/encrypted/i.test(e.message)) {
        this.readOnly = true;
        this.readOnlyReason = 'El PDF está cifrado: se puede ver pero no editar.';
        this.lib = null;
      } else throw new Error('No se pudo leer el PDF: ' + e.message);
    }
    await this._loadViewer();
    if (this.lib) this._analyze();
    this.history = [this._snapshot('Abrir')];
    this.hIndex = 0;
    this.emit('open');
  }

  async _loadViewer() {
    const old = this.task;
    const task = pdfjs.getDocument({ data: this.bytes.slice(), ...PDFJS_OPTS });
    this.task = task;
    this.pdfDoc = await task.promise;
    old?.destroy?.().catch?.(() => {});
    this.pdfPages = [];
    for (let i = 1; i <= this.pdfDoc.numPages; i++) this.pdfPages.push(await this.pdfDoc.getPage(i));
  }

  _analyze() {
    this.analysis = analyzeDocument(this.lib);
    this.inspection = inspectDocument(this.lib, this.analysis, {
      pdfVersion: new TextDecoder('latin1').decode(this.bytes.subarray(0, 8)).replace(/^%PDF-/, '').trim(),
      encrypted: this.readOnly, byteLength: this.bytes.length,
    });
  }

  _snapshot(label) {
    return { label, bytes: this.bytes, items: structuredClone(this.store.items) };
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  get canUndo() { return this.hIndex > 0; }
  get canRedo() { return this.hIndex < this.history.length - 1; }

  /** Guarda el estado actual del lienzo (objetos añadidos) en el historial sin tocar el PDF. */
  pushObjectsState(label) {
    this.history = this.history.slice(0, this.hIndex + 1);
    this.history.push(this._snapshot(label));
    if (this.history.length > HISTORY_MAX) this.history.shift();
    this.hIndex = this.history.length - 1;
    this.emit('history');
  }

  /**
   * Aplica una edición al contenido del PDF. fn(session, analysis, lib) puede ser async.
   * Devuelve lo que devuelva fn.
   */
  _serial(run) {
    const next = this._lock.then(run, run);
    this._lock = next.catch(() => {});
    return next;
  }

  async mutate(label, fn, sessionOpts = {}) {
    return this._serial(async () => {
      if (this.readOnly || !this.lib) throw new Error(this.readOnlyReason || 'El documento es de solo lectura');
      const session = new EditSession(this.lib, this.analysis, { customFont: (f, t, forced) => this._customFont(f, t, forced), ...sessionOpts });
      const result = await fn(session, this.analysis, this.lib);
      await session.commit();
      await this._persist(label);
      return result;
    });
  }

  /** Cambios directos sobre pdf-lib (páginas, formularios, metadatos). */
  async mutateLib(label, fn) {
    return this._serial(async () => {
      if (this.readOnly || !this.lib) throw new Error(this.readOnlyReason || 'El documento es de solo lectura');
      const result = await fn(this.lib);
      await this._persist(label);
      return result;
    });
  }

  async _persist(label) {
    this.bytes = await this.lib.save({ useObjectStreams: false });
    this.lib = await PDFDocument.load(this.bytes, { updateMetadata: false });
    await this._loadViewer();
    this._analyze();
    this.rev++;
    this.history = this.history.slice(0, this.hIndex + 1);
    this.history.push(this._snapshot(label));
    if (this.history.length > HISTORY_MAX) this.history.shift();
    this.hIndex = this.history.length - 1;
    this.emit('change', { label });
    this.emit('history');
  }

  async _restore(snap) {
    if (snap.bytes === this.bytes) {
      this.store.items.splice(0, this.store.items.length, ...structuredClone(snap.items));
      this.emit('objects');
      this.emit('history');
      return;
    }
    this.bytes = snap.bytes;
    if (!this.readOnly) this.lib = await PDFDocument.load(this.bytes, { updateMetadata: false });
    await this._loadViewer();
    if (this.lib) this._analyze();
    this.store.items.splice(0, this.store.items.length, ...structuredClone(snap.items));
    this.rev++;
    this.emit('change', { label: 'restore' });
    this.emit('history');
  }

  undo() { return this._serial(async () => { if (this.canUndo) { this.hIndex--; await this._restore(this.history[this.hIndex]); } }); }
  redo() { return this._serial(async () => { if (this.canRedo) { this.hIndex++; await this._restore(this.history[this.hIndex]); } }); }

  async _customFont(font, text, forced) {
    const chosen = forced?.custom ? this.customFonts.find((f) => f.id === forced.custom) : this.customFonts.find((f) => f.autoFor === font.baseFont);
    if (!chosen) return null;
    if (!chosen.pdfFonts) chosen.pdfFonts = new WeakMap();
    let pf = chosen.pdfFonts.get(this.lib);
    if (!pf) {
      this.lib.registerFontkit((await import('@pdf-lib/fontkit')).default);
      pf = await this.lib.embedFont(chosen.bytes, { subset: true });
      chosen.pdfFonts.set(this.lib, pf);
    }
    return { pdfFont: pf, name: chosen.name };
  }
}
