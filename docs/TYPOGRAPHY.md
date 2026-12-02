# Tiny type on the original Phomemo M02

Research and implementation: December 2, 2026.

## Hardware constraints

The verified original M02 raster width is **384 dots** (about **48 mm** of printable width) at approximately **203 dots per inch**, or **7.99 dots per millimeter**. The displayed font-size number is a *nominal canvas font size in printer dots*, not the physical height of an uppercase letter or lowercase x-height.

| Nominal size | Approximate physical type box | Role |
|---|---:|---|
| 12 dots | 1.50 mm | Research limit; Spleen 6×12 bitmap at its native size |
| 14 dots | 1.75 mm | Experimental outline font size |
| 16 dots | 2.00 mm | Compact outline text, to be physically tested |
| 18 dots | 2.25 mm | Current starting setting in bold |
| 20 dots | 2.50 mm | More comfortable candidate |
| 24 dots | 3.00 mm | Regular weight may survive better |

The lowercase x-height is **smaller** than these nominal numbers. A typeface with unusually fine stems can rasterize poorly even at 18 dots.

## Evidence, and what it does *not* prove

- [ReceiptKit's physical thermal font testing](https://www.receiptkit.io/thermal-receipt-fonts) reports bold type at about 18 pixels as readable and regular-weight type significantly harder below 24 pixels on the printers they tested. **This is not an independently replicated M02-specific study.** It is a useful conservative starting point, not the physical limit.
- [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next) was designed for distinct glyph recognition, not specifically for thermal printing. Its open counters and differentiated confusable letters make it worth testing at small sizes. Bundled under the SIL Open Font License: `fonts/OFL.txt`.
- [Verdana legibility research](https://pmc.ncbi.nlm.nih.gov/articles/PMC3428264/) associates relatively large x-height and strong screen-font hinting with better small-font recognition in some conditions; this does **not** establish that Verdana wins on 203-dot thermal paper.
- [Spleen 6×12](https://github.com/fcambus/spleen) is a deliberately constructed 6-column, 12-row **bitmap** font. Because each glyph is drawn as explicit single pixels, it avoids gray anti-aliased strokes that may disappear in thermal printing. This might push the limit below conventional outline fonts, or might simply be too tiny for practical reading. Bundled under BSD-2-Clause: `fonts/Spleen-LICENSE.txt`.
- Menlo may be useful for serial numbers, codes and monospaced columns; Arial is a compact familiar baseline; Georgia is a serif comparison rather than an assumed winner.

## Implementation

The main PhomemoMuma document printer now:

1. Offers **Atkinson Hyperlegible Next, Verdana, Arial, Menlo, Georgia, and Spleen 6×12** for text files and PDF *Readable text* mode.
2. Gives scalable fonts sizes 12, 14, 16, 18, 20, 24 and 28 dots, regular/bold weight, and adjustable line spacing.
3. Restricts Spleen to **12 dots with its original bitmap pixels**. No misleading interpolation or scaling.
4. Provides an on-screen laboratory showing confusable strings `Il1 0O B8 rn m 5S` at 12–20 dots and a 12-dot bitmap specimen.
5. Generates a deliberately compact **physical calibration chart**, roughly 104 mm long. The printed chart compares five outline typefaces at **12, 14, 16 and 18 dots**, plus Spleen's native 12 dots. The 20-dot outline examples remain available on screen.
6. Uses the same raw canvas to monochrome raster and FF02 printer pipeline for type specimens and actual text printing. **Select Crisp black and white** for specimens, not photographic dithering.
7. Bundles the Atkinson variable TrueType font and Spleen bitmap source locally so the type system does not depend on an external font server.

Font fallback can occur in the browser for unsupported glyphs. Spleen's 6×12 set is limited compared with modern Unicode fonts; missing glyphs are drawn using a question mark.

## Physical experiment to determine minimum useful size

1. Charge the original M02, retain the same paper roll, and use the proven print energy **4**.
2. In Bluefy, open PhomemoMuma, tap **Small-font test**, then **Prepare full printable font test**, connect, and print one page.
3. Evaluate at normal reading distance and in good light, not just under phone-camera magnification.
4. For each sample, score whether `I`, `l`, `1`, `O`, `0`, `B`, `8`, `r`+`n`, and `m` are distinguishable; assess punctuation and numerals.
5. Repeat the best two candidates with a paragraph and both normal and heavy thermal print density if needed. A 12-dot type specimen may be technically visible without being practically readable.
6. Only then set a minimum readable default. Until tested on this actual hardware, **18-dot bold Atkinson** is a candidate baseline, not a proven optimum.

The four-way dithering laboratory is a separate feature for photographs and scanned material. It should not be confused with typeface design and rasterization.

## Next related improvements

- Per-font minimum-size recommendation based on physical tests, ideally using a persisted user preference.
- One-pixel optical correction / controlled stem thickening for small vector fonts, with counter-closure checks.
- Detect when imported full-page PDF text would become too small, recommending reflow instead.
- Better paragraph reconstruction and columns in PDF text extraction; current reflow remains experimental.
