#!/usr/bin/env python3
"""Decode a CDP Page.captureScreenshot JSON log to a PNG file."""

from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cdp_json", help="Path to CDP response JSON (data field is base64 PNG)")
    parser.add_argument("-o", "--output", required=True, help="Output PNG path")
    args = parser.parse_args()

    payload = json.loads(Path(args.cdp_json).read_text())
    raw = payload.get("data")
    if not raw:
        print("No data field in CDP JSON", file=sys.stderr)
        return 1
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(base64.b64decode(raw))
    try:
        from PIL import Image

        im = Image.open(out)
        print(f"{im.width}x{im.height}")
    except ImportError:
        print(out.stat().st_size, "bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())