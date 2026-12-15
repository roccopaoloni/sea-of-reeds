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

def tex_tallow_skin(w=128, h=128, seed=9311):
    """Drowned tallow: grey-yellow skin, thin enough to see veins and old bruising through."""
    n1 = _hash_noise(w, h, seed, 16) * 0.5 + _hash_noise(w, h, seed + 1, 4) * 0.3 + _hash_noise(w, h, seed + 2, 1) * 0.2
    bruise = np.clip((_hash_noise(w, h, seed + 17, 24) - 0.52) * 3.2, 0, 1)
    vein = np.abs(_hash_noise(w, h, seed + 31, 12) - 0.5) + 0.35 * np.abs(_hash_noise(w, h, seed + 32, 5) - 0.5)
    vein = np.clip(1.0 - vein * 13.0, 0, 1)
    pore = (_hash_noise(w, h, seed + 40, 1) > 0.94).astype(np.float32)
    base = np.stack([0.60 + (n1 - 0.5) * 0.34, 0.55 + (n1 - 0.5) * 0.34, 0.44 + (n1 - 0.5) * 0.30], -1)
    base = base * (1 - bruise[..., None] * np.array([0.34, 0.50, 0.34]))
    base = base * (1 - vein[..., None] * np.array([0.42, 0.30, 0.16]))
    base = base * (1 - pore[..., None] * 0.22)
    return np.dstack([np.clip(base, 0.02, 1), np.ones((h, w))]).astype(np.float32)


def tex_dark_viscera(w=64, h=64, seed=9322):
    """Brown-black gel the Unclean leave on everything."""
    n = _hash_noise(w, h, seed, 8) * 0.6 + _hash_noise(w, h, seed + 1, 2) * 0.4
    hi = np.clip((n - 0.62) * 5, 0, 1)
    rgb = np.stack([0.13 + hi * 0.26, 0.065 + hi * 0.13, 0.035 + hi * 0.05], -1)
    return np.dstack([rgb, np.ones((h, w))]).astype(np.float32)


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

def _skin_tint(lo, hi, stain=0.0):
    def fn(p, n):
        t = np.clip((p[:, 2] - lo) / max(hi - lo, 1e-3), 0, 1)
        warm = np.stack([0.86 + 0.14 * t, 0.72 + 0.24 * t, 0.60 + 0.28 * t], 1)
        if stain > 0:
            wet = np.clip(1.0 - t * 2.4, 0, 1)[:, None] * stain
            warm = warm * (1 - wet) + np.array([0.16, 0.07, 0.04]) * wet
        return warm
    return fn


