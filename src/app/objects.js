// Objetos añadidos por el usuario (texto, imágenes, formas, marcas). Viven en coordenadas de vista:
// puntos a zoom 1 con la rotación de la página aplicada y el eje Y hacia abajo.
// Se dibujan como DOM y se incorporan al PDF al exportar.
import {
  PDFDocument, StandardFonts, rgb, degrees, BlendMode, PDFName, PDFString, PDFArray, PDFNumber,
  pushGraphicsState, popGraphicsState, moveTo, lineTo, stroke, setLineWidth, setStrokingRgbColor, setLineCap, setLineJoin,
  LineCapStyle, LineJoinStyle, setGraphicsState,
} from 'pdf-lib';
import { Encodings } from '@pdf-lib/standard-fonts';

export const FONT_CSS = {
  Helvetica: '"Helvetica Neue", Helvetica, Arial, sans-serif',
  Times: '"Times New Roman", Times, serif',
  Courier: '"Courier New", Courier, monospace',
};
// ascenso y descenso (fracción del tamaño) para alinear la línea base entre DOM y PDF
const METRICS = { Helvetica: [0.905, 0.212], Times: [0.891, 0.216], Courier: [0.833, 0.3], custom: [0.9, 0.22] };
const LH = 1.2;

export const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#000000') || [0, '00', '00', '00'];
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
};
export const rgbToHex = (c) => '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');

let seq = 1;
export const newId = () => `o${Date.now().toString(36)}${seq++}`;

export function createObject(type, page, x, y, w = 0, h = 0, extra = {}) {
  const base = { id: newId(), type, page, x, y, w, h };
  const defaults = {
    text: { text: 'Texto', size: 14, color: '#111111', font: 'Helvetica', bold: false, italic: false },
    rect: { stroke: '#c2410c', fill: '', width: 2, opacity: 1 },
    ellipse: { stroke: '#c2410c', fill: '', width: 2, opacity: 1 },
    line: { stroke: '#c2410c', width: 2, p1: [0, 0], p2: [w, h], opacity: 1 },
    arrow: { stroke: '#c2410c', width: 2, p1: [0, 0], p2: [w, h], opacity: 1 },
    draw: { stroke: '#c2410c', width: 2, pts: [], opacity: 1 },
    highlight: { fill: '#ffe600', opacity: 1 },
    whiteout: { fill: '#ffffff' },
    redact: { fill: '#000000' },
    image: { assetId: null, opacity: 1 },
    link: { url: 'https://' },
  };
  return { ...base, ...defaults[type], ...extra };
}

export function fontCss(o) {
  return o.font && FONT_CSS[o.font] ? FONT_CSS[o.font] : `"${o.font}", sans-serif`;
}

