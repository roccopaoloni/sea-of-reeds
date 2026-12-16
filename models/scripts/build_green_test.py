"""
Build Level Green ("E-093 · Green Test") Models & Architecture in Blender 5.3+
for Sea of Reeds (SCP-093).

Canon Green Test landmarks authored in PS1 / 1950s-70s analog materiality:
  1. Two-Story 1950s Farmhouse + Cellar + White Concrete Underground Bunker
     (models/assets/green_farmhouse.glb & public/models/green_farmhouse.glb)
     - Exterior: clapboard walls, gable roof, chimney, porch, nailed front door,
       torn basement shelter door in grass, intact shelter door, concrete steps
       with boy's descending clothes (shoes -> shirt), boy's & girl's bicycles.
     - Cellar: stone/concrete walls, support beams, swaying broken lights, wooden
       shelves packed with unidentified canned goods, ceiling hatch to kitchen,
       clay-ringed submarine-style floor bulkhead hatch (G_BunkerHatchLid).
     - Bunker (-14.5m): clean white concrete ladder shaft & spacious bunker room,
       3 bunks (1 couple, 2 single), waste bin with 'Cereal' boxes, 3 skeletons
       (2 on bunks, 1 on floor beside empty six-shooter + 3 brass casings +
       bound diary G_BoundBook), desk with newspaper clippings (G_NewspaperClippings),
       trash bags with 1950s toys/clothes, amber-oozing Ethernet jack near exit.
     - 1st Floor: dusty 1950s kitchen (open fridge with spoiled food, stove, sink,
       floor hatch G_KitchenFloorHatch), living room (couch, console TV, coffee
       table, recliner + G_ReclinerCushion + Faithful OS laptop G_LaptopLid /
       G_LaptopScreen, nailed front door), silent wooden staircase.
     - 2nd Floor: hallway + inlaid dumbwaiter, Master Bedroom (G_DoorMaster,
       neatly made bed with laid-out jewelry, thrown-open wardrobe + scattered
       clothes), Shared Children's Bedroom (G_DoorChildren, boy/girl beds,
       scattered 1950s toys/clothes, dusty West window G_DustyWindowGlass + curtains).
  2. Exterior Hero Props & Distant City Skyline
     (models/assets/green_props.glb & public/models/green_props.glb)
     - Rotted Scarecrow (G_Scarecrow), broken wooden farm harrow, fence posts,
       and distant 4km Holy Union city skyline of Silver Feathers (G_DistantCity).
  3. Colossal Faceless Crawling Torso Unclean
     (models/assets/green_unclean_torso.glb & public/models/green_unclean_torso.glb)
     - Separate named parts (TorsoBody, Head, ArmLeftUpper, ArmLeftForearm,
       ArmRightUpper, ArmRightForearm) with zero rear/lower body and featureless
       head so Three.js can animate its elastic stretching crawl across the plains.

Coordinate Convention (Blender -> glTF / Three.js):
  Three.js (tx, ty, tz) = Blender (bx, bz, -by)
"""
import os
import sys
import math
import random
import shutil
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    reset_scene, make_collection, link_obj, create_mesh_obj,
    add_box, add_cyl, add_loft, ellipse_ring, add_limb_tube, add_cable,
    add_shoulder_ball, add_torus_ring,
    make_ps1_material, image_from_array, quantize_ps1, _hash_noise,
    ensure_collection_vcol, paint_gradient_vcol, export_collection_glb,
    add_light, render_shot,
    tex_concrete, tex_floor_tiles, tex_rust_steel, tex_wood_paneling,
    tex_fabric, tex_brass, tex_aged_floor_stains, tex_peeling_bunker_wall
)

BASE_DIR = os.path.dirname(SCRIPT_DIR)
PROJECT_DIR = os.path.dirname(BASE_DIR)
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_DIR, "public", "models")
BLEND_DIR = os.path.join(BASE_DIR, "blend")
RENDER_DIR = os.environ.get("RENDER_DIR", os.path.join(PROJECT_DIR, "docs", "reference", "green-test"))
DO_RENDERS = os.environ.get("SKIP_RENDERS", "0") != "1"


# ---------------------------------------------------------------------------
# Custom PS1 Pixel-Art Textures for Level Green (64x64 / 128x128)
# ---------------------------------------------------------------------------