def build_giant(mats, col):
    skin, visc = mats['skin'], mats['viscera']

    # --- Torso: a starved ribcage dragging what is left of itself ---
    f = Field((-9.4, -9.0, -2.6), (9.4, 7.2, 15.2), 0.155)
    f.add(f.ellipsoid((0, 0.0, 8.4), (4.7, 3.1, 4.4), rot_x=0.25))
    f.add(f.ellipsoid((0, -2.2, 4.2), (3.1, 2.3, 3.8), rot_x=0.42), 1.5)
    f.add(f.ellipsoid((0, -4.4, 1.0), (2.2, 1.9, 2.4), rot_x=0.6), 1.2)
    # Uneven shoulder girdle, blades like something folded wrong
    f.add(f.capsule((-5.9, 0.9, 9.5), (5.9, 0.9, 9.1), 1.15, 1.15), 1.5)
    for s in (-1, 1):
        f.add(f.ellipsoid((s * 2.9, -2.3, 10.2), (1.9, 0.62, 2.7), rot_x=0.30, rot_z=s * 0.25, rot_y=s * 0.25), 0.55)
        f.add(f.capsule((s * 0.9, 2.0, 10.8), (s * 5.6, 1.5, 10.3), 0.34), 0.38)
    # Ribs stand proud so the skin sinks between them
    for i in range(8):
        z = 4.1 + i * 0.92
        w = 4.75 - abs(i - 4.6) * 0.34
        for s in (-1, 1):
            f.add(f.chain([(s * 0.55, 2.75 - (7 - i) * 0.16, z - 0.55), (s * w * 0.62, 2.35 - (7 - i) * 0.17, z - 0.35),
                           (s * w, 0.2 - (7 - i) * 0.22, z + 0.35), (s * w * 0.72, -2.5 - (7 - i) * 0.2, z + 1.0)],
                          [0.20, 0.24, 0.25, 0.20], 0.2), 0.34)
    f.cut(f.ellipsoid((0, 3.5, 6.7), (0.95, 1.2, 3.0)), 0.9)
    f.cut(f.ellipsoid((0, 1.5, 2.3), (2.3, 2.1, 2.0)), 1.1)
    # Spine, pushed out until it nearly splits the skin
    for i in range(15):
        t = i / 14
        y = -5.4 + 3.4 * t + math.sin(t * 2.6) * -1.3
        f.add(f.ellipsoid((math.sin(i * 1.9) * 0.16, y - 0.55, -0.6 + 12.6 * t), (0.52, 0.85, 0.40), rot_x=-0.5), 0.32)
    f.add(f.chain([(0, -0.2, 11.0), (0, 1.4, 12.2), (0, 2.5, 12.9)], [1.9, 1.35, 1.2], 0.7), 0.9)
    # What it ate
    for c, n, sz, sc, roll in [
        ((-2.3, 3.0, 8.6), (-0.35, 1, 0.12), 2.3, 1.0, 0.25), ((2.0, 3.1, 9.3), (0.3, 1, 0.2), 2.1, 0.7, -0.4),
        ((2.9, 2.1, 6.3), (0.65, 1, -0.1), 2.2, 1.15, 0.5), ((-3.4, 1.4, 5.6), (-0.9, 0.85, -0.1), 2.0, 1.0, -0.6),
        ((-4.9, -0.8, 8.1), (-1, 0.1, 0.1), 2.1, 0.8, 0.2), ((4.9, -0.9, 7.4), (1, 0.05, 0.0), 2.1, 1.2, 0.9),
        ((0.2, 0.3, 3.6), (0.1, 1, -0.2), 1.8, 1.1, 2.6), ((-1.9, -3.9, 6.8), (-0.5, -1, 0.2), 2.0, 0.9, 0.1),
        ((2.1, -3.8, 5.0), (0.6, -1, 0.1), 1.9, 1.1, -0.8),
    ]:
        f.press_face(c, n, sz, k=0.10 * sz, scream=sc, roll=roll)
    # Hands pushing outward from inside the belly and flanks
    for cx, cy, cz, dx, dy in ((-1.7, 0.6, 4.5, -0.25, 1.0), (1.4, 0.5, 4.9, 0.2, 1.0),
                               (3.9, -0.6, 4.9, 1.0, 0.3), (-4.0, 0.6, 7.0, -1.0, 0.5)):
        for q in range(5):
            a = -0.7 + q * 0.35
            f.add(f.capsule((cx, cy, cz), (cx + dx * 0.95 + math.sin(a) * 0.75 * abs(dy),
                                          cy + dy * 1.05 - math.sin(a) * 0.6 * abs(dx),
                                          cz + math.cos(a) * 0.95), 0.24, 0.11), 0.16)
    f.noise(0.14, 1.3, seed=11).noise(0.05, 4.2, seed=12)
    f.to_object('Giant_Torso', 7000, skin, col, uv_scale=0.15, tint=_skin_tint(-1.5, 7.5, 0.85), ao_dist=0.8)

    # --- Trailing viscera ---
    f = Field((-4.2, -15.5, -2.8), (4.2, -2.2, 3.4), 0.145)
    f.add(f.ellipsoid((0, -4.8, 0.6), (2.1, 1.9, 1.7)))
    rng = np.random.default_rng(44)
    for i in range(11):
        x = rng.uniform(-1.5, 1.5)
        ln = rng.uniform(4.0, 10.0)
        pts, rad = [], []
        for j in range(6):
            t = j / 5
            pts.append((x * (1 + t * 1.4) + math.sin(i * 2.1 + t * 5) * 0.5 * t, -4.6 - ln * t,
                        0.9 * (1 - t) - 1.35 * min(1, t * 2.2)))
            rad.append(0.50 * (1 - t) + 0.12)
        f.add(f.chain(pts, rad, 0.2), 0.35)
    for i in range(6):
        f.add(f.ellipsoid((0.12 * math.sin(i), -5.6 - i * 0.95, 0.5 - i * 0.28), (0.42, 0.40, 0.42)), 0.2)
    f.noise(0.12, 2.6, seed=21)
    f.to_object('Giant_Viscera', 1300, visc, col, uv_scale=0.3, ao_dist=0.5)

    # --- Head: one long scream under sealed skin. Pivot at the base of the neck ---
    f = Field((-3.2, -3.6, -1.8), (3.2, 5.2, 8.0), 0.085)
    f.add(f.chain([(0, -0.2, -0.9), (0, 0.25, 0.8), (0, 0.55, 2.0)], [1.35, 0.95, 0.92], 0.5))
    for s in (-1, 1):
        f.add(f.capsule((s * 1.1, 0.2, -1.0), (s * 0.62, 0.95, 2.3), 0.24, 0.17), 0.28)
    f.add(f.ellipsoid((0, 0.55, 4.8), (1.72, 2.05, 2.35), rot_x=-0.18), 0.55)
    f.add(f.ellipsoid((0, 1.75, 2.75), (1.12, 1.15, 1.95), rot_x=-0.10), 0.70)
    f.add(f.ellipsoid((0, 2.35, 5.15), (1.35, 0.50, 0.40)), 0.45)
    for s in (-1, 1):
        f.cut(f.ellipsoid((s * 0.72, 2.75, 4.45), (0.60, 0.85, 0.56)), 0.42)
        f.add(f.ellipsoid((s * 1.12, 1.95, 3.65), (0.42, 0.52, 0.36)), 0.35)
        f.cut(f.ellipsoid((s * 1.45, 1.6, 2.6), (0.46, 0.8, 1.15)), 0.45)
    # The mouth: a stretched hollow with skin drawn taut across it in strings
    f.cut(f.ellipsoid((0, 3.35, 2.35), (0.66, 1.25, 1.45)), 0.36)
    for i in range(7):
        x = -0.54 + i * 0.18
        f.add(f.capsule((x * 0.8, 2.72 - abs(x) * 0.3, 3.75), (x + 0.05 * math.sin(i * 3), 2.50 - abs(x) * 0.3, 1.0), 0.052, 0.07), 0.12)
    f.noise(0.085, 2.6, seed=31).noise(0.035, 8.5, seed=32)

    def head_tint(p, n):
        base = _skin_tint(-1, 4)(p, n)
        fr = np.clip((p[:, 1] - 1.2) / 0.7, 0, 1)
        mouth = np.exp(-((p[:, 0] / 0.62) ** 2 + ((p[:, 2] - 2.35) / 1.45) ** 2)) * fr
        eyes = sum(np.exp(-(((p[:, 0] - s * 0.72) / 0.5) ** 2 + ((p[:, 2] - 4.45) / 0.48) ** 2)) for s in (-1, 1)) * fr
        k = np.clip(mouth * 0.9 + eyes * 0.75, 0, 0.92)[:, None]
        return base * (1 - k) + np.array([0.10, 0.045, 0.035]) * k

    f.to_object('Giant_Head', 2400, skin, col, loc=(0.0, 2.55, 12.7), uv_scale=0.26, tint=head_tint, ao_dist=0.45)

    # --- Arms: elastic, an extra joint in each segment, with people along them ---
    for s, tag in ((-1, 'L'), (1, 'R')):
        e = (s * 0.15, 8.2, -2.1)
        f = Field((-2.3, -1.9, -4.6), (2.3, 10.2, 2.6), 0.105)
        f.add(f.ellipsoid((0, 0, 0), (1.35, 1.5, 1.35)))
        f.add(f.chain([(0, 0, 0), (s * 0.35, 2.6, 0.35), (s * -0.1, 4.3, 0.1), (s * 0.3, 6.4, -1.2), e],
                      [1.10, 0.66, 0.84, 0.58, 0.86], 0.4), 0.5)
        f.add(f.ellipsoid((s * -0.1, 4.3, 0.35), (0.80, 0.72, 0.80)), 0.35)
        f.add(f.ellipsoid((e[0], e[1] - 0.1, e[2] + 0.45), (0.95, 0.85, 0.75)), 0.35)
        for q in range(3):
            a = q * 2.1 + 0.5
            f.add(f.chain([(math.cos(a) * 0.7, 0.8, math.sin(a) * 0.7),
                           (math.cos(a) * 0.48 + s * 0.3, 3.0, math.sin(a) * 0.48 + 0.25),
                           (math.cos(a) * 0.5, 6.0, math.sin(a) * 0.5 - 0.9)], [0.16, 0.14, 0.12]), 0.14)
        f.press_face((s * 0.75, 2.3, 0.5), (s * 1.0, 0.1, 0.45), 1.05, scream=1.1, roll=1.2)
        f.noise(0.08, 2.4, seed=51 + s)
        f.to_object(f'Giant_Arm{tag}_Upper', 900, skin, col, loc=(s * 6.2, 0.9, 9.2), uv_scale=0.2,
                    tint=_skin_tint(-4, 1), ao_dist=0.5)

        f = Field((-1.7, -1.4, -5.0), (1.7, 11.0, 2.0), 0.098)
        f.add(f.ellipsoid((0, 0, 0.1), (0.95, 1.0, 0.95)))
        f.add(f.chain([(0, 0, 0), (s * -0.3, 3.1, -0.5), (s * 0.2, 5.4, -1.2), (s * -0.1, 7.6, -2.5), (0.0, 9.4, -3.2)],
                      [0.86, 0.56, 0.72, 0.46, 0.60], 0.35), 0.4)
        for q in range(2):
            a = q * 3.1 + 1.1
            f.add(f.chain([(math.cos(a) * 0.55, 0.5, math.sin(a) * 0.55),
                           (math.cos(a) * 0.42, 4.0, math.sin(a) * 0.42 - 0.8),
                           (math.cos(a) * 0.38, 8.6, math.sin(a) * 0.38 - 2.9)], [0.14, 0.12, 0.10]), 0.12)
        f.press_face((s * -0.45, 4.9, -0.75), (s * -0.9, 0.2, 0.6), 0.92, scream=0.8, roll=-1.1)
        f.noise(0.07, 2.6, seed=61 + s)
        f.to_object(f'Giant_Arm{tag}_Fore', 820, skin, col, loc=(s * 6.2, 9.1, 7.1), uv_scale=0.2,
                    tint=_skin_tint(-4, 1), ao_dist=0.45)

        # Hand: seven fingers
        f = Field((-4.0, -1.4, -5.4), (4.0, 8.8, 1.8), 0.098)
        f.add(f.ellipsoid((0, 1.0, -0.35), (1.35, 1.75, 0.66)))
        f.add(f.ellipsoid((0, 0, 0), (0.78, 0.9, 0.72)), 0.4)
        spec = [(-1.45, 3.2, -2.3), (-0.95, 5.2, -3.0), (-0.40, 6.3, -3.2), (0.18, 6.6, -3.2), (0.72, 5.9, -3.1),
                (1.20, 4.6, -2.7), (1.7, 2.4, -2.0)]
        for i, (bx, ln, dz) in enumerate(spec):
            bx = bx * s
            thumb = i in (0, 6)
            spread = bx * (1.75 if thumb else 1.45)
            p = [(bx * 0.75, 0.5 if thumb else 1.6, -0.35), (bx + spread * 0.18, 1.6 + ln * 0.36, 0.15),
                 (spread, 1.6 + ln * 0.70, dz * 0.42), (spread * 1.05, 1.6 + ln * 0.86, dz * 1.15)]
            f.add(f.chain(p, [0.42, 0.33, 0.26, 0.12], 0.12), 0.22)
            for j in (1, 2):
                f.add(f.ellipsoid(p[j], (0.40 - j * 0.03, 0.38, 0.38 - j * 0.03)), 0.16)
        f.press_face((s * 0.1, 1.2, 0.22), (0, 0.15, 1.0), 1.15, scream=1.2, roll=0.3 * s)
        f.noise(0.05, 3.4, seed=71 + s)
        f.to_object(f'Giant_Arm{tag}_Hand', 1200, skin, col, loc=(s * 6.2, 18.5, 3.9), uv_scale=0.24,
                    tint=_skin_tint(-4, 0.6, 0.5), ao_dist=0.4)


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
        'skin': make_ps1_material('Horror_UncleanSkin', tex_tallow_skin(), roughness=0.62, use_vcol=True),
        'viscera': make_ps1_material('Horror_Viscera', tex_dark_viscera(), roughness=0.18, metallic=0.05, use_vcol=True),
        'watcher': make_ps1_material('Horror_Watcher', np.ones((8, 8, 4), np.float32), roughness=0.9, use_vcol=True),
    }

    def finish(col, fname):
        for folder in (ASSETS_DIR, PUBLIC_MODELS_DIR):
            export_collection_glb(col, os.path.join(folder, fname))
        # Free the plain part names so the next creature can use them
        for o in col.objects:
            o.name = f'{col.name}__{o.name}'

    for kind, fname in (('man', 'watcher_horror.glb'), ('woman', 'watcher_woman.glb'), ('child', 'watcher_child.glb')):
        c = make_collection(f'Watcher_{kind}')
        build_watcher(c, mats['watcher'], kind)
        finish(c, fname)
    c = make_collection('Unclean_Giant_Unified')
    build_giant(mats, c)
    finish(c, 'unclean_giant.glb')
    c = make_collection('Flesh_Throat')
    build_flesh_throat(mats, c)
    finish(c, 'flesh_throat.glb')

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, 'horrors_master.blend'))
    print('[build_horrors] done')


if __name__ == '__main__':
    main()
