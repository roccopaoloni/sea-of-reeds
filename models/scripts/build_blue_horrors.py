"""
Sea of Reeds (SCP-093): Blue Test Dedicated Horror Sculpts
==========================================================
Builds two high-detail Blender SDF horror assets for Blue Test's underground bunker:
  1. blue_sludge_horror.glb — Room L-3 (Melted Unclean Sludge Room):
     - Sludge_BackMass   : Towering wet amber-brown sludge cascade slumping down the back wall
                           with 3 half-dissolved agonized human faces, bowed ribs & 2 drowning
                           hands straining out of the viscous surface
     - Sludge_FloorMound : Bloated central drain mound with a drowned upturned face & reaching
                           hand breaking through the thick floor muck
  2. blue_r2_arm.glb        — Room R-2 (Door R-2 Horror):
     - R2_Arm            : High-detail anatomical emaciated pale-bruised human forearm, corded
                           tendons, bony knuckles & 5 long gnarled fingers smeared with dark tar

Coordinate Convention:
  Blender (bx, by, bz) -> Three.js (bx, bz, -by).
"""
import math
import os
import shutil
import sys

import bpy
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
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


def tex_sludge_melted(w=256, h=256, seed=9701):
    """Sickly viscous amber-brown dissolved organic sludge marbled with dark clots & pale tallow streaks."""
    n1 = (
        _periodic_noise(w, h, seed, 4) * 0.44
        + _periodic_noise(w, h, seed + 1, 11) * 0.30
        + _periodic_noise(w, h, seed + 2, 26) * 0.18
        + _periodic_noise(w, h, seed + 3, 60) * 0.08
    )
    swirl = _periodic_noise(w, h, seed + 9, 6) * 0.62 + _periodic_noise(w, h, seed + 10, 18) * 0.38
    clot = np.clip((0.46 - _periodic_noise(w, h, seed + 16, 9)) * 2.6, 0, 1)
    tallow = np.clip((_periodic_noise(w, h, seed + 22, 7) - 0.62) * 2.9, 0, 1)

    r = 0.24 + swirl * 0.19 + (n1 - 0.5) * 0.14 - clot * 0.12 + tallow * 0.16
    g = 0.13 + swirl * 0.11 + (n1 - 0.5) * 0.09 - clot * 0.07 + tallow * 0.12
    b = 0.055 + swirl * 0.05 + (n1 - 0.5) * 0.04 - clot * 0.03 + tallow * 0.08
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.010, 1.0), np.ones((h, w))]).astype(np.float32)


def tex_r2_cadaver_arm(w=256, h=256, seed=9751):
    """Drowned pale-grey cadaver skin with dark purple bruising, knotted veins & dark grime on fingers."""
    n1 = (
        _periodic_noise(w, h, seed, 5) * 0.45
        + _periodic_noise(w, h, seed + 1, 14) * 0.35
        + _periodic_noise(w, h, seed + 2, 34) * 0.20
    )
    v1 = np.abs(_periodic_noise(w, h, seed + 7, 10) - 0.5)
    veins = np.clip(1.0 - v1 * 20.0, 0, 1) ** 1.6
    bruise = np.clip((_periodic_noise(w, h, seed + 13, 6) - 0.50) * 2.4, 0, 1)

    r = 0.54 + (n1 - 0.5) * 0.14 - bruise * 0.16 - veins * 0.20
    g = 0.50 + (n1 - 0.5) * 0.14 - bruise * 0.18 - veins * 0.19
    b = 0.47 + (n1 - 0.5) * 0.13 - bruise * 0.10 - veins * 0.12
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.015, 1.0), np.ones((h, w))]).astype(np.float32)


