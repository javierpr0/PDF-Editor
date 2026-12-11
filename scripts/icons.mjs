// Genera src/app/icons.js a partir de assets/icons/*.svg (fuente única de los iconos de la interfaz).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'assets', 'icons');
// Iconos que el código pide por nombre: si falta alguno, la generación falla
const REQUIRED = ['select', 'text', 'image', 'sign', 'draw', 'rect', 'ellipse', 'line', 'arrow', 'highlight', 'whiteout', 'redact', 'link', 'undo', 'redo', 'rotate', 'trash', 'copy'];

const files = (await readdir(dir)).filter((f) => f.endsWith('.svg')).sort();
const icons = {};
for (const f of files) {
  const src = (await readFile(path.join(dir, f), 'utf8')).trim();
  const m = /^<svg\b[^>]*viewBox="0 0 24 24"[^>]*>([\s\S]*)<\/svg>$/.exec(src);
  if (!m) throw new Error(`${f}: debe ser un SVG con viewBox="0 0 24 24"`);
  if (/<(script|style|text|image|use|foreignObject)\b|\son\w+=/i.test(src)) throw new Error(`${f}: contiene elementos no permitidos`);
  icons[path.basename(f, '.svg')] = m[1].replace(/\s*\n\s*/g, '').trim();
}
const missing = REQUIRED.filter((n) => !icons[n]);
if (missing.length) throw new Error(`Faltan iconos: ${missing.join(', ')}`);

const body = Object.entries(icons).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`).join('\n');
await writeFile(path.join(root, 'src', 'app', 'icons.js'), `// Archivo generado por scripts/icons.mjs desde assets/icons/*.svg. No lo edites a mano.
const P = {
${body}
};
export const icon = (name) => \`<svg viewBox="0 0 24 24" aria-hidden="true">\${P[name] || ''}</svg>\`;
`);
console.log(`icons.js generado con ${Object.keys(icons).length} iconos`);
