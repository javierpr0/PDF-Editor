# Lecciones

- Probar con documentos reales del usuario (Downloads, Documents) desde el primer prototipo, no solo con el corpus sintético. El usuario interrumpió una prueba sintética para pedir el PDF real, y el corpus real (45 PDFs) fue lo que midió la promesa central: 44620 de 44637 líneas se reescriben con su propia fuente.
- Los bundles minificados (esbuild) rompen `constructor.name`: detectar clases de pdf-lib con `instanceof`, nunca por nombre.
- pdf.js 6: `PDFDocumentProxy` no tiene `destroy()`; se destruye el `loadingTask`.
- Herd sirve http://pdf-editor.test sin aviso, el HTTPS da error de certificado en el navegador de pruebas.
- Los PDFs personales no se copian a la carpeta servida: se suben con file_upload desde su ubicación.
