// Empaqueta solo lo que la app necesita en dist/ (sitio estático para GitHub Pages).
// Requiere haber corrido `pnpm run vendor` antes.
import { cp, mkdir, rm, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist');
await access(path.join(root, 'vendor', 'pdf-lib.js')).catch(() => {
  throw new Error('Falta vendor/. Corre `pnpm run vendor` primero.');
});
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const item of ['index.html', 'styles.css', 'assets', 'src', 'vendor']) {
  await cp(path.join(root, item), path.join(out, item), { recursive: true });
}
await writeFile(path.join(out, '.nojekyll'), '');
console.log('dist/ listo');
