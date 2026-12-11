// Helpers sobre los objetos de bajo nivel de pdf-lib.
import {
  PDFName, PDFDict, PDFArray, PDFNumber, PDFStream, PDFRawStream, PDFRef, PDFString, PDFHexString,
  PDFBool, PDFNull, decodePDFRawStream,
} from 'pdf-lib';

export { PDFName, PDFDict, PDFArray, PDFNumber, PDFStream, PDFRawStream, PDFRef, PDFString, PDFHexString, PDFBool };

export const N = (s) => PDFName.of(s);

/** Mensaje traducible: la interfaz lo resuelve con tr(). El motor no conoce los idiomas. */
export const msg = (k, p) => ({ k, p });

/** Resuelve referencias hasta llegar a un objeto directo. */
export function resolve(ctx, obj) {
  let guard = 0;
  while (obj instanceof PDFRef && guard++ < 16) obj = ctx.lookup(obj);
  return obj;
}

export function dget(ctx, dict, key) {
  if (!(dict instanceof PDFDict)) return undefined;
  const v = resolve(ctx, dict.get(N(key)));
  return v === PDFNull ? undefined : v;
}

export const nameOf = (obj) => (obj instanceof PDFName ? obj.decodeText() : undefined);
export const numOf = (obj) => (obj instanceof PDFNumber ? obj.asNumber() : undefined);

export function dname(ctx, dict, key) {
  return nameOf(dget(ctx, dict, key));
}
export function dnum(ctx, dict, key) {
  return numOf(dget(ctx, dict, key));
}

export function arrNums(ctx, arr) {
  if (!(arr instanceof PDFArray)) return undefined;
  const out = [];
  for (let k = 0; k < arr.size(); k++) {
    const v = numOf(resolve(ctx, arr.get(k)));
    out.push(v ?? 0);
  }
  return out;
}

export function streamBytes(ctx, stream) {
  stream = resolve(ctx, stream);
  if (!(stream instanceof PDFStream)) return null;
  try {
    if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
    return stream.getContents();
  } catch {
    return null;
  }
}

/** Decodifica texto PDF (PDFDocEncoding o UTF-16BE) de un PDFString/PDFHexString. */
export function textOf(obj) {
  if (obj instanceof PDFString || obj instanceof PDFHexString) {
    try {
      return obj.decodeText();
    } catch {
      return '';
    }
  }
  if (obj instanceof PDFName) return obj.decodeText();
  return undefined;
}

export const multiply = (m, n) => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
export const IDENT = [1, 0, 0, 1, 0, 0];
export const applyPt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
export const invert = (m) => {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) return IDENT.slice();
  return [
    m[3] / det, -m[1] / det, -m[2] / det, m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det,
  ];
};
