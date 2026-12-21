"""
Sea of Reeds (SCP-093): Violet Outer City — Corner Peeker Head
==============================================================
Sculpts the pale porcelain head that leans around building corners in the expanded outer city:

  peeker_head.glb
    - Peeker_Head  : elongated hairless cranium, heavy knitted brow, deep hollow eye sockets with
                     dark tear tracks, sharp cheekbones, gaunt sunken cheeks, long open hanging jaw
                     with needle teeth, slits for nostrils, crazed & cracked porcelain glaze
                     (black seams), and a sinewy severed neck stump with a torn base.
                     Face looks toward Blender -Y  ->  Three.js +Z (the peeker root's forward axis).
                     Origin = eye level / head centre. Blender +Z is up -> Three.js +Y.
    - Peeker_Gleam : two tiny emissive pin-pricks set deep inside the hollow sockets (the only
                     thing that catches light in the dark maw of the face).

Run (headless):
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --python models/scripts/build_peeker_head.py
"""
import math
import os
import shutil
import sys

import bmesh
import bpy
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    create_mesh_obj,
    export_collection_glb,
    make_collection,
    make_ps1_material,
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


def tex_peeker_porcelain(w=128, h=128, seed=10931):
    """Cold bone-white porcelain: faint violet-grey mottling, grime settled in low spots, and a fine
    network of hairline craze lines (tiny random-walk cracks) across the glaze."""
    n_lo = _periodic_noise(w, h, seed, 3) * 0.55 + _periodic_noise(w, h, seed + 1, 7) * 0.30 + _periodic_noise(w, h, seed + 2, 17) * 0.15
    n_hi = _periodic_noise(w, h, seed + 5, 31) * 0.6 + _periodic_noise(w, h, seed + 6, 64) * 0.4
    grime = np.clip((_periodic_noise(w, h, seed + 9, 5) - 0.52) * 2.6, 0, 1)

    r = 0.865 + (n_lo - 0.5) * 0.085 + (n_hi - 0.5) * 0.035 - grime * 0.16
    g = 0.835 + (n_lo - 0.5) * 0.080 + (n_hi - 0.5) * 0.035 - grime * 0.15
    b = 0.880 + (n_lo - 0.5) * 0.070 + (n_hi - 0.5) * 0.030 - grime * 0.11
    rgb = np.stack([r, g, b], -1)

    # Hairline crazing: random-walk crackle lines, toroidal so the texture tiles cleanly
    rng = np.random.default_rng(seed + 77)
    crack = np.zeros((h, w), dtype=np.float32)
    for _ in range(46):
        x = rng.uniform(0, w)
        y = rng.uniform(0, h)
        ang = rng.uniform(0, math.tau)
        steps = int(rng.integers(7, 34))
        for _s in range(steps):
            ang += rng.normal(0.0, 0.42)
            x += math.cos(ang) * 1.15
            y += math.sin(ang) * 1.15
            ix, iy = int(round(x)) % w, int(round(y)) % h
            crack[iy, ix] = max(crack[iy, ix], rng.uniform(0.55, 1.0))
    # soften cracks one pixel sideways so they survive bilinear filtering without vanishing
    soft = np.maximum(crack, np.maximum(np.roll(crack, 1, 1) * 0.55, np.roll(crack, 1, 0) * 0.55))
    rgb *= (1.0 - soft[..., None] * 0.46)
    # brown-grey age staining in the deepest grime
    stain = np.clip(grime * (0.4 + 0.6 * n_lo), 0, 1)[..., None]
    rgb = rgb * (1.0 - stain * 0.35) + np.array([0.34, 0.28, 0.27], dtype=np.float32) * (stain * 0.35)

    rgb = np.clip(rgb, 0.05, 1.0)
    return np.dstack([rgb, np.ones((h, w), dtype=np.float32)]).astype(np.float32)


