"""
RED: the men's hotel. Thirty-eight cots, the men in them, and what the night watchman carries.

blender --background --python models/scripts/build_red_hotel.py [-- --preview DIR]

Every object is exported at the origin so the game can instance it by name. Cots and sleepers lie along +X with
the head at +X. Sitting men face +Y here (glTF turns that into -Z).
"""
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_horrors import (ASSETS_DIR, BLEND_DIR, PUBLIC_MODELS_DIR, export_collection_glb,  # noqa: E402
                           make_collection, make_ps1_material, reset_scene)
from ps1_kit import add_light, render_shot  # noqa: E402
from sdf_sculpt import Field  # noqa: E402

N = 64


def grain(base, spread, seed, streak=None, weave=0.0, stripes=None, blots=0):
    rng = np.random.default_rng(seed)
    v = rng.normal(size=(N, N)) * spread + np.kron(rng.normal(size=(8, 8)), np.ones((8, 8))) * spread * 0.9
    if streak == 'x':
        v += np.repeat(rng.normal(size=(N, 1)), N, 1) * spread * 1.6
    if streak == 'y':
        v += np.repeat(rng.normal(size=(1, N)), N, 0) * spread * 1.6
    yy, xx = np.mgrid[0:N, 0:N]
    if weave:
        v += ((xx // 2 + yy // 2) % 2 - 0.5) * weave
    img = np.ones((N, N, 4), np.float32)
    for c in range(3):
        img[..., c] = np.clip(base[c] * (1 + v), 0, 1)
    if stripes:
        m = (xx % 16) < 3
        for c in range(3):
            img[m, c] = np.clip(stripes[c] * (1 + v[m]), 0, 1)
    for _ in range(blots):
        x, y, r = rng.integers(0, N), rng.integers(0, N), rng.integers(3, 10)
        m = ((xx - x) ** 2 + (yy - y) ** 2 < r * r) & (rng.random((N, N)) > 0.25)
        img[m, :3] *= 0.72
    return img


def materials():
    def m(n, img, rough=0.9, metal=0.0):
        return make_ps1_material('RH_' + n, img, roughness=rough, metallic=metal)
    return {
        'wool': m('wool', grain((0.33, 0.31, 0.27), 0.10, 1, weave=0.18, blots=4)),
        'cloth': m('cloth', grain((0.72, 0.69, 0.60), 0.06, 2, weave=0.05, blots=5)),
        'tick': m('tick', grain((0.60, 0.56, 0.47), 0.06, 3, stripes=(0.30, 0.31, 0.34), blots=7)),
        'iron': m('iron', grain((0.16, 0.15, 0.14), 0.14, 4, blots=4), 0.7, 0.3),
        'wood': m('wood', grain((0.27, 0.17, 0.10), 0.10, 5, streak='x', blots=3)),
        'brass': m('brass', grain((0.52, 0.38, 0.16), 0.10, 6, blots=3), 0.45, 0.45),
        'leather': m('leather', grain((0.10, 0.075, 0.06), 0.12, 7, blots=3), 0.75),
        'paper': m('paper', grain((0.70, 0.64, 0.48), 0.04, 8, blots=2)),
    }


def flat(rgb):
    def fn(p, n):
        return np.tile(np.array(rgb, np.float32), (len(p), 1))
    return fn


SKIN = np.array([0.74, 0.62, 0.52], np.float32)
HAIR = np.array([0.13, 0.11, 0.10], np.float32)


def sleeper(name, mats, col, seed, side):
    """A man under an army blanket. `side`: curled with his face to the wall. Otherwise on his back, mouth open."""
    rng = np.random.default_rng(seed)
    z = 0.50
    f = Field((-1.06, -0.52, 0.36), (0.74, 0.46, 0.98), 0.014)
    if side:
        # Shoulder, waist, hip, knees drawn up
        f.add(f.chain([(0.52, 0.02, z + 0.17), (0.18, 0.02, z + 0.10), (-0.16, 0.03, z + 0.17)], [0.135, 0.115, 0.150]))
        f.add(f.chain([(-0.16, 0.03, z + 0.15), (-0.42, 0.20, z + 0.10), (-0.74, 0.02, z + 0.07), (-0.92, 0.05, z + 0.05)],
                      [0.135, 0.105, 0.080, 0.075]), 0.07)
        f.add(f.capsule((0.50, 0.03, z + 0.20), (0.26, 0.20, z + 0.09), 0.075, 0.055), 0.06)
    else:
        f.add(f.chain([(0.50, 0.0, z + 0.10), (0.20, 0.0, z + 0.115), (-0.14, 0.0, z + 0.09)], [0.140, 0.145, 0.135]))
        f.add(f.capsule((0.48, -0.17, z + 0.07), (0.48, 0.17, z + 0.07), 0.085), 0.08)
        for s in (-1, 1):
            f.add(f.chain([(-0.14, s * 0.07, z + 0.07), (-0.52, s * 0.09, z + 0.075), (-0.90, s * 0.08, z + 0.05)],
                          [0.095, 0.075, 0.055]), 0.05)
            f.add(f.ellipsoid((-0.95, s * 0.085, z + 0.095), (0.045, 0.045, 0.10)), 0.03)
    # The blanket: a sheet draped over him and over the edge of the cot
    f.add(f.box((-0.20, 0.0, z - 0.005), (0.76, 0.375, 0.028), 0.02), 0.11)
    f.add(f.box((-0.20, -0.375, z - 0.055), (0.70, 0.016, 0.075), 0.01), 0.03)
    # Folds pulled tight between the high points
    a = 0.6 + rng.random() * 0.5
    f.d = f.d + 0.011 * np.sin(f.X * 21 * a + f.Y * 9 + seed) * np.cos(f.Y * 15 - f.X * 5) + 0.006 * np.sin(f.X * 47 + f.Y * 23)
    f.noise(0.004, 30, seed=seed)

    def wool(p, n):
        g = np.ones(len(p), np.float32)
        g *= 1 - 0.35 * np.clip((0.47 - p[:, 2]) / 0.1, 0, 1)
        stripe = (np.abs(p[:, 0] - 0.40) < 0.035) | (np.abs(p[:, 0] - 0.30) < 0.012)
        c = np.stack([g, g * 0.97, g * 0.90], 1)
        c[stripe] *= np.array([0.62, 0.40, 0.36])
        return c
    f.to_object(name, 620, mats['wool'], col, smooth=False, tint=wool, uv_scale=2.4, ao_dist=0.05, ao_strength=1.05, cavity_boost=0.4)

    # Head on the pillow. Lying down: the crown points to +X.
    r = 0.105
    h = Field((0.50, -0.30, 0.42), (1.02, 0.30, 0.88), 0.0085)
    cx, cy, cz = (0.76, 0.03, z + 0.155) if side else (0.77, 0.0, z + 0.125)
    h.add(h.ellipsoid((cx, cy, cz), (r * 1.18, r * 0.88, r * 0.82) if side else (r * 1.18, r * 0.80, r * 0.92)))
    look = np.array([0, 1, 0.25] if side else [0, 0.18, 1.0], np.float32)
    look /= np.linalg.norm(look)
    f3 = lambda along, out: (cx + along * r, cy + look[1] * out * r, cz + look[2] * out * r)  # noqa: E731
    h.add(h.capsule(f3(-0.5, 0.30), f3(-0.86, 0.50), r * 0.56, r * 0.34), r * 0.30)       # jaw
    h.add(h.capsule(f3(0.34, 0.86), f3(-0.18, 1.14), r * 0.11, r * 0.17), r * 0.12)       # nose
    h.add(h.ellipsoid(f3(0.42, 0.74), (r * 0.18, r * 0.5 if not side else r * 0.24, r * 0.24 if not side else r * 0.5)), r * 0.16)
    across = np.cross(np.array([1, 0, 0]), look)
    for s in (-1, 1):
        e = np.array(f3(0.16, 0.90)) + across * s * r * 0.36
        h.cut(h.ellipsoid(tuple(e), (r * 0.17, r * 0.22, r * 0.22)), r * 0.10)
        h.mark_dark(h.ellipsoid(tuple(e), (r * 0.15, r * 0.24, r * 0.24)))
        er = np.array(f3(0.0, 0.0)) + across * s * r * 0.86
        h.add(h.ellipsoid(tuple(er), (r * 0.22, r * 0.14, r * 0.14)), r * 0.05)
    mouth = h.ellipsoid(f3(-0.52, 0.92), (r * (0.12 if side else 0.24), r * 0.20, r * 0.20))
    h.cut(mouth, r * 0.08)
    h.mark_dark(mouth)
    h.add(h.capsule((0.50, 0.02 if side else 0, z + 0.13), (cx - r * 0.5, cy, cz - 0.01), 0.058, 0.052), 0.03)
    h.noise(0.003, 40, seed=seed + 4)

    def head(p, n):
        d = np.stack([(p[:, 0] - cx) / r, (p[:, 1] - cy) / r, (p[:, 2] - cz) / r], 1)
        front = d @ np.array([0, look[1], look[2]])
        hair = ((d[:, 0] > 0.52) | (front < -0.25)) & (d[:, 0] > -0.45)
        c = np.where(hair[:, None], HAIR * (1.0 + 0.25 * (seed % 3)), SKIN)
        stub = (d[:, 0] < -0.42) & (front > 0.1)
        c = np.where(stub[:, None], c * 0.72, c)
        return c.astype(np.float32)
    h.to_object(name + '_Head', 420, mats['cloth'], col, smooth=False, tint=head, uv_scale=3, ao_dist=0.03, ao_strength=1.05,
                cavity_boost=0.4, dark_strength=0.9)

    if not side:
        # One arm hangs out over the edge, into the aisle's light
        g = Field((-0.02, -0.68, 0.02), (0.62, -0.10, 0.76), 0.010)
        g.add(g.chain([(0.44, -0.20, z + 0.09), (0.36, -0.44, z + 0.03), (0.30, -0.50, z - 0.22)], [0.058, 0.047, 0.032], 0.02))
        g.add(g.ellipsoid((0.295, -0.505, z - 0.28), (0.028, 0.045, 0.058)), 0.02)
        for i in range(4):
            y = -0.505 + (i - 1.5) * 0.021
            g.add(g.capsule((0.292, y, z - 0.32), (0.275 - i * 0.004, y * 1.0, z - 0.405), 0.0115, 0.009), 0.007)
        g.noise(0.003, 34, seed=seed + 9)
        g.to_object(name + '_Arm', 240, mats['cloth'], col, smooth=False, tint=flat(SKIN * 0.95), uv_scale=3, ao_dist=0.03)


def sitter(name, mats, col, up):
    """On the edge of the cot in his undershirt. Head down between his hands, or raised, with the face gone."""
    f = Field((-0.44, -0.40, -0.02), (0.44, 0.66, 1.26), 0.0135)
    lean = 0.10 if up else 0.30
    hip, chest = (0, -0.05, 0.56), (0, lean * 0.7, 0.98)
    sh = (0, lean * 0.86, 1.05)
    f.add(f.chain([hip, (0, 0.02, 0.78), chest], [0.150, 0.138, 0.140], 0.04))
    f.add(f.capsule((-0.17, sh[1], sh[2] - 0.01), (0.17, sh[1], sh[2] + 0.01), 0.066), 0.07)
    f.add(f.capsule((0, sh[1], sh[2]), (0, sh[1] + 0.07, sh[2] + 0.12), 0.055, 0.048), 0.04)
    f.d = np.maximum(f.d, -(f.capsule((0, 0.24, 0.70), (0, 0.30, 0.96), 0.05)))
    for s in (-1, 1):
        knee, foot = (s * 0.13, 0.40, 0.53), (s * 0.135, 0.36, 0.06)
        f.add(f.chain([(s * 0.09, -0.02, 0.53), knee, (s * 0.135, 0.36, 0.30), foot], [0.105, 0.072, 0.058, 0.040], 0.02), 0.05)
        f.add(f.ellipsoid((s * 0.14, 0.44, 0.032), (0.046, 0.125, 0.036)), 0.03)
        shp = (s * 0.215, sh[1], sh[2] - 0.01)
        if up:
            el, wr = (s * 0.255, 0.06, 0.76), (s * 0.15, 0.30, 0.62)
        else:
            el, wr = (s * 0.17, 0.36, 0.63), (s * 0.075, 0.44, 0.90)
        f.add(f.chain([shp, el, wr], [0.056, 0.043, 0.031], 0.015), 0.03)
        if up:
            f.add(f.ellipsoid((s * 0.135, 0.36, 0.615), (0.040, 0.075, 0.022)), 0.02)
            for i in range(4):
                x = s * 0.135 + (i - 1.5) * 0.019
                f.add(f.capsule((x, 0.41, 0.61), (x, 0.475, 0.575), 0.0115, 0.009), 0.006)
        else:
            f.add(f.ellipsoid((s * 0.070, 0.445, 0.965), (0.028, 0.045, 0.070)), 0.02)
    # Undershirt hanging off the ribs, trousers bagging at the knee
    ang = np.arctan2(f.Y, f.X)
    f.d = f.d + 0.007 * np.cos(ang * 9 + f.Z * 14) * (f.Z < 1.0) + 0.006 * np.sin(f.Z * 44 + f.X * 20) * (f.Z < 0.62)
    f.noise(0.004, 30, seed=11)

    def body(p, n):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        c = np.tile(np.array([0.80, 0.77, 0.68], np.float32), (len(p), 1))
        arms = np.abs(x) > 0.185
        neck = (z > sh[2] + 0.045) | ((z > 0.9) & (y > sh[1] + 0.10))
        c[arms | neck] = SKIN
        fore = (y > 0.27) & (z > 0.56)
        c[fore] = SKIN * 0.95
        c[(z < 0.60) & ~((y > 0.27) & (z > 0.585))] = (0.075, 0.07, 0.07)
        c[z < 0.085] = SKIN * 0.72
        return c
    f.to_object(name, 900, mats['cloth'], col, smooth=False, tint=body, uv_scale=2.6, ao_dist=0.05, ao_strength=1.08, cavity_boost=0.45)

    r = 0.108
    h = Field((-0.26, -0.26, -0.12), (0.26, 0.30, 0.38), 0.0085)
    cy, cz = 0.02, r * 1.06
    at = lambda x, y, z: (x * r, cy + y * r, cz + z * r)  # noqa: E731
    h.add(h.ellipsoid(at(0, -0.06, 0.10), (r * 0.80, r * 0.98, r * 1.06)))
    h.add(h.capsule(at(0, 0.42, -0.52), at(0, 0.50, -0.86), r * 0.46, r * 0.33), r * 0.32)   # jaw, hanging
    h.add(h.capsule(at(0, 0.84, 0.18), at(0, 1.00, -0.18), r * 0.10, r * 0.15), r * 0.12)     # nose
    h.add(h.capsule((0, 0.0, -0.08), (0, 0.02, r * 0.5), 0.043), 0.02)
    for s in (-1, 1):
        e = at(s * 0.35, 0.86, 0.14)
        h.cut(h.ellipsoid(e, (r * 0.23, r * 0.26, r * 0.19)), r * 0.10)
        h.mark_dark(h.ellipsoid(e, (r * 0.22, r * 0.30, r * 0.18)))
        h.add(h.ellipsoid(at(s * 0.80, -0.04, 0.02), (r * 0.12, r * 0.15, r * 0.24)), r * 0.05)
    m = h.ellipsoid(at(0, 0.88, -0.60), (r * 0.20, r * 0.26, r * (0.30 if up else 0.12)))
    h.cut(m, r * 0.07)
    h.mark_dark(m)
    h.noise(0.0028, 36, seed=23)

    def head(p, n):
        x, y, z = p[:, 0] / r, (p[:, 1] - cy) / r, (p[:, 2] - cz) / r
        hair = ((z > 0.74 - 0.18 * np.abs(x)) | (y < -0.10)) & (z > -0.45)
        return np.where(hair[:, None], HAIR * 0.55, SKIN * np.array([1.02, 1.03, 1.06])).astype(np.float32)
    o = h.to_object(name + '_Head', 620, mats['cloth'], col, smooth=False, tint=head, uv_scale=3, ao_dist=0.04,
                    ao_strength=1.08, cavity_boost=0.5, dark_strength=0.95 if up else 0.8)
    ob = bpy.data.objects[name + '_Head']
    ob.location = (0, sh[1] + 0.075, sh[2] + 0.12) if up else (0, sh[1] + 0.12, sh[2] + 0.075)
    ob.rotation_euler = (0.02, 0.10, 0) if up else (-1.02, 0, 0)
    return o


def stander(name, mats, col, step):
    """The same man on his feet, arms too long, no shoes. `step` -1/1 is a stride, 0 is standing. Head comes from SitUp_Head."""
    f = Field((-0.42, -0.46, -0.02), (0.42, 0.50, 1.56), 0.0145)
    hip, sh = (0, 0.0, 0.92), (0, 0.045, 1.36)
    f.add(f.chain([hip, (0, 0.02, 1.10), (0, 0.035, 1.27)], [0.135, 0.120, 0.138], 0.04))
    f.add(f.capsule((-0.165, sh[1], sh[2] - 0.015), (0.165, sh[1], sh[2] + 0.01), 0.062), 0.07)
    f.add(f.capsule((0, sh[1], sh[2]), (0, sh[1] + 0.045, sh[2] + 0.12), 0.055, 0.047), 0.04)
    for s in (-1, 1):
        fwd = step * s
        ft = (s * 0.105, 0.02 + fwd * 0.23, 0.055 + (0.06 if fwd < 0 else 0))
        kn = (s * 0.10, 0.045 + fwd * 0.15 + (0.03 if fwd < 0 else 0), 0.50 + (0.02 if fwd else 0))
        f.add(f.chain([(s * 0.085, 0.0, 0.88), kn, ((kn[0] + ft[0]) / 2, (kn[1] + ft[1]) / 2, 0.27), ft],
                      [0.108, 0.075, 0.066, 0.044], 0.02), 0.05)
        f.add(f.ellipsoid((s * 0.115, ft[1] + 0.075, ft[2] - 0.022), (0.045, 0.120, 0.033)), 0.03)
        shp = (s * 0.215, sh[1], sh[2] - 0.02)
        el = (s * 0.255, 0.03 - fwd * 0.05, 1.04)
        wr = (s * 0.235, 0.085 - fwd * 0.10, 0.74)
        f.add(f.chain([shp, el, wr], [0.055, 0.041, 0.029], 0.015), 0.03)
        f.add(f.ellipsoid((wr[0], wr[1] + 0.012, wr[2] - 0.065), (0.024, 0.040, 0.060)), 0.02)
        for i in range(4):
            y = wr[1] + 0.012 + (i - 1.5) * 0.019
            f.add(f.capsule((wr[0], y, wr[2] - 0.11), (wr[0] - s * 0.012, y + 0.006, wr[2] - 0.215 + abs(i - 1.4) * 0.012), 0.0115, 0.008), 0.006)
    ang = np.arctan2(f.Y, f.X)
    f.d = f.d + 0.007 * np.cos(ang * 9 + f.Z * 12) * (f.Z > 0.9) * (f.Z < 1.3) + 0.007 * np.sin(f.Z * 40 + f.X * 20) * (f.Z < 0.86) * (f.Z > 0.12)
    f.noise(0.004, 30, seed=17)

    def body(p, n):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        c = np.tile(np.array([0.80, 0.77, 0.68], np.float32), (len(p), 1))
        # Soot from the hem up
        c *= np.clip(0.72 + (z - 0.9) * 0.6, 0.6, 1)[:, None]
        c[(np.abs(x) > 0.178) | (z > sh[2] + 0.05)] = SKIN
        c[(z < 0.93) & (np.abs(x) < 0.198)] = (0.075, 0.07, 0.07)
        c[z < 0.10] = SKIN * 0.6
        return c
    f.to_object(name, 860, mats['cloth'], col, smooth=False, tint=body, uv_scale=2.6, ao_dist=0.05, ao_strength=1.08, cavity_boost=0.45)


def furniture(mats, col):
    from build_props import Build

    b = Build('Cot', col, mats, 2.2)
    for x in (-0.95, 0.97):
        top = 0.78 if x < 0 else 1.02
        for y in (-0.36, 0.36):
            b.cyl('iron', (x, y, 0), (x, y, top), 0.021, seg=6)
        b.cyl('iron', (x, -0.36, top), (x, 0.36, top), 0.021, seg=6)
        b.cyl('iron', (x, -0.36, 0.52), (x, 0.36, 0.52), 0.014, seg=5)
        for y in (-0.18, 0, 0.18):
            b.cyl('iron', (x, y, 0.44), (x, y, top), 0.010, seg=5)
    for y in (-0.36, 0.36):
        b.box('iron', (0, y, 0.37), (1.92, 0.03, 0.045))
    b.box('tick', (0, 0, 0.435), (1.88, 0.70, 0.11))
    b.done(grime=0.45)

    b = Build('Pillow', col, mats, 3)
    b.box('tick', (0.75, 0, 0.53), (0.34, 0.58, 0.10), rot=(0, -0.10, 0), taper=0.80)
    b.done(grime=0.2)

    # Bedclothes thrown back by somebody who left quickly
    f = Field((-1.04, -0.66, 0.02), (0.62, 0.44, 0.74), 0.015)
    f.add(f.box((-0.52, 0.02, 0.505), (0.42, 0.33, 0.026), 0.02))
    f.add(f.chain([(-0.10, 0.30, 0.54), (-0.02, 0.02, 0.58), (-0.16, -0.34, 0.53)], [0.055, 0.085, 0.06], 0.03), 0.09)
    f.add(f.chain([(-0.16, -0.34, 0.52), (-0.22, -0.43, 0.36), (-0.16, -0.46, 0.12), (0.02, -0.50, 0.055)], [0.06, 0.055, 0.075, 0.05], 0.03), 0.08)
    f.d = f.d + 0.013 * np.sin(f.X * 26 + f.Y * 13) * np.cos(f.Y * 19 - f.Z * 21)
    f.noise(0.004, 28, seed=3)
    f.to_object('Thrown', 460, mats['wool'], col, smooth=False, uv_scale=2.4, ao_dist=0.05, cavity_boost=0.5,
                tint=flat((1.0, 0.96, 0.88)))

    b = Build('Shoes', col, mats, 5)
    for s in (-1, 1):
        b.box('leather', (s * 0.065, 0.02, 0.030), (0.082, 0.25, 0.055), rot=(0, 0, s * 0.06), taper=0.92)
        b.box('leather', (s * 0.065, -0.055, 0.080), (0.074, 0.10, 0.075), taper=0.86)
    b.done(grime=0.1)

    b = Build('Locker', col, mats, 2)
    b.box('wood', (0, 0, 0.27), (0.36, 0.34, 0.54))
    b.box('wood', (0, 0.176, 0.29), (0.31, 0.014, 0.42))
    b.box('iron', (0.10, 0.19, 0.30), (0.02, 0.02, 0.06))
    b.cyl('brass', (-0.06, 0.02, 0.54), (-0.06, 0.02, 0.575), 0.055, 0.042, seg=8)
    b.done(grime=0.3)

    # Detex-style watchman's clock: carried on a strap, wound by a key chained to the wall
    b = Build('WatchClock', col, mats, 9)
    b.cyl('leather', (0, -0.035, 0), (0, 0.035, 0), 0.098, seg=14)
    b.cyl('brass', (0, -0.040, 0), (0, -0.046, 0), 0.088, seg=14)
    b.cyl('paper', (0, -0.045, 0), (0, -0.050, 0), 0.072, seg=14)
    b.box('leather', (0, 0, 0.12), (0.034, 0.02, 0.07))
    b.ring('brass', (0, 0, 0.165), (0, 1, 0), 0.026, 0.006, seg=10, sub=4)
    b.box('iron', (0, -0.053, 0.022), (0.006, 0.004, 0.05))
    b.box('iron', (0.016, -0.053, 0.0), (0.04, 0.004, 0.006), rot=(0, 0.35, 0))
    b.done(grime=0.05)

    b = Build('KeyStation', col, mats, 5)
    b.box('iron', (0, 0, 0), (0.20, 0.09, 0.28))
    b.box('brass', (0, 0.048, 0.055), (0.13, 0.008, 0.09))
    b.cyl('brass', (0, 0.04, -0.06), (0, 0.075, -0.06), 0.030, seg=10)
    for i in range(7):
        t = i / 6
        b.box('iron', (0.055 * math.sin(t * 3.1) + 0.02, 0.066, -0.13 - t * 0.26), (0.014, 0.008, 0.032), rot=(0, 0.5 * (-1) ** i, 0))
    b.box('brass', (0.028, 0.068, -0.44), (0.016, 0.010, 0.09))
    b.ring('brass', (0.028, 0.068, -0.375), (0, 1, 0), 0.022, 0.006, seg=8, sub=4)
    b.done(grime=0.1)

    b = Build('DeskKey', col, mats, 9)
    b.cyl('iron', (0, 0, -0.02), (0, 0, -0.15), 0.0075, seg=6)
    b.box('iron', (0.018, 0, -0.135), (0.034, 0.006, 0.030))
    b.ring('iron', (0, 0, 0.012), (0, 1, 0), 0.028, 0.0065, seg=10, sub=4)
    b.box('brass', (0.030, 0.014, -0.075), (0.052, 0.005, 0.105), rot=(0, 0.16, 0))
    b.done(grime=0.05)

    b = Build('NightDesk', col, mats, 1.4)
    b.box('wood', (0, 0, 0.52), (2.30, 0.62, 1.04))
    b.box('wood', (0, 0.02, 1.07), (2.44, 0.76, 0.06))
    for x in (-0.78, 0, 0.78):
        b.box('wood', (x, 0.318, 0.52), (0.62, 0.022, 0.72))
    b.box('paper', (-0.32, 0.08, 1.112), (0.46, 0.32, 0.022))
    b.box('leather', (-0.32, 0.08, 1.101), (0.50, 0.36, 0.012))
    b.cyl('brass', (0.50, 0.12, 1.10), (0.50, 0.12, 1.115), 0.055, seg=10)
    b.cyl('brass', (0.50, 0.12, 1.115), (0.50, 0.12, 1.16), 0.050, 0.018, seg=10)
    b.done(grime=0.4)

    # Pigeonholes: thirty-eight hooks, thirty-seven keys gone
    b = Build('KeyRack', col, mats, 1.6)
    b.box('wood', (0, 0, 0.62), (2.10, 0.05, 1.24))
    for i in range(5):
        b.box('wood', (0, 0.07, 0.02 + i * 0.30), (2.10, 0.14, 0.022))
    for i in range(11):
        b.box('wood', (-1.04 + i * 0.208, 0.07, 0.62), (0.018, 0.13, 1.22))
    for i in range(40):
        if i < 38:
            b.cyl('brass', (-0.935 + (i % 10) * 0.208, 0.03, 1.10 - (i // 10) * 0.30), (-0.935 + (i % 10) * 0.208, 0.085, 1.115 - (i // 10) * 0.30), 0.005, seg=4)
    b.done(grime=0.35)

    b = Build('HallLamp', col, mats, 4)
    b.cyl('iron', (0, 0, 0), (0, 0, -0.42), 0.009, seg=5)
    b.cyl('iron', (0, 0, -0.40), (0, 0, -0.50), 0.03, 0.17, seg=10, caps=False)
    b.cyl('paper', (0, 0, -0.45), (0, 0, -0.55), 0.036, 0.024, seg=7)
    b.done(grime=0)


def main():
    reset_scene()
    mats = materials()
    col = make_collection('RedHotel')
    sleeper('SleepSide', mats, col, 3, True)
    sleeper('SleepBack', mats, col, 8, False)
    sitter('SitDown', mats, col, False)
    sitter('SitUp', mats, col, True)
    stander('Stand', mats, col, 0)
    stander('StepA', mats, col, 1)
    stander('StepB', mats, col, -1)
    furniture(mats, col)
    print('[red hotel]', sum(len(o.data.polygons) for o in col.objects), 'faces in', len(col.objects), 'objects')
    for folder in (ASSETS_DIR, PUBLIC_MODELS_DIR):
        export_collection_glb(col, os.path.join(folder, 'red_hotel.glb'))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, 'red_hotel.blend'))

    if '--preview' in sys.argv:
        out = sys.argv[sys.argv.index('--preview') + 1]
        spots = {'Stand': (-2.6, -0.2), 'StepA': (-3.5, -0.2), 'StepB': (-4.4, -0.2), 'SleepSide': (0, 0), 'SleepBack': (0, 1.7), 'SitDown': (2.0, -0.2), 'SitUp': (3.0, -0.2), 'Thrown': (0, 3.4)}
        for o in list(col.objects):
            for k, (x, y) in spots.items():
                if o.name.startswith(k):
                    o.location.x += x
                    o.location.y += y
        x = 4.4
        for n in ('Shoes', 'Locker', 'WatchClock', 'KeyStation', 'DeskKey', 'NightDesk', 'KeyRack', 'HallLamp'):
            o = bpy.data.objects[n]
            o.location = (x, 0, 0 if n in ('Shoes', 'Locker', 'NightDesk', 'KeyRack') else 1.1)
            x += 0.9 if n not in ('DeskKey', 'NightDesk') else 2.4
        cot = bpy.data.objects['Cot']
        pil = bpy.data.objects['Pillow']
        for y in (1.7, 3.4):
            for src in (cot, pil):
                d = src.copy()
                d.location = (0, y, 0)
                col.objects.link(d)
        add_light('k', 'AREA', 220, (1, 0.9, 0.75), (1.5, -3.5, 4), rot=(0.6, 0, 0), radius=2)
        add_light('f', 'AREA', 130, (0.7, 0.8, 1), (2.5, 6.5, 4), rot=(-0.7, 0, 0), radius=2)
        h = bpy.data.objects['SitUp_Head']
        for x in (-2.6, -3.5, -4.4):
            d = h.copy()
            d.location = (x, -0.2 + 0.09, 1.475)
            col.objects.link(d)
        add_light('s', 'AREA', 160, (1, 0.9, 0.8), (-3.4, 3.2, 3.2), rot=(-0.9, 0, 0), radius=1)
        render_shot(os.path.join(out, 'hotel_stand.png'), (-2.4, 3.6, 1.5), (-3.45, 0, 0.9), 38)
        render_shot(os.path.join(out, 'hotel_beds.png'), (-1.6, -2.6, 2.4), (0.1, 1.3, 0.4), 30)
        render_shot(os.path.join(out, 'hotel_sit.png'), (2.3, 3.0, 1.5), (2.5, 0, 0.7), 42)
        render_shot(os.path.join(out, 'hotel_props.png'), (7.6, 5.2, 1.9), (7.6, 0, 0.7), 28)


main()