def tex_clapboard(w=128, h=128, base=(0.44, 0.46, 0.40), seed=501):
    """Weathered 1950s painted wooden clapboard siding with peeling grime & mildew."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 6)
    n2 = _hash_noise(w, h, seed + 1, 2)
    n3 = _hash_noise(w, h, seed + 2, 1)
    rows = 10
    rh = h // rows
    yy, xx = np.mgrid[0:h, 0:w]
    for r in range(rows):
        y0 = r * rh
        y1 = h if r == rows - 1 else (r + 1) * rh
        rng = np.random.default_rng(seed + r * 19)
        shade = 0.88 + 0.22 * rng.random()
        grad = np.linspace(1.06, 0.78, y1 - y0)[:, None]
        for c in range(3):
            arr[y0:y1, :, c] = base[c] * shade * grad * (0.85 + 0.25 * n2[y0:y1, :])
        arr[y0:min(y0 + 2, h), :, :3] *= 0.42
    # Peeling dark weathered wood underneath + vertical damp stains
    peel = (n1 * 0.65 + n2 * 0.35) > 0.66
    for c, wc in enumerate((0.18, 0.16, 0.13)):
        arr[:, :, c] = np.where(peel, arr[:, :, c] * 0.35 + wc * 0.65, arr[:, :, c])
    # Mossy dampness near bottom
    yn = yy / float(h)
    moss = (yn ** 2.2) * (0.45 + 0.6 * n1)
    arr[:, :, 0] *= np.clip(1.0 - moss * 0.55, 0.25, 1.0)
    arr[:, :, 1] *= np.clip(1.0 - moss * 0.35, 0.35, 1.0)
    arr[:, :, 2] *= np.clip(1.0 - moss * 0.62, 0.22, 1.0)
    arr[:, :, :3] *= (0.94 + 0.12 * n3)[:, :, None]
    return np.clip(arr, 0.0, 1.0)


def tex_shingles(w=64, h=64, base=(0.14, 0.16, 0.13), seed=510):
    """Aged mossy dark wood roof shingles."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 2)
    rows, cols = 8, 6
    rh, cw = h // rows, w // cols
    for r in range(rows):
        y0, y1 = r * rh, (r + 1) * rh if r < rows - 1 else h
        off = (cw // 2) if (r % 2 == 1) else 0
        for col in range(cols + 1):
            x0 = max(0, col * cw - off)
            x1 = min(w, x0 + cw)
            if x1 <= x0:
                continue
            rng = np.random.default_rng(seed + r * 31 + col * 7)
            v = 0.78 + 0.44 * rng.random()
            for c in range(3):
                arr[y0:y1, x0:x1, c] = base[c] * v * (0.85 + 0.3 * n[y0:y1, x0:x1])
            arr[y0:y0 + 1, x0:x1, :3] *= 0.4
            arr[y0:y1, x0:x0 + 1, :3] *= 0.55
    return np.clip(arr, 0.0, 1.0)


def tex_wallpaper_50s(w=128, h=128, base=(0.42, 0.43, 0.34), stripe=(0.32, 0.35, 0.27), seed=520):
    """Faded dusty 1950s farmhouse wallpaper with water stains and peeling vertical stripes."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    n1 = _hash_noise(w, h, seed, 7)
    n2 = _hash_noise(w, h, seed + 1, 2)
    st = ((xx // 8) % 2 == 0)
    dot = ((xx % 16 == 4) & (yy % 16 == 4)) | ((xx % 16 == 12) & (yy % 16 == 12))
    for c in range(3):
        col = np.where(st, stripe[c], base[c])
        col = np.where(dot, col * 1.18, col)
        arr[:, :, c] = col * (0.80 + 0.34 * n1) * (0.90 + 0.18 * n2)
    # Water stains & subtle bottom-edge dampness (real wooden baseboards are built as geometry so stripes never tile a fake band mid-wall!)
    stain = np.clip((n1 - 0.58) * 2.5, 0.0, 1.0)
    arr[:, :, 0] *= (1.0 - stain * 0.35)
    arr[:, :, 1] *= (1.0 - stain * 0.38)
    arr[:, :, 2] *= (1.0 - stain * 0.48)
    return np.clip(arr, 0.0, 1.0)


def tex_kitchen_lino(w=128, h=128, seed=525):
    """Dusty 1950s muted sage-and-cream checkerboard kitchen linoleum."""
    return tex_aged_floor_stains(
        w, h,
        c1=(0.44, 0.44, 0.36),
        c2=(0.24, 0.29, 0.23),
        grout=(0.14, 0.15, 0.12),
        tiles=8,
        seed=seed
    )


def tex_cellar_stone(w=128, h=128, seed=530):
    """Damp mid-century fieldstone / cinderblock cellar wall."""
    return tex_concrete(w, h, base=(0.24, 0.25, 0.22), blocks=True, grime=0.52, seed=seed)


def tex_white_bunker(w=128, h=128, seed=535):
    """Clean white-painted 1950s concrete bunker tunnel (better condition than Blue, subtle age)."""
    arr = tex_concrete(w, h, base=(0.64, 0.66, 0.62), blocks=False, grime=0.22, seed=seed)
    # Subtle poured-concrete seam lines
    for y in [32, 64, 96]:
        arr[y:y + 1, :, :3] *= 0.80
    for x in [64]:
        arr[:, x:x + 1, :3] *= 0.84
    return np.clip(arr, 0.0, 1.0)


def tex_clay_dirt(w=64, h=64, seed=540):
    """Clumped, claylike dark damp earth around the cellar floor hatch."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 5)
    n2 = _hash_noise(w, h, seed + 1, 2)
    n3 = _hash_noise(w, h, seed + 2, 1)
    comb = 0.50 * n1 + 0.32 * n2 + 0.18 * n3
    base = (0.17, 0.14, 0.10)
    clump = (0.28, 0.22, 0.15)
    for c in range(3):
        arr[:, :, c] = base[c] * (1.0 - comb) + clump[c] * comb
    arr[:, :, :3] *= (0.76 + 0.44 * n2)[:, :, None]
    return np.clip(arr, 0.0, 1.0)


def tex_cereal_box(w=64, h=64, seed=545):
    """Canon Holy Union 'Cereal' ration box (same pale muted box design as Blue)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 2)
    base = (0.64, 0.58, 0.42)
    for c in range(3):
        arr[:, :, c] = base[c] * (0.84 + 0.28 * n)
    # Border & label band
    arr[4:h - 4, 4:w - 4, :3] *= 0.96
    arr[10:26, 6:w - 6, :3] = (0.18, 0.26, 0.19)
    # Simple pixel-art 'CEREAL' lettering bars
    for i in range(6):
        x0 = 10 + i * 7
        arr[14:22, x0:x0 + 4, :3] = (0.86, 0.82, 0.66)
    # Sun/tear emblem in center
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.sqrt((xx - 32.0) ** 2 + (yy - 44.0) ** 2)
    ring = (r > 7.5) & (r < 11.0)
    arr[:, :, :3] = np.where(ring[:, :, None], (0.52, 0.24, 0.14), arr[:, :, :3])
    return np.clip(arr, 0.0, 1.0)


def tex_faithful_os(w=128, h=128):
    """Iconic 'Faithful OS' 1950s retro-anachronistic standby screen with praying hands & chime bar."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    # Deep phosphor green-black background with scanlines
    scan = 0.88 + 0.12 * (yy % 2)
    arr[:, :, 0] = 0.04 * scan
    arr[:, :, 1] = 0.15 * scan
    arr[:, :, 2] = 0.08 * scan
    # Double bezel frame
    border = (xx < 6) | (xx >= w - 6) | (yy < 6) | (yy >= h - 6)
    inner = ((xx == 10) | (xx == w - 11)) & (yy >= 10) & (yy < h - 10)
    inner |= ((yy == 10) | (yy == h - 11)) & (xx >= 10) & (xx < w - 10)
    arr[:, :, :3] = np.where(border[:, :, None], (0.02, 0.04, 0.03), arr[:, :, :3])
    arr[:, :, :3] = np.where(inner[:, :, None], (0.28, 0.82, 0.44), arr[:, :, :3])
    # Top title bar ('FAITHFUL OS')
    arr[14:26, 14:w - 14, :3] = (0.14, 0.42, 0.22)
    for i in range(11):
        x0 = 22 + i * 7
        arr[17:23, x0:x0 + 4, :3] = (0.76, 0.98, 0.78)
    # Stylized geometric praying-hands / halo emblem in center
    cx, cy = 64.0, 62.0
    dx = (xx - cx) / 28.0
    dy = (yy - cy) / 28.0
    r = np.sqrt(dx * dx + dy * dy)
    halo = np.abs(r - 0.86) < 0.09
    # Triangular joined hands silhouette
    hands = (yy >= 44) & (yy <= 82) & (np.abs(xx - cx) < (yy - 40) * 0.42) & (np.abs(xx - cx) > 1.2)
    arr[:, :, :3] = np.where(halo[:, :, None], (0.42, 0.95, 0.56), arr[:, :, :3])
    arr[:, :, :3] = np.where(hands[:, :, None], (0.68, 0.98, 0.72), arr[:, :, :3])
    # Bottom standby status bar ('STANDBY -> SHUTDOWN')
    arr[96:104, 24:w - 24, :3] = (0.18, 0.54, 0.28)
    arr[98:102, 28:78, :3] = (0.72, 0.96, 0.74)
    return np.clip(arr, 0.0, 1.0)


def tex_amber_sludge(w=64, h=64, seed=550):
    """Glossy amber-brown oozing substance forcing the Ethernet jack off the bunker wall."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 5)
    n2 = _hash_noise(w, h, seed + 1, 2)
    yy, xx = np.mgrid[0:h, 0:w]
    swirl = np.sin(xx * 0.26 + n1 * 4.5) * np.cos(yy * 0.24 + n2 * 4.0) * 0.5 + 0.5
    dark = (0.12, 0.05, 0.01)
    amber = (0.58, 0.28, 0.04)
    gold = (0.76, 0.46, 0.08)
    t = 0.58 * swirl + 0.42 * n2
    for c in range(3):
        col = dark[c] * (1.0 - t) + amber[c] * t
        col = np.where(swirl > 0.72, col * 0.4 + gold[c] * 0.6, col)
        arr[:, :, c] = col
    return np.clip(arr, 0.0, 1.0)


def tex_burlap(w=64, h=64, base=(0.34, 0.28, 0.19), seed=555):
    """Coarse rotted torn burlap weave for the scarecrow."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    weave = 0.80 + 0.20 * (((xx // 2) + (yy // 2)) % 2)
    n = _hash_noise(w, h, seed, 3)
    for c in range(3):
        arr[:, :, c] = base[c] * weave * (0.68 + 0.52 * n)
    rot = n < 0.26
    arr[:, :, :3] = np.where(rot[:, :, None], arr[:, :, :3] * 0.42, arr[:, :, :3])
    return np.clip(arr, 0.0, 1.0)


def tex_brick(w=64, h=64, seed=560):
    """Weathered 1950s farmhouse brick chimney."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    arr[:, :, :3] = (0.28, 0.27, 0.24)
    n = _hash_noise(w, h, seed, 2)
    rows, cols = 8, 4
    rh, cw = h // rows, w // cols
    for r in range(rows):
        y0, y1 = r * rh, (r + 1) * rh if r < rows - 1 else h
        off = (cw // 2) if (r % 2 == 1) else 0
        for col in range(cols + 1):
            x0 = max(0, col * cw - off)
            x1 = min(w, x0 + cw)
            if x1 - x0 <= 2:
                continue
            rng = np.random.default_rng(seed + r * 23 + col * 11)
            shade = 0.75 + 0.45 * rng.random()
            arr[y0 + 1:y1, x0 + 1:x1, 0] = 0.38 * shade * (0.88 + 0.24 * n[y0 + 1:y1, x0 + 1:x1])
            arr[y0 + 1:y1, x0 + 1:x1, 1] = 0.17 * shade * (0.88 + 0.24 * n[y0 + 1:y1, x0 + 1:x1])
            arr[y0 + 1:y1, x0 + 1:x1, 2] = 0.13 * shade * (0.88 + 0.24 * n[y0 + 1:y1, x0 + 1:x1])
    return np.clip(arr, 0.0, 1.0)


def tex_dusty_window(w=64, h=64, seed=565):
    """Thick gray-green dust film coating the children's bedroom window."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 5)
    n2 = _hash_noise(w, h, seed + 1, 2)
    dust = 0.55 + 0.35 * n1 + 0.10 * n2
    arr[:, :, 0] = 0.42 * dust
    arr[:, :, 1] = 0.48 * dust
    arr[:, :, 2] = 0.40 * dust
    arr[:, :, 3] = np.clip(0.76 + 0.18 * n1, 0.65, 0.94)
    return np.clip(arr, 0.0, 1.0)


def tex_newspaper_clipped(w=64, h=64, seed=570):
    """Clipped 1954 Silver Feathers / Glorious Song newspaper sheets on the bunker desk."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 2)
    paper = (0.76, 0.72, 0.56)
    for c in range(3):
        arr[:, :, c] = paper[c] * (0.86 + 0.22 * n)
    arr[5:11, 5:w - 5, :3] = (0.14, 0.14, 0.12)
    for y in range(15, h - 5, 4):
        arr[y:y + 2, 6:w // 2 - 2, :3] = (0.26, 0.25, 0.22)
        arr[y:y + 2, w // 2 + 2:w - 6, :3] = (0.26, 0.25, 0.22)
    return np.clip(arr, 0.0, 1.0)


def tex_unclean_skin(w=64, h=64, seed=575):
    """Smooth pallid-gray mottled featureless flesh for the colossal Crawling Torso Unclean."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 6)
    n2 = _hash_noise(w, h, seed + 1, 2)
    base = (0.48, 0.50, 0.45)
    vein = (0.31, 0.34, 0.29)
    t = 0.6 * n1 + 0.4 * n2
    for c in range(3):
        arr[:, :, c] = base[c] * (1.0 - t * 0.35) + vein[c] * (t * 0.35)
    return np.clip(arr, 0.0, 1.0)


# ---------------------------------------------------------------------------
# Material Library
# ---------------------------------------------------------------------------

def build_green_materials():
    mats = {}
    mats["clapboard"] = make_ps1_material("G_Clapboard", tex_clapboard(), roughness=0.90)
    mats["shingles"] = make_ps1_material("G_Shingles", tex_shingles(), roughness=0.94)
    mats["brick"] = make_ps1_material("G_Brick", tex_brick(), roughness=0.92)
    mats["wood_old"] = make_ps1_material(
        "G_WoodOld", tex_wood_paneling(64, 64, base=(0.28, 0.21, 0.14), planks=4, seed=580), roughness=0.86
    )
    mats["wood_trim"] = make_ps1_material(
        "G_WoodTrim", tex_concrete(64, 64, base=(0.26, 0.20, 0.14), blocks=False, grime=0.32, seed=580), roughness=0.86
    )
    mats["wood_dark"] = make_ps1_material(
        "G_WoodDark", tex_wood_paneling(64, 64, base=(0.17, 0.12, 0.08), planks=4, seed=581), roughness=0.88
    )
    mats["wood_plank"] = make_ps1_material(
        "G_WoodPlank", tex_concrete(64, 64, base=(0.38, 0.28, 0.17), blocks=False, grime=0.34, seed=582), roughness=0.86
    )
    mats["wallpaper_living"] = make_ps1_material(
        "G_WallpaperLiving", tex_wallpaper_50s(128, 128, base=(0.44, 0.43, 0.33), stripe=(0.35, 0.36, 0.27), seed=583), roughness=0.92
    )
    mats["wallpaper_master"] = make_ps1_material(
        "G_WallpaperMaster", tex_wallpaper_50s(128, 128, base=(0.40, 0.37, 0.34), stripe=(0.31, 0.28, 0.26), seed=584), roughness=0.92
    )
    mats["wallpaper_kids"] = make_ps1_material(
        "G_WallpaperKids", tex_wallpaper_50s(128, 128, base=(0.38, 0.44, 0.39), stripe=(0.31, 0.37, 0.34), seed=585), roughness=0.92
    )
    mats["kitchen_lino"] = make_ps1_material("G_KitchenLino", tex_kitchen_lino(), roughness=0.82)
    mats["wood_floor"] = make_ps1_material(
        "G_WoodFloor", tex_wood_paneling(128, 128, base=(0.27, 0.20, 0.13), planks=8, seed=586), roughness=0.84
    )
    mats["ceiling"] = make_ps1_material(
        "G_Ceiling", tex_concrete(64, 64, base=(0.46, 0.47, 0.42), blocks=False, grime=0.28, seed=587), roughness=0.94
    )
    mats["cellar_stone"] = make_ps1_material("G_CellarStone", tex_cellar_stone(), roughness=0.95)
    mats["cellar_floor"] = make_ps1_material(
        "G_CellarFloor", tex_concrete(128, 128, base=(0.18, 0.19, 0.17), blocks=False, grime=0.58, seed=588), roughness=0.95
    )
    mats["white_bunker"] = make_ps1_material("G_WhiteBunker", tex_white_bunker(), roughness=0.88)
    mats["clay_dirt"] = make_ps1_material("G_ClayDirt", tex_clay_dirt(), roughness=0.96)
    mats["steel_rust"] = make_ps1_material(
        "G_SteelRust", tex_rust_steel(64, 64, base=(0.24, 0.27, 0.24), rust=(0.40, 0.16, 0.07), rust_amt=0.48, rivets=True, seed=589),
        roughness=0.68, metallic=0.55
    )
    mats["hatch_chipped"] = make_ps1_material(
        "G_HatchChipped", tex_rust_steel(64, 64, base=(0.28, 0.34, 0.30), rust=(0.44, 0.18, 0.08), rust_amt=0.52, rivets=True, seed=590),
        roughness=0.64, metallic=0.62
    )
    mats["iron_dark"] = make_ps1_material(
        "G_IronDark", tex_rust_steel(64, 64, base=(0.12, 0.13, 0.12), rust=(0.28, 0.12, 0.05), rust_amt=0.30, rivets=False, seed=591),
        roughness=0.58, metallic=0.72
    )
    mats["chrome_50s"] = make_ps1_material(
        "G_Chrome50s", tex_rust_steel(32, 32, base=(0.64, 0.67, 0.64), rust=(0.35, 0.25, 0.15), rust_amt=0.12, rivets=False, seed=592),
        roughness=0.32, metallic=0.82
    )
    mats["fridge_enamel"] = make_ps1_material(
        "G_FridgeEnamel", tex_concrete(64, 64, base=(0.66, 0.69, 0.62), blocks=False, grime=0.22, seed=593), roughness=0.42
    )
    mats["spoiled_food"] = make_ps1_material(
        "G_SpoiledFood", tex_clay_dirt(32, 32, seed=594), roughness=0.78
    )
    mats["bike_boy"] = make_ps1_material(
        "G_BikeBoy", tex_rust_steel(32, 32, base=(0.48, 0.14, 0.11), rust=(0.30, 0.14, 0.06), rust_amt=0.36, rivets=False, seed=595),
        roughness=0.55, metallic=0.45
    )
    mats["bike_girl"] = make_ps1_material(
        "G_BikeGirl", tex_rust_steel(32, 32, base=(0.22, 0.42, 0.40), rust=(0.32, 0.16, 0.08), rust_amt=0.34, rivets=False, seed=596),
        roughness=0.55, metallic=0.45
    )
    mats["cloth_blue"] = make_ps1_material(
        "G_ClothBlue", tex_fabric(64, 64, base=(0.20, 0.27, 0.36), fold_strength=0.32, seed=597), roughness=0.92
    )
    mats["cloth_plaid"] = make_ps1_material(
        "G_ClothPlaid", tex_fabric(64, 64, base=(0.48, 0.24, 0.18), fold_strength=0.30, seed=598), roughness=0.92
    )
    mats["cloth_cream"] = make_ps1_material(
        "G_ClothCream", tex_fabric(64, 64, base=(0.64, 0.62, 0.52), fold_strength=0.25, seed=599), roughness=0.92
    )
    mats["cloth_pink"] = make_ps1_material(
        "G_ClothPink", tex_fabric(64, 64, base=(0.54, 0.34, 0.36), fold_strength=0.28, seed=600), roughness=0.92
    )
    mats["cloth_green"] = make_ps1_material(
        "G_ClothGreen", tex_fabric(64, 64, base=(0.24, 0.34, 0.24), fold_strength=0.34, seed=601), roughness=0.90
    )
    mats["recliner_fab"] = make_ps1_material(
        "G_ReclinerFab", tex_fabric(64, 64, base=(0.36, 0.24, 0.16), fold_strength=0.36, seed=602), roughness=0.92
    )
    mats["couch_fab"] = make_ps1_material(
        "G_CouchFab", tex_fabric(64, 64, base=(0.34, 0.38, 0.26), fold_strength=0.30, seed=603), roughness=0.92
    )
    mats["trash_bag"] = make_ps1_material(
        "G_TrashBag", tex_fabric(32, 32, base=(0.10, 0.11, 0.10), fold_strength=0.40, seed=604), roughness=0.45
    )
    mats["cereal"] = make_ps1_material("G_CerealBox", tex_cereal_box(), roughness=0.88, use_vcol=False)
    mats["bone"] = make_ps1_material(
        "G_Bone", tex_concrete(64, 64, base=(0.74, 0.70, 0.58), blocks=False, grime=0.26, seed=605), roughness=0.78
    )
    mats["brass"] = make_ps1_material(
        "G_Brass", tex_brass(32, 32, base=(0.68, 0.52, 0.20), ornate=False, seed=606), roughness=0.34, metallic=0.84
    )
    mats["jewelry_gold"] = make_ps1_material(
        "G_JewelryGold", tex_brass(32, 32, base=(0.82, 0.66, 0.26), ornate=True, seed=607),
        roughness=0.26, metallic=0.88, emission_strength=0.12, use_vcol=False
    )
    mats["book_leather"] = make_ps1_material(
        "G_BookLeather", tex_fabric(64, 64, base=(0.30, 0.15, 0.09), fold_strength=0.22, seed=608), roughness=0.76, use_vcol=False
    )
    mats["newspaper"] = make_ps1_material("G_Newspaper", tex_newspaper_clipped(), roughness=0.88, use_vcol=False)
    mats["amber_sludge"] = make_ps1_material(
        "G_AmberSludge", tex_amber_sludge(), roughness=0.14, metallic=0.05, emission_strength=0.08, use_vcol=False
    )
    mats["laptop_case"] = make_ps1_material(
        "G_LaptopCase", tex_rust_steel(64, 64, base=(0.50, 0.52, 0.44), rust=(0.36, 0.34, 0.28), rust_amt=0.18, rivets=False, seed=609),
        roughness=0.74, metallic=0.24
    )
    mats["faithful_os"] = make_ps1_material(
        "G_FaithfulOS", tex_faithful_os(), roughness=0.22, emission_strength=1.55, use_vcol=False
    )
    mats["tv_screen"] = make_ps1_material(
        "G_TVScreen", tex_concrete(32, 32, base=(0.14, 0.17, 0.15), blocks=False, grime=0.2, seed=610), roughness=0.24, metallic=0.2
    )
    mats["dusty_window"] = make_ps1_material(
        "G_DustyWindow", tex_dusty_window(), roughness=0.85, alpha_blend=True, use_vcol=False
    )
    mats["burlap"] = make_ps1_material("G_Burlap", tex_burlap(), roughness=0.95)
    mats["straw"] = make_ps1_material(
        "G_Straw", tex_fabric(32, 32, base=(0.54, 0.47, 0.26), fold_strength=0.35, seed=611), roughness=0.94
    )
    mats["city_concrete"] = make_ps1_material(
        "G_CityConcrete", tex_concrete(64, 64, base=(0.16, 0.21, 0.17), blocks=False, grime=0.40, seed=612), roughness=0.96, use_vcol=False
    )
    mats["unclean_skin"] = make_ps1_material(
        "G_UncleanSkin", tex_unclean_skin(), roughness=0.72, use_vcol=True
    )
    mats["lamp_dead"] = make_ps1_material(
        "G_LampDead", tex_concrete(16, 16, base=(0.55, 0.54, 0.46), blocks=False, grime=0.15, seed=613),
        roughness=0.35, emission_strength=0.22, use_vcol=False
    )
    mats["bunker_bulb"] = make_ps1_material(
        "G_BunkerBulb", tex_fabric(16, 16, base=(0.82, 0.94, 0.80), fold_strength=0.05, seed=614),
        roughness=0.20, emission_strength=1.9, use_vcol=False
    )
    mats["desk_lamp_glow"] = make_ps1_material(
        "G_DeskLampGlow", tex_fabric(16, 16, base=(1.0, 0.78, 0.42), fold_strength=0.04, seed=615),
        roughness=0.25, emission_strength=2.2, use_vcol=False
    )
    mats["glass_bottle"] = make_ps1_material(
        "G_GlassBottle", tex_concrete(16, 16, base=(0.44, 0.56, 0.48), blocks=False, grime=0.12, seed=616),
        roughness=0.18, metallic=0.12
    )
    mats["cellar_steps"] = make_ps1_material(
        "G_CellarSteps", tex_concrete(64, 64, base=(0.34, 0.36, 0.31), blocks=False, grime=0.38, seed=617),
        roughness=0.92
    )
    mats["portrait_frame"] = make_ps1_material(
        "G_Portrait", tex_newspaper_clipped(64, 64, seed=618), roughness=0.80, use_vcol=False
    )
    return mats


# ---------------------------------------------------------------------------
# Helper Builders (Wall with Opening, Skeleton, Bicycle, Bunk, Toys, etc.)
# ---------------------------------------------------------------------------

def add_wall_x(name, x, y0, y1, z0, z1, thick, mat, col, openings=None):
    """Build a wall lying in the YZ plane at constant X, supporting rectangular doorway/window cutouts."""
    openings = sorted(openings or [], key=lambda o: o[0])
    cur_y = y0
    idx = 0
    for oy0, oy1, oz0, oz1 in openings:
        if oy0 > cur_y + 0.02:
            add_box(f"{name}_s{idx}", (thick, oy0 - cur_y, z1 - z0),
                    loc=(x, 0.5 * (cur_y + oy0), 0.5 * (z0 + z1)), mat=mat, col=col, uv_scale=0.5)
            idx += 1
        if oz0 > z0 + 0.02:
            add_box(f"{name}_b{idx}", (thick, oy1 - oy0, oz0 - z0),
                    loc=(x, 0.5 * (oy0 + oy1), 0.5 * (z0 + oz0)), mat=mat, col=col, uv_scale=0.5)
            idx += 1
        if z1 > oz1 + 0.02:
            add_box(f"{name}_t{idx}", (thick, oy1 - oy0, z1 - oz1),
                    loc=(x, 0.5 * (oy0 + oy1), 0.5 * (oz1 + z1)), mat=mat, col=col, uv_scale=0.5)
            idx += 1
        cur_y = oy1
    if y1 > cur_y + 0.02:
        add_box(f"{name}_e{idx}", (thick, y1 - cur_y, z1 - z0),
                loc=(x, 0.5 * (cur_y + y1), 0.5 * (z0 + z1)), mat=mat, col=col, uv_scale=0.5)


def add_wall_y(name, y, x0, x1, z0, z1, thick, mat, col, openings=None):
    """Build a wall lying in the XZ plane at constant Y, supporting rectangular doorway/window cutouts."""
    openings = sorted(openings or [], key=lambda o: o[0])
    cur_x = x0
    idx = 0
    for ox0, ox1, oz0, oz1 in openings:
        if ox0 > cur_x + 0.02:
            add_box(f"{name}_s{idx}", (ox0 - cur_x, thick, z1 - z0),
                    loc=(0.5 * (cur_x + ox0), y, 0.5 * (z0 + z1)), mat=mat, col=col, uv_scale=0.5)
            idx += 1
        if oz0 > z0 + 0.02:
            add_box(f"{name}_b{idx}", (ox1 - ox0, thick, oz0 - z0),
                    loc=(0.5 * (ox0 + ox1), y, 0.5 * (z0 + oz0)), mat=mat, col=col, uv_scale=0.5)
            idx += 1
        if z1 > oz1 + 0.02:
            add_box(f"{name}_t{idx}", (ox1 - ox0, thick, z1 - oz1),
                    loc=(0.5 * (ox0 + ox1), y, 0.5 * (oz1 + z1)), mat=mat, col=col, uv_scale=0.5)
            idx += 1
        cur_x = ox1
    if x1 > cur_x + 0.02:
        add_box(f"{name}_e{idx}", (x1 - cur_x, thick, z1 - z0),
                loc=(0.5 * (cur_x + x1), y, 0.5 * (z0 + z1)), mat=mat, col=col, uv_scale=0.5)


def add_slab_with_hole(name, x0, x1, y0, y1, z_center, thick, mat, col, hole=None):
    """Build a horizontal floor/ceiling slab with an optional rectangular cutout (hx0, hx1, hy0, hy1)."""
    if hole is None:
        add_box(name, (x1 - x0, y1 - y0, thick),
                loc=(0.5 * (x0 + x1), 0.5 * (y0 + y1), z_center), mat=mat, col=col, uv_scale=0.45)
        return
    hx0, hx1, hy0, hy1 = hole
    if hx0 > x0 + 0.02:
        add_box(f"{name}_w", (hx0 - x0, y1 - y0, thick),
                loc=(0.5 * (x0 + hx0), 0.5 * (y0 + y1), z_center), mat=mat, col=col, uv_scale=0.45)
    if x1 > hx1 + 0.02:
        add_box(f"{name}_e", (x1 - hx1, y1 - y0, thick),
                loc=(0.5 * (hx1 + x1), 0.5 * (y0 + y1), z_center), mat=mat, col=col, uv_scale=0.45)
    if hy0 > y0 + 0.02:
        add_box(f"{name}_s", (hx1 - hx0, hy0 - y0, thick),
                loc=(0.5 * (hx0 + hx1), 0.5 * (y0 + hy0), z_center), mat=mat, col=col, uv_scale=0.45)
    if y1 > hy1 + 0.02:
        add_box(f"{name}_n", (hx1 - hx0, y1 - hy1, thick),
                loc=(0.5 * (hx0 + hx1), 0.5 * (hy1 + y1), z_center), mat=mat, col=col, uv_scale=0.45)


def build_skeleton(prefix, loc, yaw, mats, col, scale=1.0, pose="lying", cloth_mat=None):
    """
    Build genuinely disturbing, anatomically grounded desiccated/skeletal human remains:
    carved hollow-socket skull with slack tilted jawbone, curved anatomical ribcage arcs,
    crooked spine & joints, splayed bony fingers, tattered rotting 1950s clothing rags,
    and dried dark decomposition stain beneath the body.
    """
    c = Vector(loc)
    rot_m = Euler((0, 0, yaw), 'XYZ').to_matrix()

    def wp(dx, dy, dz):
        return c + rot_m @ (Vector((dx, dy, dz)) * scale)

    bone = mats["bone"]
    dark_void = mats["iron_dark"]
    rag_mat = mats["burlap"]  # weathered desaturated rotted fabric rags instead of bright red rectangles!
    stain_mat = mats["spoiled_food"]

    # Irregular organic splattered decomposition stain flat against the surface (NOT a geometric disc!)
    bm_st = bmesh.new()
    st_segs = 20
    st_center = bm_st.verts.new(wp(0.04 if pose == "floor" else 0.0, 0.30, 0.005))
    st_ring = []
    for si in range(st_segs):
        sa = (2.0 * math.pi * si) / st_segs
        r_var = (0.34 + 0.14 * math.sin(sa * 3.0 + 0.8) + 0.09 * math.cos(sa * 5.0 - 0.4) + 0.06 * math.sin(sa * 7.0)) * scale
        sx = math.cos(sa) * r_var * 0.95
        sy = math.sin(sa) * r_var * 1.38
        st_ring.append(bm_st.verts.new(wp(sx + (0.04 if pose == "floor" else 0.0), sy + 0.30, 0.005)))
    for si in range(st_segs):
        bm_st.faces.new((st_center, st_ring[si], st_ring[(si + 1) % st_segs]))
    create_mesh_obj(f"{prefix}_stain", bm_st, stain_mat, col, smooth=True, uv_scale=1.5)

    # --- Anatomically Carved Skull with Deep Hollow Eye Sockets, Nasal Cavity & Slack Jaw ---
    head_tilt_x = 0.25 if pose == "floor" else -0.15
    head_tilt_y = 0.72 if pose == "floor" else 0.38
    head_yaw = yaw + (0.42 if pose == "floor" else -0.30)
    head_pos = wp(0.04 if pose == "floor" else 0.0, 0.72, 0.115)

    bm_sk = bmesh.new()
    bmesh.ops.create_uvsphere(bm_sk, u_segments=18, v_segments=14, radius=1.0)
    for v in bm_sk.verts:
        x, y, z = v.co.x * 0.078, v.co.y * 0.098, v.co.z * 0.092
        # Narrow upper jaw/maxilla downward & slightly forward (+Z = facing up when lying!)
        if y < -0.01:
            t_face = min(1.0, (-y - 0.01) / 0.088)
            x *= 1.0 - t_face * 0.30
        # Carve DEEP sunken eye orbits & nasal hollow on the facial side (+Z)
        if z > 0.02:
            for ex in (-0.032, 0.032):
                de = math.hypot((x - ex) / 0.025, (y + 0.012) / 0.024)
                if de < 1.0:
                    z -= ((1.0 - de * de) ** 1.5) * 0.044
            # Nasal piriform cavity
            dn = math.hypot(x / 0.013, (y + 0.048) / 0.018)
            if dn < 1.0:
                z -= ((1.0 - dn * dn) ** 1.4) * 0.032
            # Gaunt hollow cheeks under cheekbones
            for cx in (-0.044, 0.044):
                dc = math.hypot((x - cx) / 0.024, (y + 0.058) / 0.026)
                if dc < 1.0:
                    z -= (1.0 - dc * dc) * 0.022
        v.co = Vector((x * scale, y * scale, z * scale))
    create_mesh_obj(f"{prefix}_skull", bm_sk, bone, col, loc=head_pos,
                    rot=(head_tilt_x, head_tilt_y, head_yaw), smooth=True, uv_scale=3.0)

    # Dark inner orbital void core inside skull so sockets read pitch-black even under harsh flashlight!
    skull_m = Euler((head_tilt_x, head_tilt_y, head_yaw), 'XYZ').to_matrix()
    for ex_s, tag_e in ((-0.030, "L"), (0.030, "R")):
        add_shoulder_ball(
            f"{prefix}_socket{tag_e}",
            head_pos + skull_m @ Vector((ex_s * scale, -0.014 * scale, 0.048 * scale)),
            radius=0.022 * scale, mat=dark_void, col=col
        )
    # Slack slightly agape jawbone hanging twisted below maxilla
    add_box(
        f"{prefix}_jaw",
        (0.082 * scale, 0.068 * scale, 0.042 * scale),
        loc=head_pos + skull_m @ Vector((0.006 * scale, -0.088 * scale, 0.030 * scale)),
        rot=(head_tilt_x + 0.24, head_tilt_y + 0.08, head_yaw + 0.12),
        mat=bone, col=col, bevel=0.010, smooth=True
    )

    # --- Crooked Knobby Spine & Pelvis ---
    spine_pts = [
        (wp(0.0, 0.62, 0.06), 0.022 * scale),
        (wp(0.02 if pose == "floor" else -0.02, 0.42, 0.065), 0.024 * scale),
        (wp(0.03 if pose == "floor" else -0.03, 0.18, 0.058), 0.026 * scale),
        (wp(0.0, -0.04, 0.062), 0.028 * scale),
    ]
    add_limb_tube(f"{prefix}_spine", spine_pts, segs=6, mat=bone, col=col)

    # Curved Anatomical Ribcage Arcs (6 pairs of thin curved ribs — NOT blocky planks!)
    for ri in range(6):
        ry = 0.54 - ri * 0.058
        rw = (0.145 - abs(ri - 2.2) * 0.016) * scale
        rh = (0.115 - abs(ri - 2.0) * 0.012) * scale
        for sgn, rtag in ((-1, "L"), (1, "R")):
            add_limb_tube(
                f"{prefix}_rib{ri}{rtag}",
                [
                    (wp(0.0, ry, 0.062), 0.010 * scale),
                    (wp(sgn * rw * 0.85, ry - 0.01, 0.062 + rh * 0.65), 0.009 * scale),
                    (wp(sgn * rw * 0.96, ry - 0.025, 0.062 + rh * 1.05), 0.008 * scale),
                    (wp(sgn * rw * 0.35, ry - 0.035, 0.062 + rh * 1.15), 0.007 * scale),
                ],
                segs=5, mat=bone, col=col
            )
    # Clavicles
    for sgn, ctag in ((-1, "L"), (1, "R")):
        add_limb_tube(
            f"{prefix}_clav{ctag}",
            [(wp(0.0, 0.59, 0.115), 0.010 * scale), (wp(sgn * 0.165, 0.56, 0.095), 0.011 * scale)],
            segs=5, mat=bone, col=col
        )

    # Sculpted iliac pelvis wings
    add_box(f"{prefix}_pelvis", (0.25 * scale, 0.11 * scale, 0.085 * scale),
            loc=wp(0.0, -0.06, 0.065), rot=(0.12, 0.08, yaw), mat=bone, col=col, bevel=0.028, smooth=True)

    # Crumpled irregular tattered clothing shreds clinging around spine & hips (exposing curved ribs & skull!)
    bm_rag = bmesh.new()
    bmesh.ops.create_grid(bm_rag, x_segments=6, y_segments=8, size=0.5)
    for v in bm_rag.verts:
        lx = v.co.x * 0.56
        ly = v.co.y * 0.84 + 0.06
        # Pinch waist & crumple irregular organic cloth folds
        fold = 0.032 + 0.022 * math.sin(lx * 18.0 + ly * 9.0) + 0.014 * math.cos(ly * 14.0)
        if ly > 0.20:
            # Tear ragged opening over upper chest so exposed ribs show through!
            lx *= 1.0 - (ly - 0.20) * 0.95
            fold *= 0.6
        v.co = wp(lx, ly, max(0.015, fold))
    create_mesh_obj(f"{prefix}_rags", bm_rag, rag_mat, col, smooth=True, uv_scale=2.2)

    # Contorted Bony Limbs + Splayed Skeletal Fingers
    if pose == "floor":
        # Father slumped reaching out toward diary with left arm, right arm curled near revolver
        l_arm = [
            (wp(-0.17, 0.55, 0.08), 0.020 * scale),
            (wp(-0.34, 0.46, 0.055), 0.017 * scale),
            (wp(-0.52, 0.62, 0.035), 0.014 * scale),
        ]
        r_arm = [
            (wp(0.17, 0.54, 0.08), 0.020 * scale),
            (wp(0.32, 0.30, 0.05), 0.017 * scale),
            (wp(0.42, 0.12, 0.035), 0.014 * scale),
        ]
        l_leg = [
            (wp(-0.10, -0.10, 0.065), 0.026 * scale),
            (wp(-0.24, -0.44, 0.085), 0.022 * scale),
            (wp(-0.14, -0.82, 0.045), 0.017 * scale),
        ]
        r_leg = [
            (wp(0.10, -0.10, 0.065), 0.026 * scale),
            (wp(0.16, -0.50, 0.055), 0.021 * scale),
            (wp(0.24, -0.88, 0.040), 0.017 * scale),
        ]
    else:
        # Wife & Child curled tragically on their bunks
        l_arm = [
            (wp(-0.17, 0.54, 0.085), 0.019 * scale),
            (wp(-0.23, 0.30, 0.105), 0.016 * scale),
            (wp(-0.08, 0.22, 0.125), 0.013 * scale),
        ]
        r_arm = [
            (wp(0.17, 0.54, 0.08), 0.019 * scale),
            (wp(0.25, 0.26, 0.07), 0.016 * scale),
            (wp(0.16, 0.04, 0.06), 0.013 * scale),
        ]
        l_leg = [
            (wp(-0.09, -0.10, 0.07), 0.025 * scale),
            (wp(-0.20, -0.42, 0.11), 0.021 * scale),
            (wp(-0.08, -0.78, 0.055), 0.016 * scale),
        ]
        r_leg = [
            (wp(0.09, -0.10, 0.07), 0.025 * scale),
            (wp(0.02, -0.46, 0.085), 0.021 * scale),
            (wp(0.12, -0.82, 0.050), 0.016 * scale),
        ]

    add_limb_tube(f"{prefix}_armL", l_arm, segs=6, mat=bone, col=col)
    add_limb_tube(f"{prefix}_armR", r_arm, segs=6, mat=bone, col=col)
    add_limb_tube(f"{prefix}_legL", l_leg, segs=6, mat=bone, col=col)
    add_limb_tube(f"{prefix}_legR", r_leg, segs=6, mat=bone, col=col)

    # Splayed bony fingers at wrist tips
    for w_pt, f_tag in ((l_arm[-1][0], "HL"), (r_arm[-1][0], "HR")):
        for fi in range(4):
            fa = yaw + (fi - 1.5) * 0.28
            tip = w_pt + Vector((math.cos(fa) * 0.075 * scale, math.sin(fa) * 0.075 * scale, -0.008))
            add_limb_tube(f"{prefix}_{f_tag}_{fi}", [(w_pt, 0.006 * scale), (tip, 0.003 * scale)], segs=4, mat=bone, col=col)


def build_bicycle(prefix, loc, yaw, tilt_x, frame_mat, mats, col, step_through=False):
    """Build a vintage 1950s child's bicycle leaning against the farmhouse wall."""
    c = Vector(loc)
    rot_m = Euler((tilt_x, 0, yaw), 'XYZ').to_matrix()

    def wp(dx, dy, dz):
        return c + rot_m @ Vector((dx, dy, dz))

    wheel_rot = Euler((math.pi * 0.5 + tilt_x, 0, yaw), 'XYZ')
    # Front & rear wheels
    add_torus_ring(f"{prefix}_wf", major_r=0.29, minor_r=0.028, major_segs=14, minor_segs=6,
                   loc=wp(0.46, 0.0, 0.29), rot=wheel_rot, mat=mats["iron_dark"], col=col)
    add_torus_ring(f"{prefix}_wr", major_r=0.29, minor_r=0.028, major_segs=14, minor_segs=6,
                   loc=wp(-0.46, 0.0, 0.29), rot=wheel_rot, mat=mats["iron_dark"], col=col)
    # Hub cylinders
    add_cyl(f"{prefix}_hf", 0.04, 0.04, 0.08, segs=8, loc=wp(0.46, 0.0, 0.29), rot=wheel_rot, mat=mats["chrome_50s"], col=col)
    add_cyl(f"{prefix}_hr", 0.04, 0.04, 0.08, segs=8, loc=wp(-0.46, 0.0, 0.29), rot=wheel_rot, mat=mats["chrome_50s"], col=col)
    # Frame tubes
    top_bar_z0 = 0.44 if step_through else 0.66
    add_limb_tube(f"{prefix}_f1", [(wp(-0.46, 0, 0.29), 0.016), (wp(-0.08, 0, 0.66), 0.018), (wp(0.32, 0, 0.68), 0.018)],
                  segs=6, mat=frame_mat, col=col)
    add_limb_tube(f"{prefix}_f2", [(wp(-0.46, 0, 0.29), 0.016), (wp(-0.02, 0, 0.30), 0.019), (wp(0.32, 0, 0.68), 0.018)],
                  segs=6, mat=frame_mat, col=col)
    if step_through:
        add_limb_tube(f"{prefix}_f3", [(wp(-0.06, 0, top_bar_z0), 0.015), (wp(0.30, 0, 0.62), 0.015)],
                      segs=6, mat=frame_mat, col=col)
    # Fork + stem + handlebars
    add_limb_tube(f"{prefix}_fork", [(wp(0.46, 0, 0.29), 0.015), (wp(0.32, 0, 0.78), 0.016)],
                  segs=6, mat=frame_mat, col=col)
    add_limb_tube(f"{prefix}_hbar", [(wp(0.28, -0.25, 0.80), 0.013), (wp(0.32, 0.0, 0.78), 0.014), (wp(0.28, 0.25, 0.80), 0.013)],
                  segs=6, mat=mats["chrome_50s"], col=col)
    # Seat
    add_box(f"{prefix}_seat", (0.20, 0.13, 0.05), loc=wp(-0.10, 0.0, 0.73),
            rot=(tilt_x, 0, yaw), mat=mats["wood_dark"], col=col, bevel=0.015)


def build_dining_chair(prefix, loc, yaw, mats, col, tipped=False):
    """Build a proper 1950s farmhouse wooden dining chair with 4 legs, apron, seat, and slatted backrest."""
    c = Vector(loc)
    rot_e = Euler((1.44, 0.14, yaw), 'XYZ') if tipped else Euler((0.0, 0.0, yaw), 'XYZ')
    rot_m = rot_e.to_matrix()
    # When tipped on its side, raise origin so the side edge rests cleanly on the floor
    base_offset = Vector((0.0, 0.0, 0.23)) if tipped else Vector((0.0, 0.0, 0.0))

    def cp(lx, ly, lz):
        return c + base_offset + rot_m @ Vector((lx, ly, lz))

    seat_z = 0.45
    # 4 legs reaching cleanly to floor (z=0..0.44)
    for sx in (-0.18, 0.18):
        for sy in (-0.18, 0.18):
            add_box(f"{prefix}_leg_{sx:+.2f}_{sy:+.2f}", (0.044, 0.044, seat_z),
                    loc=cp(sx, sy, seat_z * 0.5), rot=rot_e, mat=mats["wood_dark"], col=col)
    # Side stretchers tying legs together
    for sy in (-0.18, 0.18):
        add_box(f"{prefix}_str_{sy:+.2f}", (0.34, 0.026, 0.03),
                loc=cp(0.0, sy, 0.16), rot=rot_e, mat=mats["wood_dark"], col=col)
    # Seat slab
    add_box(f"{prefix}_seat", (0.44, 0.44, 0.048),
            loc=cp(0.0, 0.0, seat_z + 0.02), rot=rot_e, mat=mats["wood_old"], col=col, bevel=0.01)
    # Backrest stiles (-X is the back edge of the chair; chair faces +X in local space)
    for sy in (-0.18, 0.18):
        add_box(f"{prefix}_stile_{sy:+.2f}", (0.042, 0.044, 0.50),
                loc=cp(-0.19, sy, seat_z + 0.27), rot=rot_e, mat=mats["wood_dark"], col=col)
    # Two horizontal backrest slats + top rail
    for si, sz in enumerate((0.64, 0.78, 0.91)):
        add_box(f"{prefix}_slat_{si}", (0.026, 0.36, 0.075 if si == 2 else 0.055),
                loc=cp(-0.19, 0.0, sz), rot=rot_e, mat=mats["wood_old"], col=col)


def build_laid_out_dress(prefix, loc, mats, col, dress_mat=None):
    """Sculpt a recognizable 1950s Sunday dress laid flat on the master bedspread (collar, sleeves, cinched waist, pleated A-line skirt)."""
    cx, cy, cz = loc
    d_mat = dress_mat or mats["cloth_pink"]
    trim_mat = mats["cloth_cream"]

    # Sculpted draped 1950s dress body lying flat along X (shoulders at +X, flared pleated skirt at -X)
    bm = bmesh.new()
    nx, ny = 22, 14
    grid_top = []
    grid_bot = []
    for ix in range(nx + 1):
        u = ix / float(nx)  # 0 = skirt hem (-X), 1 = shoulder/collar (+X)
        x_local = -0.60 + u * 1.12
        # Iconic 1950s hourglass/A-line width profile
        if u < 0.56:
            # Flared A-line skirt narrowing smoothly up to the cinched waist (u=0.56)
            t = u / 0.56
            half_w = 0.40 * (1.0 - t) ** 0.78 + 0.145 * t
        else:
            # Fitted bodice widening from waist (0.145) to shoulders (0.22) then tapering at neck
            t = (u - 0.56) / 0.44
            half_w = 0.145 + 0.085 * math.sin(min(1.0, t * 1.15) * math.pi * 0.75)
        row_t = []
        row_b = []
        for iy in range(ny + 1):
            v = (iy / float(ny)) * 2.0 - 1.0  # -1..+1 across width
            y_local = v * half_w
            # Scoop neckline cutout at shoulder end (u > 0.88, |v| < 0.42)
            x_adj = x_local
            if u > 0.86:
                neck_dip = max(0.0, 1.0 - (v / 0.48) ** 2)
                x_adj -= neck_dip * 0.09 * ((u - 0.86) / 0.14)
            # Soft vertical skirt pleats & natural fabric thickness lying over the quilt
            pleat = 0.0
            if u < 0.58:
                skirt_env = (1.0 - u / 0.58)
                pleat = (0.018 * math.cos(v * math.pi * 5.0) + 0.008 * math.sin(v * math.pi * 3.0)) * skirt_env
            edge_drop = (1.0 - v * v) ** 0.5
            z_top = 0.016 + 0.022 * edge_drop + pleat + 0.006 * math.sin(u * 9.0 + v * 4.0)
            row_t.append(bm.verts.new(Vector((cx + x_adj, cy + y_local, cz + max(0.008, z_top)))))
            row_b.append(bm.verts.new(Vector((cx + x_adj, cy + y_local, cz + 0.002))))
        grid_top.append(row_t)
        grid_bot.append(row_b)

    for ix in range(nx):
        for iy in range(ny):
            bm.faces.new((grid_top[ix][iy], grid_top[ix + 1][iy], grid_top[ix + 1][iy + 1], grid_top[ix][iy + 1]))
            bm.faces.new((grid_bot[ix][iy + 1], grid_bot[ix + 1][iy + 1], grid_bot[ix + 1][iy], grid_bot[ix][iy]))
    # Stitch outer hem/side perimeter so mesh is closed
    for ix in range(nx):
        bm.faces.new((grid_bot[ix][0], grid_bot[ix + 1][0], grid_top[ix + 1][0], grid_top[ix][0]))
        bm.faces.new((grid_top[ix][ny], grid_top[ix + 1][ny], grid_bot[ix + 1][ny], grid_bot[ix][ny]))
    for iy in range(ny):
        bm.faces.new((grid_top[0][iy], grid_top[0][iy + 1], grid_bot[0][iy + 1], grid_bot[0][iy]))
        bm.faces.new((grid_bot[nx][iy], grid_bot[nx][iy + 1], grid_top[nx][iy + 1], grid_top[nx][iy]))
    create_mesh_obj(f"{prefix}_Body", bm, d_mat, col, smooth=True, uv_scale=2.2)

    # Short puffed 1950s sleeves laid gently out to left & right of shoulders
    for sgn, stag in ((-1, "L"), (1, "R")):
        add_box(f"{prefix}_Sleeve{stag}", (0.22, 0.24, 0.036),
                loc=(cx + 0.36, cy + sgn * 0.28, cz + 0.022),
                rot=(0.0, 0.0, sgn * -0.42), mat=d_mat, col=col, bevel=0.014, smooth=True)
        add_box(f"{prefix}_Cuff{stag}", (0.21, 0.045, 0.038),
                loc=(cx + 0.31, cy + sgn * 0.37, cz + 0.023),
                rot=(0.0, 0.0, sgn * -0.42), mat=trim_mat, col=col, bevel=0.008)

    # Crisp cream Peter Pan collar petals at neckline
    for sgn, ctag in ((-1, "L"), (1, "R")):
        add_box(f"{prefix}_Collar{ctag}", (0.11, 0.11, 0.018),
                loc=(cx + 0.44, cy + sgn * 0.085, cz + 0.036),
                rot=(0.0, 0.0, sgn * 0.38), mat=trim_mat, col=col, bevel=0.008)

    # Cinched cream fabric waist sash & small bow at u=0.56 (x_local ≈ +0.03)
    add_box(f"{prefix}_Belt", (0.065, 0.31, 0.036),
            loc=(cx + 0.03, cy, cz + 0.026), mat=trim_mat, col=col, bevel=0.01)
    add_box(f"{prefix}_BowL", (0.055, 0.08, 0.028),
            loc=(cx + 0.02, cy - 0.045, cz + 0.048), rot=(0, 0, 0.32), mat=trim_mat, col=col, bevel=0.008)
    add_box(f"{prefix}_BowR", (0.055, 0.08, 0.028),
            loc=(cx + 0.02, cy + 0.045, cz + 0.048), rot=(0, 0, -0.32), mat=trim_mat, col=col, bevel=0.008)


def build_crumpled_cloth(prefix, loc, yaw, mat, col, scale=1.0):
    """Build an organic draped cloth pile on the floor instead of a flat rectangular box."""
    c = Vector(loc)
    rot_m = Euler((0, 0, yaw), 'XYZ').to_matrix()
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=6, y_segments=6, size=0.44 * scale)
    for v in bm.verts:
        r = math.hypot(v.co.x, v.co.y) / (0.24 * scale)
        dome = max(0.0, 1.0 - r * r)
        fold = 0.018 * math.sin(v.co.x * 24.0 + v.co.y * 14.0) + 0.014 * math.cos(v.co.y * 20.0)
        z = max(0.006, 0.012 + (0.055 * dome + fold) * scale)
        v.co = c + rot_m @ Vector((v.co.x * 1.15, v.co.y * 0.88, z))
    create_mesh_obj(prefix, bm, mat, col, smooth=True, uv_scale=2.2)