def build_peeker_head():
    reset_scene()
    col = make_collection("PeekerHead")
    skin_mat = make_ps1_material("Peeker_Porcelain", tex_peeker_porcelain(), roughness=0.44, metallic=0.02, use_vcol=True)

    # -----------------------------------------------------------------------
    # Face looks toward Blender -Y.  Origin = eye level / head centre.
    # Blender (x, y, z) -> Three.js (x, z, -y).
    # -----------------------------------------------------------------------
    f = Field((-0.36, -0.40, -0.82), (0.36, 0.38, 0.44), 0.0042)

    # ===================== CRANIUM (hairless, too tall) =====================
    f.add(f.ellipsoid((0.0, 0.03, 0.075), (0.215, 0.245, 0.265)), 0.0)          # main skull
    f.add(f.ellipsoid((0.0, 0.075, 0.19), (0.175, 0.19, 0.20)), 0.10)           # elongated crown
    f.add(f.ellipsoid((0.0, 0.125, 0.01), (0.185, 0.17, 0.20)), 0.09)           # occiput bulge
    f.add(f.ellipsoid((0.0, -0.115, -0.035), (0.165, 0.135, 0.225)), 0.09)      # flat gaunt face plate

    # Heavy knitted brow ridge (frowns down to the nose bridge, arches up at the outer corners)
    f.add(f.chain(
        [(-0.16, -0.195, 0.15), (-0.08, -0.24, 0.112), (0.0, -0.258, 0.088),
         (0.08, -0.24, 0.112), (0.16, -0.195, 0.15)],
        [0.03, 0.038, 0.043, 0.038, 0.03], 0.05
    ), 0.036)
    # Glabella knot between the brows
    f.add(f.ellipsoid((0.0, -0.255, 0.085), (0.036, 0.028, 0.03)), 0.025)

    # Sharp zygomatic arches -> sunken temples above, hollow cheeks below
    for sx in (-1, 1):
        f.add(f.capsule((sx * 0.155, -0.135, -0.015), (sx * 0.092, -0.228, -0.058), 0.038, 0.042), 0.042)
    # Temple hollows
    for sx in (-1, 1):
        f.cut(f.ellipsoid((sx * 0.192, -0.045, 0.085), (0.058, 0.085, 0.11)), 0.05)
    # Gaunt cheek hollows below the cheekbones
    for sx in (-1, 1):
        f.cut(f.ellipsoid((sx * 0.105, -0.248, -0.125), (0.042, 0.055, 0.066)), 0.035)
        f.mark_dark(f.ellipsoid((sx * 0.105, -0.24, -0.125), (0.05, 0.07, 0.075)))

    # ===================== EYE SOCKETS (deep black hollows) =====================
    for sx in (-1, 1):
        f.cut(f.ellipsoid((sx * 0.083, -0.228, 0.045), (0.060, 0.105, 0.068), rot_y=-sx * 0.16), 0.02)
        f.mark_dark(f.ellipsoid((sx * 0.083, -0.205, 0.045), (0.070, 0.12, 0.081)))
    # Lower orbital rims (thin bone under the sockets)
    for sx in (-1, 1):
        f.add(f.capsule((sx * 0.035, -0.235, -0.02), (sx * 0.135, -0.20, -0.01), 0.020, 0.024), 0.03)

    # ===================== NOSE (narrow bridge, hole-like nostril slits) =====================
    f.add(f.capsule((0.0, -0.25, 0.065), (0.0, -0.288, -0.018), 0.023, 0.029), 0.028)
    f.add(f.ellipsoid((0.0, -0.30, -0.046), (0.03, 0.032, 0.028)), 0.02)
    for sx in (-1, 1):
        f.add(f.ellipsoid((sx * 0.03, -0.276, -0.05), (0.021, 0.024, 0.02)), 0.02)
    f.cut(f.ellipsoid((0.0, -0.30, -0.078), (0.022, 0.038, 0.03)), 0.012)       # nasal aperture
    f.mark_dark(f.ellipsoid((0.0, -0.29, -0.078), (0.028, 0.045, 0.036)))
    for sx in (-1, 1):
        f.cut(f.ellipsoid((sx * 0.022, -0.30, -0.062), (0.011, 0.024, 0.008)), 0.006)
        f.mark_dark(f.ellipsoid((sx * 0.022, -0.298, -0.062), (0.015, 0.03, 0.012)))

    # ===================== GAPING MOUTH (a long dark maw) =====================
    f.cut(f.ellipsoid((0.0, -0.268, -0.175), (0.108, 0.14, 0.10)), 0.022)
    f.mark_dark(f.ellipsoid((0.0, -0.24, -0.17), (0.125, 0.165, 0.12)))
    # Upper gum ridge / maxilla rim above the maw
    f.add(f.chain([(-0.098, -0.20, -0.062), (0.0, -0.252, -0.072), (0.098, -0.20, -0.062)], [0.022, 0.026, 0.022], 0.03), 0.024)

    # ===================== HANGING MANDIBLE (unhinged, long) =====================
    for sx in (-1, 1):
        f.add(f.chain(
            [(sx * 0.142, -0.045, -0.045), (sx * 0.132, -0.085, -0.19), (sx * 0.10, -0.118, -0.33)],
            [0.036, 0.032, 0.03], 0.03
        ), 0.032)
        f.add(f.capsule((sx * 0.10, -0.118, -0.33), (sx * 0.048, -0.198, -0.348), 0.03, 0.034), 0.03)
    f.add(f.ellipsoid((0.0, -0.203, -0.343), (0.062, 0.05, 0.043)), 0.03)           # chin block
    f.add(f.ellipsoid((0.0, -0.212, -0.372), (0.036, 0.03, 0.022)), 0.025)          # pointed chin knob

    # ===================== NEEDLE TEETH (ten uneven pale fangs, added after the cavity cut) =====================
    # Upper row hangs down from the maxilla rim
    for tx, rz in ((-0.076, 0.032), (-0.04, 0.047), (0.0, 0.034), (0.04, 0.047), (0.076, 0.032)):
        ty = -0.238 + 0.09 * tx * tx
        tz = -0.068 - rz * 0.72
        f.add(f.ellipsoid((tx, ty, tz), (0.0125, 0.016, rz)), 0.004)
    # Lower row juts up from the dropped jaw
    for tx, rz in ((-0.058, 0.028), (-0.02, 0.038), (0.02, 0.038), (0.058, 0.028)):
        ty = -0.193 + 0.18 * tx * tx
        tz = -0.305 + rz * 0.68
        f.add(f.ellipsoid((tx, ty, tz), (0.0115, 0.015, rz)), 0.004)

    # ===================== CRACKS & CHIPS IN THE PORCELAIN =====================
    crack_lines = [
        # forehead: main hairline fissure running down from the crown toward the brow
        ([(-0.045, -0.055, 0.305), (-0.018, -0.11, 0.282), (0.012, -0.15, 0.252),
          (-0.018, -0.178, 0.225), (0.03, -0.205, 0.19), (0.008, -0.24, 0.152)], 0.0082, 0.011),
        # forehead branch toward the left temple
        ([(-0.02, -0.118, 0.297), (-0.088, -0.105, 0.262), (-0.132, -0.082, 0.212)], 0.009, 0.012),
        # left cheek: from under the socket down the hollow to the jaw line
        ([(-0.128, -0.208, 0.0), (-0.108, -0.238, -0.04), (-0.118, -0.226, -0.085),
          (-0.098, -0.23, -0.13), (-0.108, -0.205, -0.175)], 0.0095, 0.013),
        # right temple / cheekbone
        ([(0.162, -0.13, 0.135), (0.148, -0.185, 0.092), (0.165, -0.16, 0.042), (0.145, -0.198, 0.0)], 0.009, 0.012),
        # jaw
        ([(0.06, -0.232, -0.318), (0.03, -0.252, -0.333), (0.0, -0.245, -0.36)], 0.008, 0.011),
        # back of the skull
        ([(-0.06, 0.2, 0.23), (-0.02, 0.24, 0.17), (-0.05, 0.235, 0.1), (-0.02, 0.26, 0.04)], 0.0085, 0.011),
    ]
    for pts, r, rd in crack_lines:
        n = len(pts)
        rr = [r * (0.72 + 0.28 * (1.0 - abs((i / (n - 1)) * 2.0 - 1.0))) for i in range(n)]
        rdd = [x * 1.32 for x in rr]
        f.cut(f.chain(pts, rr, 0.006))
        f.mark_dark(f.chain(pts, rdd, 0.008))

    # Small missing chips along the crown / cheekbone
    f.cut(f.ellipsoid((0.152, 0.02, 0.298), (0.026, 0.04, 0.022)), 0.01)
    f.cut(f.ellipsoid((-0.152, -0.17, -0.03), (0.02, 0.026, 0.022)), 0.008)
    f.mark_dark(f.ellipsoid((0.152, 0.02, 0.298), (0.034, 0.05, 0.03)))

    # ===================== SINEWY SEVERED NECK =====================
    f.add(f.chain(
        [(0.0, 0.05, -0.13), (0.0, 0.072, -0.32), (0.0, 0.088, -0.52), (0.0, 0.102, -0.70)],
        [0.09, 0.076, 0.065, 0.058], 0.045
    ), 0.04)
    for sx in (-1, 1):
        # sternocleidomastoid cords standing out from the throat
        f.add(f.capsule((sx * 0.058, 0.0, -0.15), (sx * 0.026, 0.038, -0.46), 0.017, 0.014), 0.03)
    f.add(f.ellipsoid((0.0, -0.016, -0.335), (0.021, 0.019, 0.03)), 0.022)          # adam's apple
    # sagging throat folds (shallow, tucked into the neck surface)
    f.add(f.chain([(-0.05, 0.012, -0.455), (0.0, 0.004, -0.472), (0.05, 0.012, -0.455)], [0.006, 0.007, 0.006], 0.02), 0.03)
    f.add(f.chain([(-0.044, 0.02, -0.575), (0.0, 0.014, -0.592), (0.044, 0.02, -0.575)], [0.005, 0.006, 0.005], 0.02), 0.03)

    # Torn stump: clip below Z = -0.70, then bite chunks out of the rim so it reads as ripped away
    f.cut(f.box((0.0, 0.07, -0.96), (0.42, 0.42, 0.26)))
    f.cut(f.ellipsoid((0.028, 0.045, -0.665), (0.034, 0.03, 0.055)), 0.015)
    f.cut(f.ellipsoid((-0.03, 0.125, -0.682), (0.03, 0.04, 0.05)), 0.015)
    f.cut(f.ellipsoid((0.0, 0.15, -0.67), (0.024, 0.036, 0.045)), 0.015)
    f.mark_dark(f.ellipsoid((0.0, 0.085, -0.735), (0.09, 0.095, 0.075)))

    # Subtle porcelain unevenness (hand-thrown, not machined)
    f.noise(0.0011, 42.0, seed=931)

    def head_tint(co, no):
        x, y, z = co[:, 0], co[:, 1], co[:, 2]
        front = np.clip(-no[:, 1], 0.0, 1.0)
        bone = np.array([0.93, 0.905, 0.95], dtype=np.float32)
        stain = np.array([0.60, 0.55, 0.56], dtype=np.float32)
        bruise = np.array([0.58, 0.45, 0.58], dtype=np.float32)
        tear = np.array([0.20, 0.085, 0.08], dtype=np.float32)
        ivory = np.array([0.86, 0.80, 0.63], dtype=np.float32)
        rot = np.array([0.30, 0.25, 0.30], dtype=np.float32)

        c = np.tile(bone, (len(x), 1))

        # cold grey-violet mottling & grime, heavier on the neck and back of the skull
        mott = 0.5 + 0.5 * np.sin(x * 31.0 + np.sin(z * 21.0 + y * 17.0) * 2.3) * np.sin(z * 27.0 - y * 19.0)
        low = np.clip((-0.02 - z) / 0.5, 0.0, 1.0)
        dark_back = np.clip(no[:, 1] * 0.9 + 0.1, 0.0, 1.0)
        m = np.clip(mott * 0.35 + low * 0.4 + dark_back * 0.3, 0, 1) * 0.42
        c = c * (1.0 - m[:, None]) + stain[None, :] * m[:, None]

        # purplish bruising inside an oval halo around each eye socket & under the lower lip
        for sx in (-1, 1):
            r2 = ((x - sx * 0.083) / 0.092) ** 2 + ((z - 0.04) / 0.085) ** 2
            mask = np.exp(-r2 * 1.7) * front * np.clip((0.17 - z) / 0.05, 0, 1)
            c = c * (1.0 - mask[:, None] * 0.5) + bruise[None, :] * (mask[:, None] * 0.5)
        rlip = ((x / 0.12) ** 2 + ((z + 0.30) / 0.05) ** 2)
        mlip = np.exp(-rlip * 1.6) * front * 0.35
        c = c * (1.0 - mlip[:, None]) + bruise[None, :] * mlip[:, None]

        # old dried tear tracks: two dark brown rivulets from each socket down the cheeks
        for sx in (-1, 1):
            track_x = sx * (0.082 + 0.035 * np.clip(0.02 - z, 0, 0.2))
            wx = np.exp(-((x - track_x) / 0.011) ** 2)
            wz = np.clip((0.0 - z) / 0.03, 0, 1) * np.clip((z + 0.215) / 0.05, 0, 1)
            mt = wx * wz * np.clip((y + 0.14) / -0.06, 0, 1) * front * 0.85
            c = c * (1.0 - mt[:, None]) + tear[None, :] * mt[:, None]
        # thin drool / dried blood from the corners of the hanging mouth down the jaw
        for sx in (-1, 1):
            track_x = sx * (0.106 - 0.02 * np.clip(-0.25 - z, 0, 0.12))
            wx = np.exp(-((x - track_x) / 0.010) ** 2)
            wz = np.clip((-0.25 - z) / 0.02, 0, 1) * np.clip((z + 0.36) / 0.04, 0, 1)
            mt = wx * wz * np.clip((y + 0.12) / -0.05, 0, 1) * front * 0.8
            c = c * (1.0 - mt[:, None]) + tear[None, :] * mt[:, None]

        # old ivory teeth in the maw
        in_mouth = (np.clip((-0.058 - z) / 0.02, 0, 1) * np.clip((z + 0.33) / 0.03, 0, 1)
                    * np.clip((0.104 - np.abs(x)) / 0.02, 0, 1) * np.clip((-0.14 - y) / 0.06, 0, 1))
        c = c * (1.0 - in_mouth[:, None]) + ivory[None, :] * in_mouth[:, None]

        # stump darkens toward the torn bottom
        cut_end = np.clip((-0.62 - z) / 0.1, 0.0, 1.0) * 0.8
        c = c * (1.0 - cut_end[:, None]) + rot[None, :] * cut_end[:, None]
        return np.clip(c, 0.0, 1.0)

    f.to_object("Peeker_Head", 6400, skin_mat, col, loc=(0.0, 0.0, 0.0), uv_scale=2.4,
                 tint=head_tint, ao_strength=0.9, cavity_boost=0.42, dark_strength=0.97,
                 ao_dist=0.03)

    # ===================== GLEAM: pin-prick eyes deep inside the sockets =====================
    gleam_arr = np.ones((8, 8, 4), dtype=np.float32)
    gleam_arr[..., 0], gleam_arr[..., 1], gleam_arr[..., 2] = 0.86, 0.83, 0.97
    gleam_mat = make_ps1_material(
        "Peeker_Gleam", gleam_arr, roughness=0.3, metallic=0.0,
        emission_strength=1.35, emission_arr=gleam_arr, use_vcol=False
    )
    for i, sx in enumerate((-1, 1)):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0145)
        create_mesh_obj(
            f"Peeker_Gleam_{'L' if i == 0 else 'R'}", bm, mat=gleam_mat, col=col,
            loc=(sx * 0.083, -0.186, 0.044), uv_scale=4.0, auto_uv=True, smooth=True
        )

    out_assets = os.path.join(ASSETS_DIR, "peeker_head.glb")
    out_public = os.path.join(PUBLIC_MODELS_DIR, "peeker_head.glb")
    export_collection_glb(col, out_assets)
    shutil.copy2(out_assets, out_public)
    print(f"[EXPORTED] {out_public}")

    preview = os.environ.get("PEEKER_PREVIEW")
    if preview:
        from ps1_kit import add_light, render_shot
        add_light("key", "AREA", 260.0, (0.95, 0.9, 1.0), (-1.1, -1.7, 1.0), radius=1.2)
        add_light("rim", "AREA", 160.0, (0.66, 0.55, 1.0), (1.4, 1.2, 0.9), radius=1.0)
        add_light("fill", "POINT", 30.0, (0.8, 0.75, 0.95), (0.0, -1.4, -0.9), radius=0.4)
        render_shot(os.path.join(preview, "peeker_front.png"), (0.0, -2.1, 0.02), (0.0, 0.0, -0.12), lens=62.0, res=(720, 720))
        render_shot(os.path.join(preview, "peeker_threequarter.png"), (1.25, -1.7, 0.22), (0.0, 0.0, -0.14), lens=62.0, res=(720, 720))
        render_shot(os.path.join(preview, "peeker_side.png"), (2.0, -0.25, 0.0), (0.0, 0.02, -0.14), lens=62.0, res=(720, 720))


def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    print("[PEEKER] Sculpting porcelain corner-peeker head...")
    build_peeker_head()


if __name__ == "__main__":
    main()