/** Elemento DOM de un objeto a zoom z. */
export function buildObjectEl(o, z, assets) {
  const el = document.createElement('div');
  el.className = `obj ${o.type}`;
  el.dataset.id = o.id;
  setBox(el, o, z);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = () => {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('width', o.w * z);
    s.setAttribute('height', o.h * z);
    return s;
  };
  switch (o.type) {
    case 'text': {
      const t = document.createElement('div');
      t.className = 'txt';
      t.textContent = o.text;
      const fam = FONT_CSS[o.font] ? o.font : 'custom';
      const [a, d] = METRICS[fam];
      Object.assign(t.style, {
        fontFamily: fontCss(o), fontSize: `${o.size * z}px`, lineHeight: `${LH * o.size * z}px`, color: o.color,
        fontWeight: o.bold ? '700' : '400', fontStyle: o.italic ? 'italic' : 'normal',
      });
      el.appendChild(t);
      el.style.width = 'auto';
      el.style.height = 'auto';
      el.style.minWidth = '8px';
      el._baselineOffset = ((LH - (a + d)) / 2 + a) * o.size;
      break;
    }
    case 'rect': case 'ellipse': {
      const s = svg();
      const sw = o.width * z;
      const shape = document.createElementNS(NS, o.type === 'rect' ? 'rect' : 'ellipse');
      if (o.type === 'rect') {
        Object.entries({ x: sw / 2, y: sw / 2, width: Math.max(0, o.w * z - sw), height: Math.max(0, o.h * z - sw) }).forEach(([k, v]) => shape.setAttribute(k, v));
      } else {
        Object.entries({ cx: (o.w * z) / 2, cy: (o.h * z) / 2, rx: Math.max(0, (o.w * z - sw) / 2), ry: Math.max(0, (o.h * z - sw) / 2) }).forEach(([k, v]) => shape.setAttribute(k, v));
      }
      shape.setAttribute('fill', o.fill || 'none');
      shape.setAttribute('stroke', o.width > 0 ? o.stroke : 'none');
      shape.setAttribute('stroke-width', sw);
      shape.setAttribute('opacity', o.opacity);
      s.appendChild(shape);
      el.appendChild(s);
      break;
    }
    case 'line': case 'arrow': {
      const s = svg();
      const l = document.createElementNS(NS, 'path');
      let dpath = `M${o.p1[0] * z} ${o.p1[1] * z}L${o.p2[0] * z} ${o.p2[1] * z}`;
      if (o.type === 'arrow') dpath += arrowHead(o, z);
      l.setAttribute('d', dpath);
      l.setAttribute('stroke', o.stroke);
      l.setAttribute('stroke-width', o.width * z);
      l.setAttribute('stroke-linecap', 'round');
      l.setAttribute('stroke-linejoin', 'round');
      l.setAttribute('fill', 'none');
      l.setAttribute('opacity', o.opacity);
      s.appendChild(l);
      el.appendChild(s);
      break;
    }
    case 'draw': {
      const s = svg();
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', o.pts.map((pt, i) => `${i ? 'L' : 'M'}${pt[0] * z} ${pt[1] * z}`).join(''));
      p.setAttribute('stroke', o.stroke);
      p.setAttribute('stroke-width', o.width * z);
      p.setAttribute('stroke-linecap', 'round');
      p.setAttribute('stroke-linejoin', 'round');
      p.setAttribute('fill', 'none');
      p.setAttribute('opacity', o.opacity);
      s.appendChild(p);
      el.appendChild(s);
      break;
    }
    case 'highlight':
      el.style.background = o.fill;
      el.style.mixBlendMode = 'multiply';
      el.style.opacity = o.opacity;
      break;
    case 'whiteout': el.style.background = o.fill; break;
    case 'redact': el.style.background = o.fill; break;
    case 'image': {
      const a = assets.get(o.assetId);
      if (a) {
        const img = document.createElement('img');
        img.src = a.url;
        img.draggable = false;
        Object.assign(img.style, { width: '100%', height: '100%', display: 'block', opacity: o.opacity, pointerEvents: 'none' });
        el.appendChild(img);
      }
      break;
    }
    case 'link': {
      el.style.border = '1.5px dashed #2563eb';
      el.style.background = 'rgba(37,99,235,.08)';
      const t = document.createElement('span');
      t.textContent = 'Enlace';
      Object.assign(t.style, { position: 'absolute', left: '2px', top: '0', fontSize: '10px', color: '#1d4ed8', pointerEvents: 'none' });
      el.appendChild(t);
      break;
    }
    default: break;
  }
  return el;
}

function arrowHead(o, z) {
  const [x1, y1] = o.p1, [x2, y2] = o.p2;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const len = Math.max(8, o.width * 4);
  const a1 = ang + Math.PI * 0.85, a2 = ang - Math.PI * 0.85;
  return `M${x2 * z} ${y2 * z}L${(x2 + len * Math.cos(a1)) * z} ${(y2 + len * Math.sin(a1)) * z}M${x2 * z} ${y2 * z}L${(x2 + len * Math.cos(a2)) * z} ${(y2 + len * Math.sin(a2)) * z}`;
}

export function setBox(el, o, z) {
  el.style.left = `${o.x * z}px`;
  el.style.top = `${o.y * z}px`;
  if (o.type !== 'text') {
    el.style.width = `${o.w * z}px`;
    el.style.height = `${o.h * z}px`;
  }
}

