# Editor PDF

> Editor de PDF que corre en el navegador y reescribe el texto con su fuente original, sin tapar nada con rectángulos blancos.

Interpreta el contenido de cada página, localiza cada línea con su fuente, tamaño, color y posición reales, y escribe los cambios directamente en el archivo. El PDF se lee, se edita y se descarga dentro de la pestaña: no se sube a ningún servidor.

## Contenido

- [Características](#características)
- [Inicio rápido](#inicio-rápido)
- [Uso](#uso)
- [Cómo conserva la fuente original](#cómo-conserva-la-fuente-original)
- [Arquitectura](#arquitectura)
- [Pruebas](#pruebas)
- [Privacidad y seguridad](#privacidad-y-seguridad)
- [Limitaciones](#limitaciones)
- [Solución de problemas](#solución-de-problemas)
- [Dependencias](#dependencias)
- [Licencia](#licencia)
- [Autor](#autor)

## Características

| Área | Qué permite |
| --- | --- |
| **Texto** | Editar en sitio con la fuente original, mover, cambiar tamaño y color, borrar. Aviso explícito cuando hay que sustituir la fuente. |
| **Imágenes** | Mover, redimensionar, reemplazar y eliminar, incluidas firmas y sellos con transparencia apilados sobre otras imágenes. |
| **Vectores** | Seleccionar y eliminar formas. |
| **Formularios** | Rellenar texto, casillas, listas y botones de opción sobre la página. |
| **Objetos nuevos** | Texto, imágenes, firma dibujada, rectángulo, elipse, línea, flecha, trazo libre, resaltador, tapado y enlaces. |
| **Censura real** | Elimina del archivo el texto, las anotaciones y los campos de formulario bajo el área, no solo los oculta. |
| **Páginas** | Girar, duplicar, eliminar, reordenar arrastrando miniaturas, insertar en blanco y unir otro PDF. |
| **Inspector** | Lista todo lo que compone el documento: textos, fuentes, imágenes, vectores, anotaciones, formularios, marcadores, adjuntos, capas, scripts, firmas y metadatos. |
| **Historial** | Deshacer y rehacer hasta 40 pasos, también en cambios de páginas y formularios. |

<details>
<summary>Qué detalla el Inspector</summary>

| Elemento | Información |
| --- | --- |
| Textos | Línea, fuente, tamaño, color y si es editable. Con buscador. |
| Fuentes | Nombre, tipo (Type1, TrueType, Type0, Type3), codificación, si está incrustada o es subconjunto, glifos usados y páginas. |
| Imágenes | Píxeles, espacio de color, compresión, máscara, imágenes superpuestas y vista previa recortada. |
| Vectores | Relleno, trazo, tamaño y número de puntos. |
| Anotaciones y enlaces | Tipo, página, dirección externa o destino interno. |
| Formularios | Nombre, tipo, valor, opciones, solo lectura y obligatorio. |
| Marcadores | Árbol completo con la página de destino. |
| Páginas | Tamaño, giro y cajas MediaBox, CropBox, TrimBox, BleedBox y ArtBox. |
| Otros | Adjuntos, capas, JavaScript, firmas digitales, etiquetado, XMP, versión y cifrado. |

</details>

## Inicio rápido

**Requisitos:** Node.js 20 o superior, [pnpm](https://pnpm.io) y un navegador basado en Chromium (probado en Brave).

```bash
pnpm install
pnpm run vendor
```

Sirve la carpeta del proyecto con cualquier servidor estático que entregue `.js` y `.mjs` como `application/javascript` y `.wasm` como `application/wasm`:

```bash
# Laravel Herd: registra la carpeta y abre http://pdf-editor.test
# Alternativa genérica:
python3 -m http.server 8080    # http://localhost:8080
```

`pnpm run vendor` copia pdf.js y empaqueta pdf-lib y fontkit en `vendor/`, que no se versiona. La aplicación no usa CDN y funciona sin conexión.

> **Fuentes del sistema.** El botón *Fuentes del sistema* usa una API que exige contexto seguro. Abre la aplicación por `https://` o `localhost`. Sin eso puedes usar *Cargar fuente TTF/OTF*.

## Uso

1. **Abrir:** botón *Abrir* o arrastrar el PDF a la ventana.
2. **Editar texto:** con *Editar*, clic en el texto. `Enter` confirma y `Esc` cancela. Un aviso indica si se conservó la fuente.
3. **Mover o borrar:** arrastrar un texto o una imagen lo mueve. `Supr` borra la selección.
4. **Añadir objetos:** elegir una herramienta y arrastrar sobre la página. El panel derecho muestra las propiedades de lo seleccionado.
5. **Descargar:** *Descargar PDF* o `Ctrl/Cmd + S`. El archivo sale con el sufijo `-editado`. Los objetos nuevos y las censuras se incorporan en ese momento.

Si hay objetos nuevos pendientes y reorganizas páginas, se incorporan antes al PDF y se avisa.

### Herramientas

| Herramienta | Atajo | Función |
| --- | --- | --- |
| Editar | `V` | Selecciona y edita texto, imágenes, formas y objetos. |
| Texto | `T` | Cuadro de texto nuevo. |
| Imagen | `I` | Coloca una imagen PNG o JPEG. |
| Firmar | `S` | Firma dibujada, colocada como imagen. No es una firma digital con certificado. |
| Dibujar | `D` | Trazo libre. |
| Rectángulo | `R` | Borde y relleno opcional. |
| Elipse | `O` | Borde y relleno opcional. |
| Línea | `L` | Con `Mayús`, ángulos de 45°. |
| Flecha | `A` | Línea con punta. |
| Resaltar | `H` | Fusión multiplicada: el texto se sigue leyendo. |
| Tapar | `W` | Rectángulo blanco. No elimina lo que hay debajo. |
| Censurar | `X` | Rectángulo que además elimina el contenido cubierto. El color se elige, con cuentagotas para igualar el fondo, o se deja sin relleno. |
| Enlace | `K` | Área que abre `https`, `http`, `mailto` o `tel`. |

### Atajos

| Atajo | Acción |
| --- | --- |
| `Ctrl/Cmd + Z` | Deshacer |
| `Ctrl/Cmd + Shift + Z` o `Ctrl/Cmd + Y` | Rehacer |
| `Ctrl/Cmd + S` | Descargar |
| `Supr` o `Retroceso` | Borrar la selección |
| Flechas (`Shift` para saltos de 10) | Mover un objeto nuevo |
| `Esc` | Cancelar la herramienta o quitar la selección |

### Imágenes apiladas

Una firma suele ser una imagen con transparencia sobre otra, y esas sobre una marca de agua. Las imágenes pequeñas quedan por encima de las grandes, el fondo de página no captura clics y un segundo clic en el mismo punto pasa a la imagen de abajo. El Inspector muestra una vista previa de cada una.

## Cómo conserva la fuente original

El editor no pinta con el texto que extrae pdf.js: lee el flujo de contenido con un intérprete propio.

1. **Lectura.** Un tokenizer recorre el content stream (imágenes en línea, arreglos de `Contents` y Form XObjects anidados) y un intérprete mantiene el estado gráfico y de texto.
2. **Fuentes.** Por cada fuente se arma la tabla de códigos a Unicode (ToUnicode, codificaciones base, `Differences`, anchos `Widths` y `W`) y su inversa.
3. **Líneas.** Los operadores contiguos con la misma fuente, tamaño y línea base forman una línea editable.
4. **Escritura**, con tres caminos:

   | Situación | Resultado |
   | --- | --- |
   | Todos los caracteres existen en la fuente | Se reescribe el operando original. Posición, fuente y orden de dibujo no cambian. |
   | La fuente no tiene glifo de espacio | Se emula con un ajuste dentro de `TJ`. |
   | Falta algún carácter | Se quita el original y se dibuja con la fuente estándar más cercana (por nombre, peso e inclinación). Siempre se avisa. |

5. **Glifos disponibles.** En una fuente incrustada como subconjunto solo cuentan los glifos que el documento ya usa, la única garantía de que existen.
6. **Form XObjects compartidos.** Un encabezado o pie reutilizado en varias páginas se clona antes de editarlo para no alterar las demás.

Medición sobre 45 PDFs reales (facturas, estados de cuenta, permisos, reportes y material académico): 44,620 de 44,637 líneas se reescriben con su propia fuente. Las 17 restantes contienen un carácter que su fuente no incluye o no traen tabla de caracteres, y el editor las sustituye con aviso o las marca como no editables.

## Arquitectura

```
index.html            Página y mapa de importaciones
styles.css            Estilos, con tema claro y oscuro según el sistema
scripts/vendor.mjs    Copia pdf.js y empaqueta pdf-lib y fontkit en vendor/
src/core/             Motor sin DOM, probado en Node
  tokenizer.js          Operadores, operandos y rangos de bytes
  interp.js             Estado gráfico y de texto, imágenes, vectores y Form XObjects
  fonts.js              ToUnicode, codificaciones, anchos y codificación inversa
  analyze.js            Documento completo y agrupación en líneas
  edit.js               Edición en sitio, sustitución, imágenes, censura y commit
  inspect.js            Datos del Inspector
  pdfutil.js            Utilidades sobre los objetos de pdf-lib
src/app/              Interfaz
  main.js               Herramientas, acciones, atajos y descarga
  doc.js                Documento de trabajo e historial
  viewer.js             Render con pdf.js y capas interactivas
  panels.js             Propiedades, Inspector y miniaturas
  objects.js            Objetos nuevos: modelo, DOM e incorporación al PDF
  dom.js, icons.js      Ayudas de DOM e iconos
test/                 Pruebas del motor y generador de PDFs sintéticos
```

```
PDF (bytes) ──> pdf-lib ──> analyzeDocument ──> líneas, imágenes, vectores
     ^                                                   |
     |                                                   v
  guardar <── EditSession.commit() <── acciones <── capas sobre el render de pdf.js
```

Cada cambio se aplica con `EditSession`, se guarda, se recarga el documento y se reanaliza, así que lo que ves es siempre el PDF real. Los objetos nuevos viven aparte, en coordenadas de vista, y se dibujan en el archivo solo al descargar.

## Pruebas

```bash
pnpm run corpus     # genera PDFs sintéticos en test/corpus (requiere Brave en macOS y Arial del sistema)
pnpm test           # edición y comparación contra pdf.js
pnpm run coverage   # mide cuántas líneas de tus PDFs se reescriben con su propia fuente
```

| Archivo | Verifica |
| --- | --- |
| `test/edit.test.mjs` | Edición en sitio y con sustitución, fuentes sin espacio, mover y borrar, imágenes, Form XObject compartido, censura por glifo y de formularios. |
| `test/oracle.mjs` | El texto decodificado coincide con el de pdf.js, usado como referencia. |
| `test/coverage.mjs` | Cobertura de fuente propia sobre PDFs reales. Se ejecuta en local y no envía nada. |
| `test/inspect.test.mjs` | Imprime el resultado del Inspector para revisarlo a mano. |

Los PDFs de `test/corpus` son sintéticos. Los PDFs personales no se versionan: `.gitignore` excluye todos los `*.pdf`.

## Privacidad y seguridad

- El PDF no sale del navegador. No hay servidor, analítica ni peticiones externas en ejecución.
- El texto que viene del documento (contenido, metadatos, nombres de campo, direcciones) entra al DOM con `textContent`. `innerHTML` solo se usa con iconos y etiquetas estáticas del código.
- Las direcciones de enlace se validan al crearlas y al descargar: solo `https`, `http`, `mailto` y `tel`. Los enlaces que ya trae un PDF se listan como texto y no son clicables.
- La censura elimina contenido del archivo. Antes de compartir un documento sensible, comprueba el resultado con una búsqueda de texto.
- `window.app`, útil para depurar, solo existe en `localhost` y en dominios `.test`.

## Limitaciones

- **PDF cifrado:** se abre en solo lectura, porque pdf-lib no descifra.
- **Alineación:** el texto nuevo empieza donde empezaba el original. No se conserva la alineación centrada ni a la derecha.
- **Texto más largo:** puede pisar lo que sigue en la línea. El editor lo avisa.
- **Type3 y CMaps CJK predefinidos:** se listan, no se editan.
- **Texto invisible de OCR:** se detecta y queda en solo lectura.
- **Firmas digitales con certificado:** modificar el PDF las invalida.
- **Escaneos:** no hay OCR. Se puede añadir texto, imágenes y marcas.
- **Censura de imágenes:** una imagen cubierta solo en parte no se recorta.
- **Alfabetos no latinos en texto nuevo:** las fuentes estándar cubren WinAnsi. Carga una TTF u OTF para otros.
- **Páginas con objetos nuevos:** al girar o reordenar, los objetos se incorporan antes al PDF.

## Solución de problemas

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| Página en blanco y error de MIME | El servidor no entrega `.mjs` como JavaScript | Usa otro servidor o configura el tipo MIME. |
| Error al importar `/vendor/...` | Falta generar `vendor/` | `pnpm install && pnpm run vendor`. |
| El texto editado cambia de fuente | La fuente incrustada no tiene ese carácter | Es lo esperado y se avisa. Carga una TTF u OTF equivalente. |
| Un texto no se deja editar | Fuente Type3, sin tabla de caracteres o texto invisible | El motivo aparece al pasar el cursor y en el panel derecho. |
| No aparece *Fuentes del sistema* | Contexto no seguro o navegador sin la API | Abre por `https://` o `localhost`, o carga la fuente a mano. |
| El navegador rechaza `https://` en un `.test` | Certificado local sin confianza en ese navegador | Confía en el certificado de tu servidor local o usa `http://`. |
| El PDF se abre pero no se edita | Está cifrado | Quítale el cifrado con la herramienta que lo creó. |

## Dependencias

| Paquete | Uso | Licencia |
| --- | --- | --- |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | Render y referencia de pruebas | Apache-2.0 |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | Estructura del PDF | MIT |
| [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) | Incrustar fuentes TTF y OTF | MIT |
| [@pdf-lib/standard-fonts](https://github.com/Hopding/standard-fonts) | Métricas y codificaciones estándar | MIT |
| [esbuild](https://esbuild.github.io) | Empaquetado de `vendor/` (solo desarrollo) | MIT |

## Licencia

Sin licencia definida por ahora. Mientras no se publique una, rigen los derechos de autor por defecto.

## Autor

**Eduardo Maldonado**, [www.emac.dev](https://www.emac.dev)
