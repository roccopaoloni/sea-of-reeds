"""
Sea of Reeds (SCP-093): Overhaul PS1 Nightmare Monsters & Canon Props (Blender 5.3+)
====================================================================================
Sculpts, bakes AO/cavity vertex colors, textures (128-256px nearest), and exports
4 brand-new potato-friendly PS1 horror assets for Yellow & Red Tests:
  1. the_auditor.glb      — Yellow Test Floor +115 Acoustic Stalker (Faceless Liturgical Clerk)
  2. red_harvester.glb    — Red Test Canon Unclean Technician (Green-Brown Fluid Pursuer)
  3. him_apparition.glb   — Red Test Observation Abyssal Colossus ("HIM")
  4. strange_revolver.glb — Yellow Test Floor -54 Canon Anomalous 6-Round Revolver

Run headless:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --python models/scripts/build_overhaul_assets.py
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
    add_limb_tube,
    add_torus_ring,
    export_collection_glb,
    make_collection,
    make_ps1_material,
    paint_gradient_vcol,
    reset_scene,
)
from sdf_sculpt import Field

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
ASSETS_DIR = os.path.join(PROJECT_ROOT, "models", "assets")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models")


def parent_keep_world(child, parent):
    bpy.context.view_layer.update()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()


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


def tex_porcelain_mask(w=128, h=128, seed=7101):
    """Cracked yellowed office-porcelain with hairline dark fissures & oil grime."""
    n = _periodic_noise(w, h, seed, 5) * 0.55 + _periodic_noise(w, h, seed + 1, 14) * 0.30 + _periodic_noise(w, h, seed + 2, 36) * 0.15
    c1 = np.abs(_periodic_noise(w, h, seed + 10, 7) - 0.5)
    cracks = np.clip(1.0 - c1 * 32.0, 0, 1) ** 2.0
    stain = np.clip((_periodic_noise(w, h, seed + 19, 4) - 0.55) * 2.5, 0, 1)
    r = 0.78 + (n - 0.5) * 0.14 - cracks * 0.52 - stain * 0.14
    g = 0.72 + (n - 0.5) * 0.14 - cracks * 0.50 - stain * 0.18
    b = 0.58 + (n - 0.5) * 0.12 - cracks * 0.44 - stain * 0.24
    rgb = np.clip(np.stack([r, g, b], -1), 0.03, 1.0)
    return np.dstack([rgb, np.ones((h, w))]).astype(np.float32)


def tex_charcoal_cassock(w=128, h=128, seed=7201):
    """Damp charcoal wool suit-cassock with yellowed sweat/salt hems."""
    n = _periodic_noise(w, h, seed, 6) * 0.45 + _periodic_noise(w, h, seed + 1, 22) * 0.35 + _periodic_noise(w, h, seed + 2, 56) * 0.20
    weave = (np.sin(np.linspace(0, 64 * math.pi, w))[None, :] * 0.03 + np.sin(np.linspace(0, 48 * math.pi, h))[:, None] * 0.03)
    mold = np.clip((_periodic_noise(w, h, seed + 8, 5) - 0.62) * 2.8, 0, 1)
    r = 0.13 + (n - 0.5) * 0.08 + weave + mold * 0.14
    g = 0.12 + (n - 0.5) * 0.07 + weave + mold * 0.12
    b = 0.10 + (n - 0.5) * 0.06 + weave + mold * 0.04
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return np.dstack([rgb, np.ones((h, w))]).astype(np.float32)


def tex_tears_technician(w=128, h=128, seed=7301):
    """Torn 1974 Foundation khaki/grey coveralls soaked in sickly green-brown Tears ichor."""
    n = _periodic_noise(w, h, seed, 5) * 0.5 + _periodic_noise(w, h, seed + 1, 16) * 0.3 + _periodic_noise(w, h, seed + 2, 42) * 0.2
    ichor = np.clip((_periodic_noise(w, h, seed + 11, 6) * 0.6 + _periodic_noise(w, h, seed + 12, 15) * 0.4 - 0.46) * 3.0, 0, 1)
    r = 0.34 + (n - 0.5) * 0.14 - ichor * 0.14
    g = 0.36 + (n - 0.5) * 0.14 + ichor * 0.06
    b = 0.28 + (n - 0.5) * 0.12 - ichor * 0.22
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return np.dstack([rgb, np.ones((h, w))]).astype(np.float32)


def tex_green_brown_ichor(w=128, h=128, seed=7401):
    """Bioluminescent sickly olive-amber-brown Tears fluid with dark clots."""
    n = _periodic_noise(w, h, seed, 6) * 0.5 + _periodic_noise(w, h, seed + 1, 18) * 0.35 + _periodic_noise(w, h, seed + 2, 44) * 0.15
    vein = np.clip(1.0 - np.abs(_periodic_noise(w, h, seed + 9, 10) - 0.5) * 20.0, 0, 1)
    r = 0.30 + n * 0.24 - vein * 0.16
    g = 0.42 + n * 0.32 - vein * 0.18
    b = 0.08 + n * 0.10
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return np.dstack([rgb, np.ones((h, w))]).astype(np.float32)


def tex_him_obsidian_flesh(w=128, h=128, seed=7501):
    """Abyssal charred crimson-black sinew with faint oxidized iron ridges."""
    n = _periodic_noise(w, h, seed, 4) * 0.5 + _periodic_noise(w, h, seed + 1, 12) * 0.3 + _periodic_noise(w, h, seed + 2, 32) * 0.2
    ridge = np.clip((_periodic_noise(w, h, seed + 7, 8) - 0.58) * 3.0, 0, 1)
    r = 0.09 + n * 0.08 + ridge * 0.18
    g = 0.03 + n * 0.03 + ridge * 0.04
    b = 0.035 + n * 0.03 + ridge * 0.03
    rgb = np.clip(np.stack([r, g, b], -1), 0.01, 1.0)
    return np.dstack([rgb, np.ones((h, w))]).astype(np.float32)


def tex_gunmetal_brass(w=128, h=128, seed=7601):
    """Brushed cold steel with dark oil pitting for the Yellow Strange Revolver."""
    n = _periodic_noise(w, h, seed, 8) * 0.45 + _periodic_noise(w, h, seed + 1, 28) * 0.35 + _periodic_noise(w, h, seed + 2, 64) * 0.20
    brush = np.sin(np.linspace(0, 80 * math.pi, h))[:, None] * 0.04
    r = 0.28 + (n - 0.5) * 0.12 + brush
    g = 0.30 + (n - 0.5) * 0.12 + brush
    b = 0.33 + (n - 0.5) * 0.12 + brush
    rgb = np.clip(np.stack([r, g, b], -1), 0.04, 1.0)
    return np.dstack([rgb, np.ones((h, w))]).astype(np.float32)


def build_materials():
    return {
        "porcelain": make_ps1_material("Mat_AuditorPorcelain", tex_porcelain_mask(), roughness=0.42),
        "cassock": make_ps1_material("Mat_AuditorCassock", tex_charcoal_cassock(), roughness=0.92),
        "void_black": make_ps1_material("Mat_VoidBlack", np.full((32, 32, 4), [0.015, 0.012, 0.014, 1.0], dtype=np.float32), roughness=1.0),
        "tech_suit": make_ps1_material("Mat_TechSuit", tex_tears_technician(), roughness=0.86),
        "ichor": make_ps1_material("Mat_TearsIchor", tex_green_brown_ichor(), roughness=0.22, emission_strength=0.65),
        "him_flesh": make_ps1_material("Mat_HimFlesh", tex_him_obsidian_flesh(), roughness=0.72),
        "gunmetal": make_ps1_material("Mat_StrangeGunmetal", tex_gunmetal_brass(), roughness=0.38, metallic=0.72),
        "amber_rune": make_ps1_material("Mat_AmberRune", np.full((32, 32, 4), [0.95, 0.68, 0.18, 1.0], dtype=np.float32), roughness=0.2, emission_strength=1.4),
        "brass_grip": make_ps1_material("Mat_BrassGrip", np.full((32, 32, 4), [0.58, 0.44, 0.20, 1.0], dtype=np.float32), roughness=0.45, metallic=0.6),
    }


# ---------------------------------------------------------------------------
# 1. THE AUDITOR — Yellow Test Floor +115 Acoustic Stalker (the_auditor.glb)
# ---------------------------------------------------------------------------
def build_the_auditor(col, mats):
    """2.45m tall gaunt corporate-liturgical stalker with vertically-split porcelain mask & raking bone arms."""
    # Elongated narrow suit-cassock torso tapering to hovering dark hem
    ft = Field((-0.44, -0.34, -0.05), (0.44, 0.34, 2.05), 0.018)
    ft.add(ft.chain(
        [(0, 0, 0.06), (0, -0.02, 0.55), (0, 0.02, 1.15), (0, 0.06, 1.68), (0, 0.08, 1.92)],
        [0.24, 0.17, 0.135, 0.19, 0.13], 0.09
    ))
    # Sharp hunched shoulders
    ft.add(ft.ellipsoid((0, 0.04, 1.76), (0.32, 0.13, 0.11)), 0.06)
    # Liturgical tie / corporate stole relief down the chest
    ft.add(ft.box((0, 0.16, 1.38), (0.045, 0.025, 0.36), round_r=0.012), 0.02)
    # Subtle ribbed folds down the cassock skirt
    for ang in range(7):
        a = -1.2 + ang * 0.4
        px, py = math.sin(a) * 0.19, math.cos(a) * 0.16
        ft.add(ft.capsule((px * 0.72, py * 0.72, 0.95), (px * 1.12, py * 1.12, 0.08), 0.026, 0.036), 0.025)
    ft.noise(0.010, 14.0, seed=401)
    torso = ft.to_object("Auditor_Torso", 950, mats["cassock"], col, loc=(0, 0, 0), uv_scale=1.6, ao_strength=0.92, cavity_boost=0.42)

    # Tall elongated porcelain mask head with pitch-black vertical split cavity
    fh = Field((-0.20, -0.20, -0.08), (0.20, 0.24, 0.56), 0.0085)
    # Crane neck
    fh.add(fh.capsule((0, 0, -0.04), (0, 0.05, 0.14), 0.052, 0.045), 0.02)
    # Tall oval porcelain mask
    fh.add(fh.ellipsoid((0, 0.06, 0.32), (0.115, 0.11, 0.205)), 0.03)
    # Deep pitch-black vertical split down center of face (where the hymn listens)
    slit = fh.box((0, 0.145, 0.31), (0.018, 0.068, 0.145), round_r=0.008)
    fh.cut(slit, 0.010)
    fh.mark_dark(fh.box((0, 0.115, 0.31), (0.030, 0.072, 0.155), round_r=0.010))
    # Faint blind brow dents flanking the split
    for s in (-1, 1):
        eye = fh.ellipsoid((s * 0.054, 0.148, 0.355), (0.024, 0.022, 0.014))
        fh.cut(eye, 0.008)
        fh.mark_dark(eye)
    fh.noise(0.0035, 22.0, seed=402)
    head = fh.to_object("Auditor_Head", 580, mats["porcelain"], col, loc=(0, 0.08, 1.90), uv_scale=2.2, ao_strength=0.88, cavity_boost=0.5, dark_strength=0.98)
    parent_keep_world(head, torso)

    # Impossibly long thin raking arms with needle-long bone fingers
    for side, s in (("L", -1), ("R", 1)):
        fa = Field((-0.34, -0.30, -1.28), (0.34, 0.42, 0.14), 0.014)
        # Upper sleeve -> bony elbow -> elongated forearm -> spider-like hand
        fa.add(fa.chain(
            [(0, 0, 0), (s * 0.08, 0.04, -0.44), (s * 0.04, 0.14, -0.92), (s * 0.02, 0.18, -1.04)],
            [0.068, 0.042, 0.032, 0.042], 0.03
        ))
        # 4 impossibly long bone fingers
        for fi, fx in enumerate((-0.032, -0.010, 0.014, 0.034)):
            flen = 0.20 + (0.04 if fi in (1, 2) else 0.0)
            fa.add(fa.chain(
                [(s * 0.02 + fx, 0.18, -1.03), (s * 0.02 + fx * 1.35, 0.22, -1.03 - flen * 0.55), (s * 0.02 + fx * 1.1, 0.19, -1.03 - flen)],
                [0.012, 0.009, 0.006], 0.008
            ), 0.014)
        arm = fa.to_object(f"Auditor_Arm{side}", 440, mats["cassock"], col, loc=(s * 0.30, 0.05, 1.74), uv_scale=1.8, ao_strength=0.9)
        parent_keep_world(arm, torso)

    return torso


# ---------------------------------------------------------------------------
# 2. RED HARVESTER — Canon Red Test Unclean Technician (red_harvester.glb)
# ---------------------------------------------------------------------------
def build_red_harvester(col, mats):
    """Mutated 1974 Foundation technician bursting with green-brown Tears fluid & one grotesque dragged arm."""
    ft = Field((-0.44, -0.34, -0.10), (0.44, 0.40, 0.96), 0.014)
    # Ruptured hunched torso in coveralls
    ft.add(ft.chain(
        [(0, 0, 0.02), (0, 0.03, 0.26), (0.02, 0.07, 0.56), (0.03, 0.12, 0.78)],
        [0.16, 0.15, 0.21, 0.17], 0.08
    ))
    # Torn diagonal chest fissure where Tears fluid leaks
    fissure = ft.capsule((-0.10, 0.21, 0.36), (0.14, 0.20, 0.64), 0.055, 0.048)
    ft.cut(fissure, 0.025)
    ft.mark_dark(fissure)
    # Absorbed screaming face pressing out of shoulder/chest
    ft.press_face((-0.11, 0.17, 0.58), (-0.35, 0.92, 0.12), 0.15, scream=1.0, roll=-0.28, relief=0.85)
    # Asymmetric swollen right shoulder (mutated Unclean mass)
    ft.add(ft.ellipsoid((0.26, 0.08, 0.70), (0.13, 0.12, 0.14)), 0.06)
    ft.add(ft.ellipsoid((-0.23, 0.05, 0.68), (0.08, 0.08, 0.09)), 0.04)
    ft.noise(0.010, 18.0, seed=501)
    torso = ft.to_object("Harv_Torso", 950, mats["tech_suit"], col, loc=(0, 0, 0.92), uv_scale=1.8, ao_strength=0.92, cavity_boost=0.45, dark_strength=0.92)

    # Glowing green-brown fluid core pulsing inside the torn chest fissure
    fc = Field((-0.18, 0.05, 0.26), (0.20, 0.28, 0.72), 0.012)
    fc.add(fc.capsule((-0.07, 0.17, 0.36), (0.11, 0.16, 0.62), 0.042, 0.036))
    fc.add(fc.ellipsoid((0.02, 0.19, 0.48), (0.055, 0.045, 0.07)), 0.03)
    fc.noise(0.008, 24.0, seed=502)
    core = fc.to_object("Harv_FluidCore", 260, mats["ichor"], col, loc=(0, 0, 0.92), uv_scale=2.5, ao_strength=0.5)
    parent_keep_world(core, torso)

    # Head: melted eyeless scream with half-fused cracked respirator snout
    fh = Field((-0.20, -0.18, -0.06), (0.20, 0.26, 0.44), 0.009)
    fh.add(fh.capsule((0, 0, -0.02), (0.01, 0.04, 0.13), 0.062, 0.055), 0.02)
    fh.add(fh.ellipsoid((0.01, 0.05, 0.26), (0.105, 0.115, 0.14)), 0.03)
    # Gaping jaw tear
    jaw_cut = fh.ellipsoid((0.01, 0.15, 0.19), (0.052, 0.065, 0.065))
    fh.cut(jaw_cut, 0.012)
    fh.mark_dark(jaw_cut)
    for s in (-1, 1):
        es = fh.ellipsoid((0.01 + s * 0.042, 0.145, 0.285), (0.026, 0.028, 0.020))
        fh.cut(es, 0.010)
        fh.mark_dark(es)
    fh.noise(0.006, 22.0, seed=503)
    head = fh.to_object("Harv_Head", 480, mats["porcelain"], col, loc=(0.02, 0.10, 1.72), uv_scale=2.0, ao_strength=0.92, dark_strength=0.95)
    parent_keep_world(head, torso)

    # Right Arm: grotesque 1.35m overgrown dragged Unclean meat-claw!
    fr = Field((-0.24, -0.24, -1.36), (0.34, 0.42, 0.16), 0.016)
    fr.add(fr.chain(
        [(0, 0, 0), (0.10, 0.06, -0.45), (0.06, 0.16, -0.92), (0.04, 0.20, -1.16)],
        [0.095, 0.082, 0.092, 0.075], 0.05
    ))
    for fx in (-0.055, -0.015, 0.025, 0.062):
        fr.add(fr.capsule((0.04 + fx, 0.20, -1.14), (0.04 + fx * 1.25, 0.28, -1.33), 0.018, 0.008), 0.018)
    fr.noise(0.010, 18.0, seed=504)
    arm_r = fr.to_object("Harv_ArmR", 460, mats["tech_suit"], col, loc=(0.28, 0.08, 1.62), uv_scale=1.6, ao_strength=0.9)
    parent_keep_world(arm_r, torso)

    # Left Arm: human-scaled twitching limb
    fl = Field((-0.22, -0.20, -0.82), (0.20, 0.28, 0.12), 0.014)
    fl.add(fl.chain([(0, 0, 0), (-0.06, 0.05, -0.35), (-0.03, 0.14, -0.68)], [0.065, 0.048, 0.042], 0.03))
    arm_l = fl.to_object("Harv_ArmL", 280, mats["tech_suit"], col, loc=(-0.24, 0.05, 1.60), uv_scale=1.8, ao_strength=0.9)
    parent_keep_world(arm_l, torso)

    # Legs (asymmetrical limping gait)
    for side, s in (("L", -1), ("R", 1)):
        fg = Field((-0.18, -0.18, -0.96), (0.18, 0.20, 0.10), 0.016)
        fg.add(fg.chain([(0, 0, 0), (s * 0.03, 0.04, -0.45), (s * 0.02, -0.02, -0.88)], [0.082, 0.062, 0.055], 0.03))
        fg.add(fg.ellipsoid((s * 0.02, 0.05, -0.90), (0.062, 0.105, 0.045)), 0.02)
        leg = fg.to_object(f"Harv_Leg{side}", 260, mats["tech_suit"], col, loc=(s * 0.11, 0, 0.92), uv_scale=1.8, ao_strength=0.92)
        parent_keep_world(leg, torso)

    return torso


# ---------------------------------------------------------------------------
# 3. HIM APPARITION — Red Test Abyssal Colossus (him_apparition.glb)
# ---------------------------------------------------------------------------
def build_him_apparition(col, mats):
    """Cathedral-scale looming multi-appendaged silhouette for the Red Observation Abyss."""
    # Central monolithic rib-spire torso (~14m tall in local space, scaled in-world)
    fc = Field((-2.6, -2.2, -1.0), (2.6, 2.2, 13.5), 0.16)
    fc.add(fc.chain(
        [(0, 0, 0.0), (0, -0.3, 4.2), (0, 0.4, 8.6), (0, 0.8, 11.4)],
        [1.1, 1.45, 2.05, 1.35], 0.8
    ))
    # Crown of impossible antler/cathedral spires & featureless hooded brow
    fc.add(fc.ellipsoid((0, 0.9, 12.1), (0.85, 0.95, 1.15)), 0.45)
    for i in range(5):
        ang = -0.9 + i * 0.45
        fc.add(fc.capsule((math.sin(ang) * 0.7, 0.6, 12.3), (math.sin(ang) * 1.8, 0.1, 13.4 + (i % 2) * 0.5), 0.24, 0.08), 0.25)
    fc.noise(0.14, 1.2, seed=601)
    core = fc.to_object("Him_Core", 900, mats["him_flesh"], col, loc=(0, 0, 0), uv_scale=0.35, ao_strength=0.95)

    # 6 drooping cathedral-length multi-jointed limbs (3 per side)
    arm_configs = [
        ("Him_Arm1", -1, 10.2, 0.35, 9.5),
        ("Him_Arm2",  1, 10.0, 0.30, 9.8),
        ("Him_Arm3", -1,  8.1, 0.55, 8.4),
        ("Him_Arm4",  1,  7.9, 0.50, 8.6),
        ("Him_Arm5", -1,  5.8, 0.20, 7.2),
        ("Him_Arm6",  1,  5.6, 0.25, 7.0),
    ]
    for name, s, z_root, fwd, length in arm_configs:
        pts_radii = [
            ((0, 0, 0), 0.42),
            ((s * 1.8, fwd * 1.4, -length * 0.22), 0.32),
            ((s * 2.5, fwd * 2.2, -length * 0.62), 0.22),
            ((s * 1.6, fwd * 1.2, -length), 0.09),
        ]
        arm = add_limb_tube(name, pts_radii, segs=7, mat=mats["him_flesh"], col=col, uv_scale=0.35, smooth=True)
        arm.location = (s * 1.65, 0.4, z_root)
        paint_gradient_vcol(arm, z_min=-length, z_max=0.2, bottom_mul=0.35, top_mul=0.9)
        parent_keep_world(arm, core)

    return core


# ---------------------------------------------------------------------------
# 4. STRANGE REVOLVER — Yellow Test Floor -54 Canon Weapon (strange_revolver.glb)
# ---------------------------------------------------------------------------
def build_strange_revolver(col, mats):
    """Uncanny elongated alternate-Earth 6-round revolver w/ glowing amber-salt chamber runes."""
    root = bpy.data.objects.new("StrangeRevolver_Root", None)
    col.objects.link(root)

    # Frame & elongated ribbed barrel (pointing along +Y in Blender -> -Z forward in glTF!)
    frame = add_box("SR_Frame", (0.032, 0.11, 0.055), loc=(0, 0.0, 0.02), mat=mats["gunmetal"], col=col)
    barrel = add_box("SR_Barrel", (0.024, 0.21, 0.034), loc=(0, 0.145, 0.034), mat=mats["gunmetal"], col=col)
    underlug = add_box("SR_Underlug", (0.018, 0.175, 0.016), loc=(0, 0.125, 0.012), mat=mats["gunmetal"], col=col)
    sight = add_box("SR_Sight", (0.008, 0.022, 0.014), loc=(0, 0.235, 0.055), mat=mats["amber_rune"], col=col)
    hammer = add_box("SR_Hammer", (0.012, 0.026, 0.024), loc=(0, -0.055, 0.052), rot=(-0.42, 0, 0), mat=mats["brass_grip"], col=col)
    guard = add_torus_ring("SR_TriggerGuard", major_r=0.022, minor_r=0.004, major_segs=10, minor_segs=6, loc=(0, -0.018, -0.018), rot=(0, math.pi / 2, 0), mat=mats["gunmetal"], col=col)
    grip = add_box("SR_Grip", (0.030, 0.044, 0.105), loc=(0, -0.068, -0.036), rot=(0.36, 0, 0), mat=mats["brass_grip"], col=col)

    # Heavy fluted 6-chamber cylinder (magnetic rail revolver from Yellow Safe -54)
    cyl = add_cyl("SR_Cylinder", 0.025, 0.025, 0.062, segs=12, loc=(0, 0.008, 0.024), rot=(math.pi / 2, 0, 0), mat=mats["gunmetal"], col=col)
    parts = [frame, barrel, underlug, sight, hammer, guard, grip, cyl]

    # 6 recessed glowing amber-salt chamber runes around cylinder
    for i in range(6):
        a = (i / 6.0) * math.tau
        rx = math.cos(a) * 0.0255
        rz = 0.024 + math.sin(a) * 0.0255
        rune = add_box(f"SR_Rune_{i}", (0.005, 0.032, 0.005), loc=(rx, 0.008, rz), mat=mats["amber_rune"], col=col)
        parts.append(rune)

    for p in parts:
        paint_gradient_vcol(p, z_min=-0.10, z_max=0.07, bottom_mul=0.68, top_mul=1.05)
        parent_keep_world(p, root)
    return root


def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)

    reset_scene()
    mats = build_materials()

    exports = [
        ("the_auditor.glb", "TheAuditor", build_the_auditor),
        ("red_harvester.glb", "RedHarvester", build_red_harvester),
        ("him_apparition.glb", "HimApparition", build_him_apparition),
        ("strange_revolver.glb", "StrangeRevolver", build_strange_revolver),
    ]

    for filename, col_name, builder in exports:
        col = make_collection(col_name)
        builder(col, mats)
        out_assets = os.path.join(ASSETS_DIR, filename)
        out_public = os.path.join(PUBLIC_MODELS_DIR, filename)
        export_collection_glb(col, out_assets)
        shutil.copy2(out_assets, out_public)
        sz = os.path.getsize(out_public)
        print(f"[overhaul] Exported {filename} ({sz:,} bytes)")


if __name__ == "__main__":
    main()
