#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Render each semantic layer of the sunny campus SVG on its own through a
Chromium-family browser. Authoring / verification helper only.

Usage:
    python tools/campus-scene/inspect_layers.py [--browser PATH] [--width 1086 --height 1448]
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SVG = ROOT / "assets" / "campus-scene" / "campus-sunny.svg"
DEBUG = HERE / "layer-checks"
SVG_NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG_NS)

LAYER_IDS = [
    "background", "clouds", "ground", "clock-tower", "left-building", "right-building",
    "relief-walls", "school-entrance", "vegetation", "running-track",
    "football-field", "weather-effects",
]


def find_browser(explicit=None):
    if explicit:
        return explicit
    env = os.environ.get("BROWSER_PATH", "")
    if env and Path(env).exists():
        return env
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        shutil.which("msedge") or "", shutil.which("google-chrome") or "",
        shutil.which("chromium") or "", shutil.which("chromium-browser") or "",
    ]
    for c in candidates:
        if c and Path(c).exists():
            return c
    raise SystemExit("No Chromium-family browser found; pass --browser PATH")


def render(browser, svg_path, png_path, width, height, scale=1, profile=None):
    uri = Path(svg_path).resolve().as_uri()
    profile = profile or tempfile.mkdtemp(prefix="class-rain-render-")
    cmd = [
        browser, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run",
        "--disable-extensions", "--disable-background-networking",
        f"--user-data-dir={profile}",
        f"--window-size={width},{height}", f"--force-device-scale-factor={scale}",
        f"--screenshot={Path(png_path).resolve()}", uri,
    ]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
    if not Path(png_path).exists():
        raise RuntimeError(f"Browser produced no screenshot for {svg_path}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--browser", default=None)
    ap.add_argument("--width", type=int, default=1086)
    ap.add_argument("--height", type=int, default=1448)
    ap.add_argument("--profile", default=None)
    ap.add_argument("--only", nargs="*", default=[])
    args = ap.parse_args()
    browser = find_browser(args.browser)
    DEBUG.mkdir(parents=True, exist_ok=True)
    raw = SVG.read_bytes()
    for lid in LAYER_IDS:
        if args.only and lid not in args.only:
            continue
        root = ET.fromstring(raw)
        for g in root.findall(f"{{{SVG_NS}}}g"):
            gid = g.get("id")
            if gid == "background":
                continue
            # Hide every layer except the selected one and the reserved weather group.
            if gid != lid:
                g.set("display", "none")
            else:
                if "display" in g.attrib:
                    del g.attrib["display"]
        temp_svg = DEBUG / f"only-{lid}.svg"
        temp_png = DEBUG / f"only-{lid}.png"
        temp_svg.write_bytes(ET.tostring(root, encoding="utf-8", xml_declaration=True))
        render(browser, temp_svg, temp_png, args.width, args.height, 1, args.profile)
        print(f"rendered {lid}: {temp_png}")


if __name__ == "__main__":
    main()
