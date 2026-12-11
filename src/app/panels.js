// Paneles: propiedades de la selección, inspector del documento y miniaturas de páginas.
import { h, fmt, bytesHuman, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { t, tr } from './i18n.js';
import { FONT_CSS, rgbToHex, hexToRgb } from './objects.js';

const fontKind = (f) => `${f.subtype ?? f.type}, ${f.embedded ? t('line.embedded') : t('line.notEmbedded')}${f.subset ? ` (${t('line.subset')})` : ''}`;
const fontList = (app) => [...Object.keys(FONT_CSS), ...app.doc.customFonts.map((f) => f.name)];

export class Panels {
  constructor(app) {
    this.app = app;
    this.propsEl = document.getElementById('panel-props');
    this.inspectEl = document.getElementById('panel-inspect');
    this.thumbsEl = document.getElementById('thumbs');
    this.railActions = document.getElementById('railActions');
    this.thumbRev = -1;
    this.dragFrom = null;
    document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => this.showTab(t.dataset.tab)));
  }

  showTab(name) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === name));
    this.propsEl.hidden = name !== 'props';
    this.inspectEl.hidden = name !== 'inspect';
    if (name === 'inspect') this.renderInspect();
  }

  // ------------------------------------------------ Propiedades
  renderProps() {
    const { app } = this;
    const el = this.propsEl;
    el.textContent = '';
    const sel = app.sel;
    const doc = app.doc;
    if (!doc.loaded) {
      el.append(h('p', { class: 'muted' }, t('props.none')));
      return;
    }
    if (doc.readOnly) el.append(h('div', { class: 'note err' }, doc.readOnlyReason));
    if (!sel) return this._propsDocument(el);
    if (sel.kind === 'line') return this._propsLine(el, sel);
    if (sel.kind === 'image') return this._propsImage(el, sel);
    if (sel.kind === 'path') return this._propsPath(el, sel);
    if (sel.kind === 'obj') return this._propsObj(el, sel);
  }

  _propsDocument(el) {
    const { app } = this;
    const doc = app.doc;
    const ins = doc.inspection;
    el.append(h('h3', {}, t('doc.title')));
    if (ins) {
      const totals = doc.analysis.pages.reduce((a, p) => ({ t: a.t + p.lines.length, i: a.i + p.images.length, v: a.v + p.paths.length }), { t: 0, i: 0, v: 0 });
      el.append(h('dl', { class: 'kv' },
        h('dt', {}, t('doc.pages')), h('dd', {}, String(ins.meta.pages)),
        h('dt', {}, t('doc.lines')), h('dd', {}, String(totals.t)),
        h('dt', {}, t('doc.images')), h('dd', {}, String(totals.i)),
        h('dt', {}, t('doc.vectors')), h('dd', {}, String(totals.v)),
        h('dt', {}, t('doc.fields')), h('dd', {}, String(ins.fields.length)),
        h('dt', {}, t('doc.fonts')), h('dd', {}, String(ins.fonts.length)),
        h('dt', {}, t('common.size')), h('dd', {}, bytesHuman(ins.meta.byteLength)),
      ));
    }
    el.append(h('h3', {}, t('howto.title')));
    el.append(h('ul', { class: 'list' },
      h('li', {}, t('howto.1')),
      h('li', {}, t('howto.2')),
      h('li', {}, t('howto.3')),
    ));
    el.append(h('div', { class: 'row' },
      h('label', { for: 'chkDetect', style: { width: 'auto' } }, t('detect.show')),
      h('input', { type: 'checkbox', id: 'chkDetect', checked: app.viewer.showDetect, on: { change: (e) => app.setShowDetect(e.target.checked) } }),
    ));
    el.append(h('h3', {}, t('newStyle.title')));
    el.append(this._styleControls());
  }

  _styleControls() {
    const { app } = this;
    const s = app.style;
    return h('div', {},
      this._row(t('common.color'), h('input', { type: 'color', value: s.color, on: { input: (e) => { s.color = e.target.value; } } })),
      this._row(t('common.strokeWidth'), h('input', { type: 'number', min: 0.5, max: 40, step: 0.5, value: s.width, on: { input: (e) => { s.width = +e.target.value || 1; } } })),
      this._row(t('common.fill'), h('input', { type: 'checkbox', checked: s.fillOn, on: { change: (e) => { s.fillOn = e.target.checked; } } }), h('input', { type: 'color', value: s.fill, on: { input: (e) => { s.fill = e.target.value; } } })),
      this._row(t('newStyle.highlighter'), h('input', { type: 'color', value: s.highlight, on: { input: (e) => { s.highlight = e.target.value; } } })),
      this._row(t('common.text'), h('select', { on: { change: (e) => { s.font = e.target.value; } } }, fontList(app).map((f) => h('option', { value: f, selected: f === s.font }, f))),
        h('input', { type: 'number', min: 4, max: 200, value: s.fontSize, style: { maxWidth: '60px' }, on: { input: (e) => { s.fontSize = +e.target.value || 12; } } })),
      h('div', { class: 'row' }, h('button', { class: 'btn small', on: { click: () => app.pickFont() } }, t('font.load')),
        'queryLocalFonts' in window ? h('button', { class: 'btn small', on: { click: () => app.pickLocalFonts() } }, t('font.system')) : null),
      window.isSecureContext ? null : h('p', { class: 'muted' }, t('font.https')),
    );
  }

  _row(label, ...ctrls) {
    return h('div', { class: 'row' }, h('label', {}, label), ...ctrls);
  }

  _propsLine(el, sel) {
    const { app } = this;
    const line = app.findLine(sel.id);
    if (!line) { el.append(h('p', { class: 'muted' }, t('props.gone'))); return; }
    const f = line.font;
    el.append(h('h3', {}, t('line.title')));
    el.append(h('dl', { class: 'kv' },
      h('dt', {}, t('common.font')), h('dd', {}, f.baseFont || '(sin nombre)'),
      h('dt', {}, t('line.type')), h('dd', {}, fontKind(f)),
      h('dt', {}, t('common.size')), h('dd', {}, `${fmt(line.size)} pt`),
      h('dt', {}, t('common.color')), h('dd', {}, rgbToHex(line.fill)),
      h('dt', {}, t('line.position')), h('dd', {}, `${fmt(line.origin[0])}, ${fmt(line.origin[1])} pt`),
      h('dt', {}, t('line.width')), h('dd', {}, `${fmt(line.width)} pt`),
    ));
    if (!line.editable) { el.append(h('div', { class: 'note warn' }, tr(line.reason))); return; }
    const chars = f.charset ? f.charset().size : 0;
    el.append(h('div', { class: 'note' },
      f.fullSet ? t('line.noteStd')
        : t('line.noteEmbedded', { n: chars })));
    el.append(h('h3', {}, t('line.content')));
    const ta = h('textarea', { value: line.text, rows: 3, style: { width: '100%', minHeight: '60px' } });
    el.append(ta, h('div', { class: 'row' }, h('button', { class: 'btn small primary', on: { click: () => app.applyLineText(line, ta.value.replace(/\n/g, ' ')) } }, t('line.apply'))));
    el.append(h('h3', {}, t('common.style')));
    const size = h('input', { type: 'number', min: 2, max: 400, step: 0.5, value: fmt(line.size, 2) });
    const color = h('input', { type: 'color', value: rgbToHex(line.fill) });
    el.append(this._row(t('common.size'), size), this._row(t('common.color'), color));
    el.append(h('div', { class: 'row' },
      h('button', { class: 'btn small', on: { click: () => app.restyleLine(line, { size: +size.value, color: hexToRgb(color.value) }) } }, t('line.applyStyle')),
      h('button', { class: 'btn small danger', on: { click: () => app.deleteLine(line) } }, t('line.delete')),
    ));
  }

  _propsImage(el, sel) {
    const { app } = this;
    const im = app.doc.analysis?.pages[sel.page]?.images[sel.idx];
    if (!im) { el.append(h('p', { class: 'muted' }, t('props.gone'))); return; }
    el.append(h('h3', {}, t('img.title')));
    el.append(h('dl', { class: 'kv' },
      h('dt', {}, t('img.pixels')), h('dd', {}, `${im.width ?? '?'} × ${im.height ?? '?'}`),
      h('dt', {}, t('img.colors')), h('dd', {}, im.colorSpace || (im.inline ? t('img.inline') : '?')),
      h('dt', {}, t('img.compression')), h('dd', {}, (im.filter || []).join(', ') || t('common.none.f')),
      h('dt', {}, t('img.mask')), h('dd', {}, im.hasMask ? t('common.yes') : t('common.no')),
      h('dt', {}, t('img.onPage')), h('dd', {}, `${fmt(im.bbox[2] - im.bbox[0])} × ${fmt(im.bbox[3] - im.bbox[1])} pt`),
    ));
    el.append(h('div', { class: 'row' },
      h('button', { class: 'btn small', on: { click: () => app.replaceImage(sel) } }, t('img.replace')),
      h('button', { class: 'btn small danger', on: { click: () => app.deleteImage(sel) } }, t('common.delete')),
    ));
    el.append(h('p', { class: 'muted' }, t('img.hint')));
  }

  _propsPath(el, sel) {
    const { app } = this;
    const pa = app.doc.analysis?.pages[sel.page]?.paths[sel.idx];
    if (!pa) return;
    el.append(h('h3', {}, t('path.title')));
    el.append(h('dl', { class: 'kv' },
      h('dt', {}, t('common.fill')), h('dd', {}, pa.fill ? rgbToHex(pa.fill) : t('path.noFill')),
      h('dt', {}, t('path.stroke')), h('dd', {}, pa.stroke ? rgbToHex(pa.stroke) : t('path.noStroke')),
      h('dt', {}, t('common.size')), h('dd', {}, `${fmt(pa.bbox[2] - pa.bbox[0])} × ${fmt(pa.bbox[3] - pa.bbox[1])} pt`),
      h('dt', {}, t('path.points')), h('dd', {}, String(pa.segments)),
    ));
    el.append(h('div', { class: 'row' }, h('button', { class: 'btn small danger', on: { click: () => app.deletePath(sel) } }, t('path.delete'))));
  }

  _propsObj(el, sel) {
    const { app } = this;
    const o = app.store.items.find((x) => x.id === sel.id);
    if (!o) return;
    const commit = (label = 'Change object') => { app.viewer.redrawObject(o); app.objectsChanged(label); };
    const NAMES = { text: t('obj.text'), rect: t('obj.rect'), ellipse: t('obj.ellipse'), line: t('obj.line'), arrow: t('obj.arrow'), draw: t('obj.draw'), highlight: t('obj.highlight'), whiteout: t('obj.whiteout'), redact: t('obj.redact'), image: t('obj.image'), link: t('obj.link') };
    el.append(h('h3', {}, NAMES[o.type] || o.type));
    const color = (key, label) => this._row(label, h('input', { type: 'color', value: o[key] || '#000000', on: { input: (e) => { o[key] = e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } }));
    const range = (key, label, min, max, step) => this._row(label, h('input', { type: 'range', min, max, step, value: o[key], on: { input: (e) => { o[key] = +e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } }));
    if (o.type === 'text') {
      const ta = h('textarea', { value: o.text, on: { input: (e) => { o.text = e.target.value; app.viewer.redrawObject(o); }, change: () => commit('Edit added text') } });
      el.append(h('div', { class: 'row' }, ta));
      el.append(this._row(t('common.font'), h('select', { on: { change: (e) => { o.font = e.target.value; commit(); } } }, fontList(app).map((f) => h('option', { value: f, selected: f === o.font }, f)))));
      el.append(this._row(t('common.size'), h('input', { type: 'number', min: 2, max: 400, value: o.size, on: { input: (e) => { o.size = +e.target.value || 12; app.viewer.redrawObject(o); }, change: () => commit() } })));
      el.append(color('color', t('common.color')));
      el.append(this._row(t('common.style'),
        h('label', {}, h('input', { type: 'checkbox', checked: o.bold, on: { change: (e) => { o.bold = e.target.checked; commit(); } } }), ' ' + t('obj.bold')),
        h('label', {}, h('input', { type: 'checkbox', checked: o.italic, on: { change: (e) => { o.italic = e.target.checked; commit(); } } }), ' ' + t('obj.italic'))));
    }
    if (o.type === 'rect' || o.type === 'ellipse') {
      el.append(color('stroke', t('obj.border')), this._row(t('common.strokeWidth'), h('input', { type: 'number', min: 0, max: 40, step: 0.5, value: o.width, on: { input: (e) => { o.width = +e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } })));
      el.append(this._row(t('common.fill'), h('input', { type: 'checkbox', checked: !!o.fill, on: { change: (e) => { o.fill = e.target.checked ? '#ffe600' : ''; commit(); this.renderProps(); } } }), o.fill ? h('input', { type: 'color', value: o.fill, on: { input: (e) => { o.fill = e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } }) : null));
      el.append(range('opacity', t('common.opacity'), 0.1, 1, 0.05));
    }
    if (['line', 'arrow', 'draw'].includes(o.type)) {
      el.append(color('stroke', t('common.color')), this._row(t('common.strokeWidth'), h('input', { type: 'number', min: 0.5, max: 40, step: 0.5, value: o.width, on: { input: (e) => { o.width = +e.target.value || 1; app.viewer.redrawObject(o); }, change: () => commit() } })));
      el.append(range('opacity', t('common.opacity'), 0.1, 1, 0.05));
    }
    if (o.type === 'highlight') el.append(color('fill', t('common.color')), range('opacity', t('obj.intensity'), 0.2, 1, 0.05));
    const eyedropper = () => h('button', { class: 'btn small', title: t('obj.eyedropperTitle'), on: { click: () => app.pickColor((hex) => { o.fill = hex; commit(); this.renderProps(); }) } }, t('obj.eyedropper'));
    if (o.type === 'whiteout') el.append(color('fill', t('common.color')), h('div', { class: 'row' }, eyedropper()));
    if (o.type === 'redact') {
      el.append(this._row(t('common.fill'), h('input', { type: 'checkbox', checked: !!o.fill, on: { change: (e) => { o.fill = e.target.checked ? '#000000' : ''; commit(); this.renderProps(); } } }), h('span', { class: 'muted' }, o.fill ? t('obj.paint') : t('obj.onlyRemove'))));
      if (o.fill) el.append(color('fill', t('common.color')), h('div', { class: 'row' }, eyedropper()));
      el.append(h('div', { class: 'note' }, t('obj.redactNote1')));
      el.append(h('div', { class: 'note warn' }, t('obj.redactNote2')));
    }
    if (o.type === 'image') el.append(range('opacity', t('common.opacity'), 0.1, 1, 0.05));
    if (o.type === 'link') {
      el.append(this._row(t('obj.address'), h('input', { type: 'text', value: o.url, on: { input: (e) => { o.url = e.target.value; }, change: () => commit() } })));
      if (!safeUrl(o.url)) el.append(h('div', { class: 'note warn' }, t('obj.badUrl')));
    }
    el.append(h('div', { class: 'row' },
      h('button', { class: 'btn small', on: { click: () => app.duplicateObject(o.id) } }, t('common.duplicate')),
      h('button', { class: 'btn small', on: { click: () => app.reorderObject(o.id, 1) } }, t('obj.front')),
      h('button', { class: 'btn small', on: { click: () => app.reorderObject(o.id, -1) } }, t('obj.back')),
      h('button', { class: 'btn small danger', on: { click: () => app.deleteObject(o.id) } }, t('common.delete')),
    ));
  }

  // ------------------------------------------------ Inspector
  renderInspect() {
    const { app } = this;
    const el = this.inspectEl;
    el.textContent = '';
    if (!app.doc.loaded) { el.append(h('p', { class: 'muted' }, t('inspect.empty'))); return; }
    const ins = app.doc.inspection;
    if (!ins) { el.append(h('div', { class: 'note err' }, app.doc.readOnlyReason)); return; }
    const sec = (title, count, body, open = false) => {
      const d = h('details', { open }, h('summary', {}, h('span', {}, title), h('span', { class: 'muted num' }, count === null ? '' : String(count))), h('div', {}, body));
      el.append(d);
    };

    // Metadatos editables
    const inputs = {};
    const metaRows = ['Title', 'Author', 'Subject', 'Keywords'].map((k) => {
      const labels = { Title: t('meta.Title'), Author: t('meta.Author'), Subject: t('meta.Subject'), Keywords: t('meta.Keywords') };
      inputs[k] = h('input', { type: 'text', value: ins.meta.info[k] || '' });
      return this._row(labels[k], inputs[k]);
    });
    const ro = Object.entries(ins.meta.info).filter(([k]) => !['Title', 'Author', 'Subject', 'Keywords'].includes(k));
    sec(t('inspect.meta'), null, [
      ...metaRows,
      h('div', { class: 'row' }, h('button', { class: 'btn small', on: { click: () => app.setMetadata(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value]))) } }, t('meta.save'))),
      h('dl', { class: 'kv' },
        h('dt', {}, t('meta.version')), h('dd', {}, ins.meta.pdfVersion || '?'),
        h('dt', {}, t('meta.encrypted')), h('dd', {}, ins.meta.encrypted ? t('common.yes') : t('common.no')),
        h('dt', {}, t('meta.xmp')), h('dd', {}, ins.meta.xmp ? t('common.yes') : t('common.no')),
        h('dt', {}, t('meta.tagged')), h('dd', {}, ins.meta.tagged ? t('meta.accessible') : t('common.no')),
        h('dt', {}, t('meta.lang')), h('dd', {}, ins.meta.lang || '-'),
        ...ro.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
      ),
    ], true);

    // Páginas
    sec(t('doc.pages'), ins.pages.length, h('ul', { class: 'list' }, ins.pages.map((p) => h('li', { class: 'link', on: { click: () => app.viewer.scrollToPage(p.index) } },
      h('strong', {}, t('inspect.page', { n: p.index + 1 })), ' ' + t('inspect.pageInfo', { w: fmt(p.width), h: fmt(p.height), r: p.rotation }),
      h('div', { class: 'muted' }, t('inspect.pageCounts', { t: p.counts.text, i: p.counts.images, v: p.counts.vectors, a: p.counts.annotations })),
      p.cropBox ? h('div', { class: 'muted' }, `CropBox ${p.cropBox.map((v) => fmt(v)).join(' ')}`) : null,
    ))));

    // Textos
    const textBody = h('div', {});
    const q = h('input', { type: 'text', class: 'inp', placeholder: t('inspect.search'), style: { width: '100%', marginBottom: '6px' } });
    const list = h('ul', { class: 'list' });
    const fill = () => {
      list.textContent = '';
      const term = q.value.trim().toLowerCase();
      let shown = 0;
      for (const p of app.doc.analysis.pages) for (const l of p.lines) {
        if (term && !l.text.toLowerCase().includes(term)) continue;
        if (shown++ >= 300) break;
        list.append(h('li', { class: 'link', on: { click: () => app.focusLine(l) } },
          h('div', { class: 'sample' }, l.text),
          h('div', { class: 'muted' }, t('inspect.textMeta', { p: l.page + 1, font: l.font.baseFont || '?', size: fmt(l.size) }) + (l.editable ? '' : t('inspect.readOnly')))));
      }
      if (!shown) list.append(h('li', { class: 'muted' }, term ? t('inspect.noMatches') : t('inspect.noText')));
    };
    q.addEventListener('input', fill);
    fill();
    textBody.append(q, list);
    sec(t('inspect.texts'), app.doc.analysis.pages.reduce((a, p) => a + p.lines.length, 0), textBody);

    // Fuentes
    sec(t('doc.fonts'), ins.fonts.length, ins.fonts.length ? h('ul', { class: 'list' }, ins.fonts.map((f) => h('li', {},
      h('strong', {}, tr(f.name)),
      h('div', { class: 'muted' }, `${f.type} · ${tr(f.encoding)} · ${fontKind(f)}`.replace(`${f.type}, `, '')),
      h('div', { class: 'muted' }, t('inspect.glyphs', { n: f.glyphsUsed, pages: f.pages.join(', ') || '-' })),
      f.readonly ? h('div', { class: 'chip' }, tr(f.reason)) : null,
    ))) : h('p', { class: 'muted' }, t('inspect.noFonts')));

    // Imágenes (con recorte de lo que se ve en la página para reconocer firmas, sellos y marcas de agua)
    const overlaps = (a, b) => {
      const ix = Math.max(0, Math.min(a.bbox[2], b.bbox[2]) - Math.max(a.bbox[0], b.bbox[0]));
      const iy = Math.max(0, Math.min(a.bbox[3], b.bbox[3]) - Math.max(a.bbox[1], b.bbox[1]));
      const ar = (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]);
      return ar > 0 && (ix * iy) / ar > 0.5;
    };
    const imgItems = ins.images.map((im, k) => {
      const stacked = ins.images.filter((o, j) => j !== k && o.page === im.page && overlaps(im, o)).length;
      const cv = h('canvas', { width: 96, height: 40 });
      this._cropInto(im.page, im.bbox, cv);
      return h('li', { class: 'link', on: { click: () => app.focusImage(im.page, k) } },
        h('div', { class: 'imgrow' }, cv, h('div', {},
          t('inspect.imageItem', { p: im.page + 1, w: im.width ?? '?', h: im.height ?? '?' }),
          h('div', { class: 'muted' }, `${im.colorSpace || (im.inline ? t('img.inline') : '?')} · ${(im.filter || []).join(', ') || t('img.uncompressed')}`),
          h('div', {}, im.hasMask ? h('span', { class: 'chip' }, t('inspect.transparent')) : null, stacked ? h('span', { class: 'chip' }, t('inspect.stacked', { n: stacked })) : null))));
    });
    sec(t('doc.images'), ins.images.length, ins.images.length ? h('div', {},
      h('p', { class: 'muted' }, t('inspect.imagesHelp')),
      h('ul', { class: 'list' }, imgItems)) : h('p', { class: 'muted' }, t('inspect.noImages')));

    // Vectores
    const vecs = app.doc.analysis.pages.map((p) => p.paths.length);
    sec(t('doc.vectors'), vecs.reduce((a, b) => a + b, 0), h('ul', { class: 'list' }, vecs.map((n, i) => h('li', {}, t('inspect.vectorsPage', { p: i + 1, n })))));

    // Anotaciones
    const annots = ins.pages.flatMap((p) => p.annots.map((a) => ({ ...a, page: p.index })));
    sec(t('inspect.annots'), annots.length, annots.length ? h('ul', { class: 'list' }, annots.map((a) => h('li', { class: 'link', on: { click: () => app.viewer.scrollToPage(a.page) } },
      h('strong', {}, a.subtype), t('inspect.annotPage', { p: a.page + 1 }),
      a.uri ? h('div', { class: 'muted' }, a.uri) : null,
      a.dest !== undefined && a.dest >= 0 ? h('div', { class: 'muted' }, t('inspect.goesTo', { p: a.dest + 1 })) : null,
      a.contents ? h('div', { class: 'muted' }, a.contents) : null))) : h('p', { class: 'muted' }, t('inspect.noAnnots')));

    // Formularios
    sec(t('inspect.fields'), ins.fields.length, ins.fields.length ? h('ul', { class: 'list' }, ins.fields.map((f) => h('li', { class: 'link', on: { click: () => app.viewer.scrollToPage(f.widgets[0]?.page ?? 0, 0) } },
      h('strong', {}, f.name), ` · ${f.type}`,
      h('div', { class: 'muted' }, t('inspect.fieldValue', { v: Array.isArray(f.value) ? f.value.join(', ') : String(f.value ?? '') }) + (f.readOnly ? t('inspect.readOnlyField') : '') + (f.required ? t('inspect.required') : ''))))) : h('p', { class: 'muted' }, t('inspect.noForm')));

    // Marcadores
    const flat = (items, d = 0) => items.flatMap((it) => [{ ...it, d }, ...flat(it.children, d + 1)]);
    const marks = flat(ins.outlines);
    sec(t('inspect.bookmarks'), marks.length, marks.length ? h('ul', { class: 'list' }, marks.map((m) => h('li', { class: m.page >= 0 ? 'link' : '', style: { paddingLeft: `${4 + m.d * 14}px` }, on: { click: () => m.page >= 0 && app.viewer.scrollToPage(m.page) } }, tr(m.title), m.page >= 0 ? h('span', { class: 'muted' }, `  ${t('inspect.pageShort', { p: m.page + 1 })}`) : null))) : h('p', { class: 'muted' }, t('inspect.noBookmarks')));

    // Otros
    sec(t('inspect.misc'), ins.attachments.length + ins.layers.length + ins.scripts.length + ins.signatures, h('div', {},
      h('dl', { class: 'kv' },
        h('dt', {}, t('inspect.attachments')), h('dd', {}, ins.attachments.map((a) => a.file || a.name).join(', ') || t('common.none.m')),
        h('dt', {}, t('inspect.layers')), h('dd', {}, ins.layers.map(tr).join(', ') || t('common.none.f')),
        h('dt', {}, t('inspect.js')), h('dd', {}, ins.scripts.map(tr).join(', ') || t('common.none.m')),
        h('dt', {}, t('inspect.signatures')), h('dd', {}, String(ins.signatures)),
      ),
      ins.signatures ? h('div', { class: 'note warn' }, t('inspect.sigWarn')) : null));
  }

  async _cropInto(pageIndex, bbox, cv) {
    const doc = this.app.doc;
    const key = `${doc.rev}:${pageIndex}`;
    this._pageCache ||= new Map();
    let full = this._pageCache.get(key);
    if (!full) {
      if (this._pageCache.size > 3) this._pageCache.clear();
      full = (async () => {
        const page = doc.pdfPages[pageIndex];
        const vp = page.getViewport({ scale: 2 });
        const c = document.createElement('canvas');
        c.width = Math.floor(vp.width);
        c.height = Math.floor(vp.height);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, canvas: c, viewport: vp }).promise;
        return { c, vp };
      })();
      this._pageCache.set(key, full);
    }
    try {
      const { c, vp } = await full;
      const [x0, y0] = vp.convertToViewportPoint(bbox[0], bbox[1]);
      const [x1, y1] = vp.convertToViewportPoint(bbox[2], bbox[3]);
      const sx = Math.min(x0, x1), sy = Math.min(y0, y1), sw = Math.max(1, Math.abs(x1 - x0)), sh = Math.max(1, Math.abs(y1 - y0));
      const k = Math.min(96 / sw, 72 / sh);
      cv.width = Math.max(1, Math.round(sw * k));
      cv.height = Math.max(1, Math.round(sh * k));
      cv.getContext('2d').drawImage(c, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    } catch { /* la vista previa es opcional */ }
  }

  // ------------------------------------------------ Miniaturas
  async renderThumbs() {
    const { app } = this;
    const doc = app.doc;
    const ctn = this.thumbsEl;
    const rev = doc.rev;
    ctn.textContent = '';
    document.getElementById('pageCount').textContent = doc.loaded ? String(doc.pageCount) : '';
    this.railActions.textContent = '';
    if (!doc.loaded) return;
    if (!doc.readOnly) {
      this.railActions.append(
        h('button', { class: 'btn small', title: t('pages.blankTitle'), on: { click: () => app.insertBlank() } }, t('pages.blank')),
        h('button', { class: 'btn small', title: t('pages.mergeTitle'), on: { click: () => app.mergeInput() } }, t('pages.merge')),
      );
    }
    this.thumbRev = rev;
    for (let i = 0; i < doc.pageCount; i++) {
      const page = doc.pdfPages[i];
      const vp = page.getViewport({ scale: 1 });
      const scale = 120 / vp.width;
      const tvp = page.getViewport({ scale: scale * (window.devicePixelRatio || 1) });
      const canvas = h('canvas', { width: Math.floor(tvp.width), height: Math.floor(tvp.height), style: { width: `${Math.floor(tvp.width / (window.devicePixelRatio || 1))}px` } });
      const tb = doc.readOnly ? null : h('div', { class: 'tb' },
        h('button', { title: t('thumb.rotate'), 'aria-label': t('thumb.rotateAria'), innerHTML: icon('rotate').replace('<svg', '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"'), on: { click: (e) => { e.stopPropagation(); app.rotatePage(i); } } }),
        h('button', { title: t('common.duplicate'), 'aria-label': t('thumb.duplicateAria'), innerHTML: icon('copy').replace('<svg', '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"'), on: { click: (e) => { e.stopPropagation(); app.duplicatePage(i); } } }),
        h('button', { title: t('thumb.delete'), 'aria-label': t('thumb.delete'), innerHTML: icon('trash').replace('<svg', '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"'), on: { click: (e) => { e.stopPropagation(); app.deletePage(i); } } }),
      );
      const th = h('div', { class: `thumb${i === app.viewer.current ? ' cur' : ''}`, draggable: !doc.readOnly, dataset: { i }, tabindex: 0, role: 'button', 'aria-label': t('thumb.page', { n: i + 1 }) },
        canvas, h('span', { class: 'n' }, String(i + 1)), tb);
      th.addEventListener('click', () => app.viewer.scrollToPage(i));
      th.addEventListener('keydown', (e) => { if (e.key === 'Enter') app.viewer.scrollToPage(i); });
      th.addEventListener('dragstart', (e) => { this.dragFrom = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); });
      th.addEventListener('dragover', (e) => {
        if (this.dragFrom === null) return;
        e.preventDefault();
        const r = th.getBoundingClientRect();
        const before = e.clientY < r.top + r.height / 2;
        ctn.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
        th.classList.add(before ? 'drop-before' : 'drop-after');
      });
      th.addEventListener('dragleave', () => th.classList.remove('drop-before', 'drop-after'));
      th.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = this.dragFrom;
        this.dragFrom = null;
        const r = th.getBoundingClientRect();
        let to = e.clientY < r.top + r.height / 2 ? i : i + 1;
        ctn.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
        if (from === null || from === undefined) return;
        if (to > from) to--;
        if (to !== from) app.movePage(from, to);
      });
      th.addEventListener('dragend', () => { this.dragFrom = null; ctn.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after')); });
      ctn.append(th);
      // render diferido para no bloquear
      page.render({ canvasContext: canvas.getContext('2d'), canvas, viewport: tvp }).promise.catch(() => {});
      if (rev !== doc.rev) return;
    }
  }

  markCurrent(i) {
    this.thumbsEl.querySelectorAll('.thumb').forEach((t) => t.classList.toggle('cur', +t.dataset.i === i));
    this.thumbsEl.querySelector('.thumb.cur')?.scrollIntoView({ block: 'nearest' });
  }
}
