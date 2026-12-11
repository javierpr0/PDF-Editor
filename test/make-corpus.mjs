// Genera PDFs sintéticos (sin datos personales) para probar el motor.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { writeFile, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'corpus');
const LINES = [
  'Factura 2026-0042',
  'Cliente: Recinto Central S.A. de C.V.',
  'Concepto: Boletos de acceso general, 250 piezas',
  'Total a pagar: $12,500.00 MXN',
  'Año nuevo, café, niño, pingüino',
];

// 1) Standard 14 (fuentes simples WinAnsi sin embeber)
{
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const h = await doc.embedFont(StandardFonts.HelveticaBold);
  const t = await doc.embedFont(StandardFonts.TimesRoman);
  const c = await doc.embedFont(StandardFonts.Courier);
  page.drawText(LINES[0], { x: 50, y: 780, size: 22, font: h });
  page.drawText(LINES[1], { x: 50, y: 740, size: 12, font: t });
  page.drawText(LINES[2], { x: 50, y: 720, size: 12, font: t });
  page.drawText(LINES[3], { x: 50, y: 690, size: 14, font: c, color: rgb(0.1, 0.2, 0.6) });
  page.drawText(LINES[4], { x: 50, y: 660, size: 12, font: t });
  page.drawRectangle({ x: 50, y: 600, width: 200, height: 30, borderColor: rgb(0, 0, 0), borderWidth: 1 });
  await writeFile(path.join(dir, 'std14.pdf'), await doc.save());
}

// 2) TTF embebido con subset (Type0 Identity-H + ToUnicode)
{
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const ttf = await readFile('/System/Library/Fonts/Supplemental/Arial.ttf');
  const f = await doc.embedFont(ttf, { subset: true });
  const page = doc.addPage([595, 842]);
  LINES.forEach((l, i) => page.drawText(l, { x: 50, y: 780 - i * 28, size: 13, font: f }));
  await writeFile(path.join(dir, 'ttf-subset.pdf'), await doc.save());
}

// 3) Imagen, vectores, enlace y formulario
{
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const f = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Formulario de contacto', { x: 50, y: 780, size: 18, font: f });
  const png = await doc.embedPng(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4EIwESMolGF' +
    'ZAEAxgcCAX7wFZkAAAAASUVORK5CYII=', 'base64'));
  page.drawImage(png, { x: 50, y: 600, width: 80, height: 80 });
  page.drawLine({ start: { x: 50, y: 580 }, end: { x: 300, y: 580 }, thickness: 2, color: rgb(0.8, 0, 0) });
  page.drawCircle({ x: 400, y: 640, size: 30, borderColor: rgb(0, 0.5, 0), borderWidth: 2 });
  const form = doc.getForm();
  const nombre = form.createTextField('nombre');
  nombre.setText('Ana Pérez');
  nombre.addToPage(page, { x: 50, y: 520, width: 200, height: 22 });
  const ok = form.createCheckBox('acepto');
  ok.addToPage(page, { x: 50, y: 480, width: 16, height: 16 });
  await writeFile(path.join(dir, 'form-image.pdf'), await doc.save());
}

// 4) Brave headless (Skia/PDF: Type0 subset, TJ con kerning, varias fuentes)
{
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{font-family:Georgia,serif;margin:40px}h1{font-family:Helvetica,Arial,sans-serif}
    p.m{font-family:Menlo,monospace}</style>
    <h1>Informe de ventas</h1>
    <p>Este documento resume las ventas del trimestre. Año nuevo, café, niño.</p>
    <p class="m">codigo: ABC-123 / total = 4,560.75</p>
    <p><b>Negritas</b>, <i>cursivas</i> y texto normal en la misma línea.</p>
    <p>AVATAR Tomás Wave (kerning) &amp; ligaduras: office affinity</p>`;
  const tmp = path.join(dir, '_tmp.html');
  await writeFile(tmp, html);
  try {
    execFileSync('/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', [
      '--headless=new', '--disable-gpu', '--no-pdf-header-footer',
      `--print-to-pdf=${path.join(dir, 'brave.pdf')}`, `file://${tmp}`,
    ], { stdio: 'ignore', timeout: 60000 });
  } catch (e) { console.log('brave falló:', e.message); }
  await (await import('node:fs/promises')).rm(tmp, { force: true });
}
console.log('corpus listo');
