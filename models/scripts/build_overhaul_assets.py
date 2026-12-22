"""
Sea of Reeds (SCP-093): Overhaul PS1 Nightmare Monsters & Canon Props (Blender 5.3+)
====================================================================================
Sculpts, bakes AO/cavity vertex colors, textures (64-128px nearest, PS1 quantized),
and exports 4 potato-friendly PS1 analog-horror assets for Yellow & Red Tests:
  1. the_auditor.glb      — Yellow Test Floor +115 Acoustic Stalker (1950s Liturgical Clerk)
  2. red_harvester.glb    — Red Test Canon Unclean Technician (1974 Field Surveyor)
  3. him_apparition.glb   — Red Test Observation Abyssal Colossus ("HIM")
  4. strange_revolver.glb — Yellow Test Floor -54 Canon Weathered 1950s 6-Shot Revolver

Node contracts preserved for src/game/overhaulMonsters.ts & firstPersonRig.ts:
  - the_auditor.glb   : Auditor_Torso, Auditor_Head, Auditor_Mask, Auditor_Tie, Auditor_ArmL, Auditor_ArmR
  - red_harvester.glb : Harv_Torso, Harv_Head, Harv_Mask (parented to Harv_Head), Harv_FluidCore (pivoted at chest fissure),
                        Harv_ArmL, Harv_ArmR, Harv_LegL, Harv_LegR, Harv_Pack
  - him_apparition.glb: Him_Core, Him_Head (parented to Him_Core), Him_Arm1..Him_Arm6 (parented to Him_Core)
  - strange_revolver.glb: StrangeRevolver_Root (+Y barrel forward in Blender -> -Z in glTF)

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
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    add_box,
    add_cyl,
    add_loft,
    auto_box_uv,
    create_mesh_obj,
    ellipse_ring,
    export_collection_glb,
    make_collection,
    make_ps1_material,
    paint_gradient_vcol,
    quantize_ps1,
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


# ---------------------------------------------------------------------------
# Procedural PS1 Analog-Horror Textures (Matte, Grimy, Zero Neon/Plaid)
# ---------------------------------------------------------------------------

def tex_bone_porcelain(w=128, h=128, seed=7101):
    """Cracked ash-yellowed bone-porcelain with hairline dark fissures & aged soot grime."""
    n = (
        _periodic_noise(w, h, seed, 4) * 0.50
        + _periodic_noise(w, h, seed + 1, 13) * 0.32
        + _periodic_noise(w, h, seed + 2, 34) * 0.18
    )
    c1 = np.abs(_periodic_noise(w, h, seed + 10, 6) - 0.5)
    c2 = np.abs(_periodic_noise(w, h, seed + 11, 15) - 0.5)
    cracks = np.clip(1.0 - np.minimum(c1 * 28.0, c2 * 36.0), 0, 1) ** 1.8
    stain = np.clip((_periodic_noise(w, h, seed + 19, 5) - 0.50) * 2.6, 0, 1)
    r = 0.66 + (n - 0.5) * 0.14 - cracks * 0.48 - stain * 0.18
    g = 0.62 + (n - 0.5) * 0.13 - cracks * 0.46 - stain * 0.20
    b = 0.54 + (n - 0.5) * 0.11 - cracks * 0.42 - stain * 0.22
    rgb = np.clip(np.stack([r, g, b], -1), 0.025, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=16)


def tex_charcoal_overcoat(w=128, h=128, seed=7201):
    """Matte distressed 1950s charcoal wool overcoat: damp mottling, salt/ash streaks (NO plaid!)."""
    n = (
        _periodic_noise(w, h, seed, 4) * 0.45
        + _periodic_noise(w, h, seed + 1, 14) * 0.35
        + _periodic_noise(w, h, seed + 2, 40) * 0.20
    )
    streak = _periodic_noise(w, h, seed + 5, 8)
    # Fine vertical wool nap only (subtle, no checkerboard grid!)
    nap = np.sin(np.linspace(0, 36 * math.pi, w))[None, :] * 0.008
    damp = np.clip((_periodic_noise(w, h, seed + 8, 5) - 0.55) * 2.5, 0, 1)
    r = 0.135 + (n - 0.5) * 0.075 + nap - damp * 0.045 + (streak - 0.5) * 0.03
    g = 0.130 + (n - 0.5) * 0.070 + nap - damp * 0.045 + (streak - 0.5) * 0.03
    b = 0.125 + (n - 0.5) * 0.065 + nap - damp * 0.040 + (streak - 0.5) * 0.025
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=14)


def tex_tarnished_brass(w=64, h=64, seed=7251):
    """Dull verdigris-tarnished antique brass for liturgical ledger chain & respirator rims."""
    n = _periodic_noise(w, h, seed, 6) * 0.55 + _periodic_noise(w, h, seed + 1, 18) * 0.45
    tarnish = np.clip((_periodic_noise(w, h, seed + 4, 5) - 0.46) * 2.5, 0, 1)
    r = 0.36 + (n - 0.5) * 0.12 - tarnish * 0.20
    g = 0.29 + (n - 0.5) * 0.10 - tarnish * 0.14
    b = 0.14 + (n - 0.5) * 0.06 - tarnish * 0.06
    rgb = np.clip(np.stack([r, g, b], -1), 0.03, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=14)


def tex_surveyor_coveralls(w=128, h=128, seed=7301):
    """Torn 1974 Foundation oil-soaked dark olive-drab coveralls with rust & congealed tar grime."""
    n = (
        _periodic_noise(w, h, seed, 4) * 0.48
        + _periodic_noise(w, h, seed + 1, 14) * 0.32
        + _periodic_noise(w, h, seed + 2, 36) * 0.20
    )
    oil = np.clip((_periodic_noise(w, h, seed + 11, 5) - 0.48) * 2.6, 0, 1)
    rust = np.clip((_periodic_noise(w, h, seed + 21, 7) - 0.60) * 3.0, 0, 1)
    r = 0.195 + (n - 0.5) * 0.085 - oil * 0.095 + rust * 0.10
    g = 0.200 + (n - 0.5) * 0.085 - oil * 0.105 + rust * 0.035
    b = 0.130 + (n - 0.5) * 0.060 - oil * 0.075 - rust * 0.03
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=14)


def tex_unclean_flesh(w=128, h=128, seed=7351):
    """Desiccated drowned-corpse grey-ochre skin with livid dark bruising and sunken veins."""
    n = (
        _periodic_noise(w, h, seed, 5) * 0.50
        + _periodic_noise(w, h, seed + 1, 15) * 0.32
        + _periodic_noise(w, h, seed + 2, 36) * 0.18
    )
    vein = np.clip(1.0 - np.abs(_periodic_noise(w, h, seed + 6, 8) - 0.5) * 20.0, 0, 1) ** 1.6
    bruise = np.clip((_periodic_noise(w, h, seed + 14, 5) - 0.52) * 2.6, 0, 1)
    r = 0.48 + (n - 0.5) * 0.14 - bruise * 0.18 - vein * 0.26
    g = 0.45 + (n - 0.5) * 0.13 - bruise * 0.16 - vein * 0.22
    b = 0.37 + (n - 0.5) * 0.11 - bruise * 0.12 - vein * 0.18
    rgb = np.clip(np.stack([r, g, b], -1), 0.03, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=16)


def tex_respirator_rubber(w=128, h=128, seed=7361):
    """Cracked matte oil-black rubber respirator with oxidized rust-ochre pitting."""
    n = _periodic_noise(w, h, seed, 6) * 0.50 + _periodic_noise(w, h, seed + 1, 18) * 0.32 + _periodic_noise(w, h, seed + 2, 42) * 0.18
    rust = np.clip((_periodic_noise(w, h, seed + 7, 8) - 0.62) * 3.0, 0, 1)
    r = 0.095 + n * 0.06 + rust * 0.24
    g = 0.095 + n * 0.06 + rust * 0.14
    b = 0.080 + n * 0.05 + rust * 0.04
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=14)


def tex_rusted_steel_pack(w=128, h=128, seed=7381):
    """Ruptured 1974 battered dark steel specimen casing with heavy rust blooms."""
    n = _periodic_noise(w, h, seed, 5) * 0.48 + _periodic_noise(w, h, seed + 1, 16) * 0.32 + _periodic_noise(w, h, seed + 2, 40) * 0.20
    rust = np.clip((_periodic_noise(w, h, seed + 12, 6) - 0.52) * 2.8, 0, 1)
    r = 0.18 + (n - 0.5) * 0.08 + rust * 0.22
    g = 0.19 + (n - 0.5) * 0.08 + rust * 0.08
    b = 0.18 + (n - 0.5) * 0.07 - rust * 0.07
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=14)


def tex_congealed_tears_tar(w=128, h=128, seed=7401):
    """Dark congealed olive-brown-crimson Tears tar (NO neon lime slime!)."""
    n = _periodic_noise(w, h, seed, 5) * 0.50 + _periodic_noise(w, h, seed + 1, 15) * 0.32 + _periodic_noise(w, h, seed + 2, 38) * 0.18
    clot = np.clip((_periodic_noise(w, h, seed + 9, 7) - 0.46) * 2.8, 0, 1)
    vein = np.clip(1.0 - np.abs(_periodic_noise(w, h, seed + 13, 9) - 0.5) * 18.0, 0, 1)
    # Deep dried-blood brown-black tar with muted sickly olive-ochre seepage veins
    r = 0.15 + n * 0.11 - clot * 0.08 + vein * 0.09
    g = 0.11 + n * 0.09 - clot * 0.08 + vein * 0.07
    b = 0.045 + n * 0.035 - clot * 0.03
    rgb = np.clip(np.stack([r, g, b], -1), 0.015, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=14)


def tex_him_charred_obsidian(w=128, h=128, seed=7501):
    """Matte charred-ash obsidian & dried-blood oxidized iron patina (cathedral dread, NOT shiny beetle!)."""
    n = (
        _periodic_noise(w, h, seed, 4) * 0.48
        + _periodic_noise(w, h, seed + 1, 13) * 0.32
        + _periodic_noise(w, h, seed + 2, 34) * 0.20
    )
    ash = np.clip((_periodic_noise(w, h, seed + 7, 6) - 0.54) * 2.6, 0, 1)
    rust_blood = np.clip((_periodic_noise(w, h, seed + 14, 9) - 0.58) * 2.8, 0, 1)
    r = 0.075 + n * 0.065 + ash * 0.11 + rust_blood * 0.13
    g = 0.065 + n * 0.055 + ash * 0.10 + rust_blood * 0.025
    b = 0.068 + n * 0.055 + ash * 0.10 + rust_blood * 0.022
    rgb = np.clip(np.stack([r, g, b], -1), 0.012, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=14)


def tex_blued_steel(w=128, h=128, seed=7601):
    """Weathered 1950s blued-steel gunmetal with subtle oil pitting & holster edge wear."""
    n = _periodic_noise(w, h, seed, 6) * 0.45 + _periodic_noise(w, h, seed + 1, 20) * 0.35 + _periodic_noise(w, h, seed + 2, 52) * 0.20
    brush = np.sin(np.linspace(0, 72 * math.pi, h))[:, None] * 0.022
    wear = np.clip((_periodic_noise(w, h, seed + 5, 8) - 0.62) * 2.4, 0, 1) * 0.09
    r = 0.14 + (n - 0.5) * 0.07 + brush + wear
    g = 0.16 + (n - 0.5) * 0.07 + brush + wear
    b = 0.20 + (n - 0.5) * 0.08 + brush + wear * 0.9
    rgb = np.clip(np.stack([r, g, b], -1), 0.03, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=18)


def tex_worn_walnut(w=128, h=128, seed=7651):
    """Curved worn dark walnut revolver grip (#2a180e) with fine vertical wood grain & checkering."""
    yy, xx = np.mgrid[0:h, 0:w]
    n = _periodic_noise(w, h, seed, 5) * 0.6 + _periodic_noise(w, h, seed + 1, 18) * 0.4
    grain = np.sin(xx * 0.45 + n * 6.5) * 0.5 + 0.5
    check = (((xx + yy) % 6 == 0) | ((xx - yy) % 6 == 0)).astype(np.float32) * 0.14
    # Base #2a180e -> (0.165, 0.094, 0.055)
    r = 0.165 * (0.72 + 0.48 * grain) - check * 0.04
    g = 0.094 * (0.70 + 0.46 * grain) - check * 0.03
    b = 0.055 * (0.68 + 0.44 * grain) - check * 0.02
    rgb = np.clip(np.stack([r, g, b], -1), 0.02, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w))]).astype(np.float32), levels=16)


