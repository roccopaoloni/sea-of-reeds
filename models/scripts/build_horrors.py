"""
Sea of Reeds (SCP-093) — Shared Nightmare Horror Entities Sculptor (Blender 5.3+)
================================================================================
Sculpts high-craft PS1-dithered organic horror anatomy shared across Levels Blue,
Green, and Violet:
  1. watcher_horror.glb      — Emaciated stooped void-humanoid with sunken orbital
                               hollows, jutting clavicles/spine, tattered frayed
                               shroud hem, and long spindly 5-fingered clawed arms
                               (separate Body, Head, ArmL, ArmR pivots!).
  2. green_unclean_torso.glb — Grotesque half-body crawling Unclean with sculpted
                               sunken ribcage, protruding spinal vertebrae, ragged
                               severed lower abdomen with viscera tendrils,
                               stretched-skin sealed-feature oval head, and
                               3-segment sinewy elastic arms with 5-fingered
                               splayed grasping hands!
  3. violet_unclean_torso.glb — Same horrific Unclean sculpt with V_Unclean_* node
                               names & dripping brown gel globs for Level Violet.
  4. blue_unclean_colossus.glb — Towering hunched mist-shrouded Blue Test colossus
                               with sculpted sunken ribs, dorsal vertebrae ridge,
                               stubby grasping arms, and pivoted featureless head.

Run headless:
  blender --background --python models/scripts/build_horrors.py
"""
import os
import sys
import math
import random
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    reset_scene,
    make_collection,
    create_mesh_obj,
    add_cyl,
    make_ps1_material,
    _hash_noise,
    paint_gradient_vcol,
    export_collection_glb,
    add_light,
    render_shot,
)

PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
ASSETS_DIR = os.path.join(PROJECT_ROOT, "models", "assets")
BLEND_DIR = os.path.join(PROJECT_ROOT, "models", "blend")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models")
HORROR_REF_DIR = os.path.join(PROJECT_ROOT, "docs", "reference", "horrors")


# ---------------------------------------------------------------------------
# Procedural Horror Textures (Stretched Mottled Flesh, Dark Viscera, Void Ash)
# ---------------------------------------------------------------------------

def tex_horror_flesh(w=128, h=128, seed=9311):
    """Taut stretched mottled pale-gray/sickly-ochre skin with dark veins, pores & amber seepage."""
    n1 = _hash_noise(w, h, seed, 6) * 0.55 + _hash_noise(w, h, seed + 1, 2) * 0.45
    n2 = _hash_noise(w, h, seed + 17, 4)
    vein = np.abs(_hash_noise(w, h, seed + 31, 3) - 0.5)
    vein_mask = np.clip(1.0 - vein * 18.0, 0.0, 1.0)
    ys = np.linspace(0, 1, h)[:, None]
    drip = np.clip((1.0 - ys) * 1.45 - n2 * 0.65, 0.0, 1.0)

    r = np.clip(0.38 + (n1 - 0.5) * 0.16 - vein_mask * 0.11 - drip * 0.16, 0.06, 0.80)
    g = np.clip(0.35 + (n1 - 0.5) * 0.14 - vein_mask * 0.12 - drip * 0.18, 0.05, 0.76)
    b = np.clip(0.31 + (n2 - 0.5) * 0.13 - vein_mask * 0.07 - drip * 0.21, 0.04, 0.72)

    img = np.zeros((h, w, 4), dtype=np.float32)
    img[:, :, 0] = r
    img[:, :, 1] = g
    img[:, :, 2] = b
    img[:, :, 3] = 1.0
    return img


def tex_horror_viscera(w=64, h=64, seed=9322):
    """Glistening dark amber-brown coagulated gel & torn tissue."""
    n1 = _hash_noise(w, h, seed, 5) * 0.6 + _hash_noise(w, h, seed + 2, 2) * 0.4
    n2 = _hash_noise(w, h, seed + 9, 10)
    img = np.zeros((h, w, 4), dtype=np.float32)
    img[:, :, 0] = np.clip(0.24 + n1 * 0.14 + n2 * 0.06, 0.06, 0.50)
    img[:, :, 1] = np.clip(0.11 + n1 * 0.08 + n2 * 0.03, 0.03, 0.28)
    img[:, :, 2] = np.clip(0.05 + n1 * 0.04, 0.01, 0.16)
    img[:, :, 3] = 1.0
    return img


def tex_watcher_shroud(w=64, h=64, seed=9333):
    """Deep achromatic charcoal-void cloth/skin grain with subtle vertical streak grime."""
    n1 = _hash_noise(w, h, seed, 4)
    ys = np.linspace(0, 1, h)[:, None]
    streak = _hash_noise(w, h, seed + 5, 12) * 0.04
    v = np.clip(0.04 + n1 * 0.05 + streak + ys * 0.02, 0.01, 0.16)
    img = np.zeros((h, w, 4), dtype=np.float32)
    img[:, :, 0] = v
    img[:, :, 1] = v
    img[:, :, 2] = v * 1.04
    img[:, :, 3] = 1.0
    return img


# ---------------------------------------------------------------------------
# 1. NIGHTMARE WATCHER SCULPT (watcher_horror.glb)
# ---------------------------------------------------------------------------

