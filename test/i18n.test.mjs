// Paridad de idiomas: mismas claves y mismas variables, sin guiones largos ni textos vacíos.
import { DICT } from '../src/app/i18n.js';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const { en, es } = DICT;
const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
let bad = 0;
const fail = (m) => { bad++; console.log('FALLA', m); };

for (const k of Object.keys(en)) if (!(k in es)) fail(`falta en es: ${k}`);
for (const k of Object.keys(es)) if (!(k in en)) fail(`falta en en: ${k}`);
for (const k of Object.keys(en)) {
  if (!(k in es)) continue;
  if (vars(en[k]) !== vars(es[k])) fail(`variables distintas en ${k}: ${vars(en[k])} vs ${vars(es[k])}`);
  for (const [l, d] of [['en', en], ['es', es]]) {
    if (!d[k].trim()) fail(`vacío ${l}:${k}`);
    if (/[—–]/.test(d[k])) fail(`guion largo en ${l}:${k}`);
    if (/\s{2,}/.test(d[k])) fail(`espacios dobles en ${l}:${k}`);
  }
}
// Todas las claves usadas en el código existen
const used = new Set();
for (const dir of ['src/app', 'src/core']) {
  for (const f of await readdir(dir)) {
    if (!f.endsWith('.js') || f === 'i18n.js') continue;
    const src = await readFile(`${dir}/${f}`, 'utf8');
    for (const m of src.matchAll(/\b(?:t|msg)\('([\w.]+)'/g)) used.add(m[1]);
  }
}
const html = await readFile('index.html', 'utf8');
for (const m of html.matchAll(/data-i18n(?:-title|-aria)?="([\w.]+)"/g)) used.add(m[1]);
for (const id of ['select', 'text', 'image', 'sign', 'draw', 'rect', 'ellipse', 'line', 'arrow', 'highlight', 'whiteout', 'redact', 'link']) used.add(`tool.${id}`);
for (const k of used) {
  if (!(k in en) && !(`${k}.one` in en)) fail(`clave usada sin definir: ${k}`);
}
const unused = Object.keys(en).filter((k) => !used.has(k) && !k.endsWith('.one') && !/^(meta\.|obj\.(text|rect|ellipse|line|arrow|draw|highlight|whiteout|redact|image|link)$)/.test(k));
console.log(`claves: ${Object.keys(en).length} en / ${Object.keys(es).length} es, usadas: ${used.size}`);
if (unused.length) console.log('sin uso aparente (revisar):', unused.join(', '));
assert.equal(bad, 0, `${bad} problemas`);
console.log('i18n ok');
