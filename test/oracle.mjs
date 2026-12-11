// Compara el texto que decodifica nuestro intérprete con el de pdf.js (oráculo).
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFile } from 'node:fs/promises';
import { analyzeDocument } from '../src/core/analyze.js';

const norm = (s) => s.normalize('NFKC').replace(/\s+/g, '');
let bad = 0;
for (const file of process.argv.slice(2)) {
  const data = await readFile(file);
  const doc = await PDFDocument.load(data, { ignoreEncryption: true });
  const res = analyzeDocument(doc);
  const pj = await pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
  for (const p of res.pages) {
    const tc = await (await pj.getPage(p.index + 1)).getTextContent();
    const theirs = norm(tc.items.map((i) => i.str).join(''));
    const mine = norm(p.lines.map((l) => l.text).join(''));
    const ok = theirs === mine;
    if (!ok) bad++;
    console.log(`${ok ? 'OK ' : 'DIF'} ${file} p${p.index + 1}: líneas=${p.lines.length} imgs=${p.images.length} paths=${p.paths.length} forms=${p.forms.length}`);
    if (!ok || process.env.VERBOSE) {
      console.log('  pdf.js :', theirs.slice(0, 160));
      console.log('  propio :', mine.slice(0, 160));
    }
    if (process.env.LINES) for (const l of p.lines) console.log(`   [${l.font.baseFont}|${l.size.toFixed(1)}|${l.editable ? 'e' : 'r'}] ${JSON.stringify(l.text)} @${l.origin.map((v) => v.toFixed(0))}`);
  }
}
process.exit(bad ? 1 : 0);