def build_bunk(prefix, loc, width, length, mats, col, mattress_mat):
    """Build a 1950s bunker metal-frame bunk (single or couple size)."""
    cx, cy, cz = loc
    hw, hl = width * 0.5, length * 0.5
    # Frame posts
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_box(f"{prefix}_post_{sx}_{sy}", (0.06, 0.06, 0.72),
                    loc=(cx + sx * (hw - 0.04), cy + sy * (hl - 0.04), cz + 0.36), mat=mats["iron_dark"], col=col)
    # Frame deck
    add_box(f"{prefix}_frame", (width, length, 0.07), loc=(cx, cy, cz + 0.40), mat=mats["steel_rust"], col=col)
    # Mattress + pillow
    add_box(f"{prefix}_matt", (width - 0.08, length - 0.08, 0.16), loc=(cx, cy, cz + 0.51),
            mat=mattress_mat, col=col, bevel=0.03)
    add_box(f"{prefix}_pillow", (width * 0.62, 0.32, 0.10), loc=(cx, cy + hl - 0.28, cz + 0.62),
            mat=mats["cloth_cream"], col=col, bevel=0.025)


# ---------------------------------------------------------------------------
# 1. Hero Two-Story Farmhouse + Cellar + White Concrete Underground Bunker
# ---------------------------------------------------------------------------

