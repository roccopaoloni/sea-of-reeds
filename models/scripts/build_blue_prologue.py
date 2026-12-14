"""
Build the Blue Prologue World Sketch ("E-093 · Blue Test") for Sea of Reeds (SCP-093).
VAST SCALE EXPANSION PASS:
  - Monumental, agoraphobic 520m x 520m rolling steppe terrain (high-detail inner plains
    seamlessly stitched into vast receding outer ridges & valleys fading into horizon mist).
  - Stretched spatial rhythm: Entry Mirror pushed to Y = -36m with a 36-meter taut steel
    tether cable snaking across empty reeds to the Barren Patch & Hole at (0, 0).
  - Endless scale rulers across 3 depth bands:
      * 14 crooked 1950s telegraph poles shrinking 220m deep into the cerulean fog
      * Long sagging barbed-wire fence line & Holy Union boundary cairn sweeping east
      * Distant rusted 1950s skeletal water tower / windmill (88m) & buried grain silo (115m)
      * Two colossal, 45m+ faceless Unclean giants far out across receding foggy valleys
        (155m and 225m away!) — reading first as impossible mountains in the mist!
      * Exact canon 37 silent achromatic Watchers spread across a wide eerie arc behind
        the Entry Mirror (untouched by the blue light).
  - Sweeping overcast bruised storm-cloud sky dome + calibrated 340m bounded volumetric
    blue horizon fog (crisp foreground -> eerie blue mid-haze -> luminous infinite mist).
  - Deeper 11.4m vertigo descent shaft + elongated 26m buried 1954 Holy Union bunker
    corridor preserving the claustrophobic chiaroscuro contrast, Room 1 sludge, Room 2
    survivor shelter, and the barricaded Door 7 peering fingers climax.

Outputs:
  - models/blend/blue_prologue.blend
  - models/assets/blue_prologue.glb (when EXPORT_GLB=1)
  - 9 Preview renders in RENDER_DIR
"""
import os
import sys
import math
import random
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    reset_scene, make_collection, link_obj, create_mesh_obj,
    add_box, add_cyl, add_loft, ellipse_ring, add_limb_tube, add_cable,
    add_shoulder_ball, add_torus_ring, add_arch,
    make_ps1_material, image_from_array, quantize_ps1, _hash_noise,
    ensure_collection_vcol, paint_gradient_vcol, export_collection_glb,
    add_light, render_shot,
    tex_peeling_bunker_wall, tex_aged_floor_stains, tex_rust_steel,
    tex_tarnished_mirror, tex_concrete, tex_hazard, tex_fabric, tex_brass,
    tex_wood_paneling, tex_residue_decal, tex_scp093_disc
)

BASE_DIR = os.path.dirname(SCRIPT_DIR)
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
BLEND_DIR = os.path.join(BASE_DIR, "blend")
RENDER_DIR = os.environ.get("RENDER_DIR", os.path.join(BASE_DIR, "renders_vast_p1"))
DO_EXPORT = os.environ.get("EXPORT_GLB", "0") == "1"

MIRROR_X, MIRROR_Y = -2.4, -36.0
BUNKER_Z0 = -11.40
BUNKER_Z1 = -8.50


# ---------------------------------------------------------------------------
# Vast Rolling Steppe Terrain Heightfield (Carved Hole at (0, 0))
# ---------------------------------------------------------------------------

def terrain_height(x, y):
    """Multi-scale sweeping steppe heightfield: broad glacial valleys + receding distant ridges."""
    r = math.hypot(x, y)
    # Broad, low-frequency vast prairie swells (wavelengths ~70-150m!)
    h = (
        1.45 * math.sin(x * 0.022 + 0.4) * math.cos(y * 0.019 - 0.25)
        + 0.85 * math.sin(x * 0.048 - y * 0.036 + 1.1)
        + 0.42 * math.cos(x * 0.095 + y * 0.082)
        + 0.16 * math.sin(x * 0.21 + y * 0.18)
    )
    # Subtle receding far ridge bands at 110m-260m so eye reads layered distance silhouettes
    if r > 65.0:
        ridge_wave = math.sin(y * 0.038 + math.cos(x * 0.022) * 1.4)
        h += max(0.0, (r - 65.0) * 0.018) * (0.45 + 0.55 * ridge_wave)

    # Gentle natural dip/rise along mirror-to-hole walking corridor so the mirror sits on a subtle rise
    d_mir = math.hypot(x - MIRROR_X, y - MIRROR_Y)
    if d_mir < 11.0:
        f = max(0.0, 1.0 - d_mir / 11.0)
        h = h * (1.0 - 0.65 * f) + 1.05 * f

    # Twin worn trail ruts between Entry Mirror and Hole (0, 0)
    if MIRROR_Y - 1.0 < y < -3.0:
        t_path = (y - MIRROR_Y) / (0.0 - MIRROR_Y)
        px = MIRROR_X * (1.0 - t_path)
        dx_p = abs(x - px)
        if dx_p < 2.4:
            rut = math.exp(-((dx_p - 0.60) ** 2) / 0.11)
            h -= 0.14 * rut

    # Depressed barren patch around Hole (r < 10.5) + irregular excavated spoil ring
    if r < 11.0:
        flat_f = max(0.0, min(1.0, (r - 2.0) / 9.0))
        h *= flat_f ** 1.35
        ang = math.atan2(y, x)
        mound_bump = 0.58 + 0.42 * math.sin(ang * 3.0 + 0.8) * math.cos(ang * 2.0 - 0.4)
        path_cut = 1.0 - 0.86 * math.exp(-((ang + math.pi * 0.5) ** 2) / 0.42)
        ring = math.exp(-((r - 3.35) ** 2) / 1.95)
        h += ring * 0.86 * mound_bump * path_cut
        if r < 2.55:
            dip = max(0.0, (2.55 - r) / 0.75)
            h -= dip * 0.66

    return h


# ---------------------------------------------------------------------------
# Bespoke PS1 Pixel-Art Textures (64x64 / 128x128)
# ---------------------------------------------------------------------------

def tex_blue_plains_ground(w=128, h=128, seed=301):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 8)
    n2 = _hash_noise(w, h, seed + 1, 3)
    n3 = _hash_noise(w, h, seed + 2, 1)
    comb = 0.48 * n1 + 0.34 * n2 + 0.18 * n3
    soil = (0.19, 0.20, 0.19)
    straw = (0.40, 0.39, 0.33)
    mud = (0.10, 0.11, 0.11)
    for c in range(3):
        col = soil[c] * (1.0 - comb) + straw[c] * comb
        col = np.where(n1 < 0.28, col * 0.64 + mud[c] * 0.36, col)
        arr[:, :, c] = col * (0.82 + 0.36 * n3)
    return np.clip(arr, 0.0, 1.0)


def tex_barren_earth(w=128, h=128, seed=310):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 6)
    n2 = _hash_noise(w, h, seed + 1, 2)
    n3 = _hash_noise(w, h, seed + 2, 1)
    comb = 0.55 * n1 + 0.30 * n2 + 0.15 * n3
    base = (0.18, 0.15, 0.12)
    for c in range(3):
        arr[:, :, c] = base[c] * (0.56 + 0.88 * comb)
    peb = (n3 > 0.82).astype(np.float32)
    arr[:, :, :3] += peb[:, :, None] * 0.07
    yy, xx = np.mgrid[0:h, 0:w]
    crack = np.abs(np.sin(xx * 0.12 + n1 * 4.5) * 14.0 + np.cos(yy * 0.11) * 12.0 - 20.0) < 1.1
    arr[:, :, :3] *= np.where(crack[:, :, None], 0.46, 1.0)
    return np.clip(arr, 0.0, 1.0)


def tex_dead_reeds(w=64, h=64, seed=320):
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    v_root = yy / float(h - 1)
    n = _hash_noise(w, h, seed, 2)
    stripes = _hash_noise(w, h // 8, seed + 1, 1)
    stripes = np.repeat(stripes, 8, axis=0)[:h, :w]
    root_col = (0.11, 0.10, 0.09)
    mid_col = (0.32, 0.30, 0.25)
    tip_col = (0.58, 0.56, 0.48)
    for c in range(3):
        grad = np.where(
            v_root > 0.5,
            mid_col[c] * (1.0 - (v_root - 0.5) * 2.0) + root_col[c] * ((v_root - 0.5) * 2.0),
            tip_col[c] * (1.0 - v_root * 2.0) + mid_col[c] * (v_root * 2.0),
        )
        arr[:, :, c] = grad * (0.78 + 0.34 * stripes + 0.12 * n)
    return np.clip(arr, 0.0, 1.0)


def tex_corrugated_rust(w=64, h=64, seed=330):
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    rib = 0.65 + 0.35 * np.sin(xx * (2.0 * math.pi / 8.0))
    n = _hash_noise(w, h, seed, 4) * 0.65 + _hash_noise(w, h, seed + 1, 2) * 0.35
    steel = (0.28, 0.30, 0.29)
    rust = (0.48, 0.18, 0.08)
    rmask = np.clip((n - 0.35) * 2.2, 0.0, 1.0)
    for c in range(3):
        arr[:, :, c] = (steel[c] * (1.0 - rmask) + rust[c] * rmask) * rib
    return np.clip(arr, 0.0, 1.0)


def tex_rotting_timber(w=64, h=64, seed=335):
    arr = tex_wood_paneling(w, h, base=(0.28, 0.22, 0.16), planks=4, seed=seed)
    n = _hash_noise(w, h, seed + 5, 3)
    gray = 0.22 + 0.08 * n
    wmask = np.clip((n - 0.42) * 2.0, 0.0, 0.62)
    for c in range(3):
        arr[:, :, c] = arr[:, :, c] * (1.0 - wmask) + gray * wmask
    return np.clip(arr, 0.0, 1.0)


def tex_holy_union_cairn(w=128, h=128, seed=340):
    arr = tex_concrete(w, h, base=(0.34, 0.36, 0.34), blocks=False, grime=0.42, seed=seed)
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = w * 0.5, h * 0.38
    dx = (xx - cx) / (w * 0.36)
    dy = (yy - cy) / (h * 0.36)
    r = np.sqrt(dx * dx + dy * dy)
    ring1 = np.abs(r - 0.72) < 0.08
    ring2 = np.abs(r - 0.34) < 0.07
    vbar = (np.abs(dx) < 0.07) & (dy > -0.85) & (dy < 0.95)
    hbar = (np.abs(dy) < 0.06) & (np.abs(dx) < 0.80)
    glyph = ring1 | ring2 | vbar | hbar
    arr[:, :, :3] = np.where(glyph[:, :, None], arr[:, :, :3] * 0.28, arr[:, :, :3])
    stripe = (yy > int(h * 0.68)) & (yy < int(h * 0.76))
    n = _hash_noise(w, h, seed + 9, 2)
    sm = stripe & (n > 0.28)
    arr[:, :, 0] = np.where(sm, 0.48, arr[:, :, 0])
    arr[:, :, 1] = np.where(sm, 0.40, arr[:, :, 1])
    arr[:, :, 2] = np.where(sm, 0.22, arr[:, :, 2])
    return np.clip(arr, 0.0, 1.0)


def tex_bunker_corridor_wall(w=128, h=128, seed=350):
    arr = tex_peeling_bunker_wall(
        w, h, upper=(0.25, 0.27, 0.28), dado=(0.17, 0.23, 0.25), rust=(0.32, 0.14, 0.06), seed=seed
    )
    yy, xx = np.mgrid[0:h, 0:w]
    n = _hash_noise(w, h, seed + 19, 2)
    band = (yy >= 62) & (yy <= 66) & (n > 0.26)
    arr[:, :, 0] = np.where(band, 0.48, arr[:, :, 0])
    arr[:, :, 1] = np.where(band, 0.39, arr[:, :, 1])
    arr[:, :, 2] = np.where(band, 0.19, arr[:, :, 2])
    return np.clip(arr, 0.0, 1.0)


def tex_bunker_door(num_digit=1, w=64, h=128, seed=360):
    arr = tex_rust_steel(w, h, base=(0.24, 0.27, 0.28), rust=(0.40, 0.15, 0.06),
                         rust_amt=0.40, rivets=True, seed=seed + num_digit * 7)
    arr[12:52, 10:w - 10, :3] *= 0.88
    arr[62:114, 10:w - 10, :3] *= 0.86
    arr[12:14, 10:w - 10, :3] *= 0.45
    arr[62:64, 10:w - 10, :3] *= 0.45
    arr[20:27, 16:w - 16, :3] = (0.03, 0.04, 0.05)
    arr[19:20, 15:w - 15, :3] = (0.44, 0.42, 0.38)
    arr[27:28, 15:w - 15, :3] = (0.44, 0.42, 0.38)
    arr[34:54, 18:46, :3] = (0.08, 0.09, 0.10)
    glyphs = {
        1: ["..#..", ".##..", "..#..", "..#..", ".###."],
        2: [".###.", "...#.", ".###.", ".#...", ".###."],
        3: [".###.", "...#.", "..##.", "...#.", ".###."],
        4: [".#.#.", ".#.#.", ".###.", "...#.", "...#."],
        5: [".###.", ".#...", ".###.", "...#.", ".###."],
        6: [".###.", ".#...", ".###.", ".#.#.", ".###."],
        7: [".###.", "...#.", "..#..", ".#...", ".#..."],
    }
    g = glyphs.get(num_digit, glyphs[1])
    for r_i, row in enumerate(g):
        for c_i, ch in enumerate(row):
            if ch == '#':
                y0 = 37 + r_i * 3
                x0 = 22 + c_i * 4
                arr[y0:y0 + 3, x0:x0 + 3, :3] = (0.86, 0.78, 0.56)
    return np.clip(arr, 0.0, 1.0)


def tex_amber_sludge(w=64, h=64, seed=370):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 5)
    n2 = _hash_noise(w, h, seed + 1, 2)
    n3 = _hash_noise(w, h, seed + 2, 1)
    yy, xx = np.mgrid[0:h, 0:w]
    swirl = np.sin(xx * 0.25 + n1 * 5.0) * np.cos(yy * 0.22 + n2 * 4.0) * 0.5 + 0.5
    dark = (0.07, 0.028, 0.008)
    amber = (0.38, 0.15, 0.03)
    bile = (0.56, 0.29, 0.06)
    t = 0.6 * swirl + 0.4 * n2
    for c in range(3):
        col = dark[c] * (1.0 - t) + amber[c] * t
        col = np.where(swirl > 0.72, col * 0.45 + bile[c] * 0.55, col)
        arr[:, :, c] = col * (0.82 + 0.34 * n3)
    return np.clip(arr, 0.0, 1.0)


def tex_newspaper_board(w=128, h=128, seed=380):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 2)
    cork = (0.30, 0.21, 0.13)
    for c in range(3):
        arr[:, :, c] = cork[c] * (0.75 + 0.45 * n)
    arr[0:4, :, :3] *= 0.4
    arr[-4:, :, :3] *= 0.4
    arr[:, 0:4, :3] *= 0.4
    arr[:, -4:, :3] *= 0.4
    x0, y0, x1, y1 = 10, 12, 86, 114
    arr[y0 + 2:y1 + 2, x0 + 2:x1 + 2, :3] *= 0.42
    paper = (0.82, 0.77, 0.59)
    pn = _hash_noise(w, h, seed + 4, 3)
    for c in range(3):
        arr[y0:y1, x0:x1, c] = paper[c] * (0.88 + 0.20 * pn[y0:y1, x0:x1])
    arr[y0 + 5:y0 + 8, x0 + 4:x1 - 4, :3] = (0.14, 0.13, 0.12)
    arr[y0 + 11:y0 + 17, x0 + 5:x1 - 5, :3] = (0.10, 0.10, 0.09)
    arr[y0 + 20:y0 + 25, x0 + 5:x1 - 14, :3] = (0.12, 0.11, 0.10)
    arr[y0 + 30:y0 + 62, x0 + 6:x0 + 42, :3] = (0.36, 0.39, 0.42)
    arr[y0 + 46:y0 + 62, x0 + 6:x0 + 42, :3] = (0.18, 0.18, 0.17)
    arr[y0 + 35:y0 + 56, x0 + 18:x0 + 30, :3] = (0.09, 0.09, 0.08)
    for ly in range(y0 + 30, y1 - 6, 4):
        sx = x0 + 46 if ly < y0 + 65 else x0 + 6
        arr[ly:ly + 2, sx:x1 - 6, :3] = (0.26, 0.25, 0.22)
    yy, xx = np.mgrid[0:h, 0:w]
    circ = np.abs(np.sqrt(((xx - 58.0) / 16.0) ** 2 + ((yy - 82.0) / 10.0) ** 2) - 1.0) < 0.18
    arr[:, :, :3] = np.where(circ[:, :, None], (0.78, 0.14, 0.10), arr[:, :, :3])
    arr[16:58, 92:118, :3] = (0.76, 0.71, 0.56)
    for ly in range(22, 54, 4):
        arr[ly:ly + 2, 95:114, :3] = (0.28, 0.26, 0.23)
    arr[66:104, 92:118, :3] = (0.78, 0.74, 0.64)
    arr[70:94, 95:115, :3] = (0.16, 0.22, 0.28)
    for (px, py) in [(48, 15), (105, 19), (105, 69)]:
        arr[py - 2:py + 2, px - 2:px + 2, :3] = (0.86, 0.68, 0.24)
    return np.clip(arr, 0.0, 1.0)


