# Automatic PDF layout and intake behavior

Implementation reviewed: December 2, 2026.

## Design principle

The M02 has 384 printable dots across about 48 mm. Standard full-page PDFs can become illegible when naively reduced. **Automatic** layout aims to improve readable prose without silently deleting illustrations, columns or diagrams.

All analysis runs on the iPhone in the browser. Original document contents are not uploaded.

## Printing decisions

PhomemoMuma measures selectable PDF text spans using PDF.js text-item geometry and computes an estimated nominal letter size at the 384-dot paper width. For each page:

1. If there is abundant small selectable prose (at least 110 characters over at least 7 text baselines, typical source text expected below 14.5 printer dots), it considers text reflow.
2. If likely parallel text columns or tables are present, it preserves the page geometry.
3. **Before automatic reflow**, it inspects PDF.js drawing operations for embedded images and substantial vector artwork. If present, it preserves the original page layout rather than silently dropping them.
4. If graphics inspection cannot be completed, automatic mode also preserves the page geometry.
5. Otherwise it trims empty margins while retaining the original page layout, which improves the effective scale without rearranging content.

These thresholds are intentionally conservative heuristics, not a proof of reading-order correctness.

The user can override any automatic decision by explicitly choosing **Whole page**, **Trim blank margins**, or **Readable text**. The app displays the decision and an estimate of nominal text size.

## Known limitations

- Even a predicted 14-dot font can be uncomfortable on thermal paper. The algorithm estimates nominal font-dot height, not measured x-height or actual printed legibility.
- Some PDFs have unusable text extraction ordering or invisible/selectable text overlays on scans. Manual layout-preserving output remains necessary.
- Some diagrams use fonts or glyphs rather than image/vector drawing operators; graphics detection cannot guarantee all complex layouts are detected.
- In multilayer graphics, vector paths may represent minor rules, meaningful diagrams or outlines; the conservative detector reacts to three or more constructed paths.
- PDF pages with embedded fonts, math, multilingual scripts and multicolumn scientific articles may not reflow correctly.
- Rotated pages can produce imperfect text-size estimates; inspect the one-bit preview and choose manual layout if needed.
- Initial PDF.js library loading may require connectivity. Other file types do not require that external library.

## Import routes

On iPhone with Bluefy, use the large file picker, **Paste** (text, image, or supported PDF clipboard data), **Write text**, or **Choose photo**. When rich clipboard access is unavailable, the app retries plain-text clipboard access, then advises long-press Paste in its text editor. Files may also be dropped onto the app on devices that support drag and drop.

The app does **not** register a destination in the ordinary iOS Print dialog or Share Sheet. Those require separate native integration. Files and Photos sharing can be handled by saving or copying content into Files/clipboard and opening it in Bluefy.

## Tests

- `node scripts/check.mjs`: pure classifier tests for prose, diagrams, two columns, and drawing operation flags.
- `node scripts/smoke.mjs`: simulated whole app flows for writing, clipboard fallback, PDF selection/override, preserving embedded images, font chart, image import, and file drops.
- These tests do not run on real iOS Web Bluetooth hardware and cannot establish print-density or thermal-performance outcomes.