def build_green_farmhouse(mats, col):
    """
    Build the complete 1950s two-story farmhouse, basement cellar, and
    deep white-concrete underground bunker in exact world coordinates.
    Blender X = [14..28], Y = [6..20]  (Three.js X = [14..28], Z = [-20..-6])
    """
    # =======================================================================
    # A. EXTERIOR TWO-STORY FARMHOUSE SHELL (Z = 0.0 .. 9.4)
    # =======================================================================
    fx0, fx1 = 14.2, 27.8
    fy0, fy1 = 6.2, 19.8
    z_f1 = 0.20
    z_f2 = 3.40
    z_roof = 6.40
    t_ext = 0.26

    # Foundation plinth around cellar perimeter (Z = -0.35 .. 0.20)
    add_wall_y("G_Found_S", fy0, fx0, fx1, -0.35, z_f1, 0.32, mats["cellar_stone"], col,
               openings=[(17.0, 19.0, -0.35, z_f1)])  # cellar stair opening
    add_wall_y("G_Found_N", fy1, fx0, fx1, -0.35, z_f1, 0.32, mats["cellar_stone"], col)
    add_wall_x("G_Found_W", fx0, fy0, fy1, -0.35, z_f1, 0.32, mats["cellar_stone"], col)
    add_wall_x("G_Found_E", fx1, fy0, fy1, -0.35, z_f1, 0.32, mats["cellar_stone"], col)

    # Exterior clapboard walls split cleanly by story (1F: z_f1..z_f2, 2F: z_f2..z_roof)
    # so 1F & 2F window/door openings NEVER overlap horizontally!
    # West wall (faces the tilled farmland & distant 4km city!):
    # - 1F Living window at Y in [8.2, 9.8], Z in [1.15, 2.35]; Front door at Y in [12.1, 13.5], Z in [0.20, 2.45]
    # - 2F Children's bedroom hero window at Y in [10.4, 12.6], Z in [4.15, 5.70]
    add_wall_x("G_ExtWall_W1", fx0, fy0, fy1, z_f1, z_f2, t_ext, mats["clapboard"], col, openings=[
        (8.2, 9.8, 1.15, 2.35),
        (12.1, 13.5, 0.20, 2.45),
    ])
    add_wall_x("G_ExtWall_W2", fx0, fy0, fy1, z_f2, z_roof, t_ext, mats["clapboard"], col, openings=[
        (10.4, 12.6, 4.15, 5.70),
    ])
    # East wall (kitchen + master bedroom shuttered windows)
    add_wall_x("G_ExtWall_E1", fx1, fy0, fy1, z_f1, z_f2, t_ext, mats["clapboard"], col, openings=[
        (9.2, 10.6, 1.25, 2.35),
    ])
    add_wall_x("G_ExtWall_E2", fx1, fy0, fy1, z_f2, z_roof, t_ext, mats["clapboard"], col, openings=[
        (9.6, 11.2, 4.25, 5.55),
    ])
    # South wall (faces cellar shelter entrance & bicycles)
    add_wall_y("G_ExtWall_S1", fy0, fx0, fx1, z_f1, z_f2, t_ext, mats["clapboard"], col, openings=[
        (23.5, 25.0, 1.25, 2.35),
    ])
    add_wall_y("G_ExtWall_S2", fy0, fx0, fx1, z_f2, z_roof, t_ext, mats["clapboard"], col, openings=[
        (24.0, 25.6, 4.25, 5.55),
    ])
    # North wall
    add_wall_y("G_ExtWall_N1", fy1, fx0, fx1, z_f1, z_f2, t_ext, mats["clapboard"], col, openings=[
        (16.4, 17.8, 1.25, 2.35),
    ])
    add_wall_y("G_ExtWall_N2", fy1, fx0, fx1, z_f2, z_roof, t_ext, mats["clapboard"], col)

    # Window frames & weathered shutters (except Children's hero window which has clear/dusty view!)
    # Children's bedroom hero window frame (West 2F: Y in [10.4, 12.6], Z in [4.15, 5.70])
    add_box("G_KidsWin_Sill", (0.36, 2.40, 0.09), loc=(fx0, 11.5, 4.12), mat=mats["wood_old"], col=col)
    add_box("G_KidsWin_Top", (0.34, 2.40, 0.10), loc=(fx0, 11.5, 5.72), mat=mats["wood_old"], col=col)
    add_box("G_KidsWin_L", (0.32, 0.10, 1.65), loc=(fx0, 10.38, 4.92), mat=mats["wood_old"], col=col)
    add_box("G_KidsWin_R", (0.32, 0.10, 1.65), loc=(fx0, 12.62, 4.92), mat=mats["wood_old"], col=col)
    add_box("G_KidsWin_MullionV", (0.06, 0.06, 1.55), loc=(fx0, 11.5, 4.92), mat=mats["wood_old"], col=col)
    add_box("G_KidsWin_MullionH", (0.06, 2.20, 0.05), loc=(fx0, 11.5, 4.92), mat=mats["wood_old"], col=col)
    # Named dusty glass pane so Three.js wipes/clears it when player uses the curtain!
    add_box("G_DustyWindowGlass", (0.02, 2.16, 1.50), loc=(fx0 + 0.02, 11.5, 4.92),
            mat=mats["dusty_window"], col=col, planar_uv='X')
    # Hanging curtains flanking the Children's window
    add_box("G_KidsCurtain_L", (0.12, 0.42, 1.72), loc=(fx0 + 0.22, 10.42, 4.95), mat=mats["cloth_cream"], col=col, bevel=0.02)
    add_box("G_KidsCurtain_R", (0.12, 0.42, 1.72), loc=(fx0 + 0.22, 12.58, 4.95), mat=mats["cloth_cream"], col=col, bevel=0.02)
    add_cyl("G_KidsCurtainRod", 0.018, 0.018, 2.65, segs=8, loc=(fx0 + 0.22, 11.5, 5.84),
            rot=(math.pi * 0.5, 0, 0), mat=mats["iron_dark"], col=col)

    # Shuttered other windows — recessed dark panes + crisp 1950s muntin crosses + ajar weathered shutters!
    other_windows = [
        (fx0, 9.0, 1.75, 'X', 1.6, 1.2, -1),
        (fx1, 9.9, 1.80, 'X', 1.4, 1.1, 1),
        (fx1, 10.4, 4.90, 'X', 1.6, 1.3, 1),
        (24.25, fy0, 1.80, 'Y', 1.5, 1.1, -1),
        (24.80, fy0, 4.90, 'Y', 1.6, 1.3, -1),
        (17.10, fy1, 1.80, 'Y', 1.4, 1.1, 1),
    ]
    for idx, (wx, wy, wz, axis, ww, wh, out_dir) in enumerate(other_windows):
        if axis == 'X':
            add_box(f"G_WinPane_{idx}", (0.12, ww + 0.04, wh + 0.04), loc=(wx, wy, wz), mat=mats["tv_screen"], col=col)
            add_box(f"G_WinFrameT_{idx}", (0.34, ww + 0.24, 0.09), loc=(wx, wy, wz + wh * 0.5 + 0.04), mat=mats["wood_trim"], col=col)
            add_box(f"G_WinFrameB_{idx}", (0.38, ww + 0.28, 0.10), loc=(wx, wy, wz - wh * 0.5 - 0.04), mat=mats["wood_trim"], col=col)
            add_box(f"G_WinMunV_{idx}", (0.20, 0.05, wh), loc=(wx + out_dir * 0.04, wy, wz), mat=mats["wood_trim"], col=col)
            add_box(f"G_WinMunH_{idx}", (0.20, ww, 0.05), loc=(wx + out_dir * 0.04, wy, wz), mat=mats["wood_trim"], col=col)
            # Weathered side shutters
            add_box(f"G_ShutterL_{idx}", (0.06, ww * 0.44, wh + 0.06), loc=(wx + out_dir * 0.16, wy - ww * 0.72, wz), rot=(0, 0, out_dir * 0.12), mat=mats["wood_dark"], col=col)
            add_box(f"G_ShutterR_{idx}", (0.06, ww * 0.44, wh + 0.06), loc=(wx + out_dir * 0.16, wy + ww * 0.72, wz), rot=(0, 0, -out_dir * 0.18), mat=mats["wood_dark"], col=col)
        else:
            add_box(f"G_WinPane_{idx}", (ww + 0.04, 0.12, wh + 0.04), loc=(wx, wy, wz), mat=mats["tv_screen"], col=col)
            add_box(f"G_WinFrameT_{idx}", (ww + 0.24, 0.34, 0.09), loc=(wx, wy, wz + wh * 0.5 + 0.04), mat=mats["wood_trim"], col=col)
            add_box(f"G_WinFrameB_{idx}", (ww + 0.28, 0.38, 0.10), loc=(wx, wy, wz - wh * 0.5 - 0.04), mat=mats["wood_trim"], col=col)
            add_box(f"G_WinMunV_{idx}", (0.05, 0.20, wh), loc=(wx, wy + out_dir * 0.04, wz), mat=mats["wood_trim"], col=col)
            add_box(f"G_WinMunH_{idx}", (ww, 0.20, 0.05), loc=(wx, wy + out_dir * 0.04, wz), mat=mats["wood_trim"], col=col)
            add_box(f"G_ShutterL_{idx}", (ww * 0.44, 0.06, wh + 0.06), loc=(wx - ww * 0.72, wy + out_dir * 0.16, wz), rot=(0, 0, -out_dir * 0.14), mat=mats["wood_dark"], col=col)
            add_box(f"G_ShutterR_{idx}", (ww * 0.44, 0.06, wh + 0.06), loc=(wx + ww * 0.72, wy + out_dir * 0.16, wz), rot=(0, 0, out_dir * 0.10), mat=mats["wood_dark"], col=col)

    # Architectural Corner Boards, Belt Course & Roof Eave Fascia (breaks boxy walls cleanly!)
    for cx_c in (fx0 - 0.08, fx1 + 0.08):
        for cy_c in (fy0 - 0.08, fy1 + 0.08):
            add_box(f"G_CornerBoard_{cx_c:.1f}_{cy_c:.1f}", (0.20, 0.20, z_roof - z_f1 + 0.2),
                    loc=(cx_c, cy_c, 0.5 * (z_f1 + z_roof)), mat=mats["wood_trim"], col=col)
    # Story belt course trim around exterior
    add_box("G_BeltW", (0.10, fy1 - fy0 + 0.3, 0.14), loc=(fx0 - 0.12, 13.0, z_f2), mat=mats["wood_trim"], col=col)
    add_box("G_BeltE", (0.10, fy1 - fy0 + 0.3, 0.14), loc=(fx1 + 0.12, 13.0, z_f2), mat=mats["wood_trim"], col=col)
    add_box("G_BeltS", (fx1 - fx0 + 0.3, 0.10, 0.14), loc=(21.0, fy0 - 0.12, z_f2), mat=mats["wood_trim"], col=col)
    add_box("G_BeltN", (fx1 - fx0 + 0.3, 0.10, 0.14), loc=(21.0, fy1 + 0.12, z_f2), mat=mats["wood_trim"], col=col)
    # Roof eave fascia beams
    add_box("G_FasciaW", (0.14, (fy1 - fy0) + 1.45, 0.22), loc=(fx0 - 0.32, 13.0, z_roof + 0.02), mat=mats["wood_dark"], col=col)
    add_box("G_FasciaE", (0.14, (fy1 - fy0) + 1.45, 0.22), loc=(fx1 + 0.32, 13.0, z_roof + 0.02), mat=mats["wood_dark"], col=col)

    # Front Door (West wall Y=12.8) + Frame + Nailed Thick Wood Planks on the INSIDE!
    add_box("G_FrontDoor", (0.12, 1.38, 2.24), loc=(fx0, 12.8, 1.32), mat=mats["wood_dark"], col=col)
    add_box("G_FrontDoorFrameT", (0.34, 1.60, 0.12), loc=(fx0, 12.8, 2.48), mat=mats["wood_trim"], col=col)
    for pi, (pz, ang) in enumerate([(0.68, 0.04), (1.16, -0.05), (1.64, 0.03), (2.06, -0.04)]):
        add_box(f"G_NailedPlank_{pi}", (0.06, 1.84, 0.16), loc=(fx0 + 0.22, 12.8, pz),
                rot=(ang, 0, 0), mat=mats["wood_plank"], col=col, bevel=0.008)

    # West Front Porch (X = 11.7..14.2, Y = 7.4..17.6) with balustrade spindles & porch ceiling beam
    add_box("G_PorchDeck", (2.6, 10.2, 0.18), loc=(12.9, 12.5, 0.11), mat=mats["wood_old"], col=col)
    add_box("G_PorchHeaderBeam", (0.18, 10.2, 0.20), loc=(11.8, 12.5, 3.06), mat=mats["wood_trim"], col=col)
    for sy in (7.8, 10.5, 14.5, 17.2):
        add_box(f"G_PorchPost_{sy:.1f}", (0.15, 0.15, 2.95), loc=(11.8, sy, 1.65), mat=mats["wood_trim"], col=col)
    add_box("G_PorchRoof", (2.95, 10.6, 0.16), loc=(12.9, 12.5, 3.16), rot=(0, -0.14, 0), mat=mats["shingles"], col=col)
    add_box("G_PorchRailS", (0.10, 2.75, 0.08), loc=(11.8, 9.15, 1.05), mat=mats["wood_trim"], col=col)
    add_box("G_PorchRailN", (0.10, 2.75, 0.08), loc=(11.8, 15.85, 1.05), mat=mats["wood_trim"], col=col)
    for sp_y in [8.2, 8.65, 9.1, 9.55, 10.0, 14.95, 15.4, 15.85, 16.3, 16.75]:
        add_box(f"G_PorchSpindle_{sp_y:.2f}", (0.05, 0.05, 0.88), loc=(11.8, sp_y, 0.60), mat=mats["wood_trim"], col=col)
    # Dead caged porch lamp beside front door
    add_cyl("G_PorchLamp", 0.08, 0.08, 0.22, segs=8, loc=(fx0 - 0.22, 13.75, 2.25), mat=mats["iron_dark"], col=col)
    # Front porch steps
    for si in range(2):
        add_box(f"G_PorchStep_{si}", (0.36, 2.2, 0.10), loc=(11.45 - si * 0.34, 12.8, 0.08 - si * 0.06), mat=mats["wood_old"], col=col)

    # Pitched Gable Roof (ridge along Y from fy0-0.6 to fy1+0.6, peak at X=21.0, Z=9.4)
    roof_len = (fy1 - fy0) + 1.4
    slope_len = math.hypot(7.4, 3.0)
    slope_ang = math.atan2(3.0, 7.4)
    add_box("G_RoofSlopeW", (slope_len, roof_len, 0.22),
            loc=(17.5, 13.0, 7.90), rot=(0, -slope_ang, 0), mat=mats["shingles"], col=col, uv_scale=0.35)
    add_box("G_RoofSlopeE", (slope_len, roof_len, 0.22),
            loc=(24.5, 13.0, 7.90), rot=(0, slope_ang, 0), mat=mats["shingles"], col=col, uv_scale=0.35)
    # Gable triangles (South & North ends)
    for gy, tag in ((fy0, "S"), (fy1, "N")):
        bm = bmesh.new()
        v0 = bm.verts.new(Vector((fx0, gy - 0.12, z_roof)))
        v1 = bm.verts.new(Vector((fx1, gy - 0.12, z_roof)))
        v2 = bm.verts.new(Vector((21.0, gy - 0.12, 9.35)))
        v3 = bm.verts.new(Vector((fx0, gy + 0.12, z_roof)))
        v4 = bm.verts.new(Vector((fx1, gy + 0.12, z_roof)))
        v5 = bm.verts.new(Vector((21.0, gy + 0.12, 9.35)))
        bm.faces.new((v0, v1, v2))
        bm.faces.new((v5, v4, v3))
        bm.faces.new((v0, v3, v5, v2))
        bm.faces.new((v1, v2, v5, v4))
        bm.faces.new((v0, v1, v4, v3))
        create_mesh_obj(f"G_Gable_{tag}", bm, mats["clapboard"], col, uv_scale=0.45)

    # Brick Chimney
    add_box("G_Chimney", (1.25, 1.25, 4.4), loc=(25.4, 16.8, 8.2), mat=mats["brick"], col=col, uv_scale=0.6)
    add_box("G_ChimneyCap", (1.42, 1.42, 0.14), loc=(25.4, 16.8, 10.42), mat=mats["cellar_stone"], col=col)

    # =======================================================================
    # B. BASEMENT SHELTER ENTRANCE, TORN DOOR, BIKES & BOY'S CLOTHES
    # =======================================================================
    # Concrete bulkhead curb walls (X = 16.9 and 19.1, Y = 2.7..6.2)
    for cx, tag in ((16.90, "L"), (19.10, "R")):
        bm = bmesh.new()
        # Sloped trapezoid wall rising toward the house
        pts = [
            Vector((cx - 0.14, 2.7, -0.30)), Vector((cx + 0.14, 2.7, -0.30)),
            Vector((cx + 0.14, 6.3, -0.30)), Vector((cx - 0.14, 6.3, -0.30)),
            Vector((cx - 0.14, 2.7, 0.24)), Vector((cx + 0.14, 2.7, 0.24)),
            Vector((cx + 0.14, 6.3, 0.96)), Vector((cx - 0.14, 6.3, 0.96)),
        ]
        vs = [bm.verts.new(p) for p in pts]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([vs[i] for i in f])
        create_mesh_obj(f"G_ShelterCurb_{tag}", bm, mats["cellar_stone"], col, uv_scale=0.6)

    # Concrete stairwell side retaining walls below grade (Z = -3.4 .. 0.0); South end stops below step 0 so entry is open!
    add_box("G_StairRetainL", (0.24, 3.8, 3.6), loc=(16.90, 4.5, -1.7), mat=mats["cellar_stone"], col=col)
    add_box("G_StairRetainR", (0.24, 3.8, 3.6), loc=(19.10, 4.5, -1.7), mat=mats["cellar_stone"], col=col)
    add_box("G_StairRetainS", (2.44, 0.24, 3.1), loc=(18.00, 2.65, -1.95), mat=mats["cellar_stone"], col=col)

    # 12 Concrete Steps descending from (Y=2.85, Z=-0.05) to (Y=6.45, Z=-3.40) — lighter worn concrete so boy's clothes pop!
    num_csteps = 12
    for i in range(num_csteps):
        sy = 2.95 + i * 0.30
        sz = -0.22 - i * 0.285
        add_box(f"G_CellarStep_{i}", (1.96, 0.34, 0.32), loc=(18.0, sy, sz), mat=mats["cellar_steps"], col=col)

    # Right bulkhead door intact, flung wide open against right curb
    add_box("G_ShelterDoorR", (1.02, 3.65, 0.09), loc=(19.55, 4.5, 0.65),
            rot=(0.19, 1.32, 0.0), mat=mats["wood_plank"], col=col, bevel=0.01)
    # Left bulkhead door TORN OFF lying splintered in the grass beside the entrance!
    add_box("G_ShelterDoorL_Torn", (1.00, 3.55, 0.09), loc=(14.9, 3.9, 0.06),
            rot=(0.03, -0.05, 0.58), mat=mats["wood_plank"], col=col, bevel=0.01)
    # Splintered wood fragments near torn hinges
    for si, (sx, sy, rotz) in enumerate([(16.75, 4.8, 0.3), (16.55, 4.2, -0.6), (16.25, 3.6, 1.1)]):
        add_box(f"G_Splinter_{si}", (0.42, 0.08, 0.03), loc=(sx, sy, 0.04), rot=(0, 0, rotz), mat=mats["wood_plank"], col=col)

    # Boy's Clothes arranged in descending order on the stairs (shoes -> shirt!)
    # 1. Small boy's shoes at top step (step 1)
    add_box("G_BoyShoeL", (0.11, 0.22, 0.09), loc=(17.82, 3.22, -0.32), rot=(0, 0, 0.14), mat=mats["wood_dark"], col=col, bevel=0.015)
    add_box("G_BoyShoeR", (0.11, 0.22, 0.09), loc=(18.06, 3.24, -0.32), rot=(0, 0, -0.08), mat=mats["wood_dark"], col=col, bevel=0.015)
    # 2. Socks (step 3)
    add_box("G_BoySockL", (0.09, 0.18, 0.03), loc=(17.86, 3.84, -0.89), rot=(0, 0, 0.25), mat=mats["cloth_cream"], col=col)
    add_box("G_BoySockR", (0.09, 0.18, 0.03), loc=(18.10, 3.86, -0.89), rot=(0, 0, -0.18), mat=mats["cloth_cream"], col=col)
    # 3. Boy's jeans/trousers folded down steps 5-6
    add_box("G_BoyPantsL", (0.16, 0.52, 0.05), loc=(17.86, 4.55, -1.46), rot=(0.45, 0, 0.06), mat=mats["cloth_blue"], col=col, bevel=0.01)
    add_box("G_BoyPantsR", (0.16, 0.52, 0.05), loc=(18.08, 4.55, -1.46), rot=(0.45, 0, -0.05), mat=mats["cloth_blue"], col=col, bevel=0.01)
    # 4. Belt (step 7)
    add_box("G_BoyBelt", (0.44, 0.05, 0.03), loc=(18.0, 5.05, -2.02), rot=(0, 0, 0.15), mat=mats["wood_dark"], col=col)
    # 5. Boy's plaid button shirt at bottom steps (step 9-10)
    add_box("G_BoyShirtBody", (0.42, 0.48, 0.05), loc=(17.98, 5.75, -2.60), rot=(0.35, 0, -0.08), mat=mats["cloth_plaid"], col=col, bevel=0.01)
    add_box("G_BoyShirtSleeveL", (0.28, 0.12, 0.04), loc=(17.64, 5.68, -2.58), rot=(0.25, 0, 0.45), mat=mats["cloth_plaid"], col=col)
    add_box("G_BoyShirtSleeveR", (0.28, 0.12, 0.04), loc=(18.32, 5.70, -2.58), rot=(0.25, 0, -0.35), mat=mats["cloth_plaid"], col=col)

    # Two Children's Bicycles (Boy's & Girl's) leaning against house near shelter doors!
    build_bicycle("G_BikeBoy", (20.65, 5.75, 0.02), yaw=0.08, tilt_x=-0.22, frame_mat=mats["bike_boy"], mats=mats, col=col, step_through=False)
    build_bicycle("G_BikeGirl", (22.05, 5.72, 0.02), yaw=-0.12, tilt_x=-0.24, frame_mat=mats["bike_girl"], mats=mats, col=col, step_through=True)

    # =======================================================================
    # C. FARMHOUSE CELLAR (Z = -3.40 .. -0.35, X = 14.4..27.6, Y = 6.4..19.6)
    # =======================================================================
    zc0, zc1 = -3.40, -0.35
    cx0, cx1, cy0, cy1 = 14.4, 27.6, 6.4, 19.6

    # Cellar Floor with cutout for the white concrete shaft at (20.5, 14.5), size 1.24x1.24
    add_slab_with_hole("G_CellarFloor", cx0, cx1, cy0, cy1, zc0 - 0.15, 0.30, mats["cellar_floor"], col,
                       hole=(19.88, 21.12, 13.88, 15.12))
    # Cellar Walls
    add_wall_y("G_CellarW_S", cy0, cx0, cx1, zc0, zc1, 0.28, mats["cellar_stone"], col,
               openings=[(17.0, 19.0, zc0, -0.80)])  # cellar stairs doorway
    add_wall_y("G_CellarW_N", cy1, cx0, cx1, zc0, zc1, 0.28, mats["cellar_stone"], col)
    add_wall_x("G_CellarW_W", cx0, cy0, cy1, zc0, zc1, 0.28, mats["cellar_stone"], col)
    add_wall_x("G_CellarW_E", cx1, cy0, cy1, zc0, zc1, 0.28, mats["cellar_stone"], col)

    # Support beams & timber posts
    for bx in (17.5, 21.0, 24.5):
        add_box(f"G_CellarBeam_{bx:.1f}", (0.24, cy1 - cy0, 0.26), loc=(bx, 13.0, zc1 - 0.13), mat=mats["wood_dark"], col=col)
    for px, py in [(17.5, 10.5), (17.5, 16.0), (24.5, 16.0)]:
        add_box(f"G_CellarPost_{px:.1f}_{py:.1f}", (0.22, 0.22, zc1 - zc0), loc=(px, py, 0.5 * (zc0 + zc1)), mat=mats["wood_dark"], col=col)

    # Broken hanging light fixtures swaying gently from beams (named so Three.js sways them!)
    for li, (lx, ly) in enumerate([(19.2, 11.2), (22.6, 15.6)]):
        # Anchor pivot at beam height; cable + shade below
        add_cyl(f"G_CellarLamp{li+1}_Cord", 0.012, 0.012, 0.72, segs=6, loc=(lx, ly, zc1 - 0.42), mat=mats["iron_dark"], col=col)
        add_cyl(f"G_CellarLamp{li+1}", 0.16, 0.06, 0.14, segs=10, loc=(lx, ly, zc1 - 0.80), mat=mats["steel_rust"], col=col)
        add_shoulder_ball(f"G_CellarLamp{li+1}_Bulb", (lx, ly, zc1 - 0.86), radius=0.045, mat=mats["lamp_dead"], col=col)

    # Wooden shelves lining the far wall (North wall Y=19.1) packed with unidentified canned goods!
    rng = random.Random(9302)
    for sx in (16.4, 19.2, 22.0, 24.8):
        # Shelf uprights
        for dx in (-1.1, 1.1):
            add_box(f"G_ShelfPost_{sx:.1f}_{dx:.1f}", (0.08, 0.52, 2.25), loc=(sx + dx, 19.15, zc0 + 1.12), mat=mats["wood_trim"], col=col)
        # 4 shelf planks + cans
        for si, shz in enumerate([0.38, 0.96, 1.54, 2.08]):
            add_box(f"G_ShelfPlank_{sx:.1f}_{si}", (2.30, 0.52, 0.05), loc=(sx, 19.15, zc0 + shz), mat=mats["wood_trim"], col=col)
            for ci in range(7):
                if rng.random() < 0.22:
                    continue
                can_x = sx - 0.92 + ci * 0.30 + rng.uniform(-0.04, 0.04)
                can_y = 19.12 + rng.uniform(-0.10, 0.08)
                can_h = rng.uniform(0.14, 0.22)
                can_r = rng.uniform(0.045, 0.065)
                can_mat = mats["steel_rust"] if rng.random() < 0.65 else mats["chrome_50s"]
                add_cyl(f"G_Can_{sx:.0f}_{si}_{ci}", can_r, can_r, can_h, segs=8,
                        loc=(can_x, can_y, zc0 + shz + 0.025 + can_h * 0.5), mat=can_mat, col=col)

    # Clumped, claylike dark dirt surrounding the submarine metal floor hatch at (20.5, 14.5)
    # Recessed square iron bulkhead collar plate bridging the concrete shaft cleanly under the round rim
    add_slab_with_hole("G_HatchCollarPlate", 19.62, 21.38, 13.62, 15.38, zc0 + 0.025, 0.06, mats["steel_rust"], col,
                       hole=(19.95, 21.05, 13.95, 15.05))
    for di in range(18):
        ang = (2.0 * math.pi * di) / 18.0 + rng.uniform(-0.12, 0.12)
        rad = rng.uniform(0.78, 1.28)
        sz = rng.uniform(0.18, 0.36)
        add_box(f"G_ClayClump_{di}", (sz * 1.45, sz * 1.25, sz * 0.42),
                loc=(20.5 + math.cos(ang) * rad, 14.5 + math.sin(ang) * rad, zc0 + sz * 0.14),
                rot=(rng.uniform(-0.18, 0.18), rng.uniform(-0.18, 0.18), ang),
                mat=mats["clay_dirt"], col=col, bevel=0.05)
    # Metal submarine-style bulkhead hatch ring + hinged lid (G_BunkerHatchLid) with turn wheel!
    add_torus_ring("G_HatchRim", major_r=0.72, minor_r=0.09, major_segs=16, minor_segs=6,
                   loc=(20.5, 14.5, zc0 + 0.05), mat=mats["hatch_chipped"], col=col)
    # Build hinged hatch lid + wheel as a SINGLE merged mesh whose origin is at the rear hinge (20.5, 15.22, zc0+0.12)!
    # That way Three.js simply rotates G_BunkerHatchLid.rotation.x to swing the hatch wide open!
    bm_hatch = bmesh.new()
    # Circular heavy steel bulkhead plate centered at local (0, -0.72, 0)
    ret_cyl = bmesh.ops.create_cone(bm_hatch, cap_ends=True, cap_tris=False, segments=16,
                                    radius1=0.70, radius2=0.68, depth=0.09)
    bmesh.ops.translate(bm_hatch, verts=ret_cyl["verts"], vec=Vector((0.0, -0.72, 0.0)))
    # Turn-wheel hub
    ret_hub = bmesh.ops.create_cone(bm_hatch, cap_ends=True, cap_tris=False, segments=10,
                                    radius1=0.07, radius2=0.06, depth=0.16)
    bmesh.ops.translate(bm_hatch, verts=ret_hub["verts"], vec=Vector((0.0, -0.72, 0.10)))
    # Turn-wheel rim & 4 spokes
    for sp in range(4):
        sa = sp * (math.pi * 0.5)
        ret_sp = bmesh.ops.create_cube(bm_hatch, size=1.0)
        bmesh.ops.scale(bm_hatch, vec=Vector((0.46, 0.035, 0.035)), verts=ret_sp["verts"])
        bmesh.ops.rotate(bm_hatch, cent=Vector((0, 0, 0)), matrix=Euler((0, 0, sa), 'XYZ').to_matrix(), verts=ret_sp["verts"])
        bmesh.ops.translate(bm_hatch, verts=ret_sp["verts"], vec=Vector((0.0, -0.72, 0.18)))
    for seg in range(12):
        a0 = (2.0 * math.pi * seg) / 12.0
        a1 = (2.0 * math.pi * (seg + 1)) / 12.0
        am = 0.5 * (a0 + a1)
        ret_r = bmesh.ops.create_cube(bm_hatch, size=1.0)
        bmesh.ops.scale(bm_hatch, vec=Vector((0.14, 0.04, 0.04)), verts=ret_r["verts"])
        bmesh.ops.rotate(bm_hatch, cent=Vector((0, 0, 0)), matrix=Euler((0, 0, am + math.pi * 0.5), 'XYZ').to_matrix(), verts=ret_r["verts"])
        bmesh.ops.translate(bm_hatch, verts=ret_r["verts"], vec=Vector((math.cos(am) * 0.24, -0.72 + math.sin(am) * 0.24, 0.18)))
    create_mesh_obj("G_BunkerHatchLid", bm_hatch, mats["hatch_chipped"], col,
                    loc=(20.5, 15.22, zc0 + 0.10), uv_scale=1.2)

    # Straight vertical wooden cellar ladder anchored cleanly to the North rim of the Kitchen ceiling hatch at (25.0, 10.0)
    # Framed wooden ceiling collar around the underside of the 1.24x1.24 hatch opening (X=24.38..25.62, Y=9.38..10.62)
    add_box("G_KitchenHatchCollarN", (1.36, 0.10, 0.22), loc=(25.0, 10.65, z_f1 - 0.16), mat=mats["wood_dark"], col=col)
    add_box("G_KitchenHatchCollarS", (1.36, 0.10, 0.22), loc=(25.0, 9.35, z_f1 - 0.16), mat=mats["wood_dark"], col=col)
    add_box("G_KitchenHatchCollarW", (0.10, 1.24, 0.22), loc=(24.35, 10.0, z_f1 - 0.16), mat=mats["wood_dark"], col=col)
    add_box("G_KitchenHatchCollarE", (0.10, 1.24, 0.22), loc=(25.65, 10.0, z_f1 - 0.16), mat=mats["wood_dark"], col=col)
    # Dead-straight vertical side rails resting squarely on the cellar floor & bolted to the North hatch collar!
    lad_h = (z_f1 - 0.06) - zc0
    lad_zc = zc0 + lad_h * 0.5
    for sx in (24.56, 25.44):
        add_box(f"G_KitchenLadderRail_{sx:.2f}", (0.075, 0.085, lad_h), loc=(sx, 10.52, lad_zc),
                rot=(0.0, 0.0, 0.0), mat=mats["wood_old"], col=col)
        add_box(f"G_KitchenLadderBracket_{sx:.2f}", (0.09, 0.14, 0.06), loc=(sx, 10.58, z_f1 - 0.14),
                mat=mats["iron_dark"], col=col)
    for ri in range(10):
        rz = zc0 + 0.30 + ri * 0.32
        add_box(f"G_KitchenLadderRung_{ri}", (0.86, 0.065, 0.045), loc=(25.0, 10.52, rz), mat=mats["wood_plank"], col=col)

    # =======================================================================
    # D. WHITE CONCRETE SHAFT & UNDERGROUND BUNKER (Z = -14.50 .. -11.50)
    # =======================================================================
    zb0, zb1 = -14.50, -11.50
    bx0, bx1, by0, by1 = 17.0, 25.0, 11.5, 18.5

    # White concrete vertical shaft walls (X=19.88..21.12, Y=13.88..15.12, Z=-11.50..-3.40)
    sh_z0, sh_z1 = zb1, zc0
    sh_h = sh_z1 - sh_z0
    sh_zc = 0.5 * (sh_z0 + sh_z1)
    add_box("G_ShaftW_W", (0.22, 1.48, sh_h), loc=(19.77, 14.5, sh_zc), mat=mats["white_bunker"], col=col, uv_scale=0.5)
    add_box("G_ShaftW_E", (0.22, 1.48, sh_h), loc=(21.23, 14.5, sh_zc), mat=mats["white_bunker"], col=col, uv_scale=0.5)
    add_box("G_ShaftW_S", (1.48, 0.22, sh_h), loc=(20.5, 13.77, sh_zc), mat=mats["white_bunker"], col=col, uv_scale=0.5)
    add_box("G_ShaftW_N", (1.48, 0.22, sh_h), loc=(20.5, 15.23, sh_zc), mat=mats["white_bunker"], col=col, uv_scale=0.5)

    # Iron ladder descending the entire white concrete shaft (from -3.5 down to -14.4)
    for lx in (20.22, 20.78):
        add_cyl(f"G_BunkerLadderRail_{lx:.2f}", 0.022, 0.022, 10.9, segs=6, loc=(lx, 15.02, -9.0), mat=mats["iron_dark"], col=col)
    for ri in range(34):
        rz = -14.25 + ri * 0.32
        add_cyl(f"G_BunkerLadderRung_{ri}", 0.015, 0.015, 0.56, segs=6, loc=(20.5, 15.02, rz),
                rot=(0, math.pi * 0.5, 0), mat=mats["steel_rust"], col=col)

    # Bunker Floor, Ceiling (with shaft cutout), and White Concrete Walls
    add_box("G_BunkerFloor", (bx1 - bx0, by1 - by0, 0.24), loc=(21.0, 15.0, zb0 - 0.12), mat=mats["white_bunker"], col=col, uv_scale=0.4)
    add_slab_with_hole("G_BunkerCeil", bx0, bx1, by0, by1, zb1 + 0.12, 0.24, mats["white_bunker"], col,
                       hole=(19.88, 21.12, 13.88, 15.12))
    add_wall_y("G_BunkerW_S", by0, bx0, bx1, zb0, zb1, 0.26, mats["white_bunker"], col)
    add_wall_y("G_BunkerW_N", by1, bx0, bx1, zb0, zb1, 0.26, mats["white_bunker"], col)
    add_wall_x("G_BunkerW_W", bx0, by0, by1, zb0, zb1, 0.26, mats["white_bunker"], col)
    add_wall_x("G_BunkerW_E", bx1, by0, by1, zb0, zb1, 0.26, mats["white_bunker"], col)

    # Bunker overhead caged bulb
    add_cyl("G_BunkerBulbFixture", 0.10, 0.14, 0.16, segs=8, loc=(21.0, 16.4, zb1 - 0.10), mat=mats["iron_dark"], col=col)
    add_shoulder_ball("G_BunkerBulb", (21.0, 16.4, zb1 - 0.20), radius=0.07, mat=mats["bunker_bulb"], col=col)

    # Three Bunks (1 couple bunk + 2 single bunks)
    build_bunk("G_BunkCouple", (18.2, 16.9, zb0), width=1.65, length=2.10, mats=mats, col=col, mattress_mat=mats["cloth_green"])
    build_bunk("G_BunkSingle1", (18.0, 13.4, zb0), width=1.05, length=2.05, mats=mats, col=col, mattress_mat=mats["cloth_blue"])
    build_bunk("G_BunkSingle2", (23.8, 17.0, zb0), width=1.05, length=2.05, mats=mats, col=col, mattress_mat=mats["cloth_pink"])

    # Three Desiccated/Skeletal Remains (2 curled on bunks, 1 slumped on the floor beside revolver & diary!)
    build_skeleton("G_SkelWife", (18.25, 16.95, zb0 + 0.58), yaw=0.05, mats=mats, col=col, scale=0.96, pose="lying", cloth_mat=mats["cloth_pink"])
    build_skeleton("G_SkelChild", (18.00, 13.40, zb0 + 0.58), yaw=-0.06, mats=mats, col=col, scale=0.72, pose="lying", cloth_mat=mats["cloth_blue"])
    build_skeleton("G_SkelFather", (21.4, 16.4, zb0 + 0.02), yaw=0.85, mats=mats, col=col, scale=1.0, pose="floor", cloth_mat=mats["cloth_plaid"])

    # Empty Six-Shooter Revolver + 3 Spent Brass Casings beside floor skeleton!
    add_box("G_RevolverBody", (0.24, 0.04, 0.08), loc=(22.05, 16.05, zb0 + 0.03), rot=(0, 0, -0.42), mat=mats["iron_dark"], col=col)
    add_cyl("G_RevolverCyl", 0.032, 0.032, 0.06, segs=8, loc=(22.02, 16.07, zb0 + 0.04), rot=(0, math.pi * 0.5, -0.42), mat=mats["steel_rust"], col=col)
    add_box("G_RevolverGrip", (0.07, 0.038, 0.11), loc=(21.93, 16.12, zb0 + 0.03), rot=(0, 0.4, -0.42), mat=mats["wood_dark"], col=col)
    for ci, (cx, cy, r_z) in enumerate([(22.24, 16.22, 0.5), (22.36, 15.88, 1.4), (21.84, 15.72, -0.8)]):
        add_cyl(f"G_Casing_{ci}", 0.009, 0.009, 0.036, segs=6, loc=(cx, cy, zb0 + 0.012),
                rot=(math.pi * 0.5, 0, r_z), mat=mats["brass"], col=col)

    # Bound Book (Herverf Jakulsiv's Diary) on the other side of the floor skeleton (pickable!)
    add_box("G_BoundBook", (0.22, 0.28, 0.055), loc=(20.55, 16.75, zb0 + 0.03),
            rot=(0, 0, 0.28), mat=mats["book_leather"], col=col, bevel=0.008)

    # Waste container near hatch bottom overflowing with 'Cereal' boxes!
    add_cyl("G_WasteBin", 0.34, 0.38, 0.72, segs=10, loc=(19.15, 14.85, zb0 + 0.36), mat=mats["steel_rust"], col=col)
    cereal_spots = [
        (19.12, 14.80, zb0 + 0.74, (0.22, -0.15, 0.4)),
        (19.26, 14.94, zb0 + 0.78, (-0.18, 0.28, 1.1)),
        (18.78, 15.18, zb0 + 0.16, (0.0, 0.0, 0.6)),
        (19.58, 15.22, zb0 + 0.05, (math.pi * 0.5, 0.0, -0.5)),
    ]
    for ci, (x, y, z, r) in enumerate(cereal_spots):
        add_box(f"G_CerealBox_{ci}", (0.22, 0.09, 0.30), loc=(x, y, z), rot=r, mat=mats["cereal"], col=col, planar_uv='Y')

    # Desk with Clipped Newspaper Articles + Warm 1950s Desk Lamp + Water Bottles (echoing Blue Room 2 shelter!)
    add_box("G_BunkerDeskTop", (0.95, 1.65, 0.07), loc=(24.35, 14.3, zb0 + 0.76), mat=mats["wood_old"], col=col)
    for dy in (-0.72, 0.72):
        add_box(f"G_BunkerDeskLeg_{dy:.2f}", (0.85, 0.08, 0.74), loc=(24.35, 14.3 + dy, zb0 + 0.37), mat=mats["wood_dark"], col=col)
    add_box("G_NewspaperClippings", (0.42, 0.56, 0.018), loc=(24.28, 14.25, zb0 + 0.805),
            rot=(0, 0, -0.16), mat=mats["newspaper"], col=col, planar_uv='Z')
    # Vintage gooseneck desk lamp on bunker desk (warm chiaroscuro pool!)
    add_cyl("G_BunkerLampBase", 0.09, 0.11, 0.04, segs=8, loc=(24.55, 14.88, zb0 + 0.81), mat=mats["iron_dark"], col=col)
    add_cyl("G_BunkerLampStem", 0.015, 0.015, 0.40, segs=6, loc=(24.55, 14.88, zb0 + 1.00), rot=(0.18, -0.15, 0), mat=mats["brass"], col=col)
    add_cyl("G_BunkerLampShade", 0.12, 0.05, 0.14, segs=8, loc=(24.44, 14.78, zb0 + 1.18), rot=(0.45, -0.35, 0), mat=mats["bike_boy"], col=col)
    add_shoulder_ball("G_BunkerLampBulb", (24.42, 14.76, zb0 + 1.14), radius=0.04, mat=mats["desk_lamp_glow"], col=col)
    # Dried glass water bottles on the bunker desk
    for bi, (bx, by) in enumerate([(24.50, 13.72), (24.34, 13.84)]):
        add_cyl(f"G_BunkerBottle_{bi}", 0.045, 0.045, 0.24, segs=8, loc=(bx, by, zb0 + 0.91), mat=mats["glass_bottle"], col=col)
        add_cyl(f"G_BunkerBottleNeck_{bi}", 0.018, 0.022, 0.07, segs=6, loc=(bx, by, zb0 + 1.06), mat=mats["glass_bottle"], col=col)
    # Corkboard pinned on East wall above bunker desk
    add_box("G_BunkerBoardFrame", (0.05, 1.15, 0.78), loc=(24.84, 14.3, zb0 + 1.65), mat=mats["wood_dark"], col=col)
    add_box("G_BunkerBoardPaper", (0.06, 0.42, 0.52), loc=(24.82, 14.18, zb0 + 1.65), mat=mats["newspaper"], col=col, planar_uv='X')

    # Trash bags with clothing & 1950s children's toys lined against South bunker wall (Y=12.1)
    for ti, tx in enumerate([19.4, 20.3, 21.3, 22.3, 23.2]):
        rad = 0.34 + (ti % 2) * 0.06
        add_cyl(f"G_TrashBag_{ti}", rad, rad * 0.55, 0.62, segs=8, loc=(tx, 12.15, zb0 + 0.31), mat=mats["trash_bag"], col=col)
    # 1950s toys spilling beside the bags (wooden blocks, toy truck, tin robot)
    add_box("G_ToyBlock1", (0.10, 0.10, 0.10), loc=(21.75, 12.70, zb0 + 0.05), rot=(0, 0, 0.4), mat=mats["bike_boy"], col=col)
    add_box("G_ToyBlock2", (0.10, 0.10, 0.10), loc=(21.92, 12.64, zb0 + 0.05), rot=(0, 0, -0.2), mat=mats["bike_girl"], col=col)
    add_box("G_ToyTruckBody", (0.28, 0.14, 0.11), loc=(22.55, 12.78, zb0 + 0.07), rot=(0, 0, 0.6), mat=mats["bike_boy"], col=col)
    add_box("G_ToyRobot", (0.11, 0.08, 0.24), loc=(20.85, 12.68, zb0 + 0.12), rot=(0, 0, -0.5), mat=mats["chrome_50s"], col=col)

    # Anachronistic Ethernet Wall Jack forced off the wall by oozing amber substance!
    # Mounted cleanly on the South bunker concrete wall inner face (Y=11.63, X=21.35, Z=zb0+1.26)
    # Recessed dark wall cavity behind the faceplate so when WallBlob forces the plate off it visibly oozes from the hole!
    add_box("G_EthernetSocketHole", (0.11, 0.025, 0.16), loc=(21.35, 11.64, zb0 + 1.26), mat=mats["iron_dark"], col=col)
    add_box("G_EthernetPlate", (0.15, 0.036, 0.21), loc=(21.35, 11.675, zb0 + 1.26),
            rot=(-0.18, 0.05, 0.0), mat=mats["cloth_cream"], col=col)
    add_box("G_EthernetPort", (0.048, 0.030, 0.048), loc=(21.35, 11.70, zb0 + 1.25), mat=mats["iron_dark"], col=col)

    # =======================================================================
    # E. FIRST FLOOR — 1950s KITCHEN, LIVING ROOM & STAIRCASE (Z = 0.20..3.20)
    # =======================================================================
    # 1F Floor Slab with cutout for Kitchen Floor Hatch at (25.0, 10.0), hole 1.24x1.24
    add_slab_with_hole("G_Floor1_Kitchen", 21.5, fx1 - 0.1, fy0 + 0.1, fy1 - 0.1, z_f1 - 0.10, 0.22,
                       mats["kitchen_lino"], col, hole=(24.38, 25.62, 9.38, 10.62))
    add_box("G_Floor1_Living", (21.5 - (fx0 + 0.1), (fy1 - fy0) - 0.2, 0.22),
            loc=(0.5 * (fx0 + 0.1 + 21.5), 13.0, z_f1 - 0.10), mat=mats["wood_floor"], col=col, uv_scale=0.45)

    # Named hinged Kitchen Floor Hatch (pivots at Y = 10.62!)
    bm_kh = bmesh.new()
    ret_kh = bmesh.ops.create_cube(bm_kh, size=1.0)
    bmesh.ops.scale(bm_kh, vec=Vector((1.28, 1.28, 0.08)), verts=ret_kh["verts"])
    bmesh.ops.translate(bm_kh, verts=ret_kh["verts"], vec=Vector((0.0, -0.64, 0.0)))
    create_mesh_obj("G_KitchenFloorHatch", bm_kh, mats["wood_plank"], col, loc=(25.0, 10.62, z_f1 + 0.04))

    # Continuous unbroken interior partition wall separating Living Room (West) from Kitchen & Staircase (East) at X = 21.65
    # Runs seamlessly from South exterior wall (fy0+0.1) all the way to North exterior wall (fy1-0.1) with zero gaps!
    add_wall_x("G_Part1F_KitLiv", 21.65, fy0 + 0.1, fy1 - 0.1, z_f1, z_f2, 0.18, mats["wallpaper_living"], col,
               openings=[(8.4, 11.4, z_f1, z_f1 + 2.55)])
    # Finished wooden archway jambs, header lintel trim & baseboards along Living/Kitchen partition wall
    add_box("G_Part1F_ArchJambS", (0.22, 0.08, 2.58), loc=(21.65, 8.40, z_f1 + 1.29), mat=mats["wood_dark"], col=col)
    add_box("G_Part1F_ArchJambN", (0.22, 0.08, 2.58), loc=(21.65, 11.40, z_f1 + 1.29), mat=mats["wood_dark"], col=col)
    add_box("G_Part1F_ArchHead", (0.23, 3.12, 0.10), loc=(21.65, 9.90, z_f1 + 2.56), mat=mats["wood_dark"], col=col)
    add_box("G_Part1F_BaseS", (0.22, 2.12, 0.14), loc=(21.65, 7.34, z_f1 + 0.07), mat=mats["wood_dark"], col=col)
    add_box("G_Part1F_BaseN", (0.22, 8.32, 0.14), loc=(21.65, 15.56, z_f1 + 0.07), mat=mats["wood_dark"], col=col)
    # Interior wallpaper linings for 1F living room
    add_box("G_RugLiving", (3.8, 4.6, 0.02), loc=(17.6, 13.4, z_f1 + 0.01), mat=mats["cloth_plaid"], col=col)

    # --- 1950s Kitchen Props ---
    # Countertops along East wall (X=27.0, Y=6.6..11.4) & South wall (Y=6.8, X=22.4..27.4)
    add_box("G_KitCounterE", (0.85, 4.8, 0.90), loc=(27.15, 9.0, z_f1 + 0.45), mat=mats["wood_old"], col=col)
    add_box("G_KitCounterS", (4.8, 0.85, 0.90), loc=(24.8, 6.85, z_f1 + 0.45), mat=mats["wood_old"], col=col)
    add_box("G_KitCabinetsE", (0.48, 4.6, 0.85), loc=(27.32, 9.0, z_f1 + 2.15), mat=mats["wood_old"], col=col)
    # 1950s Stove (X=27.0, Y=11.8)
    add_box("G_KitStove", (0.88, 0.96, 0.92), loc=(27.10, 11.9, z_f1 + 0.46), mat=mats["fridge_enamel"], col=col, bevel=0.03)
    for bx in (26.9, 27.25):
        for by in (11.65, 12.15):
            add_cyl(f"G_Burner_{bx:.1f}_{by:.1f}", 0.11, 0.11, 0.03, segs=8, loc=(bx, by, z_f1 + 0.94), mat=mats["iron_dark"], col=col)
    # 1950s Rounded Enamel Refrigerator STANDING WIDE OPEN with spoiled food! (X=27.05, Y=13.5, front opening at X=26.60)
    # Built as a TRUE hollow 5-wall recessed cabinet (zero clipping solid box!) with physical chrome hinges!
    fx_c, fy_c, fz0 = 27.05, 13.50, z_f1
    fw, fd, fh = 0.88, 1.00, 1.88
    wall_t = 0.09
    # Back wall (East), Left wall (South, Y=13.0), Right wall (North, Y=14.0), Bottom plinth, Rounded Top crown
    add_box("G_FridgeBack", (wall_t, fd, fh), loc=(fx_c + fw * 0.5 - wall_t * 0.5, fy_c, fz0 + fh * 0.5), mat=mats["fridge_enamel"], col=col, bevel=0.02)
    add_box("G_FridgeSideS", (fw, wall_t, fh), loc=(fx_c, fy_c - fd * 0.5 + wall_t * 0.5, fz0 + fh * 0.5), mat=mats["fridge_enamel"], col=col, bevel=0.02)
    add_box("G_FridgeSideN", (fw, wall_t, fh), loc=(fx_c, fy_c + fd * 0.5 - wall_t * 0.5, fz0 + fh * 0.5), mat=mats["fridge_enamel"], col=col, bevel=0.02)
    add_box("G_FridgeBottom", (fw, fd, 0.24), loc=(fx_c, fy_c, fz0 + 0.12), mat=mats["fridge_enamel"], col=col, bevel=0.02)
    add_box("G_FridgeTop", (fw + 0.02, fd + 0.02, 0.18), loc=(fx_c, fy_c, fz0 + fh - 0.07), mat=mats["fridge_enamel"], col=col, bevel=0.06, smooth=True)
    # Dark stained inner cavity back liner
    add_box("G_FridgeInnerBack", (0.03, fd - wall_t * 2.0, fh - 0.36), loc=(fx_c + fw * 0.5 - wall_t - 0.015, fy_c, fz0 + 0.98), mat=mats["iron_dark"], col=col)
    # Chrome barrel hinges anchored physically on front-south corner (X=26.60, Y=13.00)
    hinge_x, hinge_y = fx_c - fw * 0.5, fy_c - fd * 0.5 + 0.01
    for hz in (0.36, 1.56):
        add_cyl(f"G_FridgeHinge_{hz:.2f}", 0.022, 0.022, 0.09, segs=8, loc=(hinge_x, hinge_y, fz0 + hz), mat=mats["chrome_50s"], col=col)
    # Properly hinged Door built with origin at (0, 0) on the hinge edge, swung wide open +1.85 rad (106 deg) outward into kitchen!
    door_ang = 1.85
    door_m = Euler((0, 0, door_ang), 'XYZ').to_matrix()
    def fdp(lx, ly, lz):
        return Vector((hinge_x, hinge_y, fz0)) + door_m @ Vector((lx, ly, lz))
    # Main rounded door slab (extends along local +Y from 0..fd, thick 0.09 along -X)
    add_box("G_FridgeDoor", (0.09, fd, fh - 0.08), loc=fdp(-0.045, fd * 0.5, fh * 0.5),
            rot=(0, 0, door_ang), mat=mats["fridge_enamel"], col=col, bevel=0.03, smooth=True)
    # Dark rubber gasket seal + interior butter rack bar mounted on the inside face of the door
    add_box("G_FridgeGasket", (0.02, fd - 0.08, fh - 0.16), loc=fdp(0.005, fd * 0.5, fh * 0.5),
            rot=(0, 0, door_ang), mat=mats["iron_dark"], col=col)
    add_box("G_FridgeDoorShelf", (0.09, fd - 0.18, 0.05), loc=fdp(0.055, fd * 0.5, 1.12),
            rot=(0, 0, door_ang), mat=mats["chrome_50s"], col=col)
    # Curved 1950s chrome pull handle firmly bolted to the door's outer free edge!
    add_box("G_FridgeHandle", (0.045, 0.05, 0.34), loc=fdp(-0.115, fd - 0.10, 1.12),
            rot=(0, 0, door_ang), mat=mats["chrome_50s"], col=col, bevel=0.01)
    add_box("G_FridgeHandlePostT", (0.05, 0.03, 0.04), loc=fdp(-0.095, fd - 0.10, 1.27),
            rot=(0, 0, door_ang), mat=mats["chrome_50s"], col=col)
    add_box("G_FridgeHandlePostB", (0.05, 0.03, 0.04), loc=fdp(-0.095, fd - 0.10, 0.97),
            rot=(0, 0, door_ang), mat=mats["chrome_50s"], col=col)
    # Interior wire shelves + spoiled food jars, tipped sour milk bottle & rancid crisper puddle!
    for si, fz in enumerate([0.48, 0.96, 1.40]):
        add_box(f"G_FridgeShelf_{si}", (0.64, fd - wall_t * 2.1, 0.025), loc=(fx_c + 0.03, fy_c, fz0 + fz), mat=mats["chrome_50s"], col=col)
        add_box(f"G_Spoiled_{si}a", (0.22, 0.24, 0.12), loc=(fx_c - 0.04, fy_c - 0.16, fz0 + fz + 0.075), mat=mats["spoiled_food"], col=col, bevel=0.03)
        add_cyl(f"G_Spoiled_{si}b", 0.06, 0.05, 0.21, segs=8, loc=(fx_c + 0.02, fy_c + 0.18, fz0 + fz + 0.12), mat=mats["cloth_cream"], col=col)
    add_cyl("G_FridgeRancidPuddle", 0.24, 0.24, 0.012, segs=10, loc=(fx_c - 0.05, fy_c + 0.04, fz0 + 0.25), mat=mats["spoiled_food"], col=col)
    # Kitchen Table + 4 Legged Dining Chairs (one knocked over!) + Four Places Laid for Dinner!
    add_box("G_KitTable", (1.25, 1.65, 0.07), loc=(23.6, 12.6, z_f1 + 0.78), mat=mats["wood_old"], col=col)
    for tx in (23.08, 24.12):
        for ty in (11.88, 13.32):
            add_box(f"G_KitTabLeg_{tx:.1f}_{ty:.1f}", (0.07, 0.07, 0.76), loc=(tx, ty, z_f1 + 0.38), mat=mats["wood_dark"], col=col)
    # 4 proper legged 1950s dining chairs around the table (2 West, 2 East — one knocked on its side!)
    build_dining_chair("G_KitChair1", (22.74, 12.16, z_f1), yaw=0.14, mats=mats, col=col)
    build_dining_chair("G_KitChair2", (22.64, 13.08, z_f1), yaw=-0.30, mats=mats, col=col)
    build_dining_chair("G_KitChair3", (24.48, 13.06, z_f1), yaw=math.pi + 0.16, mats=mats, col=col)
    build_dining_chair("G_KitChair4Tipped", (24.68, 11.86, z_f1), yaw=math.pi - 0.48, mats=mats, col=col, tipped=True)
    # Kitchen sink faucet
    add_box("G_KitSink", (0.58, 0.76, 0.08), loc=(27.10, 8.6, z_f1 + 0.90), mat=mats["chrome_50s"], col=col)
    add_cyl("G_KitFaucet", 0.02, 0.02, 0.24, segs=6, loc=(27.38, 8.6, z_f1 + 1.04), mat=mats["chrome_50s"], col=col)
    # Four complete dinner place settings (plates, silverware, folded napkins, cups/glasses) + central serving dish!
    tab_z = z_f1 + 0.815
    place_settings = [
        (23.22, 12.16, 1.0, False),   # West-South
        (23.22, 13.04, 1.0, False),   # West-North
        (23.98, 13.04, -1.0, False),  # East-North
        (23.98, 12.16, -1.0, True),   # East-South (near tipped chair — glass knocked on its side!)
    ]
    for pi, (px, py, inward_x, knocked) in enumerate(place_settings):
        # Ceramic dinner plate + dark inner food/grime residue
        add_cyl(f"G_KitPlateRim_{pi}", 0.135, 0.115, 0.018, segs=12, loc=(px, py, tab_z + 0.009), mat=mats["cloth_cream"], col=col)
        add_cyl(f"G_KitPlateWell_{pi}", 0.090, 0.088, 0.006, segs=10, loc=(px, py, tab_z + 0.018), mat=mats["spoiled_food"], col=col)
        # Folded cloth napkin beside plate
        add_box(f"G_KitNapkin_{pi}", (0.14, 0.11, 0.014),
                loc=(px - inward_x * 0.02, py - inward_x * 0.20, tab_z + 0.007),
                rot=(0, 0, 0.08 * (pi - 1.5)), mat=mats["cloth_plaid"], col=col)
        # Fork & knife flanking plate
        add_box(f"G_KitFork_{pi}", (0.18, 0.016, 0.008),
                loc=(px, py - inward_x * 0.17, tab_z + 0.018), mat=mats["chrome_50s"], col=col)
        add_box(f"G_KitKnife_{pi}", (0.19, 0.018, 0.008),
                loc=(px, py + inward_x * 0.17, tab_z + 0.006), mat=mats["chrome_50s"], col=col)
        # Drinking glass / mug (one tipped on its side at the knocked chair!)
        gx = px + inward_x * 0.14
        gy = py + inward_x * 0.15
        if knocked:
            add_cyl(f"G_KitCup_{pi}", 0.042, 0.036, 0.11, segs=8, loc=(gx, gy, tab_z + 0.042),
                    rot=(1.52, 0.0, 0.55), mat=mats["glass_bottle"], col=col)
        else:
            add_cyl(f"G_KitCup_{pi}", 0.042, 0.036, 0.105, segs=8, loc=(gx, gy, tab_z + 0.054),
                    mat=mats["cloth_cream"] if pi % 2 == 0 else mats["glass_bottle"], col=col)
    # Shared central family casserole pot & salt/pepper shakers
    add_cyl("G_KitDinnerPot", 0.145, 0.13, 0.11, segs=12, loc=(23.60, 12.60, tab_z + 0.055), mat=mats["iron_dark"], col=col)
    add_cyl("G_KitDinnerPotLid", 0.14, 0.12, 0.025, segs=12, loc=(23.66, 12.56, tab_z + 0.118),
            rot=(0.12, -0.18, 0.3), mat=mats["iron_dark"], col=col)
    add_cyl("G_KitSalt", 0.022, 0.020, 0.075, segs=8, loc=(23.54, 12.84, tab_z + 0.038), mat=mats["cloth_cream"], col=col)
    add_cyl("G_KitPepper", 0.022, 0.020, 0.075, segs=8, loc=(23.64, 12.88, tab_z + 0.038), mat=mats["wood_dark"], col=col)

    # --- 1950s Living Area Props ---
    # 1950s Brick Fireplace & Wooden Mantel on South Living Wall (Y=6.55, X=17.8)
    add_box("G_FireplaceBody", (1.85, 0.56, 1.38), loc=(17.8, 6.58, z_f1 + 0.69), mat=mats["brick"], col=col)
    add_box("G_FireplaceVoid", (1.02, 0.42, 0.82), loc=(17.8, 6.72, z_f1 + 0.42), mat=mats["iron_dark"], col=col)
    add_box("G_FireplaceMantel", (2.08, 0.68, 0.12), loc=(17.8, 6.62, z_f1 + 1.42), mat=mats["wood_dark"], col=col)
    # Framed 1950s family portrait hanging slightly crooked above mantel
    add_box("G_LivingPortraitFrame", (0.68, 0.05, 0.86), loc=(17.8, 6.42, z_f1 + 2.10), rot=(0, 0.07, 0), mat=mats["wood_dark"], col=col)
    add_box("G_LivingPortraitArt", (0.56, 0.06, 0.74), loc=(17.8, 6.43, z_f1 + 2.10), rot=(0, 0.07, 0), mat=mats["portrait_frame"], col=col, planar_uv='Y')
    # Tall vintage floor lamp beside couch
    add_cyl("G_FloorLampPost", 0.022, 0.025, 1.62, segs=6, loc=(15.35, 8.55, z_f1 + 0.81), mat=mats["brass"], col=col)
    add_cyl("G_FloorLampShade", 0.24, 0.14, 0.30, segs=10, loc=(15.35, 8.55, z_f1 + 1.66), mat=mats["cloth_cream"], col=col)
    # 1950s Couch (West side, facing East)
    add_box("G_CouchBase", (0.96, 2.35, 0.44), loc=(15.5, 10.2, z_f1 + 0.22), mat=mats["couch_fab"], col=col, bevel=0.05)
    add_box("G_CouchBack", (0.28, 2.35, 0.62), loc=(15.16, 10.2, z_f1 + 0.68), mat=mats["couch_fab"], col=col, bevel=0.05)
    for cy in (9.08, 11.32):
        add_box(f"G_CouchArm_{cy:.1f}", (0.94, 0.22, 0.42), loc=(15.5, cy, z_f1 + 0.48), mat=mats["couch_fab"], col=col, bevel=0.04)
    # Coffee Table
    add_box("G_CoffeeTable", (0.72, 1.35, 0.06), loc=(17.15, 10.2, z_f1 + 0.44), mat=mats["wood_old"], col=col)
    for tx in (16.86, 17.44):
        for ty in (9.62, 10.78):
            add_box(f"G_CTLeg_{tx:.1f}_{ty:.1f}", (0.05, 0.05, 0.42), loc=(tx, ty, z_f1 + 0.21), mat=mats["wood_dark"], col=col)
    # 1950s Console Television with Rabbit-Ear Antennae (North-West corner facing South-East!)
    add_box("G_TVConsole", (0.74, 1.18, 0.96), loc=(16.2, 18.4, z_f1 + 0.48), rot=(0, 0, -0.35), mat=mats["wood_dark"], col=col, bevel=0.04)
    add_box("G_TVScreen", (0.06, 0.72, 0.56), loc=(16.36, 18.04, z_f1 + 0.58), rot=(0, 0, -0.35), mat=mats["tv_screen"], col=col, bevel=0.02)
    add_cyl("G_TVAntL", 0.008, 0.006, 0.78, segs=6, loc=(16.12, 18.45, z_f1 + 1.30), rot=(0.38, -0.35, 0), mat=mats["chrome_50s"], col=col)
    add_cyl("G_TVAntR", 0.008, 0.006, 0.78, segs=6, loc=(16.32, 18.38, z_f1 + 1.30), rot=(-0.38, 0.35, 0), mat=mats["chrome_50s"], col=col)

    # 1950s Recliner + Fused Cushion + 1950s-Styled 'Faithful OS' Laptop! (X=18.5, Y=15.0)
    # Use clean local-to-world rotation matrix so armrests, backrest, cushion & laptop align tightly!
    rx, ry, rz = 18.5, 15.0, z_f1
    rec_yaw = -2.45  # facing North-West toward the 1950s console TV!
    rec_m = Euler((0, 0, rec_yaw), 'XYZ').to_matrix()

    def rp(lx, ly, lz):
        return Vector((rx, ry, rz)) + rec_m @ Vector((lx, ly, lz))

    add_box("G_ReclinerFrame", (0.98, 1.02, 0.34), loc=rp(0.0, 0.0, 0.17), rot=(0, 0, rec_yaw), mat=mats["recliner_fab"], col=col, bevel=0.04)
    add_box("G_ReclinerBack", (0.28, 0.92, 0.92), loc=rp(-0.38, 0.0, 0.72), rot=(0.0, -0.18, rec_yaw), mat=mats["recliner_fab"], col=col, bevel=0.06)
    add_box("G_ReclinerArmL", (0.94, 0.22, 0.50), loc=rp(0.0, -0.44, 0.44), rot=(0, 0, rec_yaw), mat=mats["recliner_fab"], col=col, bevel=0.05)
    add_box("G_ReclinerArmR", (0.94, 0.22, 0.50), loc=rp(0.0, 0.44, 0.44), rot=(0, 0, rec_yaw), mat=mats["recliner_fab"], col=col, bevel=0.05)
    # Named separate cushion so Three.js lifts cushion + laptop together when attempting recovery!
    add_box("G_ReclinerCushion", (0.68, 0.66, 0.18), loc=rp(0.06, 0.0, 0.43), rot=(0, 0, rec_yaw), mat=mats["recliner_fab"], col=col, bevel=0.04)
    # 1950s-Styled Laptop Base (thick retro Bakelite/enamel chassis)
    add_box("G_LaptopBase", (0.36, 0.42, 0.055), loc=rp(0.06, 0.0, 0.55), rot=(0, 0, rec_yaw), mat=mats["laptop_case"], col=col, bevel=0.012)
    # Laptop Lid hinged at rear edge (-X local); rotating around local Y opens it cleanly!
    bm_lid = bmesh.new()
    ret_l = bmesh.ops.create_cube(bm_lid, size=1.0)
    bmesh.ops.scale(bm_lid, vec=Vector((0.36, 0.42, 0.042)), verts=ret_l["verts"])
    bmesh.ops.translate(bm_lid, verts=ret_l["verts"], vec=Vector((0.18, 0.0, 0.0)))
    create_mesh_obj("G_LaptopLid", bm_lid, mats["laptop_case"], col, loc=rp(-0.12, 0.0, 0.60), rot=(0, 0, rec_yaw))
    # Faithful OS Screen face mounted just inside the lid (visible when lid rotates open around Y!)
    bm_scr = bmesh.new()
    ret_s = bmesh.ops.create_cube(bm_scr, size=1.0)
    bmesh.ops.scale(bm_scr, vec=Vector((0.30, 0.34, 0.012)), verts=ret_s["verts"])
    bmesh.ops.translate(bm_scr, verts=ret_s["verts"], vec=Vector((0.18, 0.0, -0.022)))
    create_mesh_obj("G_LaptopScreen", bm_scr, mats["faithful_os"], col, loc=rp(-0.12, 0.0, 0.60), rot=(0, 0, rec_yaw), auto_uv=False)
    scr_obj = bpy.data.objects.get("G_LaptopScreen")
    if scr_obj:
        bm_tmp = bmesh.new()
        bm_tmp.from_mesh(scr_obj.data)
        uv_layer = bm_tmp.loops.layers.uv.verify()
        for f in bm_tmp.faces:
            for l in f.loops:
                u = (l.vert.co.y + 0.17) / 0.34
                v = (l.vert.co.x - 0.03) / 0.30
                l[uv_layer].uv = (u, v)
        bm_tmp.to_mesh(scr_obj.data)
        bm_tmp.free()

    # Interior wallpaper lining on Living Room interior west, north & south walls (connecting flush to X=21.65!)
    add_wall_x("G_IntPaper_1FW", fx0 + 0.16, fy0 + 0.15, fy1 - 0.15, z_f1, z_f2, 0.04, mats["wallpaper_living"], col, openings=[
        (8.2, 9.8, 1.15, 2.35),
        (12.1, 13.5, 0.20, 2.45),
    ])
    add_wall_y("G_IntPaper_1FN", fy1 - 0.16, fx0 + 0.15, 21.74, z_f1, z_f2, 0.04, mats["wallpaper_living"], col, openings=[
        (16.4, 17.8, 1.25, 2.35),
    ])
    add_wall_y("G_IntPaper_1FS", fy0 + 0.16, fx0 + 0.15, 21.74, z_f1, z_f2, 0.04, mats["wallpaper_living"], col)

    # --- Silent Wooden Staircase (X = 21.8..23.8, Y = 14.8 -> 19.2, Z = 0.20 -> 3.40) ---
    num_steps = 14
    for i in range(num_steps):
        sy = 14.95 + i * 0.31
        sz = z_f1 + 0.11 + i * ((z_f2 - z_f1) / num_steps)
        add_box(f"G_Stair_{i}", (1.92, 0.34, 0.22), loc=(22.8, sy, sz), mat=mats["wood_floor"], col=col)
    # East stair wall (West stair wall is now seamlessly formed by continuous G_Part1F_KitLiv at X=21.65!)
    add_box("G_StairWallE", (0.16, 5.0, 3.2), loc=(23.84, 17.2, 1.8), mat=mats["wallpaper_living"], col=col, uv_scale=0.5)

    # =======================================================================
    # F. SECOND FLOOR — HALLWAY, DUMBWAITER, MASTER & CHILDREN'S BEDROOMS
    # =======================================================================
    # 2nd Floor Slab with stairwell cutout at (X = 21.7..23.9, Y = 14.6..19.6)
    add_slab_with_hole("G_Floor2", fx0 + 0.1, fx1 - 0.1, fy0 + 0.1, fy1 - 0.1, z_f2 - 0.10, 0.22,
                       mats["wood_floor"], col, hole=(21.7, 23.9, 14.6, 19.6))
    # 2nd Floor Ceiling
    add_box("G_Ceil2", (fx1 - fx0 - 0.2, fy1 - fy0 - 0.2, 0.20), loc=(21.0, 13.0, z_roof - 0.10), mat=mats["ceiling"], col=col)

    # Upper Landing Railings around stairwell (open on north/west to enter hallway at X=19.8..21.7!)
    add_box("G_LandRailS", (2.2, 0.12, 0.95), loc=(22.8, 14.62, z_f2 + 0.48), mat=mats["wood_old"], col=col)
    add_box("G_LandRailW", (0.12, 2.8, 0.95), loc=(21.72, 16.0, z_f2 + 0.48), mat=mats["wood_old"], col=col)

    # Upper Hallway Walls (Hallway X = 19.8..22.2, running South from Y = 17.6 down to Y = 6.4!)
    # Left wall when facing South (+X = 22.2): Door into Master Bedroom at Y in [11.3, 12.5]
    add_wall_x("G_HallWall_E", 22.2, fy0 + 0.1, 14.6, z_f2, z_roof, 0.18, mats["wallpaper_master"], col,
               openings=[(11.3, 12.5, z_f2, z_f2 + 2.25)])
    # Right wall when facing South (-X = 19.8): Door into Children's Bedroom at Y in [11.3, 12.5]
    add_wall_x("G_HallWall_W", 19.8, fy0 + 0.1, 16.6, z_f2, z_roof, 0.18, mats["wallpaper_kids"], col,
               openings=[(11.3, 12.5, z_f2, z_f2 + 2.25)])
    # North wall closing off Children's bedroom at Y=16.6
    add_wall_y("G_KidsWall_N", 16.6, fx0 + 0.1, 19.8, z_f2, z_roof, 0.18, mats["wallpaper_kids"], col)
    # North wall closing off Master bedroom at Y=14.6
    add_wall_y("G_MasterWall_N", 14.6, 22.2, fx1 - 0.1, z_f2, z_roof, 0.18, mats["wallpaper_master"], col)

    # Named Hinged Bedroom Doors (pivots on north edge Y=12.5 so Three.js swings them cleanly inward!)
    bm_dm = bmesh.new()
    ret_dm = bmesh.ops.create_cube(bm_dm, size=1.0)
    bmesh.ops.scale(bm_dm, vec=Vector((0.08, 1.18, 2.22)), verts=ret_dm["verts"])
    bmesh.ops.translate(bm_dm, verts=ret_dm["verts"], vec=Vector((0.0, -0.59, 1.11)))
    create_mesh_obj("G_DoorMaster", bm_dm, mats["wood_old"], col, loc=(22.2, 12.5, z_f2))

    bm_dc = bmesh.new()
    ret_dc = bmesh.ops.create_cube(bm_dc, size=1.0)
    bmesh.ops.scale(bm_dc, vec=Vector((0.08, 1.18, 2.22)), verts=ret_dc["verts"])
    bmesh.ops.translate(bm_dc, verts=ret_dc["verts"], vec=Vector((0.0, -0.59, 1.11)))
    create_mesh_obj("G_DoorChildren", bm_dc, mats["wood_old"], col, loc=(19.8, 12.5, z_f2))

    # Dumbwaiter inlaid into the South end of the upper hallway (X=21.0, Y=6.45, Z=z_f2+1.20)
    add_box("G_DumbwaiterFrame", (1.06, 0.22, 1.24), loc=(21.0, 6.46, z_f2 + 1.26), mat=mats["wood_dark"], col=col)
    add_box("G_DumbwaiterDoor", (0.86, 0.08, 1.04), loc=(21.0, 6.54, z_f2 + 1.26), mat=mats["wood_old"], col=col)
    add_box("G_DumbwaiterHandle", (0.24, 0.05, 0.04), loc=(21.0, 6.60, z_f2 + 1.00), mat=mats["brass"], col=col)

    # --- Master Bedroom (Left door: X = 22.3..27.6, Y = 6.4..14.5) ---
    # Neatly made double bed
    add_box("G_MasterBedBase", (2.10, 1.85, 0.42), loc=(26.1, 10.6, z_f2 + 0.21), mat=mats["wood_dark"], col=col)
    add_box("G_MasterBedMatt", (2.02, 1.78, 0.22), loc=(26.1, 10.6, z_f2 + 0.50), mat=mats["cloth_cream"], col=col, bevel=0.04)
    add_box("G_MasterBedQuilt", (1.68, 1.82, 0.08), loc=(25.92, 10.6, z_f2 + 0.62), mat=mats["cloth_green"], col=col, bevel=0.02)
    add_box("G_MasterHeadboard", (0.14, 1.92, 1.18), loc=(27.18, 10.6, z_f2 + 0.59), mat=mats["wood_dark"], col=col)
    for py in (10.12, 11.08):
        add_box(f"G_MasterPillow_{py:.1f}", (0.38, 0.62, 0.14), loc=(26.86, py, z_f2 + 0.67), mat=mats["cloth_cream"], col=col, bevel=0.03)
    # Sculpted 1950s Sunday Dress laid out neatly on the bedspread ("Someone laid a dress out on the bed...")
    build_laid_out_dress("G_MasterDress", (25.95, 10.65, z_f2 + 0.66), mats=mats, col=col, dress_mat=mats["cloth_pink"])
    # Several pieces of glinting Jewelry laid out neatly beside the dress collar & waist!
    add_torus_ring("G_JewelryNecklace", major_r=0.13, minor_r=0.015, major_segs=14, minor_segs=6,
                   loc=(26.18, 10.02, z_f2 + 0.67), mat=mats["jewelry_gold"], col=col)
    add_torus_ring("G_JewelryRing1", major_r=0.042, minor_r=0.01, major_segs=10, minor_segs=5,
                   loc=(25.84, 10.00, z_f2 + 0.67), mat=mats["jewelry_gold"], col=col)
    add_box("G_JewelryBox", (0.18, 0.14, 0.07), loc=(26.20, 11.24, z_f2 + 0.69), rot=(0, 0, 0.22), mat=mats["wood_dark"], col=col, bevel=0.01)
    add_torus_ring("G_JewelryBrooch", major_r=0.055, minor_r=0.014, major_segs=10, minor_segs=5,
                   loc=(25.92, 11.22, z_f2 + 0.67), mat=mats["jewelry_gold"], col=col)

    # Thrown-open HOLLOW Wardrobe next to the bed (with hanging rod, hangers, clothes, top shelf & shoes!)
    wx_c, wy_c, wz0 = 26.95, 7.80, z_f2
    ww, wd, wh = 0.72, 1.48, 2.05
    wt = 0.06
    # Hollow 5-wall cabinet shell (Back East, Side South, Side North, Bottom Plinth, Top Crown)
    add_box("G_WardrobeBack", (wt, wd, wh), loc=(wx_c + ww * 0.5 - wt * 0.5, wy_c, wz0 + wh * 0.5), mat=mats["wood_dark"], col=col)
    add_box("G_WardrobeSideS", (ww, wt, wh), loc=(wx_c, wy_c - wd * 0.5 + wt * 0.5, wz0 + wh * 0.5), mat=mats["wood_dark"], col=col)
    add_box("G_WardrobeSideN", (ww, wt, wh), loc=(wx_c, wy_c + wd * 0.5 - wt * 0.5, wz0 + wh * 0.5), mat=mats["wood_dark"], col=col)
    add_box("G_WardrobeFloor", (ww, wd, 0.14), loc=(wx_c, wy_c, wz0 + 0.07), mat=mats["wood_dark"], col=col)
    add_box("G_WardrobeTop", (ww + 0.06, wd + 0.06, 0.09), loc=(wx_c - 0.01, wy_c, wz0 + wh - 0.04), mat=mats["wood_dark"], col=col)
    # Interior top shelf + folded linens & hatbox
    add_box("G_WardrobeShelf", (ww - 0.12, wd - wt * 2.0, 0.035), loc=(wx_c + 0.02, wy_c, wz0 + 1.72), mat=mats["wood_old"], col=col)
    add_box("G_WardrobeLinen1", (0.36, 0.42, 0.12), loc=(wx_c + 0.02, wy_c - 0.36, wz0 + 1.80), rot=(0, 0, 0.08), mat=mats["cloth_cream"], col=col, bevel=0.02)
    add_box("G_WardrobeLinen2", (0.32, 0.36, 0.09), loc=(wx_c + 0.02, wy_c - 0.34, wz0 + 1.90), rot=(0, 0, -0.12), mat=mats["cloth_green"], col=col, bevel=0.02)
    add_cyl("G_WardrobeHatbox", 0.17, 0.17, 0.18, segs=12, loc=(wx_c + 0.02, wy_c + 0.34, wz0 + 1.83), mat=mats["cloth_pink"], col=col)
    # Closet clothes rod spanning inside cavity
    rod_x, rod_z = wx_c - 0.02, wz0 + 1.56
    add_cyl("G_WardrobeRod", 0.016, 0.016, wd - wt * 2.0, segs=8, loc=(rod_x, wy_c, rod_z), rot=(math.pi * 0.5, 0, 0), mat=mats["chrome_50s"], col=col)
    # Hanging 1950s garments on wooden hangers + 2 crooked empty hangers (rifled through!)
    hanging_items = [
        (wy_c - 0.54, 0.96, 0.055, mats["cloth_blue"], 0.08),
        (wy_c - 0.40, 1.08, 0.062, mats["cloth_cream"], -0.05),
        (wy_c - 0.25, 0.88, 0.052, mats["cloth_plaid"], 0.11),
        (wy_c - 0.06, 1.14, 0.068, mats["cloth_green"], -0.09),
        (wy_c + 0.24, 1.02, 0.060, mats["cloth_pink"], 0.14),
        (wy_c + 0.46, 0.92, 0.058, mats["burlap"], -0.06),
    ]
    for hi, (hy, hlen, hthick, hmat, htilt) in enumerate(hanging_items):
        # Hanger hook + triangular crossbar
        add_cyl(f"G_HangerHook_{hi}", 0.008, 0.008, 0.08, segs=5, loc=(rod_x, hy, rod_z - 0.03), mat=mats["iron_dark"], col=col)
        add_box(f"G_HangerBar_{hi}", (0.42, 0.022, 0.024), loc=(rod_x, hy, rod_z - 0.09), rot=(htilt, 0, 0), mat=mats["wood_old"], col=col)
        # Tapered hanging garment body (narrower at shoulders, gently flared toward hem)
        add_loft(
            f"G_WardrobeGarment_{hi}",
            [
                ellipse_ring(rod_x, hy, rod_z - 0.12 - hlen, 0.24, hthick * 0.85, segs=8),
                ellipse_ring(rod_x, hy, rod_z - 0.12 - hlen * 0.45, 0.21, hthick * 0.72, segs=8),
                ellipse_ring(rod_x, hy, rod_z - 0.11, 0.22, hthick * 0.45, segs=8),
            ],
            mat=hmat, col=col, smooth=True
        )
    # 2 empty crooked hangers where outfits were yanked out in haste
    for ei, ey in enumerate((wy_c + 0.09, wy_c + 0.36)):
        add_cyl(f"G_EmptyHangerHook_{ei}", 0.007, 0.007, 0.08, segs=5, loc=(rod_x, ey, rod_z - 0.03), mat=mats["iron_dark"], col=col)
        add_box(f"G_EmptyHanger_{ei}", (0.38, 0.018, 0.022), loc=(rod_x, ey, rod_z - 0.10), rot=(0.24 * (1 if ei == 0 else -1), 0, 0.28), mat=mats["wood_old"], col=col)
    # Pair of shoes & crumpled fallen blouse on the wardrobe floor
    add_box("G_WardrobeShoeL", (0.24, 0.09, 0.08), loc=(wx_c - 0.06, wy_c - 0.42, wz0 + 0.18), rot=(0, 0, 0.18), mat=mats["wood_dark"], col=col, bevel=0.015)
    add_box("G_WardrobeShoeR", (0.24, 0.09, 0.08), loc=(wx_c - 0.02, wy_c - 0.26, wz0 + 0.18), rot=(0, 0, -0.22), mat=mats["wood_dark"], col=col, bevel=0.015)
    build_crumpled_cloth("G_WardrobeFloorCloth", (wx_c - 0.05, wy_c + 0.22, wz0 + 0.14), yaw=0.6, mat=mats["cloth_cream"], col=col, scale=0.82)

    # Properly hinged thrown-open Wardrobe Doors anchored at front corners (X = wx_c - ww*0.5), swung outward (-X) into room!
    wf_x = wx_c - ww * 0.5
    for sgn, dtag, dang in ((-1, "L", 1.88), (1, "R", -1.80)):
        hy_hinge = wy_c + sgn * (wd * 0.5 - wt * 0.5)
        dm = Euler((0, 0, dang), 'XYZ').to_matrix()
        # Door panel extends along local (-sgn * Y) by 0.68m from hinge
        d_center = Vector((wf_x, hy_hinge, wz0 + wh * 0.5)) + dm @ Vector((0.0, -sgn * 0.34, 0.0))
        add_box(f"G_WardrobeDoor{dtag}", (0.05, 0.68, wh - 0.12), loc=d_center, rot=(0, 0, dang), mat=mats["wood_old"], col=col)
        h_pos = Vector((wf_x, hy_hinge, wz0 + 1.04)) + dm @ Vector((-0.045, -sgn * 0.58, 0.0))
        add_box(f"G_WardrobeHandle{dtag}", (0.03, 0.03, 0.14), loc=h_pos, rot=(0, 0, dang), mat=mats["brass"], col=col)

    scattered_master = [
        (25.2, 8.2, mats["cloth_plaid"], 0.4),
        (24.5, 7.6, mats["cloth_blue"], -0.6),
        (23.8, 8.8, mats["cloth_cream"], 1.1),
        (24.7, 9.6, mats["cloth_pink"], -0.3),
        (23.4, 7.4, mats["cloth_green"], 0.8),
        (24.1, 10.8, mats["cloth_blue"], -1.2),
    ]
    for ci, (cx, cy, cmat, r_z) in enumerate(scattered_master):
        build_crumpled_cloth(f"G_MasterCloth_{ci}", (cx, cy, z_f2), yaw=r_z, mat=cmat, col=col, scale=1.0)

    # --- Shared Children's Bedroom (Right door: X = 14.4..19.7, Y = 6.4..16.5) ---
    # Boy's bed (North-West) & Girl's bed (South-West)
    add_box("G_BoyBed", (1.95, 1.05, 0.48), loc=(15.6, 15.2, z_f2 + 0.24), mat=mats["wood_old"], col=col)
    add_box("G_BoyBedMatt", (1.88, 0.98, 0.16), loc=(15.6, 15.2, z_f2 + 0.54), mat=mats["cloth_blue"], col=col, bevel=0.03)
    add_box("G_GirlBed", (1.95, 1.05, 0.48), loc=(15.6, 7.8, z_f2 + 0.24), mat=mats["wood_old"], col=col)
    add_box("G_GirlBedMatt", (1.88, 0.98, 0.16), loc=(15.6, 7.8, z_f2 + 0.54), mat=mats["cloth_pink"], col=col, bevel=0.03)
    # Small chest of drawers
    add_box("G_KidsDresser", (0.58, 1.15, 0.96), loc=(19.25, 8.4, z_f2 + 0.48), mat=mats["wood_old"], col=col)
    # Scattered boy & girl toys and clothes on the floor
    kids_clutter = [
        (17.4, 13.8, (0.38, 0.28, 0.04), mats["cloth_blue"], 0.3),
        (16.8, 10.2, (0.36, 0.30, 0.04), mats["cloth_pink"], -0.5),
        (18.1, 11.4, (0.34, 0.26, 0.04), mats["cloth_plaid"], 0.9),
        (16.4, 12.6, (0.14, 0.14, 0.14), mats["bike_boy"], 0.2),
        (16.6, 12.4, (0.14, 0.14, 0.14), mats["bike_girl"], -0.4),
        (17.8, 9.4, (0.32, 0.16, 0.12), mats["bike_boy"], 0.7),
        (16.2, 9.2, (0.22, 0.14, 0.28), mats["cloth_pink"], -0.2),
    ]
    for ki, (kx, ky, ksz, kmat, kr) in enumerate(kids_clutter):
        add_box(f"G_KidsClutter_{ki}", ksz, loc=(kx, ky, z_f2 + ksz[2] * 0.5), rot=(0, 0, kr), mat=kmat, col=col, bevel=0.01)


