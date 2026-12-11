// Modelo de fuentes PDF: decodifica bytes a Unicode y anchos, y codifica texto
// nuevo con la misma fuente cuando el glifo existe.
import { Font, Encodings } from '@pdf-lib/standard-fonts';
import { tokenize } from './tokenizer.js';
import {
  PDFDict, PDFArray, PDFName, PDFStream, dget, dname, dnum, numOf, nameOf, streamBytes, resolve,
} from './pdfutil.js';

// ---------- CMap ToUnicode ----------
function utf16be(bytes) {
  let s = '';
  for (let k = 0; k + 1 < bytes.length; k += 2) s += String.fromCharCode((bytes[k] << 8) | bytes[k + 1]);
  if (bytes.length === 1) s = String.fromCharCode(bytes[0]);
  return s;
}
const intOf = (bytes) => bytes.reduce((a, b) => a * 256 + b, 0);

export function parseToUnicode(data) {
  const map = new Map(); // code -> string
  let codeLen = 0;
  for (const op of tokenize(data)) {
    if (op.op === 'endcodespacerange') {
      for (const a of op.args) if (a.t === 'h') codeLen = Math.max(codeLen, a.v.length);
    } else if (op.op === 'endbfchar') {
      for (let k = 0; k + 1 < op.args.length; k += 2) {
        const src = op.args[k], dst = op.args[k + 1];
        if (src.t === 'h' && dst.t === 'h') map.set(intOf(src.v), utf16be(dst.v));
      }
    } else if (op.op === 'endbfrange') {
      for (let k = 0; k + 2 < op.args.length; k += 3) {
        const lo = op.args[k], hi = op.args[k + 1], dst = op.args[k + 2];
        if (lo.t !== 'h' || hi.t !== 'h') continue;
        const a = intOf(lo.v), b = intOf(hi.v);
        if (b - a > 65535) continue;
        if (dst.t === 'h') {
          const base = utf16be(dst.v);
          const last = base.charCodeAt(base.length - 1);
          for (let c = a; c <= b; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(last + (c - a)));
        } else if (dst.t === 'arr') {
          for (let c = a; c <= b && c - a < dst.v.length; c++) {
            const e = dst.v[c - a];
            if (e.t === 'h') map.set(c, utf16be(e.v));
          }
        }
      }
    }
  }
  return { map, codeLen };
}

// ---------- Encodings simples ----------
const winDecoder = new TextDecoder('windows-1252');
const macDecoder = new TextDecoder('macintosh');
const baseTable = (decoder) => {
  const t = new Array(256);
  for (let c = 0; c < 256; c++) t[c] = c < 32 ? '' : decoder.decode(Uint8Array.of(c));
  return t;
};
const WIN = baseTable(winDecoder);
const MAC = baseTable(macDecoder);

// glifo -> carácter (subconjunto Latin desde los encodings estándar de pdf-lib)
let GLYPH_TO_UNI = null;
function glyphToUnicode(name) {
  if (!GLYPH_TO_UNI) {
    GLYPH_TO_UNI = new Map();
    for (const cp of Encodings.WinAnsi.supportedCodePoints) {
      const { name: n } = Encodings.WinAnsi.encodeUnicodeCodePoint(cp);
      GLYPH_TO_UNI.set(n, String.fromCodePoint(cp));
    }
    GLYPH_TO_UNI.set('space', ' ');
    GLYPH_TO_UNI.set('nbspace', ' ');
    GLYPH_TO_UNI.set('hyphen', '-');
  }
  if (GLYPH_TO_UNI.has(name)) return GLYPH_TO_UNI.get(name);
  let m = /^uni([0-9A-Fa-f]{4,})$/.exec(name);
  if (m) return String.fromCodePoint(parseInt(m[1].slice(0, 4), 16));
  m = /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  if (name.length === 1) return name;
  return '';
}

const STD14 = [
  [/courier/i, 'Courier'], [/helvetica|arial/i, 'Helvetica'],
  [/times/i, 'Times'], [/^symbol/i, 'Symbol'], [/zapf|dingbats/i, 'ZapfDingbats'],
];
export function standardFamily(baseFont) {
  for (const [re, fam] of STD14) if (re.test(baseFont)) return fam;
  return null;
}
export function standardFontName(family, bold, italic) {
  if (family === 'Symbol' || family === 'ZapfDingbats') return family;
  if (family === 'Times') return bold && italic ? 'Times-BoldItalic' : bold ? 'Times-Bold' : italic ? 'Times-Italic' : 'Times-Roman';
  const ob = family === 'Courier' || family === 'Helvetica' ? 'Oblique' : 'Italic';
  if (bold && italic) return `${family}-Bold${ob}`;
  if (bold) return `${family}-Bold`;
  if (italic) return `${family}-${ob}`;
  return family;
}

