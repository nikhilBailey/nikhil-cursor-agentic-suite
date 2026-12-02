#!/usr/bin/env python3
"""Trim a trailing duplicate viewport that CDP sometimes appends to tall captures.

When captureBeyondViewport returns scrollHeight but paints another copy of the
top chrome starting at y = innerHeight * scale, cropping there removes the tail
without affecting genuinely tall pages (tail shorter than one viewport).
"""

from __future__ import annotations

import argparse
import sys

import numpy as np


def find_duplicate_start(arr: np.ndarray, band: int = 80, threshold: float = 12.0) -> int | None:
    top = arr[:band].astype(np.int16)
    h = arr.shape[0]
    candidates: list[tuple[int, float]] = []
    for y in range(band, h - band):
        window = arr[y : y + band].astype(np.int16)
        diff = float(np.mean(np.abs(top - window)))
        if diff < threshold:
            candidates.append((y, diff))
    if not candidates:
        return None
    return min(candidates, key=lambda t: t[1])[0]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("png", help="PNG to trim in place (or use -o)")
    parser.add_argument("-o", "--output", help="Write elsewhere instead of overwriting")
    parser.add_argument("--band", type=int, default=80)
    parser.add_argument("--threshold", type=float, default=12.0)
    args = parser.parse_args()

    try:
        from PIL import Image
    except ImportError:
        print("Pillow required", file=sys.stderr)
        return 2

    im = Image.open(args.png).convert("RGB")
    arr = np.array(im)
    dup_y = find_duplicate_start(arr, band=args.band, threshold=args.threshold)
    if dup_y is None:
        print(f"unchanged {im.width}x{im.height}")
        return 0

    tail = im.height - dup_y
    if tail >= dup_y:
        print(
            f"skip periodic stack {im.width}x{im.height} dup@{dup_y} (re-capture needed)",
            file=sys.stderr,
        )
        return 3

    out_im = im.crop((0, 0, im.width, dup_y))
    dest = args.output or args.png
    out_im.save(dest)
    print(f"trimmed {im.width}x{im.height} -> {out_im.width}x{out_im.height} at y={dup_y}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())