def tex_cereal_box(w=64, h=64, col_main=(0.56, 0.22, 0.14), col_band=(0.78, 0.68, 0.36), seed=385):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 2)
    for c in range(3):
        arr[:, :, c] = col_main[c] * (0.80 + 0.30 * n)
    arr[6:20, 6:w - 6, :3] = col_band
    arr[10:15, 12:w - 12, :3] = (0.14, 0.12, 0.10)
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.sqrt((xx - 32.0) ** 2 + (yy - 38.0) ** 2)
    arr[:, :, :3] = np.where((d < 11.0)[:, :, None], col_band, arr[:, :, :3])
    arr[:, :, :3] = np.where((d < 6.0)[:, :, None], (0.22, 0.18, 0.14), arr[:, :, :3])
    arr[52:58, 10:w - 10, :3] = (0.76, 0.72, 0.60)
    return np.clip(arr, 0.0, 1.0)


def tex_blue_mirror_portal(w=128, h=128, seed=390):
    arr = tex_tarnished_mirror(w, h, tint=(0.18, 0.36, 0.56), ripple=(0.54, 0.74, 0.90), seed=seed)
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx / (w - 1)) * 2.0 - 1.0
    ny = (yy / (h - 1)) * 2.0 - 1.0
    warm = np.exp(-((nx) ** 2 * 5.5 + (ny + 0.08) ** 2 * 4.5)) * 0.36
    arr[:, :, 0] += warm * 0.92
    arr[:, :, 1] += warm * 0.42
    arr[:, :, 2] += warm * 0.14
    return np.clip(arr, 0.0, 1.0)


def tex_unclean_skin(w=64, h=64, seed=395):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 5)
    n2 = _hash_noise(w, h, seed + 1, 2)
    base = (0.34, 0.32, 0.28)
    for c in range(3):
        arr[:, :, c] = base[c] * (0.70 + 0.50 * n1 + 0.14 * n2)
    st = _hash_noise(w, h // 8, seed + 3, 2)
    st = np.repeat(st, 8, axis=0)[:h, :w]
    sm = np.clip((st - 0.54) * 2.8, 0.0, 1.0)
    arr[:, :, 0] = arr[:, :, 0] * (1.0 - sm * 0.55) + 0.15 * sm * 0.5
    arr[:, :, 1] = arr[:, :, 1] * (1.0 - sm * 0.70) + 0.07 * sm * 0.4
    arr[:, :, 2] = arr[:, :, 2] * (1.0 - sm * 0.85) + 0.02 * sm * 0.2
    return np.clip(arr, 0.0, 1.0)


def tex_radio_front(w=64, h=64, seed=398):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 2)
    for c in range(3):
        arr[:, :, c] = (0.20, 0.14, 0.10)[c] * (0.82 + 0.30 * n)
    arr[10:52, 6:34, :3] = (0.32, 0.28, 0.20)
    for gy in range(12, 50, 4):
        arr[gy:gy + 2, 8:32, :3] *= 0.45
    arr[12:30, 38:58, :3] = (0.72, 0.56, 0.22)
    arr[19:22, 40:56, :3] = (0.14, 0.12, 0.10)
    arr[15:27, 47:49, :3] = (0.82, 0.18, 0.12)
    arr[38:48, 40:47, :3] = (0.10, 0.10, 0.10)
    arr[38:48, 50:57, :3] = (0.10, 0.10, 0.10)
    return np.clip(arr, 0.0, 1.0)


def make_unlit_watcher_material():
    """
    THE WATCHERS ("untouched by the blue") — 100% glTF-native!
    Uses a packed dark charcoal-ash image texture with zero specular + subtle neutral self-emission
    so the 37 Watchers stay eerie dark achromatic silhouettes in BOTH Blender AND Three.js GLB!
    """
    w_arr = np.ones((32, 32, 4), dtype=np.float32)
    wn = _hash_noise(32, 32, 401, 2)
    for c in range(3):
        w_arr[:, :, c] = 0.022 + 0.016 * wn  # Pure achromatic dark charcoal, zero blue
    mat = make_ps1_material("BP_WatcherUntouched", w_arr, roughness=1.0, metallic=0.0,
                            emission_strength=0.14, use_vcol=False)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf and "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
    return mat


