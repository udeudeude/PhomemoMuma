# PhomemoMuma

An independent, mobile-first **general document printer** for the **Phomemo M02**. Open it on an iPhone in **Bluefy** and print directly to the M02 over Bluetooth. No Phomemo account, official app, computer, or local Wi-Fi network is required to communicate with the printer.

**Open:** https://udeudeude.github.io/PhomemoMuma/

## What the application is for

Print PDFs, ordinary documents exported as PDFs, photos, diagrams, and plain text. This is **not primarily a receipt/label composer**. A supplementary text-and-image strip editor is available at `app.html`.

### Document printing

- Import PDFs and text/image files using the iPhone's Files picker.
- Preview individual PDF pages and print one page or a selected page range.
- Three layout modes:
  1. **Whole page** retains the source layout, scaled to the 384-dot print width.
  2. **Trim blank margins** crops whitespace before shrinking, preserving layout at a slightly larger scale.
  3. **Readable text** extracts selectable PDF text and rewraps it for the narrow paper. This is experimental; intricate tables, typography, and multicolumn layouts will not retain their original structure. Scanned PDFs generally lack selectable text.
- Monochrome thresholding for text/diagrams, dithering for photographs, contrast adjustment, rotation, and adjustable margins.
- Photos have a dedicated picker and one-tap **Upright**, **Sideways right**, **Sideways left**, and **Upside down** controls. **Maximize print size** automatically rotates landscape photos to run along the paper feed, keeping their proportions. Photo import defaults to dithering, with crisp black-and-white conversion still available. These controls are committed and statically validated, but are awaiting an on-device print test.
- Actual 384-pixel monochrome preview plus PNG export.
- One page at a time is rasterized and transmitted in row chunks, avoiding loading an entire multipage document as one giant image.

## Device limitations

The original M02 has **384 printable dots** (approximately 48 mm of print width) at **203 dots per inch**, on 53 mm paper. Full US letter or A4 pages become miniatures, and dense small text may not be legible. Use margin trimming or text reflow when legibility matters.

A conventional iPhone **Share → Print → Select Printer** workflow is **not currently supported**: a website in Bluefy cannot register the printer as an AirPrint destination. Import the file using Bluefy instead. A future native application or suitable AirPrint bridge could change the integration route; a bridge would require additional hardware.

## Using it on iPhone

1. Turn on your Phomemo M02 and close the official Phomemo app if it is connected.
2. Open the site above **in Bluefy**, not Safari.
3. Choose a PDF from Files, preview a page, and choose the layout.
4. Tap **Connect M02** and select your printer.
5. Tap **Print this page** or **Print selected pages**.

For a webpage, first create a PDF using the iOS share/print/export facilities and save it in Files. Then open the PDF in PhomemoMuma.

**To verify PDF rendering without a printer:** open the homepage in Bluefy and tap **Open sample PDF (2 pages)**. Compare the whole-page, margin-trimmed, and readable-text modes; switch to page 2. No paper or Bluetooth connection is needed for this check.

## Existing research

See [Prior art and technical findings](docs/PRIOR_ART.md) for related projects, original-M02 caveats, and a prioritized plan to replace slow fixed-delay transmission with verified Bluetooth flow control without jeopardizing the existing working path.

## Automatic PDF layout

PDFs now open in **Automatic (recommended)** mode. The app estimates whether selectable text will become too small for the 384-dot paper width, and checks for illustrations and major vector artwork before choosing to reflow text. If it cannot establish that layout-changing reflow is safe, it trims blank margins while retaining the original page geometry. You can override the selection on any page. See [PDF layout decisions](docs/LAYOUT.md).

The main intake screen now prioritizes **Choose a PDF/image/text file**, **Paste**, **Write text**, and **Choose photo**. Sample PDFs and font calibration are under *Test and calibration tools*. Supported devices can also drop files directly onto the interface. PDF.js is loaded only when needed; the non-PDF interface does not depend on its network availability.

This is still a Bluefy webpage. Ordinary iOS Print-dialog and Share Sheet registration are not provided by a webpage.

## Small readable text and cross-app import

- **Type laboratory:** compare five outline fonts at 12–20 actual printer dots alongside the native unantialiased **Spleen 6×12** pixel font. Tap **Small-font test** for an on-screen comparison or prepare a compact physical calibration sheet. The default for editable text and PDF reflow is **18-dot bold Atkinson Hyperlegible Next**, pending physical testing.
- **Offline font assets:** Atkinson Hyperlegible Next (SIL Open Font License) and Spleen 6×12 (BSD-2-Clause) are bundled in `fonts/` and included in the service worker cache.
- **Quick intake:** use **Paste clipboard** for accessible image or text clipboard content, **Write text** for direct composition or manual long-press paste, or the existing Files/Photos pickers. Clipboard APIs can be restricted in Bluefy; manual paste is the fallback.
- **Offline startup:** PDF.js is loaded **only if a PDF is opened**. The main app, text, and photographs no longer depend on waiting for the external PDF renderer. Initial PDF loading may still require a connection unless PDF.js was previously cached.
- **Physical legibility is not yet verified.** See [Tiny-type research and test procedure](docs/TYPOGRAPHY.md).
- **Dot inspection:** tap **Zoom 2×** above the paper proof to examine individual black pixels; this only changes viewing scale, never the actual print bitmap. The preview now estimates the paper length in millimeters.