/** Recalcula la caja de líneas, flechas y trazos a partir de sus puntos. */
export function refit(o) {
  const pts = o.type === 'draw' ? o.pts : o.type === 'line' || o.type === 'arrow' ? [o.p1, o.p2] : null;
  if (!pts || !pts.length) return;
  const pad = Math.max(2, o.width);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minx = Math.min(...xs) - pad, miny = Math.min(...ys) - pad;
  const maxx = Math.max(...xs) + pad, maxy = Math.max(...ys) + pad;
  for (const p of pts) { p[0] -= minx; p[1] -= miny; }
  o.x += minx; o.y += miny; o.w = maxx - minx; o.h = maxy - miny;
}

// ---------------- Exportación al PDF ----------------

const winAnsiOk = (ch) => Encodings.WinAnsi.canEncodeUnicodeCodePoint(ch.codePointAt(0));
const stdName = (o) => {
  const b = o.bold, i = o.italic;
  if (o.font === 'Times') return b && i ? StandardFonts.TimesRomanBoldItalic : b ? StandardFonts.TimesRomanBold : i ? StandardFonts.TimesRomanItalic : StandardFonts.TimesRoman;
  if (o.font === 'Courier') return b && i ? StandardFonts.CourierBoldOblique : b ? StandardFonts.CourierBold : i ? StandardFonts.CourierOblique : StandardFonts.Courier;
  return b && i ? StandardFonts.HelveticaBoldOblique : b ? StandardFonts.HelveticaBold : i ? StandardFonts.HelveticaOblique : StandardFonts.Helvetica;
};

/**
 * Dibuja los objetos en `lib`. viewports[i] = pdf.js viewport a escala 1 de la página i.
 * Devuelve lista de avisos.
 */
