"""
Sea of Reeds (SCP-093): 4 Canon Horror Monsters Sculptor — V2 Masterwork (Blender 5.3+)
=======================================================================================
Sculpts, exports, and renders 4 genuinely horrifying, deeply canon SCP-093 monsters:
  1. tears_husk.glb       — THE BREACHED (Escaped Floor 74 Capsule Subject / Half-Unclean)
  2. seep_mass.glb        — THE SEEP (Churning Absorbed-Flesh Tar Mass w/ High-Relief Screaming Faces)
  3. hollow_militia.glb   — THE HOLLOW HAND (Towering Liturgical Enforcer w/ Brass Death-Mask & Rail Lance)
  4. overwatcher_eye.glb  — THE EYE (1950s Bio-Mechanical Hovering Surveillance Pod w/ Sample Claws)

Run headless:
  blender --background --python models/scripts/build_canon_monsters.py
"""
import math
import os
import shutil
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    add_box,
    add_cyl,
    add_light,
    add_limb_tube,
    add_torus_ring,
    create_mesh_obj,
    export_collection_glb,
    make_collection,
    make_ps1_material,
    paint_gradient_vcol,
    render_shot,
    reset_scene,
)
from sdf_sculpt import Field

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
ASSETS_DIR = os.path.join(PROJECT_ROOT, "models", "assets")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models")
BLEND_DIR = os.path.join(PROJECT_ROOT, "models", "blend")
RENDER_DIR = os.path.join(PROJECT_ROOT, "docs", "reference", "canon-monsters")
DO_RENDERS = os.environ.get("SKIP_RENDERS", "0") != "1"


def parent_keep_world(child, parent):
    """Safely parent `child` to `parent` preserving exact world transform after depsgraph sync."""
    bpy.context.view_layer.update()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()


# ---------------------------------------------------------------------------
# Seamless Horror Procedural Textures (256x256)
# ---------------------------------------------------------------------------

def _periodic_noise(w, h, seed, freq):
    rng = np.random.default_rng(seed)
    gw = max(2, int(freq))
    gh = max(2, int(freq))
    grid = rng.random((gh, gw), dtype=np.float32)
    yy = np.linspace(0, gh, h, endpoint=False)
    xx = np.linspace(0, gw, w, endpoint=False)
    y0 = np.floor(yy).astype(int) % gh
    x0 = np.floor(xx).astype(int) % gw
    y1 = (y0 + 1) % gh
    x1 = (x0 + 1) % gw
    fy = (yy - np.floor(yy))[:, None]
    fx = (xx - np.floor(xx))[None, :]
    fy = fy * fy * (3.0 - 2.0 * fy)
    fx = fx * fx * (3.0 - 2.0 * fx)
    a = grid[y0[:, None], x0[None, :]]
    b = grid[y0[:, None], x1[None, :]]
    c = grid[y1[:, None], x0[None, :]]
    d = grid[y1[:, None], x1[None, :]]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


def tex_drowned_corpse_tears(w=256, h=256, seed=9401):
    """Organic drowned tallow parchment with fine capillary webs, cold livor bruising & irregular amber Tears mottling."""
    n1 = (
        _periodic_noise(w, h, seed, 4) * 0.42
        + _periodic_noise(w, h, seed + 1, 10) * 0.30
        + _periodic_noise(w, h, seed + 2, 24) * 0.18
        + _periodic_noise(w, h, seed + 3, 64) * 0.10
    )
    # Fine branching venous capillaries (subtle, realistic, NOT stripes!)
    v1 = np.abs(_periodic_noise(w, h, seed + 11, 8) - 0.5)
    v2 = np.abs(_periodic_noise(w, h, seed + 12, 20) - 0.5)
    veins = np.clip(1.0 - (v1 * 0.70 + v2 * 0.38) * 19.0, 0, 1) ** 1.8
    # Cold grey-purple livor mortis patches
    bruise = np.clip((_periodic_noise(w, h, seed + 17, 5) - 0.54) * 2.4, 0, 1)
    # Irregular organic blotches of amber-brown Lord's Tears residue (NO periodic stripes!)
    tears_puddle = np.clip(
        (_periodic_noise(w, h, seed + 21, 6) * 0.65 + _periodic_noise(w, h, seed + 22, 15) * 0.35 - 0.57) * 3.0,
        0, 1
    )
    pore = (_periodic_noise(w, h, seed + 30, 96) > 0.87).astype(np.float32) * 0.12
    # Pale waxen corpse skin
    r = 0.58 + (n1 - 0.5) * 0.20 - bruise * 0.16 - veins * 0.24
    g = 0.54 + (n1 - 0.5) * 0.19 - bruise * 0.18 - veins * 0.20
    b = 0.46 + (n1 - 0.5) * 0.17 - bruise * 0.08 - veins * 0.12
    # Wet amber-brown Tears seepage blotches
    r = r * (1.0 - tears_puddle * 0.62) + 0.24 * tears_puddle * 0.62
    g = g * (1.0 - tears_puddle * 0.72) + 0.13 * tears_puddle * 0.72
    b = b * (1.0 - tears_puddle * 0.82) + 0.045 * tears_puddle * 0.82
    rgb = np.stack([r, g, b], -1) * (1.0 - pore[..., None])
    return np.dstack([np.clip(rgb, 0.02, 1.0), np.ones((h, w))]).astype(np.float32)


def tex_seep_tar_flesh(w=256, h=256, seed=9411):
    """Glistening coagulated amber-brown organic tar marbled with wet necrotic tissue folds."""
    n1 = _periodic_noise(w, h, seed, 4) * 0.45 + _periodic_noise(w, h, seed + 1, 11) * 0.32 + _periodic_noise(w, h, seed + 2, 28) * 0.15 + _periodic_noise(w, h, seed + 3, 64) * 0.08
    swirl = _periodic_noise(w, h, seed + 7, 7) * 0.65 + _periodic_noise(w, h, seed + 8, 18) * 0.35
    dark_clot = np.clip((0.46 - _periodic_noise(w, h, seed + 14, 9)) * 2.6, 0, 1)
    r = 0.24 + swirl * 0.24 + (n1 - 0.5) * 0.16 - dark_clot * 0.14
    g = 0.13 + swirl * 0.14 + (n1 - 0.5) * 0.10 - dark_clot * 0.09
    b = 0.06 + swirl * 0.06 + (n1 - 0.5) * 0.05 - dark_clot * 0.04
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.015, 1.0), np.ones((h, w))]).astype(np.float32)


def tex_liturgical_coat(w=256, h=256, seed=9421):
    """Heavy dark weathered charcoal-violet inquisitor wool with stitched hem & mud/Tears stains."""
    n1 = _periodic_noise(w, h, seed, 7) * 0.5 + _periodic_noise(w, h, seed + 1, 22) * 0.3 + _periodic_noise(w, h, seed + 2, 56) * 0.2
    weave = ((np.arange(w)[None, :] + np.arange(h)[:, None]) % 2 == 0).astype(np.float32) * 0.03
    stain = np.clip((_periodic_noise(w, h, seed + 9, 6) - 0.56) * 2.4, 0, 1)
    r = 0.13 + (n1 - 0.5) * 0.08 + weave + stain * 0.12
    g = 0.12 + (n1 - 0.5) * 0.07 + weave + stain * 0.065
    b = 0.155 + (n1 - 0.5) * 0.09 + weave + stain * 0.02
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.015, 1.0), np.ones((h, w))]).astype(np.float32)


