"""
Shared PS1 low-poly modeling, procedural pixel-art texture generation,
vertex-color AO baking, glTF export, and EEVEE preview rendering utilities
for Sea of Reeds (SCP-093) — Blender 5.3+.
"""
import os
import math
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler


# ---------------------------------------------------------------------------
# Scene & Mesh Utilities
# ---------------------------------------------------------------------------

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Medium High Contrast'
    except Exception:
        pass
    scene.view_settings.exposure = 0.0
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.018, 0.02, 0.022, 1.0)
        bg.inputs[1].default_value = 0.45
    return scene


def make_collection(name, parent=None):
    col = bpy.data.collections.new(name)
    if parent is None:
        bpy.context.scene.collection.children.link(col)
    else:
        parent.children.link(col)
    return col


def link_obj(obj, col=None):
    if col is None:
        col = bpy.context.scene.collection
    col.objects.link(obj)
    return obj


def set_flat_or_auto_smooth(obj, smooth=False):
    mesh = obj.data
    if not hasattr(mesh, "polygons"):
        return
    for p in mesh.polygons:
        p.use_smooth = smooth


def auto_box_uv(bm, scale=1.0):
    """Assign clean tri-planar / box-projected UVs to all loops in a bmesh."""
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)


def planar_face_uv(bm, axis='Y', u_range=None, v_range=None):
    """Map object bounding coords onto [0,1]x[0,1] along chosen axis."""
    uv_layer = bm.loops.layers.uv.verify()
    verts = [v.co for v in bm.verts]
    if not verts:
        return
    xs = [c.x for c in verts]
    ys = [c.y for c in verts]
    zs = [c.z for c in verts]
    if axis == 'Y':
        u0, u1 = u_range or (min(xs), max(xs))
        v0, v1 = v_range or (min(zs), max(zs))
        du = max(u1 - u0, 1e-5)
        dv = max(v1 - v0, 1e-5)
        for f in bm.faces:
            for l in f.loops:
                l[uv_layer].uv = ((l.vert.co.x - u0) / du, (l.vert.co.z - v0) / dv)
    elif axis == 'X':
        u0, u1 = u_range or (min(ys), max(ys))
        v0, v1 = v_range or (min(zs), max(zs))
        du = max(u1 - u0, 1e-5)
        dv = max(v1 - v0, 1e-5)
        for f in bm.faces:
            for l in f.loops:
                l[uv_layer].uv = ((l.vert.co.y - u0) / du, (l.vert.co.z - v0) / dv)
    else:
        u0, u1 = u_range or (min(xs), max(xs))
        v0, v1 = v_range or (min(ys), max(ys))
        du = max(u1 - u0, 1e-5)
        dv = max(v1 - v0, 1e-5)
        for f in bm.faces:
            for l in f.loops:
                l[uv_layer].uv = ((l.vert.co.x - u0) / du, (l.vert.co.y - v0) / dv)


def paint_gradient_vcol(obj, z_min=0.0, z_max=3.0, bottom_mul=0.58, top_mul=1.0,
                        tint_bottom=(1.0, 1.0, 1.0), tint_top=(1.0, 1.0, 1.0)):
    """Bake subtle PS1 vertical grime / AO shading into a mesh's Color attribute."""
    mesh = obj.data
    if not hasattr(mesh, "vertices") or len(mesh.vertices) == 0:
        return
    if "Col" in mesh.color_attributes:
        ca = mesh.color_attributes["Col"]
    else:
        ca = mesh.color_attributes.new(name="Col", type='BYTE_COLOR', domain='CORNER')
    mesh.color_attributes.active_color = ca
    dz = max(z_max - z_min, 1e-4)
    mw = obj.matrix_world
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vco = mw @ mesh.vertices[mesh.loops[li].vertex_index].co
            t = max(0.0, min(1.0, (vco.z - z_min) / dz))
            t = t ** 0.72
            m = bottom_mul + (top_mul - bottom_mul) * t
            r = m * (tint_bottom[0] * (1 - t) + tint_top[0] * t)
            g = m * (tint_bottom[1] * (1 - t) + tint_top[1] * t)
            b = m * (tint_bottom[2] * (1 - t) + tint_top[2] * t)
            ca.data[li].color = (min(1.0, r), min(1.0, g), min(1.0, b), 1.0)


def create_mesh_obj(name, bm, mat=None, col=None, loc=(0, 0, 0), rot=(0, 0, 0),
                    scale=(1, 1, 1), uv_scale=1.0, auto_uv=True, smooth=False):
    if auto_uv:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        auto_box_uv(bm, scale=uv_scale)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.scale = scale
    if mat is not None:
        obj.data.materials.append(mat)
    set_flat_or_auto_smooth(obj, smooth=smooth)
    link_obj(obj, col)
    return obj


def add_box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), mat=None, col=None,
            bevel=0.0, uv_scale=1.0, planar_uv=None, smooth=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if planar_uv is not None:
        planar_face_uv(bm, axis=planar_uv)
        return create_mesh_obj(name, bm, mat, col, loc, rot, auto_uv=False, smooth=smooth)
    return create_mesh_obj(name, bm, mat, col, loc, rot, uv_scale=uv_scale, auto_uv=True, smooth=smooth)


def add_cyl(name, radius1, radius2, depth, segs=12, loc=(0, 0, 0), rot=(0, 0, 0),
            mat=None, col=None, cap_ends=True, uv_scale=1.0, smooth=False, planar_uv=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=cap_ends, cap_tris=False, segments=segs,
        radius1=radius1, radius2=radius2, depth=depth
    )
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if planar_uv is not None:
        planar_face_uv(bm, axis=planar_uv)
        return create_mesh_obj(name, bm, mat, col, loc, rot, auto_uv=False, smooth=smooth)
    return create_mesh_obj(name, bm, mat, col, loc, rot, uv_scale=uv_scale, auto_uv=True, smooth=smooth)


