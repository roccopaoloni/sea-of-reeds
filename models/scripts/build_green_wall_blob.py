"""
Sea of Reeds (SCP-093): Green Bunker Pitiful Wall-Trapped Flesh Blob (green_wall_blob.glb)
==========================================================================================
Sculpts a deeply tragic, gruesome amalgamated-people entity trapped half-emerged from the
bunker's South concrete Ethernet wall breach:
  - WallBlob_Collar    : Ruptured amber-tar wall hernia, thick anchoring tendons & floor pool
  - WallBlob_Body      : Sagging half-human bloated torso with curved ribs, 3 fused agonized
                         human faces & 2 trapped internal hands pressing under wet skin
  - WallBlob_HeadMain  : Pivoted gaunt drooping primary human head (hangs in shame / flinches)
  - WallBlob_ArmL / R  : Pivoted emaciated human arms & 5-fingered hands positioned so Three.js
                         curls them up across its faces to shield itself from sight & lantern light
  - WallBlob_ArmExtra  : Stunted fused third forearm twitching weakly against its own flank

Coordinate Convention:
  Blender wall plane = Y=0, floor = Z=0, protrudes into bunker room along +Y.
  In Three.js (tx=bx, ty=bz, tz=-by): wall = Z=0, floor = Y=0, protrudes cleanly along -Z!
"""
import math
import os
import shutil
import sys

import bpy
import numpy as np
from mathutils import Euler, Vector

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


def tex_amalgam_flesh(w=256, h=256, seed=9601):
    """Sickly wet drowned tallow-parchment skin marbled with venous capillaries & glossy amber-tar seepage."""
    n1 = (
        _periodic_noise(w, h, seed, 4) * 0.44
        + _periodic_noise(w, h, seed + 1, 10) * 0.30
        + _periodic_noise(w, h, seed + 2, 24) * 0.18
        + _periodic_noise(w, h, seed + 3, 64) * 0.08
    )
    v1 = np.abs(_periodic_noise(w, h, seed + 11, 8) - 0.5)
    v2 = np.abs(_periodic_noise(w, h, seed + 12, 20) - 0.5)
    veins = np.clip(1.0 - (v1 * 0.72 + v2 * 0.38) * 18.0, 0, 1) ** 1.7
    bruise = np.clip((_periodic_noise(w, h, seed + 17, 5) - 0.52) * 2.5, 0, 1)
    tar_blotch = np.clip(
        (_periodic_noise(w, h, seed + 21, 5) * 0.65 + _periodic_noise(w, h, seed + 22, 14) * 0.35 - 0.55) * 3.1,
        0, 1
    )
    # Pale bruised living-dead flesh
    r = 0.62 + (n1 - 0.5) * 0.18 - bruise * 0.16 - veins * 0.22
    g = 0.54 + (n1 - 0.5) * 0.16 - bruise * 0.20 - veins * 0.22
    b = 0.48 + (n1 - 0.5) * 0.15 - bruise * 0.10 - veins * 0.14
    # Glossy necrotic amber-brown tar stains clinging to crevices
    r = r * (1.0 - tar_blotch * 0.68) + 0.22 * tar_blotch * 0.68
    g = g * (1.0 - tar_blotch * 0.78) + 0.10 * tar_blotch * 0.78
    b = b * (1.0 - tar_blotch * 0.86) + 0.035 * tar_blotch * 0.86
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.015, 1.0), np.ones((h, w))]).astype(np.float32)


