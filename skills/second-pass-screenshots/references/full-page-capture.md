# Full-page capture fallback

Use this when a stub has `capture: fullPage` and `browser_take_screenshot` with `fullPage: true` does not return a tall enough PNG.

## Do not

- Inject CSS, change footer position, or alter layout to fake scroll height.
- Call `Emulation.setDeviceMetricsOverride` or similar viewport overrides.
- Call `Page.captureScreenshot` with a `clip` rectangle.

## Allowed

- `Page.captureScreenshot` with `captureBeyondViewport: true` and **no** `clip` (preferred fallback).
- Read-only `Runtime.evaluate` for scroll position and document size.
- `window.scrollTo` (or `browser_scroll`) when stitching is required.
- Viewport-only `browser_take_screenshot` slices only for the stitch fallback.
- `browser_press_key` with Meta+0 or Control+0 once per stub to reset zoom to 100%.

## Height check (before accepting a fullPage shot)

After the first `fullPage: true` capture, compare PNG height to the page:

1. Measure the PNG height in pixels (`sips -g pixelHeight` on macOS, or Pillow).
2. Read metrics (one CDP call):

```javascript
(() => JSON.stringify({
  scrollHeight: document.documentElement.scrollHeight,
  innerHeight: window.innerHeight,
  dpr: window.devicePixelRatio,
}))()
```

3. Let `expectedPx = Math.round(scrollHeight * (pngHeight / innerHeight))` using the first viewport-height PNG, or `round(scrollHeight * dpr)` when DPR is stable.
4. The page needs no scroll when `scrollHeight <= innerHeight + 24` (CSS px). Then a viewport-tall PNG is acceptable.
5. Otherwise accept the PNG only when `pngHeight >= expectedPx - 24`.
6. If the PNG is too short, use **CDP full-page capture** below before stitching.

## CDP full-page capture (preferred fallback)

Does not duplicate sticky headers, footers, or floating widgets the way viewport stitching can.

1. Scroll to the top. Optional zoom reset (Meta+0 / Control+0).
2. Call `browser_cdp`:

```json
{
  "method": "Page.captureScreenshot",
  "params": { "format": "png", "captureBeyondViewport": true }
}
```

Do **not** pass `clip`. Large responses land under `~/.cursor/browser-logs/`; note that path from the tool result.

3. Decode:

```bash
python3 skills/second-pass-screenshots/scripts/decode_cdp_screenshot.py \
  <cdp-json-path> -o <temp.png>
```

4. Trim a spurious duplicate tail (CDP sometimes repeats the top viewport at `y = innerHeight`):

```bash
python3 skills/second-pass-screenshots/scripts/trim_cdp_duplicate_tail.py <temp.png>
```

Exit code 3 means periodic stacked viewports; re-navigate, wait for `ready`, and capture again.

5. Confirm height is within 24px of `scrollHeight` in CSS pixels times inferred scale (`pngHeight / innerHeight`). Copy to the stub `image` path. Optional `capture-note: fullPage via CDP captureBeyondViewport`.

## Viewport stitch (last resort)

Stitching can repeat `position: fixed` or `sticky` chrome (chat bubbles, footers). Use only when CDP capture fails or is blocked.

Constants: at most **12** slices.

1. Compute scroll positions (same `ys` array as before with 80px step overlap).
2. For each `y`: `window.scrollTo(0, y)`, confirm `scrollY`, wait ~250 ms, viewport screenshot (no `fullPage`).
3. Stitch with measured scroll Y values:

```bash
python3 skills/second-pass-screenshots/scripts/stitch_viewport_slices.py \
  --inner-height <innerHeight> \
  --scroll-ys <y0>,<y1>,... \
  -o <temp-stitched.png> \
  <slice paths in order>
```

Do **not** pass `--overlap` or hard-code `--dpr 1`. Omit `--dpr` so the script infers device pixel ratio from the first slice.

4. On success: `capture-note: fullPage stitched from N slices`. On failure: `blocked` with `full page capture incomplete after stitch`.