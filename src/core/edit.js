// Edición del contenido existente: texto (en sitio o con fuente sustituta), imágenes y vectores.
// Las ediciones se acumulan por instancia de content stream y se aplican en commit().
import {
  PDFOperator, PDFName, PDFNumber, PDFHexString, StandardFonts, setFillingRgbColor, setFontAndSize,
  setTextMatrix, showText, beginText, endText, pushGraphicsState, popGraphicsState, PDFRawStream,
} from 'pdf-lib';
import { applyEdits, toHex, num } from './tokenizer.js';
import { Encodings } from '@pdf-lib/standard-fonts';
import { standardFamily, standardFontName } from './fonts.js';
import { N, PDFDict, PDFArray, PDFRef, dget, invert, multiply } from './pdfutil.js';

const canWinAnsi = (text) => [...text].every((ch) => Encodings.WinAnsi.canEncodeUnicodeCodePoint(ch.codePointAt(0)));

/** Elige la variante estándar más cercana a la fuente original. */
export function pickStandard(font) {
  const family = font.family && font.family !== 'Symbol' && font.family !== 'ZapfDingbats'
    ? font.family
    : font.mono ? 'Courier' : font.serif ? 'Times' : 'Helvetica';
  return standardFontName(family, font.bold, font.italic);
}

export class EditSession {
  /**
   * @param doc PDFDocument de pdf-lib
   * @param analysis resultado de analyzeDocument(doc)
   * @param opts {customFont?: async (font, text) => PDFFont|null}  fuente sustituta con más cobertura
   */
  constructor(doc, analysis, opts = {}) {
    this.doc = doc;
    this.an = analysis.an;
    this.analysis = analysis;
    this.opts = opts;
    this.edits = new Map(); // inst -> [{start,end,text}]
    this.appends = []; // {page, ...}
    this.stdCache = new Map();
    this.warnings = [];
  }

  _edit(inst, e) {
    if (!this.edits.has(inst)) this.edits.set(inst, []);
    this.edits.get(inst).push(e);
  }

  _blankSeg(seg) {
    const empty = seg.op === 'TJ' ? '[]' : '<>';
    this._edit(seg.inst, { start: seg.argSpan[0], end: seg.argSpan[1], text: empty });
  }

  _writeSeg(seg, bytes) {
    const hex = toHex(bytes);
    this._edit(seg.inst, { start: seg.argSpan[0], end: seg.argSpan[1], text: seg.op === 'TJ' ? `[${hex}]` : hex });
  }

  /** Cambia el texto de una línea. Devuelve {mode, warnings}. */
  async setLineText(line, newText) {
    return this.restyleLine(line, { text: newText });
  }

  deleteLine(line) {
    for (const s of line.segs) this._blankSeg(s);
  }

