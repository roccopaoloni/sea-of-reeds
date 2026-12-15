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
        self.dark_d = np.full(self.X.shape, 1e3, dtype=np.float32)

    def mark_dark(self, d):
        """Record an anatomical hollow (eye socket, screaming mouth, deep gash) for abyssal vertex darkening."""
        self.dark_d = np.minimum(self.dark_d, d)
        return self

    def sample_dark(self, pts):
        """Trilinear sample of the dark-hollow field at points (N, 3)."""
        return self._sample_grid(self.dark_d, pts)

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

    def press_face(self, c, normal, size, k=None, scream=1.0, roll=0.0, relief=1.0):
        """Push an agonised, unmistakable human face out from under taut skin at c, looking along normal."""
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
        k = 0.26 * s if k is None else k

        def at(x, y, z):
            return np.array(c, dtype=np.float32) + (r * x + u * y + n * z * relief) * s

        px, py, pz = self.X - c[0], self.Y - c[1], self.Z - c[2]
        lx = (px * r[0] + py * r[1] + pz * r[2]) / s
        ly = (px * u[0] + py * u[1] + pz * u[2]) / s
        lz = (px * n[0] + py * n[1] + pz * n[2]) / (s * max(relief, 0.25))

        def el(cx, cy, cz, a, b, d):
            x, y, z = lx - cx, ly - cy, lz - cz
            k0 = np.sqrt((x / a) ** 2 + (y / b) ** 2 + (z / d) ** 2)
            k1 = np.sqrt((x / a ** 2) ** 2 + (y / b ** 2) ** 2 + (z / d ** 2) ** 2)
            return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6) * s

        # Solid stretched-skin facial mask pushing cleanly forward from the body surface
        self.add(el(0, 0.06, 0.05, 0.42, 0.58, 0.44), k)
        # Elongated screaming jaw & chin pushing taut skin outward
        self.add(el(0, -0.34, 0.14, 0.25, 0.28, 0.30), 0.16 * s)
        # Prominent forehead / brow ridge & clear human nose bridge
        self.add(el(0, 0.29, 0.34, 0.34, 0.085, 0.16), 0.08 * s)
        self.add(self.capsule(at(0, 0.24, 0.42), at(0, -0.02, 0.56), 0.052 * s, 0.082 * s), 0.07 * s)
        # Clear human eye sockets + high cheekbones
        for sx in (-1, 1):
            self.add(el(sx * 0.25, -0.02, 0.32, 0.12, 0.11, 0.15), 0.08 * s)
            # Shallow crisp orbital depression (never punches holes through the torso!)
            self.cut(el(sx * 0.165, 0.14, 0.50, 0.115, 0.092, 0.16), 0.045 * s)
            self.mark_dark(el(sx * 0.165, 0.14, 0.40, 0.135, 0.105, 0.19))
        # Unmistakable wide-open O-shaped screaming mouth
        my = -0.28 - 0.04 * scream
        self.cut(el(0, my, 0.48, 0.125, 0.095 + 0.13 * scream, 0.21), 0.045 * s)
        self.mark_dark(el(0, my, 0.36, 0.145, 0.115 + 0.15 * scream, 0.24))
        return self

    def press_hand(self, c, normal, size, roll=0.0, splay=1.0):
        """Push a desperate 5-fingered human hand outward from under the skin at c."""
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

        def at(x, y, z):
            return np.array(c, dtype=np.float32) + (r * x + u * y + n * z) * s

        # Palm pushing taut skin out
        self.add(self.capsule(at(0, -0.25, -0.10), at(0, 0.10, 0.22), 0.18 * s, 0.22 * s), 0.22 * s)
        # Five bony fingers tenting the skin desperately
        fingers = [
            (-0.34, -0.02, -0.56 * splay, 0.22, 0.42),
            (-0.18, 0.14, -0.28 * splay, 0.62, 0.50),
            (-0.02, 0.18, -0.02 * splay, 0.72, 0.54),
            (0.14, 0.14, 0.24 * splay, 0.64, 0.48),
            (0.28, 0.08, 0.44 * splay, 0.48, 0.40),
        ]
        for bx, by, tx, ty, push in fingers:
            mx, my = (bx + tx) * 0.5, (by + ty) * 0.5
            self.add(self.chain(
                [at(bx, by, 0.12), at(mx, my, push * 0.72), at(tx, ty, push)],
                [0.068 * s, 0.056 * s, 0.044 * s], 0.04 * s
            ), 0.11 * s)
        return self

    # -- output --
    def _sample_grid(self, grid_arr, pts):
        g = (pts - self.lo) / self.res
        mx = np.array(grid_arr.shape) - 2
        i = np.clip(np.floor(g).astype(int), 0, mx)
        f = np.clip(g - i, 0, 1)
        out = np.zeros(len(pts), dtype=np.float32)
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    w = ((f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1])
                         * (f[:, 2] if dz else 1 - f[:, 2]))
                    out += w * grid_arr[i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz]
        return out

    def sample(self, pts):
        """Trilinear sample of the field at points (N, 3)."""
        return self._sample_grid(self.d, pts)

    def to_object(self, name, tris, mat, col, loc=(0, 0, 0), uv_scale=1.0, smooth=True, tint=None,
                  ao_dist=None, ao_strength=1.0, uv_mode='box', cavity_boost=0.0, dark_strength=0.0):
        """Polygonise, decimate to `tris`, project UVs, bake occlusion + cavity + hollows x tint into Col."""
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
            if uv_mode == 'cylindrical_z':
                for lp in f.loops:
                    p = lp.vert.co
                    ang = math.atan2(p.x, p.y) / (2.0 * math.pi)
                    lp[uv].uv = (ang * 6.0 * uv_scale, p.z * uv_scale)
            elif uv_mode == 'cylindrical_y':
                for lp in f.loops:
                    p = lp.vert.co
                    ang = math.atan2(p.x, p.z) / (2.0 * math.pi)
                    lp[uv].uv = (ang * 4.0 * uv_scale, p.y * uv_scale)
            else:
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
        for w, m in ((0.45, 0.35), (0.35, 1.0), (0.20, 2.2)):
            ao += w * np.clip(self.sample(co + no * step * m) / (step * m), 0, 1)
        ao = 1.0 - ao_strength * (1.0 - np.clip(ao, 0, 1))
        if cavity_boost > 0.0:
            # Estimate local mean curvature: convex bony ridges brighten slightly, concave folds darken sharply
            d_out = self.sample(co + no * (step * 0.45))
            d_in = self.sample(co - no * (step * 0.45))
            curv = np.clip((d_out + d_in) / (step * 0.9), -1.0, 1.0)
            # Positive curv = ridge, negative curv = crevice
            ao = np.clip(ao * (1.0 + curv * cavity_boost), 0.08, 1.25)
        rgb = np.ones((len(co), 3), dtype=np.float32) if tint is None else np.asarray(tint(co, no), dtype=np.float32)
        rgb = rgb * ao[:, None]
        if dark_strength > 0.0:
            hd = self.sample_dark(co)
            hmask = np.clip(1.0 - hd / max(step * 0.55, 1e-3), 0.0, 1.0) * dark_strength
            rgb = rgb * (1.0 - hmask[:, None]) + np.array([0.035, 0.015, 0.014], dtype=np.float32) * hmask[:, None]
        rgb = np.clip(rgb, 0, 1)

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
