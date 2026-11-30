# Prior art and technical findings

Research review: 2026-11-29. These are independently maintained projects, not dependencies of PhomemoMuma. Treat their compatibility claims as model- and firmware-specific, not as evidence that our original M02 will behave identically.

## First-party observations from our original M02

- iPhone + Bluefy can discover `Mr.in_M02`, connect via service `FF00`, write to `FF02`, and see notify support on `FF03`.
- 384-dot monochrome rasters print physically, including a longer text passage.
- A 2 → 4 → 6 energy comparison printed: level 4 was clearest, 2 and 6 were lighter. This test by itself does not establish the response curve or eliminate battery/print-order effects.
- Current `documents.js` sends 20-byte write-without-response chunks with **35 ms fixed delay per chunk**. A 384 × 1,000 dot page uses 48,000 raster bytes: ~2,400 writes and ~84 seconds of inserted delays before headers/feeds. This has not been benchmarked end-to-end.

## Most useful sources

1. [danielgormly/phomo](https://github.com/danielgormly/phomo), [AGENTS.md](https://github.com/danielgormly/phomo/blob/main/AGENTS.md), [HANDOFF.md](https://github.com/danielgormly/phomo/blob/main/HANDOFF.md): Swift/CUPS driver verified on M02 **Pro**, not necessarily original M02. The developer captured vendor Bluetooth traffic and discovered `FF03` `01 01` buffer credits, allowing print-stream pacing without artificial delays. Reports ~9.5 KiB/s versus 6.4 KiB/s for old fixed pacing on their hardware. Do **not** copy its M02 Pro head width: reported Pro units disagree, and our original M02 has already printed at 384 dots. MIT licensed. **Top priority for investigation**, behind a compatibility toggle and a safe fallback.
2. [s04/phomemo](https://github.com/s04/phomemo), [PROTOCOL.md](https://github.com/s04/phomemo/blob/main/PROTOCOL.md): M02 Pro code verifies FF02 write / FF03 notify, print completion `1A 0F 0C`, battery query `1F 11 08`, paper/lid/temperature status, and cancellation at raster-block boundaries. Its Pro claims 576 dots @300 dpi; do not transplant resolution. MIT licensed. Unknown `1F 11 NN` opcodes above `0x14` should **never** be probed; the developer warns that sweeping them bricked an M02X. In particular, don't turn status querying into an exploratory opcode scan.
3. [vivier/phomemo-tools](https://github.com/vivier/phomemo-tools): original M02-family protocol reverse engineering, bitmap and CUPS printing. GNU General Public License v3, so reimplement ideas independently or comply with license obligations if copying.
4. [transcriptionstream/phomymo](https://github.com/transcriptionstream/phomymo): browser-based printing and sophisticated image/layout tools. Its own README says iOS unsupported; our earlier attempt in Bluefy failed before its device selector. Nevertheless the preview pipeline, image manipulation, and printer status interfaces deserve study rather than replacing our working connection.
5. [marijnvandevoorde/photoboot](https://github.com/marijnvandevoorde/photoboot): explicitly supports **Bluefy on iPhone** and Web Bluetooth for supported thermal printers. Tests its P2/P2S printers; lists original M02 compatibility as untested. Valuable for Web Bluetooth reliability, dithering, and mobile usability. MIT licensed.
6. [matheusdanoite/Phomemo-Swift](https://github.com/matheusdanoite/Phomemo-Swift), [jeffrafter/phomemo](https://github.com/jeffrafter/phomemo): native Swift Bluetooth and image pipelines for T02. Useful if eventually building an iPhone share extension, but different model and at least one project is archived.
7. [Tomorrowish Paperpaw](https://www.tomorrowish.dev/paperpaw): upcoming independent iPhone app promising offline M02 printing, Share Sheet / Shortcuts, dot-accurate preview, darkness calibration, and paid PDF support. **Site says coming soon to App Store as of review**, so don't represent it as an available alternative. This is a useful product-experience benchmark.
8. [sgrankin/phomemo](https://github.com/sgrankin/phomemo): **M02X** driver. Its README explicitly says M02X uses a different protocol and older M02 is not supported. Useful for rendering and quality-test fixture design, **not** a drop-in transport implementation.

## Recommended engineering sequence

1. **Non-destructive notification probe (implemented; original M02 hardware verification pending).** `documents.js` subscribes to FF03 when available, logs `01 01` credits and `1A 0F 0C` completion indications, and preserves the working fixed-delay sender. No unknown commands are emitted.
2. **Credit-paced transport behind a toggle.** If FF03 sends usable `01 01` credits, measure the safe chunk size and try credit-based pacing. Keep the existing known-good 20-byte/35ms mode as automatic fallback. Avoid assuming the M02 Pro's negotiated 182-byte payload also applies to Bluefy and this original M02.
3. **Positive print completion.** Distinguish 'all bytes sent' from 'printer confirmed complete', with timeout and 'unconfirmed' state where the frame is not supported.
4. **Controlled print-quality fixtures.** Generate equal-pattern strips, compare energy settings and print order, and test a dense diagonal line across a full-length page to expose dropped bands. Avoid speculative thermal-energy opcode ranges.
5. **PDF and image quality (partly implemented).** Four distinct, testable, locally executed one-bit methods now share a 384-dot sample region for simultaneous side-by-side previews (threshold, Floyd–Steinberg, Atkinson, ordered Bayer 4×4). Tapping a comparison tile sets the raster method for printing. Additional work: zoomable image crop, document-aware resizing, and physical quality calibration.
6. **Share integration.** The existing Bluefy website cannot directly appear in Apple's normal AirPrint printer picker. Research a Shortcuts-based handoff, then a native Share extension that transfers imported documents to a dedicated printing app if needed. Paperpaw is a useful benchmark, but not an AirPrint implementation.

## Cautions

- **Don't homogenize variants.** Our M02 is 384 dots / 203 dpi. M02 Pro, M02S, M02X, T02 and M08F may share command fragments but differ in hardware widths, characteristics and transport requirements.
- **Do not claim reliable transmission from completion of a JavaScript write loop alone.** Confirm if possible from `FF03`.
- **Avoid unsafe exploratory printer opcodes.** Limit to known documented sequences.
- **Respect licenses and attribution.** Some repos are MIT; `phomemo-tools` is GPLv3. Prefer independent implementations of documented protocols instead of copying incompatible license code.

This document is a research handoff, not a claim that these features are already implemented or have been physically verified on the user's M02.