def _liquid_flow_field(w=256, h=256, seed=370):
    """Smooth continuous swirling viscous fluid height/flow field in [0, 1] (no harsh pixel blocks)."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    u = xx / float(w) * (2.0 * math.pi)
    v = yy / float(h) * (2.0 * math.pi)
    # Periodic domain-warped fluid swirls so texture tiles seamlessly with zero seams!
    wx = np.sin(u * 2.0 + np.cos(v * 3.0) * 1.4) + 0.55 * np.cos(u * 5.0 - v * 2.0)
    wy = np.cos(v * 2.0 + np.sin(u * 3.0) * 1.3) + 0.55 * np.sin(v * 4.0 + u * 3.0)
    swirl = (
        0.48 * (np.sin(u * 3.0 + wx * 1.65) * 0.5 + 0.5)
        + 0.32 * (np.cos(v * 2.0 + wy * 1.85 + wx * 0.9) * 0.5 + 0.5)
        + 0.20 * (np.sin((u - v) * 4.0 + wy * 1.3) * 0.5 + 0.5)
    )
    return np.clip(swirl, 0.0, 1.0)


def make_wet_sludge_material():
    """
    100% glTF-NATIVE viscous wet tar-amber melted-plastic liquid shader!
    Exports lossless packed 256x256 Base Color + Roughness + Normal Map + Clearcoat
    so it renders as dark glistening oily melted-amber liquid identically in Blender AND Three.js!
    """
    w, h = 256, 256
    f = _liquid_flow_field(w, h, seed=370)

    # 1. Base Color: deep oil-tar black-brown swirling into translucent burnt-amber veins!
    col_arr = np.ones((h, w, 4), dtype=np.float32)
    t1 = np.clip((f - 0.18) / 0.55, 0.0, 1.0)
    t2 = np.clip((f - 0.65) / 0.30, 0.0, 1.0)
    c_dark  = (0.016, 0.005, 0.001)   # Near-black viscous tar core
    c_mid   = (0.145, 0.042, 0.006)   # Deep melted-plastic brown-amber
    c_vein  = (0.340, 0.115, 0.014)   # Translucent syrupy amber streaks
    for c in range(3):
        col = c_dark[c] * (1.0 - t1) + c_mid[c] * t1
        col = col * (1.0 - t2) + c_vein[c] * t2
        col_arr[:, :, c] = col

    # 2. Roughness Map (glTF reads Green channel!): oily glossy liquid 0.08..0.24
    rough_arr = np.ones((h, w, 4), dtype=np.float32)
    r_val = 0.08 + 0.16 * (1.0 - f)
    rough_arr[:, :, 0] = r_val
    rough_arr[:, :, 1] = r_val
    rough_arr[:, :, 2] = r_val

    # 3. Normal Map: smooth rippling liquid surface tension waves!
    gx = np.roll(f, -1, axis=1) - np.roll(f, 1, axis=1)
    gy = np.roll(f, -1, axis=0) - np.roll(f, 1, axis=0)
    strength = 2.8
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(f)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    norm_arr = np.ones((h, w, 4), dtype=np.float32)
    norm_arr[:, :, 0] = nx * inv_len * 0.5 + 0.5
    norm_arr[:, :, 1] = ny * inv_len * 0.5 + 0.5
    norm_arr[:, :, 2] = nz * inv_len * 0.5 + 0.5

    mat = bpy.data.materials.new("BP_AmberSludge")
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = 0.04
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.65
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.78
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = 0.13
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_col = nt.nodes.new("ShaderNodeTexImage")
    tex_col.image = image_from_array("BP_AmberSludge_col", col_arr)
    tex_col.interpolation = 'Linear'
    nt.links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])

    tex_rough = nt.nodes.new("ShaderNodeTexImage")
    img_r = image_from_array("BP_AmberSludge_rough", rough_arr)
    img_r.colorspace_settings.name = 'Non-Color'
    tex_rough.image = img_r
    tex_rough.interpolation = 'Linear'
    nt.links.new(tex_rough.outputs["Color"], bsdf.inputs["Roughness"])

    tex_norm = nt.nodes.new("ShaderNodeTexImage")
    img_n = image_from_array("BP_AmberSludge_norm", norm_arr)
    img_n.colorspace_settings.name = 'Non-Color'
    tex_norm.image = img_n
    tex_norm.interpolation = 'Linear'
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.65
    nt.links.new(tex_norm.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def make_surface_fog_material():
    """
    Calibrated LONG-RANGE volumetric blue mist for a truly vast, bleaker twilight steppe (560m x 560m x 52m).
    """
    mat = bpy.data.materials.new("BP_SurfaceFogVolumeMat")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    pv = nt.nodes.new("ShaderNodeVolumePrincipled")
    pv.inputs["Color"].default_value = (0.26, 0.48, 0.74, 1.0)
    pv.inputs["Anisotropy"].default_value = 0.52
    pv.inputs["Emission Color"].default_value = (0.08, 0.17, 0.32, 1.0)
    pv.inputs["Emission Strength"].default_value = 0.0014

    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    elems = ramp.color_ramp.elements
    elems[0].position = 0.0    # Ground hugging cold mist
    elems[0].color = (0.0110, 0.0110, 0.0110, 1.0)
    elems[1].position = 0.32   # Mid-level haze (up to ~16m)
    elems[1].color = (0.0054, 0.0054, 0.0054, 1.0)
    e2 = ramp.color_ramp.elements.new(0.82)
    e2.color = (0.0012, 0.0012, 0.0012, 1.0)

    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], pv.inputs["Density"])
    nt.links.new(pv.outputs["Volume"], out.inputs["Volume"])
    return mat


def make_bunker_haze_material():
    mat = bpy.data.materials.new("BP_BunkerHazeVolumeMat")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    vs = nt.nodes.new("ShaderNodeVolumeScatter")
    vs.inputs["Color"].default_value = (0.36, 0.48, 0.58, 1.0)
    vs.inputs["Density"].default_value = 0.0075
    vs.inputs["Anisotropy"].default_value = 0.48
    nt.links.new(vs.outputs["Volume"], out.inputs["Volume"])
    return mat


def build_materials():
    m = {}
    m["plains"] = make_ps1_material("BP_PlainsGround", tex_blue_plains_ground(128, 128), roughness=0.95)
    m["barren"] = make_ps1_material("BP_BarrenEarth", tex_barren_earth(128, 128), roughness=0.90)
    m["reeds"] = make_ps1_material("BP_DeadReeds", tex_dead_reeds(64, 64), roughness=0.92)
    m["timber"] = make_ps1_material("BP_RottingTimber", tex_rotting_timber(64, 64), roughness=0.92)
    m["corrugated"] = make_ps1_material("BP_CorrugatedRust", tex_corrugated_rust(64, 64), roughness=0.68, metallic=0.50)
    m["steel_rust"] = make_ps1_material(
        "BP_RustSteel",
        tex_rust_steel(64, 64, base=(0.27, 0.29, 0.29), rust=(0.42, 0.16, 0.07), rust_amt=0.45, rivets=True, seed=312),
        roughness=0.64, metallic=0.58
    )
    m["iron_dark"] = make_ps1_material(
        "BP_DarkIron",
        tex_rust_steel(64, 64, base=(0.13, 0.14, 0.15), rust=(0.30, 0.13, 0.06), rust_amt=0.30, rivets=False, seed=313),
        roughness=0.58, metallic=0.70
    )
    m["cable_steel"] = make_ps1_material(
        "BP_TetherCable",
        tex_rust_steel(32, 32, base=(0.48, 0.50, 0.52), rust=(0.28, 0.20, 0.14), rust_amt=0.18, rivets=False, seed=314),
        roughness=0.40, metallic=0.82
    )
    m["cairn"] = make_ps1_material("BP_HolyCairn", tex_holy_union_cairn(128, 128), roughness=0.92)
    m["concrete_raw"] = make_ps1_material(
        "BP_RawConcrete",
        tex_concrete(128, 128, base=(0.24, 0.26, 0.27), blocks=False, grime=0.48, seed=315),
        roughness=0.94
    )
    m["bunker_wall"] = make_ps1_material("BP_BunkerWall", tex_bunker_corridor_wall(128, 128), roughness=0.92)
    m["bunker_floor"] = make_ps1_material(
        "BP_BunkerFloor",
        tex_aged_floor_stains(128, 128, c1=(0.21, 0.23, 0.24), c2=(0.16, 0.18, 0.19),
                              grout=(0.05, 0.06, 0.07), tiles=8, seed=318),
        roughness=0.78
    )
    m["damp_stain"] = make_ps1_material("BP_DampFloorStain", tex_residue_decal(64, 64, seed=322),
                                        roughness=0.55, alpha_blend=True, use_vcol=False)
    m["bunker_ceil"] = make_ps1_material(
        "BP_BunkerCeil",
        tex_concrete(64, 64, base=(0.12, 0.14, 0.15), blocks=False, grime=0.60, seed=319),
        roughness=0.96
    )
    for d in range(1, 8):
        m[f"door_{d}"] = make_ps1_material(
            f"BP_BunkerDoor{d}", tex_bunker_door(d, 64, 128), roughness=0.68, metallic=0.50
        )
    m["sludge"] = make_wet_sludge_material()
    m["sludge_decal"] = make_ps1_material("BP_SludgeDecal", tex_residue_decal(64, 64, seed=372),
                                          roughness=0.14, alpha_blend=True, use_vcol=False)
    m["mirror"] = make_ps1_material("BP_PortalMirror", tex_blue_mirror_portal(128, 128),
                                    roughness=0.62, metallic=0.22, emission_strength=0.46, use_vcol=False)
    m["hazard"] = make_ps1_material("BP_HazardTape", tex_hazard(64, 64, yellow=(0.68, 0.50, 0.12), black=(0.12, 0.11, 0.10)),
                                    roughness=0.84)
    m["brass"] = make_ps1_material("BP_Brass", tex_brass(64, 64, base=(0.60, 0.46, 0.19), ornate=False, seed=325),
                                   roughness=0.42, metallic=0.76)
    m["blanket"] = make_ps1_material("BP_CotBlanket", tex_fabric(64, 64, base=(0.34, 0.30, 0.23), fold_strength=0.38, seam=False, seed=326),
                                     roughness=0.95)
    m["jacket"] = make_ps1_material("BP_DrapedJacket", tex_fabric(64, 64, base=(0.24, 0.26, 0.20), fold_strength=0.32, seam=True, seed=329),
                                    roughness=0.94)
    m["pillow"] = make_ps1_material("BP_Pillow", tex_fabric(32, 32, base=(0.60, 0.57, 0.48), fold_strength=0.22, seam=False, seed=327),
                                    roughness=0.94)
    m["wood_crate"] = make_ps1_material("BP_WoodCrate", tex_wood_paneling(64, 64, base=(0.35, 0.25, 0.15), planks=4, seed=328),
                                        roughness=0.88)
    m["news_board"] = make_ps1_material("BP_NewsBoard", tex_newspaper_board(128, 128), roughness=0.86, use_vcol=False)
    m["cereal_red"] = make_ps1_material("BP_CerealRed", tex_cereal_box(64, 64, (0.56, 0.20, 0.13), (0.80, 0.70, 0.36), seed=385),
                                        roughness=0.82)
    m["cereal_blue"] = make_ps1_material("BP_CerealBlue", tex_cereal_box(64, 64, (0.18, 0.30, 0.46), (0.78, 0.74, 0.54), seed=386),
                                         roughness=0.82)
    m["bottle"] = make_ps1_material("BP_Bottle", tex_fabric(32, 32, base=(0.48, 0.58, 0.56), fold_strength=0.10, seam=False, seed=387),
                                    roughness=0.28, metallic=0.05)
    m["book"] = make_ps1_material("BP_BoundBook", tex_fabric(32, 32, base=(0.32, 0.15, 0.10), fold_strength=0.18, seam=True, seed=388),
                                  roughness=0.86)
    m["radio"] = make_ps1_material("BP_RadioFront", tex_radio_front(64, 64), roughness=0.72)
    m["dclass_case"] = make_ps1_material("BP_DClassCase", tex_rust_steel(64, 64, base=(0.64, 0.46, 0.12), rust=(0.24, 0.16, 0.08),
                                                                         rust_amt=0.24, rivets=True, seed=389),
                                         roughness=0.58, metallic=0.32)

    warm_arr = np.ones((16, 16, 4), dtype=np.float32)
    warm_arr[:, :, :3] = (1.0, 0.74, 0.38)
    m["lamp_warm"] = make_ps1_material("BP_LampWarm", warm_arr, roughness=0.2, emission_strength=5.2, use_vcol=False)

    cold_arr = np.ones((16, 16, 4), dtype=np.float32)
    cold_arr[:, :, :3] = (0.70, 0.88, 1.0)
    m["lamp_cold"] = make_ps1_material("BP_LampCold", cold_arr, roughness=0.2, emission_strength=3.6, use_vcol=False)

    dim_arr = np.ones((16, 16, 4), dtype=np.float32)
    dim_arr[:, :, :3] = (0.14, 0.16, 0.18)
    m["lamp_dead"] = make_ps1_material("BP_LampDead", dim_arr, roughness=0.45)

    m["watcher"] = make_unlit_watcher_material()
    m["unclean"] = make_ps1_material("BP_UncleanFlesh", tex_unclean_skin(64, 64), roughness=0.82)

    void_arr = np.ones((8, 8, 4), dtype=np.float32)
    void_arr[:, :, :3] = (0.002, 0.003, 0.004)
    m["void_black"] = make_ps1_material("BP_VoidBlack", void_arr, roughness=1.0, use_vcol=False)

    peep_arr = np.ones((32, 32, 4), dtype=np.float32)
    pn = _hash_noise(32, 32, 412, 2)
    peep_arr[:, :, 0] = 0.56 + 0.12 * pn
    peep_arr[:, :, 1] = 0.58 + 0.12 * pn
    peep_arr[:, :, 2] = 0.57 + 0.12 * pn
    m["door7_figure"] = make_ps1_material("BP_Door7Figure", peep_arr, roughness=0.86,
                                          emission_strength=0.05, use_vcol=False)

    m["surface_fog"] = make_surface_fog_material()
    m["bunker_haze"] = make_bunker_haze_material()
    return m


# ---------------------------------------------------------------------------
# 1. Vast Multi-Scale Steppe Terrain (520m x 520m Non-Uniform Grid -> Infinite Horizon!)
# ---------------------------------------------------------------------------

def make_stretched_axis(n_half, near_max, far_max, power=2.15):
    """Non-uniform 1D axis: crisp ~1.1m cells near the Hole/Mirror, stretching smoothly out to ±260m!"""
    pts = [0.0]
    for i in range(1, n_half + 1):
        t = i / float(n_half)
        # Smooth cubic blend: dense near center, vast outward
        v = near_max * t + (far_max - near_max) * (t ** power)
        pts.append(v)
    return [-v for v in reversed(pts[1:])] + pts


def build_terrain(col, m):
    """Build ONE gigantic seamless steppe terrain (~520m x 520m) with fine central detail & carved hole."""
    xs = make_stretched_axis(52, 42.0, 270.0, power=2.35)
    # Shift Y slightly northward so northern horizon extends 320m into the blue mist!
    ys_neg = [-v for v in reversed(make_stretched_axis(36, 44.0, 175.0, power=2.15)[37:])]
    ys_pos = make_stretched_axis(56, 48.0, 325.0, power=2.35)[56:]
    ys = ys_neg + ys_pos

    nx, ny = len(xs) - 1, len(ys) - 1
    bm = bmesh.new()
    verts = [[None] * (nx + 1) for _ in range(ny + 1)]
    for iy, y in enumerate(ys):
        for ix, x in enumerate(xs):
            verts[iy][ix] = bm.verts.new(Vector((x, y, terrain_height(x, y))))

    for iy in range(ny):
        cy = 0.5 * (ys[iy] + ys[iy + 1])
        for ix in range(nx):
            cx = 0.5 * (xs[ix] + xs[ix + 1])
            r = math.hypot(cx, cy)
            ang = math.atan2(cy, cx)
            hole_r = 2.02 + 0.24 * math.sin(ang * 3.0 + 0.5) + 0.14 * math.cos(ang * 5.0)
            if r < hole_r:
                continue
            bm.faces.new((verts[iy][ix], verts[iy][ix + 1], verts[iy + 1][ix + 1], verts[iy + 1][ix]))

    unused = [v for v in bm.verts if not v.link_faces]
    if unused:
        bmesh.ops.delete(bm, geom=unused, context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    terr = create_mesh_obj("BP_PlainsTerrain", bm, m["plains"], col, uv_scale=0.18, auto_uv=True, smooth=False)

    # Paint smooth radial barren-earth + worn path + valley AO into 'Col'
    mesh = terr.data
    ca = mesh.color_attributes.new(name="Col", type='BYTE_COLOR', domain='CORNER')
    mesh.color_attributes.active_color = ca
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vco = mesh.vertices[mesh.loops[li].vertex_index].co
            r = math.hypot(vco.x, vco.y)
            ang = math.atan2(vco.y, vco.x)
            b_rad = 8.4 + 1.5 * math.sin(ang * 3.0 + 0.7) + 0.8 * math.cos(ang * 5.0)
            barren_t = max(0.0, min(1.0, (b_rad - r) / 4.8))
            path_t = 0.0
            if MIRROR_Y - 1.5 < vco.y < -2.2:
                tp = (vco.y - MIRROR_Y) / (0.0 - MIRROR_Y)
                px = MIRROR_X * (1.0 - tp)
                path_t = math.exp(-((vco.x - px) ** 2) / 1.55) * 0.42
            zt = max(0.0, min(1.0, (vco.z + 2.2) / 5.5))
            ao = 0.58 + 0.42 * (zt ** 0.7)
            dark = max(barren_t * 0.52, path_t)
            cr = ao * (1.0 - dark * 0.82)
            cg = ao * (1.0 - dark * 0.92)
            cb = ao * (1.0 - dark * 1.00)
            ca.data[li].color = (max(0.18, cr), max(0.16, cg), max(0.14, cb), 1.0)

    # Excavated clay/dirt spoil mounds ringing the Hole
    rng = random.Random(303)
    bm_mounds = bmesh.new()
    for i in range(22):
        ang = (2.0 * math.pi * i / 22.0) + rng.uniform(-0.12, 0.12)
        if -math.pi * 0.74 < ang < -math.pi * 0.26:
            continue
        dist = rng.uniform(2.35, 3.85)
        mx = math.cos(ang) * dist
        my = math.sin(ang) * dist
        mz = terrain_height(mx, my) - 0.14
        sx = rng.uniform(0.55, 1.32)
        sy = rng.uniform(0.55, 1.24)
        sz = rng.uniform(0.26, 0.70)
        ret = bmesh.ops.create_icosphere(bm_mounds, subdivisions=1, radius=1.0)
        for v in ret["verts"]:
            v.co.x = v.co.x * sx * (0.85 + 0.3 * rng.random()) + mx
            v.co.y = v.co.y * sy * (0.85 + 0.3 * rng.random()) + my
            v.co.z = max(-0.25, v.co.z) * sz + mz
    mounds_obj = create_mesh_obj("BP_SpoilMounds", bm_mounds, m["barren"], col, uv_scale=0.45)
    paint_gradient_vcol(mounds_obj, z_min=-0.6, z_max=1.5, bottom_mul=0.48, top_mul=0.95)


# ---------------------------------------------------------------------------
# 2. Vast Sweeping "Sea of Reeds" Ocean (Distributed Out to 140m!)
# ---------------------------------------------------------------------------

def uv_quad(face, uv_layer, uv0, uv1, uv2, uv3):
    for loop, uv in zip(face.loops, (uv0, uv1, uv2, uv3)):
        loop[uv_layer].uv = uv


def uv_tri(face, uv_layer, uv0, uv1, uv2):
    for loop, uv in zip(face.loops, (uv0, uv1, uv2)):
        loop[uv_layer].uv = uv


def build_reed_fields(col, m):
    """Scatter 2,400+ sweeping UV-graded reed clusters across near, mid, and vast far prairie waves."""
    rng = random.Random(9301)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    wind_x, wind_y = 0.48, 0.26

    count = 0
    for _ in range(2500):
        r_pick = rng.random()
        if r_pick < 0.42:
            # Dense walking corridor & Mirror/Hole flanks
            x = rng.uniform(-34.0, 34.0)
            y = rng.uniform(-48.0, 26.0)
            scale_mul = 1.0
        elif r_pick < 0.78:
            # Sweeping mid-plain waves
            x = rng.uniform(-85.0, 85.0)
            y = rng.uniform(-62.0, 95.0)
            scale_mul = 1.25
        else:
            # Vast distant prairie grass patches breaking up the distant hills!
            x = rng.uniform(-145.0, 145.0)
            y = rng.uniform(-75.0, 165.0)
            scale_mul = 1.55

        r_hole = math.hypot(x, y)
        ang = math.atan2(y, x)
        b_rad = 7.8 + 1.3 * math.sin(ang * 3.0 + 0.7)
        if r_hole < b_rad:
            if r_hole < b_rad - 1.5 or rng.random() > 0.28:
                continue
        if MIRROR_Y - 1.0 < y < -2.4:
            t_path = (y - MIRROR_Y) / (0.0 - MIRROR_Y)
            px = MIRROR_X * (1.0 - t_path)
            if abs(x - px) < 1.75 and rng.random() < 0.88:
                continue

        gz = terrain_height(x, y) - 0.06
        blades = rng.randint(4, 7) if scale_mul < 1.3 else rng.randint(3, 5)
        base_h = rng.uniform(0.45, 1.12) * scale_mul
        for _b in range(blades):
            bx = x + rng.uniform(-0.55, 0.55) * scale_mul
            by = y + rng.uniform(-0.55, 0.55) * scale_mul
            bh = base_h * rng.uniform(0.62, 1.25)
            bw = rng.uniform(0.022, 0.044) * scale_mul
            yaw = rng.uniform(0, math.pi)
            dx = math.cos(yaw) * bw
            dy = math.sin(yaw) * bw
            lx = wind_x * bh * rng.uniform(0.75, 1.45)
            ly = wind_y * bh * rng.uniform(0.75, 1.45)

            p0 = Vector((bx, by, gz))
            p1 = Vector((bx + lx * 0.22, by + ly * 0.22, gz + bh * 0.42))
            p2 = Vector((bx + lx * 0.68, by + ly * 0.68, gz + bh * 0.82))
            p3 = Vector((bx + lx * 1.16, by + ly * 1.16, gz + bh * 0.96))

            v0l = bm.verts.new(p0 - Vector((dx, dy, 0)))
            v0r = bm.verts.new(p0 + Vector((dx, dy, 0)))
            v1l = bm.verts.new(p1 - Vector((dx * 0.78, dy * 0.78, 0)))
            v1r = bm.verts.new(p1 + Vector((dx * 0.78, dy * 0.78, 0)))
            v2l = bm.verts.new(p2 - Vector((dx * 0.45, dy * 0.45, 0)))
            v2r = bm.verts.new(p2 + Vector((dx * 0.45, dy * 0.45, 0)))
            v3 = bm.verts.new(p3)

            u_off = rng.uniform(0.0, 0.85)
            f1 = bm.faces.new((v0l, v0r, v1r, v1l))
            f2 = bm.faces.new((v1l, v1r, v2r, v2l))
            f3 = bm.faces.new((v2l, v2r, v3))

            uv_quad(f1, uv_layer, (u_off, 0.0), (u_off + 0.12, 0.0), (u_off + 0.12, 0.42), (u_off, 0.42))
            uv_quad(f2, uv_layer, (u_off, 0.42), (u_off + 0.12, 0.42), (u_off + 0.12, 0.82), (u_off, 0.82))
            uv_tri(f3, uv_layer, (u_off, 0.82), (u_off + 0.12, 0.82), (u_off + 0.06, 1.0))
        count += 1

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = create_mesh_obj("BP_WindsweptReeds", bm, m["reeds"], col, auto_uv=False, smooth=False)
    print(f"[REEDS] Built {count} vast windswept reed clusters ({len(obj.data.polygons)} polys)")


# ---------------------------------------------------------------------------
# 3. Surface Landmarks + Distant Horizon Scale Anchors (Water Tower, Silo, Endless Poles!)
# ---------------------------------------------------------------------------

def build_dead_tree(name, loc, scale, col, m):
    x, y, z = loc
    s = scale
    trunk = [
        (Vector((x, y, z - 0.2)), 0.24 * s, 0.22 * s),
        (Vector((x + 0.24 * s, y + 0.12 * s, z + 1.4 * s)), 0.18 * s, 0.16 * s),
        (Vector((x + 0.70 * s, y + 0.36 * s, z + 2.9 * s)), 0.13 * s, 0.12 * s),
        (Vector((x + 1.45 * s, y + 0.68 * s, z + 4.3 * s)), 0.06 * s, 0.06 * s),
        (Vector((x + 2.20 * s, y + 0.96 * s, z + 5.1 * s)), 0.02 * s, 0.02 * s),
    ]
    add_limb_tube(f"{name}_Trunk", trunk, segs=6, mat=m["timber"], col=col)
    branches = [
        [(x + 0.48 * s, y + 0.24 * s, z + 2.3 * s, 0.09 * s), (x + 1.55 * s, y - 0.35 * s, z + 3.1 * s, 0.045 * s), (x + 2.4 * s, y - 0.55 * s, z + 3.45 * s, 0.015 * s)],
        [(x + 0.76 * s, y + 0.40 * s, z + 3.0 * s, 0.08 * s), (x + 0.25 * s, y + 1.2 * s, z + 3.95 * s, 0.04 * s), (x + 0.72 * s, y + 1.85 * s, z + 4.4 * s, 0.015 * s)],
        [(x + 1.20 * s, y + 0.58 * s, z + 3.85 * s, 0.06 * s), (x + 2.05 * s, y + 0.25 * s, z + 4.6 * s, 0.025 * s)],
    ]
    for i, br in enumerate(branches):
        add_limb_tube(f"{name}_Br_{i}", [(Vector(p[:3]), p[3], p[3]) for p in br], segs=5, mat=m["timber"], col=col)


def build_distant_water_tower(name, x, y, col, m):
    """Abandoned 1950s rusted skeletal steel water tower / prairie pylon ~85m out for unmistakable scale!"""
    z = terrain_height(x, y) - 0.4
    h = 15.5
    # 4 battered trestle legs tapering upward
    legs = [(-2.6, -2.6), (2.6, -2.6), (2.6, 2.6), (-2.6, 2.6)]
    tops = [(-1.35, -1.35), (1.35, -1.35), (1.35, 1.35), (-1.35, 1.35)]
    for i, ((bx, by), (tx, ty)) in enumerate(zip(legs, tops)):
        add_limb_tube(f"{name}_Leg_{i}", [
            (Vector((x + bx, y + by, z)), 0.22, 0.22),
            (Vector((x + tx, y + ty, z + h)), 0.16, 0.16),
        ], segs=5, mat=m["steel_rust"], col=col)
    # Cross-bracing rings
    for level in (0.33, 0.66):
        z_lv = z + h * level
        r_lv = 2.6 * (1.0 - level) + 1.35 * level
        for i in range(4):
            a = legs[i]
            b = legs[(i + 1) % 4]
            pa = Vector((x + (a[0] / 2.6) * r_lv, y + (a[1] / 2.6) * r_lv, z_lv))
            pb = Vector((x + (b[0] / 2.6) * r_lv, y + (b[1] / 2.6) * r_lv, z_lv))
            add_limb_tube(f"{name}_Br_{level:.1f}_{i}", [(pa, 0.11, 0.11), (pb, 0.11, 0.11)], segs=4, mat=m["iron_dark"], col=col)
    # Rusted riveted cylindrical tank + conical roof (slightly tilted!)
    add_cyl(f"{name}_Tank", 2.35, 2.35, 4.4, segs=12, loc=(x + 0.12, y, z + h + 2.0), rot=(0.04, 0.05, 0), mat=m["corrugated"], col=col)
    add_cyl(f"{name}_Roof", 2.65, 0.18, 1.85, segs=12, loc=(x + 0.22, y, z + h + 5.05), rot=(0.04, 0.05, 0), mat=m["steel_rust"], col=col)


def build_distant_silo_ruin(name, x, y, col, m):
    """Lonely half-collapsed 1954 concrete Holy Union grain/Tears silo far across the eastern plain!"""
    z = terrain_height(x, y) - 0.6
    add_cyl(f"{name}_Body", 3.4, 3.3, 13.5, segs=12, loc=(x, y, z + 6.5), rot=(0.03, -0.04, 0), mat=m["concrete_raw"], col=col, uv_scale=0.14)
    add_cyl(f"{name}_Dome", 3.55, 1.2, 2.6, segs=12, loc=(x - 0.15, y, z + 14.3), rot=(0.03, -0.04, 0), mat=m["steel_rust"], col=col)
    # Adjacent tiny collapsed barn roof skeleton
    add_box(f"{name}_Barn", (8.5, 5.2, 3.8), loc=(x + 7.2, y - 2.0, z + 1.8), rot=(0.0, 0.0, 0.22), mat=m["timber"], col=col)


def build_surface_landmarks(col, m):
    # --- A. Entry Mirror Portal on Southern Ridge (Y = -36m -> 36m expedition tether!) ---
    mx, my = MIRROR_X, MIRROR_Y
    mz = terrain_height(mx, my)
    mir_rot = (0.04, -0.05, 0.12)
    add_box("BP_MirrorFrameOuter", (1.68, 0.22, 2.68), loc=(mx, my, mz + 1.30), rot=mir_rot, mat=m["iron_dark"], col=col, bevel=0.025)
    add_box("BP_MirrorGlass", (1.42, 0.06, 2.42), loc=(mx, my + 0.09, mz + 1.30), rot=mir_rot,
            mat=m["mirror"], col=col, planar_uv='Y')
    add_box("BP_MirrorBackPlate", (1.44, 0.05, 2.44), loc=(mx, my - 0.10, mz + 1.30), rot=mir_rot,
            mat=m["steel_rust"], col=col)
    add_box("BP_MirrorTape1", (0.42, 0.02, 0.075), loc=(mx + 0.62, my + 0.14, mz + 2.38), rot=(0.04, -0.05, 0.42), mat=m["hazard"], col=col)
    add_box("BP_MirrorTape2", (0.38, 0.02, 0.070), loc=(mx - 0.66, my + 0.13, mz + 0.55), rot=(0.06, -0.08, -0.35), mat=m["hazard"], col=col)

    # Iron anchor piton & surveyor stakes spaced along the long 36m approach!
    px, py = mx + 0.35, my + 1.9
    pz = terrain_height(px, py)
    add_cyl("BP_AnchorPiton", 0.048, 0.036, 0.68, segs=8, loc=(px, py, pz + 0.22), rot=(0.24, 0.08, 0), mat=m["iron_dark"], col=col)
    add_torus_ring("BP_PitonRing", major_r=0.080, minor_r=0.018, major_segs=10, minor_segs=5,
                   loc=(px, py + 0.06, pz + 0.45), rot=(math.pi / 2, 0, 0), mat=m["brass"], col=col)

    for idx, (sx, sy, rz) in enumerate([(-0.4, -29.5, 0.35), (-2.1, -19.2, -0.25), (1.1, -10.5, 0.42)]):
        sz = terrain_height(sx, sy)
        add_box(f"BP_SurveyStake_{idx}", (0.06, 0.06, 1.15), loc=(sx, sy, sz + 0.52), rot=(0.08, -0.14, rz), mat=m["timber"], col=col)
        add_box(f"BP_SurveyTape_{idx}", (0.52, 0.015, 0.075), loc=(sx + 0.25, sy + 0.12, sz + 0.96), rot=(0.05, 0.16, 0.48), mat=m["hazard"], col=col)

    # --- B. Long 36-Meter Taut Steel T2 Tether Cable (Mirror -> Piton -> Across Vast Plains -> Tripod -> 11.4m Drop!) ---
    cable_pts = [
        (mx + 0.05, my + 0.12, mz + 1.05),
        (px, py + 0.06, pz + 0.45),
    ]
    for i in range(1, 18):
        t = i / 18.0
        cx = px + (0.0 - px) * t
        cy = py + (-2.0 - py) * t
        cz = terrain_height(cx, cy) + 0.28 + 0.10 * math.sin(t * math.pi * 2.0)
        cable_pts.append((cx, cy, cz))
    hz = terrain_height(0.0, -2.2)
    cable_pts.append((0.0, -1.6, hz + 0.72))
    cable_pts.append((0.0, 0.0, 2.24))
    add_cable("BP_TetherSurface", cable_pts, radius=0.024, segs=6, steps=54, mat=m["cable_steel"], col=col)
    add_cyl("BP_TetherDrop", 0.022, 0.022, 13.6, segs=6, loc=(0.0, 0.0, -4.55), mat=m["cable_steel"], col=col)

    # --- C. Crudely Dug Hole Rig ---
    rim_planks = [
        (-1.85, 0.75, 0.18, -0.22, 0.42),
        (-1.55, 1.45, -0.14, -0.18, 1.05),
        (1.75, 0.85, 0.16, 0.24, -0.35),
        (1.65, -0.95, -0.15, 0.20, 0.55),
        (-1.75, -0.95, 0.12, -0.25, -0.60),
        (0.25, 2.05, -0.24, 0.08, 1.52),
    ]
    for idx, (rx, ry, tx, ty, rz) in enumerate(rim_planks):
        gz = terrain_height(rx, ry)
        add_box(f"BP_RimTimber_{idx}", (0.24, 1.62, 0.11), loc=(rx, ry, gz - 0.02),
                rot=(tx, ty, rz), mat=m["timber"], col=col, bevel=0.01)

    for idx, (cx, cy, rot_e) in enumerate([
        (2.35, 1.65, (0.28, -0.32, 0.65)),
        (-2.45, 1.35, (-0.22, 0.36, -0.45)),
        (2.15, -1.75, (0.35, 0.22, 1.10)),
    ]):
        gz = terrain_height(cx, cy)
        add_box(f"BP_HoleTin_{idx}", (1.38, 0.88, 0.03), loc=(cx, cy, gz + 0.14), rot=rot_e, mat=m["corrugated"], col=col)

    apex = Vector((0.0, 0.0, 2.52))
    feet = [
        Vector((-2.15, -1.45, terrain_height(-2.15, -1.45) - 0.15)),
        Vector((2.15, -1.35, terrain_height(2.15, -1.35) - 0.15)),
        Vector((0.15, 2.30, terrain_height(0.15, 2.30) - 0.15)),
    ]
    for i, ft in enumerate(feet):
        add_limb_tube(f"BP_TripodLeg_{i}", [(ft, 0.095, 0.095), (apex, 0.072, 0.072)],
                      segs=6, mat=m["timber"], col=col)
    add_limb_tube("BP_TripodBrace", [
        (feet[0].lerp(apex, 0.45), 0.052, 0.052),
        (feet[1].lerp(apex, 0.45), 0.052, 0.052),
    ], segs=6, mat=m["timber"], col=col)
    add_box("BP_PulleyBracket", (0.18, 0.16, 0.36), loc=(0.0, 0.0, 2.34), mat=m["iron_dark"], col=col)
    add_torus_ring("BP_PulleyWheel", major_r=0.20, minor_r=0.036, major_segs=14, minor_segs=6,
                   loc=(0.0, 0.0, 2.24), rot=(0, math.pi / 2, 0), mat=m["steel_rust"], col=col)

    shx, shy = 1.48, -1.95
    shz = terrain_height(shx, shy)
    add_cyl("BP_ShovelHandle", 0.024, 0.026, 1.24, segs=6, loc=(shx, shy, shz + 0.64), rot=(0.18, -0.22, 0.4), mat=m["timber"], col=col)
    add_box("BP_ShovelBlade", (0.26, 0.03, 0.32), loc=(shx - 0.10, shy - 0.08, shz + 0.14), rot=(0.18, -0.22, 0.4), mat=m["steel_rust"], col=col)
    bkx, bky = -1.45, -1.85
    bkz = terrain_height(bkx, bky)
    add_cyl("BP_MetalBucket", 0.15, 0.19, 0.36, segs=10, loc=(bkx, bky, bkz + 0.18), rot=(0.15, 0.25, 0.4), mat=m["steel_rust"], col=col)
    add_box("BP_RimSmear", (0.30, 0.65, 0.05), loc=(-1.72, 0.62, terrain_height(-1.72, 0.62) + 0.07),
            rot=(0.18, -0.22, 0.42), mat=m["sludge"], col=col)

    # --- D. ENDLESS 14-POLE 1950s TELEGRAPH LINE MARCHING 240 METERS INTO THE BLUE HORIZON! ---
    rng_p = random.Random(606)
    pole_coords = []
    for k in range(14):
        py = -52.0 + k * 21.5
        px = -14.5 - k * 1.45 + math.sin(k * 0.7) * 1.2
        rx = rng_p.uniform(-0.11, 0.11)
        ry = rng_p.uniform(-0.15, 0.15)
        pole_coords.append((px, py, rx, ry))

    wire_anchors_l = []
    wire_anchors_r = []
    for i, (px, py, rx, ry) in enumerate(pole_coords):
        pz = terrain_height(px, py)
        ph = 7.4
        add_cyl(f"BP_TelePole_{i:02d}", 0.17, 0.11, ph, segs=7, loc=(px, py, pz + ph * 0.5 - 0.35),
                rot=(rx, ry, 0.0), mat=m["timber"], col=col)
        top = Vector((px + math.sin(ry) * ph * 0.9, py - math.sin(rx) * ph * 0.9, pz + ph - 0.65))
        add_box(f"BP_TeleCross_{i:02d}", (2.35, 0.15, 0.15), loc=top, rot=(rx, ry, 0.10), mat=m["timber"], col=col)
        if i < 7:
            for ox in (-0.96, -0.48, 0.48, 0.96):
                add_cyl(f"BP_Insul_{i}_{ox:.1f}", 0.048, 0.036, 0.13, segs=6,
                        loc=(top.x + ox, top.y, top.z + 0.12), mat=m["concrete_raw"], col=col)
        wire_anchors_l.append(top + Vector((-0.96, 0, 0.14)))
        wire_anchors_r.append(top + Vector((0.96, 0, 0.14)))

    for i in range(len(pole_coords) - 1):
        a, b = wire_anchors_l[i], wire_anchors_l[i + 1]
        mid = a.lerp(b, 0.5) - Vector((0, 0, 1.65))
        add_cable(f"BP_TeleWireL_{i:02d}", [a, mid, b], radius=0.019, segs=4, steps=8, mat=m["iron_dark"], col=col)
        if i != 2 and i != 5:
            a2, b2 = wire_anchors_r[i], wire_anchors_r[i + 1]
            mid2 = a2.lerp(b2, 0.5) - Vector((0, 0, 1.95))
            add_cable(f"BP_TeleWireR_{i:02d}", [a2, mid2, b2], radius=0.019, segs=4, steps=8, mat=m["iron_dark"], col=col)
        elif i == 2:
            a2 = wire_anchors_r[i]
            gz = terrain_height(a2.x + 0.4, a2.y + 1.2)
            add_cable("BP_SnappedWire", [a2, a2 + Vector((0.15, 0.5, -2.9)), Vector((a2.x + 0.4, a2.y + 1.2, gz + 0.1))],
                      radius=0.018, segs=4, steps=8, mat=m["iron_dark"], col=col)

    # --- E. Weathered 1954 Holy Union Boundary Cairn & Long Sweeping Barbed Wire Fence Line (65m east!) ---
    cx, cy = 6.8, -10.2
    cz = terrain_height(cx, cy)
    add_box("BP_CairnBase", (1.30, 1.10, 0.50), loc=(cx, cy, cz + 0.16), rot=(0.05, 0.08, -0.32), mat=m["concrete_raw"], col=col, bevel=0.04)
    add_box("BP_CairnMonolith", (0.84, 0.46, 2.55), loc=(cx, cy, cz + 1.52), rot=(0.06, 0.11, -0.32),
            mat=m["cairn"], col=col, bevel=0.03, planar_uv='Y')

    f_tops = []
    for i in range(18):
        fx = 4.2 + i * 3.8
        fy = -11.2 + i * 1.45
        fz = terrain_height(fx, fy)
        add_cyl(f"BP_FencePost_{i:02d}", 0.060, 0.052, 1.50, segs=6, loc=(fx, fy, fz + 0.68),
                rot=(0.13 * ((i % 2) * 2 - 1), -0.09, 0), mat=m["timber"], col=col)
        f_tops.append(Vector((fx, fy, fz + 1.24)))
    for i in range(len(f_tops) - 1):
        a, b = f_tops[i], f_tops[i + 1]
        add_cable(f"BP_FenceWireHi_{i:02d}", [a, a.lerp(b, 0.5) - Vector((0, 0, 0.30)), b],
                  radius=0.012, segs=4, steps=6, mat=m["iron_dark"], col=col)
        if i < 10:
            add_cable(f"BP_FenceWireLo_{i:02d}", [a - Vector((0, 0, 0.48)), a.lerp(b, 0.5) - Vector((0, 0, 0.80)), b - Vector((0, 0, 0.48))],
                      radius=0.012, segs=4, steps=6, mat=m["iron_dark"], col=col)

    # --- F. Near + Mid + Far Horizon Scale Anchors (True Parallax Depth!) ---
    sgx, sgy = -5.2, -7.2
    sgz = terrain_height(sgx, sgy)
    add_cyl("BP_SignPost", 0.044, 0.044, 2.20, segs=6, loc=(sgx, sgy, sgz + 0.98), rot=(0.14, 0.20, 0), mat=m["steel_rust"], col=col)
    add_box("BP_SignBoard", (0.96, 0.04, 0.54), loc=(sgx + 0.18, sgy - 0.12, sgz + 1.92),
            rot=(0.14, 0.24, 0.35), mat=m["cairn"], col=col, planar_uv='Y')

    wx, wy = 11.5, 6.2
    wz = terrain_height(wx, wy)
    add_torus_ring("BP_RelicWheel", major_r=0.78, minor_r=0.055, major_segs=14, minor_segs=6,
                   loc=(wx, wy, wz + 0.30), rot=(1.18, 0.35, 0.5), mat=m["steel_rust"], col=col)

    # Lonely wind-twisted dead trees at near-mid & far-mid distances
    build_dead_tree("BP_DeadTreeMidE", (18.5, 22.0, terrain_height(18.5, 22.0)), 1.05, col, m)
    build_dead_tree("BP_DeadTreeFarW", (-34.0, 48.0, terrain_height(-34.0, 48.0)), 1.35, col, m)

    # Distant 1950s rusted skeletal water tower (~88m NW) & collapsed concrete silo (~116m NE)
    build_distant_water_tower("BP_WaterTowerNW", -46.0, 88.0, col, m)
    build_distant_silo_ruin("BP_SiloRuinNE", 58.0, 114.0, col, m)


# ---------------------------------------------------------------------------
# 4. Surface Horrors: Exact Canon 37 Watchers + TWO Colossal Distant Horizon Unclean!
# ---------------------------------------------------------------------------

def build_watcher_figure(name, loc, yaw, scale, head_tilt, col, m):
    x, y, z = loc
    parent = bpy.data.objects.new(name + "_Root", None)
    parent.location = (x, y, z - 0.04)
    parent.rotation_euler = (0, 0, yaw)
    link_obj(parent, col)

    def att(obj):
        obj.parent = parent
        return obj

    ht = head_tilt
    rings = [
        ellipse_ring(0, 0, 0.00, 0.15 * scale, 0.10 * scale, segs=8),
        ellipse_ring(0, 0, 0.84 * scale, 0.15 * scale, 0.10 * scale, segs=8),
        ellipse_ring(0, 0, 1.04 * scale, 0.13 * scale, 0.095 * scale, segs=8),
        ellipse_ring(0, 0, 1.44 * scale, 0.22 * scale, 0.115 * scale, segs=8),
        ellipse_ring(0, 0, 1.54 * scale, 0.075 * scale, 0.070 * scale, segs=8),
        ellipse_ring(0, 0, 1.62 * scale, 0.068 * scale, 0.068 * scale, segs=8),
        ellipse_ring(ht * 0.045, 0, 1.76 * scale, 0.10 * scale, 0.112 * scale, segs=8),
        ellipse_ring(ht * 0.075, 0, 1.90 * scale, 0.082 * scale, 0.092 * scale, segs=8),
        ellipse_ring(ht * 0.085, 0, 1.97 * scale, 0.028 * scale, 0.028 * scale, segs=8),
    ]
    att(add_loft(name + "_Body", rings, mat=m["watcher"], col=col))

    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        arm_pts = [
            (Vector((sgn * 0.19 * scale, 0.0, 1.41 * scale)), 0.055 * scale, 0.052 * scale),
            (Vector((sgn * 0.25 * scale, -0.01, 1.12 * scale)), 0.044 * scale, 0.044 * scale),
            (Vector((sgn * 0.26 * scale, -0.02, 0.78 * scale)), 0.036 * scale, 0.036 * scale),
        ]
        att(add_limb_tube(f"{name}_Arm{side}", arm_pts, segs=6, mat=m["watcher"], col=col))


def build_colossal_unclean(name, ux, uy, scale_mul, yaw, col, m):
    """
    True canon six-story / ~50x human colossal faceless half-torso Unclean looming FAR out
    across receding misty plains (155m-225m away!).
    """
    uz = terrain_height(ux, uy) - 1.4 * scale_mul
    s = scale_mul

    parent = bpy.data.objects.new(name + "_Root", None)
    parent.location = (ux, uy, uz)
    parent.rotation_euler = (0, 0, yaw)
    link_obj(parent, col)

    def attach(obj):
        obj.parent = parent
        return obj

    torso_rings = [
        ellipse_ring(0.0, 0.5 * s, 0.0, 4.4 * s, 3.6 * s, segs=12),
        ellipse_ring(0.0, 0.0, 3.8 * s, 4.8 * s, 3.7 * s, segs=12),
        ellipse_ring(0.0, -0.9 * s, 8.2 * s, 6.0 * s, 4.2 * s, segs=12),
        ellipse_ring(0.0, -2.0 * s, 12.2 * s, 6.8 * s, 4.5 * s, segs=12),
        ellipse_ring(0.0, -2.8 * s, 14.4 * s, 5.2 * s, 3.6 * s, segs=12),
        ellipse_ring(0.0, -3.4 * s, 15.6 * s, 2.5 * s, 2.3 * s, segs=12),
    ]
    attach(add_loft(name + "_Torso", torso_rings, mat=m["unclean"], col=col, uv_scale=0.14 / s))

    attach(add_shoulder_ball(name + "_ShldL", (-5.6 * s, -2.1 * s, 11.8 * s), radius=2.95 * s, mat=m["unclean"], col=col, uv_scale=0.14 / s))
    attach(add_shoulder_ball(name + "_ShldR", (5.6 * s, -2.1 * s, 11.4 * s), radius=2.85 * s, mat=m["unclean"], col=col, uv_scale=0.14 / s))
    attach(add_shoulder_ball(name + "_Hunch", (0.0, -1.2 * s, 13.4 * s), radius=3.35 * s, mat=m["unclean"], col=col, uv_scale=0.14 / s))

    head_rings = [
        ellipse_ring(0.0, -3.4 * s, 14.8 * s, 2.2 * s, 2.2 * s, segs=10),
        ellipse_ring(0.15 * s, -4.4 * s, 16.8 * s, 2.65 * s, 2.95 * s, segs=10),
        ellipse_ring(0.25 * s, -4.8 * s, 19.2 * s, 2.25 * s, 2.50 * s, segs=10),
        ellipse_ring(0.20 * s, -4.5 * s, 20.8 * s, 1.05 * s, 1.15 * s, segs=10),
    ]
    attach(add_loft(name + "_Head", head_rings, mat=m["unclean"], col=col, uv_scale=0.18 / s))

    attach(add_limb_tube(name + "_ArmL", [
        ((-5.2 * s, -2.0 * s, 11.6 * s), 2.55 * s, 2.45 * s),
        ((-8.2 * s, -4.2 * s, 7.6 * s), 1.85 * s, 1.75 * s),
        ((-10.4 * s, -8.8 * s, 3.2 * s), 1.35 * s, 1.30 * s),
        ((-9.8 * s, -15.8 * s, 1.1 * s), 1.20 * s, 0.95 * s),
        ((-8.2 * s, -21.5 * s, 0.5 * s), 1.35 * s, 0.85 * s),
    ], segs=9, mat=m["unclean"], col=col, uv_scale=0.16 / s))

    attach(add_limb_tube(name + "_ArmR", [
        ((5.2 * s, -2.0 * s, 11.2 * s), 2.50 * s, 2.40 * s),
        ((8.4 * s, -3.5 * s, 6.8 * s), 1.85 * s, 1.75 * s),
        ((9.2 * s, -7.2 * s, 2.2 * s), 1.40 * s, 1.35 * s),
        ((7.2 * s, -12.4 * s, 0.7 * s), 1.45 * s, 0.95 * s),
    ], segs=9, mat=m["unclean"], col=col, uv_scale=0.16 / s))


def build_surface_horrors(col, m):
    # EXACT CANON 37 SILENT WATCHERS standing in a huge haunting arc behind & flanking the Entry Mirror!
    rng = random.Random(9337)
    watcher_positions = [
        # Near-mirror eerie cluster (clearly framed in Shot 2!)
        (-5.8, -39.5, 0.98,  0.35), (-4.6, -41.4, 1.06, -0.25), (-7.5, -38.6, 0.95,  0.15),
        (-9.0, -40.8, 1.04, -0.45), (-10.8, -38.2, 1.01, 0.20), (-6.6, -43.6, 1.08, -0.10),
        (-3.2, -43.8, 0.93,  0.40), (-12.5, -40.2, 1.04, 0.00), (-9.8, -44.2, 0.99,  0.30),
        (-14.6, -37.5, 1.02, -0.35), (-1.4, -45.5, 1.07, 0.12), (-8.2, -46.8, 0.96, -0.20),
        (2.2, -40.2, 1.02, -0.30), (4.0, -39.4, 0.96,  0.25), (6.0, -41.5, 1.06, -0.15),
        (7.8, -38.2, 0.95,  0.35), (9.6, -40.0, 1.01, -0.20), (3.4, -44.0, 1.04,  0.10),
    ]
    # Remaining 19 Watchers receding far out across the vast misty southern/flank ridges (total = 37!)
    for _ in range(19):
        ang = rng.uniform(math.pi * 1.08, math.pi * 1.92)
        dist = rng.uniform(14.0, 38.0)
        wx = MIRROR_X + math.cos(ang) * dist
        wy = MIRROR_Y + math.sin(ang) * dist
        sc = rng.uniform(0.94, 1.09)
        ht = rng.uniform(-0.42, 0.42)
        watcher_positions.append((wx, wy, sc, ht))

    for i, (wx, wy, sc, ht) in enumerate(watcher_positions):
        wz = terrain_height(wx, wy)
        yaw = math.atan2(-wy, -wx) - math.pi * 0.5
        build_watcher_figure(f"BP_Watcher_{i:02d}", (wx, wy, wz), yaw, sc, ht, col, m)

    # PRIMARY COLOSSAL UNCLEAN: pushed 190m deep off-axis right -> vast empty horizon center!
    build_colossal_unclean("BP_DistantUnclean_Main", 52.0, 190.0, scale_mul=2.05, yaw=-0.42, col=col, m=m)
    # SECOND PHANTOM HORIZON UNCLEAN: 255m away far northwest -> barely a ghost mountain in the mist!
    build_colossal_unclean("BP_DistantUnclean_Far", -112.0, 255.0, scale_mul=2.35, yaw=0.58, col=col, m=m)


# ---------------------------------------------------------------------------
# 5. Deeper Vertical Descent Shaft & Hand-Dug Dirt Tunnel (Z = 0 -> -11.4m)
# ---------------------------------------------------------------------------

def build_shaft_and_tunnel(col, col_cutaway, m):
    z0 = BUNKER_Z0
    z1 = BUNKER_Z1
    bm = bmesh.new()
    segs = 16
    z_levels = [0.22, -0.35, -1.35, -2.8, -4.4, -6.1, -7.8, -9.4, -10.4, z0]
    rng = random.Random(501)
    v_rings = []
    for idx_z, zl in enumerate(z_levels):
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            if idx_z == 0:
                rad = 3.25 + rng.uniform(-0.12, 0.14)
            elif idx_z == 1:
                rad = 2.45 + rng.uniform(-0.14, 0.16)
            else:
                rad = 1.94 + rng.uniform(-0.16, 0.20)
            if zl < z1 + 0.1 and math.sin(a) > 0.35:
                rad += 0.35
            ring.append(bm.verts.new(Vector((math.cos(a) * rad, math.sin(a) * rad, zl))))
        v_rings.append(ring)

    for i in range(len(v_rings) - 1):
        z_mid = 0.5 * (z_levels[i] + z_levels[i + 1])
        for s in range(segs):
            sn = (s + 1) % segs
            ang_mid = 2.0 * math.pi * (s + 0.5) / segs
            if z_mid < z1 - 0.05 and math.sin(ang_mid) > 0.58:
                continue
            bm.faces.new((v_rings[i][s], v_rings[i + 1][s], v_rings[i + 1][sn], v_rings[i][sn]))
    bm.faces.new(list(reversed(v_rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    create_mesh_obj("BP_EarthenShaftWall", bm, m["barren"], col, uv_scale=0.55)

    for idx, zc in enumerate([-1.1, -2.6, -4.2, -5.8, -7.4, -8.8]):
        add_torus_ring(f"BP_ShaftCribbing_{idx}", major_r=1.82, minor_r=0.11, major_segs=8, minor_segs=4,
                       loc=(0, 0, zc), rot=(0.04 * ((idx % 2) * 2 - 1), 0.03, idx * 0.22), mat=m["timber"], col=col)
    for i in range(16):
        ang = rng.uniform(0, 2.0 * math.pi)
        zr = rng.uniform(-8.0, -0.6)
        p0 = Vector((math.cos(ang) * 1.95, math.sin(ang) * 1.95, zr))
        p1 = Vector((math.cos(ang) * 1.38, math.sin(ang) * 1.38, zr - 0.18))
        p2 = Vector((math.cos(ang + 0.22) * 1.02, math.sin(ang + 0.22) * 1.02, zr - 0.48))
        add_limb_tube(f"BP_ShaftRoot_{i}", [(p0, 0.048, 0.048), (p1, 0.030, 0.030), (p2, 0.012, 0.012)],
                      segs=5, mat=m["timber"], col=col)

    for idx, zr in enumerate(np.linspace(-0.7, z0 + 0.7, 20)):
        add_box(f"BP_ShaftRung_{idx}", (0.14, 0.44, 0.038), loc=(1.68, 0.0, float(zr)), mat=m["iron_dark"], col=col)

    add_cable("BP_ShaftLampCord", [(-0.85, -1.65, 0.15), (-0.70, -0.55, -1.3), (-0.42, 0.28, -3.15)],
              radius=0.013, segs=5, steps=12, mat=m["iron_dark"], col=col)
    add_cyl("BP_ShaftLampBulb", 0.075, 0.062, 0.18, segs=8, loc=(-0.42, 0.28, -3.28), mat=m["lamp_warm"], col=col)
    add_torus_ring("BP_ShaftLampCage", major_r=0.11, minor_r=0.014, major_segs=8, minor_segs=4,
                   loc=(-0.42, 0.28, -3.28), mat=m["iron_dark"], col=col)

    # Hand-Dug Dirt Tunnel (Y = 1.6 to 4.4)
    add_box("BP_DirtTunnelFloor", (2.6, 3.0, 0.16), loc=(0.0, 2.9, z0 - 0.08), mat=m["barren"], col=col, uv_scale=0.5)
    add_box("BP_DirtTunnelWallW", (0.28, 3.0, 2.8), loc=(-1.32, 2.9, z0 + 1.35), rot=(0, 0.08, 0), mat=m["barren"], col=col, uv_scale=0.5)
    add_box("BP_DirtTunnelWallE", (0.28, 3.0, 2.8), loc=(1.32, 2.9, z0 + 1.35), rot=(0, -0.08, 0), mat=m["barren"], col=col, uv_scale=0.5)
    add_box("BP_DirtTunnelCeil", (2.8, 3.0, 0.25), loc=(0.0, 2.9, z1 - 0.12), mat=m["barren"], col=col_cutaway, uv_scale=0.5)
    for idx, yt in enumerate([2.1, 3.4]):
        add_box(f"BP_TunPostL_{idx}", (0.16, 0.16, 2.7), loc=(-1.12, yt, z0 + 1.35), rot=(0, 0.06, 0), mat=m["timber"], col=col)
        add_box(f"BP_TunPostR_{idx}", (0.16, 0.16, 2.7), loc=(1.12, yt, z0 + 1.35), rot=(0, -0.06, 0), mat=m["timber"], col=col)
        add_box(f"BP_TunBeam_{idx}", (2.45, 0.18, 0.18), loc=(0.0, yt, z1 - 0.25), mat=m["timber"], col=col)

    breach_chunks = [
        (-1.28, 4.25, z0 + 1.40, (0.65, 0.34, 2.8), (0.04, 0.08, 0.12)),
        (1.28, 4.25, z0 + 1.40, (0.65, 0.34, 2.8), (-0.04, -0.08, -0.10)),
        (0.0, 4.25, z1 - 0.28, (2.6, 0.38, 0.62), (0.05, 0.0, 0.04)),
        (-0.85, 4.55, z0 + 0.15, (0.52, 0.48, 0.28), (0.18, 0.24, 0.55)),
        (0.92, 4.75, z0 + 0.12, (0.44, 0.38, 0.22), (-0.14, 0.22, -0.4)),
    ]
    for i, (bx, by, bz, sz, rt) in enumerate(breach_chunks):
        add_box(f"BP_BreachChunk_{i}", sz, loc=(bx, by, bz), rot=rt, mat=m["concrete_raw"], col=col, bevel=0.04)
    rebar_spots = [
        ((-1.02, 4.25, z0 + 2.2), (-0.72, 4.35, z0 + 2.08)),
        ((-1.05, 4.25, z0 + 1.3), (-0.78, 4.18, z0 + 1.45)),
        ((1.02, 4.25, z0 + 2.0), (0.74, 4.38, z0 + 1.85)),
        ((0.35, 4.25, z0 + 2.48), (0.28, 4.32, z0 + 2.15)),
        ((-0.42, 4.25, z0 + 2.50), (-0.36, 4.18, z0 + 2.18)),
    ]
    for i, (p0, p1) in enumerate(rebar_spots):
        add_limb_tube(f"BP_Rebar_{i}", [(Vector(p0), 0.016, 0.016), (Vector(p1), 0.014, 0.014)],
                      segs=5, mat=m["steel_rust"], col=col)


# ---------------------------------------------------------------------------
# 6. Buried 1954 Holy Union Bunker Corridor (Elongated 26m Hall!)
# ---------------------------------------------------------------------------

def build_bunker_door_unit(name, door_num, x, y, z_floor, side, open_deg, col, m, chained=False, dented=False):
    add_box(f"{name}_FrameN", (0.26, 0.16, 2.38), loc=(x, y + 0.62, z_floor + 1.19), mat=m["concrete_raw"], col=col)
    add_box(f"{name}_FrameS", (0.26, 0.16, 2.38), loc=(x, y - 0.62, z_floor + 1.19), mat=m["concrete_raw"], col=col)
    add_box(f"{name}_FrameTop", (0.28, 1.40, 0.18), loc=(x, y, z_floor + 2.38), mat=m["concrete_raw"], col=col)

    hinge = Vector((x, y - 0.54, z_floor + 1.14))
    ang = math.radians(open_deg) * (-side)
    rot_m = Matrix.Rotation(ang, 4, 'Z')
    d_center = hinge + (rot_m @ Vector((0.0, 0.54, 0.0)))
    tilt = 0.04 if dented else 0.0
    add_box(f"{name}_Slab", (0.09, 1.06, 2.24), loc=d_center, rot=(tilt, 0.0, ang),
            mat=m[f"door_{door_num}"], col=col, planar_uv='X', bevel=0.012)
    h_loc = hinge + (rot_m @ Vector((-side * 0.08, 0.92, -0.08)))
    add_box(f"{name}_Handle", (0.08, 0.18, 0.045), loc=h_loc, rot=(0, 0, ang), mat=m["iron_dark"], col=col)

    if chained:
        add_cable(f"{name}_Chain", [
            (x - side * 0.10, y - 0.58, z_floor + 1.25),
            (x - side * 0.13, y, z_floor + 0.96),
            (x - side * 0.10, y + 0.58, z_floor + 1.22),
        ], radius=0.024, segs=5, steps=12, mat=m["steel_rust"], col=col)
        add_box(f"{name}_Padlock", (0.06, 0.10, 0.13), loc=(x - side * 0.13, y + 0.34, z_floor + 1.05),
                mat=m["brass"], col=col, bevel=0.01)


def build_bunker(col, col_cutaway, m):
    z0 = BUNKER_Z0
    z1 = BUNKER_Z1
    y_start = 4.20
    y_end = 30.20  # Longer 26m ominous receding corridor!
    cor_len = y_end - y_start
    y_mid = 0.5 * (y_start + y_end)

    add_box("BP_CorridorFloor", (3.50, cor_len + 0.4, 0.20), loc=(0.0, y_mid, z0 - 0.10),
            mat=m["bunker_floor"], col=col, uv_scale=0.38)
    add_box("BP_CorridorCeiling", (3.80, cor_len + 0.6, 0.26), loc=(0.0, y_mid, z1 + 0.13),
            mat=m["bunker_ceil"], col=col_cutaway, uv_scale=0.35)

    for i, (px, py, sx, sy) in enumerate([
        (0.28, 9.6, 1.45, 1.85),
        (-0.34, 16.5, 1.35, 2.1),
        (0.16, 24.8, 1.50, 1.9),
    ]):
        add_box(f"BP_FloorDamp_{i}", (sx, sy, 0.005), loc=(px, py, z0 + 0.006),
                mat=m["damp_stain"], col=col, planar_uv='Z')

    for i, yd in enumerate([7.2, 14.8, 23.2]):
        add_box(f"BP_DrainFrame_{i}", (0.58, 0.58, 0.025), loc=(0.0, yd, z0 + 0.012), mat=m["iron_dark"], col=col)
        for s in range(-2, 3):
            add_box(f"BP_DrainBar_{i}_{s}", (0.50, 0.035, 0.032), loc=(0.0, yd + s * 0.095, z0 + 0.018),
                    mat=m["steel_rust"], col=col)

    # Doors at Y = 8.4, 16.2, 23.8 (wider oppressive spacing!)
    wall_segments = [
        (y_start, 7.80),
        (9.00, 15.60),
        (16.80, 23.20),
        (24.40, y_end),
    ]
    for side_name, wx in [("West", -1.68), ("East", 1.68)]:
        for i, (ya, yb) in enumerate(wall_segments):
            seg_l = yb - ya
            add_box(f"BP_CorWall_{side_name}_{i}", (0.22, seg_l, 2.95),
                    loc=(wx, 0.5 * (ya + yb), z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)
        for d_idx, yd in enumerate([8.4, 16.2, 23.8]):
            add_box(f"BP_DoorHeader_{side_name}_{d_idx}", (0.22, 1.24, 0.54),
                    loc=(wx, yd, z0 + 2.66), mat=m["bunker_wall"], col=col, uv_scale=0.34)

    for idx, yr in enumerate([5.8, 10.8, 13.4, 18.4, 21.0, 26.2, 28.6]):
        add_box(f"BP_RibL_{idx}", (0.24, 0.30, 2.90), loc=(-1.48, yr, z0 + 1.45), mat=m["concrete_raw"], col=col, bevel=0.02)
        add_box(f"BP_RibR_{idx}", (0.24, 0.30, 2.90), loc=(1.48, yr, z0 + 1.45), mat=m["concrete_raw"], col=col, bevel=0.02)
        add_box(f"BP_RibTop_{idx}", (3.20, 0.30, 0.24), loc=(0.0, yr, z1 - 0.12), mat=m["concrete_raw"], col=col_cutaway, bevel=0.02)

    add_cyl("BP_PipeL1", 0.065, 0.065, cor_len, segs=8, loc=(-1.32, y_mid, z1 - 0.30), rot=(math.pi / 2, 0, 0), mat=m["steel_rust"], col=col)
    add_cyl("BP_PipeL2", 0.042, 0.042, cor_len, segs=6, loc=(-1.34, y_mid, z1 - 0.48), rot=(math.pi / 2, 0, 0), mat=m["iron_dark"], col=col)
    add_cyl("BP_PipeR1", 0.055, 0.055, cor_len, segs=8, loc=(1.32, y_mid, z1 - 0.34), rot=(math.pi / 2, 0, 0), mat=m["steel_rust"], col=col)
    add_cable("BP_CorSagWire1", [(-1.32, 11.2, z1 - 0.30), (-1.10, 14.5, z1 - 0.92), (-1.32, 17.8, z1 - 0.32)],
              radius=0.014, segs=5, steps=12, mat=m["iron_dark"], col=col)
    add_cable("BP_CorSagWire2", [(1.30, 20.0, z1 - 0.34), (1.05, 23.0, z1 - 0.85), (1.30, 26.0, z1 - 0.34)],
              radius=0.014, segs=5, steps=12, mat=m["iron_dark"], col=col)

    lamp_ys = [(6.6, "cold"), (12.4, "dead"), (18.2, "dead"), (22.6, "warm"), (27.6, "cold")]
    for i, (yl, kind) in enumerate(lamp_ys):
        lmat = m["lamp_cold"] if kind == "cold" else (m["lamp_warm"] if kind == "warm" else m["lamp_dead"])
        add_box(f"BP_LampBase_{i}", (0.36, 0.58, 0.08), loc=(0.0, yl, z1 - 0.05), mat=m["iron_dark"], col=col_cutaway)
        add_box(f"BP_LampGlow_{i}", (0.22, 0.42, 0.09), loc=(0.0, yl, z1 - 0.11), mat=lmat, col=col_cutaway)
        for ox in (-0.11, 0.0, 0.11):
            add_box(f"BP_LampCage_{i}_{ox:.2f}", (0.018, 0.46, 0.022), loc=(ox, yl, z1 - 0.16), mat=m["iron_dark"], col=col_cutaway)
        if yl == 18.2:
            add_box("BP_DeadLampTilted", (0.24, 0.44, 0.09), loc=(0.14, yl, z1 - 0.38), rot=(0.48, 0.40, 0.22), mat=m["iron_dark"], col=col)

    build_bunker_door_unit("BP_Door1", 1, -1.62, 8.4, z0, side=-1, open_deg=62, col=col, m=m)
    build_bunker_door_unit("BP_Door2", 2,  1.62, 8.4, z0, side=+1, open_deg=80, col=col, m=m)
    build_bunker_door_unit("BP_Door3", 3, -1.62, 16.2, z0, side=-1, open_deg=0, col=col, m=m, chained=True)
    build_bunker_door_unit("BP_Door4", 4,  1.62, 16.2, z0, side=+1, open_deg=0, col=col, m=m, dented=True)
    build_bunker_door_unit("BP_Door5", 5, -1.62, 23.8, z0, side=-1, open_deg=16, col=col, m=m)
    build_bunker_door_unit("BP_Door6", 6,  1.62, 23.8, z0, side=+1, open_deg=0, col=col, m=m)

    for name, cx, cy in [("Closet3", -2.5, 16.2), ("Closet4", 2.5, 16.2), ("Closet5", -2.5, 23.8), ("Closet6", 2.5, 23.8)]:
        add_box(f"BP_{name}_Back", (0.2, 2.2, 3.0), loc=(cx + (-0.8 if cx < 0 else 0.8), cy, z0 + 1.5), mat=m["void_black"], col=col)
        add_box(f"BP_{name}_N", (1.8, 0.2, 3.0), loc=(cx, cy + 1.0, z0 + 1.5), mat=m["void_black"], col=col)
        add_box(f"BP_{name}_S", (1.8, 0.2, 3.0), loc=(cx, cy - 1.0, z0 + 1.5), mat=m["void_black"], col=col)
        add_box(f"BP_{name}_Floor", (1.8, 2.2, 0.2), loc=(cx, cy, z0 - 0.1), mat=m["void_black"], col=col)
        add_box(f"BP_{name}_Ceil", (1.8, 2.2, 0.2), loc=(cx, cy, z1 + 0.1), mat=m["void_black"], col=col_cutaway)

    add_box("BP_Door5Tape", (0.02, 1.18, 0.08), loc=(-1.55, 23.8, z0 + 1.48), rot=(0.14, 0, 0), mat=m["hazard"], col=col)

    # --- ROOM 1 (WEST, Y = 6.0..10.8): CONTAMINATED MELTED-PLASTIC ROOM ---
    r1_cx, r1_cy = -3.75, 8.40
    add_box("BP_Room1Floor", (4.2, 4.8, 0.20), loc=(r1_cx, r1_cy, z0 - 0.10), mat=m["bunker_floor"], col=col, uv_scale=0.38)
    add_box("BP_Room1Ceil", (4.4, 5.0, 0.24), loc=(r1_cx, r1_cy, z1 + 0.12), mat=m["bunker_ceil"], col=col_cutaway)
    add_box("BP_Room1WallW", (0.24, 4.8, 2.95), loc=(-5.85, r1_cy, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)
    add_box("BP_Room1WallN", (4.2, 0.24, 2.95), loc=(r1_cx, 10.80, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)
    add_box("BP_Room1WallS", (4.2, 0.24, 2.95), loc=(r1_cx, 6.00, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)

    add_box("BP_R1_VentFrame", (1.10, 1.10, 0.16), loc=(-4.65, 8.75, z1 - 0.08), mat=m["iron_dark"], col=col_cutaway)
    add_box("BP_R1_VentCoverHanging", (0.95, 0.05, 0.95), loc=(-4.15, 8.75, z1 - 0.45), rot=(0.25, 0.65, 0.15), mat=m["steel_rust"], col=col)
    add_box("BP_R1_OverturnedCot", (0.95, 1.95, 0.10), loc=(-4.25, 9.35, z0 + 0.52), rot=(0.08, 1.12, 0.35), mat=m["iron_dark"], col=col)
    add_box("BP_R1_FallenLocker", (0.58, 0.60, 1.85), loc=(-4.85, 6.95, z0 + 0.34), rot=(1.35, 0.18, 0.55), mat=m["steel_rust"], col=col)
    add_box("BP_R1_ToppledCrate", (0.62, 0.62, 0.52), loc=(-3.25, 6.75, z0 + 0.26), rot=(0.24, 0.18, 0.62), mat=m["wood_crate"], col=col)

    # TRUE GRAVITY-DRIVEN VISCOUS LIQUID SLUDGE (ZERO pillow blobs, ZERO evenly-spaced tubes!)
    # 1. ASYMMETRIC MIRROR-SLICK LIQUID FLOOR PUDDLE (exposing dry matte concrete tiles along edges so wet-vs-dry contrast pops!)
    bm_pool = bmesh.new()
    px_n, py_n = 64, 64
    x_min, x_max = -5.75, -0.45
    y_min, y_max = 6.20, 10.60
    p_verts = [[None] * (px_n + 1) for _ in range(py_n + 1)]
    for iy in range(py_n + 1):
        py = y_min + (y_max - y_min) * (iy / py_n)
        for ix in range(px_n + 1):
            px = x_min + (x_max - x_min) * (ix / px_n)
            # Irregular flowing liquid spill lobes (leaves dry concrete tiles visible in foreground-right & south!)
            d_main = math.hypot((px + 4.45) * 0.78, (py - 8.75) * 0.88)
            d_lobe = math.hypot((px + 3.15) * 1.05, (py - 8.05) * 1.25)
            d_tongue = math.hypot((px + 1.65) * 0.95, (py - 8.38) * 2.15)
            d_seep = math.hypot((px + 2.65) * 1.45, (py - 9.45) * 1.35)
            wob = 0.18 * math.sin(px * 3.1 + py * 2.4) + 0.11 * math.cos(px * 5.2 - py * 3.7)
            field = max(
                math.exp(-(d_main ** 2) / 1.55),
                0.76 * math.exp(-(d_lobe ** 2) / 0.92),
                0.68 * math.exp(-(d_tongue ** 2) / 0.65),
                0.62 * math.exp(-(d_seep ** 2) / 0.55),
            ) + wob * 0.12
            if field > 0.34:
                # Crisp curved surface-tension meniscus edge + flat glossy syrup center + concentric drip ripples!
                edge_t = min(1.0, (field - 0.34) / 0.08)
                meniscus = 0.018 * (1.0 - (1.0 - edge_t) ** 2.6)
                pour_cone = 0.036 * math.exp(-((px + 4.55) ** 2 + (py - 8.70) ** 2) / 0.28)
                rip = 0.004 * math.sin(math.hypot(px + 4.55, py - 8.70) * 18.0) * math.exp(-d_main * 1.1)
                hz = z0 + 0.003 + meniscus + pour_cone + rip
            else:
                hz = z0 - 0.025
            p_verts[iy][ix] = bm_pool.verts.new(Vector((px, py, hz)))
    for iy in range(py_n):
        for ix in range(px_n):
            quad = (p_verts[iy][ix], p_verts[iy][ix + 1], p_verts[iy + 1][ix + 1], p_verts[iy + 1][ix])
            if any(v.co.z > z0 for v in quad):
                bm_pool.faces.new(quad)
    unused_p = [v for v in bm_pool.verts if not v.link_faces]
    if unused_p:
        bmesh.ops.delete(bm_pool, geom=unused_p, context='VERTS')
    bmesh.ops.recalc_face_normals(bm_pool, faces=bm_pool.faces)
    create_mesh_obj("BP_Room1SludgePool", bm_pool, m["sludge"], col, uv_scale=0.65, smooth=True)

    # 2. ORGANIC NARROW WET WALL RIVULETS RUNNING DOWN WEST CONCRETE WALL (zero square sheet edges!)
    wall_rivulets = [
        # (y_center, z_bottom, width_top, width_mid, sway)
        (8.75, z0 + 0.02, 0.26, 0.11,  0.06),
        (8.18, z0 + 0.02, 0.18, 0.08, -0.05),
        (9.35, z0 + 0.02, 0.20, 0.08,  0.04),
        (7.65, z0 + 0.95, 0.13, 0.05, -0.03),  # Mid-wall stopped drip with rounded drop tip!
        (9.85, z0 + 1.25, 0.12, 0.04,  0.03),
    ]
    for i, (wy, zb, wt, wm, sw) in enumerate(wall_rivulets):
        h_s = (z1 - 0.04) - zb
        pts = [
            (Vector((-5.74, wy, z1 - 0.03)), 0.035, wt),
            (Vector((-5.73, wy + sw * 0.4, zb + h_s * 0.72)), 0.028, wm * 1.15),
            (Vector((-5.73, wy - sw * 0.5, zb + h_s * 0.40)), 0.022, wm * 0.82),
            (Vector((-5.73, wy + sw * 0.2, zb + h_s * 0.14)), 0.026, wm * 1.05),
            (Vector((-5.73, wy, zb)), 0.020 if zb > z0 + 0.2 else 0.055, wm * 0.65 if zb > z0 + 0.2 else wt * 1.25),
        ]
        add_limb_tube(f"BP_Room1WallStream_{i}", pts, segs=10, mat=m["sludge"], col=col, smooth=True)

    # 3. SINGLE CONTINUOUS CONFORMAL LIQUID SPILL RUNNING DOWN THE TILTED FACE OF THE OVERTURNED COT!
    # Built directly in BP_R1_OverturnedCot's exact local coordinate space so it clings 100% flush to the rusted steel plate
    # like poured molasses/melted resin running downhill toward the floor — ZERO floating tubes or pillows!
    cot_loc = Vector((-4.25, 9.35, z0 + 0.52))
    cot_rot = Euler((0.08, 1.12, 0.35), 'XYZ')
    cot_mat = Matrix.Translation(cot_loc) @ cot_rot.to_matrix().to_4x4()
    # Local cot box is (-0.475..+0.475) in X (downhill slope along +X!), (-0.975..+0.975) in Y, top face at local Z = +0.05!
    bm_cot_melt = bmesh.new()
    cu_n, cv_n = 32, 42
    c_verts = [[None] * (cu_n + 1) for _ in range(cv_n + 1)]
    for iv in range(cv_n + 1):
        ly = -0.94 + 1.88 * (iv / cv_n)  # Along cot length
        for iu in range(cu_n + 1):
            lx = -0.46 + 0.92 * (iu / cu_n)  # Downhill across tilted face (-0.46 = top edge, +0.46 = bottom edge near floor!)
            # Organic splashed spill near upper-center (lx ~ -0.35, ly ~ -0.15) with 3 uneven downhill rivulet tongues!
            u_norm = (lx + 0.46) / 0.92  # 0 at top edge, 1 at bottom edge
            d_splash = math.hypot((lx + 0.26) * 1.4, (ly + 0.18) * 1.35)
            # Three organic irregular gravity-pulled tongues streaming downhill along +X!
            r1 = math.exp(-((ly + 0.38 + 0.08 * math.sin(lx * 5.0)) ** 2) / 0.055) * (0.95 - 0.15 * u_norm)
            r2 = math.exp(-((ly - 0.05 + 0.06 * math.cos(lx * 4.5)) ** 2) / 0.032) * (0.92 - 0.35 * max(0.0, u_norm - 0.35))
            r3 = math.exp(-((ly - 0.44 + 0.07 * math.sin(lx * 6.0)) ** 2) / 0.025) * (0.85 - 0.65 * max(0.0, u_norm - 0.20))
            wob_c = 0.10 * math.sin(lx * 8.0 + ly * 7.0)
            f_cot = max(math.exp(-(d_splash ** 2) / 0.28), r1 * 0.86, r2 * 0.80, r3 * 0.72) + wob_c * 0.08
            if f_cot > 0.36:
                et = min(1.0, (f_cot - 0.36) / 0.14)
                # Thin liquid film (0.004m..0.024m) with rounded bead tips hugging the metal surface!
                lz = 0.050 + 0.022 * (1.0 - (1.0 - et) ** 2.4)
            else:
                lz = 0.034  # Tucked cleanly inside the steel cot slab where dry!
            wpos = cot_mat @ Vector((lx, ly, lz))
            # Clamp bottom softly onto floor level so bottom rivulet merges right into the floor flood!
            if wpos.z < z0 + 0.008:
                wpos.z = z0 + 0.008
            c_verts[iv][iu] = bm_cot_melt.verts.new(wpos)
    for iv in range(cv_n):
        for iu in range(cu_n):
            q = (c_verts[iv][iu], c_verts[iv][iu + 1], c_verts[iv + 1][iu + 1], c_verts[iv + 1][iu])
            # Only keep quads that emerge above the cot face!
            if any((cot_mat.inverted() @ v.co).z > 0.049 for v in q):
                bm_cot_melt.faces.new(q)
    unused_c = [v for v in bm_cot_melt.verts if not v.link_faces]
    if unused_c:
        bmesh.ops.delete(bm_cot_melt, geom=unused_c, context='VERTS')
    bmesh.ops.recalc_face_normals(bm_cot_melt, faces=bm_cot_melt.faces)
    create_mesh_obj("BP_Room1CotMeltSheet", bm_cot_melt, m["sludge"], col, uv_scale=0.8, smooth=True)

    # 4. ASYMMETRIC ORGANIC POURING LIQUID COLUMNS FROM RUPTURED CEILING VENT (3 natural pours + 2 delicate droplets!)
    # One primary thick pour hitting the splash zone on the overturned cot, one hitting the floor pool behind it!
    pour_specs = [
        # (x, y, z_hit, base_rad, sway_x, sway_y)
        (-4.56, 8.78, z0 + 0.02, 0.105,  0.02, -0.02),  # Thick main pour into floor puddle behind cot
        (-4.38, 9.08, z0 + 0.72, 0.072, -0.02,  0.03),  # Pour landing directly onto the cot's upper splash zone!
        (-4.88, 8.46, z0 + 0.02, 0.056, -0.03, -0.01),  # Thinner secondary back stream
    ]
    for i, (tx, ty, z_hit, br, sx, sy) in enumerate(pour_specs):
        h_span = (z1 - 0.05) - z_hit
        pts = [
            (Vector((tx, ty, z1 - 0.04)), br * 1.55, br * 1.55),
            (Vector((tx + sx * 0.3, ty + sy * 0.3, z1 - 0.32)), br * 0.62, br * 0.62),
            (Vector((tx + sx, ty + sy, z_hit + h_span * 0.58)), br * 0.24, br * 0.24),
            (Vector((tx - sx * 0.3, ty - sy * 0.2, z_hit + h_span * 0.30)), br * 0.30, br * 0.30),
            (Vector((tx, ty, z_hit + 0.16)), br * 0.26, br * 0.26),
            (Vector((tx, ty, z_hit)), br * 1.65, br * 1.65),
        ]
        add_limb_tube(f"BP_SludgePour_{i}", pts, segs=12, mat=m["sludge"], col=col, smooth=True)

    # Two delicate gravity-stretched hanging droplets suspended from the broken ceiling vent edge
    for i, (tx, ty, length, br) in enumerate([(-4.18, 8.62, 0.88, 0.044), (-4.68, 8.38, 0.62, 0.038)]):
        dz = z1 - length
        pts = [
            (Vector((tx, ty, z1 - 0.04)), br * 1.35, br * 1.35),
            (Vector((tx, ty, z1 - 0.28)), br * 0.45, br * 0.45),
            (Vector((tx, ty, dz + 0.16)), br * 0.15, br * 0.15),
            (Vector((tx, ty, dz + 0.04)), br * 0.56, br * 0.56),
            (Vector((tx, ty, dz - 0.01)), br * 0.08, br * 0.08),
        ]
        add_limb_tube(f"BP_SludgeDrop_{i}", pts, segs=10, mat=m["sludge"], col=col, smooth=True)

    add_box("BP_CorridorSludgeStain", (2.15, 2.25, 0.01), loc=(-1.05, 8.50, z0 + 0.010),
            mat=m["sludge_decal"], col=col, planar_uv='Z')

    # --- ROOM 2 (EAST, Y = 6.0..10.8): SURVIVOR'S SHELTER ---
    r2_cx, r2_cy = 3.75, 8.40
    add_box("BP_Room2Floor", (4.2, 4.8, 0.20), loc=(r2_cx, r2_cy, z0 - 0.10), mat=m["bunker_floor"], col=col, uv_scale=0.38)
    add_box("BP_Room2Ceil", (4.4, 5.0, 0.24), loc=(r2_cx, r2_cy, z1 + 0.12), mat=m["bunker_ceil"], col=col_cutaway)
    add_box("BP_Room2WallE", (0.24, 4.8, 2.95), loc=(5.85, r2_cy, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)
    add_box("BP_Room2WallN", (4.2, 0.24, 2.95), loc=(r2_cx, 10.80, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)
    add_box("BP_Room2WallS", (4.2, 0.24, 2.95), loc=(r2_cx, 6.00, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)

    cot_x, cot_y = 4.95, 9.45
    add_box("BP_CotFrame", (1.02, 2.02, 0.09), loc=(cot_x, cot_y, z0 + 0.44), mat=m["iron_dark"], col=col)
    for lx in (-0.46, 0.46):
        for ly in (-0.95, 0.95):
            add_cyl(f"BP_CotLeg_{lx:.1f}_{ly:.1f}", 0.025, 0.025, 0.44, segs=6,
                    loc=(cot_x + lx, cot_y + ly, z0 + 0.22), mat=m["iron_dark"], col=col)
    add_box("BP_CotHeadboard", (1.02, 0.06, 0.65), loc=(cot_x, cot_y + 0.99, z0 + 0.68), mat=m["iron_dark"], col=col)
    add_box("BP_CotMattress", (0.94, 1.92, 0.16), loc=(cot_x, cot_y, z0 + 0.56), mat=m["pillow"], col=col, bevel=0.04)
    add_box("BP_CotBlanket", (0.98, 1.32, 0.12), loc=(cot_x - 0.02, cot_y - 0.26, z0 + 0.66), rot=(0.04, -0.05, 0.06),
            mat=m["blanket"], col=col, bevel=0.04)
    add_box("BP_CotBlanketDrape", (0.14, 1.15, 0.42), loc=(cot_x - 0.52, cot_y - 0.25, z0 + 0.46), rot=(0, 0.16, 0.04),
            mat=m["blanket"], col=col, bevel=0.02)
    add_box("BP_CotPillow", (0.58, 0.36, 0.13), loc=(cot_x + 0.04, cot_y + 0.66, z0 + 0.69), rot=(0.12, 0.05, -0.14),
            mat=m["pillow"], col=col, bevel=0.04)

    tx, ty = 3.55, 10.05
    add_box("BP_DeskTop", (1.46, 0.80, 0.06), loc=(tx, ty, z0 + 0.78), mat=m["wood_crate"], col=col, bevel=0.01)
    add_box("BP_DeskCrateL", (0.52, 0.68, 0.75), loc=(tx - 0.44, ty, z0 + 0.375), mat=m["wood_crate"], col=col)
    add_box("BP_DeskCrateR", (0.48, 0.68, 0.75), loc=(tx + 0.46, ty, z0 + 0.375), mat=m["steel_rust"], col=col)
    add_box("BP_ChairSeat", (0.44, 0.44, 0.05), loc=(tx - 0.10, ty - 0.74, z0 + 0.46), rot=(0, 0, 0.32), mat=m["steel_rust"], col=col)
    add_box("BP_ChairBack", (0.44, 0.05, 0.46), loc=(tx - 0.17, ty - 0.94, z0 + 0.70), rot=(0.10, 0, 0.32), mat=m["steel_rust"], col=col)
    add_box("BP_ChairJacket", (0.48, 0.11, 0.38), loc=(tx - 0.18, ty - 0.96, z0 + 0.72), rot=(0.12, 0.04, 0.32),
            mat=m["jacket"], col=col, bevel=0.03)
    for lx in (-0.18, 0.18):
        for ly in (-0.18, 0.18):
            add_cyl(f"BP_ChLeg_{lx:.1f}_{ly:.1f}", 0.018, 0.018, 0.46, segs=5,
                    loc=(tx - 0.10 + lx, ty - 0.74 + ly, z0 + 0.23), mat=m["iron_dark"], col=col)

    add_cyl("BP_DeskLampBase", 0.11, 0.12, 0.04, segs=10, loc=(tx - 0.52, ty + 0.14, z0 + 0.83), mat=m["iron_dark"], col=col)
    add_limb_tube("BP_DeskLampNeck", [
        (Vector((tx - 0.52, ty + 0.14, z0 + 0.85)), 0.015, 0.015),
        (Vector((tx - 0.54, ty + 0.18, z0 + 1.24)), 0.014, 0.014),
        (Vector((tx - 0.38, ty + 0.04, z0 + 1.32)), 0.014, 0.014),
    ], segs=6, mat=m["brass"], col=col)
    add_cyl("BP_DeskLampShade", 0.11, 0.045, 0.14, segs=10, loc=(tx - 0.34, ty, z0 + 1.26), rot=(0.45, 0.52, 0.3), mat=m["steel_rust"], col=col)
    add_cyl("BP_DeskLampBulb", 0.045, 0.045, 0.05, segs=8, loc=(tx - 0.32, ty - 0.02, z0 + 1.21), mat=m["lamp_warm"], col=col)
    add_box("BP_TableRadio", (0.30, 0.16, 0.20), loc=(tx - 0.28, ty + 0.24, z0 + 0.91), rot=(0, 0, -0.15),
            mat=m["radio"], col=col, planar_uv='Y', bevel=0.015)

    add_box("BP_CerealBox1", (0.20, 0.08, 0.31), loc=(tx + 0.34, ty + 0.16, z0 + 0.965), rot=(0, 0, -0.22),
            mat=m["cereal_red"], col=col, planar_uv='Y')
    add_box("BP_CerealBox2", (0.20, 0.08, 0.30), loc=(tx + 0.54, ty - 0.02, z0 + 0.96), rot=(0, 0, 0.42),
            mat=m["cereal_blue"], col=col, planar_uv='Y')
    add_box("BP_CerealBoxFloor", (0.20, 0.08, 0.30), loc=(tx + 0.88, ty - 0.42, z0 + 0.04), rot=(math.pi / 2, 0.0, 0.72),
            mat=m["cereal_red"], col=col, planar_uv='Y')
    for idx, (bx, by, bz, rot_b) in enumerate([
        (tx + 0.08, ty + 0.14, z0 + 0.90, (0, 0, 0)),
        (tx + 0.20, ty - 0.10, z0 + 0.90, (0, 0, 0.4)),
        (tx + 0.75, ty - 0.65, z0 + 0.052, (math.pi / 2, 0.0, 1.1)),
        (4.15, 7.35, z0 + 0.052, (math.pi / 2, 0.0, -0.4)),
    ]):
        add_cyl(f"BP_BottleBody_{idx}", 0.044, 0.044, 0.18, segs=8, loc=(bx, by, bz), rot=rot_b, mat=m["bottle"], col=col)
        if rot_b[0] == 0:
            add_cyl(f"BP_BottleNeck_{idx}", 0.018, 0.024, 0.06, segs=8, loc=(bx, by, bz + 0.12), mat=m["bottle"], col=col)

    add_box("BP_BoundBook", (0.22, 0.29, 0.045), loc=(tx - 0.06, ty - 0.06, z0 + 0.835), rot=(0, 0, 0.18), mat=m["book"], col=col)
    add_box("BP_ClippedPaper1", (0.24, 0.18, 0.008), loc=(tx - 0.30, ty - 0.18, z0 + 0.816), rot=(0, 0, -0.22), mat=m["pillow"], col=col)
    add_box("BP_FloorNewspaper", (0.34, 0.26, 0.008), loc=(3.85, 8.45, z0 + 0.008), rot=(0, 0, 0.55), mat=m["pillow"], col=col)
    add_box("BP_NewsBoardFrame", (1.48, 0.07, 1.08), loc=(tx + 0.08, 10.64, z0 + 1.72), mat=m["wood_crate"], col=col)
    add_box("BP_NewsBoardFace", (1.36, 0.03, 0.96), loc=(tx + 0.08, 10.60, z0 + 1.72),
            mat=m["news_board"], col=col, planar_uv='Y')
    add_box("BP_R2_Crate1", (0.72, 0.62, 0.54), loc=(4.85, 6.65, z0 + 0.27), rot=(0, 0, 0.15), mat=m["wood_crate"], col=col)
    add_box("BP_R2_Crate2", (0.58, 0.52, 0.44), loc=(4.82, 6.68, z0 + 0.76), rot=(0, 0, -0.25), mat=m["wood_crate"], col=col)

    # Dropped previous-expedition gear
    add_box("BP_DroppedCase", (0.48, 0.34, 0.22), loc=(-0.58, 13.45, z0 + 0.11), rot=(0, 0, 0.42),
            mat=m["dclass_case"], col=col, bevel=0.015)
    add_box("BP_DroppedClipboard", (0.24, 0.32, 0.015), loc=(0.35, 14.65, z0 + 0.012), rot=(0, 0, -0.58),
            mat=m["pillow"], col=col)
    add_box("BP_DroppedLantern", (0.14, 0.22, 0.15), loc=(-0.22, 13.95, z0 + 0.075), rot=(0.12, 0.0, -0.18),
            mat=m["steel_rust"], col=col, bevel=0.01)
    add_cyl("BP_DroppedLanternLens", 0.06, 0.06, 0.02, segs=10, loc=(-0.18, 14.06, z0 + 0.08),
            rot=(math.pi / 2, 0, -0.18), mat=m["lamp_warm"], col=col)

    # --- THE SEVENTH DOOR (FAR NORTH END, Y = 30.20) ---
    add_box("BP_EndWallL", (1.15, 0.26, 2.95), loc=(-1.18, y_end, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)
    add_box("BP_EndWallR", (1.15, 0.26, 2.95), loc=(1.18, y_end, z0 + 1.475), mat=m["bunker_wall"], col=col, uv_scale=0.34)
    add_box("BP_EndWallTop", (1.30, 0.26, 0.56), loc=(0.0, y_end, z0 + 2.66), mat=m["bunker_wall"], col=col, uv_scale=0.34)
    add_box("BP_D7FrameL", (0.16, 0.30, 2.38), loc=(-0.62, y_end, z0 + 1.19), mat=m["concrete_raw"], col=col)
    add_box("BP_D7FrameR", (0.16, 0.30, 2.38), loc=(0.62, y_end, z0 + 1.19), mat=m["concrete_raw"], col=col)
    add_box("BP_D7FrameTop", (1.42, 0.32, 0.18), loc=(0.0, y_end, z0 + 2.38), mat=m["concrete_raw"], col=col)

    d7_hinge = Vector((-0.54, y_end, z0 + 1.14))
    d7_ang = math.radians(20.0)
    d7_rot = Matrix.Rotation(d7_ang, 4, 'Z')
    d7_center = d7_hinge + (d7_rot @ Vector((0.54, 0.0, 0.0)))
    add_box("BP_Door7_Slab", (1.06, 0.09, 2.24), loc=d7_center, rot=(0, 0, d7_ang),
            mat=m["door_7"], col=col, planar_uv='Y', bevel=0.012)

    add_box("BP_Void7Back", (3.2, 0.2, 3.1), loc=(0.0, y_end + 3.2, z0 + 1.5), mat=m["void_black"], col=col)
    add_box("BP_Void7L", (0.2, 3.4, 3.1), loc=(-1.6, y_end + 1.6, z0 + 1.5), mat=m["void_black"], col=col)
    add_box("BP_Void7R", (0.2, 3.4, 3.1), loc=(1.6, y_end + 1.6, z0 + 1.5), mat=m["void_black"], col=col)
    add_box("BP_Void7Floor", (3.2, 3.4, 0.2), loc=(0.0, y_end + 1.6, z0 - 0.1), mat=m["void_black"], col=col)
    add_box("BP_Void7Ceil", (3.2, 3.4, 0.2), loc=(0.0, y_end + 1.6, z1 + 0.1), mat=m["void_black"], col=col_cutaway)

    edge_x = -0.54 + 1.06 * math.cos(d7_ang)
    edge_y = y_end + 1.06 * math.sin(d7_ang)

    fig_rings = [
        ellipse_ring(0, 0, 0.0, 0.15, 0.11, segs=10),
        ellipse_ring(0, 0, 1.32, 0.20, 0.12, segs=10),
        ellipse_ring(-0.02, 0, 1.48, 0.078, 0.078, segs=10),
        ellipse_ring(-0.04, 0, 1.64, 0.112, 0.122, segs=10),
        ellipse_ring(-0.04, 0, 1.77, 0.095, 0.105, segs=10),
        ellipse_ring(-0.04, 0, 1.85, 0.042, 0.045, segs=10),
    ]
    add_loft("BP_Door7PeeringFigure", fig_rings, mat=m["door7_figure"], col=col,
             loc=(edge_x + 0.09, edge_y + 0.16, z0), smooth=False)

    for fi, fz in enumerate([1.50, 1.455, 1.41, 1.365]):
        f_pts = [
            (Vector((edge_x + 0.055, edge_y + 0.09, z0 + fz)), 0.017, 0.016),
            (Vector((edge_x + 0.025, edge_y - 0.01, z0 + fz - 0.005)), 0.015, 0.014),
            (Vector((edge_x - 0.045, edge_y - 0.055, z0 + fz - 0.010)), 0.013, 0.012),
            (Vector((edge_x - 0.095, edge_y - 0.058, z0 + fz - 0.015)), 0.009, 0.009),
        ]
        add_limb_tube(f"BP_Door7Finger_{fi}", f_pts, segs=6, mat=m["door7_figure"], col=col)

    sh_parent = bpy.data.objects.new("BP_Door7Shelf_Root", None)
    sh_parent.location = (-0.64, y_end - 0.56, z0 + 0.68)
    sh_parent.rotation_euler = (0.14, 0.66, -0.22)
    link_obj(sh_parent, col)

    def sh_part(obj):
        obj.parent = sh_parent
        return obj

    for sx in (-0.62, 0.62):
        for sy in (-0.24, 0.24):
            sh_part(add_box(f"BP_ShelfPost_{sx:.1f}_{sy:.1f}", (0.055, 0.055, 2.05),
                            loc=(sx, sy, 0.0), mat=m["steel_rust"], col=col))
    for k, sz in enumerate([-0.92, -0.46, 0.0, 0.46, 0.92]):
        sh_part(add_box(f"BP_ShelfTray_{k}", (1.26, 0.50, 0.045), loc=(0.0, 0.0, sz), mat=m["iron_dark"], col=col))

    for i, (dx, dy, dz, sz, rot_z) in enumerate([
        (-0.92, y_end - 1.15, z0 + 0.14, (0.36, 0.32, 0.28), 0.4),
        (0.58, y_end - 1.05, z0 + 0.11, (0.32, 0.26, 0.22), -0.6),
        (-0.18, y_end - 1.48, z0 + 0.07, (0.24, 0.18, 0.14), 1.1),
        (0.15, y_end - 0.92, z0 + 0.04, (0.28, 0.22, 0.04), 0.8),
    ]):
        add_box(f"BP_ShelfDebris_{i}", sz, loc=(dx, dy, dz), rot=(0.08, -0.12, rot_z), mat=m["wood_crate"], col=col)


# ---------------------------------------------------------------------------
# 7. Sweeping Storm-Cloud Sky Dome, Long-Range Volumetric Mist, & Lighting
# ---------------------------------------------------------------------------

def setup_blue_atmosphere(col_lights, col_vol, m):
    scene = bpy.context.scene
    world = scene.world
    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.76  # Darker, bleaker, oppressive cold dusk!

    # Immense bruised storm-cloud overcast sky dome (darker indigo clouds over cold pale-slate horizon!)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")

    # Sky vertical gradient
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    elems = ramp.color_ramp.elements
    elems[0].position = 0.0
    elems[0].color = (0.006, 0.014, 0.028, 1.0)
    elems[1].position = 0.495
    elems[1].color = (0.20, 0.38, 0.60, 1.0)       # Cold eerie twilight horizon mist!
    e2 = ramp.color_ramp.elements.new(0.545)
    e2.color = (0.062, 0.15, 0.30, 1.0)            # Darker storm-cerulean low sky
    e3 = ramp.color_ramp.elements.new(0.76)
    e3.color = (0.010, 0.026, 0.068, 1.0)          # Abyssal storm-indigo zenith

    # Stretched procedural overcast cloud deck modulating the upper sky!
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.8, 1.8, 11.0)  # Horizontal wind-sheared cloud strata!
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Roughness"].default_value = 0.62

    c_ramp = nt.nodes.new("ShaderNodeValToRGB")
    c_ramp.color_ramp.elements[0].position = 0.35
    c_ramp.color_ramp.elements[0].color = (0.58, 0.64, 0.72, 1.0)  # Dark storm cloud underbellies
    c_ramp.color_ramp.elements[1].position = 0.72
    c_ramp.color_ramp.elements[1].color = (1.18, 1.22, 1.28, 1.0)  # Pale thin cloud breaks

    # Mask clouds out right at horizon so horizon mist stays silky smooth
    h_mask = nt.nodes.new("ShaderNodeMapRange")
    h_mask.inputs["From Min"].default_value = 0.51
    h_mask.inputs["From Max"].default_value = 0.64

    mix_cloud = nt.nodes.new("ShaderNodeMix")
    mix_cloud.data_type = 'RGBA'
    mix_cloud.blend_type = 'MULTIPLY'

    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(tc.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], c_ramp.inputs["Fac"])
    nt.links.new(sep.outputs["Z"], h_mask.inputs["Value"])
    nt.links.new(h_mask.outputs["Result"], mix_cloud.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix_cloud.inputs["A"])
    nt.links.new(c_ramp.outputs["Color"], mix_cloud.inputs["B"])
    nt.links.new(mix_cloud.outputs["Result"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # GIGANTIC Bounded Surface Volumetric Mist Box (560m x 560m x 52m!)
    bm_f = bmesh.new()
    bmesh.ops.create_cube(bm_f, size=1.0)
    bmesh.ops.scale(bm_f, vec=Vector((560.0, 560.0, 52.0)), verts=bm_f.verts)
    create_mesh_obj("BP_SurfaceFogVolume", bm_f, m["surface_fog"], col_vol, loc=(0.0, 80.0, 24.5), auto_uv=False)

    # Subterranean Damp Haze Box covering deeper shaft & 26m bunker
    bm_bh = bmesh.new()
    bmesh.ops.create_cube(bm_bh, size=1.0)
    bmesh.ops.scale(bm_bh, vec=Vector((14.0, 36.0, 12.5)), verts=bm_bh.verts)
    create_mesh_obj("BP_BunkerHazeVolume", bm_bh, m["bunker_haze"], col_vol, loc=(0.0, 16.5, -5.8), auto_uv=False)

    eevee = scene.eevee
    for attr, val in [
        ("volumetric_start", 0.5),
        ("volumetric_end", 340.0),
        ("volumetric_samples", 96),
        ("volumetric_tile_size", '4'),
    ]:
        if hasattr(eevee, attr):
            try:
                setattr(eevee, attr, val)
            except Exception:
                pass

    # --- SURFACE LIGHTS (Darker, Bleaker, Sharper Grazing Shadows!) ---
    add_light("BP_BlueSun", 'SUN', 2.05, (0.42, 0.68, 1.0), (0, 0, 40),
              rot=(math.radians(78), math.radians(-16), math.radians(-58)), col=col_lights)
    add_light("BP_BlueSkyFill", 'SUN', 0.20, (0.24, 0.48, 0.86), (0, 0, 40),
              rot=(math.radians(48), math.radians(24), math.radians(128)), col=col_lights)

    mz = terrain_height(MIRROR_X, MIRROR_Y)
    add_light("BP_MirrorGlow", 'AREA', 75, (0.44, 0.76, 1.0), (MIRROR_X + 0.1, MIRROR_Y + 0.6, mz + 1.35),
              rot=(math.radians(-88), 0, 0.12), radius=1.35, col=col_lights)
    add_light("BP_MirrorWarmHint", 'POINT', 22, (1.0, 0.56, 0.26), (MIRROR_X + 0.05, MIRROR_Y + 0.9, mz + 0.95), radius=0.45, col=col_lights)

    # --- SHAFT & BUNKER LIGHTS (SUFFOCATING, TERRIFYING CHIAROSCURO HORROR!) ---
    z0 = BUNKER_Z0
    add_light("BP_ShaftLamp", 'POINT', 145, (1.0, 0.64, 0.28), (-0.36, 0.22, -3.35), radius=0.18, col=col_lights)
    add_light("BP_ShaftDeepGlow", 'POINT', 22, (0.38, 0.60, 0.86), (0.0, 0.25, z0 + 2.4), radius=0.45, col=col_lights)
    add_light("BP_TunnelDim", 'POINT', 14, (0.40, 0.62, 0.86), (0.0, 2.8, z0 + 2.2), radius=0.30, col=col_lights)

    # Dying dim entrance bulkhead lamp (barely reveals damp concrete ribs & oozing Room 1 threshold!)
    add_light("BP_CorLamp1", 'POINT', 30, (0.56, 0.82, 1.0), (0.0, 6.6, z0 + 2.48), radius=0.20, col=col_lights)
    # Far dying amber flicker lamp (Y = 22.6)
    add_light("BP_CorLamp4", 'POINT', 22, (1.0, 0.68, 0.30), (0.0, 22.6, z0 + 2.48), radius=0.16, col=col_lights)
    # Tight eerie cold overhead spot raking ONLY the toppled shelf, stenciled "7", & curling fingers!
    add_light("BP_CorLamp5Spot", 'SPOT', 115, (0.58, 0.82, 1.0), (0.06, 27.8, z0 + 2.52),
              rot=(math.radians(48), 0.0, 0.0), radius=0.12, spot_size=math.radians(48), col=col_lights)
    # Narrow dramatic raking beam from knocked-over D-class lantern slicing across dark wet floor!
    add_light("BP_DroppedLanternBeam", 'SPOT', 170, (1.0, 0.70, 0.32), (-0.18, 14.12, z0 + 0.22),
              rot=(math.radians(80), 0.0, math.radians(-8)), radius=0.06, spot_size=math.radians(42), col=col_lights)

    # Room 1 (Contaminated Sludge): soft warm-amber lights ONLY (larger radius -> rich oily amber highlights, ZERO white hot spots!)
    add_light("BP_Room1SludgeLight", 'SPOT', 155, (1.0, 0.54, 0.14), (-3.10, 8.20, z0 + 2.52),
              rot=(math.radians(28), math.radians(-38), 0.0), radius=0.45, spot_size=math.radians(88), col=col_lights)
    add_light("BP_Room1PoolReflect", 'AREA', 48, (0.98, 0.52, 0.14), (-4.45, 8.65, z0 + 2.35),
              rot=(math.radians(15), math.radians(-22), 0.0), radius=1.65, col=col_lights)
    add_light("BP_Room1WarmLow", 'POINT', 22, (0.96, 0.48, 0.12), (-2.65, 8.55, z0 + 1.25), radius=0.55, col=col_lights)

    # Room 2 (Survivor's Shelter): fragile lonely warm desk pool surrounded by oppressive dark corners!
    add_light("BP_Room2DeskLamp", 'POINT', 78, (1.0, 0.70, 0.32), (3.22, 9.88, z0 + 1.24), radius=0.12, col=col_lights)
    add_light("BP_Room2Fill", 'POINT', 10, (0.92, 0.68, 0.40), (4.45, 8.40, z0 + 2.25), radius=0.35, col=col_lights)
    add_light("BP_Room2DoorSpill", 'SPOT', 92, (1.0, 0.68, 0.30), (2.25, 8.40, z0 + 1.72),
              rot=(math.radians(68), 0.0, math.radians(90)), radius=0.18, spot_size=math.radians(62), col=col_lights)

    # Door 7 Crack Grazing Rim Light: razor-cold eerie glint across ONLY the pale head & curling fingers!
    add_light("BP_Door7PeepLight", 'SPOT', 44, (0.74, 0.90, 1.0), (0.72, 30.82, z0 + 1.98),
              rot=(math.radians(56), 0.0, math.radians(146)), radius=0.06, spot_size=math.radians(34), col=col_lights)


def append_explorer_scale_ref(col_explorer):
    src_blend = os.path.join(BLEND_DIR, "hub_and_player.blend")
    if not os.path.exists(src_blend):
        return None
    with bpy.data.libraries.load(src_blend, link=False) as (data_from, data_to):
        if "OptionAC_Player" in data_from.collections:
            data_to.collections = ["OptionAC_Player"]
    if not data_to.collections:
        return None
    pcol = data_to.collections[0]
    col_explorer.children.link(pcol)
    ex, ey = -0.75, -13.5
    ez = terrain_height(ex, ey)
    objs = [o for o in pcol.all_objects if o.type == 'MESH']
    if not objs:
        return None
    root = bpy.data.objects.new("BP_ExplorerScaleRef", None)
    link_obj(root, col_explorer)
    for o in objs:
        o.location.x -= -0.78
        o.location.y -= -1.38
        o.parent = root
    root.location = (ex, ey, ez)
    root.rotation_euler = (0, 0, math.pi)
    return root


def set_collection_hidden(col, hidden):
    col.hide_render = hidden
    col.hide_viewport = hidden


def render_shot_far(filepath, cam_loc, target, lens=24.0, res=(960, 540), clip_end=500.0):
    """Render with extended clip_end=500m so vast distant horizon & colossal giants never clip!"""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = filepath

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = lens
    cam_data.clip_start = 0.1
    cam_data.clip_end = clip_end
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(cam_loc)
    direction = Vector(target) - Vector(cam_loc)
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    print(f"[RENDERED] {filepath}")


def main():
    reset_scene()
    m = build_materials()

    col_terrain = make_collection("BP_Terrain")
    col_surface = make_collection("BP_SurfaceProps")
    col_horrors = make_collection("BP_SurfaceHorrors")
    col_shaft = make_collection("BP_ShaftTunnel")
    col_bunker = make_collection("BP_BunkerInterior")
    col_cutaway = make_collection("BP_BunkerCutawayShell")
    col_vol = make_collection("BP_Volumes")
    col_lights = make_collection("BP_Lights")
    col_explorer = make_collection("BP_ExplorerRef")

    build_terrain(col_terrain, m)
    build_reed_fields(col_surface, m)
    build_surface_landmarks(col_surface, m)
    build_surface_horrors(col_horrors, m)
    build_shaft_and_tunnel(col_shaft, col_cutaway, m)
    build_bunker(col_bunker, col_cutaway, m)
    setup_blue_atmosphere(col_lights, col_vol, m)
    append_explorer_scale_ref(col_explorer)

    ensure_collection_vcol(col_surface, z_min=-0.2, z_max=10.5, bottom_mul=0.58, top_mul=1.0,
                           tint_bottom=(0.78, 0.84, 0.94), tint_top=(1.0, 1.0, 1.0))
    ensure_collection_vcol(col_shaft, z_min=BUNKER_Z0, z_max=0.2, bottom_mul=0.46, top_mul=0.98)
    ensure_collection_vcol(col_bunker, z_min=BUNKER_Z0, z_max=BUNKER_Z1, bottom_mul=0.42, top_mul=1.0,
                           tint_bottom=(0.74, 0.80, 0.88), tint_top=(1.0, 0.98, 0.95))
    ensure_collection_vcol(col_cutaway, z_min=BUNKER_Z0, z_max=BUNKER_Z1 + 0.2, bottom_mul=0.58, top_mul=0.95)

    os.makedirs(BLEND_DIR, exist_ok=True)
    blend_path = os.path.join(BLEND_DIR, "blue_prologue.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[SAVED] {blend_path}")

    if DO_EXPORT:
        bpy.ops.object.select_all(action='DESELECT')
        exp_cols = [col_terrain, col_surface, col_horrors, col_shaft, col_bunker, col_cutaway]
        meshes = []
        for c in exp_cols:
            for o in c.all_objects:
                if o.type == 'MESH':
                    o.select_set(True)
                    meshes.append(o)
        if meshes:
            bpy.context.view_layer.objects.active = meshes[0]
            glb_path = os.path.join(ASSETS_DIR, "blue_prologue.glb")
            os.makedirs(ASSETS_DIR, exist_ok=True)
            bpy.ops.export_scene.gltf(
                filepath=glb_path,
                export_format='GLB',
                use_selection=True,
                export_materials='EXPORT',
                export_texcoords=True,
                export_normals=True,
                export_vertex_color='ACTIVE',
                export_apply=True,
            )
            print(f"[EXPORTED] {glb_path} ({len(meshes)} meshes, {os.path.getsize(glb_path)//1024} KB)")

    os.makedirs(RENDER_DIR, exist_ok=True)
    set_collection_hidden(col_cutaway, False)
    z0 = BUNKER_Z0

    # Shot 1: VAST Arrival on the Blue Plains (Wide 22mm cinematic lens, low horizon -> immense storm sky,
    # 36m tether, tiny lone Explorer, endless telegraph line, distant water tower, silo, & colossal Unclean 155m out!)
    set_collection_hidden(col_explorer, False)
    z_arr = terrain_height(-1.6, -24.5)
    render_shot_far(os.path.join(RENDER_DIR, "01_plains_arrival.png"),
                    cam_loc=(-1.6, -24.5, z_arr + 1.85), target=(2.0, 50.0, 7.2), lens=22, res=(960, 540))

    # Shot 2: Looking Back Toward Entry Mirror — 37 Silent Watchers stretching across the vast misty ridge!
    set_collection_hidden(col_explorer, True)
    z_back = terrain_height(2.8, -26.5)
    render_shot_far(os.path.join(RENDER_DIR, "02_mirror_watchers.png"),
                    cam_loc=(2.8, -26.5, z_back + 1.65), target=(-5.2, -41.5, 2.2), lens=24, res=(960, 540))

    # Shot 3: Vertigo Lip of the Deeper Hole (11.4m drop)
    z_lip = terrain_height(-0.15, -3.15)
    render_shot_far(os.path.join(RENDER_DIR, "03_hole_descent.png"),
                    cam_loc=(-0.15, -3.15, z_lip + 2.15), target=(0.0, 0.35, -2.15), lens=24, res=(960, 540))

    bg_node = bpy.context.scene.world.node_tree.nodes.get("Background")
    if bg_node:
        bg_node.inputs["Strength"].default_value = 0.004  # Pitch-black underground ambient!
    bpy.context.scene.view_settings.exposure = -0.20

    # Shot 4: Elongated 26m Buried Bunker Corridor (Suffocatingly dark!)
    render_shot_far(os.path.join(RENDER_DIR, "04_bunker_corridor.png"),
                    cam_loc=(0.05, 5.15, z0 + 1.56), target=(0.05, 29.5, z0 + 1.28), lens=26, res=(960, 540))

    # Shot 5: Room 2 — Survivor's Shelter (Lonely fragile warm desk pool in a dark tomb!)
    render_shot_far(os.path.join(RENDER_DIR, "05_shelter_room2.png"),
                    cam_loc=(2.68, 7.02, z0 + 1.44), target=(4.05, 9.95, z0 + 1.18), lens=25, res=(960, 540))

    # Shot 6: Room 1 — Inside the Contaminated Room (unobstructed full view of wet floor puddle vs dry tiles, conformal cot spill, wall rivulets & ceiling pours!)
    render_shot_far(os.path.join(RENDER_DIR, "06_sludge_room1.png"),
                    cam_loc=(-2.45, 8.82, z0 + 1.48), target=(-4.55, 8.55, z0 + 0.68), lens=22, res=(960, 540))

    # Shot 7: Climax — Door 7 Barricaded Crack + Curling Fingers
    render_shot_far(os.path.join(RENDER_DIR, "07_door7_crack.png"),
                    cam_loc=(0.18, 26.85, z0 + 1.48), target=(0.16, 30.5, z0 + 1.46), lens=36, res=(960, 540))

    bpy.context.scene.view_settings.exposure = 0.0
    if bg_node:
        bg_node.inputs["Strength"].default_value = 0.76

    # Shot 8: SWEEPING VAST AERIAL OVERVIEW (Showing the endless steppe, Mirror, 36m tether, Hole, endless poles,
    # distant water tower, silo, & BOTH colossal horizon Unclean emerging from the pale blue distance!)
    set_collection_hidden(col_explorer, False)
    render_shot_far(os.path.join(RENDER_DIR, "08_world_overview.png"),
                    cam_loc=(32.0, -52.0, 21.5), target=(0.0, 42.0, 4.5), lens=22, res=(960, 540))

    # Shot 9: Subterranean Bunker Cutaway
    set_collection_hidden(col_cutaway, True)
    set_collection_hidden(col_terrain, True)
    set_collection_hidden(col_surface, True)
    set_collection_hidden(col_horrors, True)
    set_collection_hidden(col_explorer, True)
    set_collection_hidden(col_vol, True)
    if bg_node:
        bg_node.inputs["Strength"].default_value = 0.05
    render_shot_far(os.path.join(RENDER_DIR, "09_bunker_cutaway.png"),
                    cam_loc=(13.5, -3.5, 4.0), target=(0.0, 16.5, z0 + 1.0), lens=30, res=(960, 540))


if __name__ == "__main__":
    main()
