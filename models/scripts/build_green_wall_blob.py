"""
Sea of Reeds (SCP-093): Green Bunker Pitiful Wall-Trapped Flesh Blob (green_wall_blob.glb)
==========================================================================================
Sculpts a deeply tragic, gruesome amalgamated-people entity oozing directly OUT OF the
bunker's South concrete Ethernet wall port (mounted at Z = 1.26m above the bunker floor!):
  - WallBlob_PortPlug     : Pivoted at (0, 0, 1.26) — torn flared amber-tar breach hugging
                            the concrete around the 0.14m Ethernet socket
  - WallBlob_DripCurtain  : Pivoted at (0, 0, 1.26) — organic flat wall-hugging viscous tar
                            runnels streaming down the concrete wall into a floor puddle (Z=0)
                            plus thin stretched saliva/mucus strands dripping off the body
  - WallBlob_Body         : Pivoted at (0, 0, 1.26) — organically tapered, pinched umbilical
                            flesh stalk squeezing out of the socket into a hunched, emaciated,
                            gravity-sagging amalgam torso with clear collarbones, curved ribs,
                            3 agonized fused faces & 2 desperate hands pressing under wet skin
  - WallBlob_HeadMain     : Pivoted at (0.02, 0.38, 1.28) — long strained sinewy neck & gaunt
                            weeping human skull framed right at player eye level
  - WallBlob_ArmL / R     : Pivoted at chest shoulders — emaciated knobby human arms &
                            5-fingered hands that curl up to hide its faces from sight & light
  - WallBlob_ArmExtra     : Stunted fused third forearm twitching weakly against its flank

Coordinate Convention:
  Blender wall plane = Y=0, floor = Z=0, Ethernet port = (0, 0, 1.26), protrudes along +Y.
  In Three.js (tx=bx, ty=bz, tz=-by): wall = Z=0, floor = Y=0, port = (0, 1.26, 0),
  protrudes cleanly into bunker along -Z!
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
    quantize_ps1,
    reset_scene,
)
from sdf_sculpt import Field

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
ASSETS_DIR = os.path.join(PROJECT_ROOT, "models", "assets")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models")

PORT_Z = 1.26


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


def tex_amalgam_flesh(w=128, h=128, seed=9601):
    """Stark gaunt corpse-pale ash-tallow skin marbled with livor bruising, dark veins & coagulated dried-blood tar."""
    n1 = (
        _periodic_noise(w, h, seed, 4) * 0.44
        + _periodic_noise(w, h, seed + 1, 10) * 0.32
        + _periodic_noise(w, h, seed + 2, 24) * 0.16
        + _periodic_noise(w, h, seed + 3, 56) * 0.08
    )
    v1 = np.abs(_periodic_noise(w, h, seed + 11, 8) - 0.5)
    v2 = np.abs(_periodic_noise(w, h, seed + 12, 20) - 0.5)
    veins = np.clip(1.0 - (v1 * 0.68 + v2 * 0.42) * 18.0, 0, 1) ** 1.6
    bruise = np.clip((_periodic_noise(w, h, seed + 17, 5) - 0.50) * 2.5, 0, 1)
    ichor_streak = np.clip(
        (_periodic_noise(w, h, seed + 21, 5) * 0.60 + _periodic_noise(w, h, seed + 22, 16) * 0.40 - 0.58) * 3.2,
        0, 1
    )
    # Starker pale cadaverous bone-ash skin so trapped ribs & faces read vividly against dark tar!
    r = 0.62 + (n1 - 0.5) * 0.15 - bruise * 0.18 - veins * 0.24
    g = 0.58 + (n1 - 0.5) * 0.14 - bruise * 0.20 - veins * 0.26
    b = 0.52 + (n1 - 0.5) * 0.13 - bruise * 0.14 - veins * 0.22
    # Dried-blood / black-tar smears clinging to folds
    r = r * (1.0 - ichor_streak * 0.78) + 0.10 * ichor_streak * 0.78
    g = g * (1.0 - ichor_streak * 0.88) + 0.025 * ichor_streak * 0.88
    b = b * (1.0 - ichor_streak * 0.90) + 0.022 * ichor_streak * 0.90
    rgb = np.stack([r, g, b], -1)
    return quantize_ps1(np.dstack([np.clip(rgb, 0.012, 1.0), np.ones((h, w))]).astype(np.float32), levels=16)


def tex_tar_hernia(w=128, h=128, seed=9611):
    """Dark coagulated dried-blood & black-tar ichor (matte-viscous PS1 dread, NO glossy chocolate syrup!)."""
    n1 = (
        _periodic_noise(w, h, seed, 5) * 0.46
        + _periodic_noise(w, h, seed + 1, 13) * 0.34
        + _periodic_noise(w, h, seed + 2, 32) * 0.20
    )
    swirl = _periodic_noise(w, h, seed + 7, 7) * 0.60 + _periodic_noise(w, h, seed + 8, 19) * 0.40
    clot = np.clip((0.52 - _periodic_noise(w, h, seed + 14, 9)) * 2.8, 0, 1)
    # Near-black soot-tar marbled with dark coagulated dried arterial crimson-rust
    r = 0.095 + swirl * 0.11 + (n1 - 0.5) * 0.06 - clot * 0.065
    g = 0.024 + swirl * 0.028 + (n1 - 0.5) * 0.02 - clot * 0.016
    b = 0.022 + swirl * 0.024 + (n1 - 0.5) * 0.018 - clot * 0.014
    rgb = np.stack([r, g, b], -1)
    return quantize_ps1(np.dstack([np.clip(rgb, 0.008, 1.0), np.ones((h, w))]).astype(np.float32), levels=12)


def build_wall_blob(col, mats):
    flesh_mat = mats["amalgam_flesh"]
    tar_mat = mats["tar_hernia"]

    # -----------------------------------------------------------------------
    # 1. WallBlob_PortPlug — Flared organic amber-tar breach right on the Ethernet port!
    #    Origin = (0, 0, PORT_Z). Visible pre-trigger as a small pulsing blister inside the jack!
    # -----------------------------------------------------------------------
    fp = Field((-0.44, -0.05, -0.46), (0.44, 0.28, 0.40), 0.0115)
    # Central wet bulging tar collar hugging the wall around the rectangular socket
    fp.add(fp.ellipsoid((0.0, 0.03, -0.02), (0.24, 0.14, 0.25)))
    # Asymmetric spreading tar lobes smeared flat across the white concrete
    for ax, az, rx, ry, rz in [
        (-0.18, 0.08, 0.14, 0.055, 0.12),
        (0.19, 0.05, 0.15, 0.055, 0.13),
        (-0.20, -0.14, 0.15, 0.060, 0.16),
        (0.17, -0.16, 0.14, 0.058, 0.15),
        (0.02, 0.18, 0.13, 0.050, 0.10),
        (-0.02, -0.24, 0.18, 0.065, 0.15),
    ]:
        fp.add(fp.ellipsoid((ax, 0.015, az), (rx, ry, rz)), 0.09)
    # Dark bruised throat cavity inside the socket
    fp.mark_dark(fp.ellipsoid((0.0, 0.04, 0.0), (0.14, 0.12, 0.16)))
    # Clip cleanly flush with wall plane (Y < 0)
    fp.cut(fp.box((0, -0.45, 0), (1.4, 0.45, 1.4)), 0.012)
    fp.noise(0.009, 18.0, seed=600)

    def plug_tint(co, no):
        r = np.hypot(co[:, 0], co[:, 2])
        t = np.clip(co[:, 1] / 0.16, 0.0, 1.0)
        core = np.array([0.16, 0.05, 0.045], dtype=np.float32)
        lip = np.array([0.42, 0.15, 0.13], dtype=np.float32)
        edge = np.clip(r / 0.36, 0.0, 1.0)[:, None]
        return (core[None, :] * (1.0 - t[:, None]) + lip[None, :] * t[:, None]) * (1.0 - edge * 0.48)

    fp.to_object("WallBlob_PortPlug", 920, tar_mat, col, loc=(0.0, 0.0, PORT_Z), uv_scale=2.2,
                 smooth=False, tint=plug_tint, ao_strength=0.96, cavity_boost=0.55, dark_strength=0.98)

    # -----------------------------------------------------------------------
    # 2. WallBlob_DripCurtain — Flat wall-hugging viscous tar trails streaming DOWN from port to floor!
    #    Origin = (0, 0, PORT_Z). Zero vertical pipe legs — hugs the concrete wall + thin mucus strands!
    # -----------------------------------------------------------------------
    fd = Field((-0.62, -0.05, -PORT_Z - 0.04), (0.62, 0.64, 0.12), 0.016)
    # Organic meandering flat wall-hugging tar streams trickling down the concrete face (Y ~ 0.005..0.03)
    wall_streams = [
        # Center thick primary flow widening into floor pool
        [(0.0, 0.02, -0.02), (-0.03, 0.018, -0.34), (0.02, 0.016, -0.72), (-0.01, 0.022, -1.04), (0.0, 0.09, -PORT_Z + 0.03)],
        # Left winding trickle
        [(-0.14, 0.018, -0.08), (-0.19, 0.015, -0.40), (-0.16, 0.014, -0.78), (-0.21, 0.020, -1.08), (-0.24, 0.10, -PORT_Z + 0.03)],
        # Right winding trickle
        [(0.15, 0.018, -0.06), (0.21, 0.015, -0.44), (0.18, 0.014, -0.84), (0.20, 0.018, -1.10), (0.22, 0.09, -PORT_Z + 0.03)],
        # Outer thin halting wall dribbles (don't even reach floor — stops mid-wall like real thick tar!)
        [(-0.27, 0.012, -0.14), (-0.31, 0.010, -0.48), (-0.29, 0.012, -0.74)],
        [(0.28, 0.012, -0.12), (0.33, 0.010, -0.42), (0.30, 0.012, -0.66)],
        [(-0.08, 0.014, -0.10), (-0.09, 0.012, -0.52), (-0.11, 0.014, -0.88)],
    ]
    for si, pts in enumerate(wall_streams):
        if si < 3:
            rads = [0.052, 0.032, 0.024, 0.028, 0.055][:len(pts)]
        else:
            rads = [0.028, 0.018, 0.022][:len(pts)]
        fd.add(fd.chain(pts, rads, 0.036), 0.045)

    # Just TWO delicate, taut hourglass-pinched saliva/tar threads dripping from the sagging belly into the floor puddle
    fd.add(fd.chain([(-0.08, 0.28, -0.48), (-0.06, 0.26, -0.84), (-0.05, 0.28, -PORT_Z + 0.04)],
                    [0.026, 0.011, 0.028], 0.025), 0.035)
    fd.add(fd.chain([(0.10, 0.26, -0.46), (0.12, 0.24, -0.82), (0.11, 0.26, -PORT_Z + 0.04)],
                    [0.024, 0.010, 0.026], 0.025), 0.035)

    # Flat glistening coagulated dark amber puddle spreading organically on the white bunker floor beneath the port
    fd.add(fd.ellipsoid((0.0, 0.24, -PORT_Z + 0.018), (0.48, 0.30, 0.048)), 0.09)
    fd.add(fd.ellipsoid((-0.28, 0.34, -PORT_Z + 0.014), (0.22, 0.18, 0.036)), 0.07)
    fd.add(fd.ellipsoid((0.28, 0.30, -PORT_Z + 0.014), (0.20, 0.17, 0.034)), 0.07)
    fd.add(fd.ellipsoid((0.04, 0.44, -PORT_Z + 0.012), (0.18, 0.15, 0.030)), 0.07)

    # Clip flush against wall (Y < 0) and floor (Z < -PORT_Z)
    fd.cut(fd.box((0, -0.45, -0.60), (1.8, 0.45, 1.8)), 0.012)
    fd.cut(fd.box((0, 0.35, -PORT_Z - 0.45), (1.8, 1.5, 0.45)), 0.012)
    fd.noise(0.008, 17.0, seed=601)

    def drip_tint(co, no):
        t = np.clip((co[:, 1] - 0.015) / 0.28, 0.0, 1.0)
        low = np.array([0.16, 0.055, 0.050], dtype=np.float32)
        high = np.array([0.44, 0.16, 0.14], dtype=np.float32)
        return low[None, :] * (1.0 - t[:, None]) + high[None, :] * t[:, None]

    fd.to_object("WallBlob_DripCurtain", 1400, tar_mat, col, loc=(0.0, 0.0, PORT_Z), uv_scale=2.0,
                 smooth=False, tint=drip_tint, ao_strength=0.96, cavity_boost=0.52, dark_strength=0.95)

    # -----------------------------------------------------------------------
    # 3. WallBlob_Body — Organically Tapered, Hunched, Gravity-Sagging Amalgam Torso!
    #    Origin = (0, 0, PORT_Z). Pinched conical membrane inside the Ethernet socket flaring
    #    into a gaunt hunched human chest, protruding ribcage & sagging asymmetric lower mass!
    #    (NO boxy square pillow, NO separate back pegs, NO belly-button hole!)
    # -----------------------------------------------------------------------
    fb = Field((-0.52, -0.06, -0.64), (0.52, 0.72, 0.36), 0.0110)

    # Smooth conical umbilical stalk & flared fleshy webbing pulling out of the Ethernet socket!
    fb.add(fb.chain([(0.0, 0.01, 0.0), (0.0, 0.16, -0.06), (0.0, 0.34, -0.14)], [0.18, 0.24, 0.26], 0.09))
    # Flared stretched membrane folds smoothly bridging back to the wall collar (NOT separate pegs!)
    for p0, p1, r0, r1 in [
        ((-0.24, 0.01, 0.12), (-0.22, 0.26, 0.06), 0.085, 0.065),
        ((0.25, 0.01, 0.08), (0.23, 0.26, 0.02), 0.085, 0.065),
        ((-0.22, 0.01, -0.18), (-0.18, 0.28, -0.28), 0.090, 0.070),
        ((0.22, 0.01, -0.20), (0.18, 0.28, -0.32), 0.088, 0.068),
        ((0.0, 0.01, -0.28), (0.0, 0.28, -0.42), 0.095, 0.072),
    ]:
        fb.add(fb.capsule(p0, p1, r0, r1), 0.10)

    # Hunched emaciated upper human thorax (broad uneven shoulders tapering down to a narrower gaunt waist!)
    fb.add(fb.ellipsoid((0.0, 0.32, -0.04), (0.31, 0.26, 0.24)), 0.10)
    # Asymmetric crooked hunched shoulders
    fb.add(fb.ellipsoid((-0.27, 0.28, 0.08), (0.145, 0.135, 0.135)), 0.09)
    fb.add(fb.ellipsoid((0.28, 0.26, 0.03), (0.140, 0.130, 0.128)), 0.09)
    # Narrower starved mid-torso tapering into an asymmetrical heavy sagging lower gut-sac
    fb.add(fb.ellipsoid((-0.07, 0.34, -0.30), (0.25, 0.25, 0.22)), 0.11)
    fb.add(fb.ellipsoid((0.11, 0.31, -0.38), (0.22, 0.22, 0.20)), 0.11)
    fb.add(fb.ellipsoid((-0.02, 0.29, -0.48), (0.16, 0.16, 0.14)), 0.10)

    # Prominent bowed clavicles + hollow throat notch
    for s in (-1, 1):
        fb.add(fb.chain(
            [(0.0, 0.50, 0.10), (s * 0.13, 0.47, 0.12), (s * 0.26, 0.33, 0.07)],
            [0.017, 0.019, 0.016], 0.014
        ), 0.022)
    fb.cut(fb.ellipsoid((0.0, 0.53, 0.12), (0.048, 0.042, 0.036)), 0.022)

    # 5 pairs of stark protruding arched human ribs wrapping around the gaunt chest!
    for ri in range(5):
        rz = -0.20 + ri * 0.050
        w_rib = 0.275 - ri * 0.008 if ri < 2 else 0.265
        for s in (-1, 1):
            fb.add(fb.chain(
                [(0.01, 0.565 - abs(ri - 2) * 0.014, rz + 0.010),
                 (s * (w_rib * 0.72), 0.505, rz),
                 (s * w_rib, 0.36, rz - 0.018)],
                [0.018, 0.022, 0.016], 0.014
            ), 0.018)
    # Starved sunken hollow below sternum + deep intercostal rib shadow
    fb.cut(fb.ellipsoid((0.0, 0.60, -0.26), (0.098, 0.058, 0.062)), 0.035)
    fb.mark_dark(fb.ellipsoid((0.0, 0.55, -0.26), (0.082, 0.048, 0.050)))

    # Knotted crooked secondary spine ridge bulging up the left shoulder flank
    for vi in range(5):
        vz = -0.34 + vi * 0.080
        vx = -0.31 + math.sin(vi * 0.7) * 0.020
        fb.add(fb.ellipsoid((vx, 0.36 - vi * 0.014, vz), (0.025, 0.028, 0.024)), 0.016)

    # THREE UNMISTAKABLE, DEEPLY CARVED AGONIZED HUMAN FACES pressed out through the taut skin!
    # Face 1: Weeping agonized face emerging from left upper chest/shoulder
    fb.press_face((-0.21, 0.49, 0.02), (-0.36, 0.90, 0.12), 0.22, scream=1.0, roll=0.42, relief=1.34)
    # Face 2: Upside-down gasping drowned face in lower right sagging belly sac
    fb.press_face((0.15, 0.50, -0.36), (0.28, 0.93, -0.16), 0.21, scream=1.05, roll=2.84, relief=1.32)
    # Face 3: Smaller gaunt contorted face pressed near upper right shoulder
    fb.press_face((0.23, 0.44, 0.08), (0.46, 0.86, 0.16), 0.18, scream=0.92, roll=-0.36, relief=1.18)

    # TWO DESPERATE TRAPPED HANDS tenting the taut wet membrane from INSIDE!
    fb.press_hand((-0.09, 0.56, -0.32), (-0.18, 0.96, -0.16), 0.19, roll=-0.30, splay=1.18)
    fb.press_hand((0.09, 0.56, -0.08), (0.14, 0.97, 0.06), 0.16, roll=0.44, splay=1.10)

    # Clip back cleanly behind concrete wall face (Y < 0)
    fb.cut(fb.box((0, -0.46, -0.10), (1.6, 0.46, 1.6)), 0.015)
    fb.noise(0.0080, 20.0, seed=602)

    def body_tint(co, no):
        # Wall root darkens into coagulated black-crimson tar; protruding ribs & trapped faces read stark gaunt pale!
        front = np.clip((co[:, 1] - 0.10) / 0.36, 0.0, 1.0) ** 0.65
        tar = np.array([0.14, 0.055, 0.052], dtype=np.float32)
        pale = np.array([0.98, 0.94, 0.89], dtype=np.float32)
        sag = np.clip((-co[:, 2] - 0.22) / 0.36, 0.0, 1.0)[:, None]
        col_out = tar[None, :] * (1.0 - front[:, None]) + pale[None, :] * front[:, None]
        return col_out * (1.0 - sag * 0.20)

    fb.to_object("WallBlob_Body", 3400, flesh_mat, col, loc=(0.0, 0.0, PORT_Z), uv_scale=2.0,
                 smooth=False, tint=body_tint, ao_strength=1.02, cavity_boost=0.64, dark_strength=0.99)

    # -----------------------------------------------------------------------
    # 4. WallBlob_HeadMain — Long Sinewy Neck & Haunting Gaunt Weeping Skull
    #    Origin = (0.01, 0.38, PORT_Z + 0.06) — emerges naturally from hunched upper chest at eye level!
    # -----------------------------------------------------------------------
    fh = Field((-0.18, -0.14, -0.14), (0.18, 0.34, 0.36), 0.0060)
    # Strained twisted neck + protruding sternocleidomastoid tendons & windpipe
    fh.add(fh.chain([(0.0, -0.06, -0.08), (0.008, 0.04, 0.02), (0.012, 0.12, 0.11)], [0.066, 0.046, 0.054], 0.024))
    for s in (-1, 1):
        fh.add(fh.capsule((s * 0.040, -0.02, -0.06), (s * 0.026, 0.09, 0.07), 0.015, 0.011), 0.012)
    # Elongated gaunt cranium tilted forward/downward in shame
    fh.add(fh.ellipsoid((0.012, 0.135, 0.185), (0.092, 0.114, 0.126), rot_x=-0.18), 0.032)
    # Unhinged slack weeping lower jaw
    fh.add(fh.ellipsoid((0.012, 0.180, 0.058), (0.056, 0.072, 0.084), rot_x=0.16), 0.028)
    # Furrowed agonized brow ridge + distinct gaunt nasal bridge
    fh.add(fh.ellipsoid((0.012, 0.228, 0.212), (0.074, 0.024, 0.020)), 0.014)
    fh.add(fh.capsule((0.012, 0.236, 0.192), (0.012, 0.264, 0.136), 0.014, 0.015), 0.010)
    # Sharp gaunt cheekbones + deep sunken orbital hollows & starved cheeks
    for s in (-1, 1):
        fh.add(fh.ellipsoid((0.012 + s * 0.064, 0.208, 0.142), (0.026, 0.026, 0.024)), 0.014)
        eye_c = (0.012 + s * 0.036, 0.242, 0.174)
        fh.cut(fh.ellipsoid(eye_c, (0.029, 0.040, 0.027)), 0.009)
        fh.mark_dark(fh.ellipsoid((eye_c[0], eye_c[1] - 0.014, eye_c[2]), (0.038, 0.046, 0.032)))
        fh.cut(fh.ellipsoid((0.012 + s * 0.076, 0.182, 0.094), (0.028, 0.034, 0.038)), 0.014)
        fh.cut(fh.ellipsoid((0.012 + s * 0.088, 0.172, 0.202), (0.022, 0.030, 0.032)), 0.014)
    # Cavernous slack weeping mouth void
    fh.cut(fh.ellipsoid((0.012, 0.244, 0.068), (0.032, 0.050, 0.056)), 0.009)
    fh.mark_dark(fh.ellipsoid((0.012, 0.218, 0.068), (0.040, 0.056, 0.062)))
    # Clinging wet flesh/tar tendrils dripping down temples
    for ox in (-0.078, 0.080):
        fh.add(fh.chain([(0.012 + ox, 0.14, 0.22), (0.012 + ox * 1.08, 0.16, 0.12), (0.012 + ox * 0.96, 0.17, 0.02)],
                        [0.015, 0.011, 0.006], 0.010), 0.012)
    fh.noise(0.0036, 32.0, seed=603)

    head_tint = lambda co, no: np.tile([0.98, 0.93, 0.88], (len(co), 1)) * (0.58 + 0.42 * np.clip((co[:, 1] + 0.04) / 0.28, 0, 1))[:, None]
    fh.to_object("WallBlob_HeadMain", 1320, flesh_mat, col, loc=(0.01, 0.38, PORT_Z + 0.06), uv_scale=2.5,
                 smooth=False, tint=head_tint, ao_strength=1.02, cavity_boost=0.64, dark_strength=0.99)

    # -----------------------------------------------------------------------
    # 5. WallBlob_ArmL & WallBlob_ArmR — Emaciated Articulated Arms for Shielding Its Face!
    # -----------------------------------------------------------------------
    for tag, s, sh_loc in (
        ("L", -1, (-0.28, 0.30, PORT_Z + 0.05)),
        ("R", 1, (0.29, 0.28, PORT_Z + 0.01)),
    ):
        fa = Field((-0.26, -0.10, -0.76), (0.26, 0.64, 0.14), 0.0078)
        el = (s * 0.085, 0.19, -0.35)
        wr = (-s * 0.045, 0.43, -0.57)
        fa.add(fa.chain([(0, 0, 0.02), (s * 0.045, 0.09, -0.16), el, (s * 0.02, 0.31, -0.47), wr],
                        [0.060, 0.036, 0.038, 0.032, 0.024], 0.020))
        fa.add(fa.ellipsoid((el[0], el[1] - 0.022, el[2]), (0.036, 0.040, 0.042)), 0.012)
        fa.add(fa.ellipsoid((wr[0] + s * 0.018, wr[1] - 0.01, wr[2] + 0.01), (0.022, 0.022, 0.022)), 0.008)
        fa.add(fa.ellipsoid((wr[0], wr[1] + 0.042, wr[2] - 0.030), (0.042, 0.052, 0.024)), 0.011)
        for fi, (ox, oy, oz) in enumerate([
            (-s * 0.060, 0.062, 0.018),
            (-s * 0.033, 0.142, -0.024),
            (-s * 0.004, 0.165, -0.038),
            (s * 0.025, 0.148, -0.034),
            (s * 0.048, 0.120, -0.025),
        ]):
            p0 = (wr[0] + ox * 0.34, wr[1] + 0.052, wr[2] - 0.020)
            pm = (wr[0] + ox * 0.70, wr[1] + 0.052 + oy * 0.56, wr[2] - 0.020 + oz * 0.44 + 0.014)
            p1 = (wr[0] + ox, wr[1] + 0.052 + oy, wr[2] - 0.020 + oz)
            fa.add(fa.chain([p0, pm, p1], [0.0115, 0.009, 0.0055], 0.0055), 0.009)
        fa.noise(0.0036, 26.0, seed=610 + (0 if s < 0 else 1))
        arm_tint = lambda co, no: np.tile([0.95, 0.90, 0.85], (len(co), 1)) * (0.44 + 0.56 * np.clip(co[:, 1] / 0.52, 0, 1))[:, None]
        fa.to_object(f"WallBlob_Arm{tag}", 840, flesh_mat, col, loc=sh_loc, uv_scale=2.4,
                     smooth=False, tint=arm_tint, ao_strength=0.98, cavity_boost=0.55)

    # -----------------------------------------------------------------------
    # 6. WallBlob_ArmExtra — Stunted Fused Third Forearm clutching weakly at its lower flank
    # -----------------------------------------------------------------------
    fe = Field((-0.18, -0.08, -0.34), (0.20, 0.40, 0.14), 0.0074)
    fe.add(fe.chain([(0, 0, 0), (0.04, 0.14, -0.10), (0.10, 0.25, -0.16)], [0.038, 0.025, 0.019], 0.015))
    fe.add(fe.ellipsoid((0.11, 0.28, -0.17), (0.029, 0.035, 0.019)), 0.009)
    for ox, oy, oz in [(-0.026, 0.075, -0.01), (0.0, 0.095, -0.02), (0.025, 0.085, -0.02), (0.044, 0.062, -0.015)]:
        fe.add(fe.capsule((0.11, 0.28, -0.17), (0.11 + ox, 0.28 + oy, -0.17 + oz), 0.0072, 0.0040), 0.0065)
    fe.noise(0.0032, 28.0, seed=615)
    ex_tint = lambda co, no: np.tile([0.92, 0.87, 0.82], (len(co), 1))
    fe.to_object("WallBlob_ArmExtra", 400, flesh_mat, col, loc=(-0.18, 0.39, PORT_Z - 0.34), uv_scale=2.5,
                 smooth=False, tint=ex_tint, ao_strength=0.96, cavity_boost=0.50)


def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    reset_scene()

    mats = {
        "amalgam_flesh": make_ps1_material("WB_AmalgamFlesh", tex_amalgam_flesh(), roughness=0.82, metallic=0.0, use_vcol=True),
        "tar_hernia": make_ps1_material("WB_TarHernia", tex_tar_hernia(), roughness=0.68, metallic=0.02, use_vcol=True),
    }

    col = make_collection("GreenWallBlob")
    print("[WALL BLOB] Sculpting refined port-oozing flesh amalgam...")
    build_wall_blob(col, mats)

    for o in col.all_objects:
        if o.type == 'MESH' and "Col" not in o.data.color_attributes:
            paint_gradient_vcol(o, z_min=0.0, z_max=1.6, bottom_mul=0.62, top_mul=1.0)

    out_assets = os.path.join(ASSETS_DIR, "green_wall_blob.glb")
    out_public = os.path.join(PUBLIC_MODELS_DIR, "green_wall_blob.glb")
    export_collection_glb(col, out_assets)
    shutil.copy2(out_assets, out_public)
    print(f"[EXPORTED] {out_public}")


if __name__ == "__main__":
    main()