  /**
   * opts: {text, dx, dy} en espacio de página. Si solo cambia el texto y la fuente tiene los glifos,
   * reescribe el operador original. En otro caso quita el original y dibuja encima.
   */
  async restyleLine(line, { text = line.text, dx = 0, dy = 0, color = null, size = null, font = null } = {}) {
    if (!line.editable) throw new Error(line.reason || 'Línea no editable');
    const textChanged = text !== line.text;
    const moved = dx !== 0 || dy !== 0;
    const restyled = !!color || !!size || !!font;
    if (!textChanged && !moved && !restyled) return { mode: 'none', warnings: [] };
    const warnings = [];
    const enc = line.font.encode(text);

    if (enc.bytes && !moved && !restyled) {
      this._writeSeg(line.segs[0], enc.bytes);
      for (const s of line.segs.slice(1)) this._blankSeg(s);
      const w = line.font.widthOfText(text);
      if (w !== null && w * line.segs[0].sizeEff > line.width * 1.02 + 1) {
        warnings.push('El texto nuevo es más ancho que el original y puede pisar lo que sigue.');
      }
      return { mode: 'in-place', warnings };
    }

    // Fuentes que no traen glifo de espacio (LaTeX y similares): se emula con un ajuste de TJ
    if (!enc.bytes && !moved && !restyled && enc.missing.every((c) => c === ' ') && ['Tj', 'TJ'].includes(line.segs[0].op)) {
      const words = text.split(/( +)/);
      const parts = [];
      let ok = true;
      for (const w of words) {
        if (!w) continue;
        if (/^ +$/.test(w)) { parts.push(num(-250 * w.length)); continue; }
        const r = line.font.encode(w);
        if (!r.bytes) { ok = false; break; }
        parts.push(toHex(r.bytes));
      }
      if (ok) {
        const o0 = line.segs[0].inst.ops[line.segs[0].opIndex];
        this._edit(line.segs[0].inst, { start: o0.start, end: o0.end, text: `[${parts.join(' ')}] TJ` });
        for (const s of line.segs.slice(1)) this._blankSeg(s);
        return { mode: 'in-place', warnings };
      }
    }

    // Quitar original y dibujar encima
    for (const s of line.segs) this._blankSeg(s);
    const first = line.segs[0];
    const matrix = first.matrix.slice();
    matrix[4] += dx;
    matrix[5] += dy;
    const fill = color || first.fill;
    const fontSize = size ? size / (first.sizeEff / first.size) : first.size;

    if (enc.bytes && !font) {
      this.appends.push({
        kind: 'raw', page: line.page, fontRef: line.font.ref, fontKey: line.font.key, size: fontSize, matrix, bytes: enc.bytes,
        fill, Th: first.Th, Tc: first.Tc, Tw: first.Tw, rise: first.rise,
      });
      return { mode: moved ? 'moved' : 'restyled', warnings };
    }

    // Fuente sustituta
    const sub = await this._substitute(line.font, text, font);
    if (sub.lossy) warnings.push(`Se reemplazaron caracteres que la fuente "${sub.name}" no tiene.`);
    this.appends.push({
      kind: 'pdffont', page: line.page, pdfFont: sub.pdfFont, text: sub.text, size: fontSize, matrix, fill, Th: first.Th, rise: first.rise,
    });
    warnings.push(`Se usó ${sub.name} porque la fuente original no tiene todos los caracteres.`);
    return { mode: 'substituted', warnings, substitute: sub.name };
  }

  async _substitute(font, text, forced) {
    if (this.opts.customFont) {
      const f = await this.opts.customFont(font, text, forced);
      if (f) return { pdfFont: f.pdfFont, name: f.name, text, lossy: false };
    }
    const stdName = forced?.standard || pickStandard(font);
    let pdfFont = this.stdCache.get(stdName);
    if (!pdfFont) {
      pdfFont = await this.doc.embedFont(StandardFonts[stdName.replace(/-/g, '')] || stdName);
      this.stdCache.set(stdName, pdfFont);
    }
    let out = text;
    let lossy = false;
    if (!canWinAnsi(text)) {
      out = [...text].map((ch) => (Encodings.WinAnsi.canEncodeUnicodeCodePoint(ch.codePointAt(0)) ? ch : ((lossy = true), '?'))).join('');
    }
    return { pdfFont, name: stdName, text: out, lossy };
  }

  // ---------- Imágenes ----------
  deleteImage(img) {
    this._edit(img.inst, { start: img.span[0], end: img.span[1], text: '' });
  }

  /** Reubica una imagen a una nueva matriz de página [a b c d e f]. */
  placeImage(img, N_) {
    const delta = multiply(N_, invert(img.ctm));
    const cm = `q ${delta.map(num).join(' ')} cm `;
    this._edit(img.inst, { start: img.span[0], end: img.span[0], text: cm });
    this._edit(img.inst, { start: img.span[1], end: img.span[1], text: ' Q' });
  }