def tex_tar_hernia(w=256, h=256, seed=9611):
    """Thick glossy coagulated amber-black organic tar & wet tendon strings oozing out of concrete."""
    n1 = (
        _periodic_noise(w, h, seed, 5) * 0.48
        + _periodic_noise(w, h, seed + 1, 12) * 0.32
        + _periodic_noise(w, h, seed + 2, 30) * 0.20
    )
    swirl = _periodic_noise(w, h, seed + 7, 7) * 0.62 + _periodic_noise(w, h, seed + 8, 18) * 0.38
    clot = np.clip((0.48 - _periodic_noise(w, h, seed + 14, 9)) * 2.5, 0, 1)
    r = 0.26 + swirl * 0.22 + (n1 - 0.5) * 0.14 - clot * 0.14
    g = 0.12 + swirl * 0.12 + (n1 - 0.5) * 0.09 - clot * 0.08
    b = 0.05 + swirl * 0.05 + (n1 - 0.5) * 0.04 - clot * 0.035
    rgb = np.stack([r, g, b], -1)
    return np.dstack([np.clip(rgb, 0.012, 1.0), np.ones((h, w))]).astype(np.float32)


def build_wall_blob(col, mats):
    flesh_mat = mats["amalgam_flesh"]
    tar_mat = mats["tar_hernia"]

    # -----------------------------------------------------------------------
    # 1. WallBlob_Collar — Ruptured tar hernia anchored flush to concrete wall (Y=0) + floor pool
    # -----------------------------------------------------------------------
    fc = Field((-0.82, -0.06, -0.04), (0.82, 0.88, 1.56), 0.019)
    # Swollen ruptured collar around the Ethernet socket breach (z ~ 1.10)
    fc.add(fc.ellipsoid((0.0, 0.05, 0.96), (0.58, 0.24, 0.50)))
    fc.add(fc.ellipsoid((0.0, 0.10, 0.44), (0.52, 0.28, 0.42)), 0.16)
    # Heavy glossy puddle pooling forward onto the white bunker floor (z ~ 0.0..0.14)
    fc.add(fc.ellipsoid((0.02, 0.34, 0.05), (0.64, 0.42, 0.12)), 0.14)
    fc.add(fc.ellipsoid((-0.34, 0.48, 0.03), (0.30, 0.26, 0.08)), 0.10)
    fc.add(fc.ellipsoid((0.36, 0.44, 0.03), (0.28, 0.24, 0.08)), 0.10)
    # Thick taut fleshy tendons tethering the body hopelessly back into the concrete socket!
    tendons = [
        ((-0.44, 0.02, 1.24), (-0.30, 0.34, 1.06), 0.055, 0.038),
        ((0.46, 0.02, 1.22), (0.32, 0.34, 1.02), 0.055, 0.038),
        ((-0.48, 0.02, 0.72), (-0.34, 0.36, 0.64), 0.062, 0.040),
        ((0.48, 0.02, 0.68), (0.34, 0.36, 0.58), 0.060, 0.040),
        ((0.0, 0.02, 1.38), (0.04, 0.34, 1.20), 0.052, 0.035),
        ((-0.22, 0.02, 0.22), (-0.18, 0.46, 0.16), 0.058, 0.036),
        ((0.24, 0.02, 0.24), (0.20, 0.44, 0.16), 0.058, 0.036),
    ]
    for p0, p1, r0, r1 in tendons:
        fc.add(fc.capsule(p0, p1, r0, r1), 0.07)
    # Clip cleanly flush with wall (Y < 0) and floor (Z < 0)
    fc.cut(fc.box((0, -0.50, 0.75), (2.0, 0.50, 2.0)), 0.015)
    fc.cut(fc.box((0, 0.40, -0.50), (2.0, 1.6, 0.50)), 0.015)
    fc.noise(0.016, 13.0, seed=601)

    def collar_tint(co, no):
        # Very dark wet tar against wall & floor, sickly amber-grey along stretched tendons
        t = np.clip(co[:, 1] / 0.42, 0.0, 1.0)
        low = np.array([0.32, 0.20, 0.12], dtype=np.float32)
        high = np.array([0.74, 0.54, 0.40], dtype=np.float32)
        return low[None, :] * (1.0 - t[:, None]) + high[None, :] * t[:, None]

    fc.to_object("WallBlob_Collar", 1500, tar_mat, col, loc=(0.0, 0.0, 0.0), uv_scale=1.8,
                 tint=collar_tint, ao_strength=0.92, cavity_boost=0.52, dark_strength=0.95)

    # -----------------------------------------------------------------------
    # 2. WallBlob_Body — Sagging Half-Human Amalgamated Torso (pivoted at (0, 0.14, 0.68))
    # -----------------------------------------------------------------------
    # Local origin at (0, 0.14, 0.68) so scaling Y compresses it pitifully back into the wall!
    fb = Field((-0.56, -0.18, -0.62), (0.56, 0.72, 0.66), 0.0145)
    # Bloated asymmetrical hunched upper torso & drooping gravity-heavy belly
    fb.add(fb.ellipsoid((0.0, 0.22, 0.14), (0.40, 0.32, 0.36)))
    fb.add(fb.ellipsoid((-0.10, 0.26, -0.22), (0.38, 0.34, 0.30)), 0.14)
    fb.add(fb.ellipsoid((0.14, 0.20, -0.34), (0.34, 0.30, 0.24)), 0.14)
    # Hunched uneven shoulders (left shoulder higher, crooked)
    fb.add(fb.ellipsoid((-0.30, 0.22, 0.34), (0.16, 0.15, 0.16)), 0.10)
    fb.add(fb.ellipsoid((0.30, 0.19, 0.28), (0.16, 0.15, 0.15)), 0.10)
    # Exposed bowed human ribcage ridges pushing out on upper chest
    for ri in range(4):
        rz = 0.06 + ri * 0.065
        for s in (-1, 1):
            fb.add(fb.chain(
                [(0.02, 0.50, rz + 0.015), (s * 0.22, 0.45, rz), (s * 0.34, 0.30, rz - 0.02)],
                [0.020, 0.022, 0.018], 0.020
            ), 0.032)
    # Starved sunken hollow beneath ribs
    fb.cut(fb.ellipsoid((0.0, 0.54, -0.08), (0.14, 0.09, 0.11)), 0.05)

    # THREE TRAGIC FUSED HUMAN FACES pressed out through the swollen wet flesh!
    # Face 1: Weeping sideways face emerging from left shoulder/ribcage
    fb.press_face((-0.24, 0.44, 0.22), (-0.48, 0.85, 0.18), 0.24, scream=0.95, roll=0.52, relief=1.18)
    # Face 2: Upside-down gasping face trapped in lower right belly fold
    fb.press_face((0.20, 0.46, -0.24), (0.36, 0.90, -0.22), 0.23, scream=1.0, roll=2.75, relief=1.15)
    # Face 3: Faint agonized smaller face pressed near upper right collarbone
    fb.press_face((0.24, 0.38, 0.28), (0.55, 0.78, 0.25), 0.19, scream=0.80, roll=-0.42, relief=0.98)

    # TWO TRAPPED HANDS pushing desperately from INSIDE the wet skin membrane!
    fb.press_hand((-0.14, 0.52, -0.28), (-0.20, 0.94, -0.25), 0.21, roll=-0.35, splay=1.12)
    fb.press_hand((0.08, 0.50, 0.04), (0.12, 0.96, 0.10), 0.18, roll=0.42, splay=1.05)

    # Clip back behind wall origin & below floor
    fb.cut(fb.box((0, -0.58, 0), (1.6, 0.44, 1.6)), 0.02)
    fb.cut(fb.box((0, 0.25, -1.04), (1.6, 1.6, 0.42)), 0.02)
    fb.noise(0.011, 16.0, seed=602)

    def body_tint(co, no):
        # Protruding faces & front chest read pale cadaverous tallow; wall root & underbelly darken into amber tar!
        front = np.clip((co[:, 1] - 0.08) / 0.46, 0.0, 1.0) ** 0.78
        tar = np.array([0.42, 0.25, 0.16], dtype=np.float32)
        pale = np.array([1.06, 0.96, 0.88], dtype=np.float32)
        return tar[None, :] * (1.0 - front[:, None]) + pale[None, :] * front[:, None]

    fb.to_object("WallBlob_Body", 2400, flesh_mat, col, loc=(0.0, 0.14, 0.68), uv_scale=1.9,
                 tint=body_tint, ao_strength=0.94, cavity_boost=0.54, dark_strength=0.98)

    # -----------------------------------------------------------------------
    # 3. WallBlob_HeadMain — Pivoted Drooping Primary Human Head at (0.02, 0.42, 1.12)
    # -----------------------------------------------------------------------
    fh = Field((-0.18, -0.14, -0.14), (0.18, 0.30, 0.34), 0.0072)
    # Twisted sinewy neck emerging forward/slightly downward out of upper torso
    fh.add(fh.chain([(0, -0.06, -0.08), (0.01, 0.03, 0.02), (0.015, 0.10, 0.12)], [0.072, 0.056, 0.062], 0.028))
    # Gaunt skull + hanging sorrowful slack jaw (looking slightly downward & forward +Y)
    fh.add(fh.ellipsoid((0.015, 0.125, 0.185), (0.095, 0.115, 0.128), rot_x=-0.18), 0.036)
    fh.add(fh.ellipsoid((0.015, 0.165, 0.068), (0.066, 0.076, 0.086), rot_x=0.14), 0.034)
    # Prominent worried brow & gaunt cheekbones
    fh.add(fh.ellipsoid((0.015, 0.215, 0.210), (0.074, 0.026, 0.024)), 0.016)
    for s in (-1, 1):
        fh.add(fh.ellipsoid((0.015 + s * 0.066, 0.195, 0.142), (0.028, 0.028, 0.028)), 0.016)
        eye_c = (0.015 + s * 0.038, 0.228, 0.175)
        fh.cut(fh.ellipsoid(eye_c, (0.028, 0.036, 0.026)), 0.011)
        fh.mark_dark(fh.ellipsoid((eye_c[0], eye_c[1] - 0.014, eye_c[2]), (0.036, 0.042, 0.030)))
        fh.cut(fh.ellipsoid((0.015 + s * 0.074, 0.175, 0.100), (0.028, 0.034, 0.036)), 0.016)
    # Slack open weeping mouth cavern
    fh.cut(fh.ellipsoid((0.015, 0.228, 0.072), (0.034, 0.048, 0.054)), 0.011)
    fh.mark_dark(fh.ellipsoid((0.015, 0.205, 0.072), (0.040, 0.054, 0.060)))
    fh.noise(0.0042, 30.0, seed=603)

    head_tint = lambda co, no: np.tile([1.04, 0.94, 0.86], (len(co), 1)) * (0.68 + 0.32 * np.clip((co[:, 1] + 0.05) / 0.28, 0, 1))[:, None]
    fh.to_object("WallBlob_HeadMain", 1050, flesh_mat, col, loc=(0.02, 0.42, 1.12), uv_scale=2.4,
                 tint=head_tint, ao_strength=0.95, cavity_boost=0.55, dark_strength=0.98)

    # -----------------------------------------------------------------------
    # 4. WallBlob_ArmL & WallBlob_ArmR — Emaciated Articulated Arms for Covering Its Face!
    #    Rest pose: hanging forward/downward from shoulder; rotating upward brings palms right over HeadMain!
    # -----------------------------------------------------------------------
    for tag, s, sh_loc in (
        ("L", -1, (-0.34, 0.36, 1.02)),
        ("R", 1, (0.35, 0.34, 0.98)),
    ):
        fa = Field((-0.26, -0.10, -0.74), (0.26, 0.62, 0.14), 0.0088)
        # Shoulder ball -> thin upper arm -> bent elbow forward (+Y) -> gaunt forearm curving inward
        el = (s * 0.08, 0.18, -0.34)
        wr = (-s * 0.04, 0.42, -0.56)
        fa.add(fa.chain([(0, 0, 0.02), el, wr], [0.064, 0.040, 0.030], 0.022))
        fa.add(fa.ellipsoid((el[0], el[1] - 0.018, el[2]), (0.042, 0.044, 0.044)), 0.016)
        # Palm + 5 long trembling spread fingers oriented to shield face when raised!
        fa.add(fa.ellipsoid((wr[0], wr[1] + 0.04, wr[2] - 0.03), (0.044, 0.054, 0.026)), 0.012)
        for fi, (ox, oy, oz) in enumerate([
            (-s * 0.058, 0.06, 0.015),
            (-s * 0.032, 0.135, -0.025),
            (-s * 0.004, 0.155, -0.038),
            (s * 0.024, 0.140, -0.034),
            (s * 0.046, 0.115, -0.026),
        ]):
            p0 = (wr[0] + ox * 0.35, wr[1] + 0.05, wr[2] - 0.02)
            pm = (wr[0] + ox * 0.72, wr[1] + 0.05 + oy * 0.55, wr[2] - 0.02 + oz * 0.45 + 0.012)
            p1 = (wr[0] + ox, wr[1] + 0.05 + oy, wr[2] - 0.02 + oz)
            fa.add(fa.chain([p0, pm, p1], [0.012, 0.0095, 0.006], 0.006), 0.010)
        fa.noise(0.004, 24.0, seed=610 + (0 if s < 0 else 1))
        arm_tint = lambda co, no: np.tile([0.96, 0.86, 0.78], (len(co), 1)) * (0.48 + 0.52 * np.clip(co[:, 1] / 0.52, 0, 1))[:, None]
        fa.to_object(f"WallBlob_Arm{tag}", 680, flesh_mat, col, loc=sh_loc, uv_scale=2.3,
                     tint=arm_tint, ao_strength=0.92, cavity_boost=0.45)

    # -----------------------------------------------------------------------
    # 5. WallBlob_ArmExtra — Stunted Fused Third Forearm clutching weakly at its lower flank
    # -----------------------------------------------------------------------
    fe = Field((-0.18, -0.08, -0.34), (0.20, 0.38, 0.14), 0.008)
    fe.add(fe.chain([(0, 0, 0), (0.04, 0.14, -0.10), (0.10, 0.24, -0.16)], [0.042, 0.028, 0.022], 0.016))
    fe.add(fe.ellipsoid((0.11, 0.27, -0.17), (0.032, 0.038, 0.022)), 0.010)
    for ox, oy, oz in [(-0.025, 0.07, -0.01), (0.0, 0.09, -0.02), (0.025, 0.08, -0.02), (0.042, 0.06, -0.015)]:
        fe.add(fe.capsule((0.11, 0.27, -0.17), (0.11 + ox, 0.27 + oy, -0.17 + oz), 0.008, 0.0045), 0.007)
    fe.noise(0.0035, 26.0, seed=615)
    ex_tint = lambda co, no: np.tile([0.92, 0.80, 0.72], (len(co), 1))
    fe.to_object("WallBlob_ArmExtra", 340, flesh_mat, col, loc=(-0.26, 0.44, 0.44), uv_scale=2.5,
                 tint=ex_tint, ao_strength=0.90, cavity_boost=0.42)


def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    reset_scene()

    mats = {
        "amalgam_flesh": make_ps1_material("WB_AmalgamFlesh", tex_amalgam_flesh(), roughness=0.26, metallic=0.04, use_vcol=True),
        "tar_hernia": make_ps1_material("WB_TarHernia", tex_tar_hernia(), roughness=0.14, metallic=0.06, use_vcol=True),
    }

    col = make_collection("GreenWallBlob")
    print("[WALL BLOB] Sculpting pitiful wall-trapped flesh amalgam...")
    build_wall_blob(col, mats)

    for o in col.all_objects:
        if o.type == 'MESH' and "Col" not in o.data.color_attributes:
            paint_gradient_vcol(o, z_min=0.0, z_max=1.5, bottom_mul=0.65, top_mul=1.0)

    out_assets = os.path.join(ASSETS_DIR, "green_wall_blob.glb")
    out_public = os.path.join(PUBLIC_MODELS_DIR, "green_wall_blob.glb")
    export_collection_glb(col, out_assets)
    shutil.copy2(out_assets, out_public)
    print(f"[EXPORTED] {out_public}")


if __name__ == "__main__":
    main()