def add_loft(name, rings, mat=None, col=None, loc=(0, 0, 0), rot=(0, 0, 0),
             cap_bottom=True, cap_top=True, uv_scale=1.0, smooth=False, planar_uv=None):
    """
    Create a contoured low-poly mesh by lofting a list of rings.
    Each ring is a list of (x, y, z) tuples with identical length N.
    """
    bm = bmesh.new()
    n = len(rings[0])
    v_rings = []
    for r in rings:
        v_rings.append([bm.verts.new(Vector(p)) for p in r])
    for i in range(len(v_rings) - 1):
        r0 = v_rings[i]
        r1 = v_rings[i + 1]
        for j in range(n):
            jn = (j + 1) % n
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    if cap_bottom and n >= 3:
        bm.faces.new(list(reversed(v_rings[0])))
    if cap_top and n >= 3:
        bm.faces.new(v_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if planar_uv is not None:
        planar_face_uv(bm, axis=planar_uv)
        return create_mesh_obj(name, bm, mat, col, loc, rot, auto_uv=False, smooth=smooth)
    return create_mesh_obj(name, bm, mat, col, loc, rot, uv_scale=uv_scale, auto_uv=True, smooth=smooth)


def ellipse_ring(cx, cy, cz, rx, ry, segs=10, rot_z=0.0, tilt_x=0.0, tilt_y=0.0, pinch_y=1.0):
    """Generate a ring of 3D points for anatomical / clothing / architectural lofts."""
    pts = []
    e = Euler((tilt_x, tilt_y, rot_z), 'XYZ')
    m = e.to_matrix()
    center = Vector((cx, cy, cz))
    for i in range(segs):
        a = (2.0 * math.pi * i) / segs
        x = math.cos(a) * rx
        y = math.sin(a) * ry
        if y < 0:
            y *= pinch_y
        p = m @ Vector((x, y, 0.0)) + center
        pts.append((p.x, p.y, p.z))
    return pts


def add_limb_tube(name, points_radii, segs=8, mat=None, col=None, cap_ends=True, uv_scale=2.0, smooth=False):
    """
    Build a smooth-jointed low-poly limb or cable along a 3D spine:
    points_radii = [(Vector(x,y,z), rx, ry), ...]
    """
    rings = []
    pts = [Vector(p[0]) for p in points_radii]
    for i, item in enumerate(points_radii):
        p = pts[i]
        rx = item[1]
        ry = item[2] if len(item) > 2 else rx
        if i == 0:
            tangent = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tangent = (pts[-1] - pts[-2]).normalized()
        else:
            tangent = ((pts[i + 1] - pts[i]).normalized() + (pts[i] - pts[i - 1]).normalized()).normalized()
        if tangent.length < 1e-5:
            tangent = Vector((0, 0, 1))
        up = Vector((0, 1, 0)) if abs(tangent.y) < 0.85 else Vector((1, 0, 0))
        side = tangent.cross(up).normalized()
        fwd = side.cross(tangent).normalized()
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            v = p + side * (math.cos(a) * rx) + fwd * (math.sin(a) * ry)
            ring.append((v.x, v.y, v.z))
        rings.append(ring)
    return add_loft(name, rings, mat=mat, col=col, cap_bottom=cap_ends, cap_top=cap_ends,
                    uv_scale=uv_scale, smooth=smooth)


def add_cable(name, control_pts, radius=0.018, segs=6, steps=18, mat=None, col=None):
    """Create a sagging Catmull-Rom cable or rope."""
    pts = [Vector(p) for p in control_pts]
    if len(pts) < 2:
        return None
    ext = [pts[0]] + pts + [pts[-1]]
    sampled = []
    total_segs = len(pts) - 1
    for s in range(steps + 1):
        u = (s / steps) * total_segs
        idx = min(int(u), total_segs - 1)
        t = u - idx
        p0, p1, p2, p3 = ext[idx], ext[idx + 1], ext[idx + 2], ext[idx + 3]
        t2 = t * t
        t3 = t2 * t
        pos = 0.5 * (
            (2.0 * p1) +
            (-p0 + p2) * t +
            (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2 +
            (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
        )
        sampled.append((pos, radius, radius))
    return add_limb_tube(name, sampled, segs=segs, mat=mat, col=col, cap_ends=True, uv_scale=4.0, smooth=False)


def add_shoulder_ball(name, loc, radius=0.076, mat=None, col=None, uv_scale=2.0):
    """Add a faceted low-poly deltoid/joint cap so limbs blend cleanly into the torso."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=radius)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return create_mesh_obj(name, bm, mat, col, loc=loc, uv_scale=uv_scale, auto_uv=True, smooth=False)


def add_torus_ring(name, major_r=0.13, minor_r=0.016, major_segs=16, minor_segs=6,
                   loc=(0, 0, 0), rot=(0, 0, 0), mat=None, col=None, uv_scale=2.0):
    """Build a true hollow low-poly torus/gimbal ring (open center!)."""
    bm = bmesh.new()
    rings = []
    for i in range(major_segs):
        theta = 2.0 * math.pi * i / major_segs
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(minor_segs):
            phi = 2.0 * math.pi * j / minor_segs
            r = major_r + minor_r * math.cos(phi)
            z = minor_r * math.sin(phi)
            ring.append(bm.verts.new(Vector((r * ct, r * st, z))))
        rings.append(ring)
    for i in range(major_segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % major_segs]
        for j in range(minor_segs):
            jn = (j + 1) % minor_segs
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return create_mesh_obj(name, bm, mat, col, loc=loc, rot=rot, uv_scale=uv_scale, auto_uv=True, smooth=False)


def add_arch(name, width, height, depth, thickness, segs=10, loc=(0, 0, 0), rot=(0, 0, 0),
             mat=None, col=None, pointed=False, uv_scale=0.8):
    """Build a genuine architectural arch (round or pointed Gothic)."""
    bm = bmesh.new()
    hw = width * 0.5
    hd = depth * 0.5
    inner_pts = []
    outer_pts = []
    for i in range(segs + 1):
        t = i / segs
        a = math.pi * (1.0 - t)  # pi -> 0
        if pointed:
            # Gothic pointed ogive curve
            s = abs(t - 0.5) * 2.0  # 1 at base, 0 at apex
            ix = (t - 0.5) * 2.0 * hw
            iz = height * (1.0 - s ** 1.65)
            ox = (t - 0.5) * 2.0 * (hw + thickness)
            oz = (height + thickness * 1.15) * (1.0 - s ** 1.6)
        else:
            ix = math.cos(a) * hw
            iz = math.sin(a) * height
            ox = math.cos(a) * (hw + thickness)
            oz = math.sin(a) * (height + thickness)
        inner_pts.append((ix, iz))
        outer_pts.append((ox, oz))
    rings = []
    for (ix, iz), (ox, oz) in zip(inner_pts, outer_pts):
        v0 = bm.verts.new(Vector((ix, -hd, iz)))
        v1 = bm.verts.new(Vector((ox, -hd, oz)))
        v2 = bm.verts.new(Vector((ox, hd, oz)))
        v3 = bm.verts.new(Vector((ix, hd, iz)))
        rings.append((v0, v1, v2, v3))
    for i in range(len(rings) - 1):
        a0, a1, a2, a3 = rings[i]
        b0, b1, b2, b3 = rings[i + 1]
        bm.faces.new((a0, b0, b1, a1))
        bm.faces.new((a1, b1, b2, a2))
        bm.faces.new((a2, b2, b3, a3))
        bm.faces.new((a3, b3, b0, a0))
    bm.faces.new((rings[0][0], rings[0][1], rings[0][2], rings[0][3]))
    bm.faces.new((rings[-1][3], rings[-1][2], rings[-1][1], rings[-1][0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return create_mesh_obj(name, bm, mat, col, loc, rot, uv_scale=uv_scale, auto_uv=True, smooth=False)


# ---------------------------------------------------------------------------
# Procedural PS1 Pixel-Art Texture Generator (64x64 / 128x128)
# ---------------------------------------------------------------------------

def _hash_noise(w, h, seed=1, scale=1):
    rng = np.random.default_rng(seed)
    gw = max(2, w // scale)
    gh = max(2, h // scale)
    small = rng.random((gh, gw), dtype=np.float32)
    if scale <= 1:
        return small[:h, :w]
    # nearest/bilinear upsample
    yi = np.linspace(0, gh - 1, h)
    xi = np.linspace(0, gw - 1, w)
    y0 = np.floor(yi).astype(int)
    x0 = np.floor(xi).astype(int)
    y1 = np.minimum(y0 + 1, gh - 1)
    x1 = np.minimum(x0 + 1, gw - 1)
    fy = (yi - y0)[:, None]
    fx = (xi - x0)[None, :]
    a = small[y0[:, None], x0[None, :]]
    b = small[y0[:, None], x1[None, :]]
    c = small[y1[:, None], x0[None, :]]
    d = small[y1[:, None], x1[None, :]]
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy


def quantize_ps1(img, levels=24):
    """Apply subtle PS1 ordered Bayer dither + palette quantization to RGBA float array."""
    bayer = np.array([
        [0, 8, 2, 10],
        [12, 4, 14, 6],
        [3, 11, 1, 9],
        [15, 7, 13, 5]
    ], dtype=np.float32) / 16.0 - 0.5
    h, w, _ = img.shape
    bm = np.tile(bayer, (h // 4 + 1, w // 4 + 1))[:h, :w, None]
    out = img.copy()
    rgb = np.clip(out[:, :, :3] + bm * (0.45 / levels), 0.0, 1.0)
    out[:, :, :3] = np.round(rgb * levels) / levels
    return out


def image_from_array(name, arr):
    """Create a packed Blender Image from (H, W, 4) float32 array in [0, 1], top-to-bottom."""
    h, w, _ = arr.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True)
    # Blender images store bottom-to-top
    flipped = np.flipud(arr).astype(np.float32)
    img.pixels.foreach_set(flipped.ravel())
    img.pack()
    return img


def make_ps1_material(name, arr, roughness=0.85, metallic=0.0, emission_strength=0.0,
                      emission_arr=None, alpha_blend=False, use_vcol=True):
    """Create a Principled BSDF material with Closest-filtered PS1 pixel texture + vertex color AO."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = image_from_array(name + "_tex", quantize_ps1(arr, levels=22))
    tex.interpolation = 'Closest'

    if use_vcol:
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs["Factor"].default_value = 0.85
        nt.links.new(tex.outputs["Color"], mix.inputs["A"])
        nt.links.new(vcol.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    else:
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    if alpha_blend:
        nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        mat.blend_method = 'BLEND' if hasattr(mat, "blend_method") else None

    if emission_strength > 0.0:
        bsdf.inputs["Emission Strength"].default_value = emission_strength
        if emission_arr is not None:
            etex = nt.nodes.new("ShaderNodeTexImage")
            etex.image = image_from_array(name + "_emi", quantize_ps1(emission_arr, levels=22))
            etex.interpolation = 'Closest'
            nt.links.new(etex.outputs["Color"], bsdf.inputs["Emission Color"])
        else:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])

    return mat


# --- Reusable Texture Recipes ---

def tex_concrete(w=128, h=128, base=(0.24, 0.27, 0.24), blocks=True, grime=0.35, seed=10):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 8)
    n2 = _hash_noise(w, h, seed + 1, 3)
    n3 = _hash_noise(w, h, seed + 2, 1)
    comb = 0.55 * n1 + 0.30 * n2 + 0.15 * n3
    for c in range(3):
        arr[:, :, c] = base[c] * (0.76 + 0.48 * comb)
    if blocks:
        # Cinderblock mortar lines
        bh = h // 8
        bw = w // 4
        for row in range(8):
            y = row * bh
            arr[y:min(y + 2, h), :, :3] *= 0.62
            off = (bw // 2) if (row % 2 == 1) else 0
            for col in range(5):
                x = (col * bw + off) % w
                arr[y:min(y + bh, h), x:min(x + 2, w), :3] *= 0.65
                # slight per-block shade variation
                rng = np.random.default_rng(seed * 97 + row * 13 + col)
                shade = 0.92 + 0.16 * rng.random()
                x1 = min(x + bw, w)
                arr[y + 2:min(y + bh, h), x + 2:x1, :3] *= shade
    # Vertical damp grime streaks + dark base
    y_grad = np.linspace(0.0, 1.0, h)[:, None]
    streak = _hash_noise(w, h, seed + 5, 6)
    damp = (1.0 - y_grad) * grime * (0.5 + 0.8 * streak)
    bottom = (y_grad ** 2.4) * grime * 0.9
    arr[:, :, 0] *= np.clip(1.0 - damp * 0.55 - bottom * 0.7, 0.25, 1.1)
    arr[:, :, 1] *= np.clip(1.0 - damp * 0.45 - bottom * 0.65, 0.25, 1.1)
    arr[:, :, 2] *= np.clip(1.0 - damp * 0.60 - bottom * 0.8, 0.25, 1.1)
    return np.clip(arr, 0.0, 1.0)


def tex_floor_tiles(w=128, h=128, c1=(0.24, 0.26, 0.23), c2=(0.21, 0.23, 0.20),
                    tiles=8, grout=(0.10, 0.11, 0.10), scuff=0.25, seed=20):
    arr = np.ones((h, w, 4), dtype=np.float32)
    arr[:, :, :3] = grout
    tw = w // tiles
    th = h // tiles
    n = _hash_noise(w, h, seed, 2) * 0.6 + _hash_noise(w, h, seed + 1, 6) * 0.4
    for ty in range(tiles):
        for tx in range(tiles):
            col = c1 if (tx + ty) % 2 == 0 else c2
            rng = np.random.default_rng(seed * 31 + ty * 17 + tx)
            v = 0.92 + 0.16 * rng.random()
            y0 = ty * th
            y1 = h if ty == tiles - 1 else (ty + 1) * th
            x0 = tx * tw
            x1 = w if tx == tiles - 1 else (tx + 1) * tw
            for c in range(3):
                arr[y0:y1, x0:x1, c] = col[c] * v * (0.85 + 0.3 * n[y0:y1, x0:x1])
            arr[y0:y0 + 1, x0:x1, :3] = grout
            arr[y0:y1, x0:x0 + 1, :3] = grout
    sc = _hash_noise(w, h, seed + 9, 5)
    arr[:, :, :3] *= (1.0 - scuff * (sc > 0.62) * (sc - 0.62) * 1.4)[:, :, None]
    return np.clip(arr, 0.0, 1.0)


def tex_metal(w=64, h=64, base=(0.30, 0.33, 0.31), rust=(0.42, 0.20, 0.11),
              rust_amt=0.22, rivets=True, seed=30):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 4)
    n2 = _hash_noise(w, h, seed + 1, 1)
    brushed = _hash_noise(w, h // 4, seed + 2, 1)
    brushed = np.repeat(brushed, 4, axis=0)[:h, :w]
    for c in range(3):
        arr[:, :, c] = base[c] * (0.8 + 0.3 * n1 + 0.14 * brushed + 0.08 * n2)
    # Panel border
    arr[0:2, :, :3] *= 0.55
    arr[-2:, :, :3] *= 1.25
    arr[:, 0:2, :3] *= 0.6
    arr[:, -2:, :3] *= 1.18
    # Rust patches
    rn = _hash_noise(w, h, seed + 7, 5) * 0.7 + _hash_noise(w, h, seed + 8, 2) * 0.3
    rmask = np.clip((rn - (1.0 - rust_amt * 1.6)) * 3.0, 0.0, 1.0)
    for c in range(3):
        arr[:, :, c] = arr[:, :, c] * (1.0 - rmask) + rust[c] * rmask
    if rivets:
        for ry in [5, h - 6]:
            for rx in range(6, w - 4, 12):
                arr[ry - 1:ry + 2, rx - 1:rx + 2, :3] *= 0.55
                arr[ry - 1:ry, rx - 1:rx + 1, :3] *= 2.1
    return np.clip(arr, 0.0, 1.0)


def tex_hazard(w=64, h=64, yellow=(0.74, 0.56, 0.12), black=(0.10, 0.10, 0.09), seed=35):
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    stripe = ((xx + yy) // 10) % 2
    n = _hash_noise(w, h, seed, 3) * 0.7 + _hash_noise(w, h, seed + 1, 1) * 0.3
    for c in range(3):
        base = np.where(stripe == 0, yellow[c], black[c])
        arr[:, :, c] = base * (0.72 + 0.42 * n)
    return np.clip(arr, 0.0, 1.0)


def tex_scp093_disc(w=128, h=128, hue=(0.72, 0.14, 0.08)):
    """Cinnabar red stone disc with concentric deep-carved arcane rings & glyphs."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = (w - 1) * 0.5, (h - 1) * 0.5
    dx = (xx - cx) / (w * 0.5)
    dy = (yy - cy) / (h * 0.5)
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    stone = _hash_noise(w, h, 93, 4) * 0.6 + _hash_noise(w, h, 94, 2) * 0.4
    veins = np.sin(dx * 9.0 + stone * 4.0) * 0.5 + 0.5

    for c in range(3):
        arr[:, :, c] = hue[c] * (0.68 + 0.45 * stone + 0.18 * veins)

    # Concentric carved rings (0.5cm - 1.5cm deep cuts per canon)
    groove = np.zeros((h, w), dtype=np.float32)
    for rad, wid in [(0.24, 0.035), (0.48, 0.04), (0.72, 0.035), (0.87, 0.03)]:
        groove = np.maximum(groove, np.clip(1.0 - np.abs(r - rad) / wid, 0.0, 1.0))

    # Radial arcane glyph notches between rings
    for k in range(8):
        a0 = -math.pi + k * (2 * math.pi / 8)
        da = np.abs(np.arctan2(np.sin(ang - a0), np.cos(ang - a0)))
        notch = (da < 0.09) & (r > 0.28) & (r < 0.68)
        groove = np.maximum(groove, notch.astype(np.float32) * 0.9)
    # Central spiral / eye rune
    center_cut = (r < 0.14) & (r > 0.06) & (np.cos(ang * 3.0) > -0.2)
    groove = np.maximum(groove, center_cut.astype(np.float32) * 0.95)

    # Darken inside grooves, subtle orange-red hot highlight along groove rims
    arr[:, :, 0] = arr[:, :, 0] * (1.0 - 0.65 * groove) + 0.25 * groove
    arr[:, :, 1] = arr[:, :, 1] * (1.0 - 0.85 * groove)
    arr[:, :, 2] = arr[:, :, 2] * (1.0 - 0.85 * groove)
    # Bright inner rim glow
    glow_edge = np.clip(1.0 - np.abs(r - 0.48) / 0.09, 0.0, 1.0) * (1.0 - groove)
    arr[:, :, 0] += glow_edge * 0.22
    arr[:, :, 1] += glow_edge * 0.07
    # Rim bevel darkening
    rim = np.clip((r - 0.90) / 0.12, 0.0, 1.0)
    arr[:, :, :3] *= (1.0 - 0.45 * rim)[:, :, None]
    return np.clip(arr, 0.0, 1.0)


def tex_mirror(w=128, h=128, tint=(0.46, 0.60, 0.58), ripple_color=(0.75, 0.92, 0.88),
               red_hint=0.18, seed=44):
    """Unsettling SCP-093 active mirror surface: smoky silver, faint ripples, edge tarnish."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx / (w - 1)) * 2.0 - 1.0
    ny = (yy / (h - 1)) * 2.0 - 1.0
    r = np.sqrt(nx * nx + ny * ny)
    n = _hash_noise(w, h, seed, 6) * 0.7 + _hash_noise(w, h, seed + 1, 2) * 0.3

    # Subtle concentric portal ripples around center-bottom
    rp = np.sqrt(nx * nx + (ny + 0.15) ** 2)
    wave = (np.sin(rp * 22.0 + n * 1.5) * 0.5 + 0.5) * np.exp(-rp * 1.4)
    # Diagonal specular sheen
    sheen = np.exp(-((nx * 0.8 + ny * 0.5 - 0.15) ** 2) * 14.0) * 0.38
    vignette = np.clip(1.0 - 0.52 * (r ** 1.8), 0.25, 1.0)

    for c in range(3):
        arr[:, :, c] = (tint[c] * (0.72 + 0.35 * n) + ripple_color[c] * (wave * 0.34 + sheen)) * vignette
    # Subtle distant horizon silhouette inside mirror (E-093 blue/amber bleed)
    horizon = np.exp(-((ny - 0.08) ** 2) * 28.0) * 0.22
    arr[:, :, 0] += horizon * red_hint + wave * red_hint * 0.25
    arr[:, :, 1] += horizon * 0.14
    arr[:, :, 2] += horizon * 0.24
    return np.clip(arr, 0.0, 1.0)


def tex_evidence_board(w=128, h=128, bg=(0.30, 0.22, 0.14), seed=55):
    """Corkboard / dossier wall with pinned reports, photos, redacted bars, and red string."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 2) * 0.65 + _hash_noise(w, h, seed + 1, 1) * 0.35
    for c in range(3):
        arr[:, :, c] = bg[c] * (0.72 + 0.52 * n)
    # Dark wood border
    arr[0:4, :, :3] *= 0.45
    arr[-4:, :, :3] *= 0.45
    arr[:, 0:4, :3] *= 0.45
    arr[:, -4:, :3] *= 0.45

    docs = [
        (10, 14, 26, 34, (0.82, 0.78, 0.66), False),
        (44, 10, 30, 38, (0.76, 0.74, 0.65), False),
        (82, 16, 32, 28, (0.24, 0.28, 0.26), True),   # dark photo
        (14, 58, 28, 30, (0.20, 0.22, 0.24), True),   # polaroid
        (50, 56, 32, 40, (0.84, 0.80, 0.70), False),
        (88, 54, 28, 36, (0.78, 0.73, 0.60), False),
        (24, 94, 36, 24, (0.74, 0.70, 0.58), False),
        (72, 96, 38, 22, (0.82, 0.77, 0.65), False),
    ]
    pins = []
    for (x, y, dw, dh, col, is_photo) in docs:
        # drop shadow
        arr[min(y + 2, h):min(y + dh + 2, h), min(x + 2, w):min(x + dw + 2, w), :3] *= 0.45
        arr[y:y + dh, x:x + dw, :3] = col
        if is_photo:
            # polaroid white frame + spooky silhouette
            arr[y:y + 3, x:x + dw, :3] = (0.84, 0.82, 0.76)
            arr[y + dh - 6:y + dh, x:x + dw, :3] = (0.84, 0.82, 0.76)
            arr[y:y + dh, x:x + 3, :3] = (0.84, 0.82, 0.76)
            arr[y:y + dh, x + dw - 3:x + dw, :3] = (0.84, 0.82, 0.76)
            # eerie horizon + figure blob
            arr[y + 8:y + 16, x + 5:x + dw - 5, :3] = (0.35, 0.44, 0.52)
            arr[y + 12:y + dh - 7, x + dw // 2 - 3:x + dw // 2 + 3, :3] = (0.10, 0.08, 0.08)
        else:
            # fake text lines & black redaction bars
            for ly in range(y + 6, y + dh - 4, 4):
                llen = dw - 8 - ((ly * 7) % 10)
                if (ly // 4) % 3 == 1:
                    arr[ly:ly + 2, x + 4:x + 4 + max(6, llen), :3] = (0.10, 0.10, 0.10)  # redacted
                else:
                    arr[ly:ly + 1, x + 4:x + 4 + max(6, llen), :3] = (0.28, 0.26, 0.24)
            # red stamp
            arr[y + 3:y + 5, x + dw - 10:x + dw - 3, :3] = (0.68, 0.16, 0.12)
        px, py = x + dw // 2, y + 2
        pins.append((px, py))

    # Red yarn lines connecting pins
    edges = [(0, 1), (1, 2), (0, 4), (4, 5), (3, 4), (4, 6), (5, 7), (1, 4)]
    for a, b in edges:
        x0, y0 = pins[a]
        x1, y1 = pins[b]
        steps = max(abs(x1 - x0), abs(y1 - y0)) + 1
        for s in range(steps):
            t = s / max(1, steps - 1)
            px = int(round(x0 + (x1 - x0) * t))
            py = int(round(y0 + (y1 - y0) * t + math.sin(t * math.pi) * 3.0))
            if 0 <= py < h and 0 <= px < w:
                arr[py, px, :3] = (0.76, 0.14, 0.10)

    for (px, py) in pins:
        arr[max(0, py - 1):min(h, py + 2), max(0, px - 1):min(w, px + 2), :3] = (0.85, 0.18, 0.12)
    return np.clip(arr, 0.0, 1.0)


def tex_crt_screen(w=64, h=64, phosphor=(0.24, 0.85, 0.44), mode="debrief"):
    """Retro CRT monitor texture with scanlines, vignette, and in-universe display."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx / (w - 1)) * 2.0 - 1.0
    ny = (yy / (h - 1)) * 2.0 - 1.0
    vig = np.clip(1.0 - 0.55 * (nx * nx + ny * ny), 0.15, 1.0)
    scan = np.where((yy % 2) == 0, 1.0, 0.62)
    static = _hash_noise(w, h, 88, 1) * 0.25

    for c in range(3):
        arr[:, :, c] = phosphor[c] * (0.20 + static) * vig * scan

    if mode == "debrief":
        # Figure silhouette in debrief chair + REC indicator + header bars
        arr[6:9, 6:26, :3] = phosphor
        arr[6:9, 50:58, :3] = (0.95, 0.22, 0.16)  # red REC dot
        # dark doorway/room + slumped figure
        body = ((xx - 32) ** 2 / 70.0 + (yy - 40) ** 2 / 140.0) < 1.0
        head = ((xx - 32) ** 2 + (yy - 23) ** 2) < 36
        for c in range(3):
            arr[:, :, c] = np.where(body | head, phosphor[c] * 0.72 * scan, arr[:, :, c])
        # horizontal glitch tear
        arr[31:33, :, :3] = np.array(phosphor) * 1.15
    elif mode == "faithful":
        # Faithful OS amber/cyan sacred wave + radiant cross/eye + terminal lines
        dist = np.sqrt((xx - 32) ** 2 + (yy - 26) ** 2)
        ring = np.abs(dist - 11.0) < 1.6
        eye = np.abs(dist - 4.0) < 1.5
        cross = ((np.abs(xx - 32) < 1.5) & (np.abs(yy - 26) < 16)) | ((np.abs(yy - 26) < 1.5) & (np.abs(xx - 32) < 16))
        for c in range(3):
            arr[:, :, c] = np.where(ring | eye | cross, phosphor[c] * 0.95 * scan, arr[:, :, c])
        for row in [46, 51, 56]:
            arr[row:row + 2, 10:54, :3] = np.array(phosphor) * 0.75
    else:
        # Oscilloscope / VHS timecode & tape tracking bars
        wave_y = (32 + 10 * np.sin(xx * 0.28) + 4 * np.cos(xx * 0.7)).astype(int)
        for x in range(4, w - 4):
            wy = max(2, min(h - 3, wave_y[0, x]))
            arr[wy - 1:wy + 2, x, :3] = np.array(phosphor) * 1.05
        arr[8:11, 8:28, :3] = phosphor
        arr[52:55, 8:46, :3] = np.array(phosphor) * 0.7

    # Dark CRT bezel edge
    arr[0:3, :, :3] *= 0.15
    arr[-3:, :, :3] *= 0.15
    arr[:, 0:3, :3] *= 0.15
    arr[:, -3:, :3] *= 0.15
    return np.clip(arr, 0.0, 1.0)


def tex_visor_glass(w=64, h=64, tint=(0.08, 0.18, 0.20), gleam=(0.55, 0.80, 0.84), seed=79):
    """Clean smoky polycarbonate visor glass with crisp diagonal specular gleam & fine scratches."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx / (w - 1)) * 2.0 - 1.0
    ny = (yy / (h - 1)) * 2.0 - 1.0
    n = _hash_noise(w, h, seed, 3) * 0.18
    # Crisp diagonal visor sheen bands
    band1 = np.exp(-((nx * 0.72 + ny * 0.55 + 0.22) ** 2) * 32.0) * 0.58
    band2 = np.exp(-((nx * 0.72 + ny * 0.55 - 0.18) ** 2) * 75.0) * 0.28
    edge = np.clip(1.0 - 0.45 * (nx * nx + ny * ny), 0.35, 1.0)
    for c in range(3):
        arr[:, :, c] = (tint[c] * (0.88 + n) + gleam[c] * (band1 + band2)) * edge
    # Dark rubber gasket border
    arr[0:3, :, :3] *= 0.32
    arr[-3:, :, :3] *= 0.32
    arr[:, 0:3, :3] *= 0.32
    arr[:, -3:, :3] *= 0.32
    return np.clip(arr, 0.0, 1.0)


def tex_fabric(w=64, h=64, base=(0.24, 0.28, 0.22), fold_strength=0.22, seam=True, seed=60):
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    # Subtle micro-grain + vertical cloth folds instead of loud checkerboard
    grain = (_hash_noise(w, h, seed + 3, 1) - 0.5) * 0.06
    folds = _hash_noise(w, h, seed, 8) * 0.55 + _hash_noise(w, h, seed + 1, 4) * 0.30 + _hash_noise(w, h, seed + 2, 2) * 0.15
    drape = np.sin(xx * 0.28 + folds * 2.4) * 0.08 * fold_strength
    for c in range(3):
        arr[:, :, c] = base[c] * (0.82 + fold_strength * 1.45 * folds + drape + grain)
    if seam:
        arr[:, w // 2 - 1:w // 2 + 1, :3] *= 0.72
        arr[h // 2 - 1:h // 2 + 1, :, :3] *= 0.78
    return np.clip(arr, 0.0, 1.0)


def tex_wood_paneling(w=128, h=128, base=(0.34, 0.21, 0.11), planks=8, seed=70):
    arr = np.ones((h, w, 4), dtype=np.float32)
    pw = w // planks
    grain = _hash_noise(w, h // 4, seed, 1)
    grain = np.repeat(grain, 4, axis=0)[:h, :w]
    fine = _hash_noise(w, h, seed + 1, 2)
    yy, xx = np.mgrid[0:h, 0:w]
    rings = np.sin(xx * 0.45 + grain * 5.0) * 0.12 + 0.92
    for p in range(planks):
        x0, x1 = p * pw, (p + 1) * pw
        rng = np.random.default_rng(seed * 19 + p)
        tint = 0.84 + 0.32 * rng.random()
        for c in range(3):
            arr[:, x0:x1, c] = base[c] * tint * rings[:, x0:x1] * (0.85 + 0.25 * fine[:, x0:x1])
        # vertical plank groove
        arr[:, x0:x0 + 2, :3] *= 0.38
        arr[:, max(0, x1 - 1):x1, :3] *= 1.12
    # bottom baseboard shadow
    arr[-12:, :, :3] *= 0.55
    return np.clip(arr, 0.0, 1.0)


def tex_ashlar_stone(w=128, h=128, base=(0.30, 0.22, 0.18), trim_gold=False, seed=80):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 6)
    n2 = _hash_noise(w, h, seed + 1, 2)
    for c in range(3):
        arr[:, :, c] = base[c] * (0.74 + 0.46 * n1 + 0.16 * n2)
    rows = 6
    rh = h // rows
    bw = w // 3
    for r in range(rows):
        y = r * rh
        arr[y:min(y + 2, h), :, :3] *= 0.48
        arr[min(y + 2, h):min(y + 3, h), :, :3] *= 1.14
        off = (bw // 2) if (r % 2 == 1) else 0
        for b in range(4):
            x = (b * bw + off) % w
            arr[y:min(y + rh, h), x:min(x + 2, w), :3] *= 0.52
            rng = np.random.default_rng(seed * 41 + r * 7 + b)
            arr[y + 2:min(y + rh, h), x + 2:min(x + bw, w), :3] *= (0.88 + 0.24 * rng.random())
    if trim_gold:
        arr[8:13, :, :3] = (0.58, 0.44, 0.18)
        arr[13:15, :, :3] *= 0.45
    return np.clip(arr, 0.0, 1.0)


def tex_holy_tears(w=64, h=64, seed=91):
    """Luminous cyan-blue Holy Tears fluid with suspended pixel bubbles."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 4)
    yy, xx = np.mgrid[0:h, 0:w]
    grad = 0.78 + 0.35 * np.sin(yy * 0.25 + n * 3.0)
    arr[:, :, 0] = 0.18 * grad
    arr[:, :, 1] = 0.74 * grad
    arr[:, :, 2] = 0.90 * grad
    arr[:, :, 3] = 0.88
    rng = np.random.default_rng(seed + 5)
    for _ in range(28):
        bx = int(rng.integers(4, w - 4))
        by = int(rng.integers(4, h - 4))
        br = int(rng.integers(1, 3))
        arr[by - br:by + br, bx - br:bx + br, :3] = (0.78, 0.96, 1.0)
    # glass highlight stripe
    arr[:, 10:14, :3] = np.minimum(1.0, arr[:, 10:14, :3] + 0.28)
    return np.clip(arr, 0.0, 1.0)


def tex_brass(w=64, h=64, base=(0.62, 0.46, 0.18), ornate=True, seed=85):
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 4) * 0.7 + _hash_noise(w, h, seed + 1, 2) * 0.3
    for c in range(3):
        arr[:, :, c] = base[c] * (0.72 + 0.52 * n)
    if ornate:
        arr[4:7, :, :3] *= 0.48
        arr[-7:-4, :, :3] *= 0.48
        for x in range(4, w - 4, 8):
            arr[10:14, x:x + 4, :3] *= 1.25
            arr[h - 14:h - 10, x:x + 4, :3] *= 1.25
    return np.clip(arr, 0.0, 1.0)


def tex_tape_cabinet(w=64, h=128, enamel=(0.24, 0.36, 0.36), seed=99):
    """Vintage 1960s/70s magnetic tape rack front panel with indicator LEDs & meters."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 3)
    for c in range(3):
        arr[:, :, c] = enamel[c] * (0.86 + 0.26 * n)
    # Dark recessed reel window top half
    arr[10:58, 6:w - 6, :3] = (0.09, 0.10, 0.10)
    arr[10:12, 6:w - 6, :3] = (0.52, 0.54, 0.50)
    arr[56:58, 6:w - 6, :3] = (0.52, 0.54, 0.50)
    # Control strip
    arr[64:84, 6:w - 6, :3] = (0.56, 0.54, 0.48)
    for i, col in enumerate([(0.92, 0.22, 0.14), (0.28, 0.88, 0.38), (0.94, 0.74, 0.20), (0.28, 0.88, 0.38)]):
        x = 12 + i * 11
        arr[70:75, x:x + 4, :3] = col
    # Lower ventilation louvers
    for y in range(94, 118, 4):
        arr[y:y + 2, 10:w - 10, :3] *= 0.35
    return np.clip(arr, 0.0, 1.0)


def tex_ps1_face(w=64, h=64, skin=(0.74, 0.60, 0.50), hair=(0.14, 0.11, 0.09), tired=True):
    """Expressive low-res PS1 human face texture (mapped frontally onto head)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, 105, 3)
    for c in range(3):
        arr[:, :, c] = skin[c] * (0.88 + 0.20 * n)
    # Hair hairline at top
    arr[0:15, :, :3] = hair
    arr[15:19, 0:12, :3] = hair
    arr[15:19, w - 12:w, :3] = hair
    # Cheek/jaw shading
    arr[44:h, :, :3] *= 0.84
    arr[:, 0:8, :3] *= 0.78
    arr[:, w - 8:w, :3] *= 0.78
    # Eyebrows
    arr[25:27, 15:27, :3] = hair
    arr[25:27, 37:49, :3] = hair
    # Deep tired sockets (Silent Hill / Mouthwashing look)
    if tired:
        arr[27:35, 15:27, :3] *= 0.62
        arr[27:35, 37:49, :3] *= 0.62
    # Eyes (sclera + dark iris)
    arr[29:32, 17:25, :3] = (0.82, 0.80, 0.76)
    arr[29:32, 39:47, :3] = (0.82, 0.80, 0.76)
    arr[29:32, 20:23, :3] = (0.09, 0.08, 0.08)
    arr[29:32, 41:44, :3] = (0.09, 0.08, 0.08)
    # Nose bridge shadow & nostrils
    arr[30:42, 30:34, :3] *= 0.80
    arr[41:43, 28:36, :3] *= 0.68
    # Tense set mouth
    arr[48:50, 24:40, :3] = (0.44, 0.26, 0.24)
    arr[50:51, 26:38, :3] *= 0.72
    return np.clip(arr, 0.0, 1.0)


def tex_peeling_bunker_wall(w=128, h=128, upper=(0.24, 0.24, 0.21), dado=(0.25, 0.30, 0.22),
                            rust=(0.30, 0.14, 0.07), seed=201):
    """Aged 1960s institutional concrete wall: stained raw concrete upper + peeling olive-sage paint dado + rust leaks."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 8)
    n2 = _hash_noise(w, h, seed + 1, 3)
    n3 = _hash_noise(w, h, seed + 2, 1)
    comb = 0.50 * n1 + 0.32 * n2 + 0.18 * n3
    yy, xx = np.mgrid[0:h, 0:w]
    yn = yy / float(h)

    # Split wall: upper raw stained concrete (0..0.52), lower peeling institutional enamel (0.52..1.0)
    peel_noise = _hash_noise(w, h, seed + 4, 4) * 0.65 + _hash_noise(w, h, seed + 5, 2) * 0.35
    is_dado = (yn > 0.52) & (peel_noise > 0.30)
    # Blister/chipped edge along dado line
    is_stripe = (yn > 0.50) & (yn <= 0.535) & (peel_noise > 0.24)

    for c in range(3):
        raw_c = upper[c] * (0.68 + 0.54 * comb)
        paint_c = dado[c] * (0.76 + 0.42 * comb)
        col = np.where(is_dado, paint_c, raw_c)
        col = np.where(is_stripe, col * 0.55, col)
        arr[:, :, c] = col

    # Subtle concrete formwork seams on upper concrete
    for sy in [16, 40]:
        arr[sy:sy + 2, :, :3] *= 0.66
    for sx in [32, 96]:
        arr[0:66, sx:sx + 2, :3] *= 0.72

    # Heavy vertical damp & rust water streaks running down from top pipes!
    streak_col = _hash_noise(w, h // 8, seed + 7, 2)
    streak_col = np.repeat(streak_col, 8, axis=0)[:h, :w]
    leak = np.clip((streak_col - 0.52) * 2.8, 0.0, 1.0) * np.clip(1.15 - yn * 0.9, 0.0, 1.0)
    for c in range(3):
        arr[:, :, c] = arr[:, :, c] * (1.0 - leak * 0.62) + rust[c] * (leak * 0.52)

    # Dark mildew / water damage rising from floor
    mold = (yn ** 2.6) * (0.55 + 0.65 * n1)
    arr[:, :, 0] *= np.clip(1.0 - mold * 0.72, 0.16, 1.0)
    arr[:, :, 1] *= np.clip(1.0 - mold * 0.68, 0.16, 1.0)
    arr[:, :, 2] *= np.clip(1.0 - mold * 0.78, 0.14, 1.0)
    return np.clip(arr, 0.0, 1.0)


def tex_aged_floor_stains(w=128, h=128, c1=(0.27, 0.26, 0.21), c2=(0.22, 0.21, 0.17),
                          grout=(0.08, 0.08, 0.07), tiles=8, seed=210):
    """Worn 1960s bunker floor tiles: cracked, stained with dampness, rust and dark amber grime."""
    arr = tex_floor_tiles(w, h, c1=c1, c2=c2, tiles=tiles, grout=grout, scuff=0.45, seed=seed)
    blotch = _hash_noise(w, h, seed + 12, 8) * 0.65 + _hash_noise(w, h, seed + 13, 3) * 0.35
    stain = np.clip((blotch - 0.56) * 2.6, 0.0, 1.0)
    # Dark damp rust-brown floor staining
    arr[:, :, 0] = arr[:, :, 0] * (1.0 - stain * 0.45) + 0.12 * stain * 0.4
    arr[:, :, 1] = arr[:, :, 1] * (1.0 - stain * 0.55) + 0.08 * stain * 0.3
    arr[:, :, 2] = arr[:, :, 2] * (1.0 - stain * 0.65) + 0.05 * stain * 0.2
    # Hairline cracks
    yy, xx = np.mgrid[0:h, 0:w]
    crack = np.abs(np.sin(xx * 0.09 + blotch * 3.5) * 18.0 + yy - 58.0) < 0.9
    arr[:, :, :3] = np.where(crack[:, :, None], arr[:, :, :3] * 0.42, arr[:, :, :3])
    return np.clip(arr, 0.0, 1.0)


def tex_rust_steel(w=64, h=64, base=(0.24, 0.26, 0.23), rust=(0.36, 0.15, 0.07),
                   rust_amt=0.44, rivets=True, seed=220):
    """Heavily weathered, corroded Cold War steel with chipped enamel and deep rust blisters."""
    arr = tex_metal(w, h, base=base, rust=rust, rust_amt=rust_amt, rivets=rivets, seed=seed)
    pit = _hash_noise(w, h, seed + 15, 2)
    arr[:, :, :3] *= np.where(pit > 0.78, 0.62, 1.0)[:, :, None]
    return np.clip(arr, 0.0, 1.0)


def tex_tarnished_mirror(w=128, h=128, tint=(0.32, 0.44, 0.42), ripple=(0.72, 0.88, 0.84), seed=230):
    """Older, eerier SCP-093 mirror: desilvered blackened edges, faint void ripples, hairline crack, spectral depth."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx / (w - 1)) * 2.0 - 1.0
    ny = (yy / (h - 1)) * 2.0 - 1.0
    r = np.sqrt(nx * nx + ny * ny)
    n = _hash_noise(w, h, seed, 6) * 0.65 + _hash_noise(w, h, seed + 1, 2) * 0.35

    # Cold antique mercury-glass depth: NO bright sci-fi bullseye swirl, just subtle dark glass ripple + faint figure deep inside
    rp = np.sqrt(nx * nx + (ny + 0.10) ** 2)
    wave = (np.sin(rp * 14.0 + n * 2.4) * 0.5 + 0.5) * np.exp(-rp * 1.9)
    sheen = np.exp(-((nx * 0.8 + ny * 0.45 - 0.12) ** 2) * 14.0) * 0.09
    # Very faint distant horizon + shadowy silhouette deep in E-093 fog
    fig_mask = np.exp(-((nx - 0.05) ** 2 * 26.0 + (ny - 0.05) ** 2 * 6.5)) * 0.46
    # Antique mirror edge desilvering (dark mottled bronze-black rot creeping inward from edges!)
    edge_dist = np.maximum(np.abs(nx), np.abs(ny))
    rot = np.clip((edge_dist - 0.62 + (n - 0.5) * 0.36) * 3.8, 0.0, 1.0)

    for c in range(3):
        col = tint[c] * (0.58 + 0.36 * n) + ripple[c] * (wave * 0.07 + sheen)
        col *= (1.0 - fig_mask)
        # desilvered tarnished dark bronze edge rot
        rot_c = (0.06, 0.055, 0.045)[c]
        arr[:, :, c] = col * (1.0 - rot * 0.88) + rot_c * (rot * 0.88)

    # Subtle cinnabar reflection at lower center near disc
    disc_bleed = np.exp(-((nx) ** 2 * 7.0 + (ny - 0.36) ** 2 * 11.0)) * 0.14
    arr[:, :, 0] += disc_bleed
    # Hairline diagonal fracture in upper-left corner of old glass
    crack = (np.abs((nx + 0.55) * 0.9 - (ny + 0.58) * 0.65 + (n - 0.5) * 0.05) < 0.018) & (nx < -0.15) & (ny < -0.15)
    arr[:, :, :3] = np.where(crack[:, :, None], arr[:, :, :3] * 0.32 + 0.16, arr[:, :, :3])
    return np.clip(arr, 0.0, 1.0)


def tex_explorer_face(w=64, h=64, skin=(0.72, 0.58, 0.47), shadow=(0.34, 0.24, 0.19)):
    """Older, weathered, haunted 1970s expedition explorer PS1 face (gaunt shadows, watchful eyes, light stubble)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, 240, 2)
    fine = _hash_noise(w, h, 241, 1)
    for c in range(3):
        arr[:, :, c] = skin[c] * (0.86 + 0.22 * n)
    # Brow shadow under wool watch-cap / goggles
    arr[0:18, :, :3] *= 0.68
    # Gaunt cheek hollows & jawline shadow + subtle weathered stubble on lower face
    arr[42:h, :, :3] *= (0.76 + 0.10 * fine[42:h, :])[:, :, None]
    arr[34:46, 8:16, :3] *= 0.78
    arr[34:46, w - 16:w - 8, :3] *= 0.78
    arr[:, 0:8, :3] *= 0.72
    arr[:, w - 8:w, :3] *= 0.72
    # Furrowed dark eyebrows
    arr[23:26, 14:27, :3] = (0.16, 0.12, 0.09)
    arr[23:26, 37:50, :3] = (0.16, 0.12, 0.09)
    # Deep tired sunken eye sockets (Silent Hill / Stalker dread)
    arr[26:35, 14:27, :3] *= 0.56
    arr[26:35, 37:50, :3] *= 0.56
    # Eyes (slight catchlight, intense watchful gaze)
    arr[28:32, 16:25, :3] = (0.78, 0.76, 0.72)
    arr[28:32, 39:48, :3] = (0.78, 0.76, 0.72)
    arr[28:32, 19:23, :3] = (0.08, 0.07, 0.07)
    arr[28:32, 41:45, :3] = (0.08, 0.07, 0.07)
    arr[28:29, 20:21, :3] = (0.95, 0.94, 0.90)
    arr[28:29, 42:43, :3] = (0.95, 0.94, 0.90)
    # Nose bridge & weathered nasolabial crease
    arr[28:42, 30:34, :3] *= 0.80
    arr[41:43, 27:37, :3] *= 0.64
    arr[40:48, 20:22, :3] *= 0.82
    arr[40:48, 42:44, :3] *= 0.82
    # Grim set mouth
    arr[49:51, 24:40, :3] = shadow
    arr[51:52, 26:38, :3] *= 0.70
    return np.clip(arr, 0.0, 1.0)


def tex_wall_clock_0400(w=64, h=64):
    """Aged yellowed institutional wall clock stopped eerily at 04:00 (when SCP-093 mirror reopened)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    cx, cy = (w - 1) * 0.5, (h - 1) * 0.5
    dx = (xx - cx) / (w * 0.5)
    dy = (yy - cy) / (h * 0.5)
    r = np.sqrt(dx * dx + dy * dy)
    n = _hash_noise(w, h, 270, 3)
    # Aged yellowed clock face + dark iron rim
    face = (0.76, 0.72, 0.56)
    for c in range(3):
        arr[:, :, c] = face[c] * (0.82 + 0.24 * n) * np.clip(1.0 - 0.35 * (r ** 2), 0.4, 1.0)
    # Dark outer bezel ring
    rim = r > 0.84
    arr[:, :, :3] = np.where(rim[:, :, None], (0.14, 0.14, 0.12), arr[:, :, :3])
    # 12 hour tick marks
    for k in range(12):
        ang = k * (math.pi / 6.0)
        for rad in np.linspace(0.66, 0.78, 6):
            tx = int(round(cx + math.sin(ang) * rad * (w * 0.5)))
            ty = int(round(cy - math.cos(ang) * rad * (h * 0.5)))
            if 1 <= tx < w - 1 and 1 <= ty < h - 1:
                arr[ty - 1:ty + 1, tx - 1:tx + 1, :3] = (0.10, 0.10, 0.09)
    # Minute hand straight up at 12 (00)
    arr[10:33, 31:33, :3] = (0.08, 0.08, 0.07)
    # Hour hand pointing to 4 o'clock (120 degrees clockwise from 12)
    ang4 = math.radians(120)
    for rad in np.linspace(0.0, 0.46, 20):
        hx = int(round(cx + math.sin(ang4) * rad * (w * 0.5)))
        hy = int(round(cy - math.cos(ang4) * rad * (h * 0.5)))
        if 1 <= hx < w - 1 and 1 <= hy < h - 1:
            arr[hy - 1:hy + 2, hx - 1:hx + 2, :3] = (0.08, 0.08, 0.07)
    # Crack across glass
    crack = np.abs(dx * 0.7 - dy * 0.8 + 0.12) < 0.025
    arr[:, :, :3] = np.where((crack & (r < 0.84))[:, :, None], arr[:, :, :3] * 0.55, arr[:, :, :3])
    return np.clip(arr, 0.0, 1.0)


def tex_residue_decal(w=64, h=64, seed=275):
    """Organic irregular dark damp/amber residue puddle with soft alpha fade (no polygon edges!)."""
    arr = np.zeros((h, w, 4), dtype=np.float32)
    yy, xx = np.mgrid[0:h, 0:w]
    nx = (xx / (w - 1)) * 2.0 - 1.0
    ny = (yy / (h - 1)) * 2.0 - 1.0
    r = np.sqrt(nx * nx + ny * ny)
    n1 = _hash_noise(w, h, seed, 6) * 0.65 + _hash_noise(w, h, seed + 1, 2) * 0.35
    mask = np.clip((0.86 - r + (n1 - 0.5) * 0.55) * 3.0, 0.0, 1.0)
    arr[:, :, 0] = 0.12 + 0.06 * n1
    arr[:, :, 1] = 0.08 + 0.04 * n1
    arr[:, :, 2] = 0.04 + 0.02 * n1
    arr[:, :, 3] = mask * 0.82
    return np.clip(arr, 0.0, 1.0)


# ---------------------------------------------------------------------------
# Export & Preview Rendering
# ---------------------------------------------------------------------------

def ensure_collection_vcol(col, z_min=0.0, z_max=3.2, bottom_mul=0.58, top_mul=1.0,
                           tint_bottom=(0.94, 0.94, 0.92), tint_top=(1.0, 1.0, 1.0)):
    """Ensure every mesh in a collection has baked vertical AO in its 'Col' attribute."""
    for o in col.all_objects:
        if o.type == 'MESH':
            paint_gradient_vcol(o, z_min=z_min, z_max=z_max, bottom_mul=bottom_mul,
                                top_mul=top_mul, tint_bottom=tint_bottom, tint_top=tint_top)


def export_collection_glb(col, filepath):
    """Export all mesh objects in a collection to a self-contained .glb file."""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    objs = [o for o in col.all_objects if o.type == 'MESH']
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=True,
        export_materials='EXPORT',
        export_texcoords=True,
        export_normals=True,
        export_vertex_color='ACTIVE',
        export_apply=True,
    )
    print(f"[EXPORTED] {filepath} ({len(objs)} meshes, {os.path.getsize(filepath)//1024} KB)")


def add_light(name, ltype, energy, color, loc, rot=(0, 0, 0), radius=0.4, spot_size=1.1, col=None):
    ld = bpy.data.lights.new(name=name, type=ltype)
    ld.energy = energy
    ld.color = color
    if ltype == 'POINT':
        ld.shadow_soft_size = radius
    elif ltype == 'SPOT':
        ld.shadow_soft_size = radius
        ld.spot_size = spot_size
        ld.spot_blend = 0.45
    elif ltype == 'AREA':
        ld.size = radius
    obj = bpy.data.objects.new(name=name, object_data=ld)
    obj.location = loc
    obj.rotation_euler = rot
    link_obj(obj, col)
    return obj


def render_shot(filepath, cam_loc, target, lens=35.0, res=(960, 640)):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    scene = bpy.context.scene
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.filepath = filepath

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = lens
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(cam_loc)
    direction = Vector(target) - Vector(cam_loc)
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam_obj

    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data, do_unlink=True)
    print(f"[RENDERED] {filepath}")