def build_watcher_horror(mats, col):
    """
    Emaciated, unnaturally tall (~2.08m), stooped void-humanoid facing +Y in Blender
    (-Z in Three.js). Four cleanly pivoted parts:
      - Watcher_Body : hunched torso, jutting clavicles/scapulae, dorsal spine ridge,
                       clinging tattered shroud with jagged frayed hem strips.
      - Watcher_Head : pivoted at neck (0, 0.06, 1.72) — elongated gaunt skull-like
                       featureless face with deep sunken orbital hollows & gaunt cheeks.
      - Watcher_ArmL : pivoted at left shoulder (-0.23, 0.02, 1.54) — long spindly
                       crooked arm + splayed 5-fingered elongated bony claws.
      - Watcher_ArmR : pivoted at right shoulder (+0.23, 0.02, 1.54) — mirror claw arm.
    """
    shroud = mats["watcher"]

    # --- A. Stooped Emaciated Body + Tattered Shroud Hem (24 radial segs x 16 rings) ---
    bm_body = bmesh.new()
    segs = 24
    # (z, y_shift, rx, ry, pinch_chest, ragged_amp)
    profile = [
        (0.00, -0.02, 0.21, 0.14, 0.0, 0.055),   # frayed irregular hem dragging near ground
        (0.18, -0.02, 0.19, 0.13, 0.0, 0.042),
        (0.42, -0.01, 0.175, 0.12, 0.0, 0.022),
        (0.70, -0.01, 0.160, 0.115, 0.0, 0.012),
        (0.95, 0.00, 0.138, 0.105, 0.04, 0.006), # emaciated pinched waist
        (1.14, 0.01, 0.155, 0.112, 0.14, 0.004), # sunken hollow lower ribcage
        (1.30, 0.02, 0.182, 0.125, 0.16, 0.003), # bony ribcage flare
        (1.44, 0.04, 0.215, 0.132, 0.12, 0.002), # stooped upper chest
        (1.55, 0.05, 0.238, 0.135, 0.08, 0.000), # hunched broad bony shoulders
        (1.63, 0.04, 0.168, 0.112, 0.04, 0.000), # hunched trapezius / clavicle shelf
        (1.69, 0.05, 0.072, 0.074, 0.00, 0.000), # thin sinewy neck base
        (1.76, 0.06, 0.054, 0.058, 0.00, 0.000), # elongated forward-craned neck
    ]

    ring_verts = []
    for r_idx, (z, yc, rx, ry, rib_pinch, rag) in enumerate(profile):
        ring = []
        for s in range(segs):
            a = (2.0 * math.pi * s) / segs
            ca, sa = math.cos(a), math.sin(a)
            # Front = +Y (sa > 0), Back = -Y (sa < 0)
            # Carve sunken sternum hollow on front chest & protruding spine vertebrae along back!
            front_hollow = -0.024 * rib_pinch * max(0.0, sa) ** 3
            rib_ridges = 0.012 * rib_pinch * math.sin(z * 38.0) * (1.0 - abs(sa))
            spine_ridge = 0.032 * max(0.0, -sa) ** 6 * (0.5 + 0.5 * math.sin(z * 42.0)) if (1.0 < z < 1.66) else 0.0
            clavicle = 0.022 * max(0.0, sa) * abs(ca) if (1.50 < z < 1.60) else 0.0
            # Jagged vertical folds / tatters near the shroud hem
            hem_fold = rag * (math.sin(a * 5.0 + 0.4) * 0.6 + math.cos(a * 9.0 - 0.8) * 0.4)
            z_jag = -0.14 * max(0.0, math.sin(a * 7.0 + 0.6)) if r_idx == 0 else 0.0

            vx = ca * (rx + rib_ridges + hem_fold)
            vy = yc + sa * (ry + front_hollow + spine_ridge + clavicle + hem_fold * 0.6)
            vz = max(0.0, z + z_jag)
            ring.append(bm_body.verts.new((vx, vy, vz)))
        ring_verts.append(ring)

    for ri in range(len(ring_verts) - 1):
        r0, r1 = ring_verts[ri], ring_verts[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm_body.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    # Cap top & bottom cleanly
    bm_body.faces.new(list(reversed(ring_verts[0])))
    bm_body.faces.new(ring_verts[-1])

    # Add ragged hanging shroud tatters drifting off lower hips/hem
    for ti in range(6):
        ta = (2.0 * math.pi * ti) / 6.0 + 0.35
        tx = math.cos(ta) * 0.19
        ty = math.sin(ta) * 0.13
        ret_t = bmesh.ops.create_cube(bm_body, size=1.0)
        bmesh.ops.scale(bm_body, vec=Vector((0.035, 0.014, 0.42 + (ti % 3) * 0.11)), verts=ret_t["verts"])
        bmesh.ops.rotate(bm_body, cent=Vector((0, 0, 0)), matrix=Euler((0.08, 0.06, ta), 'XYZ').to_matrix(), verts=ret_t["verts"])
        bmesh.ops.translate(bm_body, verts=ret_t["verts"], vec=Vector((tx, ty, 0.24)))

    body_obj = create_mesh_obj("Watcher_Body", bm_body, shroud, col, smooth=True, uv_scale=1.5)
    paint_gradient_vcol(body_obj, z_min=0.0, z_max=1.8, bottom_mul=0.45, top_mul=1.0)

    # --- B. Gaunt Hollow-Socket Featureless Cranium (Watcher_Head, pivoted at neck (0, 0.06, 1.74)) ---
    bm_head = bmesh.new()
    bmesh.ops.create_uvsphere(bm_head, u_segments=24, v_segments=18, radius=1.0)
    for v in bm_head.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Elongate into an unnaturally gaunt skull-oval leaning slightly forward
        x *= 0.098
        y *= 0.118
        z *= 0.158
        # Narrow gaunt lower jaw / slack chin taper
        if z < -0.02:
            jaw_t = min(1.0, (-z - 0.02) / 0.14)
            x *= 1.0 - jaw_t * 0.36
            y *= 1.0 - jaw_t * 0.16
            if y > 0.02:
                # Subtle elongated slack-jaw stretch
                z -= jaw_t * 0.026
        # Carve DEEP sunken dark eye-socket hollows on front face (+Y) so light dies inside them!
        if y > 0.03:
            for ex in (-0.038, 0.038):
                d_eye = math.hypot((x - ex) / 0.030, (z - 0.024) / 0.028)
                if d_eye < 1.0:
                    indent = (1.0 - d_eye * d_eye) ** 1.5
                    y -= indent * 0.034
            # Subtle sharp cheekbones beneath sockets + gaunt sunken cheek hollows
            for cx in (-0.056, 0.056):
                d_cheek = math.hypot((x - cx) / 0.034, (z + 0.042) / 0.042)
                if d_cheek < 1.0:
                    y -= ((1.0 - d_cheek * d_cheek) ** 1.4) * 0.022
            # Subtle sealed nasal bridge ridge
            d_nose = math.hypot(x / 0.015, (z - 0.002) / 0.035)
            if d_nose < 1.0:
                y += (1.0 - d_nose * d_nose) * 0.012
            # Shallow stretched vertical hollow where a mouth should be (sealed shut!)
            d_mouth = math.hypot(x / 0.026, (z + 0.072) / 0.034)
            if d_mouth < 1.0:
                y -= (1.0 - d_mouth * d_mouth) * 0.016
        # Shift cranium up above neck pivot
        v.co = Vector((x, y + 0.015, z + 0.145))

    head_obj = create_mesh_obj("Watcher_Head", bm_head, shroud, col, loc=(0.0, 0.06, 1.74), smooth=True, uv_scale=2.4)
    paint_gradient_vcol(head_obj, z_min=1.65, z_max=2.08, bottom_mul=0.65, top_mul=1.0)

    # --- C. Long Spindly Crooked Arms + Splayed 5-Fingered Bony Claws (Watcher_ArmL / Watcher_ArmR) ---
    for sgn, tag in ((-1, "L"), (1, "R")):
        bm_arm = bmesh.new()
        # Local origin at shoulder joint (sgn*0.23, 0.03, 1.53); arm hangs ~1.02m down past knees!
        arm_spine = [
            (Vector((0.0, 0.0, 0.0)), 0.048),                 # shoulder cap
            (Vector((sgn * 0.035, 0.015, -0.22)), 0.034),     # gaunt upper arm
            (Vector((sgn * 0.058, -0.022, -0.44)), 0.038),    # knobby crooked elbow bent back
            (Vector((sgn * 0.042, 0.035, -0.68)), 0.028),     # long sinewy forearm
            (Vector((sgn * 0.026, 0.072, -0.84)), 0.024),     # twisted bony wrist
            (Vector((sgn * 0.022, 0.088, -0.92)), 0.034),     # narrow splayed palm
        ]
        n_s = 8
        a_rings = []
        for idx, (pt, rad) in enumerate(arm_spine):
            if idx < len(arm_spine) - 1:
                tang = (arm_spine[idx + 1][0] - pt).normalized()
            else:
                tang = (pt - arm_spine[idx - 1][0]).normalized()
            up_ref = Vector((1, 0, 0)) if abs(tang.x) < 0.8 else Vector((0, 1, 0))
            u_ax = tang.cross(up_ref).normalized()
            v_ax = tang.cross(u_ax).normalized()
            ring = []
            for s in range(n_s):
                ang = (2.0 * math.pi * s) / n_s
                rx = rad * (1.25 if idx == len(arm_spine) - 1 else 1.0)
                ry = rad * (0.65 if idx == len(arm_spine) - 1 else 1.0)
                p = pt + u_ax * (math.cos(ang) * rx) + v_ax * (math.sin(ang) * ry)
                ring.append(bm_arm.verts.new(p))
            a_rings.append(ring)
        for ri in range(len(a_rings) - 1):
            r0, r1 = a_rings[ri], a_rings[ri + 1]
            for s in range(n_s):
                sn = (s + 1) % n_s
                bm_arm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
        bm_arm.faces.new(list(reversed(a_rings[0])))
        bm_arm.faces.new(a_rings[-1])

        # Smooth rounded deltoid shoulder cap fusing arm organically into stooped body!
        ret_sh = bmesh.ops.create_uvsphere(bm_arm, u_segments=10, v_segments=8, radius=0.054)
        bmesh.ops.scale(bm_arm, vec=Vector((0.95, 0.90, 1.15)), verts=ret_sh["verts"])
        bmesh.ops.translate(bm_arm, verts=ret_sh["verts"], vec=Vector((0.0, 0.0, -0.01)))
        # Rounded bony palm mound seamlessly bridging wrist into all 5 finger roots
        ret_pm = bmesh.ops.create_uvsphere(bm_arm, u_segments=8, v_segments=6, radius=0.036)
        bmesh.ops.scale(bm_arm, vec=Vector((1.18, 0.68, 1.35)), verts=ret_pm["verts"])
        bmesh.ops.translate(bm_arm, verts=ret_pm["verts"], vec=Vector((sgn * 0.022, 0.088, -0.92)))

        # 5 Unnaturally Long Tapered Bony Fingers slightly curled inward like claws!
        palm_c = Vector((sgn * 0.022, 0.088, -0.92))
        finger_specs = [
            (-0.026 * sgn, 0.010, 0.145, 0.25),   # thumb
            (-0.016 * sgn, 0.015, 0.195, 0.10),   # index
            (0.000,        0.018, 0.220, 0.02),   # middle (longest!)
            (0.015 * sgn,  0.015, 0.205, -0.06),  # ring
            (0.026 * sgn,  0.008, 0.170, -0.14),  # pinky
        ]
        for fx, fy, flen, spread in finger_specs:
            f0 = palm_c + Vector((fx, fy, 0.018))  # anchored cleanly INSIDE palm mound!
            f1 = f0 + Vector((spread * 0.16 * sgn, 0.032, -flen * 0.52))
            f2 = f1 + Vector((spread * 0.10 * sgn - 0.028 * sgn, 0.010, -flen * 0.48))
            f_pts = [(f0, 0.011), (f1, 0.008), (f2, 0.0035)]
            f_rings = []
            for fi, (fp, fr) in enumerate(f_pts):
                ft = (f_pts[fi + 1][0] - fp).normalized() if fi < 2 else (fp - f_pts[fi - 1][0]).normalized()
                ur = Vector((1, 0, 0)) if abs(ft.x) < 0.8 else Vector((0, 1, 0))
                ua = ft.cross(ur).normalized()
                va = ft.cross(ua).normalized()
                frg = []
                for s in range(5):
                    ang = (2.0 * math.pi * s) / 5
                    frg.append(bm_arm.verts.new(fp + ua * (math.cos(ang) * fr) + va * (math.sin(ang) * fr)))
                f_rings.append(frg)
            for ri in range(2):
                r0, r1 = f_rings[ri], f_rings[ri + 1]
                for s in range(5):
                    sn = (s + 1) % 5
                    bm_arm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            bm_arm.faces.new(f_rings[-1])

        create_mesh_obj(f"Watcher_Arm{tag}", bm_arm, shroud, col, loc=(sgn * 0.202, 0.03, 1.51), smooth=True, uv_scale=2.0)


# ---------------------------------------------------------------------------
# 2. GROTESQUE SCULPTED UNCLEAN TORSO (Shared Builder for Green & Violet!)
# ---------------------------------------------------------------------------

def _add_tube_to_bmesh(bm, pts_rads, segs=8, cap_start=True, cap_end=True):
    """Append a smooth organic lofted tube into an existing bmesh."""
    rings = []
    for idx, (pt, rad_x, rad_y) in enumerate(pts_rads):
        if idx < len(pts_rads) - 1:
            tang = (pts_rads[idx + 1][0] - pt).normalized()
        else:
            tang = (pt - pts_rads[idx - 1][0]).normalized()
        up_ref = Vector((1, 0, 0)) if abs(tang.x) < 0.8 else Vector((0, 0, 1))
        u_ax = tang.cross(up_ref).normalized()
        v_ax = tang.cross(u_ax).normalized()
        ring = []
        for s in range(segs):
            a = (2.0 * math.pi * s) / segs
            p = pt + u_ax * (math.cos(a) * rad_x) + v_ax * (math.sin(a) * rad_y)
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    if cap_start:
        bm.faces.new(list(reversed(rings[0])))
    if cap_end:
        bm.faces.new(rings[-1])


def build_unclean_crawling_horror(mats, col, name_mode="green", add_gel_drips=True):
    """
    Grotesque, anatomically disturbing half-body crawling Unclean centered at (0,0,0),
    facing +Y in Blender (-Z in Three.js).
    name_mode == 'green'  -> TorsoBody, Head, ArmLeftUpper/Forearm/Hand, ArmRightUpper/Forearm/Hand
    name_mode == 'violet' -> V_Unclean_Torso, V_Unclean_Head, V_Unclean_Arm{Left,Right}_{Upper,Fore,Hand}
    """
    skin = mats["unclean_skin"]
    visc = mats["viscera"]

    def nm(key):
        if name_mode == "violet":
            return {
                "torso": "V_Unclean_Torso",
                "head": "V_Unclean_Head",
                "lu": "V_Unclean_ArmLeft_Upper",
                "lf": "V_Unclean_ArmLeft_Fore",
                "lh": "V_Unclean_ArmLeft_Hand",
                "ru": "V_Unclean_ArmRight_Upper",
                "rf": "V_Unclean_ArmRight_Fore",
                "rh": "V_Unclean_ArmRight_Hand",
                "visc": "V_Unclean_SeveredViscera",
                "drip": "V_Unclean_GelDrip",
            }[key]
        return {
            "torso": "TorsoBody",
            "head": "Head",
            "lu": "ArmLeftUpper",
            "lf": "ArmLeftForearm",
            "lh": "ArmLeftHand",
            "ru": "ArmRightUpper",
            "rf": "ArmRightForearm",
            "rh": "ArmRightHand",
            "visc": "SeveredViscera",
            "drip": "GelDrip",
        }[key]

    # --- A. Grotesque Sculpted Hunched Upper Torso (28 segs x 16 rings!) ---
    # Deeply sunken ribcage hollows, protruding dorsal spinal knobs, jutting collarbones,
    # and ragged abruptly severed lower waist (ZERO rear/hips/legs!).
    bm_t = bmesh.new()
    segs = 28
    # (y_center, z_center, rx, ry, tilt_x, rib_amt, spine_amt, rag_amt)
    t_spec = [
        (-5.1, 0.35, 2.8, 1.9, 0.50, 0.0, 0.2, 0.85),   # jagged severed lower abdomen stump
        (-4.3, 1.40, 3.6, 2.5, 0.45, 0.2, 0.4, 0.35),   # distended torn lower gut
        (-3.3, 2.80, 4.3, 2.9, 0.40, 0.7, 0.6, 0.00),   # floating lower ribs
        (-2.2, 4.40, 4.8, 3.3, 0.34, 1.0, 0.8, 0.00),   # deeply grooved ribcage
        (-1.0, 6.10, 5.4, 3.6, 0.28, 1.0, 0.9, 0.00),   # barrel chest & hollow sternum
        (0.1,  7.80, 6.2, 3.9, 0.22, 0.6, 1.0, 0.00),   # massive hunched chest/pec bulge
        (1.0,  9.30, 6.7, 4.1, 0.16, 0.2, 1.0, 0.00),   # colossal hunched shoulders/scapulae
        (1.6, 10.65, 5.6, 3.7, 0.12, 0.0, 0.9, 0.00),   # hunched muscular trapezius hump
        (2.0, 11.75, 4.0, 2.9, 0.08, 0.0, 0.6, 0.00),   # heavy collarbones & strained neck base
        (2.3, 12.65, 2.45, 2.15, 0.04, 0.0, 0.3, 0.00), # sinewy thick neck stalk
    ]
    rings = []
    for ri, (yc, zc, rx, ry, tilt, rib_a, sp_a, rag_a) in enumerate(t_spec):
        ring = []
        ct, st = math.cos(tilt), math.sin(tilt)
        for s in range(segs):
            a = (2.0 * math.pi * s) / segs
            ca, sa = math.cos(a), math.sin(a)
            # Front = +Y (sa > 0), Back = -Y (sa < 0)
            # Carve anatomical sunken rib grooves + sternum cleft on front/sides
            rib_wave = math.sin(zc * 2.55) * 0.38 * rib_a * (1.0 - 0.55 * abs(sa))
            sternum = -0.68 * rib_a * (max(0.0, sa) ** 4) * math.exp(-((ca * 2.8) ** 2))
            # Knobby protruding spinal vertebrae down the curved dorsal ridge!
            vertebra = (0.72 + 0.45 * math.sin(zc * 3.1)) * sp_a * (max(0.0, -sa) ** 8)
            # Jutting asymmetrical scapulae / shoulder blades on upper back
            scap = 0.62 * max(0.0, -sa) * math.exp(-((abs(ca) - 0.52) / 0.22) ** 2) if (7.2 < zc < 10.8) else 0.0
            # Clavicle ridges across front upper chest
            clav = 0.42 * max(0.0, sa) * math.sin(abs(ca) * math.pi) if (10.5 < zc < 12.1) else 0.0
            # Subtle organic lumpiness & torn-flesh jaggedness at severed lower waist
            lump = 0.22 * math.sin(a * 3.0 + zc * 0.8) + 0.14 * math.cos(a * 5.0 - zc * 1.1)
            rag_y = -rag_a * (0.65 + 0.55 * math.sin(a * 7.0 + 0.3) + 0.35 * math.cos(a * 11.0))

            lx = ca * (rx + rib_wave + lump)
            ly = sa * (ry + sternum + vertebra + scap + clav + lump * 0.7)
            # Tilt ring around local X
            wy = yc + ly * ct + rag_y
            wz = max(0.08, zc + ly * st)
            ring.append(bm_t.verts.new((lx, wy, wz)))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm_t.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    bm_t.faces.new(list(reversed(rings[0])))
    bm_t.faces.new(rings[-1])

    # Thick strained neck tendon cords connecting chest/clavicles up into skull base
    for sgn in (-1, 1):
        _add_tube_to_bmesh(
            bm_t,
            [
                (Vector((sgn * 1.65, 3.1, 10.2)), 0.52, 0.45),
                (Vector((sgn * 1.25, 2.95, 11.5)), 0.44, 0.38),
                (Vector((sgn * 0.95, 2.75, 12.8)), 0.36, 0.34),
            ],
            segs=7,
        )

    torso_obj = create_mesh_obj(nm("torso"), bm_t, skin, col, smooth=True, uv_scale=0.16)
    paint_gradient_vcol(torso_obj, z_min=0.0, z_max=13.0, bottom_mul=0.52, top_mul=1.0)

    # Trailing glistening torn viscera & coagulated brown-amber tendrils from severed waist!
    bm_visc = bmesh.new()
    for vi in range(7):
        vx = -2.4 + vi * 0.80
        vlen = 2.6 + (vi % 3) * 1.15
        _add_tube_to_bmesh(
            bm_visc,
            [
                (Vector((vx, -4.6, 0.85 + (vi % 2) * 0.35)), 0.42, 0.35),
                (Vector((vx * 1.08, -4.6 - vlen * 0.52, 0.38)), 0.30, 0.24),
                (Vector((vx * 1.15, -4.6 - vlen, 0.14)), 0.14, 0.10),
            ],
            segs=6,
        )
    create_mesh_obj(nm("visc"), bm_visc, visc, col, smooth=True, uv_scale=0.35)

    # --- B. Swollen Stretched-Skin Featureless Head (pivoted at neck (0, 2.4, 12.6)) ---
    # Still 100% canonically FEATURELESS (no eyes, no nose, no mouth), BUT sculpted with
    # terrifying taut stretched-flesh contours: subtle sunken pressure hollows where sockets
    # & sealed jaw sit beneath the smooth pale skin, asymmetrical cranial swelling & brow ridge!
    bm_h = bmesh.new()
    bmesh.ops.create_uvsphere(bm_h, u_segments=24, v_segments=18, radius=1.0)
    for v in bm_h.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Slightly oversized, unsettlingly elongated bloated oval cranium
        x *= 2.10
        y *= 2.55
        z *= 3.15
        # Subtle asymmetry & taut cranial bone ridges
        x += 0.12 * math.sin(z * 0.9 + y * 0.5)
        if z < -0.5:
            # Heavy slack sealed chin/jaw taper
            jt = min(1.0, (-z - 0.5) / 2.6)
            x *= 1.0 - jt * 0.24
            y += jt * 0.18 if y > 0 else 0.0
        if y > 0.6:
            # Faint smooth stretched-skin indentations where eye orbits & mouth are fused shut!
            for ex in (-0.82, 0.82):
                de = math.hypot((x - ex) / 0.68, (z - 0.55) / 0.55)
                if de < 1.0:
                    y -= ((1.0 - de * de) ** 1.6) * 0.42
            # Heavy smooth brow shelf bulging slightly over the sealed hollows
            db = math.hypot(x / 1.55, (z - 1.25) / 0.45)
            if db < 1.0:
                y += (1.0 - db * db) * 0.24
            # Faint stretched vertical depression where a mouth would stretch open
            dm = math.hypot(x / 0.72, (z + 1.15) / 0.92)
            if dm < 1.0:
                y -= ((1.0 - dm * dm) ** 1.6) * 0.34
        v.co = Vector((x, y + 1.05, z + 1.95))
    head_obj = create_mesh_obj(nm("head"), bm_h, skin, col, loc=(0.0, 2.4, 12.6), smooth=True, uv_scale=0.20)
    paint_gradient_vcol(head_obj, z_min=11.5, z_max=18.2, bottom_mul=0.68, top_mul=1.0)

    # --- C. 3-Segment Sinewy Elastic Arms + HUGE 5-Fingered Splayed Grasping Hands! ---
    # Built extending along +Y in Blender (-Z in Three.js) with exact shoulder/elbow/wrist origins
    # so Three.js hierarchical attachment & stretching keeps joints 100% seamless!
    for sgn, side in ((-1, "Left"), (1, "Right")):
        # 1. Sculpted Upper Arm (shoulder (sgn*6.1, 1.0, 9.3) -> elbow at local (0, 8.2, -2.1))
        bm_u = bmesh.new()
        ret_us = bmesh.ops.create_uvsphere(bm_u, u_segments=12, v_segments=10, radius=2.25)
        bmesh.ops.scale(bm_u, vec=Vector((1.05, 1.15, 1.08)), verts=ret_us["verts"])
        bmesh.ops.translate(bm_u, verts=ret_us["verts"], vec=Vector((-sgn * 0.65, -0.35, 0.15)))
        _add_tube_to_bmesh(
            bm_u,
            [
                (Vector((0.0, 0.0, 0.0)), 2.05, 1.95),     # massive hunched deltoid bulge
                (Vector((sgn * 0.35, 2.2, -0.5)), 1.68, 1.55),
                (Vector((sgn * 0.45, 4.6, -1.1)), 1.48, 1.38), # taut biceps ridge
                (Vector((sgn * 0.20, 6.8, -1.7)), 1.26, 1.18),
                (Vector((0.0, 8.2, -2.1)), 1.38, 1.28),     # knotted bony elbow joint!
            ],
            segs=12, cap_start=False, cap_end=False,
        )
        ret_ue = bmesh.ops.create_uvsphere(bm_u, u_segments=10, v_segments=8, radius=1.42)
        bmesh.ops.translate(bm_u, verts=ret_ue["verts"], vec=Vector((0.0, 8.2, -2.1)))
        create_mesh_obj(nm("lu" if sgn < 0 else "ru"), bm_u, skin, col, loc=(sgn * 6.1, 1.0, 9.3), smooth=True, uv_scale=0.18)

        # 2. Gaunt Sinewy Elastic Forearm (elbow (sgn*6.1, 9.2, 7.2) -> wrist at local (0, 9.2, -3.2))
        bm_f = bmesh.new()
        _add_tube_to_bmesh(
            bm_f,
            [
                (Vector((0.0, 0.0, 0.0)), 1.32, 1.24),
                (Vector((sgn * 0.18, 2.8, -0.9)), 1.16, 1.04), # forearm muscle taper
                (Vector((sgn * 0.12, 5.8, -2.0)), 0.94, 0.86), # emaciated sinewy wrist stalk
                (Vector((0.0, 9.2, -3.2)), 1.06, 0.82),     # flared bony wrist knuckles
            ],
            segs=12,
        )
        create_mesh_obj(nm("lf" if sgn < 0 else "rf"), bm_f, skin, col, loc=(sgn * 6.1, 9.2, 7.2), smooth=True, uv_scale=0.18)

        # 3. Massive Splayed 5-Fingered Grasping Hand (wrist origin at (sgn*6.1, 18.4, 4.0)!)
        bm_hand = bmesh.new()
        # Broad gnarled palm
        _add_tube_to_bmesh(
            bm_hand,
            [
                (Vector((0.0, -0.2, 0.0)), 1.08, 0.72),
                (Vector((0.0, 1.2, -0.35)), 1.62, 0.68),
                (Vector((0.0, 2.4, -0.65)), 1.85, 0.56),
            ],
            segs=10,
        )
        # 5 Articulated Splayed Grasping Fingers curling downward to claw into earth/asphalt!
        f_specs = [
            # (base_x, spread_x, length_y, curl_z, thick)
            (-1.55 * sgn, -1.25 * sgn, 2.4, -1.65, 0.36),  # wide opposable thumb
            (-0.95 * sgn, -0.55 * sgn, 3.5, -2.25, 0.32),  # index finger
            (-0.12 * sgn,  0.00,       3.9, -2.45, 0.33),  # middle finger (longest!)
            (0.68 * sgn,   0.45 * sgn, 3.6, -2.30, 0.31),  # ring finger
            (1.38 * sgn,   0.95 * sgn, 2.9, -1.95, 0.27),  # pinky finger
        ]
        for bx, sx, ly, cz, th in f_specs:
            p0 = Vector((bx, 2.15, -0.55))
            p1 = Vector((bx + sx * 0.55, 2.15 + ly * 0.48, -0.55 + cz * 0.25))  # first knuckle arch
            p2 = Vector((bx + sx * 0.90, 2.15 + ly * 0.85, -0.55 + cz * 0.72))  # bent claw joint
            p3 = Vector((bx + sx * 0.82, 2.15 + ly * 0.98, -0.55 + cz * 1.18))  # hooked fingertip
            _add_tube_to_bmesh(
                bm_hand,
                [
                    (p0, th, th * 0.85),
                    (p1, th * 0.88, th * 0.78),
                    (p2, th * 0.72, th * 0.66),
                    (p3, th * 0.36, th * 0.32),
                ],
                segs=7,
            )
        create_mesh_obj(nm("lh" if sgn < 0 else "rh"), bm_hand, skin, col, loc=(sgn * 6.1, 18.4, 4.0), smooth=True, uv_scale=0.22)

    if add_gel_drips:
        drip_locs = [(-2.6, 1.5, 4.2), (0.4, 2.4, 3.4), (2.8, 1.2, 4.8), (-5.8, 6.2, 6.8), (5.8, 6.5, 6.5), (0.0, 3.2, 1.8)]
        for di, (dx, dy, dz) in enumerate(drip_locs):
            add_cyl(f"{nm('drip')}_{di}", 0.52, 0.12, 2.4, segs=8, loc=(dx, dy, dz), mat=visc, col=col, smooth=True)


# ---------------------------------------------------------------------------
# 3. BLUE TEST TOWERING MIST-SHROUDED COLOSSUS (blue_unclean_colossus.glb)
# ---------------------------------------------------------------------------

def build_blue_unclean_colossus(mats, col):
    """
    Monumental ~34m tall towering hunched Unclean Colossus for Level Blue's plains!
    Facing +Y in Blender (-Z in Three.js).
    Separate pivoted `Colossus_Head` so it silently tilts and tracks you across the reeds!
    """
    skin = mats["unclean_skin"]
    bm_b = bmesh.new()
    segs = 28
    # Towering vertical hunched upper torso rising from the blue mist (Z = 0 .. 27.5m)
    col_spec = [
        (0.0,  -2.2, 9.8, 7.2, 0.0, 0.2),   # massive torn lower trunk emerging from mist
        (4.5,  -1.8, 9.2, 6.8, 0.4, 0.4),
        (9.5,  -1.1, 8.8, 6.4, 0.9, 0.7),   # sunken ribcage hollows
        (14.5, -0.1, 9.8, 7.0, 1.0, 0.9),   # huge barrel chest + sternum cleft
        (19.0,  1.2, 11.4, 7.8, 0.5, 1.0),  # colossal hunched shoulders
        (22.8,  2.1, 9.6, 6.8, 0.1, 0.9),   # monstrous trapezius hump
        (25.4,  2.4, 5.2, 4.2, 0.0, 0.5),   # thick hunched neck base
        (27.2,  2.6, 3.6, 3.2, 0.0, 0.2),
    ]
    rings = []
    for zc, yc, rx, ry, rib_a, sp_a in col_spec:
        ring = []
        for s in range(segs):
            a = (2.0 * math.pi * s) / segs
            ca, sa = math.cos(a), math.sin(a)
            rib_w = math.sin(zc * 1.15) * 0.62 * rib_a * (1.0 - 0.5 * abs(sa))
            sternum = -1.15 * rib_a * (max(0.0, sa) ** 4) * math.exp(-((ca * 2.6) ** 2))
            spine = (1.10 + 0.65 * math.sin(zc * 1.5)) * sp_a * (max(0.0, -sa) ** 8)
            lump = 0.35 * math.sin(a * 3.0 + zc * 0.35)
            vx = ca * (rx + rib_w + lump)
            vy = yc + sa * (ry + sternum + spine + lump * 0.7)
            ring.append(bm_b.verts.new((vx, vy, zc)))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm_b.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    bm_b.faces.new(list(reversed(rings[0])))
    bm_b.faces.new(rings[-1])

    # Stubby gnarled hanging arms with smooth deltoid shoulder caps & huge crooked grasping fingers!
    for sgn in (-1, 1):
        ret_cs = bmesh.ops.create_uvsphere(bm_b, u_segments=12, v_segments=10, radius=3.55)
        bmesh.ops.scale(bm_b, vec=Vector((1.0, 1.05, 1.18)), verts=ret_cs["verts"])
        bmesh.ops.translate(bm_b, verts=ret_cs["verts"], vec=Vector((sgn * 9.8, 0.9, 19.3)))
        _add_tube_to_bmesh(
            bm_b,
            [
                (Vector((sgn * 10.6, 0.8, 19.0)), 3.0, 2.7),
                (Vector((sgn * 12.0, 2.2, 14.5)), 2.45, 2.25),
                (Vector((sgn * 11.4, 3.8, 10.2)), 2.1, 1.9),
                (Vector((sgn * 10.6, 4.8, 7.6)), 2.3, 1.4),
            ],
            segs=10,
        )
        # 4 thick hooked grasping fingers anchored cleanly inside stubby palm
        for fi in range(4):
            fx = sgn * 10.6 + (fi - 1.5) * 0.95
            _add_tube_to_bmesh(
                bm_b,
                [
                    (Vector((fx, 4.8, 8.1)), 0.48, 0.44),
                    (Vector((fx * 0.99, 5.4, 5.6)), 0.36, 0.34),
                    (Vector((fx * 0.96, 4.8, 4.0)), 0.20, 0.18),
                ],
                segs=6,
            )

    body_obj = create_mesh_obj("Colossus_Body", bm_b, skin, col, smooth=True, uv_scale=0.10)
    paint_gradient_vcol(body_obj, z_min=0.0, z_max=28.0, bottom_mul=0.50, top_mul=1.0)

    # Pivoted Featureless Stretched-Skin Cranium (Colossus_Head at (0, 2.6, 27.0))
    bm_ch = bmesh.new()
    bmesh.ops.create_uvsphere(bm_ch, u_segments=24, v_segments=18, radius=1.0)
    for v in bm_ch.verts:
        x, y, z = v.co.x * 3.6, v.co.y * 4.2, v.co.z * 5.2
        if z < -0.8:
            jt = min(1.0, (-z - 0.8) / 4.2)
            x *= 1.0 - jt * 0.24
        if y > 1.0:
            for ex in (-1.35, 1.35):
                de = math.hypot((x - ex) / 1.1, (z - 0.8) / 0.9)
                if de < 1.0:
                    y -= ((1.0 - de * de) ** 1.6) * 0.65
            dm = math.hypot(x / 1.1, (z + 1.8) / 1.5)
            if dm < 1.0:
                y -= ((1.0 - dm * dm) ** 1.6) * 0.55
        v.co = Vector((x, y + 1.4, z + 3.2))
    create_mesh_obj("Colossus_Head", bm_ch, skin, col, loc=(0.0, 2.6, 27.0), smooth=True, uv_scale=0.12)


# ---------------------------------------------------------------------------
# Main Build, Export & EEVEE Inspection Render
# ---------------------------------------------------------------------------

def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    os.makedirs(HORROR_REF_DIR, exist_ok=True)
    os.makedirs(BLEND_DIR, exist_ok=True)

    reset_scene()

    mats = {
        "unclean_skin": make_ps1_material("Horror_UncleanSkin", tex_horror_flesh(), roughness=0.62, use_vcol=True),
        "viscera": make_ps1_material("Horror_Viscera", tex_horror_viscera(), roughness=0.18, metallic=0.06, use_vcol=False),
        "watcher": make_ps1_material("Horror_Watcher", tex_watcher_shroud(), roughness=0.88, use_vcol=True),
    }

    col_watcher = make_collection("Watcher_Horror")
    col_unclean_g = make_collection("Green_Unclean_Horror")
    col_unclean_v = make_collection("Violet_Unclean_Horror")
    col_colossus = make_collection("Blue_Colossus_Horror")
    col_prev = make_collection("Preview_Stage")

    build_watcher_horror(mats, col_watcher)
    build_unclean_crawling_horror(mats, col_unclean_g, name_mode="green", add_gel_drips=True)
    build_unclean_crawling_horror(mats, col_unclean_v, name_mode="violet", add_gel_drips=True)
    build_blue_unclean_colossus(mats, col_colossus)

    # Export all 4 GLBs to BOTH models/assets/ and public/models/
    exports = [
        (col_watcher, "watcher_horror.glb"),
        (col_unclean_g, "green_unclean_torso.glb"),
        (col_unclean_v, "violet_unclean_torso.glb"),
        (col_colossus, "blue_unclean_colossus.glb"),
    ]
    for col, fname in exports:
        export_collection_glb(col, os.path.join(ASSETS_DIR, fname))
        export_collection_glb(col, os.path.join(PUBLIC_MODELS_DIR, fname))

    # Save master .blend
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "horrors_master.blend"))

    # Render quick EEVEE inspection turnarounds for visual QA!
    scene = bpy.context.scene
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.08, 0.11, 0.10, 1.0)
        bg.inputs[1].default_value = 0.85
    add_light("Key", 'POINT', 420, (0.88, 0.95, 0.90), (1.8, 3.2, 2.4), radius=0.4, col=col_prev)
    add_light("Rim", 'POINT', 520, (0.78, 0.85, 1.0), (-1.4, -2.0, 2.2), radius=0.3, col=col_prev)
    add_light("FrontFill", 'AREA', 260, (0.85, 0.92, 0.88), (0.0, 3.6, 1.5), rot=(1.45, 0, 0), radius=2.5, col=col_prev)

    # 1. Watcher Close-up & Full Silhouette
    col_unclean_g.hide_render = True
    col_unclean_v.hide_render = True
    col_colossus.hide_render = True
    render_shot(os.path.join(HORROR_REF_DIR, "01_watcher_horror.png"),
                (0.75, 2.55, 1.48), (0.0, 0.04, 1.25), lens=42, res=(768, 576))

    # 2. Crawling Unclean Horror (3/4 hero angle showing ribcage, head, 5-fingered grasping hands!)
    col_watcher.hide_render = True
    col_unclean_g.hide_render = False
    add_light("BigKey", 'SUN', 3.2, (0.88, 0.96, 0.88), (0, 0, 30), rot=(0.65, 0.2, -0.45), col=col_prev)
    add_light("BigKey2", 'AREA', 45000, (0.88, 0.96, 0.88), (16.0, 28.0, 22.0), rot=(0.6, 0, -0.5), radius=12.0, col=col_prev)
    add_light("BigRim", 'AREA', 32000, (0.76, 0.68, 0.95), (-18.0, -14.0, 18.0), rot=(-0.7, 0, 0.6), radius=12.0, col=col_prev)
    render_shot(os.path.join(HORROR_REF_DIR, "02_unclean_crawling_horror.png"),
                (17.0, 31.0, 15.0), (0.0, 6.5, 7.2), lens=32, res=(768, 576))

    # 3. Blue Colossus
    col_unclean_g.hide_render = True
    col_colossus.hide_render = False
    render_shot(os.path.join(HORROR_REF_DIR, "03_blue_colossus_horror.png"),
                (18.0, 46.0, 19.0), (0.0, 1.5, 16.5), lens=32, res=(768, 576))

    print("[build_horrors] Sculpted, exported & rendered all nightmare horror entities cleanly!")


if __name__ == "__main__":
    main()
