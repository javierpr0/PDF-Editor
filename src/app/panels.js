// Paneles: propiedades de la selección, inspector del documento y miniaturas de páginas.
import { h, fmt, bytesHuman, safeUrl } from './dom.js';
import { icon } from './icons.js';
import { FONT_CSS, rgbToHex, hexToRgb } from './objects.js';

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
      el.append(h('p', { class: 'muted' }, 'Sin documento abierto.'));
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
    el.append(h('h3', {}, 'Documento'));
    if (ins) {
      const totals = doc.analysis.pages.reduce((a, p) => ({ t: a.t + p.lines.length, i: a.i + p.images.length, v: a.v + p.paths.length }), { t: 0, i: 0, v: 0 });
      el.append(h('dl', { class: 'kv' },
        h('dt', {}, 'Páginas'), h('dd', {}, String(ins.meta.pages)),
        h('dt', {}, 'Líneas de texto'), h('dd', {}, String(totals.t)),
        h('dt', {}, 'Imágenes'), h('dd', {}, String(totals.i)),
        h('dt', {}, 'Formas vectoriales'), h('dd', {}, String(totals.v)),
        h('dt', {}, 'Campos'), h('dd', {}, String(ins.fields.length)),
        h('dt', {}, 'Fuentes'), h('dd', {}, String(ins.fonts.length)),
        h('dt', {}, 'Tamaño'), h('dd', {}, bytesHuman(ins.meta.byteLength)),
      ));
    }
    el.append(h('h3', {}, 'Cómo se edita'));
    el.append(h('ul', { class: 'list' },
      h('li', {}, 'Haz clic en un texto para cambiarlo. Si la fuente original tiene los caracteres nuevos se conserva; si no, se avisa y se usa una parecida.'),
      h('li', {}, 'Arrastra un texto para moverlo. Arrastra una imagen para moverla y usa las esquinas para cambiar su tamaño.'),
      h('li', {}, 'Los campos de formulario se rellenan directamente sobre la página.'),
    ));
    el.append(h('div', { class: 'row' },
      h('label', { for: 'chkDetect', style: { width: 'auto' } }, 'Ver elementos detectados'),
      h('input', { type: 'checkbox', id: 'chkDetect', checked: app.viewer.showDetect, on: { change: (e) => app.setShowDetect(e.target.checked) } }),
    ));
    el.append(h('h3', {}, 'Estilo para objetos nuevos'));
    el.append(this._styleControls());
  }

  _styleControls() {
    const { app } = this;
    const s = app.style;
    return h('div', {},
      this._row('Color', h('input', { type: 'color', value: s.color, on: { input: (e) => { s.color = e.target.value; } } })),
      this._row('Grosor', h('input', { type: 'number', min: 0.5, max: 40, step: 0.5, value: s.width, on: { input: (e) => { s.width = +e.target.value || 1; } } })),
      this._row('Relleno', h('input', { type: 'checkbox', checked: s.fillOn, on: { change: (e) => { s.fillOn = e.target.checked; } } }), h('input', { type: 'color', value: s.fill, on: { input: (e) => { s.fill = e.target.value; } } })),
      this._row('Resaltador', h('input', { type: 'color', value: s.highlight, on: { input: (e) => { s.highlight = e.target.value; } } })),
      this._row('Texto', h('select', { on: { change: (e) => { s.font = e.target.value; } } }, fontList(app).map((f) => h('option', { value: f, selected: f === s.font }, f))),
        h('input', { type: 'number', min: 4, max: 200, value: s.fontSize, style: { maxWidth: '60px' }, on: { input: (e) => { s.fontSize = +e.target.value || 12; } } })),
      h('div', { class: 'row' }, h('button', { class: 'btn small', on: { click: () => app.pickFont() } }, 'Cargar fuente TTF/OTF'),
        'queryLocalFonts' in window ? h('button', { class: 'btn small', on: { click: () => app.pickLocalFonts() } }, 'Fuentes del sistema') : null),
      window.isSecureContext ? null : h('p', { class: 'muted' }, 'Para usar las fuentes instaladas en tu equipo abre la página con https://pdf-editor.test.'),
    );
  }

  _row(label, ...ctrls) {
    return h('div', { class: 'row' }, h('label', {}, label), ...ctrls);
  }

  _propsLine(el, sel) {
    const { app } = this;
    const line = app.findLine(sel.id);
    if (!line) { el.append(h('p', { class: 'muted' }, 'La selección ya no existe.')); return; }
    const f = line.font;
    el.append(h('h3', {}, 'Texto detectado'));
    el.append(h('dl', { class: 'kv' },
      h('dt', {}, 'Fuente'), h('dd', {}, f.baseFont || '(sin nombre)'),
      h('dt', {}, 'Tipo'), h('dd', {}, `${f.subtype}${f.embedded ? ', incrustada' : ', no incrustada'}${f.subset ? ' (subconjunto)' : ''}`),
      h('dt', {}, 'Tamaño'), h('dd', {}, `${fmt(line.size)} pt`),
      h('dt', {}, 'Color'), h('dd', {}, rgbToHex(line.fill)),
      h('dt', {}, 'Posición'), h('dd', {}, `${fmt(line.origin[0])}, ${fmt(line.origin[1])} pt`),
      h('dt', {}, 'Ancho'), h('dd', {}, `${fmt(line.width)} pt`),
    ));
    if (!line.editable) { el.append(h('div', { class: 'note warn' }, line.reason)); return; }
    const chars = f.charset ? f.charset().size : 0;
    el.append(h('div', { class: 'note' },
      f.fullSet ? 'La fuente estándar tiene todo el alfabeto latino: los cambios se hacen sin sustituir.'
        : `La fuente incrustada conserva ${chars} caracteres distintos. Un carácter que no esté ahí se dibuja con una fuente parecida y se avisa.`));
    el.append(h('h3', {}, 'Contenido'));
    const ta = h('textarea', { value: line.text, rows: 3, style: { width: '100%', minHeight: '60px' } });
    el.append(ta, h('div', { class: 'row' }, h('button', { class: 'btn small primary', on: { click: () => app.applyLineText(line, ta.value.replace(/\n/g, ' ')) } }, 'Aplicar texto')));
    el.append(h('h3', {}, 'Estilo'));
    const size = h('input', { type: 'number', min: 2, max: 400, step: 0.5, value: fmt(line.size, 2) });
    const color = h('input', { type: 'color', value: rgbToHex(line.fill) });
    el.append(this._row('Tamaño', size), this._row('Color', color));
    el.append(h('div', { class: 'row' },
      h('button', { class: 'btn small', on: { click: () => app.restyleLine(line, { size: +size.value, color: hexToRgb(color.value) }) } }, 'Aplicar estilo'),
      h('button', { class: 'btn small danger', on: { click: () => app.deleteLine(line) } }, 'Borrar texto'),
    ));
  }

  _propsImage(el, sel) {
    const { app } = this;
    const im = app.doc.analysis?.pages[sel.page]?.images[sel.idx];
    if (!im) { el.append(h('p', { class: 'muted' }, 'La selección ya no existe.')); return; }
    el.append(h('h3', {}, 'Imagen detectada'));
    el.append(h('dl', { class: 'kv' },
      h('dt', {}, 'Píxeles'), h('dd', {}, `${im.width ?? '?'} × ${im.height ?? '?'}`),
      h('dt', {}, 'Colores'), h('dd', {}, im.colorSpace || (im.inline ? 'en línea' : '?')),
      h('dt', {}, 'Compresión'), h('dd', {}, (im.filter || []).join(', ') || 'ninguna'),
      h('dt', {}, 'Máscara'), h('dd', {}, im.hasMask ? 'sí' : 'no'),
      h('dt', {}, 'En la página'), h('dd', {}, `${fmt(im.bbox[2] - im.bbox[0])} × ${fmt(im.bbox[3] - im.bbox[1])} pt`),
    ));
    el.append(h('div', { class: 'row' },
      h('button', { class: 'btn small', on: { click: () => app.replaceImage(sel) } }, 'Reemplazar…'),
      h('button', { class: 'btn small danger', on: { click: () => app.deleteImage(sel) } }, 'Eliminar'),
    ));
    el.append(h('p', { class: 'muted' }, 'Arrastra la imagen para moverla. Las esquinas cambian el tamaño (Mayús para deformar). Con imágenes apiladas, haz clic otra vez en el mismo punto para pasar a la de abajo.'));
  }

  _propsPath(el, sel) {
    const { app } = this;
    const pa = app.doc.analysis?.pages[sel.page]?.paths[sel.idx];
    if (!pa) return;
    el.append(h('h3', {}, 'Forma vectorial'));
    el.append(h('dl', { class: 'kv' },
      h('dt', {}, 'Relleno'), h('dd', {}, pa.fill ? rgbToHex(pa.fill) : 'sin relleno'),
      h('dt', {}, 'Trazo'), h('dd', {}, pa.stroke ? rgbToHex(pa.stroke) : 'sin trazo'),
      h('dt', {}, 'Tamaño'), h('dd', {}, `${fmt(pa.bbox[2] - pa.bbox[0])} × ${fmt(pa.bbox[3] - pa.bbox[1])} pt`),
      h('dt', {}, 'Puntos'), h('dd', {}, String(pa.segments)),
    ));
    el.append(h('div', { class: 'row' }, h('button', { class: 'btn small danger', on: { click: () => app.deletePath(sel) } }, 'Eliminar forma')));
  }

  _propsObj(el, sel) {
    const { app } = this;
    const o = app.store.items.find((x) => x.id === sel.id);
    if (!o) return;
    const commit = (label = 'Cambiar objeto') => { app.viewer.redrawObject(o); app.objectsChanged(label); };
    const NAMES = { text: 'Texto añadido', rect: 'Rectángulo', ellipse: 'Elipse', line: 'Línea', arrow: 'Flecha', draw: 'Trazo libre', highlight: 'Resaltado', whiteout: 'Tapado en blanco', redact: 'Censura', image: 'Imagen añadida', link: 'Enlace' };
    el.append(h('h3', {}, NAMES[o.type] || o.type));
    const color = (key, label) => this._row(label, h('input', { type: 'color', value: o[key] || '#000000', on: { input: (e) => { o[key] = e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } }));
    const range = (key, label, min, max, step) => this._row(label, h('input', { type: 'range', min, max, step, value: o[key], on: { input: (e) => { o[key] = +e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } }));
    if (o.type === 'text') {
      const ta = h('textarea', { value: o.text, on: { input: (e) => { o.text = e.target.value; app.viewer.redrawObject(o); }, change: () => commit('Editar texto añadido') } });
      el.append(h('div', { class: 'row' }, ta));
      el.append(this._row('Fuente', h('select', { on: { change: (e) => { o.font = e.target.value; commit(); } } }, fontList(app).map((f) => h('option', { value: f, selected: f === o.font }, f)))));
      el.append(this._row('Tamaño', h('input', { type: 'number', min: 2, max: 400, value: o.size, on: { input: (e) => { o.size = +e.target.value || 12; app.viewer.redrawObject(o); }, change: () => commit() } })));
      el.append(color('color', 'Color'));
      el.append(this._row('Estilo',
        h('label', {}, h('input', { type: 'checkbox', checked: o.bold, on: { change: (e) => { o.bold = e.target.checked; commit(); } } }), ' Negrita'),
        h('label', {}, h('input', { type: 'checkbox', checked: o.italic, on: { change: (e) => { o.italic = e.target.checked; commit(); } } }), ' Cursiva')));
    }
    if (o.type === 'rect' || o.type === 'ellipse') {
      el.append(color('stroke', 'Borde'), this._row('Grosor', h('input', { type: 'number', min: 0, max: 40, step: 0.5, value: o.width, on: { input: (e) => { o.width = +e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } })));
      el.append(this._row('Relleno', h('input', { type: 'checkbox', checked: !!o.fill, on: { change: (e) => { o.fill = e.target.checked ? '#ffe600' : ''; commit(); this.renderProps(); } } }), o.fill ? h('input', { type: 'color', value: o.fill, on: { input: (e) => { o.fill = e.target.value; app.viewer.redrawObject(o); }, change: () => commit() } }) : null));
      el.append(range('opacity', 'Opacidad', 0.1, 1, 0.05));
    }
    if (['line', 'arrow', 'draw'].includes(o.type)) {
      el.append(color('stroke', 'Color'), this._row('Grosor', h('input', { type: 'number', min: 0.5, max: 40, step: 0.5, value: o.width, on: { input: (e) => { o.width = +e.target.value || 1; app.viewer.redrawObject(o); }, change: () => commit() } })));
      el.append(range('opacity', 'Opacidad', 0.1, 1, 0.05));
    }
    if (o.type === 'highlight') el.append(color('fill', 'Color'), range('opacity', 'Intensidad', 0.2, 1, 0.05));
    const eyedropper = () => h('button', { class: 'btn small', title: 'Toma el color de un punto de la página', on: { click: () => app.pickColor((hex) => { o.fill = hex; commit(); this.renderProps(); }) } }, 'Cuentagotas');
    if (o.type === 'whiteout') el.append(color('fill', 'Color'), h('div', { class: 'row' }, eyedropper()));
    if (o.type === 'redact') {
      el.append(this._row('Relleno', h('input', { type: 'checkbox', checked: !!o.fill, on: { change: (e) => { o.fill = e.target.checked ? '#000000' : ''; commit(); this.renderProps(); } } }), h('span', { class: 'muted' }, o.fill ? 'Pintar el área' : 'Solo borrar el contenido')));
      if (o.fill) el.append(color('fill', 'Color'), h('div', { class: 'row' }, eyedropper()));
      el.append(h('div', { class: 'note' }, 'Al descargar se eliminan del PDF el texto cubierto, las anotaciones y campos de formulario bajo el área y las imágenes casi totalmente cubiertas.'));
      el.append(h('div', { class: 'note warn' }, 'Lo que forma parte de una imagen más grande, como un logotipo en el fondo, no se borra: solo lo tapa el relleno. Usa el cuentagotas para igualar el color del fondo.'));
    }
    if (o.type === 'image') el.append(range('opacity', 'Opacidad', 0.1, 1, 0.05));
    if (o.type === 'link') {
      el.append(this._row('Dirección', h('input', { type: 'text', value: o.url, on: { input: (e) => { o.url = e.target.value; }, change: () => commit() } })));
      if (!safeUrl(o.url)) el.append(h('div', { class: 'note warn' }, 'Usa una dirección que empiece por https://, http://, mailto: o tel:'));
    }
    el.append(h('div', { class: 'row' },
      h('button', { class: 'btn small', on: { click: () => app.duplicateObject(o.id) } }, 'Duplicar'),
      h('button', { class: 'btn small', on: { click: () => app.reorderObject(o.id, 1) } }, 'Al frente'),
      h('button', { class: 'btn small', on: { click: () => app.reorderObject(o.id, -1) } }, 'Atrás'),
      h('button', { class: 'btn small danger', on: { click: () => app.deleteObject(o.id) } }, 'Eliminar'),
    ));
  }

  // ------------------------------------------------ Inspector
  renderInspect() {
    const { app } = this;
    const el = this.inspectEl;
    el.textContent = '';
    if (!app.doc.loaded) { el.append(h('p', { class: 'muted' }, 'Abre un PDF para ver su composición.')); return; }
    const ins = app.doc.inspection;
    if (!ins) { el.append(h('div', { class: 'note err' }, app.doc.readOnlyReason)); return; }
    const sec = (title, count, body, open = false) => {
      const d = h('details', { open }, h('summary', {}, h('span', {}, title), h('span', { class: 'muted num' }, count === null ? '' : String(count))), h('div', {}, body));
      el.append(d);
    };

    // Metadatos editables
    const inputs = {};
    const metaRows = ['Title', 'Author', 'Subject', 'Keywords'].map((k) => {
      const labels = { Title: 'Título', Author: 'Autor', Subject: 'Asunto', Keywords: 'Palabras clave' };
      inputs[k] = h('input', { type: 'text', value: ins.meta.info[k] || '' });
      return this._row(labels[k], inputs[k]);
    });
    const ro = Object.entries(ins.meta.info).filter(([k]) => !['Title', 'Author', 'Subject', 'Keywords'].includes(k));
    sec('Documento y metadatos', null, [
      ...metaRows,
      h('div', { class: 'row' }, h('button', { class: 'btn small', on: { click: () => app.setMetadata(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value]))) } }, 'Guardar metadatos')),
      h('dl', { class: 'kv' },
        h('dt', {}, 'Versión PDF'), h('dd', {}, ins.meta.pdfVersion || '?'),
        h('dt', {}, 'Cifrado'), h('dd', {}, ins.meta.encrypted ? 'sí' : 'no'),
        h('dt', {}, 'XMP'), h('dd', {}, ins.meta.xmp ? 'sí' : 'no'),
        h('dt', {}, 'Etiquetado'), h('dd', {}, ins.meta.tagged ? 'sí (accesible)' : 'no'),
        h('dt', {}, 'Idioma'), h('dd', {}, ins.meta.lang || '-'),
        ...ro.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
      ),
    ], true);

    // Páginas
    sec('Páginas', ins.pages.length, h('ul', { class: 'list' }, ins.pages.map((p) => h('li', { class: 'link', on: { click: () => app.viewer.scrollToPage(p.index) } },
      h('strong', {}, `Página ${p.index + 1}`), ` ${fmt(p.width)} × ${fmt(p.height)} pt, giro ${p.rotation}°`,
      h('div', { class: 'muted' }, `${p.counts.text} textos, ${p.counts.images} imágenes, ${p.counts.vectors} formas, ${p.counts.annotations} anotaciones`),
      p.cropBox ? h('div', { class: 'muted' }, `CropBox ${p.cropBox.map((v) => fmt(v)).join(' ')}`) : null,
    ))));

    // Textos
    const textBody = h('div', {});
    const q = h('input', { type: 'text', class: 'inp', placeholder: 'Buscar en el texto', style: { width: '100%', marginBottom: '6px' } });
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
          h('div', { class: 'muted' }, `p. ${l.page + 1} · ${l.font.baseFont || '?'} · ${fmt(l.size)} pt${l.editable ? '' : ' · solo lectura'}`)));
      }
      if (!shown) list.append(h('li', { class: 'muted' }, term ? 'Sin coincidencias.' : 'Este PDF no tiene texto seleccionable (puede ser un escaneo).'));
    };
    q.addEventListener('input', fill);
    fill();
    textBody.append(q, list);
    sec('Textos', app.doc.analysis.pages.reduce((a, p) => a + p.lines.length, 0), textBody);

    // Fuentes
    sec('Fuentes', ins.fonts.length, ins.fonts.length ? h('ul', { class: 'list' }, ins.fonts.map((f) => h('li', {},
      h('strong', {}, f.name),
      h('div', { class: 'muted' }, `${f.type} · ${f.encoding} · ${f.embedded ? 'incrustada' : 'no incrustada'}${f.subset ? ' (subconjunto)' : ''}`),
      h('div', { class: 'muted' }, `${f.glyphsUsed} glifos usados · páginas ${f.pages.join(', ') || '-'}`),
      f.readonly ? h('div', { class: 'chip' }, f.reason) : null,
    ))) : h('p', { class: 'muted' }, 'No hay fuentes: el documento no tiene texto.'));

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
          `Página ${im.page + 1}: ${im.width ?? '?'} × ${im.height ?? '?'} px`,
          h('div', { class: 'muted' }, `${im.colorSpace || (im.inline ? 'en línea' : '?')} · ${(im.filter || []).join(', ') || 'sin compresión'}`),
          h('div', {}, im.hasMask ? h('span', { class: 'chip' }, 'con transparencia') : null, stacked ? h('span', { class: 'chip' }, `superpuesta a ${stacked}`) : null))));
    });
    sec('Imágenes', ins.images.length, ins.images.length ? h('div', {},
      h('p', { class: 'muted' }, 'Una firma o un sello suele ser una imagen con transparencia sobre otra. Con imágenes apiladas, haz clic de nuevo en el mismo punto para pasar a la de abajo.'),
      h('ul', { class: 'list' }, imgItems)) : h('p', { class: 'muted' }, 'Sin imágenes.'));

    // Vectores
    const vecs = app.doc.analysis.pages.map((p) => p.paths.length);
    sec('Formas vectoriales', vecs.reduce((a, b) => a + b, 0), h('ul', { class: 'list' }, vecs.map((n, i) => h('li', {}, `Página ${i + 1}: ${n} trazados`))));

    // Anotaciones
    const annots = ins.pages.flatMap((p) => p.annots.map((a) => ({ ...a, page: p.index })));
    sec('Anotaciones y enlaces', annots.length, annots.length ? h('ul', { class: 'list' }, annots.map((a) => h('li', { class: 'link', on: { click: () => app.viewer.scrollToPage(a.page) } },
      h('strong', {}, a.subtype), ` · página ${a.page + 1}`,
      a.uri ? h('div', { class: 'muted' }, a.uri) : null,
      a.dest !== undefined && a.dest >= 0 ? h('div', { class: 'muted' }, `Va a la página ${a.dest + 1}`) : null,
      a.contents ? h('div', { class: 'muted' }, a.contents) : null))) : h('p', { class: 'muted' }, 'Sin anotaciones.'));

    // Formularios
    sec('Campos de formulario', ins.fields.length, ins.fields.length ? h('ul', { class: 'list' }, ins.fields.map((f) => h('li', { class: 'link', on: { click: () => app.viewer.scrollToPage(f.widgets[0]?.page ?? 0, 0) } },
      h('strong', {}, f.name), ` · ${f.type}`,
      h('div', { class: 'muted' }, `valor: ${Array.isArray(f.value) ? f.value.join(', ') : String(f.value ?? '')}${f.readOnly ? ' · solo lectura' : ''}${f.required ? ' · obligatorio' : ''}`)))) : h('p', { class: 'muted' }, 'Sin formulario.'));

    // Marcadores
    const flat = (items, d = 0) => items.flatMap((it) => [{ ...it, d }, ...flat(it.children, d + 1)]);
    const marks = flat(ins.outlines);
    sec('Marcadores', marks.length, marks.length ? h('ul', { class: 'list' }, marks.map((m) => h('li', { class: m.page >= 0 ? 'link' : '', style: { paddingLeft: `${4 + m.d * 14}px` }, on: { click: () => m.page >= 0 && app.viewer.scrollToPage(m.page) } }, m.title, m.page >= 0 ? h('span', { class: 'muted' }, `  p. ${m.page + 1}`) : null))) : h('p', { class: 'muted' }, 'Sin marcadores.'));

    // Otros
    sec('Adjuntos, capas y scripts', ins.attachments.length + ins.layers.length + ins.scripts.length + ins.signatures, h('div', {},
      h('dl', { class: 'kv' },
        h('dt', {}, 'Adjuntos'), h('dd', {}, ins.attachments.map((a) => a.file || a.name).join(', ') || 'ninguno'),
        h('dt', {}, 'Capas'), h('dd', {}, ins.layers.join(', ') || 'ninguna'),
        h('dt', {}, 'JavaScript'), h('dd', {}, ins.scripts.join(', ') || 'ninguno'),
        h('dt', {}, 'Firmas'), h('dd', {}, String(ins.signatures)),
      ),
      ins.signatures ? h('div', { class: 'note warn' }, 'Modificar un PDF firmado digitalmente invalida la firma.') : null));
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
        h('button', { class: 'btn small', title: 'Insertar página en blanco tras la actual', on: { click: () => app.insertBlank() } }, '+ En blanco'),
        h('button', { class: 'btn small', title: 'Agregar las páginas de otro PDF al final', on: { click: () => app.mergeInput() } }, 'Unir PDF'),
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
        h('button', { title: 'Girar 90°', 'aria-label': 'Girar página', innerHTML: icon('rotate').replace('<svg', '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"'), on: { click: (e) => { e.stopPropagation(); app.rotatePage(i); } } }),
        h('button', { title: 'Duplicar', 'aria-label': 'Duplicar página', innerHTML: icon('copy').replace('<svg', '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"'), on: { click: (e) => { e.stopPropagation(); app.duplicatePage(i); } } }),
        h('button', { title: 'Eliminar página', 'aria-label': 'Eliminar página', innerHTML: icon('trash').replace('<svg', '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"'), on: { click: (e) => { e.stopPropagation(); app.deletePage(i); } } }),
      );
      const th = h('div', { class: `thumb${i === app.viewer.current ? ' cur' : ''}`, draggable: !doc.readOnly, dataset: { i }, tabindex: 0, role: 'button', 'aria-label': `Página ${i + 1}` },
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
