"""
Signed-distance-field sculpting for PS1 creatures (Blender 5.3+, bundled OpenVDB).

Lofted tubes always read as tubes. Here a creature is a field: blend masses, carve hollows, press faces out
from under the skin, then polygonise, decimate to a PS1 budget and bake occlusion from the same field.
"""
import math

import bmesh
import bpy
import numpy as np
import openvdb


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b * (1 - h) + a * h - k * h * (1 - h)


class Field:
    """A distance field sampled on a regular grid. Coordinates are in the part's local space (Blender Z-up)."""

    def __init__(self, lo, hi, res):
        self.lo = np.array(lo, dtype=np.float32)
        self.res = float(res)
        n = np.ceil((np.array(hi) - np.array(lo)) / res).astype(int) + 1
        ax = [self.lo[i] + np.arange(n[i], dtype=np.float32) * res for i in range(3)]
        self.X, self.Y, self.Z = np.meshgrid(*ax, indexing='ij')
        self.d = np.full(self.X.shape, 1e3, dtype=np.float32)

    # -- primitives (return distance arrays) --
    def ellipsoid(self, c, r, rot_x=0.0, rot_y=0.0, rot_z=0.0):
        x, y, z = self._local(c, rot_x, rot_y, rot_z)
        rx, ry, rz = r
        k0 = np.sqrt((x / rx) ** 2 + (y / ry) ** 2 + (z / rz) ** 2)
        k1 = np.sqrt((x / rx ** 2) ** 2 + (y / ry ** 2) ** 2 + (z / rz ** 2) ** 2)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)

    def capsule(self, a, b, ra, rb=None):
        rb = ra if rb is None else rb
        a = np.array(a, dtype=np.float32)
        b = np.array(b, dtype=np.float32)
        ab = b - a
        px, py, pz = self.X - a[0], self.Y - a[1], self.Z - a[2]
        t = np.clip((px * ab[0] + py * ab[1] + pz * ab[2]) / max(float(ab @ ab), 1e-9), 0, 1)
        dx, dy, dz = px - ab[0] * t, py - ab[1] * t, pz - ab[2] * t
        return np.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t)

    def chain(self, pts, radii, k=0.0):
        out = None
        for i in range(len(pts) - 1):
            c = self.capsule(pts[i], pts[i + 1], radii[i], radii[i + 1])
            out = c if out is None else (np.minimum(out, c) if k <= 0 else smin(out, c, k))
        return out

    def box(self, c, half, round_r=0.0, rot_x=0.0, rot_y=0.0, rot_z=0.0):
        x, y, z = self._local(c, rot_x, rot_y, rot_z)
        qx, qy, qz = np.abs(x) - half[0] + round_r, np.abs(y) - half[1] + round_r, np.abs(z) - half[2] + round_r
        out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
        return out + np.minimum(np.maximum(qx, np.maximum(qy, qz)), 0) - round_r

    def _local(self, c, rx, ry, rz):
        x, y, z = self.X - c[0], self.Y - c[1], self.Z - c[2]
        if rz:
            s, co = math.sin(-rz), math.cos(-rz)
            x, y = x * co - y * s, x * s + y * co
        if ry:
            s, co = math.sin(-ry), math.cos(-ry)
            x, z = x * co + z * s, -x * s + z * co
        if rx:
            s, co = math.sin(-rx), math.cos(-rx)
            y, z = y * co - z * s, y * s + z * co
        return x, y, z

    # -- combination --
    def add(self, d, k=0.0):
        self.d = np.minimum(self.d, d) if k <= 0 else smin(self.d, d, k)
        return self

    def cut(self, d, k=0.0):
        self.d = np.maximum(self.d, -d) if k <= 0 else -smin(-self.d, d, k)
        return self

    def noise(self, amp, freq, seed=0):
        rng = np.random.default_rng(seed)
        acc = np.zeros_like(self.d)
        for _ in range(5):
            v = rng.normal(size=3)
            v = v / np.linalg.norm(v) * freq * rng.uniform(0.6, 1.5)
            acc += np.sin(self.X * v[0] + self.Y * v[1] + self.Z * v[2] + rng.uniform(0, 6.28))
        self.d = self.d + acc * (amp / 5.0)
        return self

    def press_face(self, c, normal, size, k=None, scream=1.0, roll=0.0):
        """Push a human face out from under the skin at c, looking along normal."""
        n = np.array(normal, dtype=np.float32)
        n /= np.linalg.norm(n)
        up = np.array([0.0, 0.0, 1.0], dtype=np.float32)
        if abs(float(n @ up)) > 0.92:
            up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
        r = np.cross(up, n)
        r /= np.linalg.norm(r)
        u = np.cross(n, r)
        cr, sr = math.cos(roll), math.sin(roll)
        r, u = r * cr + u * sr, u * cr - r * sr
        s = size
        k = 0.22 * s if k is None else k

        def at(x, y, z):
            return np.array(c, dtype=np.float32) + (r * x + u * y + n * z) * s

        px, py, pz = self.X - c[0], self.Y - c[1], self.Z - c[2]
        lx = (px * r[0] + py * r[1] + pz * r[2]) / s
        ly = (px * u[0] + py * u[1] + pz * u[2]) / s
        lz = (px * n[0] + py * n[1] + pz * n[2]) / s

        def el(cx, cy, cz, a, b, d):
            x, y, z = lx - cx, ly - cy, lz - cz
            k0 = np.sqrt((x / a) ** 2 + (y / b) ** 2 + (z / d) ** 2)
            k1 = np.sqrt((x / a ** 2) ** 2 + (y / b ** 2) ** 2 + (z / d ** 2) ** 2)
            return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6) * s

        self.add(el(0, 0.06, 0.05, 0.42, 0.60, 0.44), k)
        self.add(self.capsule(at(0, 0.22, 0.46), at(0, -0.02, 0.56), 0.05 * s, 0.085 * s), 0.10 * s)
        self.add(el(0, 0.27, 0.36, 0.33, 0.075, 0.14), 0.10 * s)
        for sx in (-1, 1):
            self.cut(el(sx * 0.165, 0.14, 0.50, 0.115, 0.095, 0.17), 0.07 * s)
            self.add(el(sx * 0.25, -0.05, 0.30, 0.11, 0.12, 0.12), 0.09 * s)
        self.cut(el(0, -0.30 - 0.05 * scream, 0.44, 0.115, 0.07 + 0.15 * scream, 0.26), 0.06 * s)
        return self

    # -- output --
    def sample(self, pts):
        """Trilinear sample of the field at points (N, 3)."""
        g = (pts - self.lo) / self.res
        mx = np.array(self.d.shape) - 2
        i = np.clip(np.floor(g).astype(int), 0, mx)
        f = np.clip(g - i, 0, 1)
        out = np.zeros(len(pts), dtype=np.float32)
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    w = ((f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1])
                         * (f[:, 2] if dz else 1 - f[:, 2]))
                    out += w * self.d[i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz]
        return out

    def to_object(self, name, tris, mat, col, loc=(0, 0, 0), uv_scale=1.0, smooth=True, tint=None,
                  ao_dist=None, ao_strength=1.0):
        """Polygonise, decimate to `tris`, box-project UVs, bake occlusion x tint(points) into Col."""
        # Keep the field small away from the surface so the grid stays a sane level set
        band = np.clip(self.d, -self.res * 40, self.res * 40)
        grid = openvdb.FloatGrid(float(self.res * 40))
        grid.copyFromArray(band.astype(np.float32))
        pts, tri, quads = grid.convertToPolygons(0.0, 0.0)
        pts = pts * self.res + self.lo
        faces = [tuple(int(v) for v in q) for q in quads] + [tuple(int(v) for v in t) for t in tri]
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([tuple(float(c) for c in p) for p in pts], [], faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        col.objects.link(obj)
        total = sum(len(f) - 2 for f in faces)
        dec = obj.modifiers.new('dec', 'DECIMATE')
        dec.ratio = min(1.0, tris / max(total, 1))
        dg = bpy.context.evaluated_depsgraph_get()
        low = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
        obj.modifiers.clear()
        obj.data = low
        low.name = name

        bm = bmesh.new()
        bm.from_mesh(low)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        uv = bm.loops.layers.uv.new('UVMap')
        for f in bm.faces:
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for lp in f.loops:
                p = lp.vert.co
                if az >= ax and az >= ay:
                    lp[uv].uv = (p.x * uv_scale, p.y * uv_scale)
                elif ax >= ay:
                    lp[uv].uv = (p.y * uv_scale, p.z * uv_scale)
                else:
                    lp[uv].uv = (p.x * uv_scale, p.z * uv_scale)
        bm.to_mesh(low)
        bm.free()

        low.validate()
        co = np.array([v.co[:] for v in low.vertices], dtype=np.float32)
        no = np.array([v.normal[:] for v in low.vertices], dtype=np.float32)
        step = ao_dist if ao_dist else self.res * 5
        ao = np.zeros(len(co), dtype=np.float32)
        for w, m in ((0.45, 0.4), (0.35, 1.0), (0.2, 2.0)):
            ao += w * np.clip(self.sample(co + no * step * m) / (step * m), 0, 1)
        ao = 1.0 - ao_strength * (1.0 - np.clip(ao, 0, 1))
        rgb = np.ones((len(co), 3), dtype=np.float32) if tint is None else np.asarray(tint(co, no), dtype=np.float32)
        rgb = np.clip(rgb * ao[:, None], 0, 1)

        ca = low.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
        ca.data.foreach_set('color', np.concatenate([rgb, np.ones((len(co), 1), np.float32)], 1).ravel())
        low.color_attributes.active_color = ca
        for p in low.polygons:
            p.use_smooth = smooth
        low.materials.clear()
        low.materials.append(mat)
        obj.location = loc
        print(f'[sdf] {name}: {total} -> {len(low.polygons)} tris, size {np.round(co.max(0) - co.min(0), 2)}')
        return obj