def build_materials():
    return {
        # Auditor — strictly matte PS1 roughness (0.88–0.95)
        "porcelain": make_ps1_material("Mat_AuditorPorcelain", tex_bone_porcelain(), roughness=0.88),
        "cassock": make_ps1_material("Mat_AuditorCassock", tex_charcoal_overcoat(), roughness=0.94),
        "brass_chain": make_ps1_material("Mat_AuditorBrass", tex_tarnished_brass(), roughness=0.84, metallic=0.40),
        # Red Harvester — weathered matte (0.78–0.92), NO neon lime green!
        "tech_suit": make_ps1_material("Mat_TechSuit", tex_surveyor_coveralls(), roughness=0.91),
        "harv_flesh": make_ps1_material("Mat_UncleanFlesh", tex_unclean_flesh(), roughness=0.88),
        "harv_mask": make_ps1_material("Mat_UncleanMask", tex_respirator_rubber(), roughness=0.82),
        "harv_pack": make_ps1_material("Mat_HarvPack", tex_rusted_steel_pack(), roughness=0.82, metallic=0.42),
        "ichor": make_ps1_material("Mat_TearsIchor", tex_congealed_tears_tar(), roughness=0.72, emission_strength=0.14),
        # HIM — matte charred ash & dried-blood iron patina (0.88)
        "him_flesh": make_ps1_material("Mat_HimFlesh", tex_him_charred_obsidian(), roughness=0.88, metallic=0.10),
        # Strange Revolver — authentic weathered 1950s blued steel & matte dark walnut
        "blued_steel": make_ps1_material("Mat_StrangeBluedSteel", tex_blued_steel(), roughness=0.48, metallic=0.76),
        "dark_iron": make_ps1_material("Mat_StrangeDarkIron", tex_blued_steel(seed=7615) * np.array([0.62, 0.64, 0.68, 1.0], dtype=np.float32), roughness=0.58, metallic=0.70),
        "walnut_grip": make_ps1_material("Mat_WalnutGrip", tex_worn_walnut(), roughness=0.85, metallic=0.0),
        "salt_rune": make_ps1_material("Mat_SaltRune", tex_tarnished_brass(seed=7691), roughness=0.55, metallic=0.45, emission_strength=0.42),
    }