## Dithering comparison

Open an image, then inspect **Compare print textures** directly below the actual-size preview. Four rendering methods appear in a two-column grid using the **same 384-dot-wide source detail**, at the same contrast setting:

1. **Crisp black and white:** fixed threshold, particularly suitable for line drawings and text.
2. **Floyd–Steinberg:** serpentine error diffusion for photographic gradients (default for photos).
3. **Atkinson:** lighter, more open error diffusion often useful for small thermal photographs.
4. **Ordered 4×4:** deterministic halftone texture using a Bayer matrix.

Choose **Top**, **Middle**, or **Bottom** to inspect another region of a long page. Tap a method to apply it to the main preview and the exact pixels sent to Bluetooth. The on-screen preview is one-bit, but cannot predict physical print darkness, paper, or battery performance. PDF pages also support comparison, initially collapsed.

No input document or image is uploaded. The comparison runs locally in JavaScript, and the new module has deterministic output checks in `scripts/check.mjs`.

## Bluetooth printer feedback

PhomemoMuma now **attempts a passive subscription** to the M02's `FF03` notification characteristic after connecting over `FF00`/`FF02`. It recognizes `01 01` as a candidate printer-ready credit and `1A 0F 0C` as a candidate print-complete signal, based on verified **M02 Pro** reverse engineering. The technical log and printer-feedback status report observed signals; the original M02's response to those frames remains unverified. If notification subscription is unavailable, printing still works through the existing write characteristic.

**Printing speed is deliberately unchanged:** 20-byte packets and the previously successful 35-millisecond delay remain in place. The notification work establishes evidence needed before safely introducing credit-based pacing on the original M02. No experimental status-probe commands are sent.

## Technical status

**Verified on physical hardware:** Bluefy can discover and connect to a user's M02 via Bluetooth service `FF00` and writable characteristic `FF02`. A short 384-dot raster print and a longer variable-height text print both succeeded.

**Awaiting physical verification:** the PDF/document printing workflow, high-length multipage jobs, four-method dithering output on paper, and FF03 notifications on the original M02. The built-in two-page PDF fixture has been structurally checked, but the browser rendering path has not yet been tested in Bluefy. Images and PDFs are processed within the browser without being uploaded to a service.

The PDF renderer uses Mozilla PDF.js, currently referenced by its pinned version on a content-delivery network and loaded only for PDFs. A network connection may be necessary the first time the renderer is fetched; offline reuse is cached where the browser supports it. Do not assume offline PDF printing is guaranteed until it has been tested in Bluefy.

## Validation

Run `node scripts/check.mjs` to check JavaScript syntax, user-interface references, the sample PDF structure, Bluetooth hooks, and cached assets. GitHub Actions runs the same checks on repository changes. These are static checks, not a substitute for real Bluefy or printer testing.

The pinned legacy PDF renderer is invoked with `isEvalSupported: false` and `enableScripting: false` while a fully verified upgrade is pending. The renderer is served from a content-delivery network, so an initial network connection may be required.

## Utility pages

- [Document printer](https://udeudeude.github.io/PhomemoMuma/): main application
- [Short print and density calibration](https://udeudeude.github.io/PhomemoMuma/print.html)
- [Bluetooth diagnostic](https://udeudeude.github.io/PhomemoMuma/diagnostic.html)
- [Text and image strip editor](https://udeudeude.github.io/PhomemoMuma/app.html)

## Protocol

Printing uses the previously confirmed connection path and the M02 raster protocol: thermal density setup, `GS v 0` row images split into safe batches, and feed/finalization commands. BLE data is sent to the `FF02` characteristic in 20-byte writes with pacing.

This project is not affiliated with Phomemo.

## Physical calibration observations (November 27, 2026)

The user printed the three-strip M02 energy comparison in the order **2 → 4 → 6** on the same paper roll. In the photograph, **4** is visibly darker and more legible than either 2 or 6. The default remains **4**. This is a single physical test, not proof that the energy response is nonmonotonic, because battery voltage, head temperature, and test order may matter.

A revised comparison at `print.html` offers **6 → 4 → 2 → 4**, which tests the order effect and repeats the baseline level. Run it only when practical, preferably with a charged printer and the same roll of paper. Do not interpret the density number as a universally increasing darkness setting until verified.