  // ---------- Censura ----------
  /**
   * Elimina del contenido el texto que toca el rectángulo [x0,y0,x1,y1] (espacio de página) y las
   * imágenes casi totalmente cubiertas. El texto se quita por glifo si el operador lo permite.
   */
  redactRect(pageIndex, rect) {
    const pg = this.analysis.pages[pageIndex];
    const hit = (b) => b[0] < rect[2] && b[2] > rect[0] && b[1] < rect[3] && b[3] > rect[1];
    for (const seg of pg.segments) {
      if (seg.renderMode === 3 && !seg.glyphs.length) continue;
      const c = Math.cos(seg.angle), s = Math.sin(seg.angle);
      const box = (x0, x1) => {
        const pts = [[x0, -0.22], [x1, -0.22], [x1, 0.82], [x0, 0.82]].map(([x, y]) => [
          seg.origin[0] + c * x * seg.scaleX - s * y * seg.sizeEff, seg.origin[1] + s * x * seg.scaleX + c * y * seg.sizeEff]);
        const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      };
      if (!hit(box(0, seg.advance))) continue;
      const font = seg.font;
      if (seg.op !== 'Tj' && seg.op !== 'TJ') { this._blankSeg(seg); continue; }
      // reconstruir como TJ conservando la posición de los glifos que se quedan
      const parts = [];
      let run = [];
      const flush = () => { if (run.length) { parts.push(toHex(Uint8Array.from(run))); run = []; } };
      let removedAny = false;
      for (const g of seg.glyphs) {
        if (g.adj !== undefined) { flush(); parts.push(String(g.adj)); continue; }
        if (hit(box(g.x0, g.x1))) {
          removedAny = true;
          flush();
          parts.push(num((-g.adv / (seg.size * seg.Th)) * 1000));
        } else run.push(...font.codeBytes(g.code));
      }
      flush();
      if (!removedAny) continue;
      const o = seg.inst.ops[seg.opIndex];
      this._edit(seg.inst, { start: o.start, end: o.end, text: `[${parts.join(' ')}] TJ` });
    }
    for (const im of pg.images) {
      const area = (im.bbox[2] - im.bbox[0]) * (im.bbox[3] - im.bbox[1]);
      const ix = Math.max(0, Math.min(im.bbox[2], rect[2]) - Math.max(im.bbox[0], rect[0]));
      const iy = Math.max(0, Math.min(im.bbox[3], rect[3]) - Math.max(im.bbox[1], rect[1]));
      if (area > 0 && (ix * iy) / area > 0.9) this.deleteImage(im);
    }
  }

  // ---------- Vectores ----------
  /** Quita un trazado: sustituye su operador de pintura por `n` (sin pintar). */
  deletePath(path) {
    const o = path.inst.ops[path.opIndex];
    this._edit(path.inst, { start: o.opStart, end: o.end, text: 'n' });
  }

