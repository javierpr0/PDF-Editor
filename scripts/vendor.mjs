// Copia pdf.js y empaqueta pdf-lib + fontkit en /vendor (sin CDN en runtime).
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => path.join(root, 'node_modules', p);
const out = path.join(root, 'vendor');

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'pdfjs'), { recursive: true });

for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  await cp(nm(`pdfjs-dist/build/${f}`), path.join(out, 'pdfjs', f));
}
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(nm(`pdfjs-dist/${d}`), path.join(out, 'pdfjs', d), { recursive: true });
}

const common = { bundle: true, format: 'esm', platform: 'browser', minify: true, legalComments: 'none' };
await build({ ...common, entryPoints: [nm('pdf-lib/dist/pdf-lib.esm.js')], outfile: path.join(out, 'pdf-lib.js') });
await build({ ...common, entryPoints: [nm('@pdf-lib/fontkit/dist/fontkit.es.js')], outfile: path.join(out, 'fontkit.js') });
await build({ ...common, entryPoints: [nm('@pdf-lib/standard-fonts/es/index.js')], outfile: path.join(out, 'standard-fonts.js') });
console.log('vendor listo');
