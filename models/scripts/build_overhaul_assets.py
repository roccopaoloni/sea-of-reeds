"""
Sea of Reeds (SCP-093): Overhaul PS1 Nightmare Monsters & Canon Props (Blender 5.3+)
====================================================================================
Sculpts, bakes AO/cavity vertex colors, textures (64-128px nearest, PS1 quantized),
and exports 2 potato-friendly PS1 analog-horror assets for the Yellow Test:
  1. the_auditor.glb      — Yellow Test Floor +115 Acoustic Stalker (1950s Liturgical Clerk)
  2. strange_revolver.glb — Yellow Test Floor -54 Canon Weathered 1950s 6-Shot Revolver

Node contracts preserved for src/game/overhaulMonsters.ts & firstPersonRig.ts:
  - the_auditor.glb   : Auditor_Torso, Auditor_Head, Auditor_Mask, Auditor_Tie, Auditor_ArmL, Auditor_ArmR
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
# 2. STRANGE REVOLVER — Weathered 1950s Blued-Steel 6-Shot Revolver (strange_revolver.glb)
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
