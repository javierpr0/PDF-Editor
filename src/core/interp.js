// Intérprete de content streams: recorre operadores con estado gráfico y de texto,
// y devuelve segmentos de texto, imágenes, vectores y Form XObjects anidados.
import { tokenize } from './tokenizer.js';
import {
  PDFDict, PDFArray, PDFStream, PDFRef, PDFName, dget, dname, resolve, arrNums, multiply, IDENT, applyPt, streamBytes, N,
} from './pdfutil.js';
import { loadFont } from './fonts.js';

const cmykToRgb = (c, m, y, k) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];

/**
 * Contexto de análisis compartido: caché de fuentes por ref/objeto.
 * `scope` = { resources: PDFDict, baseCtm, label, owner }
 */
export function createAnalysis(ctx) {
  return { ctx, fonts: new Map(), fontList: [], formUse: new Map(), instances: [] };
}

function fontFor(an, fontsDict, name) {
  const raw = fontsDict instanceof PDFDict ? fontsDict.get(N(name)) : undefined;
  if (!raw) return null;
  const key = raw instanceof PDFRef ? raw.tag : raw;
  if (an.fonts.has(key)) return an.fonts.get(key);
  const f = loadFont(an.ctx, raw);
  if (f) {
    f.id = an.fontList.length;
    f.key = raw instanceof PDFRef ? raw.tag : `inline-${f.id}`;
    an.fontList.push(f);
  }
  an.fonts.set(key, f);
  return f;
}

/**
 * Interpreta una instancia de content stream (página o Form XObject en un sitio concreto).
 * inst = {key, bytes, resources, baseCtm, parent, parentOp, formRef, stream, page}
 * out = acumulador {segments, images, paths, forms}; cada elemento lleva `inst`.
 */