def build_sludge_horror():
    reset_scene()
    col = make_collection("BlueSludgeHorror")
    sludge_mat = make_ps1_material("BS_Sludge", tex_sludge_melted(), roughness=0.72, metallic=0.02, use_vcol=True)

    # -----------------------------------------------------------------------
    # 1. Sludge_BackMass — Back wall cascade (Blender wall = X=0, protrudes +X, Z=0..2.9, Y=-1.6..1.6)
    #    In Three.js: wall = X=0, protrudes +X, Y=0..2.9, Z=-1.6..1.6 (perfect for Room L-3 back wall x=-5.88!)
    # -----------------------------------------------------------------------
    fw = Field((-0.08, -1.65, -0.04), (0.86, 1.65, 2.86), 0.024)

    # Heavy bulbous sagging wall-slump lobes & swollen organic blisters clinging to the concrete back wall
    lobes = [
        ((0.12, 0.0, 1.48), (0.34, 0.72, 0.92)),
        ((0.16, -0.82, 1.15), (0.32, 0.68, 0.98)),
        ((0.16, 0.84, 1.22), (0.32, 0.66, 0.96)),
        ((0.26, -0.22, 0.42), (0.46, 0.82, 0.52)),
        ((0.24, 0.68, 0.36), (0.44, 0.74, 0.48)),
        ((0.22, -1.12, 0.34), (0.38, 0.52, 0.42)),
        ((0.10, -0.45, 2.38), (0.28, 0.64, 0.46)),
        ((0.10, 0.48, 2.42), (0.28, 0.64, 0.46)),
    ]
    for c, r in lobes:
        fw.add(fw.ellipsoid(c, r), 0.18)

    # Thick dripping vertical sludge columns pouring from ceiling down into slumped floor mounds
    for cy, rad_top, rad_bot in [(-1.20, 0.14, 0.24), (-0.52, 0.16, 0.28), (0.14, 0.18, 0.30), (0.78, 0.15, 0.26), (1.28, 0.13, 0.22)]:
        fw.add(fw.chain([(0.16, cy, 2.75), (0.24, cy + 0.06, 1.55), (0.36, cy - 0.04, 0.20)],
                        [rad_top, (rad_top + rad_bot) * 0.52, rad_bot], 0.12), 0.14)

    # Exposed bowed skeletal ribcage emerging out of the center-left swollen sludge mass!
    for ri in range(4):
        rz = 1.12 + ri * 0.11
        for s in (-1, 1):
            fw.add(fw.chain(
                [(0.48, -0.18, rz + 0.02), (0.42, -0.18 + s * 0.22, rz), (0.28, -0.18 + s * 0.36, rz - 0.04)],
                [0.026, 0.028, 0.024], 0.025
            ), 0.045)

    # THREE HALF-DISSOLVED AGONIZED HUMAN FACES straining through the thick brown wall sludge!
    # Face 1: Central upper screaming face leaning outward (+X) at eye height (Z ~ 1.72)
    fw.press_face((0.46, 0.08, 1.72), (0.94, 0.20, 0.14), 0.32, scream=1.0, roll=0.22, relief=1.22)
    # Face 2: Tilted gasping face drowning on the left lobe (Y ~ -0.84, Z ~ 1.38)
    fw.press_face((0.44, -0.84, 1.38), (0.92, -0.28, 0.18), 0.29, scream=0.95, roll=-0.52, relief=1.18)
    # Face 3: Upside-down slack-jawed face sliding down the right side (Y ~ 0.86, Z ~ 1.05)
    fw.press_face((0.44, 0.86, 1.05), (0.92, 0.24, -0.20), 0.28, scream=0.92, roll=2.68, relief=1.15)

    # TWO DESPERATE MELTED HANDS pushing & clawing forward out of the sludge wall!
    fw.press_hand((0.48, -0.46, 1.78), (0.96, -0.18, 0.16), 0.28, roll=-0.28, splay=1.16)
    fw.press_hand((0.52, 0.48, 1.48), (0.96, 0.22, 0.12), 0.26, roll=0.38, splay=1.12)

    # Clip flush against back wall (X < 0) and floor (Z < 0)
    fw.cut(fw.box((-0.50, 0.0, 1.4), (0.50, 4.0, 3.6)), 0.02)
    fw.cut(fw.box((0.40, 0.0, -0.50), (1.8, 4.0, 0.50)), 0.02)
    fw.noise(0.015, 11.0, seed=701)

    def wall_tint(co, no):
        # Deep dark pitch-brown in wall recesses; slightly paler sickly tallow-ochre on protruding faces & hands!
        out = np.clip((co[:, 0] - 0.16) / 0.44, 0.0, 1.0) ** 0.82
        deep = np.array([0.34, 0.19, 0.09], dtype=np.float32)
        pale = np.array([0.96, 0.78, 0.58], dtype=np.float32)
        return deep[None, :] * (1.0 - out[:, None]) + pale[None, :] * out[:, None]

    fw.to_object("Sludge_BackMass", 3500, sludge_mat, col, loc=(0.0, 0.0, 0.0), uv_scale=1.2,
                 tint=wall_tint, ao_strength=0.94, cavity_boost=0.56, dark_strength=0.98, smooth=False)

    # -----------------------------------------------------------------------
    # 2. Sludge_FloorMound — Bloated floor sludge swell with upturned drowned face & reaching hand!
    # -----------------------------------------------------------------------
    ff = Field((-1.05, -1.05, -0.04), (1.05, 1.05, 0.62), 0.017)
    ff.add(ff.ellipsoid((0.0, 0.0, 0.08), (0.86, 0.82, 0.22)))
    ff.add(ff.ellipsoid((-0.24, 0.20, 0.18), (0.44, 0.40, 0.24)), 0.14)
    ff.add(ff.ellipsoid((0.30, -0.22, 0.14), (0.46, 0.38, 0.18)), 0.14)
    # Upturned drowning screaming face breaking the thick surface looking straight UP at the player!
    ff.press_face((-0.20, 0.16, 0.34), (0.28, -0.14, 0.94), 0.28, scream=1.0, roll=0.45, relief=1.20)
    # Clutching fingers reaching upward out of the muck beside the face
    ff.press_hand((0.32, -0.14, 0.28), (0.22, 0.18, 0.96), 0.24, roll=-0.42, splay=1.18)
    ff.cut(ff.box((0, 0, -0.45), (2.6, 2.6, 0.45)), 0.015)
    ff.noise(0.011, 14.0, seed=702)

    def floor_tint(co, no):
        up = np.clip((co[:, 2] - 0.10) / 0.34, 0.0, 1.0) ** 0.78
        deep = np.array([0.28, 0.15, 0.07], dtype=np.float32)
        pale = np.array([0.92, 0.74, 0.56], dtype=np.float32)
        return deep[None, :] * (1.0 - up[:, None]) + pale[None, :] * up[:, None]

    ff.to_object("Sludge_FloorMound", 1850, sludge_mat, col, loc=(0.0, 0.0, 0.0), uv_scale=1.6,
                 tint=floor_tint, ao_strength=0.94, cavity_boost=0.56, dark_strength=0.98, smooth=False)

    out_assets = os.path.join(ASSETS_DIR, "blue_sludge_horror.glb")
    out_public = os.path.join(PUBLIC_MODELS_DIR, "blue_sludge_horror.glb")
    export_collection_glb(col, out_assets)
    shutil.copy2(out_assets, out_public)
    print(f"[EXPORTED] {out_public}")