# ---------------------------------------------------------------------------
# 2. Exterior Hero Props (Rotted Scarecrow, Broken Harrow, Distant 4km City)
# ---------------------------------------------------------------------------

def build_green_props(mats, col):
    """Build the rotted Scarecrow, farm relics, and distant 4km Silver Feathers skyline."""
    # Rotted Scarecrow of unknown design in the middle of the abandoned tilled field
    # Placed at Blender (-2.5, -2.0, 0.0) -> Three.js (-2.5, 0.0, +2.0)
    sx, sy = -2.5, -2.0
    # Crooked main wooden post & crossbar
    add_cyl("G_Scarecrow_Post", 0.07, 0.055, 2.75, segs=7, loc=(sx, sy, 1.32), rot=(0.08, -0.06, 0.0), mat=mats["wood_dark"], col=col)
    add_cyl("G_Scarecrow_Cross", 0.05, 0.045, 2.05, segs=7, loc=(sx - 0.05, sy + 0.06, 2.05),
            rot=(0.14, math.pi * 0.5 + 0.11, 0.18), mat=mats["wood_dark"], col=col)
    # Tattered rotted burlap torso & torn shreds
    add_loft(
        "G_Scarecrow_Coat",
        [
            ellipse_ring(sx - 0.04, sy + 0.03, 1.05, 0.36, 0.24, segs=9),
            ellipse_ring(sx - 0.06, sy + 0.05, 1.55, 0.30, 0.20, segs=9),
            ellipse_ring(sx - 0.08, sy + 0.07, 2.12, 0.42, 0.22, segs=9),
        ],
        mat=mats["burlap"], col=col
    )
    # Torn drooping burlap sleeves & shreds
    for sgn, tag in ((-1, "L"), (1, "R")):
        add_box(f"G_Scarecrow_Sleeve{tag}", (0.72, 0.18, 0.26),
                loc=(sx - 0.06 + sgn * 0.55, sy + 0.06, 1.98 - sgn * 0.08),
                rot=(0.1, sgn * 0.18, 0.18), mat=mats["burlap"], col=col)
        add_box(f"G_Scarecrow_Shred{tag}", (0.14, 0.04, 0.52),
                loc=(sx - 0.06 + sgn * 0.78, sy + 0.04, 1.62),
                rot=(0.08, sgn * 0.12, 0.2), mat=mats["burlap"], col=col)
    # Rotted slumped burlap sack head + crooked rotted farm hat + dead straw wisps
    add_shoulder_ball("G_Scarecrow_Head", (sx - 0.10, sy + 0.09, 2.42), radius=0.21, mat=mats["burlap"], col=col)
    add_cyl("G_Scarecrow_HatBrim", 0.42, 0.38, 0.04, segs=10, loc=(sx - 0.12, sy + 0.10, 2.58), rot=(0.24, -0.18, 0.3), mat=mats["wood_dark"], col=col)
    add_cyl("G_Scarecrow_HatCrown", 0.21, 0.14, 0.26, segs=9, loc=(sx - 0.14, sy + 0.12, 2.71), rot=(0.24, -0.18, 0.3), mat=mats["wood_dark"], col=col)
    for wi in range(7):
        ang = wi * 0.90
        add_box(f"G_Scarecrow_Straw_{wi}", (0.04, 0.04, 0.38),
                loc=(sx - 0.10 + math.cos(ang) * 0.19, sy + 0.09 + math.sin(ang) * 0.19, 2.16),
                rot=(0.35 * math.sin(ang), 0.35 * math.cos(ang), ang), mat=mats["straw"], col=col)

    # Distant 1950s Skeletal Farm Windmill / Water Tower on Western Ridge (echoes Blue's scale-ruler landmarks!)
    # Placed at Blender (-48.0, 34.0, 0.0) -> Three.js (-48.0, 0.0, -34.0)
    wx, wy = -48.0, 34.0
    for sx_w in (-1, 1):
        for sy_w in (-1, 1):
            add_limb_tube(
                f"G_WindmillLeg_{sx_w}_{sy_w}",
                [
                    (Vector((wx + sx_w * 2.1, wy + sy_w * 2.1, -0.3)), 0.11),
                    (Vector((wx + sx_w * 0.55, wy + sy_w * 0.55, 13.8)), 0.08),
                ],
                segs=5, mat=mats["steel_rust"], col=col
            )
    for wz in (3.5, 7.2, 10.6, 13.6):
        s_w = 2.1 - (wz / 13.8) * 1.55
        add_box(f"G_WindmillBraceX_{wz:.1f}", (s_w * 2.0, 0.10, 0.10), loc=(wx, wy - s_w, wz), mat=mats["steel_rust"], col=col)
        add_box(f"G_WindmillBraceY_{wz:.1f}", (0.10, s_w * 2.0, 0.10), loc=(wx + s_w, wy, wz), mat=mats["steel_rust"], col=col)
    # Rusted turbine wheel & tail vane
    add_torus_ring("G_WindmillWheel", major_r=2.15, minor_r=0.09, major_segs=14, minor_segs=5,
                   loc=(wx + 0.7, wy, 14.3), rot=(0, math.pi * 0.5, 0.25), mat=mats["steel_rust"], col=col)
    for bl in range(8):
        ba = bl * (math.pi * 0.25)
        add_box(f"G_WindmillBlade_{bl}", (0.06, 0.32, 1.95),
                loc=(wx + 0.72, wy + math.sin(ba) * 1.05, 14.3 + math.cos(ba) * 1.05),
                rot=(ba, 0, 0.25), mat=mats["steel_rust"], col=col)
    add_box("G_WindmillTail", (2.8, 0.08, 1.05), loc=(wx - 1.5, wy - 0.35, 14.3), rot=(0, 0, 0.25), mat=mats["steel_rust"], col=col)

    # Broken abandoned wooden harrow / plow frame in the field (Blender (-10.0, 9.0, 0.0))
    hx, hy = -10.0, 9.0
    add_box("G_HarrowFrameA", (2.6, 0.14, 0.14), loc=(hx, hy, 0.24), rot=(0.08, 0.12, 0.42), mat=mats["wood_dark"], col=col)
    add_box("G_HarrowFrameB", (2.6, 0.14, 0.14), loc=(hx + 0.3, hy + 0.7, 0.18), rot=(-0.05, 0.10, 0.42), mat=mats["wood_dark"], col=col)
    for ti in range(6):
        add_cyl(f"G_HarrowTine_{ti}", 0.025, 0.008, 0.38, segs=6,
                loc=(hx - 0.9 + ti * 0.36, hy + 0.2 + ti * 0.15, 0.14), rot=(0.25, 0, 0), mat=mats["steel_rust"], col=col)
    # Broken spoked iron wheel leaning against harrow
    add_torus_ring("G_BrokenWheel", major_r=0.46, minor_r=0.045, major_segs=14, minor_segs=6,
                   loc=(hx + 1.4, hy + 0.4, 0.42), rot=(1.18, 0.22, 0.5), mat=mats["steel_rust"], col=col)

    # Distant 4km Holy Union City Skyline ("Silver Feathers") — framed dead-center out the West Children's Bedroom window!
    # Placed at Blender (-115.0, 20.0, 0.0) -> Three.js (-115, 0, -20), clearly silhouetted through the green horizon mist!
    rng = random.Random(9354)
    cx_city, cy_city = -115.0, 20.0
    for bi in range(42):
        bx = cx_city + rng.uniform(-28.0, 28.0)
        by = cy_city + rng.uniform(-48.0, 48.0)
        dist_center = math.hypot((bx - cx_city) / 28.0, (by - cy_city) / 48.0)
        bw = rng.uniform(4.2, 10.5)
        bd = rng.uniform(4.2, 10.5)
        bh = rng.uniform(14.0, 46.0) * max(0.32, 1.15 - dist_center * 0.65)
        add_box(f"G_CityTower_{bi}", (bw, bd, bh), loc=(bx, by, bh * 0.5 - 1.5), mat=mats["city_concrete"], col=col)
        if bh > 28.0 and rng.random() < 0.55:
            add_cyl(f"G_CitySpire_{bi}", 1.1, 0.2, rng.uniform(7.0, 15.0), segs=6,
                    loc=(bx, by, bh + 3.0), mat=mats["city_concrete"], col=col)


