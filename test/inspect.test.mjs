import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { analyzeDocument } from '../src/core/analyze.js';
import { inspectDocument } from '../src/core/inspect.js';
for (const f of process.argv.slice(2)) {
  const doc = await PDFDocument.load(await readFile(f));
  const r = inspectDocument(doc, analyzeDocument(doc));
  console.log(f.split('/').pop(), JSON.stringify({ meta: r.meta.info, fonts: r.fonts.map((x) => `${x.name}/${x.type}/${x.embedded ? 'emb' : 'no'}`), fields: r.fields.map((x) => `${x.name}:${x.type}=${x.value}@p${x.widgets[0]?.page}`), counts: r.pages[0].counts, annots: r.pages[0].annots.length, outlines: r.outlines.length, layers: r.layers, imgs: r.images.length }));
}