# ---------------------------------------------------------------------------
# 1. THE AUDITOR — Yellow Test Floor +115 Acoustic Stalker (the_auditor.glb)
# ---------------------------------------------------------------------------
def build_the_auditor(col, mats):
    """2.48m tall gaunt, deeply unsettling 1950s liturgical clerk:
    slumped asymmetric narrow shoulders, tattered split-hem charcoal wool overcoat revealing
    thin pale-grey ankles & worn clerk shoes, gaunt sunken cracked bone-porcelain face-plate
    with deep recessed black eyeholes & thin vertical seam, elongated crooked arms ending in
    gnarled splayed skeletal fingers, dull tarnished-brass ledger chain. Matte faceted PS1."""

    # --- Torso & Tattered Overcoat with Split Lower Hem + Thin Pale-Grey Ankles/Shoes ---
    ft = Field((-0.44, -0.34, -0.04), (0.44, 0.36, 2.06), 0.0155)

    # Emaciated stooped spine/chest core (slight scoliosis lean, narrow waist, NOT a bowling pin!)
    ft.add(ft.chain(
        [
            (0.0, -0.02, 0.42),
            (0.01, -0.03, 0.88),
            (-0.01, 0.01, 1.32),
            (0.01, 0.07, 1.72),
            (0.02, 0.11, 1.92),
        ],
        [0.18, 0.135, 0.13, 0.165, 0.095], 0.06
    ))
    # Slumped asymmetric narrow bony shoulders (left slightly higher, right drooping forward)
    ft.add(ft.capsule((-0.26, 0.04, 1.77), (0.25, 0.07, 1.71), 0.075, 0.070), 0.05)
    ft.add(ft.ellipsoid((-0.26, 0.04, 1.76), (0.095, 0.09, 0.085)), 0.04)
    ft.add(ft.ellipsoid((0.25, 0.07, 1.70), (0.092, 0.09, 0.082)), 0.04)
    # Sharp upturned 1950s wool overcoat collar & sunken chest lapels
    for s in (-1, 1):
        ft.add(ft.chain(
            [(s * 0.085, 0.02, 1.88), (s * 0.115, 0.10, 1.82), (s * 0.065, 0.17, 1.50)],
            [0.028, 0.032, 0.024], 0.02
        ), 0.025)
    # Deeply recessed collar hollow behind chin
    ft.cut(ft.ellipsoid((0.01, 0.14, 1.86), (0.065, 0.06, 0.06)), 0.018)
    ft.mark_dark(ft.ellipsoid((0.01, 0.12, 1.85), (0.078, 0.07, 0.07)))

    # Sculpted tattered long overcoat panels hanging down to z=0.22..0.38 with jagged split hem!
    coat_panels = [
        # (angle_rad, hem_z, flare, thickness)
        (-2.75, 0.24, 0.23, 0.036),
        (-2.15, 0.30, 0.24, 0.034),
        (-1.45, 0.22, 0.25, 0.035),
        (-0.85, 0.34, 0.22, 0.032),
        (0.85,  0.32, 0.22, 0.032),
        (1.48,  0.24, 0.25, 0.035),
        (2.18,  0.28, 0.24, 0.034),
        (2.80,  0.21, 0.23, 0.036),
    ]
    for ang, hem_z, flare, rad in coat_panels:
        px = math.sin(ang)
        py = math.cos(ang)
        ft.add(ft.chain(
            [
                (px * 0.13, py * 0.11, 1.24),
                (px * (flare * 0.78), py * (flare * 0.72), 0.76),
                (px * flare, py * (flare * 0.88), hem_z),
            ],
            [rad * 1.15, rad * 1.0, rad * 0.72], 0.03
        ), 0.035)

    # Carve dramatic front & side coat-hem splits so the interior is hollow & legs emerge clearly!
    ft.cut(ft.box((0.0, 0.18, 0.38), (0.062, 0.18, 0.44), round_r=0.02), 0.025)
    ft.cut(ft.ellipsoid((0.0, -0.02, 0.14), (0.16, 0.16, 0.24)), 0.03)
    ft.mark_dark(ft.ellipsoid((0.0, 0.0, 0.26), (0.17, 0.17, 0.26)))
    # Clip coat skirt jaggedly above ankle height so it NEVER becomes a solid floating cone
    ft.d = np.maximum(ft.d, (0.20 + 0.055 * np.sin(np.arctan2(ft.Y, ft.X) * 5.0 + 0.6)) - ft.Z)

    # Thin gaunt pale-grey ankles & worn 1950s leather clerk shoes standing solidly at Z = 0!
    for s, fy in ((-1, 0.02), (1, -0.025)):
        # Gaunt ankle & shin emerging from beneath tattered coat hem
        ft.add(ft.chain(
            [(s * 0.095, fy - 0.01, 0.56), (s * 0.092, fy - 0.02, 0.24), (s * 0.088, fy - 0.01, 0.06)],
            [0.044, 0.034, 0.028], 0.02
        ), 0.015)
        # Elongated narrow worn 1950s clerk shoe
        ft.add(ft.chain(
            [(s * 0.088, fy - 0.03, 0.036), (s * 0.092, fy + 0.07, 0.032), (s * 0.096, fy + 0.165, 0.024)],
            [0.038, 0.036, 0.024], 0.015
        ), 0.015)
    # Clip soles flat at Z = 0
    ft.cut(ft.box((0.0, 0.0, -0.15), (0.6, 0.6, 0.15)), 0.004)
    ft.noise(0.008, 18.0, seed=401)

    def auditor_body_tint(co, no):
        z = co[:, 2]
        # Charcoal wool coat with dark damp hem grime, pale corpse-grey bare ankles, dark leather shoes
        col_out = np.tile(np.array([0.82, 0.80, 0.78], dtype=np.float32), (len(z), 1))
        # Damp darkened frayed coat hem around z=0.20..0.46
        hem_grime = np.clip(1.0 - np.abs(z - 0.28) / 0.20, 0.0, 1.0) * 0.42
        col_out *= (1.0 - hem_grime[:, None])
        # Exposed thin pale-grey ankles (z in 0.065..0.24, close to leg centers)
        ankle_mask = ((z > 0.065) & (z < 0.25) & (np.abs(co[:, 0]) < 0.15) & (np.abs(co[:, 1]) < 0.085)).astype(np.float32)
        pale_ankle = np.array([1.20, 1.18, 1.14], dtype=np.float32)  # brightens dark wool mat to pale corpse-grey!
        col_out = col_out * (1.0 - ankle_mask[:, None]) + pale_ankle[None, :] * ankle_mask[:, None]
        # Worn black-brown clerk shoes at bottom
        shoe_mask = np.clip((0.068 - z) / 0.025, 0.0, 1.0)
        col_out *= (1.0 - shoe_mask[:, None] * 0.58)
        return np.clip(col_out, 0.02, 1.0)

    torso = ft.to_object(
        "Auditor_Torso", 1250, mats["cassock"], col, loc=(0, 0, 0),
        uv_scale=1.6, smooth=False, tint=auditor_body_tint,
        ao_strength=0.98, cavity_boost=0.48, dark_strength=0.96,
    )

    # --- Liturgical Stole / Tie & Dull Tarnished-Brass Ledger Chain (Auditor_Tie) ---
    fl = Field((-0.24, 0.02, 0.96), (0.24, 0.30, 1.88), 0.008)
    # Narrow stiff clerical tie / liturgical ribbon hanging off-center from throat
    fl.add(fl.chain(
        [(0.01, 0.145, 1.80), (0.015, 0.185, 1.54), (0.005, 0.185, 1.18), (-0.01, 0.175, 1.02)],
        [0.022, 0.024, 0.028, 0.018], 0.012
    ))
    # Draped tarnished-brass ledger chain looping asymmetrically from collar to hip pocket
    chain_pts = [
        (-0.11, 0.14, 1.72), (-0.06, 0.195, 1.56), (0.02, 0.21, 1.46),
        (0.10, 0.195, 1.48), (0.16, 0.15, 1.58),
    ]
    fl.add(fl.chain(chain_pts, [0.012, 0.011, 0.011, 0.011, 0.012], 0.008), 0.01)
    # Second lower draped ledger chain with small brass audit seal weight
    chain2_pts = [
        (0.02, 0.205, 1.46), (0.07, 0.205, 1.32), (0.14, 0.17, 1.24), (0.18, 0.12, 1.30)
    ]
    fl.add(fl.chain(chain2_pts, [0.010, 0.010, 0.010, 0.011], 0.008), 0.01)
    fl.add(fl.box((0.005, 0.195, 1.26), (0.026, 0.012, 0.036), round_r=0.005), 0.008)
    fl.noise(0.0025, 28.0, seed=405)
    tie_chain = fl.to_object(
        "Auditor_Tie", 340, mats["brass_chain"], col, loc=(0, 0, 0),
        uv_scale=3.0, smooth=False, ao_strength=0.92, cavity_boost=0.45,
    )
    parent_keep_world(tie_chain, torso)

    # --- Head Cranium & Gaunt Sinewy Neck (Auditor_Head) ---
    fh = Field((-0.18, -0.20, -0.10), (0.18, 0.20, 0.46), 0.008)
    # Crane gaunt neck with taut tendons
    fh.add(fh.chain([(0.0, -0.02, -0.06), (0.0, 0.02, 0.06), (0.0, 0.05, 0.18)], [0.052, 0.042, 0.048], 0.018))
    for s in (-1, 1):
        fh.add(fh.capsule((s * 0.034, 0.0, -0.04), (s * 0.022, 0.05, 0.13), 0.014, 0.011), 0.012)
    # Narrow gaunt skull behind the porcelain face-plate (hollow temples, angular occiput)
    fh.add(fh.ellipsoid((0.0, 0.02, 0.26), (0.094, 0.118, 0.155), rot_x=-0.10), 0.025)
    fh.add(fh.ellipsoid((0.0, -0.05, 0.27), (0.086, 0.085, 0.135)), 0.03)
    for s in (-1, 1):
        fh.cut(fh.ellipsoid((s * 0.105, 0.04, 0.28), (0.035, 0.055, 0.068)), 0.02)
    fh.noise(0.0035, 26.0, seed=402)
    head = fh.to_object(
        "Auditor_Head", 360, mats["cassock"], col, loc=(0.01, 0.09, 1.90),
        uv_scale=2.2, smooth=False, ao_strength=0.95, cavity_boost=0.45,
    )
    parent_keep_world(head, torso)

    # --- Cracked Sunken Bone-Porcelain Face-Plate Mask (Auditor_Mask, parented to Auditor_Head!) ---
    fm = Field((-0.16, 0.02, 0.04), (0.16, 0.24, 0.46), 0.0062)
    # Gaunt angular face-plate shell curving closely around the front of the cranium
    fm.add(fm.ellipsoid((0.0, 0.095, 0.255), (0.095, 0.072, 0.168), rot_x=-0.06))
    # Elongated narrow gaunt chin & prominent bony brow
    fm.add(fm.ellipsoid((0.0, 0.115, 0.125), (0.052, 0.056, 0.072)), 0.028)
    fm.add(fm.ellipsoid((0.0, 0.132, 0.325), (0.078, 0.032, 0.028)), 0.018)
    # Sharp gaunt cheekbones
    for s in (-1, 1):
        fm.add(fm.capsule((s * 0.038, 0.145, 0.24), (s * 0.085, 0.105, 0.265), 0.018, 0.020), 0.018)
        # Sunken starving cheek hollows
        fm.cut(fm.ellipsoid((s * 0.068, 0.145, 0.185), (0.028, 0.036, 0.048)), 0.016)
        fm.mark_dark(fm.ellipsoid((s * 0.068, 0.125, 0.185), (0.030, 0.034, 0.046)))
    # Deeply recessed pitch-black hollow eyeholes (unsettling asymmetric slight slant)
    for s, ez, tilt in ((-1, 0.292, -0.14), (1, 0.286, 0.16)):
        eye = fm.ellipsoid((s * 0.042, 0.156, ez), (0.024, 0.042, 0.022), rot_y=tilt)
        fm.cut(eye, 0.007)
        fm.mark_dark(fm.ellipsoid((s * 0.042, 0.132, ez), (0.028, 0.048, 0.027)))
    # Razor-thin dark vertical acoustic seam splitting forehead through nose and chin
    seam = fm.box((0.0, 0.162, 0.235), (0.0075, 0.046, 0.135), round_r=0.003)
    fm.cut(seam, 0.005)
    fm.mark_dark(fm.box((0.0, 0.138, 0.235), (0.014, 0.052, 0.142), round_r=0.005))
    # Subtle fracture fissure branching from left eyehole down cheek
    fm.cut(fm.chain([(-0.046, 0.154, 0.270), (-0.062, 0.142, 0.228), (-0.055, 0.138, 0.175)], [0.005, 0.0045, 0.004], 0.004))
    fm.mark_dark(fm.chain([(-0.046, 0.148, 0.270), (-0.062, 0.136, 0.228), (-0.055, 0.132, 0.175)], [0.008, 0.007, 0.006], 0.005))
    # Clip back of face-plate cleanly so it wraps like a cracked mask over the dark skull
    fm.cut(fm.box((0.0, -0.02, 0.24), (0.24, 0.095, 0.30)), 0.008)
    fm.noise(0.0026, 30.0, seed=403)
    mask = fm.to_object(
        "Auditor_Mask", 520, mats["porcelain"], col, loc=(0.01, 0.09, 1.90),
        uv_scale=2.6, smooth=False, ao_strength=0.95, cavity_boost=0.55, dark_strength=0.99,
    )
    parent_keep_world(mask, head)

    # --- Elongated Crooked Arms Ending in Gnarled Splayed Skeletal Fingers ---
    for side, s, sh_z, sh_y in (("L", -1, 1.75, 0.04), ("R", 1, 1.69, 0.07)):
        fa = Field((-0.30, -0.24, -1.28), (0.30, 0.44, 0.14), 0.012)
        el = (s * 0.09, -0.04, -0.44)
        wr = (s * 0.03, 0.14, -0.92)
        palm = (s * 0.02, 0.18, -1.03)
        # Crooked upper overcoat sleeve -> sharp protruding bony elbow -> gaunt narrow sleeve cuff
        fa.add(fa.chain([(0, 0, 0), el, wr], [0.066, 0.044, 0.030], 0.022))
        fa.add(fa.ellipsoid((el[0], el[1] - 0.02, el[2]), (0.045, 0.046, 0.046)), 0.018)
        # Frayed overcoat cuff rim just above exposed skeletal wrist
        fa.add(fa.ellipsoid((wr[0], wr[1] - 0.01, wr[2] + 0.045), (0.042, 0.044, 0.022)), 0.014)
        # Bony metacarpal palm
        fa.add(fa.capsule(wr, palm, 0.024, 0.032), 0.014)
        fa.add(fa.ellipsoid(palm, (0.040, 0.024, 0.046)), 0.014)
        # 5 gnarled splayed skeletal fingers (4 long crooked fingers + opposable bone thumb)
        finger_specs = [
            (-0.034, -0.02, 0.19, -0.020),
            (-0.012,  0.01, 0.24, -0.008),
            ( 0.012,  0.02, 0.25,  0.010),
            ( 0.034,  0.00, 0.20,  0.024),
        ]
        for fx, fy_off, flen, splay_x in finger_specs:
            p0 = (palm[0] + fx, palm[1] + fy_off, palm[2] - 0.025)
            p1 = (palm[0] + fx + splay_x * 0.9, palm[1] + 0.055 + fy_off, palm[2] - 0.025 - flen * 0.48)
            p2 = (palm[0] + fx + splay_x * 1.35, palm[1] + 0.015 + fy_off, palm[2] - 0.025 - flen)
            fa.add(fa.chain([p0, p1, p2], [0.011, 0.0085, 0.0055], 0.006), 0.010)
            fa.add(fa.ellipsoid(p1, (0.012, 0.012, 0.012)), 0.005)
        # Crooked thumb
        fa.add(fa.chain(
            [(palm[0] - s * 0.032, palm[1] + 0.01, palm[2] + 0.01),
             (palm[0] - s * 0.068, palm[1] + 0.055, palm[2] - 0.06),
             (palm[0] - s * 0.052, palm[1] + 0.04, palm[2] - 0.13)],
            [0.012, 0.009, 0.006], 0.006
        ), 0.010)
        fa.noise(0.0045, 24.0, seed=410 + (0 if s < 0 else 1))

        def arm_tint(co, no):
            # Charcoal wool sleeve down to wrist cuff (z > -0.90), then corpse-pale skeletal hand + ink-dark tips!
            z = co[:, 2]
            hand = np.clip((-0.90 - z) / 0.04, 0.0, 1.0)
            tip = np.clip((-1.17 - z) / 0.10, 0.0, 1.0)
            sleeve = np.array([0.82, 0.80, 0.78], dtype=np.float32)
            bone = np.array([2.20, 2.12, 1.98], dtype=np.float32)  # lifts charcoal mat to pale bone-grey
            c = sleeve[None, :] * (1.0 - hand[:, None]) + bone[None, :] * hand[:, None]
            c *= (1.0 - tip[:, None] * 0.65)
            return np.clip(c, 0.02, 1.0)

        arm = fa.to_object(
            f"Auditor_Arm{side}", 480, mats["cassock"], col, loc=(s * 0.27, sh_y, sh_z),
            uv_scale=1.8, smooth=False, tint=arm_tint, ao_strength=0.96, cavity_boost=0.45,
        )
        parent_keep_world(arm, torso)

    return torso


