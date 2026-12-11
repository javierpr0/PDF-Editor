// Mide cuántas líneas editables se pueden reescribir con su propia fuente (sin sustituir).
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { analyzeDocument } from '../src/core/analyze.js';
let tot = 0, ok = 0, fffd = 0; const missing = new Map();
for (const f of process.argv.slice(2)) {
  let doc; try { doc = await PDFDocument.load(await readFile(f), { updateMetadata: false }); } catch { console.log('SKIP', f.split('/').pop()); continue; }
  const an = analyzeDocument(doc); let t = 0, o = 0, bad = 0;
  for (const p of an.pages) for (const l of p.lines) {
    if (!l.editable) continue; t++;
    if (l.text.includes('�')) { bad++; fffd++; continue; }
    const r = l.font.encode(l.text);
    if (r.bytes) o++; else for (const c of r.missing) { const k = JSON.stringify(c); missing.set(k, (missing.get(k) || 0) + 1); }
  }
  tot += t; ok += o;
  console.log(`${f.split('/').pop().slice(0, 40).padEnd(40)} lineas=${t} reescribibles=${o} fffd=${bad}`);
}
console.log(`TOTAL ${ok}/${tot}`, [...missing].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}x${v}`).join(' '));