def build_r2_arm():
    reset_scene()
    col = make_collection("BlueR2Arm")
    skin_mat = make_ps1_material("R2_CadaverSkin", tex_r2_cadaver_arm(), roughness=0.78, metallic=0.02, use_vcol=True)

    # -----------------------------------------------------------------------
    # R2_Arm — High-detail emaciated reaching human forearm & 5-fingered gnarled clawing hand!
    #   Origin = torn sleeve/elbow at (0,0,0); arm reaches forward along -X (toward doorway in Room R-2!)
    #   In Three.js (tx=bx, ty=bz, tz=-by): reaches along -X (right out of Room R-2 across the threshold!)
    # -----------------------------------------------------------------------
    fa = Field((-0.86, -0.22, -0.06), (0.16, 0.22, 0.24), 0.0056)

    # Gaunt emaciated forearm with sculpted ulna/radius bone ridge & narrow wrist
    fa.add(fa.chain(
        [(0.10, 0.0, 0.070), (-0.10, 0.005, 0.064), (-0.30, 0.0, 0.052), (-0.44, 0.0, 0.044)],
        [0.062, 0.050, 0.038, 0.032], 0.018
    ))
    # Protruding wrist bone knob & dorsal tendons across back of hand
    fa.add(fa.ellipsoid((-0.44, -0.026, 0.052), (0.018, 0.016, 0.016)), 0.010)
    # Arching gnarled palm (slightly cupped like clawing across the concrete!)
    fa.add(fa.ellipsoid((-0.54, 0.0, 0.056), (0.072, 0.058, 0.026), rot_y=-0.16), 0.016)
    # Corded metacarpal tendon ridges on top of hand
    for ty in (-0.034, -0.012, 0.012, 0.034):
        fa.add(fa.capsule((-0.45, ty * 0.65, 0.064), (-0.59, ty, 0.068), 0.009, 0.008), 0.008)

    # 5 long, bony, curved, clawing fingers with distinct knuckle joints!
    fingers = [
        # (base_y, mid_x, mid_y, mid_z, tip_x, tip_y, tip_z, rad)
        (-0.046, -0.66, -0.072, 0.078, -0.74, -0.092, 0.022, 0.0105),  # index
        (-0.016, -0.69, -0.024, 0.086, -0.79, -0.030, 0.020, 0.0110),  # middle (longest!)
        (0.015, -0.68, 0.024, 0.082, -0.77, 0.034, 0.022, 0.0105),     # ring
        (0.044, -0.65, 0.066, 0.072, -0.72, 0.084, 0.024, 0.0092),     # pinky
    ]
    for by, mx, my, mz, tx, ty, tz, r in fingers:
        fa.add(fa.chain([(-0.59, by, 0.062), (mx, my, mz), (tx, ty, tz)], [r * 1.15, r * 0.92, r * 0.58], 0.006), 0.009)
        # Bony knuckle bulge
        fa.add(fa.ellipsoid((mx, my, mz + 0.004), (r * 1.1, r * 1.0, r * 1.0)), 0.006)
    # Splayed gnarled thumb clutching inward
    fa.add(fa.chain([(-0.51, -0.048, 0.046), (-0.58, -0.105, 0.056), (-0.65, -0.125, 0.022)],
                    [0.014, 0.011, 0.0075], 0.007), 0.010)

    # Clip bottom cleanly flat with floor (Z < 0)
    fa.cut(fa.box((-0.40, 0.0, -0.30), (1.4, 0.8, 0.30)), 0.006)
    fa.noise(0.0022, 34.0, seed=710)

    def arm_tint(co, no):
        # Dark bruised/tar-stained fingertips & dark sleeve root; cadaverous pale skin across forearm & knuckles!
        tip_stain = np.clip((-co[:, 0] - 0.64) / 0.16, 0.0, 1.0)[:, None]
        sleeve = np.clip((co[:, 0] + 0.08) / 0.16, 0.0, 1.0)[:, None]
        skin = np.array([0.92, 0.88, 0.84], dtype=np.float32)
        tar = np.array([0.22, 0.12, 0.09], dtype=np.float32)
        cloth = np.array([0.16, 0.15, 0.15], dtype=np.float32)
        c = skin[None, :] * (1.0 - tip_stain * 0.72) + tar[None, :] * (tip_stain * 0.72)
        return c * (1.0 - sleeve * 0.85) + cloth[None, :] * (sleeve * 0.85)

    fa.to_object("R2_Arm", 2200, skin_mat, col, loc=(0.0, 0.0, 0.0), uv_scale=3.2,
                 tint=arm_tint, ao_strength=0.95, cavity_boost=0.55, dark_strength=0.92, smooth=False)

    out_assets = os.path.join(ASSETS_DIR, "blue_r2_arm.glb")
    out_public = os.path.join(PUBLIC_MODELS_DIR, "blue_r2_arm.glb")
    export_collection_glb(col, out_assets)
    shutil.copy2(out_assets, out_public)
    print(f"[EXPORTED] {out_public}")


def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    print("[BLUE HORRORS] Sculpting Room L-3 melted sludge horror & Room R-2 cadaver arm...")
    build_sludge_horror()
    build_r2_arm()


if __name__ == "__main__":
    main()
