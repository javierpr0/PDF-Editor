<img src="assets/favicon.svg" alt="" width="64" height="64" align="right">

# PDF Editor

**English** | [Español](README.es.md)

> A PDF editor that runs in the browser and rewrites text in its original font, without covering anything with white boxes.

**Live demo:** [javierpr0.github.io/PDF-Editor](https://javierpr0.github.io/PDF-Editor/)

It interprets each page's content, finds every line of text with its real font, size, color, and position, and writes your changes straight into the file. The PDF is read, edited, and downloaded inside the tab: it is never uploaded to a server.

## Contents

- [Features](#features)
- [Languages](#languages)
- [Quick start](#quick-start)
- [Usage](#usage)
- [How it keeps the original font](#how-it-keeps-the-original-font)
- [Architecture](#architecture)
- [Tests](#tests)
- [Deployment](#deployment)
- [Privacy and security](#privacy-and-security)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)
- [Dependencies](#dependencies)
- [License](#license)
- [Author](#author)

## Features

| Area | What you can do |
| --- | --- |
| **Text** | Edit text in place with the original font, move or delete it, and change its size and color. You get an explicit warning when a font has to be substituted. |
| **Images** | Move, resize, replace, and delete images, including transparent signatures and stamps stacked over other images. |
| **Vectors** | Select and delete shapes. |
| **Forms** | Fill in text fields and select checkboxes, list options, and radio buttons right on the page. |
| **New objects** | Text, images, hand-drawn signatures, rectangles, ellipses, lines, arrows, freehand strokes, highlights, whiteouts, and links. |
| **Redaction** | Permanently removes covered text, annotations, form fields, and almost completely covered images. Other partially covered images remain in the PDF, even if masked. |
| **Pages** | Rotate, duplicate, delete, reorder by dragging thumbnails, insert a blank page, and merge another PDF. |
| **Inspector** | Lists everything the document is made of: text, fonts, images, vectors, annotations, forms, bookmarks, attachments, layers, scripts, signatures, and metadata. |
| **History** | Undo and redo up to 40 steps, including page and form changes. |

<details>
<summary>What the Inspector shows</summary>

| Element | Information |
| --- | --- |
| Text | Line, font, size, color, and whether it is editable. Searchable. |
| Fonts | Name, type (Type1, TrueType, Type0, Type3), encoding, whether it is embedded and whether it is a subset, glyphs used, and pages. |
| Images | Pixels, color space, compression, mask, stacked images, and a cropped preview. |
| Vectors | Fill, stroke, size, and number of points. |
| Annotations and links | Type, page, external address, or internal destination. |
| Forms | Name, type, value, options, whether it is read-only, and whether it is required. |
| Bookmarks | The full tree with each destination page. |
| Pages | Size, rotation, and the MediaBox, CropBox, TrimBox, BleedBox, and ArtBox. |
| Other | Attachments, layers, JavaScript, digital signatures, tagging, XMP, version, and encryption. |

</details>

## Languages

The interface is available in English and Spanish. It starts in English, and the **ES / EN** button in the top bar switches between them instantly. Your choice is stored in the browser (`localStorage`, only the language code).

The strings live in `src/app/i18n.js`. The engine (`src/core`) knows nothing about languages: it returns keyed messages that the interface translates. `pnpm run test:i18n` checks that both versions have the same keys and variables.

## Quick start

**Requirements:** Node.js 20 or later, [pnpm](https://pnpm.io), and a Chromium-based browser (tested in Brave).

```bash
pnpm install
pnpm run vendor
```

Serve the project folder with any static server that delivers `.js` and `.mjs` as `application/javascript` and `.wasm` as `application/wasm`:

```bash
# Laravel Herd: register the folder and open http://pdf-editor.test
# Generic alternative:
python3 -m http.server 8080    # http://localhost:8080
```

`pnpm run vendor` copies pdf.js and bundles pdf-lib and fontkit into `vendor/`, which is not versioned. The app uses no CDN and works offline.

> **System fonts.** The *System fonts* button uses a browser API that requires a secure context. Open the app over HTTPS or on `localhost`. Otherwise, use *Load TTF/OTF font*.

## Usage

1. **Open:** click *Open*, or drag the PDF onto the window.
2. **Edit text:** with *Edit* selected, click the text. `Enter` confirms and `Esc` cancels. A message tells you whether the font was kept.
3. **Move or delete:** drag text or an image to move it. `Delete` removes the selection.
4. **Add objects:** pick a tool and drag on the page. The right panel shows the properties of the selected object.
5. **Download:** *Download PDF* or `Ctrl/Cmd + S`. The file is saved with the `-edited` suffix. New objects and redactions are merged into the file at that moment.

If you rearrange pages while new objects are pending, they're merged into the PDF first, and you'll see a notice.

### Tools

| Tool | Shortcut | Function |
| --- | --- | --- |
| Edit | `V` | Selects and edits text, images, shapes, and objects. |
| Text | `T` | A new text box. |
| Image | `I` | Places a PNG or JPEG image. |
| Sign | `S` | A hand-drawn signature, placed as an image. It is not a certificate-based digital signature. |
| Draw | `D` | Freehand stroke. |
| Rectangle | `R` | Border and optional fill. |
| Ellipse | `O` | Border and optional fill. |
| Line | `L` | Hold `Shift` for 45° angles. |
| Arrow | `A` | A line with an arrowhead. |
| Highlight | `H` | Uses the Multiply blend mode to keep the text readable. |
| Whiteout | `W` | A white rectangle. It does not remove what is underneath. |
| Redact | `X` | A rectangle that removes covered text, annotations, form fields, and almost completely covered images. Other partially covered images aren't erased. Choose its color (use the eyedropper to match the background) or leave it unfilled. |
| Link | `K` | An area that opens an address beginning with `https://`, `http://`, `mailto:`, or `tel:`. |

The shortcuts are the same in both languages.

### Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` or `Ctrl/Cmd + Y` | Redo |
| `Ctrl/Cmd + S` | Download |
| `Delete` or `Backspace` | Delete the selection |
| Arrow keys (`Shift` for steps of 10) | Move a new object |
| `Esc` | Cancel the tool or clear the selection |

### Stacked images

A signature is often a transparent image over another one, both over a watermark. Small images sit above large ones, the page background does not capture clicks, and a second click on the same spot selects the image underneath. The Inspector shows a preview of each one.

## How it keeps the original font

The editor doesn't redraw the page from text extracted by pdf.js: it reads the content stream with its own interpreter.

1. **Reading.** A tokenizer walks the content stream (inline images, `Contents` arrays, and nested Form XObjects) and an interpreter tracks graphics and text state.
2. **Fonts.** For each font it builds the code-to-Unicode table (ToUnicode, base encodings, and `Differences`) and its inverse, along with glyph widths (`Widths` and `W`).
3. **Lines.** Adjacent operators with the same font, size, and baseline form one editable line.
4. **Writing**, in three ways:

   | Situation | Result |
   | --- | --- |
   | Every character exists in the font | The original operand is rewritten. Position, font, and drawing order do not change. |
   | The font has no space glyph | The space is emulated with an adjustment inside `TJ`. |
   | A character is missing | The original is removed and the new text is drawn with the closest standard font (by name, weight, and slant). You are always warned. |

5. **Available glyphs.** In an embedded subset font, only glyphs already used in the document are counted, because those are the only ones known to exist in the font.
6. **Shared Form XObjects.** A header or footer reused across pages is cloned before editing so the other pages stay unchanged.

Measured on 45 real PDFs (invoices, bank statements, permits, reports, and course material): 44,620 of 44,637 lines can be rewritten in their own font. The remaining 17 contain a character their font does not include, or use a font with no character table, and the editor substitutes the font and warns you, or marks those lines as not editable.

## Architecture

```
index.html            Page and import map
styles.css            Styles, with light and dark themes that follow the system
scripts/vendor.mjs    Copies pdf.js and bundles pdf-lib and fontkit into vendor/
src/core/             DOM-free engine, tested in Node
  tokenizer.js          Operators, operands, and byte ranges
  interp.js             Graphics and text state, images, vectors, and Form XObjects
  fonts.js              ToUnicode, encodings, widths, and reverse encoding
  analyze.js            Whole document and grouping into lines
  edit.js               In-place editing, substitution, images, redaction, and commit
  inspect.js            Inspector data
  pdfutil.js            Helpers over pdf-lib objects, and keyed messages
src/app/              Interface
  main.js               Tools, actions, shortcuts, and download
  i18n.js               English and Spanish strings
  doc.js                Working document and history
  viewer.js             Rendering with pdf.js and interactive layers
  panels.js             Properties, Inspector, and thumbnails
  objects.js            New objects: model, DOM, and merging into the PDF
  dom.js, icons.js      DOM helpers and icons
test/                 Engine tests and a synthetic PDF generator
```

```
PDF (bytes) ──> pdf-lib ──> analyzeDocument ──> lines, images, vectors
     ^                                                  |
     |                                                  v
   save  <── EditSession.commit() <── actions <── layers over the pdf.js render
```

Every change goes through `EditSession` and is saved. The editor then reloads and reanalyzes the document, so what you see is always the real PDF. New objects live separately, in view coordinates, and are drawn into the file only when you download.

## Tests

```bash
pnpm run corpus     # generates synthetic PDFs in test/corpus (needs Brave on macOS and the system Arial)
pnpm test           # languages, editing, and comparison against pdf.js
pnpm run coverage   # measures how many lines of your PDFs can be rewritten in their own font
```

| File | Verifies |
| --- | --- |
| `test/i18n.test.mjs` | Both languages have the same keys and variables, and every key used in the code exists. |
| `test/edit.test.mjs` | In-place editing and font substitution, fonts without a space glyph, moving and deleting, images, a shared Form XObject, and redaction of glyphs and form fields. |
| `test/oracle.mjs` | The decoded text matches pdf.js, which is used as the reference. |
| `test/coverage.mjs` | The share of text lines in real PDFs that can be rewritten in their original font. It runs locally and sends nothing anywhere. |
| `test/inspect.test.mjs` | Prints the Inspector output for a manual check. |

The PDFs in `test/corpus` are synthetic. Personal PDFs are never versioned: `.gitignore` excludes every `*.pdf`.

## Deployment

The site is static and is published to GitHub Pages by `.github/workflows/pages.yml` on every push to `master`. The workflow installs the dependencies, runs `pnpm run vendor` and `pnpm run build:pages`, and publishes the `dist/` folder, so `vendor/` never has to be committed. In the repository settings, Pages must use **GitHub Actions** as its source.

To build the same site locally: `pnpm run vendor && pnpm run build:pages`, then serve `dist/` with any static server.

## Privacy and security

- The PDF never leaves the browser. There is no server, analytics, or external request at runtime.
- Text that comes from the document (content, metadata, field names, addresses) enters the DOM through `textContent`. `innerHTML` is only used with static icons and labels from the code itself.
- Link addresses are validated when created and again on download: only `https`, `http`, `mailto`, and `tel`. Links already in a PDF are listed as text and are not clickable.
- Redaction removes the supported content from the file. Partially covered images may only be hidden. Inspect the downloaded PDF and search its text before sharing a sensitive document.
- `window.app`, handy for debugging, only exists on `localhost` and `.test` domains.

## Limitations

- **Encrypted PDFs:** they open read-only, because pdf-lib cannot decrypt.
- **Alignment:** new text starts where the original started. Centered and right alignment are not preserved.
- **Longer text:** it can overlap what follows on the line. The editor warns you.
- **Type3 and predefined CJK CMaps:** they are listed but not edited.
- **Invisible OCR text:** it is detected and kept read-only.
- **Certificate-based digital signatures:** modifying the PDF invalidates them.
- **Scans:** there is no OCR. You can add text, images, and marks.
- **Image redaction:** images that aren't almost completely covered remain in the PDF, even if masked.
- **New text outside WinAnsi:** the standard fonts are limited to WinAnsi. Load a TTF or OTF font to use other characters.
- **Pages with new objects:** when you rotate or reorder, the objects are merged into the PDF first.

## Troubleshooting

| Symptom | Likely cause | What to do |
| --- | --- | --- |
| Blank page and a MIME error | The server does not deliver `.mjs` as JavaScript | Use another server or configure the MIME type. |
| Import error for `/vendor/...` | `vendor/` has not been generated | Run `pnpm install && pnpm run vendor`. |
| Edited text changes font | The embedded font does not have that character | The editor warns you when this happens. Load an equivalent TTF or OTF font to include more characters. |
| Some text can't be edited | Type3 font, no character table, or invisible text | The reason shows on hover and in the right panel. |
| *System fonts* does not appear | Insecure context or a browser without the API | Open over HTTPS or on `localhost`, or load the font manually. |
| The browser rejects `https://` on a `.test` domain | The local certificate is not trusted in that browser | Trust your local server's certificate or use `http://`. |
| The PDF opens but cannot be edited | It is encrypted | Remove the encryption with the tool that created it. |

## Dependencies

| Package | Use | License |
| --- | --- | --- |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`) | Rendering and test reference | Apache-2.0 |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | PDF structure | MIT |
| [@pdf-lib/fontkit](https://github.com/Hopding/fontkit) | Embedding TTF and OTF fonts | MIT |
| [@pdf-lib/standard-fonts](https://github.com/Hopding/standard-fonts) | Standard font metrics and encodings | MIT |
| [esbuild](https://esbuild.github.io) | Bundling `vendor/` (development only) | MIT |

## License

No license has been set yet. Until one is published, default copyright applies.

## Author

**Eduardo Maldonado**, [www.emac.dev](https://www.emac.dev)