# ---------------------------------------------------------------------------
# 3. Colossal Faceless Crawling Torso Unclean (Animated Elastic Arms)
# ---------------------------------------------------------------------------

def build_green_unclean_torso(mats, col):
    """
    Build the canon Green Test crawling Torso Unclean centered at origin (0,0,0),
    facing +Y in Blender (-Z in Three.js), normalized at ~18m height / ~22m wide
    (scaled dynamically in Three.js to loom like a colossal ~40-50m creature across
    the distant ~700m farmland!).
    Canon details:
      - Featureless smooth oval head (zero eyes, nose, mouth).
      - Massive hunched human upper torso ending abruptly at the lower torso
        (NO rear area, NO hips, NO legs!).
      - Separate left/right arm pivot meshes (ArmLeftUpper, ArmLeftForearm,
        ArmRightUpper, ArmRightForearm) so Three.js can stretch & retract them
        to varying lengths as it drags itself across the horizon!
    """
    skin = mats["unclean_skin"]

    # Massive hunched upper torso (lofted from ragged lower torso stump at Z=0.4 up to hunched shoulders at Z=12.5)
    torso_rings = [
        ellipse_ring(0.0, -4.6, 0.4, 3.2, 2.2, segs=14, tilt_x=0.45),     # severed lower torso dragging on ground (NO rear!)
        ellipse_ring(0.0, -3.0, 2.6, 4.4, 3.0, segs=14, tilt_x=0.38),     # lower ribcage
        ellipse_ring(0.0, -1.2, 5.6, 5.4, 3.6, segs=14, tilt_x=0.28),     # barrel chest
        ellipse_ring(0.0, 0.8, 9.0, 6.4, 4.1, segs=14, tilt_x=0.18),      # broad hunched shoulders
        ellipse_ring(0.0, 1.8, 11.4, 4.8, 3.2, segs=14, tilt_x=0.10),     # heavy trapezius hump
        ellipse_ring(0.0, 2.2, 12.6, 2.4, 2.1, segs=14, tilt_x=0.05),     # thick neck base
    ]
    add_loft("TorsoBody", torso_rings, mat=skin, col=col, smooth=True, uv_scale=0.18)

    # Smooth featureless oval Head pivoted at neck (0, 2.4, 12.6)
    bm_head = bmesh.new()
    bmesh.ops.create_uvsphere(bm_head, u_segments=16, v_segments=12, radius=1.0)
    bmesh.ops.scale(bm_head, vec=Vector((2.15, 2.55, 2.95)), verts=bm_head.verts)
    bmesh.ops.translate(bm_head, verts=bm_head.verts, vec=Vector((0.0, 1.0, 1.8)))
    create_mesh_obj("Head", bm_head, skin, col, loc=(0.0, 2.4, 12.6), smooth=True, uv_scale=0.22)

    # Elastic Arms built with origins at shoulder joints (-6.0, 1.0, 9.4) and (+6.0, 1.0, 9.4),
    # extending straight forward along +Y so scaling along Y stretches them cleanly in Three.js!
    for sgn, side in ((-1, "Left"), (1, "Right")):
        # Upper arm (length 8.5m along +Y from local origin 0 -> 8.5)
        u_rings = [
            ellipse_ring(0, 0.0, 0, 1.9, 1.9, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 4.2, -1.2, 1.45, 1.45, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 8.5, -2.4, 1.25, 1.25, segs=10, tilt_x=math.pi * 0.5),
        ]
        add_loft(f"Arm{side}Upper", u_rings, mat=skin, col=col, loc=(sgn * 5.8, 1.0, 9.4), smooth=True, uv_scale=0.2)

        # Elastic Forearm + grabbing palm/stump (length 9.5m along +Y from elbow)
        f_rings = [
            ellipse_ring(0, 0.0, 0, 1.22, 1.22, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 4.8, -3.0, 1.05, 1.05, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 9.0, -6.2, 1.48, 0.85, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 10.6, -6.8, 1.65, 0.52, segs=10, tilt_x=math.pi * 0.5),
        ]
        add_loft(f"Arm{side}Forearm", f_rings, mat=skin, col=col, loc=(sgn * 5.8, 9.5, 7.0), smooth=True, uv_scale=0.2)


