"""
First-person hands and tools, and the furniture of the Yellow and Red tests.

blender --background --python models/scripts/build_props.py
Forward is +Y here, which glTF turns into -Z, the way a Three.js camera looks.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_horrors import (ASSETS_DIR, BLEND_DIR, PUBLIC_MODELS_DIR, export_collection_glb, make_collection,  # noqa: E402
                           make_ps1_material, reset_scene)
from sdf_sculpt import Field  # noqa: E402

N = 64


def grain(base, spread, seed, streak=None, weave=0.0, spots=0, spot_col=(0, 0, 0), lines=0):
    """A 64 px swatch: base colour, value noise, and one kind of wear."""
    rng = np.random.default_rng(seed)
    v = rng.normal(size=(N, N)) * spread
    coarse = np.kron(rng.normal(size=(8, 8)), np.ones((8, 8))) * spread * 0.8
    v = v + coarse
    if streak == 'x':
        v += np.repeat(rng.normal(size=(N, 1)), N, 1) * spread * 1.6
    if streak == 'y':
        v += np.repeat(rng.normal(size=(1, N)), N, 0) * spread * 1.6
    if weave:
        yy, xx = np.mgrid[0:N, 0:N]
        v += ((xx // 2 + yy // 2) % 2 - 0.5) * weave
    img = np.ones((N, N, 4), np.float32)
    for c in range(3):
        img[..., c] = np.clip(base[c] * (1 + v), 0, 1)
    for _ in range(spots):
        x, y, r = rng.integers(0, N), rng.integers(0, N), rng.integers(1, 5)
        yy, xx = np.mgrid[0:N, 0:N]
        m = ((xx - x) ** 2 + (yy - y) ** 2 < r * r) & (rng.random((N, N)) > 0.35)
        img[m, :3] = img[m, :3] * 0.45 + np.array(spot_col) * 0.55
    for _ in range(lines):
        y = rng.integers(0, N)
        x0 = rng.integers(0, N - 14)
        img[y, x0:x0 + rng.integers(5, 14), :3] = np.clip(np.array(base) * 1.8 + 0.1, 0, 1)
    return img


def materials():
    m = {}

    def add(name, img, rough, metal=0.0, **kw):
        m[name] = make_ps1_material('PR_' + name, img, roughness=rough, metallic=metal, use_vcol=True, **kw)

    add('glove', grain((0.27, 0.17, 0.10), 0.13, 1, spots=10, spot_col=(0.1, 0.06, 0.04)), 0.72)
    add('canvas', grain((0.33, 0.31, 0.22), 0.08, 2, weave=0.22, spots=6, spot_col=(0.15, 0.13, 0.09)), 0.95)
    add('steel', grain((0.20, 0.215, 0.235), 0.10, 3, streak='x', lines=9), 0.42, 0.35)
    add('olive', grain((0.20, 0.23, 0.16), 0.08, 4, spots=9, spot_col=(0.30, 0.17, 0.08), lines=5), 0.7, 0.2)
    add('brass', grain((0.55, 0.39, 0.15), 0.12, 5, spots=7, spot_col=(0.16, 0.20, 0.13)), 0.42, 0.55)
    add('walnut', grain((0.34, 0.18, 0.095), 0.10, 6, streak='y'), 0.62)
    add('bone', grain((0.70, 0.64, 0.50), 0.06, 7, streak='y', spots=8, spot_col=(0.35, 0.22, 0.10)), 0.5)
    add('beige', grain((0.58, 0.53, 0.40), 0.045, 8, spots=7, spot_col=(0.38, 0.29, 0.15)), 0.75)
    add('fabric', grain((0.40, 0.36, 0.22), 0.07, 9, weave=0.20, spots=4, spot_col=(0.22, 0.17, 0.08)), 0.97)
    add('laminate', grain((0.46, 0.35, 0.19), 0.06, 10, streak='x', spots=3, spot_col=(0.2, 0.14, 0.07)), 0.55)
    add('dark', grain((0.065, 0.065, 0.07), 0.16, 11), 0.6)
    add('grey', grain((0.33, 0.345, 0.33), 0.06, 12, streak='y', spots=6, spot_col=(0.24, 0.15, 0.08)), 0.6, 0.15)
    add('screen', grain((0.035, 0.05, 0.04), 0.1, 13), 0.15)
    add('glass', grain((0.42, 0.47, 0.42), 0.05, 14, streak='y'), 0.12)
    add('stone', grain((0.40, 0.085, 0.065), 0.12, 15, spots=12, spot_col=(0.16, 0.03, 0.03)), 0.5)
    add('dough', grain((0.46, 0.28, 0.12), 0.1, 16, spots=12, spot_col=(0.25, 0.12, 0.04)), 0.7)
    add('icing', grain((0.62, 0.50, 0.46), 0.07, 17, spots=12, spot_col=(0.55, 0.45, 0.2)), 0.35)
    add('paper', grain((0.74, 0.70, 0.56), 0.04, 18, lines=0, spots=3, spot_col=(0.5, 0.4, 0.2)), 0.9)
    return m


class Build:
    """Boxes, cylinders and lathes, each in its own material, joined into one named object."""

    def __init__(self, name, col, mats, uv=3.0):
        self.name, self.col, self.mats, self.uv = name, col, mats, uv
        self.bm = bmesh.new()
        self.slots = []
        self.uvl = self.bm.loops.layers.uv.new('UVMap')

    def _tag(self, faces, mat):
        if mat not in self.slots:
            self.slots.append(mat)
        i = self.slots.index(mat)
        for f in faces:
            f.material_index = i
            f.normal_update()
            n = f.normal
            a = max(range(3), key=lambda k: abs(n[k]))
            u, v = [(1, 2), (0, 2), (0, 1)][a]
            for lp in f.loops:
                lp[self.uvl].uv = (lp.vert.co[u] * self.uv, lp.vert.co[v] * self.uv)

    def box(self, mat, c, s, rot=(0, 0, 0), taper=1.0):
        mx = Matrix.Translation(c) @ (Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X'))
        r = bmesh.ops.create_cube(self.bm, size=1)
        for v in r['verts']:
            k = taper if v.co.z > 0 else 1.0
            v.co = mx @ Vector((v.co.x * s[0] * k, v.co.y * s[1] * k, v.co.z * s[2]))
        self._tag({f for v in r['verts'] for f in v.link_faces}, mat)
        return self

    def cyl(self, mat, a, b, ra, rb=None, seg=10, caps=True):
        rb = ra if rb is None else rb
        a, b = Vector(a), Vector(b)
        d = b - a
        r = bmesh.ops.create_cone(self.bm, cap_ends=caps, segments=seg, radius1=ra, radius2=rb, depth=d.length)
        mx = Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        for v in r['verts']:
            v.co = mx @ v.co
        self._tag({f for v in r['verts'] for f in v.link_faces}, mat)
        return self

    def ring(self, mat, c, axis, big, small, seg=14, sub=6):
        rows = []
        q = Vector(axis).to_track_quat('Z', 'Y').to_matrix()
        for i in range(seg):
            t = 2 * math.pi * i / seg
            row = []
            for j in range(sub):
                p = 2 * math.pi * j / sub
                rr = big + small * math.cos(p)
                row.append(self.bm.verts.new(Vector(c) + q @ Vector((rr * math.cos(t), rr * math.sin(t), small * math.sin(p)))))
            rows.append(row)
        fs = []
        for i in range(seg):
            for j in range(sub):
                fs.append(self.bm.faces.new((rows[i][j], rows[(i + 1) % seg][j], rows[(i + 1) % seg][(j + 1) % sub], rows[i][(j + 1) % sub])))
        self._tag(fs, mat)
        return self

    def done(self, loc=(0, 0, 0), grime=0.35):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for s in self.slots:
            me.materials.append(self.mats[s])
        ob = bpy.data.objects.new(self.name, me)
        self.col.objects.link(ob)
        ob.location = loc
        z = np.array([v.co.z for v in me.vertices]) if me.vertices else np.zeros(1)
        lo, hi = z.min(), z.max()
        rng = np.random.default_rng(len(me.vertices))
        ca = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
        for i, v in enumerate(me.vertices):
            k = 1 - grime * (1 - min(1, (v.co.z - lo) / max(hi - lo, 1e-4) * 1.6 + 0.2)) - rng.random() * 0.10
            ca.data[i].color = (k, k, k * 0.97, 1)
        me.color_attributes.active_color = ca
        for p in me.polygons:
            p.use_smooth = False
        return ob


def arm(f, wrist, elbow):
    """Glove cuff and a canvas sleeve, as separate fields so they keep their own material."""
    w, e = np.array(wrist, float), np.array(elbow, float)
    d = (e - w) / np.linalg.norm(e - w)
    f.add(f.capsule(tuple(w - d * 0.02), tuple(w + d * 0.05), 0.030, 0.036), 0.022)
    return w, e, d


def sleeve(name, wrist, elbow, mats, col, loc):
    w, e = np.array(wrist, float), np.array(elbow, float)
    d = (e - w) / np.linalg.norm(e - w)
    lo, hi = np.minimum(w, e) - 0.11, np.maximum(w, e) + 0.11
    f = Field(lo, hi, 0.0052)
    f.add(f.capsule(tuple(w + d * 0.035), tuple(e), 0.044, 0.066))
    for i in range(6):
        t = 0.05 + i * 0.055
        p = w + d * t
        f.add(f.capsule(tuple(p - d * 0.004), tuple(p + d * 0.004), 0.049 + (i % 2) * 0.005 + i * 0.003), 0.012)
    f.cut(f.capsule(tuple(w - d * 0.05), tuple(w + d * 0.036), 0.036), 0.004)
    f.noise(0.0035, 46, seed=3)
    return f.to_object(name, 420, mats['canvas'], col, loc=loc, uv_scale=9, ao_dist=0.02, smooth=False)


def build_hands(mats, col):
    # --- Revolver. Origin sits on the frame, just above the trigger.
    def gun(name, metal, grip, odd=False):
        b = Build(name, col, mats, uv=14)
        b.box(metal, (0, 0.005, 0.012), (0.026, 0.105, 0.046))
        b.box(metal, (0, -0.040, 0.020), (0.022, 0.030, 0.036), rot=(0.5, 0, 0))
        b.cyl(metal, (0, 0.050, 0.026), (0, 0.205, 0.026), 0.0118, 0.0105, seg=8)
        b.box(metal, (0, 0.120, 0.039), (0.007, 0.160, 0.008))
        b.box(metal, (0, 0.110, 0.0105), (0.011, 0.115, 0.013))
        b.box(metal, (0, 0.196, 0.047), (0.004, 0.014, 0.012))
        b.box(metal, (0, -0.046, 0.047), (0.013, 0.008, 0.008))
        chambers = 9 if odd else 6
        b.cyl(metal, (0, -0.018, 0.012), (0, 0.034, 0.012), 0.0245 if odd else 0.0222, seg=chambers * 2)
        for i in range(chambers):
            a = 2 * math.pi * i / chambers
            b.cyl('dark', (math.cos(a) * 0.0148, 0.0335, 0.012 + math.sin(a) * 0.0148),
                  (math.cos(a) * 0.0148, 0.0355, 0.012 + math.sin(a) * 0.0148), 0.0046, seg=6)
        b.box(metal, (0, -0.062, 0.046), (0.008, 0.012, 0.026), rot=(-0.55, 0, 0))
        b.ring(metal, (0, 0.008, -0.024), (1, 0, 0), 0.0205, 0.0028, seg=10, sub=4)
        b.box(metal, (0, 0.004, -0.018), (0.005, 0.005, 0.022), rot=(0.25, 0, 0))
        for i, (y, z, w) in enumerate([(-0.052, -0.012, 0.027), (-0.062, -0.040, 0.031), (-0.071, -0.068, 0.034), (-0.076, -0.088, 0.032)]):
            b.box(grip, (0, y, z), (w, 0.042 + i * 0.002, 0.031), rot=(0.28, 0, 0))
        if odd:
            for i in range(5):
                b.ring('brass', (0, 0.075 + i * 0.026, 0.026), (0, 1, 0), 0.0135, 0.0022, seg=8, sub=4)
            b.cyl('stone', (-0.0185, -0.066, -0.05), (0.0185, -0.066, -0.05), 0.011, seg=10)
        b.done(grime=0.2)

        f = Field((-0.075, -0.18, -0.15), (0.085, 0.085, 0.06), 0.0030)
        f.add(f.ellipsoid((0.020, -0.082, -0.040), (0.027, 0.032, 0.046), rot_x=0.28))
        f.add(f.ellipsoid((0.004, -0.098, -0.030), (0.030, 0.024, 0.036)), 0.016)
        for i in range(3):
            z, y = -0.040 - i * 0.0235, -0.034 - i * 0.0075
            f.add(f.chain([(0.032, y - 0.026, z), (0.030, y + 0.004, z - 0.001), (0.008, y + 0.014, z - 0.003), (-0.019, y + 0.004, z - 0.002)],
                          [0.0135, 0.0125, 0.0120, 0.0105], 0.004), 0.004)
        f.add(f.chain([(0.028, -0.060, -0.016), (0.026, -0.020, -0.010), (0.017, 0.006, -0.015), (0.004, 0.010, -0.020)],
                      [0.0135, 0.0120, 0.0108, 0.0095], 0.004), 0.005)
        f.add(f.chain([(-0.012, -0.094, -0.016), (-0.024, -0.060, 0.000), (-0.022, -0.026, 0.006)], [0.0155, 0.0130, 0.0110], 0.005), 0.008)
        w, e = (0.018, -0.130, -0.052), (0.085, -0.400, -0.150)
        arm(f, w, e)
        f.noise(0.0009, 190, seed=8)
        f.to_object(name + '_Hand', 900, mats['glove'], col, uv_scale=16, ao_dist=0.012)
        sleeve(name + '_Sleeve', w, e, mats, col, (0, 0, 0))

    gun('FP_Revolver', 'steel', 'walnut')
    gun('FP_Strange', 'bone', 'walnut', odd=True)

    # --- Battery hand lamp, gripped from above. Origin at the centre of the body.
    b = Build('FP_Lantern', col, mats, uv=8)
    b.box('olive', (0, -0.010, -0.012), (0.094, 0.135, 0.088))
    b.box('steel', (0, -0.010, 0.0345), (0.100, 0.141, 0.006))
    b.box('steel', (0, -0.010, -0.0585), (0.100, 0.141, 0.006))
    b.cyl('olive', (0, 0.052, 0.000), (0, 0.092, 0.000), 0.036, 0.056, seg=12)
    b.cyl('brass', (0, 0.090, 0.000), (0, 0.104, 0.000), 0.0595, 0.0595, seg=12, caps=False)
    b.ring('brass', (0, 0.104, 0.000), (0, 1, 0), 0.0555, 0.0048, seg=12, sub=5)
    for y in (-0.060, 0.044):
        b.cyl('steel', (0, y, 0.034), (0, y, 0.084), 0.0055, seg=6)
    b.cyl('walnut', (0, -0.062, 0.084), (0, 0.046, 0.084), 0.0115, seg=8)
    b.box('dark', (0.030, -0.04, 0.041), (0.012, 0.020, 0.010))
    for i in range(3):
        b.box('dark', (-0.0475, -0.045 + i * 0.035, -0.012), (0.002, 0.016, 0.05))
    b.done(grime=0.25)
    # --- Right hand gripping the battery lamp handle naturally (briefcase/lantern carry):
    # Back of hand on the right (+X), 4 fingers wrapping UNDER the handle and curling UP on the left (-X),
    # index at front (+Y) to pinky at back (-Y), and thumb wrapping forward OVER THE TOP (+Z) from right to left.
    f = Field((-0.075, -0.175, 0.025), (0.115, 0.080, 0.160), 0.0030)
    # Palm / metacarpal body on the right-upper side of the handle
    f.add(f.ellipsoid((0.028, -0.012, 0.088), (0.024, 0.048, 0.028), rot_y=-0.22))
    # 4 fingers (index at front +Y -> pinky at back -Y): down the right (+X), under (-Z), curling up the left (-X)
    for i in range(4):
        y = 0.028 - i * 0.0245
        r_scale = (1.02, 1.00, 0.96, 0.88)[i]
        tip_z = (0.095, 0.097, 0.094, 0.088)[i]
        f.add(f.chain([
            (0.030, y, 0.082),
            (0.024, y, 0.065),
            (0.000, y, 0.060),
            (-0.021, y, 0.072),
            (-0.019, y, tip_z),
        ], [r * r_scale for r in (0.0132, 0.0124, 0.0118, 0.0110, 0.0098)], 0.004), 0.0045)
    # Right thumb: starts from upper-inner-back of palm, curves forward (+Y) and left (-X) over the TOP of the handle
    f.add(f.chain([
        (0.024, -0.022, 0.104),
        (0.008, 0.008, 0.111),
        (-0.010, 0.030, 0.105),
        (-0.018, 0.040, 0.096),
    ], [0.0155, 0.0138, 0.0120, 0.0105], 0.005), 0.008)
    w, e = (0.052, -0.088, 0.086), (0.172, -0.335, 0.012)
    f.add(f.capsule((0.032, -0.042, 0.088), w, 0.026, 0.030), 0.016)
    arm(f, w, e)
    f.noise(0.0009, 190, seed=9)
    f.to_object('FP_Lantern_Hand', 900, mats['glove'], col, uv_scale=16, ao_dist=0.012)
    sleeve('FP_Lantern_Sleeve', w, e, mats, col, (0, 0, 0))

    # --- Left hand holding the disc from behind to hold & press it flat onto the mirror.
    # Origin is at the disc's centre (radius 0.046, thickness 0.014, faces at y = +/-0.007).
    # True LEFT hand with BACK OF HAND facing viewer (-Y) and PALM facing forward (+Y, toward mirror):
    # thumb on the RIGHT (+X, medial/inner side), index->middle->ring->pinky running right (+X) to left (-X).
    f = Field((-0.145, -0.175, -0.165), (0.095, 0.045, 0.080), 0.0030)
    # Metacarpal palm body seated behind (-Y) and below (-Z) the disc so the glowing stone stays visible above the grip
    f.add(f.ellipsoid((-0.012, -0.030, -0.056), (0.041, 0.020, 0.038), rot_x=-0.12))
    # 4 fingers from INDEX (+X, right) -> MIDDLE -> RING -> PINKY (-X, far left),
    # arching up from the back-of-hand knuckles (-Y) to grip around the upper & left rim of the disc (+Y)
    finger_specs = [
        # Index (right-top rim)
        ([(0.019, -0.028, -0.026), (0.028, -0.022, 0.006), (0.027, -0.010, 0.036), (0.022, 0.004, 0.045)],
         [0.0126, 0.0114, 0.0104, 0.0092]),
        # Middle (top rim)
        ([(-0.003, -0.031, -0.025), (-0.004, -0.024, 0.010), (-0.005, -0.011, 0.042), (-0.005, 0.004, 0.050)],
         [0.0130, 0.0118, 0.0108, 0.0095]),
        # Ring (upper-left rim)
        ([(-0.025, -0.029, -0.028), (-0.033, -0.021, 0.002), (-0.036, -0.009, 0.029), (-0.032, 0.004, 0.037)],
         [0.0122, 0.0110, 0.0100, 0.0088]),
        # Pinky (outer-left rim)
        ([(-0.044, -0.025, -0.036), (-0.052, -0.016, -0.012), (-0.053, -0.006, 0.008), (-0.046, 0.004, 0.015)],
         [0.0112, 0.0100, 0.0090, 0.0080]),
    ]
    for pts, rads in finger_specs:
        f.add(f.chain(pts, rads, 0.004), 0.0055)
    # Left thumb on the RIGHT (+X, inner) side extending from lower-right palm to pinch the right rim of the disc
    f.add(f.chain([
        (0.018, -0.026, -0.068),
        (0.042, -0.019, -0.044),
        (0.052, -0.007, -0.018),
        (0.046, 0.004, 0.000),
    ], [0.0155, 0.0138, 0.0120, 0.0104], 0.005), 0.0085)
    # Natural straight-flowing left wrist & forearm coming from lower-left-camera (-X, -Y, -Z)
    w, e = (-0.026, -0.056, -0.104), (-0.160, -0.285, -0.205)
    f.add(f.capsule((-0.014, -0.036, -0.072), w, 0.026, 0.030), 0.016)
    arm(f, w, e)
    f.noise(0.0009, 190, seed=10)
    f.to_object('FP_Disc_Hand', 900, mats['glove'], col, uv_scale=16, ao_dist=0.012)
    sleeve('FP_Disc_Sleeve', w, e, mats, col, (0, 0, 0))


def build_furniture(mats, col):
    x = 0.0

    def at():
        nonlocal x
        x += 4.0
        return (x, 0, 0)

    b = Build('P_Desk', col, mats, 2)
    b.box('laminate', (0, 0, 0.735), (1.5, 0.75, 0.035))
    b.box('grey', (0, 0.34, 0.45), (1.44, 0.03, 0.5))
    for s in (-1, 1):
        b.box('grey', (s * 0.56, 0, 0.36), (0.36, 0.68, 0.70))
        for i in range(3):
            b.box('beige', (s * 0.56, -0.35, 0.16 + i * 0.22), (0.32, 0.02, 0.19))
            b.box('steel', (s * 0.56, -0.366, 0.19 + i * 0.22), (0.10, 0.014, 0.016))
    b.done(at())

    b = Build('P_Chair', col, mats, 3)
    b.box('fabric', (0, 0, 0.47), (0.46, 0.44, 0.07))
    b.box('fabric', (0, -0.22, 0.82), (0.42, 0.06, 0.42), rot=(0.12, 0, 0))
    b.box('steel', (0, -0.23, 0.58), (0.06, 0.03, 0.26))
    b.cyl('steel', (0, 0, 0.09), (0, 0, 0.45), 0.026, seg=6)
    for i in range(5):
        a = 2 * math.pi * i / 5
        b.box('steel', (math.cos(a) * 0.14, math.sin(a) * 0.14, 0.075), (0.28, 0.035, 0.03), rot=(0, 0.1, a))
        b.cyl('dark', (math.cos(a) * 0.27 - 0.012, math.sin(a) * 0.27, 0.03), (math.cos(a) * 0.27 + 0.012, math.sin(a) * 0.27, 0.03), 0.028, seg=6)
    b.done(at())

    b = Build('P_Terminal', col, mats, 5)
    b.box('beige', (0, 0.05, 0.20), (0.42, 0.34, 0.34), taper=0.94)
    b.box('beige', (0, 0.22, 0.20), (0.28, 0.18, 0.24), taper=0.85)
    b.box('dark', (0, -0.118, 0.215), (0.345, 0.012, 0.265))
    b.box('screen', (0, -0.126, 0.215), (0.30, 0.008, 0.22))
    b.box('beige', (0, 0.02, 0.025), (0.34, 0.26, 0.05))
    b.box('beige', (0, -0.30, 0.022), (0.44, 0.17, 0.03), rot=(0.09, 0, 0))
    for r in range(4):
        for c in range(11):
            b.box('dark' if (r + c) % 7 else 'stone', (-0.18 + c * 0.036, -0.358 + r * 0.036, 0.040 + r * 0.0032), (0.028, 0.028, 0.012))
    b.cyl('brass', (0.175, -0.128, 0.065), (0.175, -0.14, 0.065), 0.012, seg=6)
    b.done(at(), grime=0.15)

    b = Build('P_Partition', col, mats, 2)
    b.box('fabric', (0, 0, 0.78), (1.56, 0.05, 1.34))
    b.box('grey', (0, 0, 1.47), (1.60, 0.07, 0.05))
    b.box('grey', (0, 0, 0.08), (1.60, 0.07, 0.08))
    for s in (-1, 1):
        b.box('grey', (s * 0.79, 0, 0.76), (0.035, 0.07, 1.42))
        b.box('steel', (s * 0.7, 0, 0.02), (0.05, 0.28, 0.04))
    b.done(at())

    b = Build('P_Cabinet', col, mats, 2)
    b.box('grey', (0, 0.01, 0.67), (0.46, 0.60, 1.34))
    for i in range(4):
        b.box('grey', (0, -0.30, 0.19 + i * 0.32), (0.42, 0.025, 0.29))
        b.box('steel', (0, -0.325, 0.25 + i * 0.32), (0.13, 0.02, 0.022))
        b.box('paper', (0, -0.316, 0.19 + i * 0.32), (0.08, 0.008, 0.04))
    b.done(at())

    b = Build('P_Cooler', col, mats, 3)
    b.box('beige', (0, 0, 0.47), (0.31, 0.31, 0.94))
    b.box('dark', (0, -0.158, 0.74), (0.22, 0.01, 0.17))
    b.cyl('glass', (0, 0, 0.97), (0, 0, 1.28), 0.135, seg=10)
    b.cyl('glass', (0, 0, 0.93), (0, 0, 0.98), 0.06, 0.135, seg=10)
    for s in (-1, 1):
        b.box('steel', (s * 0.05, -0.18, 0.77), (0.025, 0.04, 0.03))
    b.done(at())

    b = Build('P_Phone', col, mats, 8)
    b.box('dark', (0, 0, 0.045), (0.20, 0.22, 0.09), taper=0.72)
    b.cyl('paper', (0, -0.045, 0.085), (0, -0.052, 0.094), 0.05, seg=12)
    b.box('dark', (0, 0.055, 0.112), (0.22, 0.045, 0.03))
    for s in (-1, 1):
        b.cyl('dark', (s * 0.095, 0.055, 0.075), (s * 0.095, 0.055, 0.115), 0.033, seg=8)
    b.done(at(), grime=0.1)

    b = Build('P_Donut', col, mats, 14)
    b.ring('dough', (0, 0, 0.022), (0, 0, 1), 0.036, 0.0205, seg=12, sub=6)
    b.ring('icing', (0, 0, 0.0285), (0, 0, 1), 0.036, 0.0185, seg=12, sub=6)
    b.cyl('paper', (0, 0, 0), (0, 0, 0.004), 0.085, 0.095, seg=12)
    b.done(at(), grime=0)

    b = Build('P_Safe', col, mats, 2.5)
    b.box('olive', (0, 0.30, 0.55), (0.82, 0.04, 1.10))
    b.box('olive', (0, 0, 1.07), (0.82, 0.64, 0.06))
    b.box('olive', (0, 0, 0.03), (0.82, 0.64, 0.06))
    for s in (-1, 1):
        b.box('olive', (s * 0.38, 0, 0.55), (0.06, 0.64, 1.10))
    b.box('dark', (0, 0.27, 0.55), (0.72, 0.02, 1.0))
    b.box('steel', (0, 0.04, 0.50), (0.70, 0.48, 0.018))
    p = at()
    b.done(p)
    b = Build('P_SafeDoor', col, mats, 2.5)
    b.box('olive', (0.36, -0.02, 0), (0.72, 0.07, 1.0))
    b.box('steel', (0.36, -0.06, 0), (0.60, 0.012, 0.88))
    b.cyl('steel', (0.40, -0.06, 0.12), (0.40, -0.10, 0.12), 0.055, seg=14)
    b.cyl('brass', (0.40, -0.10, 0.12), (0.40, -0.112, 0.12), 0.030, seg=10)
    for i in range(3):
        a = 2 * math.pi * i / 3 + 0.4
        b.cyl('steel', (0.40, -0.09, -0.14), (0.40 + math.cos(a) * 0.12, -0.09, -0.14 + math.sin(a) * 0.12), 0.011, seg=6)
    b.cyl('steel', (0.40, -0.06, -0.14), (0.40, -0.10, -0.14), 0.026, seg=8)
    b.done((p[0] - 0.36, p[1] - 0.30, 0.55))

    b = Build('P_Mainframe', col, mats, 1.6)
    b.box('grey', (0, 0, 0.98), (0.92, 0.70, 1.96))
    b.box('dark', (0, -0.352, 1.40), (0.80, 0.012, 0.84))
    b.box('beige', (0, -0.356, 0.72), (0.80, 0.02, 0.32))
    for r in range(3):
        for c in range(9):
            b.box(['stone', 'brass', 'dark'][(r * 5 + c * 7) % 3], (-0.32 + c * 0.08, -0.372, 0.64 + r * 0.08), (0.032, 0.016, 0.032))
    b.box('dark', (0, -0.356, 0.30), (0.72, 0.012, 0.34))
    for i in range(6):
        b.box('grey', (0, -0.366, 0.17 + i * 0.05), (0.68, 0.012, 0.014))
    b.done(at())
    b = Build('P_Reel', col, mats, 4)
    b.cyl('steel', (0, 0, 0), (0, -0.016, 0), 0.165, seg=16)
    b.cyl('dark', (0, -0.016, 0), (0, -0.022, 0), 0.125, seg=16)
    b.cyl('steel', (0, -0.022, 0), (0, -0.034, 0), 0.045, seg=8)
    for i in range(3):
        a = 2 * math.pi * i / 3
        b.box('steel', (math.cos(a) * 0.085, -0.024, math.sin(a) * 0.085), (0.15, 0.010, 0.030), rot=(0, -a, 0))
    b.done(at(), grime=0.05)

    # The disc itself: five concentric cuts and the mark from the farmer's necklace
    b = Build('P_Disc', col, mats, 6)
    b.cyl('stone', (0, 0, 0), (0, -0.018, 0), 0.085, 0.080, seg=20)
    for i, r in enumerate((0.070, 0.052, 0.034)):
        b.ring('dark', (0, -0.018, 0), (0, 1, 0), r, 0.0026, seg=20, sub=4)
    for i in range(5):
        a = 2 * math.pi * i / 5 + 0.3
        b.box('dark', (math.cos(a) * 0.052, -0.0185, math.sin(a) * 0.052), (0.034, 0.004, 0.005), rot=(0, -a, 0))
    b.cyl('dark', (0, -0.018, 0), (0, -0.020, 0), 0.014, seg=8)
    b.done(at(), grime=0.1)

    b = Build('P_Tank', col, mats, 1.0)
    b.cyl('grey', (0, 0, 0), (0, 0, 0.45), 1.0, 0.92, seg=12)
    b.cyl('grey', (0, 0, 3.9), (0, 0, 4.5), 0.92, 0.70, seg=12)
    for i in range(4):
        a = math.pi / 2 * i + 0.4
        b.cyl('steel', (math.cos(a) * 0.9, math.sin(a) * 0.9, 0.4), (math.cos(a) * 0.9, math.sin(a) * 0.9, 3.95), 0.045, seg=5)
    b.cyl('steel', (0, 0, 4.5), (0, 0, 6.4), 0.16, seg=6)
    b.done(at())

    b = Build('P_FloatCam', col, mats, 5)
    b.cyl('beige', (0, -0.16, 0), (0, 0.18, 0), 0.13, 0.10, seg=8)
    b.cyl('dark', (0, -0.16, 0), (0, -0.25, 0), 0.075, 0.095, seg=8)
    b.cyl('glass', (0, -0.245, 0), (0, -0.252, 0), 0.07, seg=8)
    b.ring('brass', (0, 0.0, 0), (0, 0, 1), 0.24, 0.022, seg=12, sub=4)
    for s in (-1, 1):
        b.box('steel', (s * 0.18, 0, 0), (0.12, 0.03, 0.02))
    b.box('stone', (0.06, -0.12, 0.12), (0.03, 0.03, 0.03))
    b.done(at(), grime=0.1)

    b = Build('P_Plinth', col, mats, 1.2)
    b.box('stone', (0, 0, 0.06), (0.70, 0.70, 0.12))
    b.box('stone', (0, 0, 0.55), (0.46, 0.46, 0.88), taper=0.86)
    b.box('stone', (0, 0, 1.04), (0.56, 0.56, 0.12))
    b.done(at())

    b = Build('P_Mirror', col, mats, 1.5)
    for s in (-1, 1):
        b.box('steel', (s * 0.86, 0, 1.25), (0.14, 0.16, 2.5))
    b.box('steel', (0, 0, 2.46), (1.86, 0.16, 0.14))
    b.box('steel', (0, 0, 0.05), (1.86, 0.30, 0.10))
    b.done(at())


def main():
    reset_scene()
    mats = materials()
    for name, fname, fn in (('FP_Rig', 'fp_rig.glb', build_hands), ('Props', 'props.glb', build_furniture)):
        c = make_collection(name)
        fn(mats, c)
        print('[props]', fname, sum(len(o.data.polygons) for o in c.objects), 'faces')
        for folder in (ASSETS_DIR, PUBLIC_MODELS_DIR):
            export_collection_glb(c, os.path.join(folder, fname))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, 'props_and_hands.blend'))


if __name__ == "__main__":
    main()