# ---------------------------------------------------------------------------
# 2. RED HARVESTER — Canon 1974 Field Surveyor Unclean (red_harvester.glb)
# ---------------------------------------------------------------------------
def build_red_harvester(col, mats):
    """Terrifying gaunt-yet-distended 1974 Foundation field surveyor:
    torn dark oil-soaked olive-drab coveralls, split ribcage fissure oozing dark congealed
    olive-brown-crimson Tears tar (NO neon lime!), shattered brass-rimmed respirator mask
    parented to Harv_Head, Harv_FluidCore pivoted cleanly at the chest fissure center,
    ruptured steel specimen pack on its back, one elongated swollen dragging claw arm and
    one crooked withered arm. Matte faceted PS1."""

    # --- Torso: gaunt waist, hunched kyphotic spine, split ribcage fissure w/ exposed ribs ---
    ft = Field((-0.44, -0.36, -0.08), (0.48, 0.42, 0.88), 0.013)
    # Emaciated stooped torso spine + distended bloated right flank
    ft.add(ft.chain(
        [(0.0, 0.01, 0.02), (-0.01, 0.02, 0.24), (0.02, 0.07, 0.48), (0.05, 0.14, 0.68), (0.04, 0.19, 0.79)],
        [0.155, 0.135, 0.185, 0.21, 0.135], 0.06
    ))
    # Kyphotic back hump & ragged shoulder asymmetry (swollen right shoulder, withered slumped left)
    ft.add(ft.ellipsoid((0.02, -0.11, 0.60), (0.175, 0.135, 0.195)), 0.06)
    ft.add(ft.ellipsoid((0.27, 0.10, 0.70), (0.145, 0.14, 0.135)), 0.05)
    ft.add(ft.ellipsoid((-0.21, 0.04, 0.66), (0.078, 0.082, 0.088)), 0.04)
    # Torn coverall belt & sagging hip pouch
    ft.add(ft.ellipsoid((0.0, 0.02, 0.10), (0.175, 0.15, 0.042)), 0.02)
    ft.add(ft.box((-0.175, 0.04, 0.10), (0.046, 0.050, 0.068), round_r=0.016), 0.015)

    # Deep split ribcage fissure torn diagonally across front chest (center at local (0.02, 0.22, 0.50) -> world (0.02, 0.22, 1.42))
    fissure = ft.capsule((-0.09, 0.23, 0.34), (0.13, 0.24, 0.66), 0.068, 0.058)
    ft.cut(fissure, 0.020)
    ft.mark_dark(ft.capsule((-0.09, 0.19, 0.34), (0.13, 0.20, 0.66), 0.085, 0.075))
    # Jagged exposed fractured rib ends jutting out along the split chest cavity!
    for ri in range(4):
        rz = 0.38 + ri * 0.072
        for s in (-1, 1):
            ft.add(ft.capsule(
                (s * 0.16, 0.15, rz),
                (s * 0.055 + 0.02, 0.255, rz + 0.015 * s),
                0.016, 0.009
            ), 0.012)
    # Torn upturned coverall collar around neck
    ft.add(ft.ellipsoid((0.04, 0.17, 0.77), (0.115, 0.11, 0.045)), 0.02)
    ft.noise(0.0085, 20.0, seed=501)

    def harv_torso_tint(co, no):
        # Oil-soaked drab coveralls, darkened tar-soaked edges around chest tear, pale bone on exposed rib tips
        c = np.tile(np.array([0.86, 0.85, 0.82], dtype=np.float32), (len(co), 1))
        # Dark damp seepage halo around chest fissure
        d_fis = np.sqrt((co[:, 0] - 0.02) ** 2 + (co[:, 2] - 0.50) ** 2)
        seep = np.clip(1.0 - d_fis / 0.24, 0.0, 1.0) * np.clip((co[:, 1] - 0.10) / 0.12, 0.0, 1.0)
        c *= (1.0 - seep[:, None] * 0.42)
        # Pale bone rib tips poking near edge of fissure
        rib_tip = (co[:, 1] > 0.225) & (co[:, 2] > 0.35) & (co[:, 2] < 0.66) & (np.abs(co[:, 0] - 0.02) > 0.045) & (np.abs(co[:, 0] - 0.02) < 0.13)
        c = np.where(rib_tip[:, None], np.array([1.35, 1.25, 1.05], dtype=np.float32), c)
        return np.clip(c, 0.02, 1.0)

    torso = ft.to_object(
        "Harv_Torso", 1350, mats["tech_suit"], col, loc=(0, 0, 0.92),
        uv_scale=1.8, smooth=False, tint=harv_torso_tint,
        ao_strength=0.96, cavity_boost=0.52, dark_strength=0.98,
    )

    # --- Congealed Tears Tar Core (Harv_FluidCore) — PIVOTED CLEANLY AT CHEST FISSURE CENTER! ---
    # World pivot = (0.02, 0.22, 1.42) so core.scale.setScalar(pulse) pulses directly in the chest tear!
    fissure_world = (0.02, 0.22, 1.42)
    fc = Field((-0.20, -0.10, -0.44), (0.20, 0.16, 0.24), 0.010)
    # Pulsing congealed clot mass nestled inside the cracked ribs
    fc.add(fc.chain([(-0.08, 0.01, -0.14), (0.0, 0.025, 0.0), (0.09, 0.015, 0.13)], [0.042, 0.058, 0.036], 0.025))
    fc.add(fc.ellipsoid((0.0, 0.03, 0.0), (0.062, 0.044, 0.072)), 0.03)
    # Thick weeping congealed tar tendrils oozing down the ripped coveralls
    fc.add(fc.chain([(0.01, 0.035, -0.04), (0.0, 0.025, -0.22), (-0.02, 0.01, -0.36)], [0.026, 0.015, 0.008], 0.015), 0.018)
    fc.add(fc.chain([(-0.04, 0.025, -0.09), (-0.06, 0.015, -0.25)], [0.018, 0.009], 0.012), 0.015)
    fc.noise(0.007, 26.0, seed=502)
    core = fc.to_object(
        "Harv_FluidCore", 320, mats["ichor"], col, loc=fissure_world,
        uv_scale=2.6, smooth=False, ao_strength=0.88, cavity_boost=0.45,
    )
    parent_keep_world(core, torso)

    # --- Ruptured 1974 Steel Specimen Pack on Back (Harv_Pack, parented to Harv_Torso) ---
    fp = Field((-0.28, -0.36, -0.14), (0.28, 0.14, 0.62), 0.012)
    # Battered dented steel chassis plate strapped to hunched back
    fp.add(fp.box((0.0, -0.04, 0.16), (0.16, 0.08, 0.18), round_r=0.02, rot_x=0.14))
    # Twin ruptured cylindrical specimen canisters (tilted/crushed asymmetrically)
    fp.add(fp.capsule((0.095, -0.11, 0.02), (0.135, -0.16, 0.44), 0.064, 0.060), 0.016)
    fp.add(fp.capsule((-0.09, -0.10, 0.04), (-0.115, -0.14, 0.36), 0.056, 0.052), 0.016)
    # Bent pressure pipe & ruptured top valve collar
    fp.add(fp.chain([(0.135, -0.16, 0.45), (0.10, -0.17, 0.54), (0.01, -0.14, 0.52), (-0.09, -0.13, 0.40)],
                    [0.018, 0.015, 0.015, 0.016], 0.012), 0.012)
    # Ruptured gash torn out of the right canister wall
    gash = fp.ellipsoid((0.14, -0.22, 0.28), (0.042, 0.045, 0.075))
    fp.cut(gash, 0.012)
    fp.mark_dark(gash)
    fp.noise(0.0055, 22.0, seed=521)
    pack = fp.to_object(
        "Harv_Pack", 440, mats["harv_pack"], col, loc=(0.01, -0.15, 1.32),
        uv_scale=2.2, smooth=False, ao_strength=0.95, cavity_boost=0.50, dark_strength=0.95,
    )
    parent_keep_world(pack, torso)

    # Dark congealed tar oozing out of the ruptured steel canister seam (NO neon lime!)
    fpt = Field((-0.04, -0.32, -0.05), (0.24, -0.10, 0.42), 0.010)
    fpt.add(fpt.ellipsoid((0.13, -0.20, 0.27), (0.036, 0.032, 0.055)))
    fpt.add(fpt.chain([(0.13, -0.22, 0.24), (0.12, -0.23, 0.08), (0.10, -0.21, -0.02)], [0.022, 0.013, 0.007], 0.012), 0.015)
    fpt.noise(0.004, 28.0, seed=525)
    pack_tar = fpt.to_object("Harv_PackTar", 110, mats["ichor"], col, loc=(0.01, -0.15, 1.32), uv_scale=2.8, smooth=False, ao_strength=0.85)
    parent_keep_world(pack_tar, pack)

    # --- Head: gaunt lolling desiccated surveyor skull (Harv_Head) ---
    head_loc = (0.04, 0.20, 1.68)
    fh = Field((-0.20, -0.16, -0.14), (0.24, 0.30, 0.40), 0.0082)
    # Taut corded neck craning forward & lolling right
    fh.add(fh.chain([(0.0, -0.02, -0.09), (0.015, 0.02, 0.01), (0.04, 0.05, 0.11)], [0.064, 0.054, 0.056], 0.02))
    for s in (-1, 1):
        fh.add(fh.capsule((s * 0.038, 0.0, -0.07), (s * 0.028 + 0.02, 0.05, 0.09), 0.016, 0.012), 0.012)
    # Gaunt skull cranium with sunken temples & collapsed cheeks
    fh.add(fh.ellipsoid((0.045, 0.065, 0.205), (0.094, 0.112, 0.132), rot_y=0.14), 0.025)
    fh.add(fh.ellipsoid((0.048, 0.125, 0.095), (0.058, 0.062, 0.066)), 0.022)
    for s in (-1, 1):
        fh.cut(fh.ellipsoid((0.045 + s * 0.105, 0.09, 0.21), (0.032, 0.048, 0.055)), 0.016)
        es = fh.ellipsoid((0.045 + s * 0.040, 0.162, 0.232), (0.025, 0.032, 0.022))
        fh.cut(es, 0.008)
        fh.mark_dark(es)
    mouth = fh.ellipsoid((0.048, 0.162, 0.115), (0.038, 0.045, 0.038))
    fh.cut(mouth, 0.010)
    fh.mark_dark(mouth)
    fh.noise(0.0045, 24.0, seed=503)
    head = fh.to_object(
        "Harv_Head", 520, mats["harv_flesh"], col, loc=head_loc,
        uv_scale=2.2, smooth=False, ao_strength=0.96, cavity_boost=0.48, dark_strength=0.98,
    )
    parent_keep_world(head, torso)

    # --- Shattered Brass-Rimmed Respirator Mask (Harv_Mask) — PARENTED TO Harv_Head! ---
    fm = Field((-0.18, 0.04, -0.10), (0.28, 0.34, 0.34), 0.007)
    # Pitted rubber gas-mask snout & lower facepiece
    fm.add(fm.ellipsoid((0.048, 0.175, 0.135), (0.072, 0.058, 0.068)))
    fm.add(fm.capsule((0.048, 0.195, 0.125), (0.052, 0.255, 0.095), 0.042, 0.036), 0.016)
    # Side filter canister (right side intact, left side cracked/sheared off)
    fm.add(fm.capsule((0.105, 0.195, 0.115), (0.185, 0.21, 0.088), 0.036, 0.032), 0.014)
    fm.add(fm.capsule((-0.01, 0.195, 0.120), (-0.055, 0.205, 0.108), 0.032, 0.022), 0.012)
    # Torn dangling rubber respirator hose hanging loose down the right cheek
    fm.add(fm.chain([(0.175, 0.205, 0.09), (0.215, 0.16, 0.01), (0.195, 0.12, -0.075)], [0.013, 0.011, 0.009], 0.01), 0.01)
    # Twin goggle housings around eyes (left lens shattered open!)
    for s, shattered in ((-1, True), (1, False)):
        gx = 0.045 + s * 0.046
        fm.add(fm.capsule((gx, 0.145, 0.230), (gx + s * 0.006, 0.192, 0.230), 0.034, 0.034), 0.014)
        lens_cut = fm.ellipsoid((gx + s * 0.008, 0.202, 0.230), (0.025, 0.032 if shattered else 0.016, 0.024))
        fm.cut(lens_cut, 0.005)
        fm.mark_dark(fm.ellipsoid((gx + s * 0.006, 0.186, 0.230), (0.028, 0.030, 0.026)))
    # Intake vent grille cut into snout
    vent = fm.ellipsoid((0.052, 0.268, 0.092), (0.026, 0.020, 0.024))
    fm.cut(vent, 0.005)
    fm.mark_dark(vent)
    # Head straps hugging temples
    for s in (-1, 1):
        fm.add(fm.capsule((0.045 + s * 0.075, 0.16, 0.225), (0.045 + s * 0.092, 0.06, 0.215), 0.011, 0.010), 0.008)
    fm.noise(0.0032, 28.0, seed=531)

    def mask_tint(co, no):
        # Dark matte rubber + dull tarnished brass rims around the two goggle eye housings!
        c = np.tile(np.array([0.85, 0.85, 0.82], dtype=np.float32), (len(co), 1))
        d_l = np.hypot(co[:, 0] - (0.045 - 0.046), co[:, 2] - 0.230)
        d_r = np.hypot(co[:, 0] - (0.045 + 0.046), co[:, 2] - 0.230)
        rim = ((np.abs(d_l - 0.030) < 0.010) | (np.abs(d_r - 0.030) < 0.010)) & (co[:, 1] > 0.165)
        brass = np.array([2.25, 1.80, 0.92], dtype=np.float32)  # lifts dark rubber mat to tarnished brass!
        c = np.where(rim[:, None], brass, c)
        return np.clip(c, 0.02, 1.0)

    mask = fm.to_object(
        "Harv_Mask", 440, mats["harv_mask"], col, loc=head_loc,
        uv_scale=2.5, smooth=False, tint=mask_tint,
        ao_strength=0.92, cavity_boost=0.50, dark_strength=0.96,
    )
    parent_keep_world(mask, head)  # CRITICAL: parented to Harv_Head so it moves with head rotations!

    # --- Right Arm (Harv_ArmR): elongated swollen dragging claw arm ---
    fr = Field((-0.30, -0.28, -1.62), (0.36, 0.44, 0.18), 0.0145)
    # Torn coverall upper arm -> grotesque swollen distended forearm -> splayed hooked bone talons
    fr.add(fr.chain(
        [(0.0, 0.0, 0.0), (0.10, 0.04, -0.34), (0.09, 0.14, -0.70), (0.04, 0.22, -1.04), (0.02, 0.25, -1.20)],
        [0.105, 0.075, 0.098, 0.088, 0.078], 0.045
    ))
    # Protruding arthritic elbow knob & distended dorsal forearm swelling
    fr.add(fr.ellipsoid((0.11, 0.09, -0.58), (0.085, 0.092, 0.095)), 0.035)
    fr.add(fr.ellipsoid((0.02, 0.26, -1.24), (0.105, 0.085, 0.075)), 0.032)
    # 4 elongated curved dragging talons + swollen opposable thumb
    for fx in (-0.072, -0.024, 0.026, 0.074):
        fr.add(fr.chain(
            [(0.02 + fx * 0.65, 0.26, -1.26), (0.02 + fx * 1.35, 0.33, -1.42), (0.02 + fx * 1.55, 0.26, -1.56 - abs(fx) * 0.45)],
            [0.026, 0.017, 0.007], 0.015
        ), 0.016)
    fr.add(fr.chain([(-0.075, 0.23, -1.21), (-0.14, 0.27, -1.31), (-0.145, 0.22, -1.41)], [0.028, 0.018, 0.008], 0.015), 0.016)
    fr.noise(0.0085, 20.0, seed=504)

    def arm_r_tint(co, no):
        # Coverall torn above elbow (z > -0.42), bruised pallid swollen flesh below, tar-caked talons at tip
        z = co[:, 2]
        flesh = np.clip((-0.42 - z) / 0.14, 0.0, 1.0)
        tip = np.clip((-1.32 - z) / 0.18, 0.0, 1.0)
        suit = np.array([0.86, 0.85, 0.82], dtype=np.float32)
        skin = np.array([1.72, 1.52, 1.30], dtype=np.float32)
        c = suit[None, :] * (1.0 - flesh[:, None]) + skin[None, :] * flesh[:, None]
        c = c * (1.0 - tip[:, None] * 0.72) + np.array([0.16, 0.08, 0.05], dtype=np.float32) * (tip[:, None] * 0.72)
        return np.clip(c, 0.02, 1.0)

    arm_r = fr.to_object(
        "Harv_ArmR", 780, mats["tech_suit"], col, loc=(0.28, 0.14, 1.58),
        uv_scale=1.7, smooth=False, tint=arm_r_tint, ao_strength=0.95, cavity_boost=0.48,
    )
    parent_keep_world(arm_r, torso)

    # --- Left Arm (Harv_ArmL): crooked withered arm with spindly clutching claw ---
    fl = Field((-0.24, -0.18, -0.92), (0.20, 0.38, 0.14), 0.012)
    el_l = (-0.09, -0.02, -0.34)
    wr_l = (-0.01, 0.18, -0.62)
    fl.add(fl.chain([(0.0, 0.0, 0.0), el_l, wr_l], [0.068, 0.042, 0.028], 0.022))
    fl.add(fl.ellipsoid((el_l[0] - 0.015, el_l[1] - 0.02, el_l[2]), (0.042, 0.042, 0.044)), 0.016)
    fl.add(fl.ellipsoid((wr_l[0] + 0.01, wr_l[1] + 0.04, wr_l[2] - 0.04), (0.036, 0.042, 0.028)), 0.014)
    for fx in (-0.028, -0.008, 0.012, 0.030):
        fl.add(fl.chain(
            [(wr_l[0] + 0.01 + fx, wr_l[1] + 0.05, wr_l[2] - 0.05),
             (wr_l[0] + 0.02 + fx * 1.2, wr_l[1] + 0.11, wr_l[2] - 0.13),
             (wr_l[0] + 0.01 + fx * 0.9, wr_l[1] + 0.08, wr_l[2] - 0.21)],
            [0.011, 0.008, 0.005], 0.006
        ), 0.010)
    fl.noise(0.0055, 24.0, seed=505)

    def arm_l_tint(co, no):
        z = co[:, 2]
        flesh = np.clip((-0.52 - z) / 0.08, 0.0, 1.0)
        suit = np.array([0.86, 0.85, 0.82], dtype=np.float32)
        skin = np.array([1.70, 1.52, 1.32], dtype=np.float32)
        return np.clip(suit[None, :] * (1.0 - flesh[:, None]) + skin[None, :] * flesh[:, None], 0.02, 1.0)

    arm_l = fl.to_object(
        "Harv_ArmL", 400, mats["tech_suit"], col, loc=(-0.21, 0.04, 1.56),
        uv_scale=1.9, smooth=False, tint=arm_l_tint, ao_strength=0.95, cavity_boost=0.45,
    )
    parent_keep_world(arm_l, torso)

    # --- Legs: gaunt mismatched limping gait in torn oil-soaked trousers & mud-caked boots ---
    frl = Field((-0.18, -0.22, -0.98), (0.20, 0.28, 0.12), 0.014)
    frl.add(frl.chain([(0, 0, 0), (0.03, 0.05, -0.45), (0.02, 0.01, -0.86)], [0.092, 0.074, 0.058], 0.025))
    frl.add(frl.ellipsoid((0.035, 0.085, -0.45), (0.072, 0.076, 0.076)), 0.025)
    frl.add(frl.ellipsoid((0.02, 0.08, -0.90), (0.068, 0.145, 0.048)), 0.022)
    frl.cut(frl.box((0, 0, -1.07), (0.5, 0.5, 0.15)), 0.005)
    frl.noise(0.007, 22.0, seed=507)
    leg_r = frl.to_object("Harv_LegR", 380, mats["tech_suit"], col, loc=(0.11, 0.0, 0.92), uv_scale=1.8, smooth=False, ao_strength=0.95)
    parent_keep_world(leg_r, torso)

    fll = Field((-0.18, -0.20, -0.96), (0.18, 0.26, 0.10), 0.014)
    fll.add(fll.chain([(0, 0, 0), (-0.03, 0.09, -0.42), (-0.01, 0.01, -0.85)], [0.082, 0.060, 0.048], 0.025))
    fll.add(fll.ellipsoid((-0.01, 0.07, -0.89), (0.058, 0.125, 0.044)), 0.022)
    fll.cut(fll.box((0, 0, -1.07), (0.5, 0.5, 0.15)), 0.005)
    fll.noise(0.007, 22.0, seed=508)
    leg_l = fll.to_object("Harv_LegL", 340, mats["tech_suit"], col, loc=(-0.11, 0.0, 0.92), uv_scale=1.8, smooth=False, ao_strength=0.95)
    parent_keep_world(leg_l, torso)

    return torso