# ---------------------------------------------------------------------------
# Preview Ground & EEVEE Lighting (ONLY for design verification renders!)
# ---------------------------------------------------------------------------

def build_preview_environment(mats, col):
    """Temporary verdant tilled farmland ground & sky lighting for EEVEE preview renders (excluded from GLB exports)."""
    # Furrowed dark green-brown tilled field plane (with cutout around cellar shelter stairwell & house!)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=96, y_segments=96, size=90.0)
    to_del = []
    for f in bm.faces:
        c = f.calc_center_median() + Vector((4.0, 6.0, 0.0))
        if (16.4 < c.x < 19.6 and 2.3 < c.y < 6.8) or (14.2 < c.x < 27.8 and 6.2 < c.y < 19.8):
            to_del.append(f)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context='FACES')
    for v in bm.verts:
        wx, wy = v.co.x + 4.0, v.co.y + 6.0
        # Plowed furrow ridges in the field west of the farmhouse
        if -26.0 < wx < 10.0 and -22.0 < wy < 18.0:
            v.co.z = 0.14 * math.sin(wy * 2.1)
        else:
            v.co.z = 0.0
    create_mesh_obj("Preview_Ground", bm, mats["clay_dirt"], col, loc=(4.0, 6.0, -0.02), uv_scale=0.15)

    # Verdant Green Test world light + warm chiaroscuro accents matching Blue Room 2!
    scene = bpy.context.scene
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.12, 0.055, 1.0)
        bg.inputs[1].default_value = 0.95

    add_light("Preview_GreenSun", 'SUN', 2.8, (0.58, 0.96, 0.62), (0, 0, 20), rot=(0.82, 0.18, -0.65), col=col)
    add_light("Preview_StairFill", 'POINT', 95, (0.76, 0.96, 0.78), (18.0, 4.4, 0.65), radius=0.4, col=col)
    add_light("Preview_CellarFill", 'POINT', 180, (0.74, 0.94, 0.72), (20.5, 13.5, -1.2), radius=0.5, col=col)
    add_light("Preview_CellarHatch", 'POINT', 140, (0.92, 0.98, 0.84), (20.5, 14.5, -2.1), radius=0.3, col=col)
    add_light("Preview_BunkerBulb", 'POINT', 180, (0.82, 0.98, 0.80), (21.0, 15.8, -12.0), radius=0.35, col=col)
    add_light("Preview_BunkerDesk", 'POINT', 160, (1.0, 0.74, 0.36), (24.2, 14.4, -13.1), radius=0.22, col=col)
    add_light("Preview_LivingFill", 'POINT', 190, (0.72, 0.95, 0.74), (17.8, 13.8, 2.5), radius=0.5, col=col)
    add_light("Preview_KitchenFill", 'POINT', 190, (0.78, 0.96, 0.78), (24.5, 11.8, 2.5), radius=0.5, col=col)
    add_light("Preview_UpstairsFill", 'POINT', 200, (0.74, 0.96, 0.74), (18.0, 12.0, 5.4), radius=0.5, col=col)
    add_light("Preview_MasterFill", 'POINT', 180, (0.84, 0.92, 0.78), (24.6, 10.6, 5.4), radius=0.4, col=col)


