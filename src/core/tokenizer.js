// Tokenizer de content streams PDF. Cada operador conserva el rango de bytes
// (start/end) y cada argumento el suyo, para poder reescribir por empalme.

const WS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = new Uint8Array(256);
for (const c of '()<>[]{}/%') DELIM[c.charCodeAt(0)] = 1;

const isWs = (c) => WS[c] === 1;
const isReg = (c) => !WS[c] && !DELIM[c];
const hexVal = (c) =>
  c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;

const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)$/;

export function tokenize(bytes) {
  const n = bytes.length;
  let i = 0;
  const ops = [];
  let args = [];
  let argStart = -1;

  const skipWs = () => {
    while (i < n) {
      const c = bytes[i];
      if (isWs(c)) i++;
      else if (c === 37) {
        while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++;
      } else break;
    }
  };

  function readLiteral() {
    const out = [];
    let depth = 1;
    i++;
    while (i < n && depth > 0) {
      let c = bytes[i++];
      if (c === 92) {
        c = bytes[i++];
        if (c === 110) out.push(10);
        else if (c === 114) out.push(13);
        else if (c === 116) out.push(9);
        else if (c === 98) out.push(8);
        else if (c === 102) out.push(12);
        else if (c >= 48 && c <= 55) {
          let v = c - 48;
          for (let k = 0; k < 2 && bytes[i] >= 48 && bytes[i] <= 55; k++) v = v * 8 + bytes[i++] - 48;
          out.push(v & 255);
        } else if (c === 13) {
          if (bytes[i] === 10) i++;
        } else if (c === 10) {
          // continuación de línea
        } else out.push(c);
      } else if (c === 40) {
        depth++;
        out.push(c);
      } else if (c === 41) {
        depth--;
        if (depth > 0) out.push(c);
      } else out.push(c);
    }
    return Uint8Array.from(out);
  }

  function readHex() {
    const out = [];
    i++;
    let hi = -1;
    while (i < n && bytes[i] !== 62) {
      const v = hexVal(bytes[i++]);
      if (v < 0) continue;
      if (hi < 0) hi = v;
      else {
        out.push(hi * 16 + v);
        hi = -1;
      }
    }
    if (hi >= 0) out.push(hi * 16);
    i++;
    return Uint8Array.from(out);
  }

  function readName() {
    i++;
    let s = '';
    while (i < n && isReg(bytes[i])) {
      let c = bytes[i++];
      if (c === 35 && hexVal(bytes[i]) >= 0 && hexVal(bytes[i + 1]) >= 0) {
        c = hexVal(bytes[i]) * 16 + hexVal(bytes[i + 1]);
        i += 2;
      }
      s += String.fromCharCode(c);
    }
    return s;
  }

  // Lee un valor (argumento). Devuelve null si encuentra un operador (lo deja sin consumir).
  function readValue() {
    skipWs();
    if (i >= n) return null;
    const s = i;
    const c = bytes[i];
    if (c === 40) return { t: 's', v: readLiteral(), s, e: i };
    if (c === 60 && bytes[i + 1] === 60) {
      i += 2;
      const map = new Map();
      for (;;) {
        skipWs();
        if (i >= n) break;
        if (bytes[i] === 62 && bytes[i + 1] === 62) {
          i += 2;
          break;
        }
        if (bytes[i] !== 47) {
          i++;
          continue;
        }
        const key = readName();
        const val = readValue();
        if (val) map.set(key, val);
      }
      return { t: 'dict', v: map, s, e: i };
    }
    if (c === 60) return { t: 'h', v: readHex(), s, e: i };
    if (c === 47) return { t: 'name', v: readName(), s, e: i };
    if (c === 91) {
      i++;
      const arr = [];
      for (;;) {
        skipWs();
        if (i >= n) break;
        if (bytes[i] === 93) {
          i++;
          break;
        }
        const v = readValue();
        if (v === null) break;
        if (v.t === 'op') continue;
        arr.push(v);
      }
      return { t: 'arr', v: arr, s, e: i };
    }
    if (c === 93 || c === 62 || c === 41 || c === 123 || c === 125) {
      i++;
      return { t: 'op', v: String.fromCharCode(c), s, e: i };
    }
    let j = i;
    while (j < n && isReg(bytes[j])) j++;
    let word = '';
    for (let k = i; k < j; k++) word += String.fromCharCode(bytes[k]);
    i = j;
    if (NUM_RE.test(word)) return { t: 'n', v: parseFloat(word), s, e: i };
    if (word === 'true') return { t: 'bool', v: true, s, e: i };
    if (word === 'false') return { t: 'bool', v: false, s, e: i };
    if (word === 'null') return { t: 'null', v: null, s, e: i };
    return { t: 'op', v: word, s, e: i };
  }

  function readInlineImage(opStart) {
    // después de BI: pares clave/valor hasta ID
    const dict = new Map();
    for (;;) {
      const k = readValue();
      if (k === null) break;
      if (k.t === 'op' && k.v === 'ID') break;
      if (k.t !== 'name') continue;
      const v = readValue();
      if (!v) break;
      dict.set(k.v, v);
    }
    // un único whitespace tras ID
    if (i < n && isWs(bytes[i])) i++;
    const dataStart = i;
    const get = (a, b) => dict.get(a) || dict.get(b);
    const filter = get('F', 'Filter');
    let dataEnd = -1;
    if (!filter) {
      const w = get('W', 'Width')?.v;
      const h = get('H', 'Height')?.v;
      const bpc = get('BPC', 'BitsPerComponent')?.v ?? 8;
      const cs = get('CS', 'ColorSpace');
      const csName = cs?.t === 'name' ? cs.v : null;
      const comps = { G: 1, DeviceGray: 1, RGB: 3, DeviceRGB: 3, CMYK: 4, DeviceCMYK: 4 }[csName] ?? 1;
      const isMask = get('IM', 'ImageMask')?.v === true;
      if (typeof w === 'number' && typeof h === 'number') {
        const bits = isMask ? 1 : bpc * comps;
        dataEnd = dataStart + Math.ceil((w * bits) / 8) * h;
      }
    }
    if (dataEnd < 0 || dataEnd > n) {
      let k = dataStart;
      dataEnd = n;
      for (; k < n - 1; k++) {
        if (bytes[k] === 69 && bytes[k + 1] === 73 && (k === dataStart || isWs(bytes[k - 1])) && (k + 2 >= n || isWs(bytes[k + 2]))) {
          let ok = true;
          for (let m = k + 2; m < Math.min(n, k + 12); m++) {
            const b = bytes[m];
            if (b > 127 || (b < 32 && !isWs(b))) {
              ok = false;
              break;
            }
          }
          if (ok) {
            dataEnd = k;
            break;
          }
        }
      }
    }
    i = dataEnd;
    skipWs();
    if (bytes[i] === 69 && bytes[i + 1] === 73) i += 2;
    return { op: 'BI', args: [], dict, start: opStart, end: i, dataStart, dataEnd };
  }

  for (;;) {
    skipWs();
    if (i >= n) break;
    const before = i;
    const v = readValue();
    if (v === null) break;
    if (i === before) i++;
    if (v.t === 'op') {
      if (v.v === 'BI') {
        const bi = readInlineImage(argStart >= 0 ? argStart : v.s);
        ops.push(bi);
      } else {
        ops.push({ op: v.v, args, start: argStart >= 0 ? argStart : v.s, end: v.e, opStart: v.s });
      }
      args = [];
      argStart = -1;
    } else {
      if (argStart < 0) argStart = v.s;
      args.push(v);
    }
  }
  return ops;
}

// Serialización de operandos
const enc = new TextEncoder();
export const toHex = (bytes) => {
  let s = '<';
  for (const b of bytes) s += (b < 16 ? '0' : '') + b.toString(16);
  return s + '>';
};
export const num = (v) => {
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? '0' : String(r);
};
export const latin1 = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
};
export const bytesOf = (str) => {
  const out = new Uint8Array(str.length);
  for (let k = 0; k < str.length; k++) out[k] = str.charCodeAt(k) & 255;
  return out;
};
export const utf8 = (s) => enc.encode(s);

/** Aplica ediciones [{start,end,text}] (sin solaparse) a un buffer, devolviendo uno nuevo. */
export function applyEdits(bytes, edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  const parts = [];
  let pos = 0;
  for (const e of sorted) {
    if (e.start < pos) throw new Error('Ediciones solapadas en el content stream');
    parts.push(bytes.subarray(pos, e.start));
    parts.push(typeof e.text === 'string' ? bytesOf(e.text) : e.text);
    pos = e.end;
  }
  parts.push(bytes.subarray(pos));
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