  // ---------- Aplicar ----------
  async commit() {
    const { doc, an } = this;
    const ctx = doc.context;

    // 1) Clonar Form XObjects compartidos (arriba hacia abajo) para no tocar otras páginas
    const needed = new Set();
    for (const inst of this.edits.keys()) for (let p = inst; p; p = p.parent) needed.add(p);
    const depth = (i) => { let d = 0; for (let p = i.parent; p; p = p.parent) d++; return d; };
    const sorted = [...needed].sort((a, b) => depth(a) - depth(b));
    let cloneN = 0;
    for (const inst of sorted) {
      if (!inst.parent || !inst.formRef) continue;
      if ((an.formUse.get(inst.formRef.tag) || 0) <= 1) continue;
      const old = inst.stream;
      const entries = {};
      for (const [k, v] of old.dict.entries()) {
        const key = k.decodeText();
        if (['Length', 'Filter', 'DecodeParms', 'DL'].includes(key)) continue;
        entries[key] = v;
      }
      const clone = ctx.flateStream(inst.bytes, entries);
      const newRef = ctx.register(clone);
      const xo = dget(ctx, inst.parent.resources, 'XObject');
      const newName = `PEX${Date.now().toString(36)}${cloneN++}`;
      xo.set(N(newName), newRef);
      const parentOp = inst.parent.ops[inst.parentOp];
      const arg = parentOp.args[0];
      this._edit(inst.parent, { start: arg.s, end: arg.e, text: `/${newName}` });
      inst.targetRef = newRef;
    }

    // 2) Escribir streams editados
    for (const inst of needed) {
      const edits = this.edits.get(inst);
      if (!edits) continue;
      const bytes = applyEdits(inst.bytes, edits);
      if (!inst.parent) {
        const page = doc.getPages()[inst.page];
        const ref = ctx.register(ctx.flateStream(bytes));
        page.node.set(N('Contents'), ref);
      } else {
        const target = inst.targetRef || inst.formRef;
        const old = ctx.lookup(target);
        const entries = {};
        for (const [k, v] of old.dict.entries()) {
          const key = k.decodeText();
          if (['Length', 'Filter', 'DecodeParms', 'DL'].includes(key)) continue;
          entries[key] = v;
        }
        ctx.assign(target, ctx.flateStream(bytes, entries));
      }
    }

    // 3) Contenido nuevo (texto dibujado encima)
    const pages = doc.getPages();
    const fontNames = new Map();
    for (const a of this.appends) {
      const page = pages[a.page];
      const rgb = (a.fill || [0, 0, 0]).map((v) => Math.min(1, Math.max(0, v)));
      const ops = [pushGraphicsState(), beginText(), setFillingRgbColor(...rgb)];
      let fontName;
      if (a.kind === 'raw') {
        const k = `${a.page}:${a.fontKey}`;
        fontName = fontNames.get(k);
        if (!fontName) {
          fontName = page.node.newFontDictionary(`PEF${a.fontKey.replace(/\W/g, '')}`, a.fontRef);
          fontNames.set(k, fontName);
        }
      } else {
        fontName = page.node.newFontDictionary(a.pdfFont.name, a.pdfFont.ref);
      }
      ops.push(setFontAndSize(fontName, a.size));
      if (a.Th && a.Th !== 1) ops.push(PDFOperator.of('Tz', [PDFNumber.of(a.Th * 100)]));
      if (a.rise) ops.push(PDFOperator.of('Ts', [PDFNumber.of(a.rise)]));
      ops.push(setTextMatrix(...a.matrix));
      ops.push(showText(a.kind === 'raw' ? PDFHexString.of([...a.bytes].map((b) => b.toString(16).padStart(2, '0')).join('')) : a.pdfFont.encodeText(a.text)));
      ops.push(endText(), popGraphicsState());
      page.pushOperators(...ops);
    }
    this.edits.clear();
    this.appends = [];
  }
}

/**
 * Quita de la página las anotaciones y campos de formulario cuyo rectángulo toca `rect` (espacio PDF),
 * incluido el valor del campo. Se usa al censurar.
 */
export function redactAnnotations(lib, pageIndex, rect) {
  const ctx = lib.context;
  const page = lib.getPages()[pageIndex];
  const annots = dget(ctx, page.node, 'Annots');
  if (!(annots instanceof PDFArray)) return 0;
  let removed = 0;
  const form = lib.getForm();
  for (let k = annots.size() - 1; k >= 0; k--) {
    const a = ctx.lookup(annots.get(k));
    if (!(a instanceof PDFDict)) continue;
    const r = dget(ctx, a, 'Rect');
    if (!(r instanceof PDFArray) || r.size() < 4) continue;
    const n = [0, 1, 2, 3].map((i) => ctx.lookup(r.get(i)).asNumber());
    const bb = [Math.min(n[0], n[2]), Math.min(n[1], n[3]), Math.max(n[0], n[2]), Math.max(n[1], n[3])];
    if (!(bb[0] < rect[2] && bb[2] > rect[0] && bb[1] < rect[3] && bb[3] > rect[1])) continue;
    const field = form.getFields().find((f) => f.acroField.getWidgets().some((w) => w.dict === a));
    if (field) form.removeField(field);
    else annots.remove(k);
    removed++;
  }
  return removed;
}
