#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Static + render verification for assets/campus-scene/campus-sunny.svg.

Checks:
  * SVG 1.1 root, viewBox, intrinsic size and ratio
  * semantic top-level groups and unique IDs
  * only native vector elements; no bitmap, script, text, font, CSS or filter
  * all url(#...) references resolve; no external links
  * weather-effects layer contains no drawable element
  * optional rendered preview / Electron 22 report / reference fidelity

Usage:
    python tools/campus-scene/verify_scene.py
"
"""

from __future__ import annotations

import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ASSET_DIR = ROOT / "assets" / "campus-scene"
SVG_PATH = ASSET_DIR / "campus-sunny.svg"
PREVIEW_PATH = ASSET_DIR / "campus-sunny-preview.png"
REPORT_PATH = HERE / "report.json"
ELECTRON_REPORT = HERE / "electron-smoke-report.json"
REFERENCE = HERE / "reference.png"
SVG_NS = "http://www.w3.org/2000/svg"

for extra in (
    os.path.join(os.environ.get("TEMP", ""), "campus-trace-deps2"),
    os.path.join(os.environ.get("TEMP", ""), "campus-trace-deps"),
):
    if os.path.isdir(extra) and extra not in sys.path:
        sys.path.insert(0, extra)

EXPECTED_GROUPS = [
    "background", "clouds", "ground", "clock-tower", "left-building", "right-building",
    "relief-walls", "school-entrance", "vegetation", "running-track", "football-field",
    "weather-effects",
]
ALLOWED_TAGS = {
    "svg", "title", "desc", "defs", "linearGradient", "stop", "clipPath", "path", "g", "rect",
}
DRAWABLE_TAGS = {"path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "use", "image", "text"}

checks: list[dict] = []


def check(name, ok, detail=""):
    checks.append({"name": name, "passed": bool(ok), "detail": str(detail)})
    return bool(ok)


def local(tag):
    return tag.split("}")[-1]


def main():
    raw_bytes = SVG_PATH.read_bytes()
    raw = raw_bytes.decode("utf-8")
    root = ET.fromstring(raw)
    tags = [local(el.tag) for el in root.iter()]
    tag_counts = Counter(tags)
    ids = [el.get("id") for el in root.iter() if el.get("id")]
    all_ids = set(ids)

    # --- Root / SVG 1.1 -----------------------------------------------------
    check("XML 可解析且根元素为 SVG", local(root.tag) == "svg" and root.tag == f"{{{SVG_NS}}}svg", root.tag)
    check("SVG 版本 1.1", root.get("version") == "1.1", root.get("version"))
    check("viewBox 为 0 0 1086 1448", root.get("viewBox") == "0 0 1086 1448", root.get("viewBox"))
    check(
        "宽高为 1086×1448（与参考图 3:4 一致）",
        root.get("width") == "1086" and root.get("height") == "1448",
        f'{root.get("width")}×{root.get("height")}',
    )
    check("含 preserveAspectRatio", bool(root.get("preserveAspectRatio")), root.get("preserveAspectRatio"))
    check("无重复 ID", len(ids) == len(set(ids)), f"{len(ids)} 个 ID")

    # --- Forbidden content --------------------------------------------------
    forbidden_tags = sorted(set(tags) - ALLOWED_TAGS)
    check("仅使用原生矢量元素（无 image/script/font/filter/text/style 等）", not forbidden_tags, f"tags={dict(tag_counts)}")
    check("无位图嵌入或 data: URI", "<image" not in raw.lower() and "data:" not in raw.lower() and "base64" not in raw.lower())
    check("无脚本或事件处理器", "<script" not in raw.lower() and not re.search(r"\son[a-z]+\s*=", raw, re.I))
    check("无外部字体/CSS/导入", "@font-face" not in raw and "<style" not in raw.lower() and "@import" not in raw.lower())
    check("无 CSS filter / blur", "filter=" not in raw.lower() and "feGaussianBlur" not in raw)
    external_hrefs = [
        el.get("href") or el.get("{http://www.w3.org/1999/xlink}href")
        for el in root.iter()
        if el.get("href") or el.get("{http://www.w3.org/1999/xlink}href")
    ]
    check("无外部资源链接", not external_hrefs, str(external_hrefs[:3]))
    non_xmlns_urls = [
        u for u in re.findall(r"https?://[^\s\"'<>]+", raw)
        if not u.startswith("http://www.w3.org/")
    ]
    check("无外部 URL（xmlns 命名空间除外）", not non_xmlns_urls, str(non_xmlns_urls[:3]))
    check("无 NaN/Infinity 数值", not re.search(r"\b(NaN|Infinity)\b", raw))

    # --- Group structure ----------------------------------------------------
    top = [c for c in root if local(c.tag) == "g"]
    top_ids = [g.get("id") for g in top]
    check("顶层语义图层齐全且顺序稳定", top_ids == EXPECTED_GROUPS, str(top_ids))
    for g in top:
        drawable = [el for el in g.iter() if local(el.tag) in DRAWABLE_TAGS]
        title = next((el for el in g if local(el.tag) == "title"), None)
        desc = next((el for el in g if local(el.tag) == "desc"), None)
        gid = g.get("id")
        if gid == "weather-effects":
            check("weather-effects 为空的天气预留层（仅标题/说明）", len(drawable) == 0, f"drawable={len(drawable)}")
        else:
            check(f"{gid}: 有标题/说明和独立绘制内容", bool(title is not None and desc is not None and drawable), f"drawable={len(drawable)}")
    check("background 仅由天空渐变底板构成（可独立替换）", any(local(el.tag) == "rect" and el.get("id") == "sky-base" for el in root.iter()))

    # --- Reference integrity ------------------------------------------------
    clip_ids = {el.get("id") for el in root.iter() if local(el.tag) == "clipPath"}
    gradient_ids = {el.get("id") for el in root.iter() if local(el.tag) == "linearGradient"}
    clip_refs = re.findall(r'clip-path="url\(#([^)]+)\)"', raw)
    fill_refs = re.findall(r'fill="url\(#([^)]+)\)"', raw)
    check("所有 clip-path 均指向已定义的 clipPath", set(clip_refs) <= clip_ids and len(clip_refs) == 10, f"{len(clip_refs)} 引用 / {len(clip_ids)} 定义")
    check("所有渐变引用均有定义", set(fill_refs) <= gradient_ids, f"{fill_refs}")
    check("所有 clipPath 都含至少一个闭合子路径", all(
        any(local(ch.tag) == "path" and ch.get("d", "").strip().endswith(("Z", "z")) for ch in cp)
        for cp in root.iter() if local(cp.tag) == "clipPath"
    ))
    bad_d = [el.get("id") for el in root.iter() if local(el.tag) == "path" and not re.match(r"^\s*[Mm]", el.get("d", ""))]
    check("全部路径以 M/m 开头且非空", not bad_d, f"bad={len(bad_d)}")

    # --- Render artifacts ---------------------------------------------------
    electron = None
    image_dom = None
    visual = None
    if ELECTRON_REPORT.exists():
        electron = json.loads(ELECTRON_REPORT.read_text(encoding="utf-8"))
        dom = electron.get("dom", {})
        check(
            "Electron 22.3.27（Chromium 108）实际加载并截图成功",
            electron.get("svgLoaded") is True and electron.get("screenshot") is True
            and electron.get("electron") == "22.3.27" and str(electron.get("chrome", "")).startswith("108.")
            and dom.get("imageCount") == 0 and dom.get("scriptCount") == 0,
            f'electron={electron.get("electron")}, chrome={electron.get("chrome")}, image={electron.get("image")}',
        )
        # Filter the raw-file Electron CSP hint; it is not an SVG error.
        svg_errors = [e for e in electron.get("errors", []) if "Security Warning" not in e]
        check("Chromium 108 加载 SVG 期间无渲染错误", not svg_errors, str(svg_errors[:2]))
        check(
            "Chromium 108 识别 12 个顶层图层且 DOM 尺寸正确",
            dom.get("topLevelGroups") == EXPECTED_GROUPS and dom.get("renderedWidth") == 1086 and dom.get("renderedHeight") == 1448,
            f'{dom.get("renderedWidth")}×{dom.get("renderedHeight")}',
        )
    else:
        check("Electron 渲染报告存在", False, str(ELECTRON_REPORT))

    try:
        import numpy as np
        from PIL import Image

        if PREVIEW_PATH.exists() and REFERENCE.exists():
            preview = Image.open(PREVIEW_PATH).convert("RGB")
            ref = Image.open(REFERENCE).convert("RGB")
            check("实际渲染预览图存在且为 1086×1448", preview.size == (1086, 1448), f"size={preview.size}")
            a = np.array(preview).astype(np.int16)
            r = np.array(ref).astype(np.int16)
            diff = np.abs(a - r)
            mae = float(diff.mean())
            rmse = float((diff.astype(np.float64) ** 2).mean() ** 0.5)
            pct40 = float((diff.max(axis=2) > 40).mean() * 100)
            pct15 = float((diff.max(axis=2) > 15).mean() * 100)
            # Structural similarity via OpenCV if available (authoring env).
            try:
                import cv2
                gray_a = cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_RGB2GRAY)
                gray_r = cv2.cvtColor(r.astype(np.uint8), cv2.COLOR_RGB2GRAY)
                # Global SSIM (not windowed) is reported only as a coarse signal.
                ssim = float(cv2.matchTemplate(gray_a, gray_r, cv2.TM_CCOEFF_NORMED)[0][0])
            except Exception:
                ssim = None
            visual = {
                "mae_rgb_0_255": round(mae, 3), "rmse": round(rmse, 3),
                "pixels_channel_diff_over_40_percent": round(pct40, 3),
                "pixels_channel_diff_over_15_percent": round(pct15, 3),
                "normalized_correlation": round(ssim, 4) if ssim is not None else None,
            }
            check("矢量渲染与参考图布局高度吻合（全局相关系数 ≥ 0.97）", ssim is not None and ssim >= 0.97, visual)
        else:
            check("预览图与参考图存在", False)

        # Layer-isolation renders, if generated by inspect_layers.py.
        layer_dir = HERE / "layer-checks"
        bg_png = layer_dir / "only-background.png"
        if bg_png.exists():
            bg = np.array(Image.open(bg_png).convert("RGB")).astype(np.int16)
            weather = np.array(Image.open(layer_dir / "only-weather-effects.png").convert("RGB")).astype(np.int16)
            check("单独显示 weather-effects 时画面与纯天空底板一致", bool(np.array_equal(bg, weather)))
            for lid in EXPECTED_GROUPS:
                if lid in ("background", "weather-effects"):
                    continue
                png = layer_dir / f"only-{lid}.png"
                if not png.exists():
                    check(f"独立图层渲染 {lid}", False, "missing")
                    continue
                arr = np.array(Image.open(png).convert("RGB")).astype(np.int16)
                changed = int((np.abs(arr - bg).max(axis=2) > 2).sum())
                check(f"独立显示 {lid}：可单独渲染且内容非空", changed > 100, f"{changed} px differ from sky-only")
        else:
            check("独立图层渲染集存在", False, "run inspect_layers.py first")
    except Exception as exc:
        check("图像对比环境可用", False, f"{type(exc).__name__}: {exc}")

    passed = sum(1 for c in checks if c["passed"])
    summary = {
        "file": str(SVG_PATH.relative_to(ROOT)).replace("\\", "/"),
        "bytes": len(raw_bytes),
        "elements": len(tags),
        "element_counts": dict(tag_counts),
        "traced_paths": sum(1 for el in root.iter() if local(el.tag) == "path") - len(clip_ids),
        "clip_paths": len(clip_ids),
        "top_level_groups": top_ids,
        "passed": passed,
        "total": len(checks),
        "all_passed": passed == len(checks),
        "visual_vs_reference": visual,
        "electron": electron,
        "checks": checks,
    }
    REPORT_PATH.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    for c in checks:
        print(("PASS " if c["passed"] else "FAIL ") + c["name"] + (" :: " + c["detail"] if c["detail"] else ""))
    print(f"\n{passed}/{len(checks)} checks passed | {len(raw_bytes):,} bytes | {summary['traced_paths']:,} traced paths | {len(clip_ids)} clipPaths")
    print(f"Report: {REPORT_PATH}")
    sys.exit(0 if passed == len(checks) else 1)


if __name__ == "__main__":
    main()