def tex_hammered_brass_mask(w=128, h=128, seed=9431):
    """Beaten antique funerary gold-brass with pitted hammer dents & weeping dark verdigris."""
    n1 = _periodic_noise(w, h, seed, 8) * 0.55 + _periodic_noise(w, h, seed + 1, 24) * 0.45
    verd = np.clip((_periodic_noise(w, h, seed + 5, 10) - 0.62) * 3.0, 0, 1)
    r = 0.64 + (n1 - 0.5) * 0.22 - verd * 0.38
    g = 0.52 + (n1 - 0.5) * 0.18 - verd * 0.12
    b = 0.24 + (n1 - 0.5) * 0.12 + verd * 0.16
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.02, 1.0), np.ones((h, w))]).astype(np.float32)


def tex_eye_enamel(w=128, h=128, seed=9441):
    """1950s Cold-War riveted gunmetal-olive surveillance housing with seam grime."""
    n1 = _periodic_noise(w, h, seed, 6) * 0.6 + _periodic_noise(w, h, seed + 1, 20) * 0.4
    r = 0.22 + (n1 - 0.5) * 0.10
    g = 0.24 + (n1 - 0.5) * 0.10
    b = 0.25 + (n1 - 0.5) * 0.10
    r[::32, :] *= 0.42
    g[::32, :] *= 0.42
    b[::32, :] *= 0.42
    r[:, ::32] *= 0.48
    g[:, ::32] *= 0.48
    b[:, ::32] *= 0.48
    for ry in range(4, h, 32):
        for rx in range(6, w, 12):
            r[ry:ry + 2, rx:rx + 2] = 0.48
            g[ry:ry + 2, rx:rx + 2] = 0.44
            b[ry:ry + 2, rx:rx + 2] = 0.36
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.02, 1.0), np.ones((h, w))]).astype(np.float32)


