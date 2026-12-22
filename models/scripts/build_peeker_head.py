"""
Sea of Reeds (SCP-093): Violet Outer City — Corner Peeker Head
==============================================================
Sculpts an uncanny, ash-pale desiccated human head that leans around building corners
in the expanded outer city (Silent Hill / Puppet Combo PS1 analog-horror dread):

  peeker_head.glb
    - Peeker_Head  : gaunt elongated human cranium, sunken temples & cheeks, thin gaunt
                     cheekbones, deep-set shadowed human orbital sockets, narrow gaunt
                     nose bridge, parted dark breath-cavity mouth (NO comical Halloween
                     vampire fangs or puffed claymation cheeks!), wispy matted dark shadow
                     hairline clinging to scalp/nape, sinewy desiccated neck. Matte cracked
                     grime roughness=0.90, faceted PS1 shading (smooth=False).
                     Face looks toward Blender -Y  ->  Three.js +Z (peeker forward axis).
                     Origin = eye level / head centre. Blender +Z is up -> Three.js +Y.
    - Peeker_Gleam_L / R : two subtle dim pinpoint stares recessed deep inside the shadowed sockets.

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
    quantize_ps1,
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


def tex_desiccated_ash_skin(w=128, h=128, seed=10931):
    """Matte ash-pale desiccated corpse skin with soot mottling, damp pores, and fine hairline cracks."""
    n_lo = (
        _periodic_noise(w, h, seed, 3) * 0.52
        + _periodic_noise(w, h, seed + 1, 8) * 0.32
        + _periodic_noise(w, h, seed + 2, 19) * 0.16
    )
    n_hi = _periodic_noise(w, h, seed + 5, 32) * 0.6 + _periodic_noise(w, h, seed + 6, 64) * 0.4
    grime = np.clip((_periodic_noise(w, h, seed + 9, 5) - 0.48) * 2.5, 0, 1)

    # Ash-pale desiccated tone (muted grey-bone, NOT cartoonish snow-white!)
    r = 0.72 + (n_lo - 0.5) * 0.10 + (n_hi - 0.5) * 0.045 - grime * 0.20
    g = 0.70 + (n_lo - 0.5) * 0.095 + (n_hi - 0.5) * 0.045 - grime * 0.20
    b = 0.69 + (n_lo - 0.5) * 0.085 + (n_hi - 0.5) * 0.040 - grime * 0.18
    rgb = np.stack([r, g, b], -1)

    # Fine desiccated surface cracks
    rng = np.random.default_rng(seed + 77)
    crack = np.zeros((h, w), dtype=np.float32)
    for _ in range(38):
        x = rng.uniform(0, w)
        y = rng.uniform(0, h)
        ang = rng.uniform(0, math.tau)
        steps = int(rng.integers(8, 30))
        for _s in range(steps):
            ang += rng.normal(0.0, 0.40)
            x += math.cos(ang) * 1.15
            y += math.sin(ang) * 1.15
            ix, iy = int(round(x)) % w, int(round(y)) % h
            crack[iy, ix] = max(crack[iy, ix], rng.uniform(0.50, 0.95))
    soft = np.maximum(crack, np.maximum(np.roll(crack, 1, 1) * 0.45, np.roll(crack, 1, 0) * 0.45))
    rgb *= (1.0 - soft[..., None] * 0.42)

    # Ash-soot staining in recesses
    stain = np.clip(grime * (0.45 + 0.55 * n_lo), 0, 1)[..., None]
    rgb = rgb * (1.0 - stain * 0.38) + np.array([0.24, 0.22, 0.24], dtype=np.float32) * (stain * 0.38)

    rgb = np.clip(rgb, 0.04, 1.0)
    return quantize_ps1(np.dstack([rgb, np.ones((h, w), dtype=np.float32)]).astype(np.float32), levels=18)


def build_peeker_head():
    reset_scene()
    col = make_collection("PeekerHead")
    skin_mat = make_ps1_material("Peeker_Porcelain", tex_desiccated_ash_skin(), roughness=0.90, metallic=0.0, use_vcol=True)

    # -----------------------------------------------------------------------
    # Face looks toward Blender -Y.  Origin = eye level / head centre.
    # Blender (x, y, z) -> Three.js (x, z, -y).
    # -----------------------------------------------------------------------
    f = Field((-0.30, -0.34, -0.74), (0.30, 0.34, 0.38), 0.0046)

    # ===================== GAUNT DESICCATED HUMAN CRANIUM =====================
    # Narrower, anatomically uncanny elongated human proportions (NO puffed cartoon balloon!)
    f.add(f.ellipsoid((0.0, 0.035, 0.068), (0.162, 0.210, 0.228)))
    f.add(f.ellipsoid((0.0, 0.085, 0.145), (0.138, 0.165, 0.162)), 0.08)
    f.add(f.ellipsoid((0.0, 0.115, 0.005), (0.140, 0.145, 0.155)), 0.07)
    # Lean elongated upper/mid face plane
    f.add(f.ellipsoid((0.0, -0.095, -0.045), (0.126, 0.115, 0.195)), 0.07)

    # Subtle solemn gaunt supraorbital brow ridge
    f.add(f.chain(
        [(-0.115, -0.162, 0.098), (-0.058, -0.196, 0.088), (0.0, -0.205, 0.078),
         (0.058, -0.196, 0.088), (0.115, -0.162, 0.098)],
        [0.018, 0.022, 0.022, 0.022, 0.018], 0.03
    ), 0.028)

    # Thin gaunt zygomatic cheekbones (lean, NOT puffed Halloween balls!)
    for sx in (-1, 1):
        f.add(f.capsule((sx * 0.122, -0.095, -0.012), (sx * 0.074, -0.184, -0.046), 0.024, 0.026), 0.032)
        # Sunken hollow temples above zygomatic arch
        f.cut(f.ellipsoid((sx * 0.155, -0.035, 0.075), (0.044, 0.068, 0.088)), 0.036)
        f.mark_dark(f.ellipsoid((sx * 0.140, -0.035, 0.075), (0.038, 0.058, 0.078)))
        # Deeply gaunt sunken hollow cheeks below cheekbones
        f.cut(f.ellipsoid((sx * 0.096, -0.188, -0.125), (0.042, 0.052, 0.072)), 0.030)
        f.mark_dark(f.ellipsoid((sx * 0.092, -0.168, -0.125), (0.046, 0.058, 0.076)))

    # ===================== DEEP-SET SHADOWED HUMAN EYE SOCKETS =====================
    for sx in (-1, 1):
        f.cut(f.ellipsoid((sx * 0.058, -0.192, 0.032), (0.042, 0.078, 0.036), rot_y=-sx * 0.10), 0.015)
        f.mark_dark(f.ellipsoid((sx * 0.058, -0.165, 0.032), (0.050, 0.092, 0.046)))
        # Thin drawn lower orbital rim
        f.add(f.capsule((sx * 0.026, -0.194, -0.010), (sx * 0.098, -0.168, -0.004), 0.013, 0.015), 0.020)

    # ===================== LEAN GAUNT NOSE & SHADOWED NOSTRILS =====================
    f.add(f.capsule((0.0, -0.204, 0.054), (0.0, -0.242, -0.034), 0.016, 0.020), 0.022)
    f.add(f.ellipsoid((0.0, -0.246, -0.048), (0.020, 0.022, 0.018)), 0.016)
    for sx in (-1, 1):
        f.add(f.ellipsoid((sx * 0.021, -0.226, -0.054), (0.014, 0.016, 0.014)), 0.014)
        f.cut(f.ellipsoid((sx * 0.014, -0.244, -0.064), (0.008, 0.018, 0.007)), 0.005)
        f.mark_dark(f.ellipsoid((sx * 0.014, -0.238, -0.064), (0.011, 0.022, 0.010)))

    # ===================== ELONGATED GAUNT JAW & PARTED DARK MOUTH CAVITY =====================
    # Long sunken human mandible (uncanny slack stare, NO cartoon vampire fangs!)
    for sx in (-1, 1):
        f.add(f.chain(
            [(sx * 0.106, -0.042, -0.045), (sx * 0.094, -0.088, -0.165), (sx * 0.064, -0.145, -0.258)],
            [0.028, 0.025, 0.024], 0.024
        ), 0.028)
    f.add(f.ellipsoid((0.0, -0.172, -0.268), (0.054, 0.048, 0.044)), 0.028)  # gaunt pointed chin
    f.add(f.ellipsoid((0.0, -0.184, -0.292), (0.030, 0.026, 0.020)), 0.020)

    # Drawn thin upper/lower lips framing a narrow parted dark breath cavity
    f.add(f.chain([(-0.062, -0.184, -0.112), (0.0, -0.214, -0.106), (0.062, -0.184, -0.112)], [0.014, 0.016, 0.014], 0.018), 0.018)
    f.add(f.chain([(-0.054, -0.178, -0.194), (0.0, -0.204, -0.202), (0.054, -0.178, -0.194)], [0.014, 0.017, 0.014], 0.018), 0.018)
    # Dark hollow parted mouth cavity
    f.cut(f.ellipsoid((0.0, -0.218, -0.154), (0.058, 0.095, 0.048)), 0.014)
    f.mark_dark(f.ellipsoid((0.0, -0.192, -0.154), (0.068, 0.115, 0.058)))

    # ===================== WISPY MATTED DARK SHADOW HAIRLINE =====================
    # Thin clinging matted strands clinging across the crown, temples, and nape
    hair_strands = [
        # Forehead / receding temple wisps
        [(-0.04, -0.135, 0.245), (-0.075, -0.158, 0.175), (-0.095, -0.165, 0.105)],
        [( 0.05, -0.130, 0.242), ( 0.092, -0.152, 0.165), ( 0.112, -0.150, 0.088)],
        [(-0.11, -0.085, 0.225), (-0.148, -0.078, 0.125), (-0.146, -0.065, 0.015)],
        [( 0.11, -0.085, 0.225), ( 0.148, -0.075, 0.120), ( 0.144, -0.060, 0.005)],
        # Matted crown-to-nape cap & hanging back locks
        [(-0.09, 0.04, 0.275), (-0.125, 0.13, 0.14), (-0.115, 0.16, -0.05), (-0.085, 0.15, -0.22)],
        [( 0.09, 0.04, 0.275), ( 0.125, 0.13, 0.14), ( 0.115, 0.16, -0.05), ( 0.085, 0.15, -0.22)],
        [( 0.00, 0.06, 0.285), ( 0.01,  0.18, 0.15), ( 0.00,  0.20, -0.04), (-0.01, 0.17, -0.24)],
    ]
    for pts in hair_strands:
        n_p = len(pts)
        rads = [0.016 - 0.003 * (i / max(n_p - 1, 1)) for i in range(n_p)]
        f.add(f.chain(pts, rads, 0.012), 0.018)

    # ===================== SUBTLE DESICCATED SURFACE CRACKS =====================
    for pts, r in (
        ([(-0.025, -0.125, 0.220), (-0.005, -0.168, 0.178), (0.012, -0.194, 0.130)], 0.0055),
        ([(0.095, -0.168, 0.005), (0.088, -0.182, -0.055), (0.098, -0.172, -0.120)], 0.0060),
    ):
        rr = [r] * len(pts)
        f.cut(f.chain(pts, rr, 0.004))
        f.mark_dark(f.chain(pts, [x * 1.4 for x in rr], 0.005))

    # ===================== SINEWY DESICCATED NECK =====================
    f.add(f.chain(
        [(0.0, 0.042, -0.10), (0.0, 0.058, -0.28), (0.0, 0.072, -0.48), (0.0, 0.084, -0.64)],
        [0.074, 0.060, 0.052, 0.046], 0.036
    ), 0.034)
    for sx in (-1, 1):
        f.add(f.capsule((sx * 0.046, 0.0, -0.12), (sx * 0.022, 0.032, -0.42), 0.014, 0.011), 0.024)
    f.add(f.ellipsoid((0.0, -0.012, -0.295), (0.017, 0.016, 0.024)), 0.018)  # gaunt throat cartilage
    # Ragged severed lower neck end
    f.cut(f.box((0.0, 0.06, -0.86), (0.36, 0.36, 0.22)))
    f.cut(f.ellipsoid((0.022, 0.04, -0.61), (0.028, 0.025, 0.048)), 0.012)
    f.cut(f.ellipsoid((-0.025, 0.11, -0.625), (0.026, 0.032, 0.042)), 0.012)
    f.mark_dark(f.ellipsoid((0.0, 0.075, -0.665), (0.078, 0.082, 0.068)))

    f.noise(0.0018, 36.0, seed=931)

    def head_tint(co, no):
        x, y, z = co[:, 0], co[:, 1], co[:, 2]
        front = np.clip(-no[:, 1], 0.0, 1.0)
        ash = np.array([0.86, 0.84, 0.85], dtype=np.float32)
        grime = np.array([0.46, 0.43, 0.45], dtype=np.float32)
        bruise = np.array([0.36, 0.30, 0.38], dtype=np.float32)
        hair_col = np.array([0.11, 0.10, 0.12], dtype=np.float32)
        rot = np.array([0.22, 0.19, 0.22], dtype=np.float32)

        c = np.tile(ash, (len(x), 1))

        # Soot & grime settling into neck and lower cheeks
        mott = 0.5 + 0.5 * np.sin(x * 29.0 + np.sin(z * 19.0 + y * 17.0) * 2.1) * np.sin(z * 25.0 - y * 17.0)
        low = np.clip((-0.06 - z) / 0.48, 0.0, 1.0)
        m = np.clip(mott * 0.32 + low * 0.38, 0, 1) * 0.46
        c = c * (1.0 - m[:, None]) + grime[None, :] * m[:, None]

        # Deep hollowed bruising around eye sockets & parted lips
        for sx in (-1, 1):
            r2 = ((x - sx * 0.058) / 0.068) ** 2 + ((z - 0.032) / 0.058) ** 2
            mask = np.exp(-r2 * 1.8) * front * np.clip((0.12 - z) / 0.04, 0, 1)
            c = c * (1.0 - mask[:, None] * 0.62) + bruise[None, :] * (mask[:, None] * 0.62)
        rlip = ((x / 0.082) ** 2 + ((z + 0.154) / 0.052) ** 2)
        mlip = np.exp(-rlip * 1.6) * front * 0.48
        c = c * (1.0 - mlip[:, None]) + bruise[None, :] * mlip[:, None]

        # Wispy matted dark shadow hairline across crown, temples, and back of skull
        crown_hair = np.clip((z - 0.140 + y * 0.48 + np.sin(x * 42.0) * 0.024) / 0.036, 0.0, 1.0)
        back_hair = np.clip((y + 0.025 + np.sin(x * 34.0) * 0.025) / 0.045, 0.0, 1.0) * np.clip((z + 0.28) / 0.06, 0.0, 1.0)
        temple_wisp = (
            np.clip((np.abs(x) - 0.095) / 0.025, 0.0, 1.0)
            * np.clip((z + 0.04) / 0.05, 0.0, 1.0)
            * np.clip((y + 0.18) / 0.07, 0.0, 1.0)
        )
        hmask = np.clip(np.maximum(crown_hair, np.maximum(back_hair * 0.96, temple_wisp * 0.88)), 0.0, 0.96)
        c = c * (1.0 - hmask[:, None]) + hair_col[None, :] * hmask[:, None]

        # Torn bottom neck rot darkening
        cut_end = np.clip((-0.55 - z) / 0.10, 0.0, 1.0) * 0.82
        c = c * (1.0 - cut_end[:, None]) + rot[None, :] * cut_end[:, None]
        return np.clip(c, 0.02, 1.0)

    # Crisp faceted PS1 shading (smooth=False!) & lean horror poly budget
    head_obj = f.to_object(
        "Peeker_Head", 2200, skin_mat, col, loc=(0.0, 0.0, 0.0),
        uv_scale=2.6, smooth=False, tint=head_tint,
        ao_strength=0.98, cavity_boost=0.52, dark_strength=0.99, ao_dist=0.026,
    )

    # ===================== GLEAM: subtle dim pinpoint stare deep inside sockets =====================
    gleam_arr = np.ones((8, 8, 4), dtype=np.float32)
    gleam_arr[..., 0], gleam_arr[..., 1], gleam_arr[..., 2] = 0.72, 0.70, 0.80
    gleam_mat = make_ps1_material(
        "Peeker_Gleam", gleam_arr, roughness=0.5, metallic=0.0,
        emission_strength=0.85, emission_arr=gleam_arr, use_vcol=False,
    )
    for i, sx in enumerate((-1, 1)):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.0065)
        create_mesh_obj(
            f"Peeker_Gleam_{'L' if i == 0 else 'R'}", bm, mat=gleam_mat, col=col,
            loc=(sx * 0.058, -0.156, 0.032), uv_scale=4.0, auto_uv=True, smooth=False,
        )

    out_assets = os.path.join(ASSETS_DIR, "peeker_head.glb")
    out_public = os.path.join(PUBLIC_MODELS_DIR, "peeker_head.glb")
    export_collection_glb(col, out_assets)
    shutil.copy2(out_assets, out_public)
    verts = sum(len(o.data.vertices) for o in col.all_objects if o.type == 'MESH')
    tris = sum(len(o.data.polygons) for o in col.all_objects if o.type == 'MESH')
    print(f"[EXPORTED] {out_public} ({verts} verts, {tris} tris)")


def main():
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    print("[PEEKER] Sculpting uncanny ash-pale desiccated corner-peeker head...")
    build_peeker_head()


if __name__ == "__main__":
    main()
