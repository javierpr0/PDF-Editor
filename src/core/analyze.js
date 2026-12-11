// Análisis de documento: por página, líneas de texto editables, imágenes, vectores.
import { createAnalysis, interpret } from './interp.js';
import { PDFDict, PDFArray, PDFStream, PDFRef, IDENT, dget, resolve, streamBytes, arrNums, N } from './pdfutil.js';

/** Bytes del content stream de una página (todos los streams concatenados). */
export function pageContentBytes(doc, page) {
  const ctx = doc.context;
  const contents = resolve(ctx, page.node.get(N('Contents')));
  const streams = [];
  if (contents instanceof PDFStream) streams.push(contents);
  else if (contents instanceof PDFArray) {
    for (let k = 0; k < contents.size(); k++) {
      const s = resolve(ctx, contents.get(k));
      if (s instanceof PDFStream) streams.push(s);
    }
  }
  const parts = streams.map((s) => streamBytes(ctx, s) || new Uint8Array());
  const total = parts.reduce((a, p) => a + p.length + 1, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
    out[o++] = 10;
  }
  return out;
}

const dot = (ax, ay, bx, by) => ax * bx + ay * by;

/** Agrupa segmentos de texto contiguos del mismo stream en líneas editables. */
function groupLines(segments, pageIndex) {
  const lines = [];
  let cur = null;
  const endOf = (s) => [s.origin[0] + Math.cos(s.angle) * s.width, s.origin[1] + Math.sin(s.angle) * s.width];
  for (const s of segments) {
    if (!s.text.length && !s.glyphs.length) continue;
    let join = false;
    if (cur) {
      const p = cur.segs[cur.segs.length - 1];
      if (p.inst === s.inst && p.font === s.font && Math.abs(p.sizeEff - s.sizeEff) < 0.05 * p.sizeEff + 0.01
        && Math.abs(p.angle - s.angle) < 0.01 && p.renderMode === s.renderMode) {
        const cx = Math.cos(s.angle), cy = Math.sin(s.angle);
        const e = endOf(p);
        const dx = s.origin[0] - e[0], dy = s.origin[1] - e[1];
        const along = dot(dx, dy, cx, cy), across = dot(dx, dy, -cy, cx);
        if (Math.abs(across) < 0.15 * s.sizeEff && along > -0.3 * s.sizeEff && along < 1.0 * s.sizeEff) {
          cur.gaps.push(along);
          join = true;
        }
      }
    }
    if (!join) {
      cur = { segs: [], gaps: [] };
      lines.push(cur);
    }
    cur.segs.push(s);
  }
  return lines
    .map((l, i) => buildLine(l, pageIndex, i))
    .filter((l) => l.text.trim().length > 0 || l.segs.some((s) => s.glyphs.length));
}

function buildLine(l, pageIndex, i) {
  const segs = l.segs;
  const first = segs[0];
  let text = '';
  segs.forEach((s, k) => {
    if (k > 0) {
      const gap = l.gaps[k - 1];
      if (gap > 0.12 * first.sizeEff && !text.endsWith(' ') && !s.text.startsWith(' ')) text += ' ';
    }
    text += s.text;
  });
  const last = segs[segs.length - 1];
  const c = Math.cos(first.angle), sn = Math.sin(first.angle);
  const endX = last.origin[0] + Math.cos(last.angle) * last.width;
  const endY = last.origin[1] + Math.sin(last.angle) * last.width;
  const size = first.sizeEff;
  const asc = 0.8 * size, desc = 0.22 * size;
  const corners = [
    [first.origin[0] - sn * -desc, first.origin[1] + c * -desc],
    [endX - sn * -desc, endY + c * -desc],
    [endX - sn * asc, endY + c * asc],
    [first.origin[0] - sn * asc, first.origin[1] + c * asc],
  ];
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
  return {
    id: `p${pageIndex}-l${i}`, page: pageIndex, segs, text,
    font: first.font, size, fill: first.fill, angle: first.angle, origin: first.origin, end: [endX, endY],
    width: Math.hypot(endX - first.origin[0], endY - first.origin[1]),
    bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    renderMode: first.renderMode, inst: first.inst,
    editable: !first.font.readonly && first.renderMode !== 3 && !text.includes('\uFFFD'),
    reason: first.font.readonly ? first.font.reason : first.renderMode === 3 ? 'Texto invisible (capa OCR)'
      : text.includes('\uFFFD') ? 'La fuente no trae tabla de caracteres (ToUnicode): no se puede editar con seguridad' : null,
  };
}

/**
 * Analiza todo el documento. Hace dos cosas con el análisis completo de fuentes:
 * `usedCodes` recoge los glifos existentes en cada fuente a lo largo del documento.
 */
export function analyzeDocument(doc) {
  const ctx = doc.context;
  const an = createAnalysis(ctx);
  const pages = doc.getPages().map((page, index) => {
    const bytes = pageContentBytes(doc, page);
    const resources = page.node.Resources() || ctx.obj({});
    const inst = { key: `page:${index}`, bytes, resources, baseCtm: IDENT.slice(), parent: null, formRef: null, stream: null, page: index };
    const out = { segments: [], images: [], paths: [], forms: [] };
    interpret(an, inst, out);
    // Segmentos anidados ya vienen en out porque comparten acumulador
    return { index, page, inst, ...out };
  });
  // Las líneas se agrupan después de visitar todo el documento (usedCodes completo)
  for (const p of pages) {
    p.lines = groupLines(p.segments, p.index);
    p.size = p.page.getSize();
  }
  return { doc, an, pages };
}
