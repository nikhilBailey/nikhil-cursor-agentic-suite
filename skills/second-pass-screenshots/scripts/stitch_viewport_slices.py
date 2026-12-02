#!/usr/bin/env python3
"""Vertically stitch viewport PNG slices using measured scroll positions.

Each slice is a viewport screenshot taken after scrolling to a known document Y
(CSS pixels). The script crops duplicate overlap from slices 1..N-1 using those
positions instead of a fixed overlap guess.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def parse_scroll_ys(raw: str) -> list[float]:
    ys = [float(p.strip()) for p in raw.split(",") if p.strip()]
    if len(ys) < 1:
        raise ValueError("scroll-ys must list at least one Y value")
    return ys


def stitch(
    images,
    scroll_ys_css: list[float],
    inner_height_css: float,
    dpr: float,
) -> tuple:
    from PIL import Image

    width = images[0].width
    for idx, img in enumerate(images[1:], start=1):
        if img.width != width:
            raise ValueError(f"slice {idx} width {img.width} != {width}")

    parts = [images[0].convert("RGB")]
    covered_css = inner_height_css

    for i in range(1, len(images)):
        y = scroll_ys_css[i]
        overlap_css = covered_css - y
        if overlap_css < 0:
            overlap_css = 0
        overlap_px = int(round(overlap_css * dpr))
        img = images[i].convert("RGB")
        if overlap_px >= img.height:
            raise ValueError(
                f"slice {i}: overlap {overlap_px}px >= slice height {img.height}px "
                f"(scrollY={y}, covered={covered_css}); check scroll-ys / inner-height / dpr"
            )
        parts.append(img.crop((0, overlap_px, width, img.height)))
        covered_css = y + inner_height_css

    total_h = sum(part.height for part in parts)
    out = Image.new("RGB", (width, total_h))
    y_pix = 0
    for part in parts:
        out.paste(part, (0, y_pix))
        y_pix += part.height
    return out, width, total_h


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "slices",
        nargs="+",
        help="PNG paths in scroll order (top to bottom)",
    )
    parser.add_argument("-o", "--output", required=True, help="Output PNG path")
    parser.add_argument(
        "--scroll-ys",
        required=True,
        help="Comma-separated scrollY per slice in CSS px (e.g. 0,820,1544)",
    )
    parser.add_argument(
        "--inner-height",
        type=float,
        required=True,
        help="window.innerHeight in CSS px when slices were captured",
    )
    parser.add_argument(
        "--dpr",
        type=float,
        default=0,
        help="devicePixelRatio; default 0 infers from first slice height / inner-height",
    )
    parser.add_argument(
        "--manifest",
        help="JSON file with keys: slices (paths), scrollYs, innerHeight, dpr (optional)",
    )
    args = parser.parse_args()

    try:
        from PIL import Image
    except ImportError:
        print(
            "Pillow is required for stitching. Install once: python3 -m pip install pillow",
            file=sys.stderr,
        )
        return 2

    if args.manifest:
        data = json.loads(Path(args.manifest).read_text())
        slice_paths = data["slices"]
        scroll_ys = [float(y) for y in data["scrollYs"]]
        inner_height = float(data["innerHeight"])
        dpr = float(data.get("dpr") or 0)
    else:
        slice_paths = args.slices
        scroll_ys = parse_scroll_ys(args.scroll_ys)
        inner_height = args.inner_height
        dpr = args.dpr

    if len(slice_paths) != len(scroll_ys):
        print(
            f"slice count {len(slice_paths)} != scrollY count {len(scroll_ys)}",
            file=sys.stderr,
        )
        return 1

    images = [Image.open(p) for p in slice_paths]
    if dpr <= 0:
        dpr = images[0].height / inner_height if inner_height > 0 else 1.0

    try:
        out, w, h = stitch(images, scroll_ys, inner_height, dpr)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    out.save(args.output)
    print(f"{w}x{h} dpr={dpr:.3f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())