export function interpret(an, inst, out, depth = 0) {
  const ctx = an.ctx;
  const { bytes, resources, baseCtm } = inst;
  const owner = inst;
  const ops = tokenize(bytes);
  inst.ops = ops;
  an.instances.push(inst);
  const fonts = dget(ctx, resources, 'Font');
  const xobjs = dget(ctx, resources, 'XObject');

  let ctm = baseCtm.slice();
  const stack = [];
  let fill = [0, 0, 0];
  let fillCsComps = 1;
  let stroke = [0, 0, 0];
  let font = null, fontName = '', fontSize = 0;
  let Tc = 0, Tw = 0, Th = 1, TL = 0, Tr = 0, Ts = 0;
  let Tm = IDENT.slice(), Tlm = IDENT.slice();
  let path = null; // {minx,..., pts}
  let curX = 0, curY = 0;
  const csComps = {};

  const num = (a, i) => (a[i] && a[i].t === 'n' ? a[i].v : 0);
  const colorFromArgs = (args) => {
    const nums = args.filter((a) => a.t === 'n').map((a) => a.v);
    if (nums.length === 1) return [nums[0], nums[0], nums[0]];
    if (nums.length === 3) return nums;
    if (nums.length === 4) return cmykToRgb(...nums);
    return null;
  };
  const addPt = (x, y) => {
    const [px, py] = applyPt(ctm, x, y);
    if (!path) path = { minx: px, miny: py, maxx: px, maxy: py, n: 0, rect: false };
    path.minx = Math.min(path.minx, px); path.maxx = Math.max(path.maxx, px);
    path.miny = Math.min(path.miny, py); path.maxy = Math.max(path.maxy, py);
    path.n++;
    curX = x; curY = y;
  };
  const paint = (op, doFill, doStroke) => {
    if (path) {
      out.paths.push({
        opIndex: op, inst: owner, bbox: [path.minx, path.miny, path.maxx, path.maxy], fill: doFill ? fill.slice() : null,
        stroke: doStroke ? stroke.slice() : null, segments: path.n,
      });
    }
    path = null;
  };

  const showText = (opIndex, op, strArg, adjusted) => {
    if (!font) return;
    const items = []; // [{bytes}|{adj}]
    if (strArg.t === 'arr') {
      for (const e of strArg.v) {
        if (e.t === 's' || e.t === 'h') items.push({ bytes: e.v });
        else if (e.t === 'n') items.push({ adj: e.v });
      }
    } else items.push({ bytes: strArg.v });

    const seg = {
      inst: owner, opIndex, op: op.op, font, fontName, size: fontSize, fill: fill.slice(), renderMode: Tr,
      start: { Tm: Tm.slice(), ctm: ctm.slice() }, glyphs: [], text: '', width: 0, argSpan: [strArg.s, strArg.e],
      Tc, Tw, Th, Ts, rise: Ts,
    };
    let x = 0; // avance en espacio de texto sin escalar por tamaño (unidades de fuente*size)
    for (const it of items) {
      if (it.adj !== undefined) {
        x += (-it.adj / 1000) * fontSize * Th;
        seg.glyphs.push({ adj: it.adj, x0: x, x1: x });
        continue;
      }
      for (const g of font.decode(it.bytes)) {
        font.usedCodes.add(g.code);
        const adv = (g.w * fontSize + Tc + (g.space ? Tw : 0)) * Th;
        seg.glyphs.push({ code: g.code, uni: g.uni, x0: x, x1: x + g.w * fontSize * Th, adv });
        seg.text += g.uni;
        x += adv;
      }
    }
    seg.advance = x; // desplazamiento total aplicado al Tm
    const full = multiply(Tm, ctm);
    seg.matrix = [full[0], full[1], full[2], full[3], full[4], full[5]];
    // posición base con rise
    const [ox, oy] = applyPt(full, 0, Ts);
    seg.origin = [ox, oy];
    seg.sizeEff = fontSize * Math.hypot(full[2], full[3]);
    seg.scaleX = Math.hypot(full[0], full[1]);
    seg.angle = Math.atan2(full[1], full[0]);
    seg.width = x * seg.scaleX;
    out.segments.push(seg);
    Tm = multiply([1, 0, 0, 1, x, 0], Tm);
  };

  for (let idx = 0; idx < ops.length; idx++) {
    const o = ops[idx];
    const a = o.args;
    switch (o.op) {
      case 'q': stack.push({ ctm: ctm.slice(), fill: fill.slice(), stroke: stroke.slice(), font, fontName, fontSize, Tc, Tw, Th, TL, Tr, Ts }); break;
      case 'Q': {
        const s = stack.pop();
        if (s) ({ ctm, fill, stroke, font, fontName, fontSize, Tc, Tw, Th, TL, Tr, Ts } = s);
        break;
      }
      case 'cm': if (a.length >= 6) ctm = multiply([num(a, 0), num(a, 1), num(a, 2), num(a, 3), num(a, 4), num(a, 5)], ctm); break;
      case 'BT': Tm = IDENT.slice(); Tlm = IDENT.slice(); break;
      case 'Tf':
        fontName = a[0]?.v || '';
        fontSize = num(a, 1);
        font = fontFor(an, fonts, fontName);
        break;
      case 'Tc': Tc = num(a, 0); break;
      case 'Tw': Tw = num(a, 0); break;
      case 'Tz': Th = num(a, 0) / 100; break;
      case 'TL': TL = num(a, 0); break;
      case 'Tr': Tr = num(a, 0); break;
      case 'Ts': Ts = num(a, 0); break;
      case 'Td': Tlm = multiply([1, 0, 0, 1, num(a, 0), num(a, 1)], Tlm); Tm = Tlm.slice(); break;
      case 'TD': TL = -num(a, 1); Tlm = multiply([1, 0, 0, 1, num(a, 0), num(a, 1)], Tlm); Tm = Tlm.slice(); break;
      case 'Tm': Tlm = [num(a, 0), num(a, 1), num(a, 2), num(a, 3), num(a, 4), num(a, 5)]; Tm = Tlm.slice(); break;
      case 'T*': Tlm = multiply([1, 0, 0, 1, 0, -TL], Tlm); Tm = Tlm.slice(); break;
      case 'Tj': if (a[0]) showText(idx, o, a[0]); break;
      case 'TJ': if (a[0]) showText(idx, o, a[0]); break;
      case "'":
        Tlm = multiply([1, 0, 0, 1, 0, -TL], Tlm); Tm = Tlm.slice();
        if (a[0]) showText(idx, o, a[0]);
        break;
      case '"':
        Tw = num(a, 0); Tc = num(a, 1);
        Tlm = multiply([1, 0, 0, 1, 0, -TL], Tlm); Tm = Tlm.slice();
        if (a[2]) showText(idx, o, a[2]);
        break;
      // colores
      case 'g': fill = [num(a, 0), num(a, 0), num(a, 0)]; break;
      case 'G': stroke = [num(a, 0), num(a, 0), num(a, 0)]; break;
      case 'rg': fill = [num(a, 0), num(a, 1), num(a, 2)]; break;
      case 'RG': stroke = [num(a, 0), num(a, 1), num(a, 2)]; break;
      case 'k': fill = cmykToRgb(num(a, 0), num(a, 1), num(a, 2), num(a, 3)); break;
      case 'K': stroke = cmykToRgb(num(a, 0), num(a, 1), num(a, 2), num(a, 3)); break;
      case 'sc': case 'scn': { const c = colorFromArgs(a); if (c) fill = c; break; }
      case 'SC': case 'SCN': { const c = colorFromArgs(a); if (c) stroke = c; break; }
      case 'cs': {
        const nm = a[0]?.v;
        fillCsComps = { DeviceGray: 1, DeviceRGB: 3, DeviceCMYK: 4 }[nm] ?? csComps[nm] ?? 3;
        if (nm === 'DeviceGray') fill = [0, 0, 0];
        break;
      }
      // trazados
      case 'm': case 'l': addPt(num(a, 0), num(a, 1)); break;
      case 'c': addPt(num(a, 0), num(a, 1)); addPt(num(a, 2), num(a, 3)); addPt(num(a, 4), num(a, 5)); break;
      case 'v': case 'y': addPt(num(a, 0), num(a, 1)); addPt(num(a, 2), num(a, 3)); break;
      case 're': {
        const x = num(a, 0), y = num(a, 1), w = num(a, 2), h = num(a, 3);
        addPt(x, y); addPt(x + w, y); addPt(x + w, y + h); addPt(x, y + h);
        break;
      }
      case 'h': break;
      case 'S': case 's': paint(idx, false, true); break;
      case 'f': case 'F': case 'f*': paint(idx, true, false); break;
      case 'B': case 'B*': case 'b': case 'b*': paint(idx, true, true); break;
      case 'n': path = null; break;
      case 'BI': {
        out.images.push({ inst: owner, opIndex: idx, inline: true, ctm: ctm.slice(), width: o.dict.get('W')?.v ?? o.dict.get('Width')?.v, height: o.dict.get('H')?.v ?? o.dict.get('Height')?.v, bbox: bboxOfUnit(ctm), span: [o.start, o.end] });
        break;
      }
      case 'Do': {
        const nm = a[0]?.v;
        const raw = xobjs instanceof PDFDict ? xobjs.get(N(nm)) : undefined;
        const xo = resolve(ctx, raw);
        if (!(xo instanceof PDFStream)) break;
        const sub = dname(ctx, xo.dict, 'Subtype');
        if (sub === 'Image') {
          out.images.push({
            inst: owner, opIndex: idx, inline: false, name: nm, ref: raw instanceof PDFRef ? raw : null, ctm: ctm.slice(),
            width: dget(ctx, xo.dict, 'Width')?.asNumber?.(), height: dget(ctx, xo.dict, 'Height')?.asNumber?.(),
            colorSpace: csName(ctx, dget(ctx, xo.dict, 'ColorSpace')), filter: filterNames(ctx, dget(ctx, xo.dict, 'Filter')),
            bpc: dget(ctx, xo.dict, 'BitsPerComponent')?.asNumber?.(), hasMask: !!(dget(ctx, xo.dict, 'SMask') || dget(ctx, xo.dict, 'Mask')),
            isMask: dget(ctx, xo.dict, 'ImageMask')?.value === true,
            bbox: bboxOfUnit(ctm), span: [o.start, o.end],
          });
        } else if (sub === 'Form' && depth < 12) {
          const fbytes = streamBytes(ctx, xo);
          if (!fbytes) break;
          const mat = arrNums(ctx, dget(ctx, xo.dict, 'Matrix')) || IDENT;
          const fres = dget(ctx, xo.dict, 'Resources') || resources;
          const fctm = multiply(mat, ctm);
          const xref = raw instanceof PDFRef ? raw : null;
          if (xref) an.formUse.set(xref.tag, (an.formUse.get(xref.tag) || 0) + 1);
          const child = {
            key: xref ? `form:${xref.tag}` : `form:inline-${idx}`, bytes: fbytes, resources: fres, baseCtm: fctm,
            parent: inst, parentOp: idx, parentResName: nm, formRef: xref, stream: xo, page: inst.page,
          };
          interpret(an, child, out, depth + 1);
          out.forms.push({ inst: owner, child: child, opIndex: idx, name: nm, ref: xref, ctm: fctm });
        }
        break;
      }
      default: break;
    }
  }
  return ops;
}

function bboxOfUnit(ctm) {
  const pts = [applyPt(ctm, 0, 0), applyPt(ctm, 1, 0), applyPt(ctm, 0, 1), applyPt(ctm, 1, 1)];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
function csName(ctx, cs) {
  if (cs instanceof PDFName) return cs.decodeText();
  if (cs instanceof PDFArray && cs.size()) return resolve(ctx, cs.get(0))?.decodeText?.() || 'Unknown';
  return undefined;
}
function filterNames(ctx, f) {
  if (f instanceof PDFName) return [f.decodeText()];
  if (f instanceof PDFArray) {
    const out = [];
    for (let k = 0; k < f.size(); k++) out.push(resolve(ctx, f.get(k))?.decodeText?.());
    return out;
  }
  return [];
}
