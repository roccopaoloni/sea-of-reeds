"""
Sea of Reeds (SCP-093): creature sculptor (Blender 5.3+)
========================================================
Every creature is a signed-distance sculpt (see sdf_sculpt.py), decimated to a PS1 budget with occlusion
baked into vertex colours.

  unclean_giant.glb    Colossal half-body. Starved, too many elbows, a head that is one long scream under
                       sealed skin, and the people it absorbed still pressing out through its chest and arms.
  watcher_horror.glb   The man in the long coat. No face, only where one was wiped away.
  watcher_woman.glb    Sunday dress and hat.
  watcher_child.glb    Small. Head slightly too large.
  flesh_throat.glb     One ring of the throat inside an Unclean, lined with the absorbed.

Node names and pivots are a contract with src/game/horrorModels.ts:
  Giant_Torso, Giant_Head, Giant_Arm{L,R}_{Upper,Fore,Hand}, Giant_Viscera
  Watcher_Body, Watcher_Head, Watcher_ArmL, Watcher_ArmR

Run headless:
  blender --background --python models/scripts/build_horrors.py
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    reset_scene,
    make_collection,
    make_ps1_material,
    _hash_noise,
    quantize_ps1,
    export_collection_glb,
)
from sdf_sculpt import Field

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
ASSETS_DIR = os.path.join(PROJECT_ROOT, "models", "assets")
BLEND_DIR = os.path.join(PROJECT_ROOT, "models", "blend")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models")


# ---------------------------------------------------------------------------
# Textures
# ---------------------------------------------------------------------------

def _periodic_noise(w, h, seed, freq):
    """Truly seamless toroidal value noise so textures never show tile seams."""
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


def tex_tallow_skin(w=64, h=64, seed=9311):
    """Chunky PS1 drowned-corpse parchment (64x64): cohesive grimy mottling, bruised veins & Bayer dithering."""
    n1 = (
        _periodic_noise(w, h, seed, 4) * 0.48
        + _periodic_noise(w, h, seed + 1, 9) * 0.34
        + _periodic_noise(w, h, seed + 2, 18) * 0.14
        + _hash_noise(w, h, seed + 3, 2) * 0.04
    )
    # Cohesive corpse mottling & patchy livor bruising (2-6px blotches, no confetti noise)
    mottle = np.clip((_periodic_noise(w, h, seed + 17, 5) - 0.50) * 2.4, 0, 1)
    # Dark venous cracks that read cleanly at low PS1 texel resolution
    v1 = np.abs(_periodic_noise(w, h, seed + 31, 6) - 0.5)
    v2 = np.abs(_periodic_noise(w, h, seed + 32, 12) - 0.5)
    vein = np.clip(1.0 - (v1 * 0.72 + v2 * 0.36) * 14.5, 0, 1) ** 1.5
    # Subtle sunken pores & damp vertical grime streaks
    pore = (_hash_noise(w, h, seed + 40, 1) > 0.89).astype(np.float32) * 0.10
    streak = _periodic_noise(w, h, seed + 45, 7)
    streak = np.clip((streak - 0.58) * 2.6, 0, 1) * 0.22
    # Muted weathered drowned-tallow palette (matches matte PS1 horror direction)
    tone = 0.52 + (n1 - 0.5) * 0.28
    base = np.stack([
        tone * 1.02,
        tone * 0.96,
        tone * 0.84,
    ], -1)
    base = base * (1.0 - mottle[..., None] * np.array([0.22, 0.26, 0.22]))
    base = base * (1.0 - vein[..., None] * np.array([0.46, 0.40, 0.34]))
    base = base * (1.0 - streak[..., None] * np.array([0.34, 0.38, 0.38]))
    base = base * (1.0 - pore[..., None])
    rgba = np.dstack([np.clip(base, 0.02, 1), np.ones((h, w))]).astype(np.float32)
    return quantize_ps1(rgba, levels=16)


def tex_dark_viscera(w=64, h=64, seed=9322):
    """Chunky PS1 coagulated black-crimson ichor & matted tissue (64x64)."""
    n = (
        _periodic_noise(w, h, seed, 5) * 0.48
        + _periodic_noise(w, h, seed + 1, 12) * 0.32
        + _hash_noise(w, h, seed + 2, 1) * 0.20
    )
    rib = np.clip(1.0 - np.abs(_periodic_noise(w, h, seed + 9, 8) - 0.5) * 12.0, 0, 1)
    hi = np.clip((n - 0.54) * 3.6, 0, 1)
    rgb = np.stack([
        0.10 + hi * 0.22 + rib * 0.08,
        0.032 + hi * 0.060 + rib * 0.02,
        0.024 + hi * 0.032 + rib * 0.015,
    ], -1)
    rgba = np.dstack([np.clip(rgb, 0.01, 1), np.ones((h, w))]).astype(np.float32)
    return quantize_ps1(rgba, levels=12)


# ---------------------------------------------------------------------------
# Watchers: people from an old photograph, in a different film stock to everything around them
# ---------------------------------------------------------------------------

PALE = 0.74


def _wiped_head(f, c, r, hat=None, hair=None):
    """An ordinary head with the face smoothed off. The sockets are still there, faintly."""
    x, y, z = c
    f.add(f.ellipsoid((x, y, z), (r * 0.80, r * 0.93, r * 1.22)))
    f.add(f.ellipsoid((x, y + r * 0.18, z - r * 0.55), (r * 0.58, r * 0.62, r * 0.66)), r * 0.35)
    for s in (-1, 1):
        f.cut(f.ellipsoid((x + s * r * 0.34, y + r * 0.98, z + r * 0.10), (r * 0.25, r * 0.22, r * 0.20)), r * 0.28)
        f.add(f.ellipsoid((x + s * r * 0.80, y - r * 0.05, z - r * 0.05), (r * 0.10, r * 0.17, r * 0.26)), r * 0.06)
    f.cut(f.ellipsoid((x, y + r * 0.98, z - r * 0.64), (r * 0.30, r * 0.16, r * 0.09)), r * 0.20)
    if hair == 'bob':
        f.add(f.ellipsoid((x, y - r * 0.22, z + r * 0.20), (r * 1.02, r * 1.02, r * 1.18)), r * 0.05)
        f.cut(f.ellipsoid((x, y + r * 1.05, z - r * 0.18), (r * 0.74, r * 0.78, r * 1.05)), r * 0.06)
        f.add(f.ellipsoid((x, y + r * 0.22, z - r * 0.10), (r * 0.70, r * 0.70, r * 1.06)), r * 0.04)
    if hat == 'fedora':
        f.add(f.ellipsoid((x, y - r * 0.05, z + r * 0.70), (r * 1.62, r * 1.80, r * 0.13), rot_x=0.10))
        f.add(f.ellipsoid((x, y - r * 0.10, z + r * 1.06), (r * 0.92, r * 1.06, r * 0.66)), r * 0.10)
        f.cut(f.ellipsoid((x, y - r * 0.05, z + r * 1.78), (r * 0.26, r * 0.95, r * 0.30)), r * 0.18)
    elif hat == 'sunday':
        f.add(f.ellipsoid((x, y - r * 0.10, z + r * 0.74), (r * 2.05, r * 1.95, r * 0.13), rot_x=0.16, rot_y=0.10))
        f.add(f.ellipsoid((x, y - r * 0.12, z + r * 0.98), (r * 0.90, r * 0.94, r * 0.46)), r * 0.10)


def build_watcher(col, mat, kind):
    """kind: man | woman | child. Feet at z = 0, facing +Y."""
    neck_z = {'man': 1.60, 'woman': 1.50, 'child': 0.92}[kind]
    sh_w = {'man': 0.205, 'woman': 0.165, 'child': 0.125}[kind]
    sh_z = neck_z - (0.11 if kind != 'child' else 0.075)

    f = Field((-0.48, -0.40, -0.03), (0.48, 0.40, neck_z + 0.12), 0.0135)
    if kind == 'man':
        # Long overcoat, hem a little too low, shoes just visible
        f.add(f.chain([(0, 0, 1.40), (0, 0.0, 1.10), (0, -0.01, 0.70), (0, -0.02, 0.24)], [0.135, 0.145, 0.165, 0.205], 0.05))
        f.add(f.capsule((-sh_w, 0, sh_z), (sh_w, 0, sh_z), 0.085), 0.09)
        f.d = np.maximum(f.d, 0.20 - f.Z)
        f.cut(f.box((0, 0.22, 0.45), (0.012, 0.12, 0.40)), 0.03)
        for s in (-1, 1):
            f.add(f.capsule((s * 0.085, 0.0, 0.30), (s * 0.085, -0.01, 0.07), 0.062, 0.05))
            f.add(f.ellipsoid((s * 0.095, 0.06, 0.045), (0.055, 0.135, 0.048)), 0.02)
        f.add(f.capsule((0, 0, sh_z), (0, 0.02, neck_z + 0.08), 0.058, 0.05), 0.04)
    elif kind == 'woman':
        f.add(f.chain([(0, 0, 1.34), (0, 0, 1.08), (0, 0, 0.86), (0, 0, 0.46)], [0.115, 0.088, 0.16, 0.285], 0.05))
        f.add(f.capsule((-sh_w, 0, sh_z), (sh_w, 0, sh_z), 0.066), 0.08)
        f.add(f.ellipsoid((0, 0.06, 1.24), (0.125, 0.075, 0.085)), 0.06)
        ang = np.arctan2(f.Y, f.X)
        f.d = f.d + np.clip((1.0 - f.Z) * 0.022, 0, 0.016) * np.cos(ang * 11)
        f.d = np.maximum(f.d, 0.43 - f.Z)
        for s in (-1, 1):
            f.add(f.capsule((s * 0.065, 0, 0.50), (s * 0.06, 0, 0.08), 0.048, 0.030))
            f.add(f.ellipsoid((s * 0.062, 0.05, 0.035), (0.036, 0.105, 0.035)), 0.02)
        f.add(f.capsule((0, 0, sh_z), (0, 0.02, neck_z + 0.08), 0.046, 0.040), 0.04)
    else:
        f.add(f.chain([(0, 0, 0.80), (0, 0, 0.62), (0, 0, 0.44)], [0.088, 0.092, 0.135], 0.04))
        f.add(f.capsule((-sh_w, 0, sh_z), (sh_w, 0, sh_z), 0.052), 0.06)
        f.d = np.maximum(f.d, 0.38 - f.Z)
        for s in (-1, 1):
            f.add(f.capsule((s * 0.052, 0, 0.44), (s * 0.055, 0, 0.06), 0.040, 0.030))
            f.add(f.ellipsoid((s * 0.057, 0.035, 0.032), (0.036, 0.078, 0.034)), 0.015)
        f.add(f.capsule((0, 0, sh_z), (0, 0.01, neck_z + 0.07), 0.034, 0.030), 0.03)
    f.noise(0.004, 34, seed=5)

    def body_tint(p, n):
        g = np.full(len(p), 0.15 if kind == 'man' else 0.36 if kind == 'woman' else 0.50)
        if kind == 'man':
            g = np.where((np.abs(p[:, 0]) < 0.034) & (p[:, 1] > 0.05) & (p[:, 2] > 1.22), 0.58, g)
            g = np.where(p[:, 2] < 0.20, 0.12, g)
        else:
            hem = 0.43 if kind == 'woman' else 0.38
            g = np.where(p[:, 2] < hem, 0.60, g)
        g = np.where(p[:, 2] < 0.075, 0.06, g)
        g = np.where(p[:, 2] > neck_z - 0.01, PALE * 0.82, g)
        return np.repeat(g[:, None], 3, 1)

    f.to_object('Watcher_Body', {'man': 900, 'woman': 900, 'child': 620}[kind], mat, col, tint=body_tint,
                uv_scale=2.0, ao_dist=0.05)

    # Head. Pivot at the base of the skull.
    r = {'man': 0.118, 'woman': 0.108, 'child': 0.116}[kind]
    f = Field((-0.30, -0.30, -0.10), (0.30, 0.32, 0.42), 0.0095)
    _wiped_head(f, (0, 0.02, r * 1.02), r, hat={'man': 'fedora', 'woman': 'sunday', 'child': None}[kind],
                hair={'man': None, 'woman': 'bob', 'child': 'bob'}[kind])
    f.add(f.capsule((0, 0.0, -0.07), (0, 0.01, r * 0.5), 0.046 * (r / 0.118)), 0.02)

    def head_tint(p, n):
        z = (p[:, 2] - r * 1.02) / r
        y = (p[:, 1] - 0.02) / r
        g = np.full(len(p), PALE)
        if kind == 'man':
            g = np.where(z > 0.60, 0.10, g)
        else:
            rad = np.sqrt((p[:, 0] / r) ** 2 + (z + 0.12) ** 2 * 0.62)
            g = np.where((y < 0.42) | (rad > 0.78), 0.11, g)
            if kind == 'woman':
                g = np.where(z > 0.66, 0.40, g)
        return np.repeat(g[:, None], 3, 1)

    f.to_object('Watcher_Head', 620, mat, col, loc=(0, 0.0, neck_z + 0.085), tint=head_tint, uv_scale=2.0, ao_dist=0.045)

    # Arms: hanging dead straight, hands too long
    up, fo, ha = {'man': (0.33, 0.33, 0.25), 'woman': (0.30, 0.30, 0.23), 'child': (0.19, 0.19, 0.15)}[kind]
    k = {'man': 1.0, 'woman': 0.8, 'child': 0.6}[kind]
    for s, tag in ((-1, 'L'), (1, 'R')):
        L = up + fo + ha
        f = Field((-0.16, -0.13, -L - 0.12), (0.16, 0.15, 0.10), 0.0095)
        f.add(f.chain([(0, 0, 0), (s * 0.02, -0.01, -up), (s * 0.012, 0.02, -up - fo)],
                      [0.064 * k, 0.052 * k, 0.046 * k], 0.02))
        wrist = (s * 0.012, 0.022, -up - fo)
        f.add(f.ellipsoid((wrist[0], wrist[1], wrist[2] - 0.055 * k), (0.022 * k, 0.042 * k, 0.06 * k)), 0.015)
        for i in range(4):
            yy = wrist[1] + (i - 1.5) * 0.021 * k
            z0 = wrist[2] - 0.09 * k
            ln = ha * (0.60 + 0.12 * (1.5 - abs(i - 1.4)))
            f.add(f.chain([(wrist[0], yy, z0), (wrist[0] - s * 0.004, yy * 1.05, z0 - ln * 0.55),
                           (wrist[0] - s * 0.014, yy, z0 - ln)], [0.0125 * k, 0.0115 * k, 0.009 * k]), 0.006)
        f.add(f.capsule((wrist[0], wrist[1] + 0.035 * k, wrist[2] - 0.03 * k),
                        (wrist[0] - s * 0.01, wrist[1] + 0.062 * k, wrist[2] - 0.125 * k), 0.013 * k, 0.010 * k), 0.01)
        bare = -0.14 if kind != 'man' else -up - fo + 0.015
        sleeve = {'man': 0.15, 'woman': 0.36, 'child': 0.50}[kind]

        def arm_tint(p, n, bare=bare, sleeve=sleeve):
            return np.repeat(np.where(p[:, 2] > bare, sleeve, PALE * 0.9)[:, None], 3, 1)

        f.to_object(f'Watcher_Arm{tag}', 330, mat, col, loc=(s * (sh_w + 0.045 * k), 0.0, sh_z), tint=arm_tint,
                    uv_scale=2.0, ao_dist=0.035)


# ---------------------------------------------------------------------------
# The Unclean
# ---------------------------------------------------------------------------

def _skin_tint(lo, hi, stain=0.0, bruise_z=None):
    def fn(p, n):
        t = np.clip((p[:, 2] - lo) / max(hi - lo, 1e-3), 0, 1)
        # Pallid drowned bone-tallow grading to cold livor-bruised shadows below
        warm = np.stack([
            0.78 + 0.18 * t,
            0.72 + 0.20 * t,
            0.62 + 0.22 * t,
        ], 1)
        # Subtle bruised purplish darkening on downward-facing surfaces
        under = np.clip(-n[:, 2], 0, 1)[:, None]
        warm = warm * (1.0 - under * np.array([0.16, 0.24, 0.18]))
        if bruise_z is not None:
            bz, bw = bruise_z
            bm = np.exp(-((p[:, 2] - bz) / bw) ** 2)[:, None]
            warm = warm * (1.0 - bm * np.array([0.14, 0.26, 0.22]))
        if stain > 0:
            # Irregular weeping necrotic stain near torn/dragging edges
            wob = 0.08 * np.sin(p[:, 0] * 1.3 + p[:, 1] * 0.9)
            wet = np.clip(1.0 - (t + wob) * 2.5, 0, 1)[:, None] * stain
            warm = warm * (1.0 - wet) + np.array([0.12, 0.042, 0.030]) * wet
        return warm
    return fn


def build_giant(mats, col):
    skin, visc = mats['skin'], mats['viscera']

    # =========================================================================
    # 1. TORSO — Starving, hunched, scoliotic colossal ribcage dragging torn guts
    #    with tightly vacuum-stretched absorbed screaming faces & pushing hands.
    # =========================================================================
    f = Field((-9.6, -9.2, -3.2), (9.6, 7.6, 15.0), 0.125)

    # Emaciated thoracic cage (hunched forward, slight scoliotic twist — never symmetric)
    f.add(f.ellipsoid((-0.12, 0.28, 8.75), (4.65, 3.12, 4.25), rot_x=0.28, rot_y=0.05))
    # Starving collapsed lower waist tapering into a ragged ruptured cavity
    f.add(f.ellipsoid((0.10, -1.85, 4.35), (2.95, 2.15, 3.75), rot_x=0.44, rot_y=-0.05), 1.55)
    f.add(f.ellipsoid((0.0, -3.55, 1.15), (2.35, 1.85, 2.35), rot_x=0.60), 1.20)

    # Massive uneven hunched shoulder girdle + bulky traps hunching behind the neck
    f.add(f.capsule((-6.05, 0.95, 9.65), (6.05, 0.85, 9.05), 1.05, 1.05), 1.35)
    f.add(f.capsule((-3.8, -0.5, 10.6), (0.0, 0.6, 11.7), 1.35, 1.45), 1.1)
    f.add(f.capsule((3.8, -0.6, 10.2), (0.0, 0.6, 11.7), 1.30, 1.45), 1.1)

    # Sharp gaunt clavicles framing a deep, hollow suprasternal throat notch
    for s, dz in ((-1, 0.25), (1, -0.20)):
        f.add(f.chain([
            (s * 0.65, 2.35, 10.95 + dz * 0.3),
            (s * 3.05, 2.30, 10.75 + dz * 0.6),
            (s * 5.85, 1.35, 10.15 + dz),
        ], [0.30, 0.28, 0.42], 0.15), 0.32)
        # Sharp winged scapulae jutting beneath parchment skin on the hunched back
        f.add(f.chain([
            (s * 1.45, -2.45, 11.1 + dz * 0.4),
            (s * 3.15, -2.95, 9.7 + dz * 0.4),
            (s * 2.25, -3.45, 7.1 + dz * 0.3),
        ], [0.55, 0.68, 0.32], 0.25), 0.52)
        # Shoulder socket cup (seamless transition into Giant_Arm*_Upper)
        f.add(f.ellipsoid((s * 6.0, 0.90, 9.30 + dz * 0.8), (1.35, 1.35, 1.45)), 0.75)

    # Deep suprasternal hollow & sunken sternum trench
    sn = f.ellipsoid((0.0, 2.45, 11.15), (0.85, 0.95, 0.75))
    f.cut(sn, 0.45)
    f.mark_dark(f.ellipsoid((0.0, 2.35, 11.15), (0.72, 0.78, 0.60)))
    # Pronounced bony sternum plate
    f.add(f.capsule((0.0, 2.85, 10.35), (0.0, 2.55, 6.25), 0.42, 0.28), 0.30)

    # Deeply sunken starving sub-costal belly cavity (skin sucked tight under the ribs!)
    gut_cut = f.ellipsoid((0.0, 1.65, 3.05), (2.35, 1.85, 2.35), rot_x=0.20)
    f.cut(gut_cut, 0.95)
    f.mark_dark(f.ellipsoid((0.0, 0.95, 2.65), (1.65, 1.25, 1.55)))

    # 10 pairs of sweeping anatomical ribs wrapping sternum -> flanks -> spine with deep troughs
    for i in range(10):
        z_front = 4.25 + i * 0.64
        # Ribcage follows true anatomical silhouette: narrows toward bottom costal arch (no floating tips!)
        if i < 3:
            w = 3.15 + i * 0.55
        else:
            w = 4.88 - abs(i - 5.5) * 0.28
        y_off = (9 - i) * 0.16
        for s in (-1, 1):
            asym = 0.16 if s < 0 else -0.14
            # Carve shallow concave intercostal trough along flanks/back (never punches through sternum)
            if i < 9:
                f.cut(f.chain([
                    (s * (w * 0.72), 1.85 - y_off, z_front + 0.08 + asym),
                    (s * (w + 0.10), -0.05 - y_off * 1.05, z_front + 0.52 + asym),
                    (s * (w * 0.72), -2.45 - y_off * 0.85, z_front + 1.02 + asym),
                ], [0.20, 0.24, 0.20], 0.12), 0.16)
            # Sweeping proud rib bone anchored snugly onto thoracic wall
            front_x = s * (0.55 if i >= 3 else 1.85 - i * 0.35)
            front_y = (2.68 if i >= 3 else 1.55 + i * 0.35) - y_off * 0.65
            rib_pts = [
                (front_x, front_y, z_front - 0.38 + asym),
                (s * (w * 0.70), 2.05 - y_off * 0.90, z_front - 0.18 + asym),
                (s * w, 0.05 - y_off * 1.05, z_front + 0.32 + asym),
                (s * (w * 0.76), -2.35 - y_off * 0.85, z_front + 0.88 + asym),
                (s * 0.55, -3.15 - y_off * 0.70, z_front + 1.12 + asym),
            ]
            f.add(f.chain(rib_pts, [0.16, 0.22, 0.24, 0.21, 0.16], 0.15), 0.26)

    # Sharp jagged spine (17 scoliotic vertebrae nearly piercing the stretched back skin!)
    for i in range(17):
        t = i / 16.0
        sx = math.sin(t * math.pi * 2.1) * 0.38
        sy = -5.15 + 3.65 * t - math.sin(t * 2.8) * 1.45
        sz = -0.65 + 12.65 * t
        # Vertebral body + sharp backward-jutting spinous process
        f.add(f.capsule((sx, sy + 0.25, sz), (sx, sy - 0.95, sz - 0.28), 0.38, 0.16), 0.22)

    # Ruptured jagged waist cavity + torn flesh flaps at the lower cut (NO smooth rounded butt!)
    rupture = f.ellipsoid((0.0, -4.45, -0.85), (2.45, 2.25, 1.95), rot_x=0.55)
    f.cut(rupture, 0.35)
    f.mark_dark(f.ellipsoid((0.0, -4.15, -0.35), (2.65, 2.35, 2.15)))
    for k in range(8):
        ang = k * (math.pi * 2.0 / 8.0) + 0.35
        bx = math.cos(ang) * 2.15
        by = -3.45 + math.sin(ang) * 1.45
        f.add(f.chain([
            (bx, by, 0.95),
            (bx * 1.18, by - 0.75, -0.35 - (k % 3) * 0.35),
            (bx * 1.05, by - 1.55, -1.35 - (k % 2) * 0.45),
        ], [0.42, 0.24, 0.09], 0.12), 0.26)

    # Neck collar socket anchoring Giant_Neck cleanly inside the upper chest
    f.add(f.chain([(0.0, -0.1, 10.6), (0.0, 1.15, 11.45), (0.0, 1.85, 12.05)], [1.75, 1.35, 1.15], 0.55), 0.85)

    # THE ABSORBED — chaotic, asymmetrical cluster of unmistakable screaming human faces under taut skin!
    for c, n, sz, sc, roll, rel in [
        # High left pectoral near clavicle — screaming upward in agony
        ((-2.45, 2.92, 9.65), (-0.36, 1.0, 0.22), 2.35, 1.25, 0.34, 0.96),
        # Center-sternum — tilted sideways, suffocating right beneath the breastbone
        ((-0.25, 2.98, 7.70), (-0.06, 1.0, 0.02), 2.05, 1.35, -0.78, 0.95),
        # Lower-left ribcage — pushed sideways through the ribs
        ((-3.85, 2.10, 7.35), (-0.70, 0.78, 0.02), 1.85, 1.30, -0.45, 0.92),
        # Mid-right chest — large desperate adult screaming straight ahead
        ((2.35, 2.95, 8.65), (0.38, 1.0, 0.12), 2.45, 1.30, -0.26, 0.96),
        # Lower-right flank — smaller inverted child-sized face
        ((3.10, 2.15, 6.45), (0.62, 0.84, -0.12), 1.75, 1.20, 2.65, 0.92),
        # Hollow belly — face pressing desperately downward-outward from the gut
        ((0.45, 1.98, 5.20), (0.12, 1.0, -0.20), 1.95, 1.40, 0.42, 0.94),
        # Flanks & deltoid shoulders
        ((-5.15, -0.35, 8.20), (-1.0, 0.14, 0.10), 2.00, 1.15, 0.32, 0.92),
        ((5.10, -0.50, 7.60), (1.0, 0.10, 0.05), 2.05, 1.25, -0.68, 0.92),
        # Back — faces pushing out beside the winged shoulder blades
        ((-2.20, -3.55, 7.20), (-0.42, -1.0, 0.18), 2.05, 1.20, 0.22, 0.92),
        ((2.35, -3.45, 5.60), (0.48, -1.0, 0.08), 1.90, 1.30, -0.58, 0.92),
    ]:
        f.press_face(c, n, sz, k=0.18 * sz, scream=sc, roll=roll, relief=rel)

    # Desperate trapped human hands pressing splayed fingers outward from INSIDE the torso!
    for c, n, sz, roll, sp in [
        ((-1.65, 1.75, 4.95), (-0.25, 1.0, -0.05), 1.85, 0.32, 1.15),
        ((1.55, 1.95, 5.35), (0.28, 1.0, 0.08), 1.75, -0.45, 1.10),
        ((4.15, 0.25, 5.40), (0.95, 0.35, -0.10), 1.65, 0.65, 1.05),
        ((-4.25, 0.65, 6.25), (-0.95, 0.42, 0.12), 1.65, -0.55, 1.05),
        ((0.05, 2.95, 8.25), (0.04, 1.0, 0.15), 1.55, 0.10, 1.25),
    ]:
        f.press_hand(c, n, sz, roll=roll, splay=sp)

    f.noise(0.10, 1.4, seed=11).noise(0.04, 4.6, seed=12)

    def torso_tint(p, n):
        base = _skin_tint(-1.5, 9.5, stain=0.92, bruise_z=(3.5, 2.8))(p, n)
        # Raw torn crimson-black meat around the ruptured lower waist
        waist = np.clip((1.6 - p[:, 2]) / 2.4, 0, 1) * np.clip((-p[:, 1] - 1.5) / 3.0, 0.25, 1.0)
        base = base * (1.0 - waist[:, None] * 0.85) + np.array([0.14, 0.032, 0.028]) * (waist[:, None] * 0.85)
        return base

    f.to_object(
        'Giant_Torso', 2150, skin, col,
        uv_scale=0.16, uv_mode='box',
        tint=torso_tint, ao_dist=0.70, ao_strength=1.18,
        cavity_boost=0.34, dark_strength=0.96,
    )

    # =========================================================================
    # 2. NECK — Solid corded crane neck anchored deep inside clavicles & skull!
    # =========================================================================
    neck_loc = (0.0, 1.85, 11.75)
    f = Field((-2.3, -2.2, -2.0), (2.3, 3.2, 4.6), 0.072)
    # Solid thick spinal neck core sweeping forward & up (100% solid, zero pinholes!)
    f.add(f.chain([
        (0.0, -0.35, -1.35),
        (0.0, 0.28, 0.20),
        (0.0, 0.84, 1.75),
        (0.0, 1.28, 3.25),
    ], [1.56, 1.16, 1.08, 1.12], 0.45))
    # Prominent taut sternocleidomastoid muscle cords framing a shadowed throat hollow
    for s in (-1, 1):
        f.add(f.chain([
            (s * 1.12, 0.30, -1.15),
            (s * 0.78, 0.96, 0.75),
            (s * 0.68, 1.36, 2.85),
        ], [0.34, 0.27, 0.25], 0.18), 0.26)
        f.add(f.capsule((s * 0.50, 0.72, -0.85), (s * 0.40, 1.42, 2.55), 0.16, 0.14), 0.15)
    # Recessed anterior throat shadow (shallow enough to NEVER pierce the solid neck core!)
    f.cut(f.ellipsoid((0.0, 1.68, 0.95), (0.40, 0.30, 1.15)), 0.22)
    f.mark_dark(f.ellipsoid((0.0, 1.42, 0.85), (0.42, 0.36, 1.05)))
    for i in range(4):
        f.add(f.ellipsoid((0.0, 1.10 + i * 0.16, 0.15 + i * 0.55), (0.34, 0.18, 0.12)), 0.10)
    # Sharp cervical vertebrae knotting down the nape
    for i in range(5):
        t = i / 4.0
        f.add(f.capsule((0.0, -0.88 + t * 1.45, -0.75 + t * 3.2),
                        (0.0, -1.42 + t * 1.35, -0.95 + t * 3.15), 0.26, 0.12), 0.16)
    f.noise(0.05, 3.2, seed=27)

    f.to_object(
        'Giant_Neck', 180, skin, col,
        loc=neck_loc, uv_scale=0.20, uv_mode='box',
        tint=_skin_tint(-1.5, 3.2, bruise_z=(0.8, 1.4)),
        ao_dist=0.38, ao_strength=1.14, cavity_boost=0.30, dark_strength=0.90,
    )

    # =========================================================================
    # 3. HEAD — Seamless skull base, grief-angled corpse brow, abyssal sunken sockets,
    #    collapsed nose, impossibly dislocated jaw with taut unbroken fibrous skin webs!
    # =========================================================================
    head_loc = (0.0, 3.10, 14.65)
    f = Field((-3.0, -3.4, -2.0), (3.0, 4.8, 7.6), 0.052)

    # Continuous solid skull-base / occipital bridge anchoring seamlessly into Giant_Neck (ZERO floating gap!)
    f.add(f.chain([
        (0.0, -0.15, -0.65),
        (0.0, 0.05, 1.15),
        (0.0, 0.25, 2.85),
    ], [1.14, 1.24, 1.56], 0.55))
    # Elongated gaunt hydrocephalic cranium leaning eerily forward
    f.add(f.ellipsoid((0.0, 0.35, 4.05), (1.74, 2.24, 2.58), rot_x=-0.16), 0.65)
    # Sunken temporal hollows on both sides of the skull
    for s in (-1, 1):
        f.cut(f.ellipsoid((s * 1.88, 1.05, 4.15), (0.50, 0.90, 1.08)), 0.34)
        f.mark_dark(f.ellipsoid((s * 1.55, 1.05, 4.15), (0.34, 0.68, 0.84)))

    # Grief/agony-angled gaunt supraorbital brow ridge (inner brows angled UPWARD -> eternal silent horror!)
    f.add(f.chain([
        (-1.28, 2.02, 4.22), (-0.52, 2.38, 4.52), (0.0, 2.42, 4.44), (0.55, 2.38, 4.56), (1.30, 1.98, 4.26)
    ], [0.26, 0.30, 0.26, 0.30, 0.27], 0.16), 0.30)

    # Impossibly elongated, dislocated starving jaw tapering to a gaunt pointed chin
    f.add(f.chain([
        (0.0, 1.42, 3.45),
        (0.0, 1.78, 1.65),
        (0.0, 1.96, 0.15),
        (0.0, 1.68, -0.82),
    ], [1.28, 1.04, 0.78, 0.46], 0.38), 0.55)
    # Strained lateral jawbone rami & masseter tendons stretching down to the chin
    for s in (-1, 1):
        f.add(f.chain([
            (s * 1.22, 0.85, 2.95),
            (s * 0.96, 1.48, 1.15),
            (s * 0.48, 1.86, -0.52),
        ], [0.36, 0.30, 0.26], 0.18), 0.28)
        # Razor-sharp gaunt zygomatic cheekbones
        f.add(f.capsule((s * 0.66, 2.28, 2.92), (s * 1.46, 1.40, 3.12), 0.27, 0.30), 0.24)
        # Deeply hollowed starving cheeks below the zygomatic arch
        f.cut(f.ellipsoid((s * 1.38, 1.75, 1.55), (0.56, 0.90, 1.32)), 0.34)
        f.mark_dark(f.ellipsoid((s * 1.16, 1.65, 1.55), (0.38, 0.62, 1.02)))

    # DEEP CAVERNOUS SEALED EYE SOCKETS — wide, asymmetrical abyssal corpse hollows staring straight through you!
    for s, ez, tilt in ((-1, 3.74, -0.22), (1, 3.80, 0.20)):
        f.cut(f.ellipsoid((s * 0.75, 2.78, ez), (0.62, 1.20, 0.60), rot_z=tilt), 0.24)
        f.mark_dark(f.ellipsoid((s * 0.73, 2.30, ez), (0.66, 1.06, 0.62)))

    # Collapsed dark nasal hollow (corpse piriform aperture under thin stretched skin)
    f.add(f.capsule((0.0, 2.40, 3.92), (0.0, 2.46, 3.10), 0.14, 0.10), 0.16)
    f.cut(f.ellipsoid((0.0, 2.74, 2.98), (0.28, 0.65, 0.36)), 0.16)
    f.mark_dark(f.ellipsoid((0.0, 2.42, 2.98), (0.27, 0.56, 0.35)))

    # THE SEALED SCREAM — wide, deep, horrifying vertical oral cavern with unbroken pale taut skin strands!
    f.cut(f.ellipsoid((0.0, 3.05, 1.12), (0.78, 1.56, 1.68)), 0.24)
    # Mark ONLY the deep interior void behind the strands pitch-black so the taut front skin webs stand out vividly!
    f.mark_dark(f.ellipsoid((0.0, 1.52, 1.12), (0.82, 0.72, 1.72)))
    # Unbroken, sinewy stretched vertical webs & tendons bridging the silent screaming chasm
    strand_specs = [
        (-0.58, 0.105, 0.115, 2.68, -0.30,  0.07),
        (-0.34, 0.088, 0.096, 2.78, -0.40, -0.05),
        (-0.08, 0.082, 0.090, 2.76, -0.38,  0.04),
        ( 0.18, 0.086, 0.094, 2.78, -0.38, -0.05),
        ( 0.42, 0.095, 0.105, 2.72, -0.34,  0.05),
        ( 0.60, 0.110, 0.120, 2.64, -0.26, -0.07),
    ]
    for sx, r0, r1, ztop, zbot, bow in strand_specs:
        y_arch = 2.42 - abs(sx) * 0.26
        f.add(f.chain([
            (sx * 0.85, y_arch + 0.14, ztop),
            (sx + bow,  y_arch + 0.02, (ztop + zbot) * 0.50),
            (sx * 0.90, y_arch + 0.08, zbot),
        ], [r0, r0 * 0.84, r1], 0.06), 0.10)

    # Subtle cranial suture ridge + ghostly trapped face pressing out of the back-right cranium
    f.add(f.chain([
        (0.0, 1.65, 6.05), (0.04, 0.25, 6.55), (-0.04, -1.15, 5.95)
    ], [0.09, 0.10, 0.08], 0.08), 0.14)
    f.press_face((1.25, -0.95, 3.85), (0.75, -0.65, 0.15), 1.45, k=0.35, scream=1.2, roll=0.45, relief=0.78)

    f.noise(0.052, 3.0, seed=31).noise(0.022, 9.5, seed=32)

    def head_tint(p, n):
        base = _skin_tint(-1.0, 5.8)(p, n)
        fr = np.clip((p[:, 1] - 1.15) / 0.85, 0, 1)
        # Weeping dark necrotic tear/ichor trails streaming down from eye sockets & mouth corners
        tear_l = np.exp(-((p[:, 0] + 0.74) / 0.26) ** 2) * np.clip((3.7 - p[:, 2]) / 1.4, 0, 1) * np.clip((p[:, 2] + 0.2) / 2.2, 0, 1)
        tear_r = np.exp(-((p[:, 0] - 0.74) / 0.26) ** 2) * np.clip((3.7 - p[:, 2]) / 1.4, 0, 1) * np.clip((p[:, 2] + 0.2) / 2.2, 0, 1)
        tears = np.clip((tear_l + tear_r) * fr * 0.65, 0, 0.65)[:, None]
        base = base * (1.0 - tears) + np.array([0.11, 0.055, 0.050]) * tears
        # Sallow bone highlight across prominent forehead, brow ridge & stretched skin strands
        brow_hi = np.exp(-((p[:, 2] - 4.4) / 0.65) ** 2) * fr * np.clip(n[:, 1], 0, 1) * 0.18
        base = base + brow_hi[:, None] * np.array([0.85, 0.82, 0.72])
        return np.clip(base, 0, 1)

    f.to_object(
        'Giant_Head', 960, skin, col,
        loc=head_loc, uv_scale=0.22, uv_mode='box',
        tint=head_tint, ao_dist=0.34, ao_strength=1.22,
        cavity_boost=0.38, dark_strength=0.98,
    )

    # =========================================================================
    # 4. ARMS, PALMS, ARTICULATED 5-CLAW FINGERS & DOUBLE THUMBS
    # =========================================================================
    for s, tag in ((-1, 'L'), (1, 'R')):
        sh_z = 9.50 if s < 0 else 9.05  # subtle scoliotic shoulder drop on right
        el_z = sh_z - 2.30
        wr_z = el_z - 3.40
        kn_z = wr_z - 0.95

        # --- Upper Arm: gaunt double-jointed humerus with knotted tendons & trapped face ---
        e_end = (s * 0.20, 8.30, -2.30)
        f = Field((-2.3, -1.9, -4.6), (2.3, 10.2, 2.6), 0.095)
        # Deltoid cap overlapping shoulder cleanly
        f.add(f.ellipsoid((0.0, 0.0, 0.0), (1.38, 1.48, 1.42)))
        # Emaciated crooked shaft with grotesque mid-arm extra joint bulge
        f.add(f.chain([
            (0.0, 0.0, 0.0),
            (s * 0.32, 2.55, 0.28),
            (s * -0.18, 4.45, 0.08),
            (s * 0.34, 6.45, -1.25),
            e_end,
        ], [1.12, 0.62, 0.86, 0.54, 0.92], 0.38), 0.45)
        # Sharp protruding extra elbow knob & true olecranon elbow socket
        f.add(f.ellipsoid((s * -0.22, 4.45, 0.42), (0.76, 0.68, 0.78)), 0.30)
        f.add(f.ellipsoid((e_end[0], e_end[1] - 0.05, e_end[2] + 0.38), (0.96, 0.92, 0.86)), 0.35)
        # Ropy exposed muscle tendons pulling along the gaunt upper arm
        for q in range(4):
            a = q * 1.57 + 0.35
            f.add(f.chain([
                (math.cos(a) * 0.68, 0.85, math.sin(a) * 0.68),
                (math.cos(a) * 0.44 + s * 0.25, 3.2, math.sin(a) * 0.44 + 0.18),
                (math.cos(a) * 0.48 + s * 0.18, 6.8, math.sin(a) * 0.48 - 1.35),
            ], [0.15, 0.12, 0.11], 0.08), 0.12)
        f.press_face((s * 0.72, 2.45, 0.42), (s * 1.0, 0.12, 0.42), 1.15, k=0.25, scream=1.3, roll=1.15 * s, relief=0.82)
        f.noise(0.072, 2.6, seed=51 + s)
        f.to_object(
            f'Giant_Arm{tag}_Upper', 210, skin, col,
            loc=(s * 6.1, 0.90, sh_z), uv_scale=0.18, uv_mode='box',
            tint=_skin_tint(-3.8, 1.2), ao_dist=0.45, ao_strength=1.14,
            cavity_boost=0.32, dark_strength=0.92,
        )

        # --- Forearm: split dual radius/ulna bones, gaunt tendons, trapped face & hand ---
        f = Field((-1.9, -1.5, -5.2), (1.9, 11.2, 2.0), 0.088)
        # Elbow cap overlapping Upper Arm seamlessly
        f.add(f.ellipsoid((0.0, 0.0, 0.05), (0.98, 1.05, 0.98)))
        # Visible dual forearm bones (radius & ulna separated by a sunken interosseous furrow!)
        f.add(f.chain([
            (s * 0.22, 0.35, 0.05),
            (s * 0.42, 3.15, -0.45),
            (s * 0.36, 6.20, -1.75),
            (s * 0.26, 9.50, -3.40),
        ], [0.58, 0.38, 0.34, 0.42], 0.22), 0.34)
        f.add(f.chain([
            (s * -0.24, 0.35, -0.10),
            (s * -0.44, 3.25, -0.70),
            (s * -0.32, 6.35, -2.05),
            (s * -0.26, 9.50, -3.40),
        ], [0.54, 0.35, 0.31, 0.40], 0.22), 0.34)
        # Knobby wrist joint cap overlapping palm
        f.add(f.ellipsoid((0.0, 9.50, -3.40), (0.78, 0.85, 0.68)), 0.30)
        # Thin stretched withered fascia bridging the twin forearm bones (organic, never a machine slot!)
        f.add(f.capsule((0.0, 1.2, -0.25), (0.0, 8.4, -2.95), 0.34, 0.24), 0.22)
        f.cut(f.capsule((0.0, 2.4, 0.05), (0.0, 7.9, -2.55), 0.24, 0.18), 0.16)
        f.cut(f.capsule((0.0, 2.4, -0.65), (0.0, 7.9, -3.15), 0.24, 0.18), 0.16)
        # Trapped face pressing out of the stretched forearm
        f.press_face((s * -0.45, 4.95, -0.82), (s * -0.92, 0.18, 0.55), 1.10, k=0.22, scream=1.20, roll=-1.05 * s, relief=0.90)
        f.noise(0.062, 2.8, seed=61 + s)
        f.to_object(
            f'Giant_Arm{tag}_Fore', 200, skin, col,
            loc=(s * 6.3, 9.20, el_z), uv_scale=0.18, uv_mode='box',
            tint=_skin_tint(-4.2, 1.0, stain=0.40), ao_dist=0.40, ao_strength=1.16,
            cavity_boost=0.32, dark_strength=0.92,
        )

        # --- Skeletal Palm (pivoted at wrist) ---
        f = Field((-2.6, -1.2, -2.8), (2.6, 4.2, 1.6), 0.072)
        f.add(f.ellipsoid((0.0, 0.0, 0.0), (0.76, 0.85, 0.64)))
        # Gaunt arched metacarpal palm tapering toward the knuckle ridge
        f.add(f.ellipsoid((0.0, 1.55, -0.52), (1.42, 1.72, 0.52), rot_x=-0.28), 0.38)
        # 5 prominent bony metacarpal ridges + extensor tendons on the back of the hand
        for i in range(5):
            mx = (-1.15 + i * 0.575) * s
            f.add(f.capsule((mx * 0.45, 0.20, 0.08), (mx * 1.08, 2.85, -0.88), 0.19, 0.26), 0.16)
            # Swollen arthritic knuckle heads right at the finger pivot line (y=2.8, z=-0.95)
            f.add(f.ellipsoid((mx * 1.12, 2.82, -0.92), (0.34, 0.36, 0.34)), 0.14)
        # Hollow sunken bruised underside of the palm
        f.cut(f.ellipsoid((0.0, 1.65, -1.15), (1.05, 1.25, 0.48)), 0.22)
        f.mark_dark(f.ellipsoid((0.0, 1.65, -1.05), (0.95, 1.15, 0.40)))
        # Trapped miniature screaming face stretched across the back of the hand
        f.press_face((s * 0.05, 1.35, 0.06), (0.0, 0.25, 1.0), 1.18, k=0.22, scream=1.35, roll=0.25 * s, relief=0.72)
        f.noise(0.042, 3.6, seed=71 + s)
        f.to_object(
            f'Giant_Arm{tag}_Hand', 160, skin, col,
            loc=(s * 6.3, 18.70, wr_z), uv_scale=0.22, uv_mode='box',
            tint=_skin_tint(-2.2, 0.8, stain=0.58), ao_dist=0.32, ao_strength=1.18,
            cavity_boost=0.34, dark_strength=0.92,
        )

        # --- Articulated 5 Impossibly Long Crooked Spider-Claw Fingers (pivoted at knuckles!) ---
        f = Field((-4.2, -1.0, -5.8), (4.2, 7.2, 1.6), 0.078)
        # Knuckle hinge bar overlapping palm knuckles seamlessly
        f.add(f.capsule((-1.35, 0.0, 0.0), (1.35, 0.0, 0.0), 0.34, 0.34), 0.18)
        # 5 gnarled, asymmetrical, crooked multi-phalanx claws with stretched knuckle webbing
        finger_spec = [
            # (base_x, length, spread_x, crook_x, drop_z)
            (-1.25, 4.95, -2.55, -0.25, -2.95),
            (-0.62, 6.25, -1.35,  0.18, -3.55),
            ( 0.02, 6.85,  0.08, -0.22, -3.75),
            ( 0.65, 6.05,  1.45,  0.24, -3.40),
            ( 1.24, 4.55,  2.55, -0.18, -2.75),
        ]
        for fi, (bx, ln, sx_end, crook, dz) in enumerate(finger_spec):
            bx *= s
            sx_end *= s
            crook *= s
            p0 = (bx, 0.0, 0.0)
            p1 = (bx + (sx_end - bx) * 0.35 + crook * 0.5, ln * 0.36, 0.25)
            p2 = (bx + (sx_end - bx) * 0.72 - crook * 0.6, ln * 0.70, dz * 0.42)
            p3 = (sx_end + crook * 0.4, ln * 0.92, dz * 1.15)
            f.add(f.chain([p0, p1, p2, p3], [0.33, 0.23, 0.17, 0.065], 0.08), 0.14)
            # Swollen osteoarthritic finger joints
            f.add(f.ellipsoid(p1, (0.31, 0.33, 0.30)), 0.12)
            f.add(f.ellipsoid(p2, (0.24, 0.26, 0.23)), 0.10)
            # Stretched thin skin webbing between finger bases
            if fi < 4:
                nbx = finger_spec[fi + 1][0] * s
                f.add(f.capsule(((bx + nbx) * 0.5, 0.55, -0.05), ((bx + nbx) * 0.5, 1.05, 0.05), 0.18, 0.08), 0.16)
        f.noise(0.036, 4.2, seed=81 + s)

        def finger_tint(p, n):
            base = _skin_tint(-4.2, 0.8, stain=0.88)(p, n)
            # Blood-and-ichor caked talon tips
            tip = np.clip((p[:, 1] - 3.2) / 2.8, 0, 1)[:, None]
            return base * (1.0 - tip * 0.78) + np.array([0.09, 0.028, 0.022]) * (tip * 0.78)

        f.to_object(
            f'Giant_Arm{tag}_Fingers', 290, skin, col,
            loc=(s * 6.3, 21.50, kn_z), uv_scale=0.24, uv_mode='box',
            tint=finger_tint, ao_dist=0.26, ao_strength=1.20,
            cavity_boost=0.34, dark_strength=0.88,
        )

        # --- Articulated Double Thumbs (1 long opposable inward + 1 grotesque vestigial outer claw) ---
        f = Field((-4.2, -1.2, -3.8), (4.2, 4.2, 1.4), 0.078)
        # Main long inward opposable thumb
        t_in = [
            (0.0, 0.0, 0.0),
            (-s * 1.15, 1.15, -0.35),
            (-s * 2.15, 2.25, -1.35),
            (-s * 2.55, 2.95, -2.55),
        ]
        f.add(f.chain(t_in, [0.38, 0.28, 0.20, 0.07], 0.08), 0.16)
        f.add(f.ellipsoid(t_in[1], (0.34, 0.34, 0.32)), 0.12)
        f.add(f.ellipsoid(t_in[2], (0.25, 0.26, 0.24)), 0.10)
        # Grotesque seventh digit anchored cleanly into the outer heel of the palm
        t_out = [
            (s * 1.35, -0.25, -0.12),
            (s * 2.25, 0.45, -0.45),
            (s * 2.95, 1.15, -1.15),
            (s * 3.35, 1.75, -2.10),
        ]
        f.add(f.chain(t_out, [0.36, 0.26, 0.18, 0.065], 0.08), 0.16)
        f.noise(0.032, 4.4, seed=91 + s)
        f.to_object(
            f'Giant_Arm{tag}_Thumb', 110, skin, col,
            loc=(s * 5.25, 19.65, wr_z - 0.35), uv_scale=0.24, uv_mode='box',
            tint=_skin_tint(-2.8, 0.5, stain=0.85), ao_dist=0.25, ao_strength=1.16,
            cavity_boost=0.32,
        )

    # =========================================================================
    # 5. TRAILING VISCERA — Ruptured entrails, severed spinal cord tail,
    #    bone shards & a half-emerged skeletal absorbed arm dragging behind!
    # =========================================================================
    visc_loc = (0.0, -3.70, 0.35)
    f = Field((-4.4, -12.6, -3.2), (4.4, 2.2, 3.0), 0.125)
    # Torn core mass plugging cleanly into the ruptured waist cavity
    f.add(f.ellipsoid((0.0, -0.55, 0.10), (2.20, 1.85, 1.65)))
    rng = np.random.default_rng(9344)
    # Thick knotted intestinal loops & trailing wet entrail ropes
    for i in range(13):
        x = rng.uniform(-1.75, 1.75)
        ln = rng.uniform(4.5, 11.2)
        pts, rad = [], []
        for j in range(7):
            t = j / 6.0
            sway = math.sin(i * 2.3 + t * 5.8) * (0.45 + 0.65 * t)
            pts.append((
                x * (1.0 + t * 1.15) + sway,
                -0.4 - ln * t,
                0.55 * (1.0 - t) - 1.55 * min(1.0, t * 2.0) + math.cos(t * 7.0 + i) * 0.22 * t,
            ))
            rad.append(0.42 * (1.0 - t * 0.72) + 0.09 + 0.08 * math.sin(t * 14.0 + i))
        f.add(f.chain(pts, rad, 0.18), 0.28)
    # Dangling severed lower spine column with jagged vertebral processes
    for i in range(8):
        t = i / 7.0
        vx = math.sin(t * 3.8) * 0.45
        vy = -1.25 - i * 1.05
        vz = 0.25 - i * 0.28
        f.add(f.ellipsoid((vx, vy, vz), (0.36, 0.34, 0.36)), 0.14)
        f.add(f.capsule((vx, vy, vz), (vx + 0.08, vy - 0.15, vz + 0.55), 0.14, 0.06), 0.08)
    # A half-emerged absorbed human arm & splayed claw dragging helplessly out of the torn guts!
    drag_arm = [(-0.85, -1.6, -0.1), (-1.45, -4.1, -0.85), (-2.05, -6.4, -1.35)]
    f.add(f.chain(drag_arm, [0.34, 0.25, 0.20], 0.12), 0.22)
    hx, hy, hz = drag_arm[-1]
    for q in range(5):
        ang = -0.75 + q * 0.36
        f.add(f.capsule(
            (hx, hy, hz),
            (hx + math.sin(ang) * 0.95 - 0.2, hy - math.cos(ang) * 1.15, hz - 0.18),
            0.10, 0.045,
        ), 0.08)
    f.noise(0.11, 2.8, seed=21)

    def visc_tint(p, n):
        # Pale-bruised sinew/bone shards mixed into slick dark necrotic entrails
        spine_hi = np.exp(-((p[:, 0]) / 0.55) ** 2) * np.clip(n[:, 2], 0, 1) * 0.55
        drag_hi = np.exp(-(((p[:, 0] + 1.8) / 0.85) ** 2 + ((p[:, 1] + 5.8) / 2.2) ** 2)) * 0.45
        pale = np.clip(spine_hi + drag_hi, 0, 0.72)[:, None]
        dark = np.array([0.55, 0.42, 0.38], dtype=np.float32)
        bone = np.array([0.92, 0.84, 0.72], dtype=np.float32)
        return dark * (1.0 - pale) + bone * pale

    f.to_object(
        'Giant_Viscera', 360, visc, col,
        loc=visc_loc, uv_scale=0.26, uv_mode='box',
        tint=visc_tint, ao_dist=0.42, ao_strength=1.16, cavity_boost=0.30,
    )


def build_flesh_throat(mats, col):
    """
    One 4 m ring of the inside of an Unclean, axis along Y, tileable. The absorbed line the walls.
    Their eyes are closed. Their mouths are not.
    """
    f = Field((-2.3, -2.25, -2.2), (2.3, 2.25, 2.2), 0.055)
    ang = np.arctan2(f.Z, f.X)
    per = np.pi / 2.0  # one full wave over the 4 m tile
    rad = np.sqrt(f.X ** 2 + (f.Z * 1.06) ** 2)
    f.d = (1.50 + 0.15 * np.sin(ang * 3 + np.sin(f.Y * per) * 0.8) + 0.13 * np.cos(f.Y * per * 2)
           + 0.05 * np.sin(ang * 9 + f.Y * per * 2)) - rad
    rng = np.random.default_rng(808)
    for i in range(9):
        a = i * 0.70 + 0.4
        y = -1.45 + (i * 1.27) % 2.9
        f.press_face((math.cos(a) * 1.52, y, math.sin(a) * 1.42), (-math.cos(a), rng.uniform(-0.45, 0.1), -math.sin(a)),
                     rng.uniform(0.46, 0.60), scream=rng.uniform(0.5, 1.3), roll=rng.uniform(-0.9, 0.9))
    for i in range(6):
        a = i * 1.08 + 0.15
        y = -1.3 + (i * 1.71) % 2.6
        b = np.array([math.cos(a) * 1.55, y, math.sin(a) * 1.45])
        t = b * np.array([0.60, 1, 0.60]) + np.array([0, rng.uniform(-0.5, -0.2), 0.08])
        m = (b + t) / 2 + rng.normal(size=3) * 0.12
        f.add(f.chain([tuple(b), tuple(m), tuple(t)], [0.11, 0.072, 0.058], 0.05), 0.12)
        dirv = (t - m) / np.linalg.norm(t - m)
        for q in range(5):
            side = np.cross(dirv, [0, 0, 1.0]) * (q - 2) * 0.034
            f.add(f.capsule(tuple(t + side), tuple(t + side * 1.9 + dirv * (0.19 - abs(q - 2) * 0.02)), 0.024, 0.018), 0.02)
    f.noise(0.030, 7.0, seed=91)
    f.d = np.maximum(f.d, np.maximum(np.abs(f.Y) - 2.0, rad - 2.05))

    def tint(p, n):
        z = np.clip((p[:, 2] + 1.6) / 3.0, 0, 1)
        return np.stack([0.95 - 0.25 * (1 - z), 0.62 - 0.30 * (1 - z), 0.48 - 0.28 * (1 - z)], 1)

    obj = f.to_object('Throat_Ring', 6200, mats['skin'], col, uv_scale=0.55, tint=tint, ao_dist=0.22)
    # Keep only the inner surface
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    kill = []
    for fc in bm.faces:
        c = fc.calc_center_median()
        if c.x ** 2 + (c.z * 1.06) ** 2 > 1.96 ** 2 or abs(c.y) > 1.985:
            kill.append(fc)
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(obj.data)
    bm.free()


def main():
    for d in (ASSETS_DIR, PUBLIC_MODELS_DIR, BLEND_DIR):
        os.makedirs(d, exist_ok=True)
    reset_scene()
    mats = {
        'skin': make_ps1_material('Horror_UncleanSkin', tex_tallow_skin(), roughness=0.94, use_vcol=True),
        'viscera': make_ps1_material('Horror_Viscera', tex_dark_viscera(), roughness=0.58, metallic=0.0, use_vcol=True),
        'watcher': make_ps1_material('Horror_Watcher', np.ones((8, 8, 4), np.float32), roughness=0.9, use_vcol=True),
    }

    def finish(col, fname):
        for folder in (ASSETS_DIR, PUBLIC_MODELS_DIR):
            export_collection_glb(col, os.path.join(folder, fname))
        # Free the plain part names so the next creature can use them
        for o in col.objects:
            o.name = f'{col.name}__{o.name}'

    giant_only = '--giant-only' in sys.argv
    if not giant_only:
        for kind, fname in (('man', 'watcher_horror.glb'), ('woman', 'watcher_woman.glb'), ('child', 'watcher_child.glb')):
            c = make_collection(f'Watcher_{kind}')
            build_watcher(c, mats['watcher'], kind)
            finish(c, fname)
    c = make_collection('Unclean_Giant_Unified')
    build_giant(mats, c)
    finish(c, 'unclean_giant.glb')
    if not giant_only:
        c = make_collection('Flesh_Throat')
        build_flesh_throat(mats, c)
        finish(c, 'flesh_throat.glb')
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, 'horrors_master.blend'))
    print('[build_horrors] done')


if __name__ == '__main__':
    main()