# ---------------------------------------------------------------------------
# 3. HIM APPARITION — Red Test Abyssal Cathedral Colossus (him_apparition.glb)
# ---------------------------------------------------------------------------
def build_him_apparition(col, mats):
    """Awe-inspiring, biblical-dread abyssal cathedral-silhouette:
    impossibly tall gaunt ribbed bone-and-charred-obsidian torso with hollow interior cavity,
    bowed tall crown-like eyeless obsidian skull, and 6 angular multi-jointed skeletal limbs
    (upper/elbow/forearm/clawed talons — NOT rubber tubes!). Matte charred-ash & dried-blood iron patina."""

    # --- Central Monolithic Gaunt Ribbed Cathedral Torso with Hollow Interior Cavity (Him_Core) ---
    fc = Field((-3.0, -2.4, -0.8), (3.0, 2.6, 12.2), 0.145)

    # Emaciated dorsal spine pillar & shattered hanging lower shroud tapering into abyss
    fc.add(fc.chain(
        [(0.0, -0.75, 0.0), (0.0, -0.95, 3.4), (0.0, -0.85, 7.2), (0.0, -0.25, 10.6), (0.0, 0.45, 11.6)],
        [0.58, 0.72, 0.92, 1.05, 0.78], 0.45
    ))
    # Towering sharp gothic shoulder buttresses & clavicular yoke
    fc.add(fc.capsule((-2.25, -0.15, 10.1), (2.25, -0.15, 9.8), 0.58, 0.58), 0.45)
    for s, dz in ((-1, 0.25), (1, -0.20)):
        fc.add(fc.chain(
            [(s * 0.55, 0.65, 10.7 + dz * 0.3), (s * 1.95, 0.15, 10.4 + dz), (s * 2.45, -0.45, 9.4 + dz)],
            [0.34, 0.46, 0.42], 0.22
        ), 0.35)
        # Tall vertical cathedral-spire shoulder fin rising behind the collarbone
        fc.add(fc.capsule((s * 1.85, -0.65, 10.3 + dz), (s * 2.35, -1.15, 11.9 + dz), 0.34, 0.08), 0.22)

    # 8 pairs of monumental cathedral-arch ribs curving forward around a HOLLOW interior chasm!
    for i in range(8):
        z_r = 3.2 + i * 0.96
        w_r = 1.15 + math.sin((i / 7.0) * math.pi * 0.85 + 0.15) * 1.38
        fwd_r = 0.75 + math.sin((i / 7.0) * math.pi) * 0.82
        for s in (-1, 1):
            fc.add(fc.chain(
                [
                    (s * 0.35, -0.90, z_r + 0.35),
                    (s * (w_r * 0.88), -0.30, z_r + 0.15),
                    (s * w_r, fwd_r * 0.55, z_r - 0.10),
                    (s * (w_r * 0.45), fwd_r, z_r - 0.48),
                ],
                [0.24, 0.26, 0.22, 0.11], 0.18
            ), 0.20)

    # Jagged dorsal vertebrae spikes running up the entire spine
    for i in range(13):
        vz = 1.0 + i * 0.82
        fc.add(fc.capsule((0.0, -0.85, vz), (0.0, -1.85, vz - 0.32), 0.26, 0.08), 0.14)

    # Carve deep HOLLOW ABYSSAL CAVITY right through the chest interior behind the open ribs!
    cavity = fc.ellipsoid((0.0, 0.55, 6.6), (1.35, 1.18, 3.15))
    fc.cut(cavity, 0.25)
    fc.mark_dark(fc.ellipsoid((0.0, 0.35, 6.6), (1.55, 1.28, 3.35)))
    # Tattered lower shroud tendrils hanging below the pelvis
    for k in range(5):
        a = -0.9 + k * 0.45
        fc.add(fc.chain(
            [(math.sin(a) * 0.75, -0.65 + math.cos(a) * 0.35, 3.2),
             (math.sin(a) * 1.05, -0.75 + math.cos(a) * 0.25, 1.3),
             (math.sin(a) * 0.85, -0.85, -0.35 - (k % 2) * 0.3)],
            [0.34, 0.22, 0.08], 0.15
        ), 0.22)
    fc.noise(0.11, 1.4, seed=601)

    def him_tint(co, no):
        # Charred obsidian core with stark ash-bone highlights on proud rib/crown ridges & dried-blood rust below
        z = co[:, 2]
        crest = np.clip(no[:, 1] * 0.55 + no[:, 2] * 0.45 + 0.15, 0.0, 1.0)
        base = np.array([0.82, 0.74, 0.72], dtype=np.float32)
        ash_bone = np.array([1.85, 1.72, 1.62], dtype=np.float32)
        blood_rust = np.array([1.25, 0.34, 0.25], dtype=np.float32)
        c = base[None, :] * (1.0 - crest[:, None] * 0.62) + ash_bone[None, :] * (crest[:, None] * 0.62)
        low_stain = np.clip((3.8 - z) / 3.8, 0.0, 1.0) * 0.36
        c = c * (1.0 - low_stain[:, None]) + blood_rust[None, :] * low_stain[:, None]
        return np.clip(c, 0.02, 1.0)

    core = fc.to_object(
        "Him_Core", 1550, mats["him_flesh"], col, loc=(0, 0, 0),
        uv_scale=0.35, smooth=False, tint=him_tint,
        ao_strength=1.05, cavity_boost=0.58, dark_strength=0.99,
    )

    # --- Bowed Tall Crown-Like Eyeless Obsidian Skull (Him_Head, parented to Him_Core) ---
    fh = Field((-2.2, -1.6, -0.8), (2.2, 2.4, 4.4), 0.095)
    # Corded bowing neck emerging forward from upper spine
    fh.add(fh.chain([(0.0, -0.45, -0.4), (0.0, 0.15, 0.45), (0.0, 0.75, 1.15)], [0.68, 0.52, 0.56], 0.25))
    # Tall gaunt bowing eyeless skull tapering to a sharp sealed chin-spire
    fh.add(fh.ellipsoid((0.0, 0.92, 1.85), (0.68, 0.84, 1.22), rot_x=-0.28), 0.25)
    fh.add(fh.capsule((0.0, 1.08, 1.35), (0.0, 1.25, 0.32), 0.42, 0.14), 0.22)
    # Sharp brow ridge & deeply hollowed eyeless abyssal orbital sockets
    fh.add(fh.ellipsoid((0.0, 1.56, 2.02), (0.58, 0.22, 0.18)), 0.14)
    for s in (-1, 1):
        fh.cut(fh.ellipsoid((s * 0.32, 1.66, 1.72), (0.24, 0.38, 0.26)), 0.08)
        fh.mark_dark(fh.ellipsoid((s * 0.32, 1.48, 1.72), (0.28, 0.42, 0.30)))
        # Gaunt cheek hollows
        fh.cut(fh.ellipsoid((s * 0.52, 1.34, 1.05), (0.22, 0.34, 0.48)), 0.12)
        fh.mark_dark(fh.ellipsoid((s * 0.46, 1.26, 1.05), (0.22, 0.30, 0.44)))
    # Vertical cathedral-crown of 7 jagged obsidian-bone spires erupting upward from the skull!
    crown_spires = [
        (0.0,   0.78, 2.85,  0.0,   0.52, 4.15, 0.24, 0.05),
        (-0.38, 0.72, 2.75, -0.78,  0.35, 3.85, 0.20, 0.05),
        ( 0.38, 0.72, 2.75,  0.78,  0.35, 3.90, 0.20, 0.05),
        (-0.62, 0.58, 2.48, -1.42,  0.10, 3.35, 0.18, 0.05),
        ( 0.62, 0.58, 2.48,  1.42,  0.10, 3.40, 0.18, 0.05),
        (-0.72, 0.32, 2.12, -1.78, -0.25, 2.65, 0.16, 0.045),
        ( 0.72, 0.32, 2.12,  1.78, -0.25, 2.70, 0.16, 0.045),
    ]
    for x0, y0, z0, x1, y1, z1, r0, r1 in crown_spires:
        fh.add(fh.capsule((x0, y0, z0), (x1, y1, z1), r0, r1), 0.14)
    fh.noise(0.055, 2.2, seed=602)
    head = fh.to_object(
        "Him_Head", 740, mats["him_flesh"], col, loc=(0.0, 0.40, 11.2),
        uv_scale=0.45, smooth=False, tint=him_tint,
        ao_strength=1.08, cavity_boost=0.58, dark_strength=0.99,
    )
    parent_keep_world(head, core)

    # --- 6 Angular Multi-Jointed Skeletal Limbs (Him_Arm1..Him_Arm6, parented to Him_Core!) ---
    # Each limb is SDF-sculpted with bony humerus, sharp protruding elbow spur, angular forearm,
    # and 3-4 splayed dagger-like talons (NEVER smooth rubber noodle tubes!).
    arm_configs = [
        # (name, side, root_loc, elbow_off, wrist_off, talon_scale)
        ("Him_Arm1", -1, (-2.05, -0.05, 10.15), (-2.45, 0.75, -1.85), (-3.15, 2.25, -6.45), 1.05),
        ("Him_Arm2",  1, ( 2.05, -0.05,  9.85), ( 2.55, 0.65, -2.05), ( 3.25, 2.10, -6.75), 1.05),
        ("Him_Arm3", -1, (-1.85,  0.10,  8.05), (-2.75, 1.15, -1.55), (-2.35, 2.65, -5.65), 0.92),
        ("Him_Arm4",  1, ( 1.85,  0.10,  7.80), ( 2.80, 1.05, -1.75), ( 2.45, 2.55, -5.85), 0.92),
        ("Him_Arm5", -1, (-1.45, -0.05,  5.75), (-2.15, 0.65, -1.45), (-1.65, 1.85, -4.65), 0.80),
        ("Him_Arm6",  1, ( 1.45, -0.05,  5.55), ( 2.20, 0.60, -1.55), ( 1.75, 1.75, -4.75), 0.80),
    ]
    for idx, (name, s, root_loc, el, wr, ts) in enumerate(arm_configs):
        xs = [0.0, el[0], wr[0], wr[0] + s * 1.4]
        ys = [0.0, el[1], wr[1], wr[1] + 1.4]
        zs = [0.0, el[2], wr[2], wr[2] - 2.4 * ts]
        lo = (min(xs) - 0.8, min(ys) - 0.8, min(zs) - 0.8)
        hi = (max(xs) + 0.8, max(ys) + 0.8, max(zs) + 0.8)
        fa = Field(lo, hi, 0.14)
        # Bony shoulder cap
        fa.add(fa.ellipsoid((0.0, 0.0, 0.0), (0.48, 0.45, 0.48)))
        # Angular gaunt humerus shaft
        fa.add(fa.capsule((0.0, 0.0, 0.0), el, 0.34, 0.24), 0.18)
        # Sharp protruding bony olecranon elbow spur jutting outward-upward!
        fa.add(fa.capsule(el, (el[0] + s * 0.55, el[1] - 0.35, el[2] + 0.65), 0.28, 0.09), 0.14)
        # Gaunt forearm (twin bone ridge feel)
        fa.add(fa.capsule(el, wr, 0.26, 0.17), 0.16)
        fa.add(fa.capsule((el[0] + s * 0.14, el[1] - 0.10, el[2]), (wr[0] + s * 0.08, wr[1] - 0.08, wr[2]), 0.14, 0.10), 0.10)
        # Knobby skeletal wrist
        fa.add(fa.ellipsoid(wr, (0.24, 0.24, 0.26)), 0.12)
        # 4 splayed angular dagger-like clawed talons!
        for ti, (tx, ty, tl) in enumerate([(-0.55, -0.15, 1.75), (-0.18, 0.28, 2.25), (0.22, 0.32, 2.15), (0.58, 0.0, 1.65)]):
            mid = (wr[0] + tx * s * 0.65 * ts, wr[1] + (0.45 + ty) * ts, wr[2] - tl * 0.52 * ts)
            tip = (wr[0] + tx * s * 0.95 * ts, wr[1] + (0.20 + ty * 0.6) * ts, wr[2] - tl * ts)
            fa.add(fa.chain([wr, mid, tip], [0.13 * ts, 0.095 * ts, 0.035 * ts], 0.06), 0.10)
            fa.add(fa.ellipsoid(mid, (0.11 * ts, 0.11 * ts, 0.11 * ts)), 0.05)
        fa.noise(0.055, 2.0, seed=620 + idx)
        arm = fa.to_object(
            name, 420, mats["him_flesh"], col, loc=root_loc,
            uv_scale=0.38, smooth=False, tint=him_tint,
            ao_strength=1.02, cavity_boost=0.52,
        )
        parent_keep_world(arm, core)

    return core


