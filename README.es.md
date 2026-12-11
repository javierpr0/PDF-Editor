<img src="assets/favicon.svg" alt="" width="64" height="64" align="right">

# Editor PDF

[English](README.md) | **Español**

> Editor de PDF que funciona en el navegador y reescribe el texto con su fuente original, sin tapar nada con rectángulos blancos.

**Demo en vivo:** [javierpr0.github.io/PDF-Editor](https://javierpr0.github.io/PDF-Editor/)

Interpreta el contenido de cada página, localiza cada línea con su fuente, tamaño, color y posición reales, y escribe los cambios directamente en el archivo. El PDF se lee, se edita y se descarga dentro de la pestaña: no se sube a ningún servidor.

## Contenido

- [Características](#características)
- [Idiomas](#idiomas)
- [Inicio rápido](#inicio-rápido)
- [Uso](#uso)
- [Cómo conserva la fuente original](#cómo-conserva-la-fuente-original)
- [Arquitectura](#arquitectura)
- [Pruebas](#pruebas)
- [Despliegue](#despliegue)
- [Privacidad y seguridad](#privacidad-y-seguridad)
- [Limitaciones](#limitaciones)
- [Solución de problemas](#solución-de-problemas)
- [Dependencias](#dependencias)
- [Licencia](#licencia)
- [Autor](#autor)

## Características

| Área | Qué permite |
| --- | --- |
| **Texto** | Editar el texto directamente con la fuente original, moverlo, eliminarlo y cambiar su tamaño y color. Aviso explícito cuando hay que sustituir la fuente. |
| **Imágenes** | Mover, redimensionar, reemplazar y eliminar, incluidas firmas y sellos con transparencia apilados sobre otras imágenes. |
| **Vectores** | Seleccionar y eliminar formas. |
| **Formularios** | Completar campos de texto y seleccionar casillas, opciones de listas y botones de opción directamente en la página. |
| **Objetos nuevos** | Texto, imágenes, firmas dibujadas, rectángulos, elipses, líneas, flechas, trazos libres, resaltados, áreas tapadas y enlaces. |
| **Censura** | Elimina definitivamente el texto, las anotaciones y los campos de formulario cubiertos, así como las imágenes cubiertas casi por completo. Las demás imágenes cubiertas parcialmente permanecen en el PDF, aunque se oculten. |
| **Páginas** | Girar, duplicar, eliminar, reordenar arrastrando miniaturas, insertar una página en blanco y unir otro PDF. |
| **Inspector** | Lista todo lo que compone el documento: textos, fuentes, imágenes, vectores, anotaciones, formularios, marcadores, adjuntos, capas, scripts, firmas y metadatos. |
| **Historial** | Deshacer y rehacer hasta 40 pasos, también en cambios de páginas y formularios. |

<details>
<summary>Qué muestra el Inspector</summary>

| Elemento | Información |
| --- | --- |
| Textos | Línea, fuente, tamaño, color y si es editable. Con buscador. |
| Fuentes | Nombre, tipo (Type1, TrueType, Type0, Type3), codificación, si está incrustada y si es un subconjunto, glifos usados y páginas. |
| Imágenes | Píxeles, espacio de color, compresión, máscara, imágenes apiladas y vista previa recortada. |
| Vectores | Relleno, trazo, tamaño y número de puntos. |
| Anotaciones y enlaces | Tipo, página, dirección externa o destino interno. |
| Formularios | Nombre, tipo, valor, opciones, si es de solo lectura y si es obligatorio. |
| Marcadores | Árbol completo con la página de destino. |
| Páginas | Tamaño, giro y cajas MediaBox, CropBox, TrimBox, BleedBox y ArtBox. |
| Otros | Adjuntos, capas, JavaScript, firmas digitales, etiquetado, XMP, versión y cifrado. |

</details>

## Idiomas

La interfaz está en inglés y en español. Arranca en inglés y el botón **ES / EN** de la barra superior cambia de idioma al instante. La elección se guarda en el navegador (`localStorage`, solo el código del idioma).

Los textos están en `src/app/i18n.js`. El motor (`src/core`) es independiente del idioma: devuelve mensajes identificados por claves que la interfaz traduce. `pnpm run test:i18n` comprueba que las dos versiones tengan las mismas claves y variables.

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

> **Fuentes del sistema.** El botón *Fuentes del sistema* usa una API que requiere un contexto seguro. Abre la aplicación mediante HTTPS o en `localhost`. De lo contrario, usa *Cargar fuente TTF/OTF*.

## Uso

1. **Abrir:** haz clic en *Abrir* o arrastra el PDF a la ventana.
2. **Editar texto:** selecciona *Editar* y haz clic en el texto. `Enter` confirma y `Esc` cancela. Un aviso indica si se conservó la fuente.
3. **Mover o eliminar:** arrastra el texto o la imagen para moverlos. `Supr` (`Delete`) elimina la selección.
4. **Agregar objetos:** elige una herramienta y arrastra sobre la página. El panel derecho muestra las propiedades del objeto seleccionado.
5. **Descargar:** *Descargar PDF* o `Ctrl/Cmd + S`. El archivo se guarda con el sufijo `-editado`. Los objetos nuevos y las censuras se incorporan en ese momento.

Si hay objetos nuevos pendientes y reorganizas páginas, se incorporan primero al PDF y verás un aviso.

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
| Línea | `L` | Mantén presionada la tecla `Shift` para trazar ángulos de 45°. |
| Flecha | `A` | Línea con punta. |
| Resaltar | `H` | Modo de fusión Multiplicar para que el texto siga siendo legible. |
| Tapar | `W` | Rectángulo blanco. No elimina lo que hay debajo. |
| Censurar | `X` | Rectángulo que elimina el texto, las anotaciones y los campos de formulario cubiertos, así como las imágenes cubiertas casi por completo. Las demás imágenes cubiertas parcialmente no se borran. Elige el color (usa el cuentagotas para igualar el fondo) o deja el área sin relleno. |
| Enlace | `K` | Área que abre una dirección que empieza con `https://`, `http://`, `mailto:` o `tel:`. |

Los atajos son los mismos en ambos idiomas.

### Atajos

| Atajo | Acción |
| --- | --- |
| `Ctrl/Cmd + Z` | Deshacer |
| `Ctrl/Cmd + Shift + Z` o `Ctrl/Cmd + Y` | Rehacer |
| `Ctrl/Cmd + S` | Descargar |
| `Supr` (`Delete`) o `Retroceso` (`Backspace`) | Eliminar la selección |
| Flechas (`Shift` para saltos de 10) | Mover un objeto nuevo |
| `Esc` | Cancelar la herramienta o quitar la selección |

### Imágenes apiladas

Una firma suele ser una imagen con transparencia sobre otra, y esas sobre una marca de agua. Las imágenes pequeñas quedan por encima de las grandes, el fondo de la página no intercepta los clics y un segundo clic en el mismo punto selecciona la imagen de abajo. El Inspector muestra una vista previa de cada una.

## Cómo conserva la fuente original

El editor no vuelve a dibujar la página a partir del texto que extrae pdf.js: lee el flujo de contenido con un intérprete propio.

1. **Lectura.** Un analizador léxico (tokenizer) recorre el flujo de contenido (content stream) (imágenes en línea, arreglos de `Contents` y Form XObjects anidados) y un intérprete mantiene el estado gráfico y de texto.
2. **Fuentes.** Para cada fuente se construye la tabla de correspondencias entre códigos y Unicode (ToUnicode, codificaciones base y `Differences`), su inversa y los anchos de glifo (`Widths` y `W`).
3. **Líneas.** Los operadores contiguos con la misma fuente, tamaño y línea base forman una línea editable.
4. **Escritura**, en tres casos:

   | Situación | Resultado |
   | --- | --- |
   | Todos los caracteres existen en la fuente | Se reescribe el operando original. Posición, fuente y orden de dibujo no cambian. |
   | La fuente no tiene glifo de espacio | Se emula con un ajuste dentro de `TJ`. |
   | Falta algún carácter | Se elimina el texto original y se dibuja el nuevo con la fuente estándar más cercana (por nombre, peso e inclinación). Siempre se avisa. |

5. **Glifos disponibles.** En una fuente incrustada como subconjunto solo se tienen en cuenta los glifos que el documento ya usa, porque son los únicos cuya presencia en la fuente está garantizada.
6. **Form XObjects compartidos.** Un encabezado o pie reutilizado en varias páginas se clona antes de editarlo para no alterar las demás.

Medición sobre 45 PDF reales (facturas, estados de cuenta, permisos, reportes y material académico): 44,620 de 44,637 líneas pueden reescribirse con su propia fuente. Las 17 restantes contienen un carácter que su fuente no incluye o usan una fuente sin tabla de caracteres, y el editor sustituye la fuente y muestra un aviso, o marca esas líneas como no editables.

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

Cada cambio se aplica con `EditSession`, se guarda, se recarga el documento y se reanaliza, así que lo que ves es siempre el PDF real. Los objetos nuevos se mantienen por separado, en coordenadas de vista, y se dibujan en el archivo solo al descargar.

## Pruebas

```bash
pnpm run corpus     # genera PDFs sintéticos en test/corpus (requiere Brave en macOS y Arial del sistema)
pnpm test           # edición y comparación contra pdf.js
pnpm run coverage   # mide cuántas líneas de tus PDFs se reescriben con su propia fuente
```

| Archivo | Verifica |
| --- | --- |
| `test/i18n.test.mjs` | Ambos idiomas tienen las mismas claves y variables, y todas las claves usadas en el código existen. |
| `test/edit.test.mjs` | Edición directa y sustitución de fuente, fuentes sin glifo de espacio, movimiento y eliminación, imágenes, Form XObject compartido y censura de glifos y de campos de formulario. |
| `test/oracle.mjs` | El texto decodificado coincide con el de pdf.js, usado como referencia. |
| `test/coverage.mjs` | Porcentaje de líneas de PDF reales que pueden reescribirse con su fuente original. Se ejecuta localmente y no envía datos. |
| `test/inspect.test.mjs` | Imprime el resultado del Inspector para revisarlo a mano. |

Los PDF de `test/corpus` son sintéticos. Los PDF personales no se versionan: `.gitignore` excluye todos los `*.pdf`.

## Despliegue

El sitio es estático y `.github/workflows/pages.yml` lo publica en GitHub Pages con cada push a `master`. El flujo instala las dependencias, ejecuta `pnpm run vendor` y `pnpm run build:pages`, y publica la carpeta `dist/`, así que `vendor/` nunca se tiene que subir al repositorio. En la configuración del repositorio, Pages debe usar **GitHub Actions** como fuente.

Para generar el mismo sitio en local: `pnpm run vendor && pnpm run build:pages`, y sirve `dist/` con cualquier servidor estático.

## Privacidad y seguridad

- El PDF no sale del navegador. No hay servidor, analítica ni peticiones externas en ejecución.
- El texto que viene del documento (contenido, metadatos, nombres de campo, direcciones) entra al DOM con `textContent`. `innerHTML` solo se usa con iconos y etiquetas estáticas del código.
- Las direcciones de enlace se validan al crearlas y al descargar: solo `https`, `http`, `mailto` y `tel`. Los enlaces que ya trae un PDF se listan como texto y no son clicables.
- La censura elimina los tipos de contenido admitidos. Las imágenes cubiertas parcialmente pueden quedar solo ocultas. Revisa el PDF descargado y busca en su texto antes de compartir un documento sensible.
- `window.app`, útil para depurar, solo existe en `localhost` y en dominios `.test`.

## Limitaciones

- **PDF cifrado:** se abre en modo de solo lectura porque pdf-lib no puede descifrarlo.
- **Alineación:** el texto nuevo empieza donde empezaba el original. No se conserva la alineación centrada ni a la derecha.
- **Texto más largo:** puede superponerse a lo que sigue en la línea. El editor te avisa.
- **Type3 y CMaps CJK predefinidos:** se listan, no se editan.
- **Texto invisible de OCR:** se detecta y queda en solo lectura.
- **Firmas digitales con certificado:** modificar el PDF las invalida.
- **Escaneos:** no hay OCR. Puedes agregar texto, imágenes y marcas.
- **Censura de imágenes:** las imágenes que no están cubiertas casi por completo permanecen en el PDF, aunque se oculten.
- **Texto nuevo fuera de WinAnsi:** las fuentes estándar se limitan a WinAnsi. Carga una fuente TTF u OTF para usar otros caracteres.
- **Páginas con objetos nuevos:** al girar o reordenar, los objetos se incorporan antes al PDF.

## Solución de problemas

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| Página en blanco y error de MIME | El servidor no entrega `.mjs` como JavaScript | Usa otro servidor o configura el tipo MIME. |
| Error al importar `/vendor/...` | Falta generar `vendor/` | Ejecuta `pnpm install && pnpm run vendor`. |
| El texto editado cambia de fuente | La fuente incrustada no tiene ese carácter | El editor te avisa cuando esto sucede. Carga una fuente TTF u OTF equivalente para disponer de más caracteres. |
| No puedes editar cierto texto | Fuente Type3, sin tabla de caracteres o texto invisible | El motivo aparece al pasar el cursor y en el panel derecho. |
| No aparece *Fuentes del sistema* | Contexto no seguro o navegador sin la API | Abre la aplicación mediante HTTPS o en `localhost`, o carga la fuente a mano. |
| El navegador rechaza `https://` en un dominio `.test` | El navegador no confía en el certificado local | Confía en el certificado de tu servidor local o usa `http://`. |
| El PDF se abre, pero no puedes editarlo | Está cifrado | Quítale el cifrado con la herramienta que lo creó. |

## Dependencias

| Paquete | Uso | Licencia |
| --- | --- | --- |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | Renderizado y referencia para las pruebas | Apache-2.0 |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | Estructura del PDF | MIT |
| [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) | Incrustar fuentes TTF y OTF | MIT |
| [@pdf-lib/standard-fonts](https://github.com/Hopding/standard-fonts) | Métricas y codificaciones estándar | MIT |
| [esbuild](https://esbuild.github.io) | Empaquetado de `vendor/` (solo desarrollo) | MIT |

## Licencia

Sin licencia definida por ahora. Mientras no se publique una, rigen los derechos de autor por defecto.

## Autor

**Eduardo Maldonado**, [www.emac.dev](https://www.emac.dev)
