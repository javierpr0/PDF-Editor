// Inspector: todo lo que compone el PDF, en datos planos (sin DOM) para el panel.
import { PDFName, PDFDict, PDFArray, PDFStream, PDFRef, PDFBool, PDFTextField, PDFCheckBox, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFSignature, PDFButton } from 'pdf-lib';
import { dget, dname, dnum, resolve, arrNums, nameOf, numOf, textOf, N, msg } from './pdfutil.js';

const safe = (fn, fallback) => {
  try { return fn(); } catch { return fallback; }
};

const INFO_KEYS = ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate'];

export function inspectDocument(doc, analysis, { pdfVersion = null, encrypted = false, byteLength = 0 } = {}) {
  const ctx = doc.context;
  const catalog = doc.catalog;
  const pageRefs = doc.getPages().map((p) => p.ref.tag);
  const pageIndexOf = (obj) => {
    const r = obj instanceof PDFRef ? obj.tag : null;
    return r ? pageRefs.indexOf(r) : -1;
  };

  // ---- metadatos
  const info = {};
  const infoDict = safe(() => resolve(ctx, ctx.trailerInfo.Info), null);
  if (infoDict instanceof PDFDict) {
    for (const k of INFO_KEYS) {
      const v = textOf(dget(ctx, infoDict, k));
      if (v) info[k] = v;
    }
    for (const [k, v] of infoDict.entries()) {
      const key = k.decodeText();
      if (!INFO_KEYS.includes(key)) {
        const t = textOf(resolve(ctx, v));
        if (t) info[key] = t;
      }
    }
  }
  const xmp = dget(ctx, catalog, 'Metadata') instanceof PDFStream;
  const markInfo = dget(ctx, catalog, 'MarkInfo');
  const meta = {
    info, xmp, pdfVersion, encrypted, byteLength, pages: pageRefs.length,
    tagged: markInfo instanceof PDFDict && dget(ctx, markInfo, 'Marked') === PDFBool.True,
    lang: textOf(dget(ctx, catalog, 'Lang')),
    pageLayout: dname(ctx, catalog, 'PageLayout'),
    hasStructTree: !!dget(ctx, catalog, 'StructTreeRoot'),
  };

  // ---- fuentes
  const fontUse = new Map();
  for (const p of analysis.pages) for (const s of p.segments) {
    const set = fontUse.get(s.font) || new Set();
    set.add(p.index + 1);
    fontUse.set(s.font, set);
  }
  const fonts = analysis.an.fontList.map((f) => ({
    id: f.id, name: f.baseFont || msg('font.unnamed'), rawName: f.baseFontRaw, type: f.subtype, embedded: f.embedded, subset: f.subset,
    bold: f.bold, italic: f.italic, mono: f.mono, serif: f.serif,
    encoding: safe(() => { const e = dget(ctx, f.dict, 'Encoding'); return e instanceof PDFName ? e.decodeText() : e instanceof PDFDict ? dname(ctx, e, 'BaseEncoding') || msg('enc.custom') : f.composite ? msg('enc.cid') : msg('enc.standard'); }, ''),
    glyphsUsed: f.usedCodes.size, readonly: f.readonly, reason: f.reason,
    pages: [...(fontUse.get(f) || [])].sort((a, b) => a - b),
    editableChars: safe(() => [...f.charset().keys()].join(''), ''),
  }));

  // ---- páginas
  const pages = analysis.pages.map((p) => {
    const node = p.page.node;
    const box = (n) => safe(() => arrNums(ctx, resolve(ctx, node.get(N(n)))), undefined);
    const annots = [];
    const aArr = safe(() => resolve(ctx, node.get(N('Annots'))), null);
    if (aArr instanceof PDFArray) {
      for (let k = 0; k < aArr.size(); k++) {
        const a = resolve(ctx, aArr.get(k));
        if (!(a instanceof PDFDict)) continue;
        annots.push(describeAnnot(ctx, a, aArr.get(k), pageIndexOf));
      }
    }
    return {
      index: p.index, width: p.size.width, height: p.size.height, rotation: p.page.getRotation().angle,
      mediaBox: box('MediaBox'), cropBox: box('CropBox'), trimBox: box('TrimBox'), bleedBox: box('BleedBox'), artBox: box('ArtBox'),
      userUnit: dnum(ctx, node, 'UserUnit'),
      counts: { text: p.lines.length, images: p.images.length, vectors: p.paths.length, annotations: annots.length, forms: p.forms.length },
      annots,
    };
  });

  // ---- campos de formulario
  const fields = safe(() => {
    const form = doc.getForm();
    return form.getFields().map((f) => {
      const name = f.getName();
      const type = f instanceof PDFTextField ? 'TextField' : f instanceof PDFCheckBox ? 'CheckBox' : f instanceof PDFDropdown ? 'Dropdown'
        : f instanceof PDFOptionList ? 'OptionList' : f instanceof PDFRadioGroup ? 'RadioGroup' : f instanceof PDFSignature ? 'Signature'
        : f instanceof PDFButton ? 'Button' : 'Unknown';
      let value; let options;
      safe(() => {
        if (type === 'TextField') value = f.getText();
        else if (type === 'CheckBox') value = f.isChecked();
        else if (type === 'Dropdown' || type === 'OptionList') { value = f.getSelected(); options = f.getOptions(); }
        else if (type === 'RadioGroup') { value = f.getSelected(); options = f.getOptions(); }
      });
      const widgets = f.acroField.getWidgets().map((w) => {
        const r = w.getRectangle();
        const pi = pageIndexOf(w.P());
        return { page: pi >= 0 ? pi : findWidgetPage(doc, w), rect: [r.x, r.y, r.x + r.width, r.y + r.height] };
      });
      return { name, type, value, options, readOnly: safe(() => f.isReadOnly(), false), required: safe(() => f.isRequired(), false), widgets };
    });
  }, []);

  // ---- marcadores
  const outlines = safe(() => readOutlines(ctx, dget(ctx, catalog, 'Outlines'), pageIndexOf, 0), []);

  // ---- adjuntos, capas, JavaScript
  const attachments = safe(() => {
    const out = [];
    const names = dget(ctx, catalog, 'Names');
    const ef = names ? dget(ctx, names, 'EmbeddedFiles') : null;
    const walk = (node) => {
      if (!(node instanceof PDFDict)) return;
      const arr = dget(ctx, node, 'Names');
      if (arr instanceof PDFArray) for (let k = 0; k + 1 < arr.size(); k += 2) {
        const fs = resolve(ctx, arr.get(k + 1));
        if (fs instanceof PDFDict) out.push({ name: textOf(resolve(ctx, arr.get(k))), file: textOf(dget(ctx, fs, 'UF') || dget(ctx, fs, 'F')), description: textOf(dget(ctx, fs, 'Desc')) });
      }
      const kids = dget(ctx, node, 'Kids');
      if (kids instanceof PDFArray) for (let k = 0; k < kids.size(); k++) walk(resolve(ctx, kids.get(k)));
    };
    walk(ef);
    return out;
  }, []);

  const layers = safe(() => {
    const oc = dget(ctx, catalog, 'OCProperties');
    const arr = oc ? dget(ctx, oc, 'OCGs') : null;
    const out = [];
    if (arr instanceof PDFArray) for (let k = 0; k < arr.size(); k++) out.push(textOf(dget(ctx, resolve(ctx, arr.get(k)), 'Name')) || msg('layer.n', { n: k + 1 }));
    return out;
  }, []);

  const scripts = safe(() => {
    const out = [];
    const open = dget(ctx, catalog, 'OpenAction');
    if (open instanceof PDFDict && dname(ctx, open, 'S') === 'JavaScript') out.push(msg('js.open'));
    const names = dget(ctx, catalog, 'Names');
    if (names && dget(ctx, names, 'JavaScript')) out.push(msg('js.names'));
    if (dget(ctx, catalog, 'AA')) out.push(msg('js.aa'));
    return out;
  }, []);

  const signatures = fields.filter((f) => f.type === 'Signature').length || safe(() => countSigs(ctx, pages), 0);

  const images = analysis.pages.flatMap((p) => p.images.map((im) => ({
    page: p.index, name: im.name, inline: im.inline, width: im.width, height: im.height, colorSpace: im.colorSpace,
    filter: im.filter, bpc: im.bpc, hasMask: im.hasMask, bbox: im.bbox,
  })));

  return { meta, pages, fonts, fields, outlines, attachments, layers, scripts, signatures, images };
}