export async function bakeObjects(lib, items, assets, viewports, customFonts = []) {
  const warnings = [];
  const fontCache = new Map();
  const getFont = async (o) => {
    const key = FONT_CSS[o.font] ? stdName(o) : `c:${o.font}`;
    if (fontCache.has(key)) return fontCache.get(key);
    let f;
    if (FONT_CSS[o.font]) f = await lib.embedFont(stdName(o));
    else {
      const cf = customFonts.find((c) => c.name === o.font || c.id === o.font);
      if (!cf) f = await lib.embedFont(StandardFonts.Helvetica);
      else {
        lib.registerFontkit((await import('@pdf-lib/fontkit')).default);
        f = await lib.embedFont(cf.bytes, { subset: true });
      }
    }
    fontCache.set(key, f);
    return f;
  };
  const pages = lib.getPages();
  for (const o of items) {
    const page = pages[o.page];
    const vp = viewports[o.page];
    if (!page || !vp) continue;
    const cp = (x, y) => vp.convertToPdfPoint(x, y);
    const rot = page.getRotation().angle;
    const [ax, ay] = cp(o.x, o.y);
    const [bx, by] = cp(o.x + o.w, o.y + o.h);
    const rx = Math.min(ax, bx), ry = Math.min(ay, by), rw = Math.abs(bx - ax), rh = Math.abs(by - ay);
    switch (o.type) {
      case 'text': {
        const font = await getFont(o);
        const fam = FONT_CSS[o.font] ? o.font : 'custom';
        const [a, d] = METRICS[fam];
        const lines = o.text.split('\n');
        const color = rgb(...hexToRgb(o.color));
        let lossy = false;
        lines.forEach((ln, i) => {
          let t = ln;
          if (FONT_CSS[o.font] && ![...t].every(winAnsiOk)) {
            t = [...t].map((ch) => (winAnsiOk(ch) ? ch : ((lossy = true), '?'))).join('');
          }
          if (!t) return;
          const baseY = o.y + ((LH - (a + d)) / 2 + a) * o.size + i * LH * o.size;
          const [px, py] = cp(o.x, baseY);
          page.drawText(t, { x: px, y: py, size: o.size, font, color, rotate: degrees(rot) });
        });
        if (lossy) warnings.push('Algunos caracteres del texto añadido no existen en la fuente estándar y se cambiaron por "?". Carga una fuente TTF o OTF para incluirlos.');
        break;
      }
      case 'image': {
        const a = assets.get(o.assetId);
        if (!a) break;
        const img = a.mime === 'image/png' ? await lib.embedPng(a.bytes) : await lib.embedJpg(a.bytes);
        const [px, py] = cp(o.x, o.y + o.h);
        page.drawImage(img, { x: px, y: py, width: o.w, height: o.h, rotate: degrees(rot), opacity: o.opacity });
        break;
      }
      case 'rect':
        page.drawRectangle({
          x: rx + o.width / 2, y: ry + o.width / 2, width: Math.max(0, rw - o.width), height: Math.max(0, rh - o.width),
          borderColor: o.width > 0 ? rgb(...hexToRgb(o.stroke)) : undefined, borderWidth: o.width, borderOpacity: o.opacity,
          color: o.fill ? rgb(...hexToRgb(o.fill)) : undefined, opacity: o.fill ? o.opacity : undefined,
        });
        break;
      case 'ellipse':
        page.drawEllipse({
          x: rx + rw / 2, y: ry + rh / 2, xScale: Math.max(0, (rw - o.width) / 2), yScale: Math.max(0, (rh - o.width) / 2),
          borderColor: o.width > 0 ? rgb(...hexToRgb(o.stroke)) : undefined, borderWidth: o.width, borderOpacity: o.opacity,
          color: o.fill ? rgb(...hexToRgb(o.fill)) : undefined, opacity: o.fill ? o.opacity : undefined,
        });
        break;
      case 'line': case 'arrow': {
        const p1 = cp(o.x + o.p1[0], o.y + o.p1[1]), p2 = cp(o.x + o.p2[0], o.y + o.p2[1]);
        const col = rgb(...hexToRgb(o.stroke));
        const opt = { thickness: o.width, color: col, opacity: o.opacity, lineCap: LineCapStyle.Round };
        page.drawLine({ start: { x: p1[0], y: p1[1] }, end: { x: p2[0], y: p2[1] }, ...opt });
        if (o.type === 'arrow') {
          const ang = Math.atan2(o.p2[1] - o.p1[1], o.p2[0] - o.p1[0]);
          const len = Math.max(8, o.width * 4);
          for (const s of [0.85, -0.85]) {
            const hx = o.p2[0] + len * Math.cos(ang + Math.PI * s), hy = o.p2[1] + len * Math.sin(ang + Math.PI * s);
            const h = cp(o.x + hx, o.y + hy);
            page.drawLine({ start: { x: p2[0], y: p2[1] }, end: { x: h[0], y: h[1] }, ...opt });
          }
        }
        break;
      }
      case 'draw': {
        if (o.pts.length < 2) break;
        const col = hexToRgb(o.stroke);
        const ops = [pushGraphicsState(), setStrokingRgbColor(...col), setLineWidth(o.width), setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round)];
        if (o.opacity < 1) {
          const gs = lib.context.obj({ Type: 'ExtGState', CA: o.opacity, ca: o.opacity });
          ops.push(setGraphicsState(page.node.newExtGState('GS', gs)));
        }
        o.pts.forEach((pt, i) => {
          const [px, py] = cp(o.x + pt[0], o.y + pt[1]);
          ops.push(i ? lineTo(px, py) : moveTo(px, py));
        });
        ops.push(stroke(), popGraphicsState());
        page.pushOperators(...ops);
        break;
      }
      case 'highlight':
        page.drawRectangle({ x: rx, y: ry, width: rw, height: rh, color: rgb(...hexToRgb(o.fill)), opacity: o.opacity, blendMode: BlendMode.Multiply });
        break;
      case 'whiteout': case 'redact':
        page.drawRectangle({ x: rx, y: ry, width: rw, height: rh, color: rgb(...hexToRgb(o.fill)) });
        break;
      case 'link': {
        if (!/^(https?:|mailto:|tel:)/i.test(o.url || '')) { warnings.push('Un enlace con dirección no válida no se incluyó.'); break; }
        const ctx = lib.context;
        const annot = ctx.obj({
          Type: 'Annot', Subtype: 'Link', Rect: [rx, ry, rx + rw, ry + rh], Border: [0, 0, 0],
          A: { Type: 'Action', S: 'URI', URI: PDFString.of(o.url) },
        });
        page.node.addAnnot(ctx.register(annot));
        break;
      }
      default: break;
    }
  }
  return warnings;
}

/** Rectángulo en espacio PDF de un objeto (para censurar). */
export function pdfRect(o, vp) {
  const [ax, ay] = vp.convertToPdfPoint(o.x, o.y);
  const [bx, by] = vp.convertToPdfPoint(o.x + o.w, o.y + o.h);
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
}
