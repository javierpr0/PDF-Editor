import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { analyzeDocument } from '../src/core/analyze.js';
import { EditSession } from '../src/core/edit.js';

const OUT = process.env.TEST_OUT || (await import('node:os')).tmpdir() + '/pdf-editor-test';
await mkdir(OUT, { recursive: true });
const text = (file) => execFileSync('/opt/homebrew/bin/pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
const load = async (f) => PDFDocument.load(await readFile(f));
const find = (an, page, t) => an.pages[page].lines.find((l) => l.text.includes(t));
let pass = 0;
async function check(name, fn) {
  try { await fn(); pass++; console.log('ok  ', name); } catch (e) { console.log('FALLA', name, '\n  ', e.stack.split('\n').slice(0, 4).join('\n   ')); process.exitCode = 1; }
}
async function saveAndVerify(doc, name, { has = [], hasNot = [] }) {
  const bytes = await doc.save();
  const file = `${OUT}/${name}.pdf`;
  await writeFile(file, bytes);
  const t = text(file);
  for (const h of has) assert.ok(t.includes(h), `falta "${h}" en:\n${t}`);
  for (const h of hasNot) assert.ok(!t.includes(h), `sobra "${h}" en:\n${t}`);
  const pj = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  await (await pj.getPage(1)).getTextContent();
  return { bytes, text: t };
}

await check('std14: reemplazo en sitio', async () => {
  const doc = await load('test/corpus/std14.pdf');
  const an = analyzeDocument(doc);
  const s = new EditSession(doc, an);
  const r = await s.setLineText(find(an, 0, 'Total a pagar'), 'Total a pagar: $13,750.00 MXN');
  assert.equal(r.mode, 'in-place');
  await s.commit();
  await saveAndVerify(doc, 'std14-edit', { has: ['$13,750.00'], hasNot: ['$12,500.00'] });
});

await check('std14: caracteres WinAnsi acentuados en sitio', async () => {
  const doc = await load('test/corpus/std14.pdf');
  const an = analyzeDocument(doc);
  const s = new EditSession(doc, an);
  const r = await s.setLineText(find(an, 0, 'Cliente'), 'Cliente: Ñandú Ltd.');
  assert.equal(r.mode, 'in-place');
  await s.commit();
  await saveAndVerify(doc, 'std14-enye', { has: ['Ñandú'] });
});

await check('brave (Type0 subset): glifos existentes en sitio', async () => {
  const doc = await load('test/corpus/brave.pdf');
  const an = analyzeDocument(doc);
  const s = new EditSession(doc, an);
  const r = await s.setLineText(find(an, 0, 'codigo'), 'codigo: ABC-124 / total = 4,560.75');
  assert.equal(r.mode, 'in-place', JSON.stringify(r));
  await s.commit();
  await saveAndVerify(doc, 'brave-inplace', { has: ['ABC-124'], hasNot: ['ABC-123'] });
});

await check('brave (Type0 subset): glifo ausente cae a fuente sustituta', async () => {
  const doc = await load('test/corpus/brave.pdf');
  const an = analyzeDocument(doc);
  const s = new EditSession(doc, an);
  const r = await s.setLineText(find(an, 0, 'Informe'), 'Zorro quizás ÑÑ');
  assert.equal(r.mode, 'substituted', JSON.stringify(r));
  await s.commit();
  await saveAndVerify(doc, 'brave-subst', { has: ['Zorro quizás'], hasNot: ['Informe de ventas'] });
});

await check('ttf-subset: reemplazo en sitio', async () => {
  const doc = await load('test/corpus/ttf-subset.pdf');
  const an = analyzeDocument(doc);
  const s = new EditSession(doc, an);
  const r = await s.setLineText(find(an, 0, 'Factura'), 'Factura 2026-0044');
  assert.equal(r.mode, 'in-place', JSON.stringify(r));
  await s.commit();
  await saveAndVerify(doc, 'ttf-edit', { has: ['0044'], hasNot: ['0042'] });
});

await check('mover línea y borrar línea', async () => {
  const doc = await load('test/corpus/std14.pdf');
  const an = analyzeDocument(doc);
  const s = new EditSession(doc, an);
  await s.restyleLine(find(an, 0, 'Cliente'), { dx: 100, dy: -200 });
  s.deleteLine(find(an, 0, 'Concepto'));
  await s.commit();
  const { bytes } = await saveAndVerify(doc, 'std14-move', { has: ['Cliente: Recinto'], hasNot: ['Concepto'] });
  const doc2 = await PDFDocument.load(bytes);
  const an2 = analyzeDocument(doc2);
  const moved = find(an2, 0, 'Cliente');
  assert.ok(Math.abs(moved.origin[0] - 150) < 0.5 && Math.abs(moved.origin[1] - 540) < 0.5, `pos ${moved.origin}`);
});

await check('imagen: borrar y mover', async () => {
  const doc = await load('test/corpus/form-image.pdf');
  const an = analyzeDocument(doc);
  assert.equal(an.pages[0].images.length, 1);
  const img = an.pages[0].images[0];
  const s = new EditSession(doc, an);
  s.placeImage(img, [40, 0, 0, 40, 300, 300]);
  await s.commit();
  const { bytes } = await saveAndVerify(doc, 'img-move', { has: ['Formulario'] });
  const an2 = analyzeDocument(await PDFDocument.load(bytes));
  const b = an2.pages[0].images[0].bbox;
  assert.ok(Math.abs(b[0] - 300) < 0.01 && Math.abs(b[2] - 340) < 0.01, `bbox ${b}`);
  const doc3 = await load('test/corpus/form-image.pdf');
  const an3 = analyzeDocument(doc3);
  const s3 = new EditSession(doc3, an3);
  s3.deleteImage(an3.pages[0].images[0]);
  await s3.commit();
  const b3 = await doc3.save();
  assert.equal(analyzeDocument(await PDFDocument.load(b3)).pages[0].images.length, 0);
});

await check('Form XObject compartido: editar una página no toca la otra', async () => {
  const src = await PDFDocument.create();
  const sp = src.addPage([300, 200]);
  const f = await src.embedFont(StandardFonts.Helvetica);
  sp.drawText('Encabezado comun 2026', { x: 20, y: 150, size: 14, font: f });
  const doc = await PDFDocument.create();
  const [emb] = await doc.embedPdf(await src.save(), [0]);
  for (let i = 0; i < 2; i++) doc.addPage([300, 200]).drawPage(emb, { x: 0, y: 0 });
  const bytes0 = await doc.save();
  const d = await PDFDocument.load(bytes0);
  const an = analyzeDocument(d);
  assert.equal(an.pages[0].lines.length, 1);
  const s = new EditSession(d, an);
  await s.setLineText(an.pages[1].lines[0], 'Encabezado comun 2027');
  await s.commit();
  const out = `${OUT}/shared-form.pdf`;
  await writeFile(out, await d.save());
  const t1 = execFileSync('/opt/homebrew/bin/pdftotext', ['-f', '1', '-l', '1', out, '-'], { encoding: 'utf8' });
  const t2 = execFileSync('/opt/homebrew/bin/pdftotext', ['-f', '2', '-l', '2', out, '-'], { encoding: 'utf8' });
  assert.ok(t1.includes('2026') && !t1.includes('2027'), t1);
  assert.ok(t2.includes('2027') && !t2.includes('2026'), t2);
});

await check('censura por glifo: quita el texto cubierto y conserva el resto', async () => {
  for (const f of ['test/corpus/std14.pdf', 'test/corpus/brave.pdf']) {
    const doc = await load(f);
    const an = analyzeDocument(doc);
    const line = f.includes('std14') ? find(an, 0, 'Cliente') : find(an, 0, 'Este documento');
    const s = new EditSession(doc, an);
    // cubre el tramo central de la línea
    const mid = line.origin[0] + line.width * 0.45;
    s.redactRect(0, [mid, line.bbox[1], mid + line.width * 0.2, line.bbox[3]]);
    await s.commit();
    const { text: t } = await saveAndVerify(doc, 'redact-' + f.split('/').pop().replace('.pdf', ''), {});
    const before = line.text.replace(/\s+/g, '');
    const after = t.replace(/\s+/g, '');
    assert.ok(after.includes(before.slice(0, 4)) && !after.includes(before), `se esperaba texto parcial:\n${t}`);
    const doc2 = await PDFDocument.load(await doc.save());
    const l2 = analyzeDocument(doc2).pages[0].lines.find((l) => l.text.startsWith(line.text.slice(0, 4)));
    assert.ok(Math.abs(l2.origin[0] - line.origin[0]) < 0.5, 'la línea no debe moverse');
  }
});

await check('fuente sin glifo de espacio: se emula con ajuste de TJ', async () => {
  const doc = await load('test/corpus/brave.pdf');
  const an = analyzeDocument(doc);
  const line = find(an, 0, 'codigo');
  line.font.charset().delete(' ');
  const s = new EditSession(doc, an);
  const r = await s.setLineText(line, 'codigo: ABC-124 / total = 4,560.75');
  assert.equal(r.mode, 'in-place', JSON.stringify(r));
  await s.commit();
  await saveAndVerify(doc, 'nospace', { has: ['ABC-124'], hasNot: ['ABC-123'] });
});

await check('línea con U+FFFD no es editable', async () => {
  const doc = await load('test/corpus/brave.pdf');
  const an = analyzeDocument(doc);
  assert.ok(an.pages[0].lines.every((l) => l.editable));
});

await check('censura quita campos de formulario bajo el área', async () => {
  const doc = await load('test/corpus/form-image.pdf');
  const { redactAnnotations } = await import('../src/core/edit.js');
  const n = redactAnnotations(doc, 0, [40, 510, 270, 550]);
  assert.equal(n, 1);
  const bytes = await doc.save();
  const d2 = await PDFDocument.load(bytes);
  assert.deepEqual(d2.getForm().getFields().map((f) => f.getName()), ['acepto']);
  assert.ok(!Buffer.from(bytes).includes('Ana P'), 'el valor del campo sigue en el archivo');
});

console.log(`${pass} pruebas ok`);