# ---------------------------------------------------------------------------
# 4. STRANGE REVOLVER — Weathered 1950s Blued-Steel 6-Shot Revolver (strange_revolver.glb)
# ---------------------------------------------------------------------------
def build_strange_revolver(col, mats):
    """Authentic weathered 1950s blued-steel 6-shot revolver:
    slim octagonal/faceted barrel with top rib & front sight blade, fluted 6-chamber cylinder,
    contoured frame, exposed spurred hammer, curved trigger guard & trigger, and ergonomic
    curved worn dark walnut grip (#2a180e, matte roughness=0.85).
    Points along +Y in Blender -> -Z forward in glTF."""
    root = bpy.data.objects.new("StrangeRevolver_Root", None)
    col.objects.link(root)

    parts = []

    # 1. Slim Octagonal Faceted Barrel (pointing along +Y from y=0.048 to y=0.238, z=0.036)
    bm_bar = bmesh.new()
    b_rings = []
    for y_pos, rx, rz in ((0.046, 0.0115, 0.0135), (0.155, 0.0102, 0.0118), (0.238, 0.0092, 0.0106)):
        ring = []
        for i in range(8):
            a = (i + 0.5) * (math.tau / 8.0)  # flat top/bottom/sides octagon!
            ring.append(bm_bar.verts.new(Vector((math.cos(a) * rx, y_pos, 0.036 + math.sin(a) * rz))))
        b_rings.append(ring)
    for ri in range(len(b_rings) - 1):
        r0, r1 = b_rings[ri], b_rings[ri + 1]
        for j in range(8):
            jn = (j + 1) % 8
            bm_bar.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bm_bar.faces.new(list(reversed(b_rings[0])))
    # Recessed dark muzzle bore ring at the front tip
    bore_front = [bm_bar.verts.new(Vector((math.cos((i + 0.5) * math.tau / 8.0) * 0.0046, 0.238, 0.036 + math.sin((i + 0.5) * math.tau / 8.0) * 0.0046))) for i in range(8)]
    bore_deep = [bm_bar.verts.new(Vector((math.cos((i + 0.5) * math.tau / 8.0) * 0.0044, 0.214, 0.036 + math.sin((i + 0.5) * math.tau / 8.0) * 0.0044))) for i in range(8)]
    for j in range(8):
        jn = (j + 1) % 8
        bm_bar.faces.new((b_rings[-1][j], bore_front[j], bore_front[jn], b_rings[-1][jn]))
        bm_bar.faces.new((bore_front[j], bore_deep[j], bore_deep[jn], bore_front[jn]))
    bm_bar.faces.new(bore_deep)
    barrel = create_mesh_obj("SR_Barrel", bm_bar, mat=mats["blued_steel"], col=col, uv_scale=8.0, smooth=False)
    parts.append(barrel)

    # Top barrel rib & sharp sloped front sight blade
    top_rib = add_box("SR_TopRib", (0.0065, 0.188, 0.0048), loc=(0, 0.142, 0.0485), mat=mats["blued_steel"], col=col, uv_scale=8.0, smooth=False)
    bm_sight = bmesh.new()
    sv = [
        bm_sight.verts.new(Vector((-0.0018, 0.208, 0.050))),
        bm_sight.verts.new(Vector(( 0.0018, 0.208, 0.050))),
        bm_sight.verts.new(Vector(( 0.0016, 0.234, 0.050))),
        bm_sight.verts.new(Vector((-0.0016, 0.234, 0.050))),
        bm_sight.verts.new(Vector((-0.0014, 0.228, 0.0615))),
        bm_sight.verts.new(Vector(( 0.0014, 0.228, 0.0615))),
        bm_sight.verts.new(Vector(( 0.0014, 0.235, 0.0605))),
        bm_sight.verts.new(Vector((-0.0014, 0.235, 0.0605))),
    ]
    for f_idx in ((0, 1, 2, 3), (4, 5, 6, 7), (0, 4, 7, 3), (1, 2, 6, 5), (0, 1, 5, 4), (3, 7, 6, 2)):
        bm_sight.faces.new([sv[k] for k in f_idx])
    sight = create_mesh_obj("SR_FrontSight", bm_sight, mat=mats["dark_iron"], col=col, uv_scale=12.0, smooth=False)
    # Slim underlug & ejector rod beneath the barrel
    underlug = add_cyl("SR_EjectorShroud", 0.0058, 0.0052, 0.125, segs=8, loc=(0, 0.112, 0.020), rot=(math.pi / 2, 0, 0), mat=mats["blued_steel"], col=col, uv_scale=8.0, smooth=False)
    ej_rod = add_cyl("SR_EjectorRod", 0.0032, 0.0032, 0.142, segs=6, loc=(0, 0.122, 0.017), rot=(math.pi / 2, 0, 0), mat=mats["dark_iron"], col=col, uv_scale=10.0, smooth=False)
    parts.extend([top_rib, sight, underlug, ej_rod])

    # 2. Fluted 6-Chamber Cylinder (y = -0.002..0.044, center z = 0.024)
    # Build genuine 6-flute concave cylinder via radial profile modulation!
    bm_cyl = bmesh.new()
    segs = 24
    c_rings = []
    # (y, radius_scale, flute_depth)
    cyl_profile = [
        (-0.003, 0.96, 0.0),
        ( 0.000, 1.00, 0.0),
        ( 0.005, 1.00, 0.0038),
        ( 0.036, 1.00, 0.0038),
        ( 0.041, 1.00, 0.0),
        ( 0.044, 0.95, 0.0),
    ]
    base_r = 0.0215
    for y_pos, r_sc, f_dep in cyl_profile:
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            # 6 concave flutes spaced every 60 degrees
            flute = max(0.0, math.cos(a * 6.0)) ** 2.0
            r = base_r * r_sc - f_dep * flute
            ring.append(bm_cyl.verts.new(Vector((math.cos(a) * r, y_pos, 0.024 + math.sin(a) * r))))
        c_rings.append(ring)
    for ri in range(len(c_rings) - 1):
        r0, r1 = c_rings[ri], c_rings[ri + 1]
        for j in range(segs):
            jn = (j + 1) % segs
            bm_cyl.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bm_cyl.faces.new(list(reversed(c_rings[0])))
    bm_cyl.faces.new(c_rings[-1])
    cyl = create_mesh_obj("SR_Cylinder", bm_cyl, mat=mats["dark_iron"], col=col, uv_scale=10.0, smooth=False)
    parts.append(cyl)

    # 6 subtle recessed tarnished-brass/salt chamber notches along the flute crests (canon Safe -54 touch!)
    for i in range(6):
        a = ((i + 0.5) / 6.0) * math.tau
        rx = math.cos(a) * (base_r - 0.0002)
        rz = 0.024 + math.sin(a) * (base_r - 0.0002)
        rune = add_box(f"SR_Rune_{i}", (0.0024, 0.018, 0.0024), loc=(rx, 0.021, rz), rot=(0, a, 0), mat=mats["salt_rune"], col=col, uv_scale=16.0, smooth=False)
        parts.append(rune)

    # 3. Contoured Revolver Frame: Top Strap, Recoil Shield, Lower Frame/Crane, Backstrap
    top_strap = add_box("SR_TopStrap", (0.0155, 0.072, 0.0075), loc=(0, 0.014, 0.0485), mat=mats["blued_steel"], col=col, uv_scale=8.0, smooth=False)
    # Rear sight notch cheeks on top strap
    for sx in (-0.0052, 0.0052):
        parts.append(add_box(f"SR_RearSight_{'L' if sx < 0 else 'R'}", (0.0038, 0.012, 0.005), loc=(sx, -0.018, 0.053), mat=mats["dark_iron"], col=col, uv_scale=12.0, smooth=False))
    # Rounded recoil shield housing behind the cylinder
    recoil_shield = add_cyl("SR_RecoilShield", 0.0225, 0.0215, 0.014, segs=12, loc=(0, -0.011, 0.024), rot=(math.pi / 2, 0, 0), mat=mats["blued_steel"], col=col, uv_scale=8.0, smooth=False)
    # Lower frame body & crane hinge under cylinder
    lower_frame = add_box("SR_Frame", (0.0185, 0.088, 0.024), loc=(0, 0.004, -0.002), mat=mats["blued_steel"], col=col, bevel=0.002, uv_scale=8.0, smooth=False)
    # Backstrap tang sweeping cleanly from recoil shield into the curved walnut grip
    backstrap = add_box("SR_Backstrap", (0.016, 0.036, 0.032), loc=(0, -0.032, 0.012), rot=(0.45, 0, 0), mat=mats["blued_steel"], col=col, bevel=0.002, uv_scale=8.0, smooth=False)
    parts.extend([top_strap, recoil_shield, lower_frame, backstrap])

    # 4. Exposed Spurred Hammer & Curved Trigger + Thin Open Trigger Guard
    bm_ham = bmesh.new()
    h_pts = [
        (0.0, -0.018, 0.026, 0.0045, 0.008),
        (0.0, -0.028, 0.042, 0.0042, 0.0075),
        (0.0, -0.044, 0.052, 0.0038, 0.0050),
        (0.0, -0.054, 0.057, 0.0032, 0.0025),
    ]
    h_rings = []
    for cx, cy, cz, hw, hh in h_pts:
        h_rings.append([
            bm_ham.verts.new(Vector((cx - hw, cy, cz - hh))),
            bm_ham.verts.new(Vector((cx + hw, cy, cz - hh))),
            bm_ham.verts.new(Vector((cx + hw, cy, cz + hh))),
            bm_ham.verts.new(Vector((cx - hw, cy, cz + hh))),
        ])
    for ri in range(len(h_rings) - 1):
        r0, r1 = h_rings[ri], h_rings[ri + 1]
        for j in range(4):
            jn = (j + 1) % 4
            bm_ham.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bm_ham.faces.new(list(reversed(h_rings[0])))
    bm_ham.faces.new(h_rings[-1])
    hammer = create_mesh_obj("SR_Hammer", bm_ham, mat=mats["dark_iron"], col=col, uv_scale=12.0, smooth=False)

    # Thin open oval trigger guard loop
    bm_tg = bmesh.new()
    tg_segs = 12
    tg_rings = []
    for i in range(tg_segs):
        a = (i / tg_segs) * math.tau
        cy = -0.010 + math.cos(a) * 0.024
        cz = -0.021 + math.sin(a) * 0.0145
        ty = -math.sin(a) * 0.024
        tz = math.cos(a) * 0.0145
        t_len = max(math.hypot(ty, tz), 1e-5)
        ny, nz = tz / t_len, -ty / t_len
        hw, ht = 0.0032, 0.0024
        tg_rings.append([
            bm_tg.verts.new(Vector((-hw, cy - ny * ht, cz - nz * ht))),
            bm_tg.verts.new(Vector(( hw, cy - ny * ht, cz - nz * ht))),
            bm_tg.verts.new(Vector(( hw, cy + ny * ht, cz + nz * ht))),
            bm_tg.verts.new(Vector((-hw, cy + ny * ht, cz + nz * ht))),
        ])
    for i in range(tg_segs):
        r0, r1 = tg_rings[i], tg_rings[(i + 1) % tg_segs]
        for j in range(4):
            jn = (j + 1) % 4
            bm_tg.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    guard = create_mesh_obj("SR_TriggerGuard", bm_tg, mat=mats["blued_steel"], col=col, uv_scale=12.0, smooth=False)

    # Curved trigger blade inside guard
    trigger = add_box("SR_Trigger", (0.0042, 0.006, 0.019), loc=(0, -0.014, -0.018), rot=(-0.28, 0, 0), mat=mats["dark_iron"], col=col, uv_scale=14.0, smooth=False)
    parts.extend([hammer, guard, trigger])

    # 5. Curved Worn Dark Walnut 1950s Grip (#2a180e, matte roughness=0.85) — ergonomic S&W/Colt buttstock!
    grip_rings = [
        ellipse_ring(0.0, -0.036,  0.006, 0.0125, 0.0195, segs=8, tilt_x=0.34),
        ellipse_ring(0.0, -0.046, -0.018, 0.0140, 0.0220, segs=8, tilt_x=0.38),
        ellipse_ring(0.0, -0.058, -0.046, 0.0155, 0.0250, segs=8, tilt_x=0.42),
        ellipse_ring(0.0, -0.072, -0.074, 0.0168, 0.0285, segs=8, tilt_x=0.46),
        ellipse_ring(0.0, -0.084, -0.094, 0.0155, 0.0275, segs=8, tilt_x=0.50),
    ]
    grip = add_loft("SR_Grip", grip_rings, mat=mats["walnut_grip"], col=col, uv_scale=8.0, smooth=False)
    parts.append(grip)

    for p in parts:
        paint_gradient_vcol(p, z_min=-0.10, z_max=0.065, bottom_mul=0.66, top_mul=1.02)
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
        verts = sum(len(o.data.vertices) for o in col.all_objects if o.type == 'MESH')
        tris = sum(len(o.data.polygons) for o in col.all_objects if o.type == 'MESH')
        print(f"[overhaul] Exported {filename} ({sz:,} bytes, {verts} verts, {tris} tris)")


if __name__ == "__main__":
    main()
