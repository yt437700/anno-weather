#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Build the class-rain sunny campus SVG as semantic, layered vector tracing.

This is an authoring tool only. The produced SVG has no runtime dependency:
it contains native SVG paths only (no bitmap, script, font or filter).

Authoring dependencies (install into a temporary or local venv):
    pip install numpy opencv-python-headless vtracer

Usage:
    python tools/campus-scene/trace_layers.py

Input:
    tools/campus-scene/reference.png  (1086 x 1448)
Outputs:
    assets/campus-scene/campus-sunny.svg
    tools/campus-scene/debug/masks-*.png (only with --debug)
"""

from __future__ import annotations

import argparse
import os
import re
import sys
import time
from pathlib import Path


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DEFAULT_REFERENCE = HERE / "reference.png"
DEFAULT_OUTPUT = ROOT / "assets" / "campus-scene" / "campus-sunny.svg"

# Authoring dependencies live outside the repository (pip --target).
for extra in (
    os.path.join(os.environ.get("TEMP", ""), "campus-trace-deps2"),
    os.path.join(os.environ.get("TEMP", ""), "campus-trace-deps"),
):
    if os.path.isdir(extra) and extra not in sys.path:
        sys.path.insert(0, extra)

import cv2  # type: ignore  # noqa: E402
import numpy as np  # type: ignore  # noqa: E402
import vtracer  # type: ignore  # noqa: E402
from PIL import Image  # type: ignore  # noqa: E402


W, H = 1086, 1448


# ---------------------------------------------------------------------------
# Mask helpers
# ---------------------------------------------------------------------------

def poly_mask(points):
    m = np.zeros((H, W), np.uint8)
    cv2.fillPoly(m, [np.array(points, np.int32)], 255)
    return m > 0


def rect_mask(x0, y0, x1, y1):
    m = np.zeros((H, W), bool)
    m[max(0, y0):min(H, y1 + 1), max(0, x0):min(W, x1 + 1)] = True
    return m


def union(*masks):
    out = np.zeros((H, W), bool)
    for m in masks:
        out |= m
    return out


def intersect(*masks):
    out = np.ones((H, W), bool)
    for m in masks:
        out &= m
    return out


def dilate(mask, px=1):
    if px <= 0:
        return mask
    k = np.ones((px * 2 + 1, px * 2 + 1), np.uint8)
    return cv2.dilate(mask.astype(np.uint8), k) > 0


def erode(mask, px=1):
    if px <= 0:
        return mask
    k = np.ones((px * 2 + 1, px * 2 + 1), np.uint8)
    return cv2.erode(mask.astype(np.uint8), k) > 0


def close(mask, px=1):
    if px <= 0:
        return mask
    k = np.ones((px * 2 + 1, px * 2 + 1), np.uint8)
    return cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE, k) > 0


# ---------------------------------------------------------------------------
# Semantic masks
# ---------------------------------------------------------------------------

def build_masks(rgb):
    r = rgb[:, :, 0].astype(np.int16)
    g = rgb[:, :, 1].astype(np.int16)
    b = rgb[:, :, 2].astype(np.int16)
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)
    h, s, v = hsv[:, :, 0].astype(np.int16), hsv[:, :, 1].astype(np.int16), hsv[:, :, 2].astype(np.int16)
    yy, xx = np.mgrid[0:H, 0:W]
    masks = {}

    # --- Vegetation: leafy green pixels plus trunks, clipped hedges, benches.
    # Leaves span yellow-green sunlit crowns to deep blue-teal shade. The
    # direct RGB test below captures the whole range without grabbing cool
    # blue-grey walls or blue-tinted windows (which have B clearly above G).
    green = (g > r + 8) & (g > 35) & (b < g + 12) & (g > b - 8)
    canopy_zone = union(
        poly_mask([(0, 742), (380, 742), (380, 1018), (0, 1018)]),
        poly_mask([(776, 790), (1086, 790), (1086, 1012), (776, 1012)]),
    )
    hedges_zone = union(
        poly_mask([(0, 1010), (356, 1010), (356, 1049), (0, 1049)]),
        poly_mask([(684, 978), (836, 978), (836, 1036), (684, 1036)]),
        poly_mask([(835, 988), (1086, 988), (1086, 1044), (835, 1044)]),
    )
    green_veg = green & union(canopy_zone, hedges_zone)
    # Outdoor AC units and building trim can be greenish; restrict to veg zones
    # and remove tiny isolated specks by opening 1px when requested.
    trunk_color = (
        (np.abs(g - r) <= 30) & (np.abs(b - g) <= 30) & (r < 135) & (g < 145)
        & (g >= r - 4) & (b >= r - 12)
    )
    trunk_zone = union(
        rect_mask(47, 912, 79, 1068),
        rect_mask(172, 908, 201, 1068),
        rect_mask(246, 914, 274, 1068),
        rect_mask(898, 930, 943, 1052),
        rect_mask(954, 930, 993, 1052),
        rect_mask(1032, 938, 1070, 1052),
    )
    trunks = trunk_color & trunk_zone
    # low branch/trunk fork pixels may be slightly greenish-grey; keep a slightly
    # wider colour envelope only near the bottoms of the canopies.
    fork_zone = union(
        rect_mask(20, 900, 92, 985), rect_mask(150, 896, 224, 985), rect_mask(234, 898, 300, 985),
        rect_mask(894, 922, 956, 988), rect_mask(950, 915, 1000, 988), rect_mask(1024, 922, 1086, 990),
    )
    forks = ((v < 140) & (g < r + 16) & (b < g + 10) & (r < 150)) & fork_zone
    # Bench bounds measured from the reference: left bench sits on the cool
    # sidewalk in front of the hedge; the two right benches sit below hedge B.
    benches = union(
        rect_mask(92, 1049, 164, 1069),
        rect_mask(932, 1024, 977, 1045),
        rect_mask(982, 1021, 1030, 1044),
    )
    # The measured bench rectangles sit entirely on top of hedge / sidewalk;
    # exclude any red track pixels at their lower edge.
    bench_pixels = benches & ~((r > 140) & (r > g + 40))
    veg = union(green_veg, trunks, forks, bench_pixels)
    veg &= ~(yy >= 1072)
    masks["vegetation"] = veg

    # --- Sky / clouds -------------------------------------------------------
    # Sky is saturated cyan-blue; clouds are white core + cool shaded underside.
    cloud_color = (
        (yy < 730) & (r >= 108) & (g >= 168) & (b >= 224) & (b >= g - 2) & (g >= r - 12)
        & (r * 100 >= g * 63)
    )
    # Remove white/cream facade tops, roofs and relief (they are less blue than
    # clouds and lie inside architecture zones).
    arch_geo = union(
        rect_mask(0, 552, 335, 1026),
        poly_mask([(589, 606), (666, 518), (748, 600), (748, 1024), (589, 1024)]),
        poly_mask([(670, 676), (854, 604), (854, 1026), (670, 1026)]),
        union(rect_mask(932, 608, 1086, 1026), rect_mask(846, 578, 936, 1026)),
        poly_mask([(446, 760), (582, 760), (582, 794), (674, 794), (674, 1012), (446, 1012)]),
    )
    # Cloud is only allowed outside architectural silhouette; because the
    # silhouette above is generous, recover thin cloud bits that overlap its
    # box by checking for sky/cloud colours against known wall colours.
    # Warm cream facades have R > G > B; white cloud cores are neutral or
    # slightly blue-tinted (B >= G >= R). Only the former is excluded.
    wall_like = (r > 195) & (g > 185) & (r > g + 4) & (g > b + 3)
    cloud_candidate = cloud_color & ~wall_like
    # Inside the tower roof and facades, clouds are absent anyway.
    cloud_candidate &= ~(arch_geo & (yy > 580) & (r < 230) & (b < g + 35))
    # Exclude blue glass windows / flags by requiring low local gradient on
    # saturated blue? Clouds are much brighter in R than sky glass.
    # Low horizon sky is light blue but more saturated; it is excluded by the
    # R/G ratio above. Keep clouds above the east wing, but not its wall.
    cloud_candidate &= ~((yy > 625) & (xx > 966) & (xx < 1086))
    # Keep only connected cloud-like regions with a white core.
    # Do not let cloud plates sit on or beside the relief pylons; anti-aliased
    # pylon edge pixels can otherwise bridge into sky-coloured slivers.
    cloud_candidate &= ~union(
        rect_mask(316, 505, 455, 1003),     # left pylon silhouette
        rect_mask(584, 690, 610, 802),      # gap just left of tower lower shaft
    )
    num, labels, stats, _ = cv2.connectedComponentsWithStats(cloud_candidate.astype(np.uint8), 8)
    keep = np.zeros((H, W), bool)
    for i in range(1, num):
        if stats[i, cv2.CC_STAT_AREA] >= 30:
            keep |= labels == i
    # Remove isolated 1-pixel dust around small cloud fragments.
    keep = cv2.morphologyEx(keep.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
    keep = dilate(erode(keep, 1), 1) | keep
    masks["clouds"] = keep

    # --- Running track ------------------------------------------------------
    # Projective band: find the first and last red track pixels in each
    # column, then fill the whole interval (lanes, lane paint and antialias).
    track_color = (r > 140) & (r > g + 34) & (r > b + 44) & (g > 42)
    seed = track_color & (yy >= 1044) & (yy <= 1130)
    track = np.zeros((H, W), bool)
    for x in range(W):
        ys = np.where(seed[1044:1132, x])[0]
        if len(ys) >= 2:
            top = 1044 + ys.min()
            bot = 1044 + ys.max()
            track[max(0, top - 1):min(H, bot + 2), x] = True
    masks["running-track"] = track

    # --- Football field -----------------------------------------------------
    # Everything below the track's lower boundary is turf (including painted
    # lines and the cast tree shadow).
    field = np.zeros((H, W), bool)
    for x in range(W):
        ys = np.where(track[:, x])[0]
        boundary = ys.max() + 1 if len(ys) else (1127 if x < 400 else 1078)
        field[boundary:H, x] = True
    masks["football-field"] = field

    # --- Architecture regions ----------------------------------------------
    # All polygons below follow the reference raster's measured silhouette.
    # They are authoring masks only; they never become <clipPath>/<mask> nodes.
    left_geo = poly_mask([
        (0, 563), (15, 564), (30, 566), (45, 567), (60, 568), (75, 569), (90, 570),
        (120, 572), (150, 574), (180, 576), (210, 579), (240, 581), (270, 583),
        (300, 585), (325, 587), (342, 587), (342, 1026), (0, 1026),
    ])
    main_geo = poly_mask([
        (675, 681), (680, 680), (700, 669), (720, 661), (740, 654), (760, 646),
        (780, 639), (800, 631), (820, 623), (840, 616), (851, 613), (853, 1026), (675, 1026),
    ])
    wing_geo = poly_mask([
        (966, 630), (986, 632), (1004, 634), (1008, 633), (1010, 630), (1016, 629),
        (1028, 630), (1040, 633), (1046, 634), (1064, 636), (1086, 638),
        (1086, 1026), (966, 1026),
    ])
    # Left relief tower: includes the narrow shaded left return (x 322..335).
    crown = poly_mask([
        (337, 517), (441, 517), (441, 559), (337, 559),
    ]) | poly_mask([(337, 519), (348, 518), (358, 513), (434, 524), (443, 561), (443, 566), (337, 566)])
    crown |= rect_mask(338, 515, 440, 558)
    left_relief_geo = union(
        crown,
        rect_mask(322, 556, 460, 1010),
        poly_mask([(335, 1000), (546, 1000), (546, 1045), (335, 1045)]),
    )
    right_relief_geo = union(
        rect_mask(847, 582, 966, 1014),
        poly_mask([(850, 581), (952, 581), (952, 590), (850, 590)]),
    )
    dais_red = (r > g + 22) & (r > b + 18) & (yy >= 1001) & (yy <= 1044) & (xx >= 333) & (xx <= 547)
    dais_red = dilate(dais_red, 1)

    # Entrance mask: gate block, connectors, canopy, steps, flag pole & flag.
    # Gate block top is higher (y≈770) than its right annex (top y≈795); the
    # sky gap above the annex must stay out of this layer so clouds show.
    entrance_geo = union(
        poly_mask([(448, 791), (476, 791), (476, 997), (448, 997)]),
        poly_mask([(462, 763), (581, 768), (581, 1000), (462, 1000)]),
        poly_mask([(448, 838), (628, 838), (628, 868), (448, 868)]),
        poly_mask([(579, 794), (608, 794), (608, 815), (680, 815), (680, 1001), (579, 1001)]),
        poly_mask([(580, 976), (674, 976), (678, 996), (580, 1002)]),
    )
    flag_geo = union(rect_mask(477, 702, 488, 1017), rect_mask(478, 704, 514, 756)) & ~(
        (b > r + 25) & (g > r + 15) & (b > 210)
    )
    # Do not include the left pylon strip in the entrance plate.
    entrance_geo &= (xx >= 449)
    entrance_geo &= ~left_relief_geo
    entrance_geo &= yy <= 1016

    # Clock tower: measured roof pyramid + eave + clock stage + shaft.
    # The geometric silhouette is trimmed against actual sky pixels so no
    # blue sliver is captured along the roof hips or left shaft edge.
    sky_strict = (b > r + 40) & (g > r + 28) & (b > 222)
    tower_roof_geo = poly_mask([
        (664, 519), (748, 609), (749, 621), (745, 625), (725, 631),
        (606, 632), (592, 626), (588, 618), (588, 606),
    ])
    tower_body_geo = rect_mask(606, 624, 724, 1000)
    tower_geo = union(tower_roof_geo, tower_body_geo) & ~sky_strict
    # Occluding layers drawn later: right teaching block and entrance wing.
    tower_occluders = union(main_geo, wing_geo, entrance_geo, left_relief_geo)
    tower_geo &= ~((xx < 608) & (yy > 640) & sky_strict)

    masks["clock-tower"] = tower_geo
    masks["_tower_occluders"] = tower_occluders
    masks["left-building"] = left_geo & ~left_relief_geo & (yy <= 1025)
    masks["right-building"] = union(main_geo, wing_geo) & ~right_relief_geo & (yy <= 1025)
    masks["relief-walls"] = union(left_relief_geo, right_relief_geo, dais_red)
    masks["school-entrance"] = union(entrance_geo, flag_geo)
    # Ground is the base plane under the whole streetscape. Hidden parts are
    # reconstructed from the nearest visible paving pixels (nearest-colour
    # reconstruction, not blurry inpainting).
    ground = (yy >= 982) & ~track & ~field
    occluders = union(
        left_geo, main_geo, wing_geo, left_relief_geo, right_relief_geo, dais_red,
        entrance_geo, flag_geo, tower_geo, masks["vegetation"],
    )
    masks["ground"] = ground
    masks["_ground_hidden"] = occluders & ground
    masks["_ground_valid"] = ground & ~occluders
    # Occluders that sit in front of the architecture (used only when
    # reconstructing the hidden portions of a layer's source colours).
    masks["_veg_occ"] = veg
    return masks


def save_overlay(rgb, mask, path, color=(255, 0, 255)):
    out = (rgb.astype(np.float32) * 0.55).astype(np.uint8)
    out[mask] = (out[mask] * 0.25 + np.array(color) * 0.75).astype(np.uint8)
    Image.fromarray(out).save(path)


# ---------------------------------------------------------------------------
# Vector tracing
# ---------------------------------------------------------------------------

# id, Chinese label, parent description, tracing configuration key
LAYERS = [
    ("clouds", "云层", "可独立替换、平移或隐藏的白色积云与卷云"),
    ("ground", "地面与广场铺装", "教学楼前的灰色广场、台阶周边与步道"),
    ("clock-tower", "钟楼", "四坡屋顶、双钟面、叠涩檐口、塔身与钟楼窗"),
    ("left-building", "左侧教学楼", "左侧外廊式教学楼的屋顶、楼板、立柱与窗"),
    ("right-building", "右侧主教学楼", "右主教学楼、斜屋顶、连廊右翼与空调外机"),
    ("relief-walls", "左右浮雕墙", "两座浮雕塔的塔身、立面纹饰、浮雕与红色台基"),
    ("school-entrance", "校园入口", "入口主门楼、拱门、雨棚、连廊、台阶与国旗旗杆"),
    ("vegetation", "树木与绿化", "左右树群、树干、绿篱与长椅"),
    ("running-track", "红色塑胶跑道", "多条跑道与白色分道线"),
    ("football-field", "足球场", "条纹草坪、边线、禁区线、中圈与树影"),
    ("weather-effects", "天气效果预留层", "晴天基础图为空；后续雨、雾、雷电、雪挂载于此"),
]

# vtracer settings. Higher precision keeps reference colours/curves; speckle
# filtering keeps node count reasonable on a 2.3 MP illustration.
TRACE_CONFIG = {
    "clustering": "color-cluster",
    "hierarchical": "stacked",
    "mode": "spline",
    "filter_speckle": 3,
    "color_precision": 6,
    "layer_difference": 10,
    "corner_threshold": 60,
    "length_threshold": 4.0,
    "max_iterations": 10,
    "splice_threshold": 45,
    "path_precision": 2,
}


def reconstruct_hidden(rgb, layer_mask, hidden_mask, valid_mask=None, target_only=False):
    """Rebuild occluded pixels of a layer from its nearest *valid* own pixels.

    `valid_mask` (default: layer minus hidden) identifies pixels whose colours
    really belong to this layer. Every hidden pixel copies the colour of its
    nearest valid pixel (Voronoi nearest-colour fill). This keeps paving plates
    paving-coloured and wall plates wall-coloured; it never smears foliage,
    cloud blue or other layers' colours into the hidden region. Visible pixels
    are returned unchanged, so the reference-matched composite is unaffected.
    """
    out = rgb.copy()
    hidden = layer_mask & dilate(hidden_mask, 1)
    valid = layer_mask & ~dilate(hidden_mask, 1) if valid_mask is None else valid_mask
    if not hidden.any() or not valid.any():
        return out
    _d, labels = cv2.distanceTransformWithLabels(
        (~valid).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL
    )
    vy, vx = np.where(valid)
    known = labels[vy, vx]
    lut_y = np.zeros(int(labels.max()) + 1, np.int32)
    lut_x = np.zeros(int(labels.max()) + 1, np.int32)
    lut_y[known] = vy
    lut_x[known] = vx
    target = (hidden & ~valid) if not target_only else hidden
    out[target] = rgb[lut_y[labels[target]], lut_x[labels[target]]]
    return out


def reconstruct_columns(rgb, layer_mask, hidden_mask, valid_mask=None, target_mask=None):
    """Rebuild hidden pixels of a vertical building plate column-by-column.

    Each column copies the nearest visible pixel above/below it inside the
    same layer. Mullions, pilasters, window jambs and horizontal floor bands
    therefore continue straight down behind trees and benches instead of
    turning into irregular colour blobs. Visible pixels are unchanged.
    """
    occ = dilate(hidden_mask, 1)
    valid = (layer_mask & ~occ) if valid_mask is None else (valid_mask & ~occ)
    target = (layer_mask & occ) if target_mask is None else (target_mask & occ)
    out = rgb.copy()
    ys_t, xs_t = np.where(target)
    if len(ys_t) == 0:
        return out
    for x in np.unique(xs_t):
        v = np.where(valid[:, x])[0]
        if len(v) == 0:
            continue
        t = ys_t[xs_t == x]
        pos = np.searchsorted(v, t)
        lo = v[np.clip(pos - 1, 0, len(v) - 1)]
        hi = v[np.clip(pos, 0, len(v) - 1)]
        pick = np.where(np.abs(t - lo) <= np.abs(t - hi), lo, hi)
        out[t, x] = rgb[pick, x]
    return out


def reconstruct_wing(rgb, layer_mask, hidden_mask, x0=966, y_valid_max=800, fallback=(234, 229, 217)):
    """Clean vertical continuation for the east wing hidden behind trees.

    Only pixels that are actually covered by the vegetation layer are
    rewritten. Each column continues downward from its nearest clean own
    pixel above the canopy line, so window jambs, balcony walls and cream
    pilasters stay straight instead of turning into blue/green streaks.
    """
    xs_idx = np.arange(W)[None, :]
    ys_idx = np.arange(H)[:, None]
    occ1 = dilate(hidden_mask, 1)
    valid = layer_mask & ~occ1 & (ys_idx <= y_valid_max)
    target = layer_mask & occ1 & (xs_idx >= x0) & ~valid
    out = rgb.copy()
    ty, tx = np.where(target)
    if len(ty) == 0:
        return out
    period = 58  # one balcony floor in the reference wing
    for x in np.unique(tx):
        v = np.where(valid[:, x])[0]
        if len(v) == 0:
            out[ty[tx == x], x] = fallback
            continue
        for y in ty[tx == x]:
            if y > 1004:
                out[y, x] = (221, 215, 204)
                continue
            src_y = y
            # Repeat the visible upper-floor module downward so the hidden
            # wing reads as floors of balconies/windows, not endless streaks.
            vmax = v.max()
            while src_y > vmax:
                src_y -= period
            pick = v[np.argmin(np.abs(v - src_y))]
            out[y, x] = rgb[pick, x]
    return out


def reconstruct_rows(rgb, layer_mask, hidden_mask, x0):
    """Copy the nearest visible own pixel horizontally within each row.

    Used for the recessed east wing (x >= x0) hidden behind trees and hedge:
    its horizontal floor/balcony bands continue as rows instead of vertical
    streaks. Requires at least one nearby visible pixel in the same row.
    """
    occ = dilate(hidden_mask, 1)
    valid = layer_mask & ~occ
    target = layer_mask & occ
    out = rgb.copy()
    ty, tx = np.where(target & (np.arange(W)[None, :] >= x0))
    if len(ty) == 0:
        return out
    for y in np.unique(ty):
        v = np.where(valid[y, x0:])[0] + x0
        if len(v) < 2:
            continue
        t = tx[ty == y]
        pos = np.searchsorted(v, t)
        lo = v[np.clip(pos - 1, 0, len(v) - 1)]
        hi = v[np.clip(pos, 0, len(v) - 1)]
        pick = np.where(np.abs(t - lo) <= np.abs(t - hi), lo, hi)
        out[y, t] = rgb[y, pick]
    return out


def trace_layer(name, label, rgb, mask, cfg):
    """Trace one layer inside its tight crop and restore its mask as a clipPath.

    vtracer's alpha handling can punch holes when a layer is masked on a full
    canvas. An opaque crop traces cleanly. Pixels outside the mask are filled
    with the nearest inside colour (not a foreign key colour), so there is no
    colour fringe at the clip boundary; the semantic mask is then restored as
    a native SVG 1.1 clipPath.
    """
    if not mask.any():
        raise RuntimeError(f"empty mask for {name}")
    # 1px overlap between adjacent semantic layers closes sub-pixel seams,
    # and a 2px replicated border lets boundary shapes run past the canvas.
    P = 2
    grown = dilate(mask, 1).astype(np.uint8)
    pmask = cv2.copyMakeBorder(grown, P, P, P, P, cv2.BORDER_REPLICATE) > 0
    prgb = cv2.copyMakeBorder(rgb, P, P, P, P, cv2.BORDER_REPLICATE)
    ys, xs = np.where(pmask)
    x0, y0 = max(0, int(xs.min()) - 1), max(0, int(ys.min()) - 1)
    x1, y1 = min(W + 2 * P, int(xs.max()) + 2), min(H + 2 * P, int(ys.max()) + 2)
    cmask = pmask[y0:y1, x0:x1].copy()
    plate = prgb[y0:y1, x0:x1].copy()
    # Defringe the mask: colours on the outer boundary band are a blend of the
    # layer and whatever lies behind it. Replace that band with true interior
    # pixels so clipped edges show interior colour, never a sky-coloured fringe.
    if name not in ("football-field", "running-track"):
        interior = erode(cmask, 1)
        border = cmask & ~interior
        if border.any() and interior.any():
            _dist, labels = cv2.distanceTransformWithLabels(
                (~interior).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL
            )
            ky, kx = np.where(interior)
            known = labels[ky, kx]
            lut_y = np.zeros(int(labels.max()) + 1, np.int32)
            lut_x = np.zeros(int(labels.max()) + 1, np.int32)
            lut_y[known] = ky
            lut_x[known] = kx
            plate[border] = plate[lut_y[labels[border]], lut_x[labels[border]]]
    # Fill outside pixels with the nearest inside colour for stable clustering.
    if not cmask.all():
        _dist, labels = cv2.distanceTransformWithLabels(
            (~cmask).astype(np.uint8), cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL
        )
        ky, kx = np.where(cmask)
        known = labels[ky, kx]
        lut_y = np.zeros(int(labels.max()) + 1, np.int32)
        lut_x = np.zeros(int(labels.max()) + 1, np.int32)
        lut_y[known] = ky
        lut_x[known] = kx
        plate[~cmask] = plate[lut_y[labels[~cmask]], lut_x[labels[~cmask]]]
    rgba = np.dstack([plate, np.full(cmask.shape, 255, np.uint8)]).astype(np.uint8)
    t0 = time.time()
    raw = vtracer.convert_pixels(rgba.tobytes(), x1 - x0, y1 - y0, cfg)
    tags = re.findall(r"<path\b[^>]*/>", raw)
    if not tags:
        raise RuntimeError(f"vtracer produced no paths for {name}")
    # The clipPath is referenced by the outer (untransformed) semantic group,
    # so its coordinates stay in the root viewBox space.
    clip_d = mask_to_clip_path(pmask, ox=P, oy=P)
    stats = {
        "name": name,
        "paths": len(tags),
        "bytes": len(raw.encode("utf-8")),
        "seconds": round(time.time() - t0, 1),
        "crop": [x0 - P, y0 - P, x1 - P, y1 - P],
        "clip_chars": len(clip_d),
    }
    return {"tags": tags, "origin": (x0 - P, y0 - P), "clip": clip_d}, stats


def mask_to_clip_path(mask, eps=0.35, ox=0, oy=0):
    """Convert a binary mask to one even-odd SVG clip path (authoring time)."""
    contours, _hierarchy = cv2.findContours(
        mask.astype(np.uint8) * 255, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE
    )
    chunks = []
    for cnt in contours:
        if len(cnt) < 3 or cv2.contourArea(cnt) < 0.5:
            continue
        approx = cv2.approxPolyDP(cnt, eps, True).reshape(-1, 2)
        if len(approx) < 3:
            continue
        chunks.append("M" + " ".join(f"{int(px) - ox},{int(py) - oy}" for px, py in approx) + "Z")
    return "".join(chunks)


def assemble_svg(layer_traces):
    lines = []
    a = lines.append
    a('<?xml version="1.0" encoding="UTF-8"?>')
    a(
        '<svg xmlns="http://www.w3.org/2000/svg" version="1.1" '
        'id="class-rain-campus-sunny" viewBox="0 0 1086 1448" width="1086" height="1448" '
        'preserveAspectRatio="xMidYMid meet">'
    )
    a("  <title>晴空下的校园运动场 · class-rain 校园天气基础场景</title>")
    a(
        "  <desc>按海口市第四中学校园参考图重建的晴天矢量场景。"
        "全部可见图形均为原生 SVG 路径；按语义分组，可独立隐藏或替换天气图层。</desc>"
    )
    a("  <!-- Generated by tools/campus-scene/trace_layers.py. No raster image, script, font, external CSS or filter. -->")
    a("  <defs>")
    a('    <linearGradient id="sky-gradient" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="730">')
    stops = [
        (0.0, "#017eef"), (100 / 730, "#007ef1"), (200 / 730, "#0388f8"), (300 / 730, "#0b91fc"),
        (400 / 730, "#179cfd"), (500 / 730, "#2caafc"), (550 / 730, "#3ab2fc"),
        (600 / 730, "#48bbfd"), (650 / 730, "#5bc3fc"), (700 / 730, "#71d1fd"),
        (730 / 730, "#80dafd"),
    ]
    for offset, col in stops:
        a(f'      <stop offset="{offset:.4f}" stop-color="{col}"/>')
    a("    </linearGradient>")
    for lid, label, _desc in LAYERS:
        if lid in layer_traces:
            a(f'    <clipPath id="clip-{lid}" clipPathUnits="userSpaceOnUse">')
            a(f'      <path clip-rule="evenodd" d="{layer_traces[lid]["clip"]}"/>')
            a("    </clipPath>")
    a("  </defs>")
    for lid, label, desc in LAYERS:
        clip_attr = f' clip-path="url(#clip-{lid})"' if lid in layer_traces else ""
        a(f'  <g id="{lid}"{clip_attr}>')
        a(f"    <title>{label}</title>")
        a(f"    <desc>{desc}</desc>")
        if lid == "clouds":
            # include a short note that the sky is always behind the clouds.
            pass
        if lid == "weather-effects":
            a("    <!-- Future weather paint layers attach here; intentionally empty in the sunny master. -->")
        else:
            ox, oy = layer_traces[lid]["origin"]
            if ox or oy:
                a(f'    <g transform="translate({ox} {oy})">')
            for tag in layer_traces[lid]["tags"]:
                a("    " + tag)
            if ox or oy:
                a("    </g>")
        a("  </g>")
    a("</svg>")
    # sky rect immediately inside background group
    text = "\n".join(lines) + "\n"
    bg = (
        '  <g id="background">\n'
        "    <title>天空背景</title>\n"
        "    <desc>可由天气系统整体替换的晴空天空；当前为无云平滑湛蓝渐变</desc>\n"
        '    <rect id="sky-base" x="0" y="0" width="1086" height="1448" fill="url(#sky-gradient)"/>\n'
        "  </g>\n"
    )
    marker = '  <g id="clouds" clip-path="url(#clip-clouds)">'
    if marker not in text:
        raise RuntimeError("clouds group not found while inserting sky background")
    text = text.replace(marker, bg + marker, 1)
    return text


def build(args):
    rgb = np.array(Image.open(args.reference).convert("RGB"))
    assert rgb.shape == (H, W, 3), rgb.shape
    masks = build_masks(rgb)
    if args.debug:
        dbg = HERE / "debug"
        dbg.mkdir(exist_ok=True)
        for name in [n for n in masks if not n.startswith("_")]:
            save_overlay(rgb, masks[name], dbg / f"mask-{name}.png")
        print("debug masks written to", dbg)
    layer_traces = {}
    all_stats = []
    for lid, label, _desc in LAYERS:
        if lid == "weather-effects":
            continue
        if args.only and lid not in args.only:
            continue
        mask = masks[lid]
        src = rgb
        if lid == "clock-tower":
            ys_idx = np.arange(H)[:, None]
            r_ch, g_ch = rgb[:, :, 0].astype(np.int16), rgb[:, :, 1].astype(np.int16)
            clean_tower = mask & (g_ch <= r_ch + 8) & (ys_idx <= 990)
            src = reconstruct_columns(rgb, mask, masks["_tower_occluders"], valid_mask=clean_tower)
        elif lid == "right-building":
            src = reconstruct_columns(rgb, mask, masks["_veg_occ"])
            src = reconstruct_wing(src, mask, masks["_veg_occ"], x0=966, y_valid_max=800)
        elif lid in ("left-building", "relief-walls"):
            src = reconstruct_columns(rgb, mask, masks["_veg_occ"])
        elif lid == "ground":
            # Only clean, light, non-green paving pixels seed the plate.
            r_ch, g_ch, b_ch = rgb[:, :, 0].astype(np.int16), rgb[:, :, 1].astype(np.int16), rgb[:, :, 2].astype(np.int16)
            clean_pave = (
                masks["_ground_valid"]
                & (np.minimum(np.minimum(r_ch, g_ch), b_ch) >= 105)
                & (g_ch <= r_ch + 6)
                & (r_ch + g_ch + b_ch >= 390)
            )
            src = reconstruct_hidden(rgb, mask, masks["_ground_hidden"], valid_mask=clean_pave, target_only=True)
        cfg = vtracer.Config(**TRACE_CONFIG)
        trace, stats = trace_layer(lid, label, src, mask, cfg)
        layer_traces[lid] = trace
        all_stats.append(stats)
        print(f"  {lid:18s} {stats['paths']:5d} paths  raw {stats['bytes']/1024:7.1f} KiB  clip {stats['clip_chars']/1024:5.1f} KiB  {stats['seconds']:5.1f}s")
    if args.only:
        print("partial build: skipped layers")
        return
    svg = assemble_svg(layer_traces)
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(svg, encoding="utf-8")
    total_paths = sum(s["paths"] for s in all_stats)
    print(f"Wrote {out}")
    print(f"  {out.stat().st_size:,} bytes | {total_paths:,} traced paths | {svg.count('<g ')} groups")
    if args.stats:
        import json
        Path(args.stats).write_text(json.dumps(all_stats, ensure_ascii=False, indent=2), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reference", default=str(DEFAULT_REFERENCE))
    ap.add_argument("--output", default=str(DEFAULT_OUTPUT))
    ap.add_argument("--debug", action="store_true")
    ap.add_argument("--stats", default="")
    ap.add_argument("--only", nargs="*", default=[])
    args = ap.parse_args()
    build(args)


if __name__ == "__main__":
    main()