# ---------------------------------------------------------------------------
# Main Build & Export Pipeline
# ---------------------------------------------------------------------------

def main():
    scene = reset_scene()
    mats = build_green_materials()

    col_farmhouse = make_collection("Green_Farmhouse")
    col_props = make_collection("Green_Props")
    col_unclean = make_collection("Green_Unclean_Torso")
    col_preview = make_collection("Preview_Only")

    print("[GREEN] Building Two-Story Farmhouse, Cellar & White Concrete Bunker...")
    build_green_farmhouse(mats, col_farmhouse)
    ensure_collection_vcol(col_farmhouse, z_min=-14.5, z_max=9.5, bottom_mul=0.72, top_mul=1.0)

    print("[GREEN] Building Exterior Hero Props & Distant City Skyline...")
    build_green_props(mats, col_props)
    ensure_collection_vcol(col_props, z_min=0.0, z_max=3.0, bottom_mul=0.56, top_mul=1.0)

    print("[GREEN] Building Colossal Faceless Crawling Torso Unclean...")
    build_green_unclean_torso(mats, col_unclean)
    ensure_collection_vcol(col_unclean, z_min=0.0, z_max=15.0, bottom_mul=0.62, top_mul=1.0)

    # Export clean GLBs BEFORE moving Unclean for preview shots
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    os.makedirs(BLEND_DIR, exist_ok=True)

    exports = [
        (col_farmhouse, "green_farmhouse.glb"),
        (col_props, "green_props.glb"),
    ]
    for col, fname in exports:
        out_assets = os.path.join(ASSETS_DIR, fname)
        out_public = os.path.join(PUBLIC_MODELS_DIR, fname)
        export_collection_glb(col, out_assets)
        shutil.copy2(out_assets, out_public)
        print(f"[COPIED] {out_public}")

    # Save master .blend file
    blend_path = os.path.join(BLEND_DIR, "green_test.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[SAVED] {blend_path}")

    if DO_RENDERS:
        print("[GREEN] Setting up EEVEE preview lighting & rendering 6 design shots...")
        build_preview_environment(mats, col_preview)
        # Move Unclean out into the distant field for shot 6 so it doesn't sit at (0,0,0) in shot 1!
        for o in col_unclean.all_objects:
            o.location = o.location + Vector((-36.0, 56.0, 0.0))

        # 1. Exterior Farmland + Rotted Scarecrow + Two-Story Farmhouse
        render_shot(
            os.path.join(RENDER_DIR, "01_farmland_scarecrow_house.png"),
            cam_loc=(-10.5, -13.5, 2.2),
            target=(8.5, 8.5, 2.6),
            lens=28.0,
        )
        # 2. Torn Shelter Door + Two Children's Bicycles + Boy's Clothes Descending Stairs
        render_shot(
            os.path.join(RENDER_DIR, "02_shelter_bikes_stairs.png"),
            cam_loc=(16.5, -1.2, 2.1),
            target=(19.2, 5.2, 0.35),
            lens=28.0,
        )
        # 3. Farmhouse Cellar: Canned Goods Shelves, Swaying Lights & Submarine Floor Hatch
        render_shot(
            os.path.join(RENDER_DIR, "03_cellar_bulkhead_hatch.png"),
            cam_loc=(17.2, 9.2, -1.45),
            target=(21.0, 15.6, -2.55),
            lens=24.0,
        )
        # 4. Underground White Concrete Bunker: 3 Bunks, 3 Skeletons, Revolver, Diary & Amber Ethernet Jack
        render_shot(
            os.path.join(RENDER_DIR, "04_bunker_skeletons_ethernet.png"),
            cam_loc=(23.6, 12.6, -12.35),
            target=(19.8, 15.8, -13.75),
            lens=22.0,
        )
        # 5. 1950s Living Room & Kitchen: Recliner + Faithful OS Laptop + Nailed Door
        # Open laptop lid for the design render so Faithful OS is clearly visible!
        lid = bpy.data.objects.get("G_LaptopLid")
        scr = bpy.data.objects.get("G_LaptopScreen")
        if lid and scr:
            lid.rotation_euler = Euler((0, -1.75, -2.45), 'XYZ')
            scr.rotation_euler = Euler((0, -1.75, -2.45), 'XYZ')
        render_shot(
            os.path.join(RENDER_DIR, "05_living_kitchen_faithful_os.png"),
            cam_loc=(16.0, 13.0, 1.85),
            target=(18.6, 15.1, 0.92),
            lens=24.0,
        )
        # 6. Hero Shot of Colossal Faceless Crawling Torso Unclean
        render_shot(
            os.path.join(RENDER_DIR, "06_crawling_torso_unclean.png"),
            cam_loc=(-16.0, 32.0, 4.5),
            target=(-36.0, 58.0, 6.2),
            lens=30.0,
        )

    print("[GREEN] Blender pipeline complete!")


if __name__ == "__main__":
    main()