def tex_eye_bio_iris(w=128, h=128, seed=9451):
    """Deeply unsettling bio-mechanical eye: wet bloodshot dark sclera + tarnished amber-crimson fibrous iris + abyssal pupil."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dx, dy = (xx - w * 0.5) / (w * 0.5), (yy - h * 0.5) / (h * 0.5)
    rad = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)
    n_rad = _periodic_noise(w, h, seed, 14)
    n_vein = np.clip(1.0 - np.abs(_periodic_noise(w, h, seed + 5, 12) - 0.5) * 16.0, 0, 1)
    fibers = np.sin(ang * 44.0 + n_rad * 3.2) * 0.5 + 0.5
    fine = np.sin(ang * 88.0 - rad * 24.0) * 0.5 + 0.5

    # Zones: 0..0.24 abyssal pupil, 0.24..0.60 eerie golden-crimson fibrous iris, 0.60..0.95 wet veined dark sclera
    in_pupil = rad < 0.24
    in_iris = (rad >= 0.24) & (rad < 0.62)
    limbal = np.exp(-((rad - 0.60) / 0.045) ** 2)

    # Sclera: pale yellow-grey yellowed eye white veined with crimson capillaries
    r = 0.42 + n_vein * 0.32 - rad * 0.22
    g = 0.36 - n_vein * 0.22 - rad * 0.22
    b = 0.28 - n_vein * 0.18 - rad * 0.18

    # Iris: dark burning amber-red fibrous stroma with metallic aperture gleam
    ir_r = 0.68 + fibers * 0.24 + fine * 0.08
    ir_g = 0.24 + fibers * 0.22 * (1.0 - rad)
    ir_b = 0.06 + fine * 0.05
    r = np.where(in_iris, ir_r, r)
    g = np.where(in_iris, ir_g, g)
    b = np.where(in_iris, ir_b, b)

    # Dark limbal ring around iris edge + pitch-black pupil
    r = np.where(in_pupil, 0.008, r * (1.0 - limbal * 0.72))
    g = np.where(in_pupil, 0.006, g * (1.0 - limbal * 0.78))
    b = np.where(in_pupil, 0.008, b * (1.0 - limbal * 0.78))

    # Subtle specular corneal catchlight dot
    glint = np.exp(-(((dx + 0.18) ** 2 + (dy + 0.20) ** 2) / 0.0055))
    r = np.clip(r + glint * 0.85, 0.005, 1.0)
    g = np.clip(g + glint * 0.82, 0.005, 1.0)
    b = np.clip(b + glint * 0.75, 0.005, 1.0)
    return np.dstack([np.stack([r, g, b], -1), np.ones((h, w))]).astype(np.float32)


# ---------------------------------------------------------------------------
# 1. TEARS HUSK — THE BREACHED (tears_husk.glb)
# ---------------------------------------------------------------------------

def build_tears_husk(col, mats):
    flesh_mat = mats["husk_flesh"]
    mask_mat = mats["dark_rubber"]
    hose_mat = mats["hose_black"]
    brass_mat = mats["brass_mask"]

    # --- 1A. EMACIATED HUNCHED TORSO (seamless rib-to-abdomen taper, trapped face under sternum!) ---
    ft = Field((-0.42, -0.32, -0.18), (0.42, 0.38, 0.92), 0.0115)
    # Pelvis blending smoothly into starved hollow gut and hunched ribcage
    ft.add(ft.ellipsoid((0, -0.01, 0.02), (0.145, 0.11, 0.14)))
    ft.add(ft.chain(
        [(0, -0.01, 0.02), (0, 0.02, 0.24), (0, 0.08, 0.50), (0, 0.15, 0.72)],
        [0.125, 0.102, 0.162, 0.142], 0.075
    ), 0.065)
    # Deep starved hollow beneath the costal rib arch (smoothly blended — NO abrupt shelf!)
    ft.cut(ft.ellipsoid((0, 0.17, 0.23), (0.095, 0.082, 0.145)), 0.065)
    # Hunched broad skeletal ribcage & trapezius shoulders wrapping over arm sockets
    ft.add(ft.ellipsoid((0, 0.08, 0.56), (0.215, 0.152, 0.21)), 0.065)
    ft.add(ft.ellipsoid((0, 0.04, 0.72), (0.255, 0.135, 0.115)), 0.060)
    # Sculpted curved ribs wrapping cleanly into torso skin
    for i in range(5):
        rz = 0.37 + i * 0.058
        rw = 0.165 + (i if i < 3 else 4 - i) * 0.018
        for s in (-1, 1):
            ft.add(ft.chain(
                [(0, 0.20, rz + 0.018), (s * rw * 0.80, 0.155, rz), (s * rw, 0.055, rz - 0.01), (s * rw * 0.65, -0.04, rz)],
                [0.016, 0.017, 0.016, 0.015], 0.018
            ), 0.026)
    # Protruding hunched spine vertebrae & sharp scapulae
    for i in range(9):
        vz = 0.08 + i * 0.082
        vy = -0.105 + i * 0.016 + math.sin(i * 0.42) * 0.018
        ft.add(ft.ellipsoid((0, vy, vz), (0.025, 0.036, 0.030)), 0.022)
    for s in (-1, 1):
        ft.add(ft.ellipsoid((s * 0.135, -0.045, 0.64), (0.072, 0.045, 0.12), rot_y=s * 0.26), 0.036)
        ft.add(ft.capsule((0, 0.18, 0.70), (s * 0.245, 0.10, 0.71), 0.024, 0.030), 0.028)
        # Organic deltoid cap overhanging shoulder joint seamlessly!
        ft.add(ft.ellipsoid((s * 0.255, 0.095, 0.68), (0.076, 0.070, 0.078)), 0.045)
    # TWO faint agonized human faces pushing out under the stretched ribcage & belly skin!
    ft.press_face((-0.05, 0.19, 0.49), (-0.18, 0.96, 0.18), 0.165, scream=1.0, roll=0.25, relief=0.82)
    ft.press_face((0.06, 0.16, 0.31), (0.28, 0.94, -0.12), 0.135, scream=0.85, roll=-0.35, relief=0.72)
    ft.noise(0.0085, 20.0, seed=101)

    flesh_tint = lambda co, no: np.tile([0.88, 0.83, 0.77], (len(co), 1)) * (0.76 + 0.24 * np.clip(co[:, 2] + 0.25, 0, 1))[:, None]
    ft.to_object("Husk_Torso", 1700, flesh_mat, col, loc=(0, 0, 0.92), uv_scale=1.9,
                 tint=flesh_tint, ao_strength=0.92, cavity_boost=0.46, dark_strength=0.92)

    # --- 1B. CROOKED CRANE NECK & HALF-MELTED SILENT-SCREAM HEAD ---
    fh = Field((-0.20, -0.18, -0.06), (0.20, 0.28, 0.50), 0.0072)
    fh.add(fh.chain([(0, 0, -0.02), (0.012, 0.035, 0.095), (0.022, 0.068, 0.195)], [0.062, 0.046, 0.054], 0.026))
    for s in (-1, 1):
        fh.add(fh.capsule((s * 0.035, 0.038, 0.0), (s * 0.056, 0.030, 0.19), 0.015, 0.013), 0.016)
    # Stretched cranium + unhinged jaw
    fh.add(fh.ellipsoid((0.018, 0.072, 0.315), (0.092, 0.112, 0.136), rot_x=0.14), 0.035)
    fh.add(fh.ellipsoid((0.020, 0.115, 0.198), (0.064, 0.072, 0.098), rot_x=-0.18), 0.036)
    # Brow ridge & cheekbones
    fh.add(fh.ellipsoid((0.018, 0.160, 0.345), (0.074, 0.028, 0.024)), 0.018)
    for s in (-1, 1):
        fh.add(fh.ellipsoid((0.018 + s * 0.066, 0.142, 0.280), (0.028, 0.028, 0.030)), 0.018)
        eye_c = (0.018 + s * 0.040, 0.176, 0.312)
        fh.cut(fh.ellipsoid(eye_c, (0.028, 0.034, 0.024)), 0.012)
        fh.mark_dark(fh.ellipsoid((eye_c[0], eye_c[1] - 0.014, eye_c[2]), (0.035, 0.038, 0.028)))
        fh.cut(fh.ellipsoid((0.018 + s * 0.072, 0.128, 0.232), (0.028, 0.038, 0.040)), 0.018)
    # Agonized vertical stretched mouth cavern
    fh.cut(fh.ellipsoid((0.020, 0.175, 0.212), (0.034, 0.048, 0.064)), 0.012)
    fh.mark_dark(fh.ellipsoid((0.020, 0.155, 0.212), (0.040, 0.054, 0.070)))
    fh.noise(0.0045, 32.0, seed=102)

    head_obj = fh.to_object("Husk_Head", 1000, flesh_mat, col, loc=(0, 0.14, 1.64), uv_scale=2.4,
                            tint=flesh_tint, ao_strength=0.95, cavity_boost=0.52, dark_strength=0.96)

    # Torn 1950s black-rubber breathing mask dangling askew off the right jaw + brass filter ring + hanging hose!
    bm_m = bmesh.new()
    bmesh.ops.create_cone(bm_m, cap_ends=True, cap_tris=False, segments=12, radius1=0.056, radius2=0.028, depth=0.078)
    mask_obj = create_mesh_obj("Husk_Mask", bm_m, mask_mat, col, loc=(0.078, 0.285, 1.80),
                               rot=(-1.15, 0.45, -0.68), smooth=True)
    ring_obj = add_torus_ring("Husk_MaskRing", 0.032, 0.008, major_segs=12, minor_segs=6,
                              loc=(0.098, 0.312, 1.77), rot=(1.1, 0.4, 0.2), mat=brass_mat, col=col)
    hose_obj = add_limb_tube(
        "Husk_Hose",
        [
            (Vector((0.095, 0.305, 1.76)), 0.016),
            (Vector((0.155, 0.265, 1.58)), 0.015),
            (Vector((0.185, 0.175, 1.38)), 0.014),
            (Vector((0.150, 0.125, 1.20)), 0.013),
        ],
        segs=7, mat=hose_mat, col=col, smooth=True
    )
    for child in (mask_obj, ring_obj, hose_obj):
        parent_keep_world(child, head_obj)

    # --- 1C. HYPER-ELONGATED SPIDER ARMS (seamless overlap at shoulders/elbows!) ---
    for side_tag, s in (("L", -1), ("R", 1)):
        sh_loc = (s * 0.25, 0.095, 1.60)
        fu = Field((-0.11, -0.11, -0.56), (0.11, 0.11, 0.10), 0.008)
        fu.add(fu.chain([(0, 0, 0.03), (s * 0.015, 0.01, -0.24), (s * 0.02, 0.02, -0.50)], [0.062, 0.038, 0.044], 0.024))
        fu.add(fu.ellipsoid((s * 0.022, -0.012, -0.49), (0.042, 0.045, 0.048)), 0.020)
        fu.noise(0.004, 26.0, seed=110 + (0 if s < 0 else 1))
        fu.to_object(f"Husk_Arm{side_tag}_Upper", 440, flesh_mat, col, loc=sh_loc, uv_scale=2.2,
                     tint=flesh_tint, ao_strength=0.90, cavity_boost=0.40)

        el_loc = (sh_loc[0] + s * 0.02, sh_loc[1] + 0.02, sh_loc[2] - 0.50)
        ff = Field((-0.09, -0.09, -0.68), (0.09, 0.11, 0.08), 0.008)
        ff.add(ff.chain([(0, 0, 0.02), (0, 0.02, -0.29), (0, 0.038, -0.62)], [0.043, 0.032, 0.030], 0.020))
        ff.add(ff.capsule((0, -0.014, -0.06), (0, 0.014, -0.57), 0.016, 0.013), 0.015)
        ff.add(ff.ellipsoid((s * 0.024, 0.032, -0.35), (0.026, 0.028, 0.040)), 0.016)
        ff.noise(0.004, 28.0, seed=120 + (0 if s < 0 else 1))
        ff.to_object(f"Husk_Arm{side_tag}_Fore", 440, flesh_mat, col, loc=el_loc, uv_scale=2.2,
                     tint=flesh_tint, ao_strength=0.90, cavity_boost=0.42)

        wr_loc = (el_loc[0], el_loc[1] + 0.038, el_loc[2] - 0.62)
        fha = Field((-0.14, -0.10, -0.36), (0.14, 0.14, 0.06), 0.0065)
        fha.add(fha.ellipsoid((0, 0.01, -0.055), (0.050, 0.026, 0.064)), 0.014)
        for bx, by, bz, tx, ty, tz in [
            (-s * 0.058, 0.030, -0.05, -s * 0.098, 0.070, -0.145),
            (-s * 0.036, 0.016, -0.10, -s * 0.054, 0.072, -0.295),
            (-s * 0.010, 0.018, -0.105, -s * 0.012, 0.080, -0.325),
            (s * 0.018, 0.016, -0.10, s * 0.028, 0.070, -0.298),
            (s * 0.042, 0.012, -0.09, s * 0.064, 0.056, -0.255),
        ]:
            mx, my, mz = (bx + tx) * 0.5, (by + ty) * 0.5 + 0.020, (bz + tz) * 0.5
            fha.add(fha.chain([(bx, by, bz), (mx, my, mz), (tx, ty, tz)], [0.013, 0.010, 0.0065], 0.006), 0.011)
        hand_tint = lambda co, no: np.tile([0.76, 0.68, 0.60], (len(co), 1)) * (0.38 + 0.62 * np.clip((co[:, 2] + 0.32) / 0.32, 0, 1))[:, None]
        fha.to_object(f"Husk_Arm{side_tag}_Hand", 500, flesh_mat, col, loc=wr_loc, uv_scale=2.6,
                      tint=hand_tint, ao_strength=0.92, cavity_boost=0.45)

    # --- 1D. WITHERED ASYMMETRIC LEGS ---
    for side_tag, s in (("L", -1), ("R", 1)):
        hip_loc = (s * 0.105, -0.01, 0.93)
        fl = Field((-0.12, -0.16, -0.96), (0.12, 0.16, 0.08), 0.009)
        knee_x = s * (0.038 if s < 0 else -0.018)
        fl.add(fl.chain(
            [(0, 0, 0.02), (knee_x, 0.055, -0.44), (s * 0.01, -0.035, -0.89), (s * 0.01, 0.070, -0.92)],
            [0.068, 0.044, 0.030, 0.028], 0.024
        ))
        fl.add(fl.ellipsoid((knee_x, 0.068, -0.44), (0.044, 0.044, 0.048)), 0.018)
        fl.noise(0.005, 22.0, seed=130 + (0 if s < 0 else 1))
        fl.to_object(f"Husk_Leg{side_tag}", 500, flesh_mat, col, loc=hip_loc, uv_scale=2.1,
                     tint=flesh_tint, ao_strength=0.90, cavity_boost=0.40)


# ---------------------------------------------------------------------------
# 2. SEEP MASS — CHURNING ABSORBED-FLESH SURGE (seep_mass.glb)
# ---------------------------------------------------------------------------

def build_seep_mass(col, mats):
    seep_mat = mats["seep_ichor"]
    pale_mat = mats["husk_flesh"]

    # --- 2A. CRAGGY WRITHING TAR-FLESH WAVE WITH 5 LARGE HIGH-RELIEF SCREAMING FACES! ---
    fc = Field((-1.32, -1.32, -0.04), (1.32, 1.32, 1.15), 0.022)
    # Jagged undulating organic mass (asymmetrical rising crest, NOT a smooth dome!)
    fc.add(fc.ellipsoid((0, 0, 0.18), (0.95, 0.88, 0.42)))
    fc.add(fc.ellipsoid((0.05, 0.18, 0.46), (0.58, 0.52, 0.44)), 0.22)
    fc.add(fc.ellipsoid((-0.44, 0.16, 0.34), (0.48, 0.46, 0.38)), 0.20)
    fc.add(fc.ellipsoid((0.48, -0.10, 0.32), (0.48, 0.46, 0.36)), 0.20)
    fc.add(fc.ellipsoid((-0.12, -0.44, 0.28), (0.52, 0.46, 0.32)), 0.20)
    # Spreading slimy pseudopod tendrils gripping the floor
    for i in range(7):
        a = i * (math.pi * 2.0 / 7.0) + 0.18
        fc.add(fc.chain(
            [(math.cos(a) * 0.45, math.sin(a) * 0.45, 0.16),
             (math.cos(a + 0.22) * 0.88, math.sin(a + 0.22) * 0.88, 0.09),
             (math.cos(a + 0.06) * 1.18, math.sin(a + 0.06) * 1.18, 0.04)],
            [0.18, 0.11, 0.055], 0.06
        ), 0.12)
    fc.cut(fc.box((0, 0, -0.50), (2.2, 2.2, 0.50)), 0.02)

    # FIVE LARGE, UNMISTAKABLE, HIGH-RELIEF SCREAMING HUMAN FACES erupting out of the tar!
    face_specs = [
        ((0.02, 0.42, 0.62), (0.04, 0.78, 0.62), 0.52, 1.0, 0.14),   # Hero central screaming face!
        ((-0.48, 0.32, 0.46), (-0.58, 0.68, 0.45), 0.44, 1.0, -0.32),
        ((0.52, 0.24, 0.44), (0.64, 0.58, 0.50), 0.42, 0.95, 0.38),
        ((-0.38, -0.44, 0.38), (-0.52, -0.68, 0.52), 0.40, 0.90, 0.22),
        ((0.36, -0.48, 0.36), (0.48, -0.72, 0.50), 0.38, 1.0, -0.28),
    ]
    for c, n, sz, scr, rl in face_specs:
        fc.press_face(c, n, sz, scream=scr, roll=rl, relief=1.35)

    # THREE DESPERATE HANDS pressing up through the glistening tar membrane!
    fc.press_hand((0.28, 0.66, 0.34), (0.35, 0.85, 0.40), 0.32, roll=0.3, splay=1.15)
    fc.press_hand((-0.66, 0.06, 0.32), (-0.88, 0.20, 0.42), 0.30, roll=-0.5, splay=1.1)
    fc.press_hand((0.66, -0.18, 0.30), (0.88, -0.22, 0.42), 0.28, roll=0.6, splay=1.05)
    fc.noise(0.024, 9.0, seed=201)

    # Pale drowned-flesh highlights on raised protruding faces/ridges -> deep tar-brown in low troughs!
    def seep_tint(co, no):
        h_mask = np.clip((co[:, 2] - 0.16) / 0.52, 0.0, 1.0) ** 0.85
        low = np.array([0.36, 0.22, 0.13], dtype=np.float32)
        high = np.array([1.15, 0.98, 0.82], dtype=np.float32)
        return low[None, :] * (1.0 - h_mask[:, None]) + high[None, :] * h_mask[:, None]

    fc.to_object("Seep_Core", 2600, seep_mat, col, loc=(0, 0, 0), uv_scale=1.5,
                 tint=seep_tint, ao_strength=0.92, cavity_boost=0.55, dark_strength=0.98)

    # --- 2B. FIVE CROOKED DESPERATELY REACHING HUMAN ARMS (varied bends & splayed outward angles!) ---
    arm_configs = [
        (0.42, 0.38, 0.42, 0.62, -0.22, 0.32, 0.92),
        (-0.54, 0.26, 0.38, 0.55, 0.32, -0.28, 1.04),
        (0.58, -0.26, 0.34, -0.52, -0.35, 0.24, 0.88),
        (-0.36, -0.54, 0.34, -0.58, 0.24, -0.22, 0.96),
        (0.04, -0.22, 0.56, 0.38, 0.08, 0.12, 1.08),
    ]
    for i, (bx, by, bz, rx, ry, rz, sc) in enumerate(arm_configs):
        fa = Field((-0.24, -0.24, -0.06), (0.24, 0.26, 1.04), 0.0085)
        elbow_x = 0.08 * (1 if i % 2 == 0 else -1)
        elbow_y = 0.09
        fa.add(fa.chain(
            [(0, 0, -0.02), (elbow_x, elbow_y, 0.36), (elbow_x * 0.4, elbow_y + 0.10, 0.72)],
            [0.060, 0.042, 0.032], 0.022
        ))
        # Prominent bony elbow knob
        fa.add(fa.ellipsoid((elbow_x, elbow_y - 0.015, 0.36), (0.042, 0.044, 0.044)), 0.016)
        wx, wy = elbow_x * 0.4, elbow_y + 0.10
        fa.add(fa.ellipsoid((wx, wy, 0.78), (0.048, 0.026, 0.058)), 0.012)
        for fx, fy, fz, ftx, fty, ftz in [
            (-0.056, 0.020, 0.78, -0.102, 0.058, 0.86),
            (-0.034, 0.008, 0.82, -0.052, 0.056, 0.96),
            (-0.006, 0.010, 0.83, -0.008, 0.064, 0.99),
            (0.022, 0.008, 0.82, 0.032, 0.054, 0.95),
            (0.044, 0.004, 0.81, 0.066, 0.042, 0.91),
        ]:
            fa.add(fa.chain(
                [(wx + fx, wy + fy, fz), (wx + (fx + ftx) * 0.5, wy + (fy + fty) * 0.5 + 0.014, (fz + ftz) * 0.5), (wx + ftx, wy + fty, ftz)],
                [0.012, 0.0095, 0.006], 0.006
            ), 0.009)
        fa.noise(0.004, 24.0, seed=210 + i)
        arm_tint = lambda co, no: np.tile([0.82, 0.70, 0.58], (len(co), 1)) * (0.35 + 0.65 * np.clip(co[:, 2] / 0.85, 0, 1))[:, None]
        obj = fa.to_object(f"Seep_Arm_{i}", 440, pale_mat, col, loc=(bx, by, bz), uv_scale=2.4,
                           tint=arm_tint, ao_strength=0.90, cavity_boost=0.44)
        obj.rotation_euler = Euler((rx, ry, rz), 'XYZ')
        obj.scale = Vector((sc, sc, sc))


# ---------------------------------------------------------------------------
# 3. HOLLOW MILITIA — BLESSED MILITIA INQUISITOR (hollow_militia.glb)
# ---------------------------------------------------------------------------

def build_hollow_militia(col, mats):
    coat_mat = mats["militia_coat"]
    brass_mat = mats["brass_mask"]
    iron_mat = mats["rail_iron"]
    amber_mat = mats["amber_vial"]
    arc_mat = mats["arc_core"]
    leather_mat = mats["dark_rubber"]

    # --- 3A. TOWERING DRAPED INQUISITOR CASSOCK & MANTLE ---
    fb = Field((-0.52, -0.38, -0.02), (0.52, 0.38, 2.02), 0.0145)
    # Dramatic flaring floor-sweeping robes with deep vertical pleats
    fb.add(fb.chain([(0, -0.01, 0.06), (0, 0.0, 0.65), (0, 0.01, 1.24), (0, 0.01, 1.78)], [0.36, 0.27, 0.19, 0.25], 0.08))
    for i in range(11):
        a = (i / 11.0) * math.pi * 2.0
        fb.add(fb.capsule((math.cos(a) * 0.30, math.sin(a) * 0.23, 0.04), (math.cos(a) * 0.17, math.sin(a) * 0.14, 1.18), 0.052, 0.024), 0.036)
    # Sharp draped liturgical shoulder capelet (mantle) & towering high inquisitor collar
    fb.add(fb.ellipsoid((0, -0.01, 1.72), (0.42, 0.24, 0.18)), 0.045)
    fb.add(fb.capsule((0, -0.05, 1.80), (0, -0.04, 1.98), 0.155, 0.185), 0.024)
    fb.cut(fb.ellipsoid((0, 0.13, 1.94), (0.115, 0.14, 0.16)), 0.015)
    # Sculpted leather waist belt cinching the cassock
    fb.add(fb.ellipsoid((0, 0.01, 1.24), (0.225, 0.185, 0.048)), 0.016)
    # Ragged mud-caked bottom hem cut cleanly at Z=0
    fb.cut(fb.box((0, 0, -0.25), (1.2, 1.2, 0.25)), 0.01)
    for i in range(6):
        a = i * 1.08 + 0.2
        fb.cut(fb.ellipsoid((math.cos(a) * 0.34, math.sin(a) * 0.27, 0.02), (0.065, 0.065, 0.12)), 0.02)
    fb.noise(0.011, 13.0, seed=301)

    coat_tint = lambda co, no: np.tile([0.86, 0.85, 0.92], (len(co), 1)) * (0.46 + 0.54 * np.clip(co[:, 2] / 1.85, 0, 1))[:, None]
    body_obj = fb.to_object("Militia_Body", 1750, coat_mat, col, loc=(0, 0, 0), uv_scale=1.8,
                            tint=coat_tint, ao_strength=0.92, cavity_boost=0.40)

    # Proudly mounted Bronze Holy Union Chest Sigil, Leather Straps & 3 Glowing Lord's Tears Belt Vials!
    extras = []
    # Diagonal leather bandolier + waist belt buckle
    extras.append(add_box("Militia_Bandolier", (0.055, 0.035, 0.62), loc=(0.0, 0.235, 1.50), rot=(0, 0.56, 0), mat=leather_mat, col=col))
    # Bronze Holy Union Ring & Cross sitting cleanly PROUD of chest at Y = +0.255!
    extras.append(add_torus_ring("Militia_SigilRing", 0.11, 0.020, major_segs=16, minor_segs=6,
                                 loc=(0, 0.255, 1.55), rot=(math.pi * 0.5, 0, 0), mat=brass_mat, col=col))
    extras.append(add_box("Militia_SigilV", (0.026, 0.028, 0.32), loc=(0, 0.255, 1.53), mat=brass_mat, col=col))
    extras.append(add_box("Militia_SigilH", (0.20, 0.028, 0.026), loc=(0, 0.255, 1.57), mat=brass_mat, col=col))
    for vi, vx in enumerate((-0.115, 0.0, 0.115)):
        extras.append(add_cyl(f"Militia_Vial_{vi}", 0.020, 0.020, 0.105, segs=8,
                              loc=(vx, 0.238, 1.24), rot=(0.06, 0, 0), mat=amber_mat, col=col))
        extras.append(add_cyl(f"Militia_VialCap_{vi}", 0.024, 0.024, 0.026, segs=8,
                              loc=(vx, 0.238, 1.30), mat=brass_mat, col=col))
    for ex in extras:
        parent_keep_world(ex, body_obj)

    # --- 3B. COWELED HEAD + HAMMERED-BRASS FUNERARY DEATH-MASK + SPIKED IRON HALO ---
    fh = Field((-0.22, -0.24, -0.04), (0.22, 0.22, 0.46), 0.008)
    fh.add(fh.ellipsoid((0, -0.02, 0.20), (0.145, 0.165, 0.195)))
    fh.add(fh.capsule((0, -0.04, 0.29), (0, -0.16, 0.36), 0.11, 0.042), 0.045)
    fh.cut(fh.ellipsoid((0, 0.125, 0.185), (0.098, 0.092, 0.145)), 0.015)
    fh.noise(0.006, 18.0, seed=302)
    head_obj = fh.to_object("Militia_Head", 750, coat_mat, col, loc=(0, 0.01, 1.88), uv_scale=2.4,
                            tint=coat_tint, ao_strength=0.92, cavity_boost=0.38)

    fm = Field((-0.12, -0.04, -0.02), (0.12, 0.17, 0.35), 0.0058)
    fm.add(fm.ellipsoid((0, 0.062, 0.170), (0.084, 0.064, 0.136)))
    fm.add(fm.ellipsoid((0, 0.090, 0.084), (0.056, 0.046, 0.072)), 0.026)
    fm.add(fm.ellipsoid((0, 0.115, 0.230), (0.068, 0.024, 0.022)), 0.014)
    # Sharp nasal bridge & sunken cheekbones with ZERO eyeholes (just two dark weeping rivet punctures!)
    fm.add(fm.capsule((0, 0.118, 0.222), (0, 0.128, 0.155), 0.012, 0.018), 0.012)
    for s in (-1, 1):
        fm.cut(fm.ellipsoid((s * 0.034, 0.126, 0.198), (0.010, 0.018, 0.010)), 0.003)
        fm.mark_dark(fm.ellipsoid((s * 0.034, 0.118, 0.198), (0.016, 0.022, 0.016)))
    fm.noise(0.0022, 42.0, seed=303)
    mask_obj = fm.to_object("Militia_BrassMask", 600, brass_mat, col, loc=(0, 0.050, 1.90), uv_scale=3.4,
                            ao_strength=0.84, cavity_boost=0.46, dark_strength=0.94)
    halo = add_torus_ring("Militia_IronHalo", 0.22, 0.015, major_segs=18, minor_segs=6,
                          loc=(0, -0.05, 2.09), rot=(math.pi * 0.5 - 0.12, 0, 0), mat=iron_mat, col=col)
    head_kids = [mask_obj, halo]
    # 5 thin iron liturgical spikes radiating from the halo crown!
    for si in range(5):
        sa = (si - 2) * 0.42 + math.pi * 0.5
        sx = math.cos(sa) * 0.28
        sz = 2.09 + math.sin(sa) * 0.28
        head_kids.append(add_cyl(f"Militia_HaloSpike_{si}", 0.009, 0.002, 0.14, segs=5,
                                 loc=(sx, -0.05, sz), rot=(0, -(sa - math.pi * 0.5), 0), mat=iron_mat, col=col))
    for child in head_kids:
        parent_keep_world(child, head_obj)

    # --- 3C. LEFT ARM + HANGING AMBER TEARS CENSER ---
    fal = Field((-0.14, -0.14, -0.88), (0.14, 0.16, 0.10), 0.009)
    fal.add(fal.chain([(0, 0, 0.02), (-0.04, 0.03, -0.38), (-0.02, 0.09, -0.76)], [0.074, 0.058, 0.044], 0.026))
    fal.add(fal.ellipsoid((-0.02, 0.10, -0.80), (0.038, 0.046, 0.058)), 0.014)
    arm_l = fal.to_object("Militia_ArmL", 480, coat_mat, col, loc=(-0.38, 0.02, 1.72), uv_scale=2.2,
                          tint=coat_tint, ao_strength=0.90)
    chain_l = add_cyl("Militia_CenserChain", 0.006, 0.006, 0.24, segs=6, loc=(-0.40, 0.12, 0.80), mat=brass_mat, col=col)
    censer = add_cyl("Militia_Censer", 0.038, 0.026, 0.14, segs=8, loc=(-0.40, 0.12, 0.64), mat=amber_mat, col=col)
    censer_cap = add_cyl("Militia_CenserCap", 0.042, 0.012, 0.05, segs=8, loc=(-0.40, 0.12, 0.72), mat=brass_mat, col=col)
    for k in (chain_l, censer, censer_cap):
        parent_keep_world(k, arm_l)

    # --- 3D. RIGHT ARM + 2.5m HOLY UNION MAGNETIC-RAIL ARC LANCE (properly parented!) ---
    far = Field((-0.14, -0.14, -0.80), (0.14, 0.28, 0.10), 0.009)
    far.add(far.chain([(0, 0, 0.02), (0.04, 0.06, -0.35), (0.02, 0.22, -0.60)], [0.074, 0.058, 0.046], 0.026))
    far.add(far.ellipsoid((0.02, 0.24, -0.62), (0.042, 0.048, 0.050)), 0.014)
    arm_r = far.to_object("Militia_ArmR", 480, coat_mat, col, loc=(0.38, 0.02, 1.72), uv_scale=2.2,
                          tint=coat_tint, ao_strength=0.90)

    # 2.5m Twin-Rail Magnetic Purification Lance gripped right in the right hand at (0.40, 0.26, 1.10)!
    lance_parts = []
    lance_parts.append(add_cyl("Militia_LanceShaft", 0.024, 0.028, 2.05, segs=8, loc=(0.40, 0.26, 1.12), rot=(-0.08, 0, 0), mat=iron_mat, col=col))
    lance_parts.append(add_box("Militia_LanceGuard", (0.20, 0.05, 0.045), loc=(0.40, 0.31, 1.78), mat=brass_mat, col=col, bevel=0.009))
    for rx in (-0.062, 0.062):
        lance_parts.append(add_box(f"Militia_Rail_{rx:.2f}", (0.022, 0.036, 0.68), loc=(0.40 + rx, 0.34, 2.15), rot=(-0.08, 0, 0), mat=iron_mat, col=col))
    for ci, cz in enumerate((1.88, 1.99, 2.10)):
        lance_parts.append(add_torus_ring(f"Militia_Coil_{ci}", 0.080, 0.015, major_segs=14, minor_segs=6,
                                          loc=(0.40, 0.32 + ci * 0.009, cz), rot=(0.08, 0, 0), mat=brass_mat, col=col))
    bm_a = bmesh.new()
    bmesh.ops.create_icosphere(bm_a, subdivisions=1, radius=0.062)
    arc_obj = create_mesh_obj("Militia_ArcCore", bm_a, arc_mat, col, loc=(0.40, 0.36, 2.38), smooth=False)
    lance_parts.append(arc_obj)
    for lp in lance_parts:
        parent_keep_world(lp, arm_r)


# ---------------------------------------------------------------------------
# 4. OVERWATCHER EYE — BIO-MECHANICAL SURVEILLANCE UNIT (overwatcher_eye.glb)
# ---------------------------------------------------------------------------

def build_overwatcher_eye(col, mats):
    enamel_mat = mats["eye_enamel"]
    brass_mat = mats["brass_mask"]
    iron_mat = mats["rail_iron"]
    iris_mat = mats["eye_iris"]
    hose_mat = mats["hose_black"]
    seep_mat = mats["seep_ichor"]

    # --- 4A. RIVETED 1950s BIO-MECHANICAL CHASSIS ---
    fc = Field((-0.44, -0.48, -0.44), (0.44, 0.48, 0.44), 0.011)
    fc.add(fc.ellipsoid((0, 0, 0), (0.36, 0.40, 0.33)))
    fc.add(fc.box((0, -0.06, 0.30), (0.045, 0.22, 0.095), round_r=0.015), 0.03)
    fc.add(fc.ellipsoid((0, -0.34, 0.02), (0.21, 0.14, 0.19)), 0.04)
    # Recessed optical socket on +Y front (unobstructed!)
    fc.cut(fc.ellipsoid((0, 0.38, 0.0), (0.22, 0.16, 0.22)), 0.02)
    fc.mark_dark(fc.ellipsoid((0, 0.34, 0.0), (0.24, 0.15, 0.24)))
    for s in (-1, 1):
        for gz in (-0.08, 0.0, 0.08):
            fc.cut(fc.box((s * 0.35, -0.04, gz), (0.05, 0.14, 0.014)), 0.006)
    chassis = fc.to_object("Eye_Chassis", 1300, enamel_mat, col, loc=(0, 0, 0), uv_scale=2.2,
                           ao_strength=0.88, cavity_boost=0.45, dark_strength=0.90)

    chassis_kids = []
    # Vertical brass housing collar behind the eye (NEVER blocks the lens!)
    chassis_kids.append(add_torus_ring("Eye_BrassCollar", 0.37, 0.026, major_segs=20, minor_segs=8,
                                       loc=(0, -0.06, 0), rot=(math.pi * 0.5, 0, 0), mat=brass_mat, col=col))
    chassis_kids.append(add_cyl("Eye_Barrel", 0.225, 0.255, 0.18, segs=18,
                                loc=(0, 0.33, 0.0), rot=(math.pi * 0.5, 0, 0), mat=brass_mat, col=col))
    # 3 Underside syringe-like biological sample claws w/ amber Tears droplets on their tips!
    for i in range(3):
        a = i * (math.pi * 2.0 / 3.0) + 0.52
        px, py = math.cos(a) * 0.15, math.sin(a) * 0.15
        tip = Vector((px * 0.72, py * 0.72, -0.58))
        chassis_kids.append(add_limb_tube(
            f"Eye_ProbeClaw_{i}",
            [(Vector((px, py, -0.28)), 0.022), (Vector((px * 1.48, py * 1.48, -0.44)), 0.014), (tip, 0.005)],
            segs=6, mat=iron_mat, col=col, smooth=True
        ))
        bm_d = bmesh.new()
        bmesh.ops.create_uvsphere(bm_d, u_segments=7, v_segments=6, radius=0.018)
        chassis_kids.append(create_mesh_obj(f"Eye_SampleDrop_{i}", bm_d, seep_mat, col, loc=tip, smooth=True))
    for wi in range(2):
        wx = -0.11 + wi * 0.22
        chassis_kids.append(add_limb_tube(
            f"Eye_Wire_{wi}",
            [(Vector((wx, -0.18, -0.26)), 0.011), (Vector((wx * 1.35, -0.26, -0.48)), 0.009), (Vector((wx * 0.9, -0.22, -0.72)), 0.007)],
            segs=5, mat=hose_mat, col=col, smooth=True
        ))
    for k in chassis_kids:
        parent_keep_world(k, chassis)

    # --- 4B. CANTED CROWN GYRO HALO (mounted HIGH at z = +0.28 so the staring eye is 100% unobstructed!) ---
    gyro = add_torus_ring("Eye_GyroRing", 0.52, 0.022, major_segs=24, minor_segs=7,
                          loc=(0, -0.08, 0.28), rot=(-0.22, 0, 0), mat=brass_mat, col=col)
    bpy.context.view_layer.update()
    for i in range(6):
        a = (i / 6.0) * math.pi * 2.0
        fin = add_box(f"Eye_GyroFin_{i}", (0.042, 0.12, 0.085), loc=(math.cos(a) * 0.52, -0.08 + math.sin(a) * 0.52, 0.28),
                      rot=(0, 0, a), mat=iron_mat, col=col, bevel=0.008)
        parent_keep_world(fin, gyro)

    # --- 4C. 6-BLADE MECHANICAL CAMERA APERTURE SHUTTER ---
    shutter = add_torus_ring("Eye_Shutter", 0.215, 0.018, major_segs=18, minor_segs=6,
                             loc=(0, 0.42, 0.0), rot=(math.pi * 0.5, 0, 0), mat=iron_mat, col=col)
    for i in range(6):
        a = (i / 6.0) * math.pi * 2.0
        blade = add_box(f"Eye_Blade_{i}", (0.10, 0.014, 0.044),
                        loc=(math.cos(a) * 0.175, 0.425, math.sin(a) * 0.175),
                        rot=(0, a + 0.52, 0), mat=iron_mat, col=col)
        parent_keep_world(blade, shutter)

    # --- 4D. UNSETTLING BIO-MECHANICAL BLOODSHOT EYE LENS DOME ---
    bm_l = bmesh.new()
    bmesh.ops.create_uvsphere(bm_l, u_segments=18, v_segments=12, radius=0.195)
    uv = bm_l.loops.layers.uv.verify()
    for f in bm_l.faces:
        for lp in f.loops:
            co = lp.vert.co
            lp[uv].uv = (0.5 + co.x / 0.39, 0.5 + co.z / 0.39)
    create_mesh_obj("Eye_Lens", bm_l, iris_mat, col, loc=(0, 0.355, 0.0), scale=(1.0, 0.54, 1.0), auto_uv=False, smooth=True)


# ---------------------------------------------------------------------------
# Main Export + Visual Audit Renders
# ---------------------------------------------------------------------------

def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    os.makedirs(BLEND_DIR, exist_ok=True)
    os.makedirs(RENDER_DIR, exist_ok=True)

    reset_scene()

    iris_arr = tex_eye_bio_iris()
    mats = {
        "husk_flesh": make_ps1_material("CM_HuskFlesh", tex_drowned_corpse_tears(), roughness=0.34, metallic=0.04, use_vcol=True),
        "dark_rubber": make_ps1_material("CM_DarkRubber", np.full((16, 16, 4), (0.09, 0.095, 0.088, 1.0), dtype=np.float32), roughness=0.72),
        "hose_black": make_ps1_material("CM_HoseBlack", np.full((16, 16, 4), (0.05, 0.05, 0.055, 1.0), dtype=np.float32), roughness=0.82),
        "seep_ichor": make_ps1_material("CM_SeepIchor", tex_seep_tar_flesh(), roughness=0.18, metallic=0.05, use_vcol=True),
        "militia_coat": make_ps1_material("CM_MilitiaCoat", tex_liturgical_coat(), roughness=0.86, metallic=0.04, use_vcol=True),
        "brass_mask": make_ps1_material("CM_BrassMask", tex_hammered_brass_mask(), roughness=0.32, metallic=0.80, use_vcol=True),
        "rail_iron": make_ps1_material("CM_RailIron", np.full((16, 16, 4), (0.16, 0.17, 0.20, 1.0), dtype=np.float32), roughness=0.42, metallic=0.72),
        "amber_vial": make_ps1_material("CM_AmberVial", np.full((16, 16, 4), (0.90, 0.50, 0.12, 1.0), dtype=np.float32), roughness=0.18, emission_strength=1.5, use_vcol=False),
        "arc_core": make_ps1_material("CM_ArcCore", np.full((16, 16, 4), (0.86, 0.74, 1.0, 1.0), dtype=np.float32), roughness=0.10, emission_strength=5.5, use_vcol=False),
        "eye_enamel": make_ps1_material("CM_EyeEnamel", tex_eye_enamel(), roughness=0.40, metallic=0.52, use_vcol=True),
        "eye_iris": make_ps1_material("CM_EyeIris", iris_arr, roughness=0.10, metallic=0.08, emission_strength=1.35, emission_arr=iris_arr, use_vcol=False),
    }

    col_husk = make_collection("TearsHusk")
    col_seep = make_collection("SeepMass")
    col_militia = make_collection("HollowMilitia")
    col_eye = make_collection("OverwatcherEye")

    print("[CANON MONSTERS V2] Sculpting TearsHusk...")
    build_tears_husk(col_husk, mats)
    print("[CANON MONSTERS V2] Sculpting SeepMass...")
    build_seep_mass(col_seep, mats)
    print("[CANON MONSTERS V2] Sculpting HollowMilitia...")
    build_hollow_militia(col_militia, mats)
    print("[CANON MONSTERS V2] Sculpting OverwatcherEye...")
    build_overwatcher_eye(col_eye, mats)

    for col in (col_husk, col_seep, col_militia, col_eye):
        for o in col.all_objects:
            if o.type == 'MESH' and "Col" not in o.data.color_attributes:
                paint_gradient_vcol(o, z_min=0.0, z_max=2.4, bottom_mul=0.68, top_mul=1.0)

    exports = [
        (col_husk, "tears_husk.glb"),
        (col_seep, "seep_mass.glb"),
        (col_militia, "hollow_militia.glb"),
        (col_eye, "overwatcher_eye.glb"),
    ]
    for col, fname in exports:
        out_assets = os.path.join(ASSETS_DIR, fname)
        out_public = os.path.join(PUBLIC_MODELS_DIR, fname)
        export_collection_glb(col, out_assets)
        shutil.copy2(out_assets, out_public)
        print(f"[EXPORTED] {out_public}")

    offsets = [
        (col_husk, Vector((-3.6, 0.0, 0.0))),
        (col_seep, Vector((-1.1, 0.0, 0.0))),
        (col_militia, Vector((1.5, 0.0, 0.0))),
        (col_eye, Vector((3.8, 0.0, 1.35))),
    ]
    for col, off in offsets:
        for o in col.objects:
            if o.parent is None:
                o.location = o.location + off

    blend_path = os.path.join(BLEND_DIR, "canon_monsters.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)

    if DO_RENDERS:
        col_stage = make_collection("Stage")
        add_box("StageFloor", (16, 12, 0.1), loc=(0, 0, -0.05),
                mat=make_ps1_material("StageFloorMat", np.full((16, 16, 4), (0.04, 0.038, 0.046, 1.0), dtype=np.float32), roughness=0.92),
                col=col_stage)
        add_light("Key", 'POINT', loc=(-2.2, 4.8, 3.6), energy=360, color=(0.86, 0.82, 0.98), col=col_stage)
        add_light("Rim", 'POINT', loc=(3.2, -3.5, 2.8), energy=290, color=(0.98, 0.64, 0.36), col=col_stage)
        add_light("Fill", 'POINT', loc=(0.0, 3.8, 1.4), energy=105, color=(0.76, 0.80, 0.90), col=col_stage)
        add_light("FrontHusk", 'POINT', loc=(-3.0, 2.3, 1.9), energy=85, color=(0.92, 0.86, 0.82), col=col_stage)
        add_light("FrontSeep", 'POINT', loc=(-0.7, 2.1, 1.4), energy=95, color=(0.95, 0.82, 0.72), col=col_stage)
        add_light("FrontMilitia", 'POINT', loc=(2.1, 2.6, 2.1), energy=110, color=(0.95, 0.88, 0.78), col=col_stage)
        add_light("FrontEye", 'POINT', loc=(4.4, 1.9, 1.8), energy=75, color=(0.88, 0.86, 0.96), col=col_stage)

        render_shot(os.path.join(RENDER_DIR, "01_tears_husk.png"), cam_loc=(-2.9, 2.45, 1.38), target=(-3.6, 0.05, 1.15), lens=38.0, res=(800, 900))
        render_shot(os.path.join(RENDER_DIR, "02_seep_mass.png"), cam_loc=(-0.4, 2.15, 1.15), target=(-1.1, 0.05, 0.42), lens=36.0, res=(800, 720))
        render_shot(os.path.join(RENDER_DIR, "03_hollow_militia.png"), cam_loc=(2.35, 3.25, 1.45), target=(1.55, 0.05, 1.28), lens=36.0, res=(800, 900))
        render_shot(os.path.join(RENDER_DIR, "04_overwatcher_eye.png"), cam_loc=(4.50, 1.42, 1.40), target=(3.8, 0.02, 1.24), lens=42.0, res=(800, 720))
        render_shot(os.path.join(RENDER_DIR, "05_lineup_all_four.png"), cam_loc=(0.1, 7.1, 1.95), target=(0.1, 0.0, 1.15), lens=30.0, res=(1280, 720))

    print("[CANON MONSTERS V2] Done!")


if __name__ == "__main__":
    main()