function findWidgetPage(doc, w) {
  const ref = doc.context.getObjectRef(w.dict);
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const arr = resolve(doc.context, pages[i].node.get(N('Annots')));
    if (arr instanceof PDFArray) for (let k = 0; k < arr.size(); k++) if (arr.get(k) === ref || arr.get(k)?.tag === ref?.tag) return i;
  }
  return 0;
}

function countSigs(ctx, pages) {
  return pages.reduce((a, p) => a + p.annots.filter((x) => x.fieldType === 'Sig').length, 0);
}

function describeAnnot(ctx, a, ref, pageIndexOf) {
  const subtype = dname(ctx, a, 'Subtype') || 'Unknown';
  const rect = arrNums(ctx, dget(ctx, a, 'Rect'));
  const out = {
    subtype, rect, contents: textOf(dget(ctx, a, 'Contents')), author: textOf(dget(ctx, a, 'T')),
    flags: dnum(ctx, a, 'F') ?? 0, fieldName: textOf(dget(ctx, a, 'T')), fieldType: dname(ctx, a, 'FT'),
  };
  if (subtype === 'Link') {
    const act = dget(ctx, a, 'A');
    if (act instanceof PDFDict) {
      const s = dname(ctx, act, 'S');
      if (s === 'URI') out.uri = textOf(dget(ctx, act, 'URI'));
      else if (s === 'GoTo') out.dest = destPage(ctx, dget(ctx, act, 'D'), pageIndexOf);
      else out.action = s;
    }
    const d = dget(ctx, a, 'Dest');
    if (d) out.dest = destPage(ctx, d, pageIndexOf);
  }
  return out;
}

function destPage(ctx, d, pageIndexOf) {
  if (d instanceof PDFArray && d.size()) return pageIndexOf(d.get(0));
  return -1;
}

function readOutlines(ctx, root, pageIndexOf, depth) {
  const out = [];
  if (!(root instanceof PDFDict) || depth > 8) return out;
  let item = dget(ctx, root, 'First');
  let guard = 0;
  while (item instanceof PDFDict && guard++ < 2000) {
    const dest = dget(ctx, item, 'Dest') || (dget(ctx, item, 'A') ? dget(ctx, dget(ctx, item, 'A'), 'D') : null);
    out.push({
      title: textOf(dget(ctx, item, 'Title')) || msg('outline.untitled'),
      page: dest ? destPage(ctx, dest, pageIndexOf) : -1,
      children: readOutlines(ctx, item, pageIndexOf, depth + 1),
    });
    item = dget(ctx, item, 'Next');
  }
  return out;
}