const stdMetricsCache = new Map();
function stdWidthOf(stdName, ch) {
  let m = stdMetricsCache.get(stdName);
  if (!m) {
    const f = Font.load(stdName);
    m = new Map();
    for (const cm of f.CharMetrics) m.set(cm.N, cm.WX);
    stdMetricsCache.set(stdName, m);
  }
  const cp = ch.codePointAt(0);
  if (!Encodings.WinAnsi.canEncodeUnicodeCodePoint(cp)) return undefined;
  return m.get(Encodings.WinAnsi.encodeUnicodeCodePoint(cp).name);
}

// ---------- Carga de fuente ----------
export function loadFont(ctx, fontObj) {
  const dict = resolve(ctx, fontObj);
  if (!(dict instanceof PDFDict)) return null;
  const subtype = dname(ctx, dict, 'Subtype') || 'Unknown';
  const baseFontRaw = dname(ctx, dict, 'BaseFont') || '';
  const subset = /^[A-Z]{6}\+/.test(baseFontRaw);
  const baseFont = baseFontRaw.replace(/^[A-Z]{6}\+/, '');
  const composite = subtype === 'Type0';

  let descDict = dict;
  let cidDict = null;
  if (composite) {
    const desc = dget(ctx, dict, 'DescendantFonts');
    cidDict = desc instanceof PDFArray ? resolve(ctx, desc.get(0)) : null;
    descDict = cidDict instanceof PDFDict ? cidDict : dict;
  }
  const fd = dget(ctx, descDict, 'FontDescriptor');
  const flags = fd ? dnum(ctx, fd, 'Flags') ?? 0 : 0;
  const embedded = !!(fd && (dget(ctx, fd, 'FontFile') || dget(ctx, fd, 'FontFile2') || dget(ctx, fd, 'FontFile3')));
  const italicAngle = fd ? dnum(ctx, fd, 'ItalicAngle') ?? 0 : 0;
  const weight = fd ? dnum(ctx, fd, 'FontWeight') ?? 0 : 0;
  const fontFileKey = fd ? ['FontFile', 'FontFile2', 'FontFile3'].find((k) => dget(ctx, fd, k)) : null;
  const lname = baseFont.toLowerCase();
  const bold = weight >= 600 || /bold|black|heavy|semibold|demi/.test(lname) || !!(flags & 0x40000);
  const italic = italicAngle !== 0 || /italic|oblique/.test(lname) || !!(flags & 0x40);
  const mono = !!(flags & 1) || /courier|mono|menlo|consolas/.test(lname);
  const serif = !!(flags & 2) || /times|serif|georgia|garamond|palatino|cambria/.test(lname);

  const font = {
    ref: fontObj, dict, subtype, baseFont, baseFontRaw, subset, embedded, composite, flags, italicAngle,
    weight, bold, italic, mono, serif, fontFileKey, readonly: false, reason: null,
    usedCodes: new Set(), // códigos vistos en el documento: glifos que sabemos que existen
    family: standardFamily(baseFont),
  };

  const toUni = dget(ctx, dict, 'ToUnicode');
  const tu = toUni instanceof PDFStream ? parseToUnicode(streamBytes(ctx, toUni) || new Uint8Array()) : null;

  if (subtype === 'Type3') {
    font.readonly = true;
    font.reason = 'Fuente Type3 (glifos dibujados), no editable';
  }

  if (composite) {
    const enc = dget(ctx, dict, 'Encoding');
    const encName = nameOf(enc);
    if (encName !== 'Identity-H') {
      font.readonly = true;
      font.reason = encName ? `Codificación ${encName} no soportada para edición` : 'CMap embebido no soportado para edición';
    }
    const dw = dnum(ctx, descDict, 'DW') ?? 1000;
    const widths = new Map();
    const W = dget(ctx, descDict, 'W');
    if (W instanceof PDFArray) {
      let k = 0;
      while (k < W.size()) {
        const first = numOf(resolve(ctx, W.get(k)));
        const nxt = resolve(ctx, W.get(k + 1));
        if (nxt instanceof PDFArray) {
          for (let j = 0; j < nxt.size(); j++) widths.set(first + j, numOf(resolve(ctx, nxt.get(j))) ?? dw);
          k += 2;
        } else {
          const last = numOf(nxt);
          const w = numOf(resolve(ctx, W.get(k + 2)));
          if (last - first < 70000) for (let c = first; c <= last; c++) widths.set(c, w ?? dw);
          k += 3;
        }
      }
    }
    font.decode = (bytes) => {
      const out = [];
      for (let k = 0; k + 1 < bytes.length; k += 2) {
        const code = (bytes[k] << 8) | bytes[k + 1];
        let uni = tu?.map.get(code);
        if (uni === undefined) uni = '�';
        out.push({ code, len: 2, w: (widths.get(code) ?? dw) / 1000, uni, space: false });
      }
      return out;
    };
    font.hasUnicode = !!tu;
    font.codeFor = (ch) => {
      font._rev ||= buildRev(tu?.map, font.usedCodes);
      return font._rev.get(ch);
    };
    font.codeBytes = (code) => Uint8Array.of(code >> 8, code & 255);
    font.widthOfCode = (code) => (widths.get(code) ?? dw) / 1000;
    font.charset = () => {
      font._rev ||= buildRev(tu?.map, font.usedCodes);
      return font._rev;
    };
  } else {
    // Fuente simple
    const table = new Array(256).fill('');
    const enc = dget(ctx, dict, 'Encoding');
    const nonsymbolic = !!(flags & 32);
    let base = null;
    let diffs = null;
    if (enc instanceof PDFDict) {
      base = dname(ctx, enc, 'BaseEncoding');
      diffs = dget(ctx, enc, 'Differences');
    } else if (enc instanceof PDFName) base = nameOf(enc);
    const baseTbl = base === 'MacRomanEncoding' ? MAC : base === 'WinAnsiEncoding' ? WIN : nonsymbolic || font.family || !base ? WIN : WIN;
    for (let c = 0; c < 256; c++) table[c] = baseTbl[c];
    if (font.family === 'Symbol' || font.family === 'ZapfDingbats') for (let c = 32; c < 256; c++) table[c] = '';
    if (diffs instanceof PDFArray) {
      let code = 0;
      for (let k = 0; k < diffs.size(); k++) {
        const it = resolve(ctx, diffs.get(k));
        if (typeof numOf(it) === 'number') code = numOf(it);
        else if (it instanceof PDFName) table[code++] = glyphToUnicode(it.decodeText());
      }
    }
    if (tu) for (const [code, s] of tu.map) if (code < 256) table[code] = s;

    const first = dnum(ctx, dict, 'FirstChar') ?? 0;
    const wArr = dget(ctx, dict, 'Widths');
    const widths = [];
    if (wArr instanceof PDFArray) for (let k = 0; k < wArr.size(); k++) widths.push(numOf(resolve(ctx, wArr.get(k))) ?? 0);
    const missing = fd ? dnum(ctx, fd, 'MissingWidth') ?? 0 : 0;
    const stdName = font.family ? standardFontName(font.family, bold, italic) : null;

    const widthOfCode = (code) => {
      const i = code - first;
      if (i >= 0 && i < widths.length) return widths[i] / 1000;
      if (stdName && !embedded) {
        const sw = stdWidthOf(stdName, table[code] || ' ');
        if (sw !== undefined) return sw / 1000;
      }
      return (missing || 500) / 1000;
    };
    font.decode = (bytes) => {
      const out = [];
      for (const code of bytes) out.push({ code, len: 1, w: widthOfCode(code), uni: table[code], space: code === 32 });
      return out;
    };
    font.hasUnicode = true;
    font.codeBytes = (code) => Uint8Array.of(code);
    font.widthOfCode = widthOfCode;
    // Fuente estándar sin embeber: todo el juego del encoding está disponible
    font.fullSet = !embedded && !!font.family;
    font.codeFor = (ch) => {
      font._rev ||= buildRev(new Map(table.map((s, i) => [i, s]).filter(([i, s]) => s && i >= 32)), font.fullSet ? null : font.usedCodes);
      return font._rev.get(ch);
    };
    font.charset = () => {
      font._rev ||= buildRev(new Map(table.map((s, i) => [i, s]).filter(([i, s]) => s && i >= 32)), font.fullSet ? null : font.usedCodes);
      return font._rev;
    };
  }

  /** Codifica texto con esta fuente. Devuelve {bytes} o {missing:[chars]}. */
  font.encode = (text) => {
    if (font.readonly) return { missing: [...text] };
    const rev = font.charset();
    const keys = [...rev.keys()].filter((k) => k.length > 1).sort((a, b) => b.length - a.length);
    const codes = [];
    const missing = [];
    for (let i = 0; i < text.length; ) {
      let hit = null;
      for (const k of keys) if (text.startsWith(k, i)) { hit = k; break; }
      if (hit) {
        codes.push(rev.get(hit));
        i += hit.length;
        continue;
      }
      const cp = String.fromCodePoint(text.codePointAt(i));
      const code = rev.get(cp);
      if (code === undefined) missing.push(cp);
      else codes.push(code);
      i += cp.length;
    }
    if (missing.length) return { missing };
    const parts = codes.map((c) => font.codeBytes(c));
    const bytes = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of parts) { bytes.set(p, o); o += p.length; }
    return { bytes, codes };
  };
  font.widthOfText = (text) => {
    const r = font.encode(text);
    if (!r.codes) return null;
    return r.codes.reduce((a, c) => a + font.widthOfCode(c), 0);
  };
  return font;
}

function buildRev(map, used) {
  const rev = new Map();
  if (!map) return rev;
  const codes = [...map.keys()].sort((a, b) => a - b);
  for (const code of codes) {
    if (used && !used.has(code)) continue;
    const s = map.get(code);
    if (!s || s === '�') continue;
    if (!rev.has(s)) rev.set(s, code);
  }
  return rev;
}
