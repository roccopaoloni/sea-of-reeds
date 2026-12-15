"""
Build Canonical Sea of Reeds Hub & Playable Explorer Models:
"Site-19 Annex 093 — 1974 Reopened Expedition"

Produces:
  - models/blend/hub_and_player.blend
  - models/assets/hub.glb
  - models/assets/player.glb
  - optional reference renders in RENDER_DIR when RENDER_DIR is set
"""
import os
import sys
import math
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    reset_scene, make_collection, add_box, add_cyl, add_loft, ellipse_ring,
    add_limb_tube, add_cable, add_shoulder_ball, add_torus_ring, create_mesh_obj,
    make_ps1_material, ensure_collection_vcol,
    export_collection_glb, add_light, render_shot,
    tex_peeling_bunker_wall, tex_aged_floor_stains, tex_rust_steel, tex_tarnished_mirror,
    tex_explorer_face, tex_concrete, tex_hazard, tex_scp093_disc, tex_evidence_board,
    tex_crt_screen, tex_fabric, tex_tape_cabinet, tex_brass, tex_wood_paneling,
    tex_visor_glass, tex_wall_clock_0400, tex_residue_decal
)
from character_rig import (
    create_humanoid_armature,
    skin_explorer_collection,
    bake_explorer_animations,
    export_rigged_collection_glb,
)

BASE_DIR = os.path.dirname(SCRIPT_DIR)
PROJECT_ROOT = os.path.dirname(BASE_DIR)
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "models")
BLEND_DIR = os.path.join(BASE_DIR, "blend")
RENDER_DIR = os.environ.get("RENDER_DIR", os.path.join(BASE_DIR, "renders_ac"))


def build_materials_ac():
    mats = {}
    mats["wall_peel"] = make_ps1_material(
        "AC_PeelingWall",
        tex_peeling_bunker_wall(128, 128, upper=(0.23, 0.23, 0.19), dado=(0.24, 0.28, 0.20),
                                rust=(0.32, 0.14, 0.06), seed=201),
        roughness=0.94
    )
    mats["concrete_dark"] = make_ps1_material(
        "AC_ConcreteDark",
        tex_concrete(64, 64, base=(0.12, 0.13, 0.11), blocks=False, grime=0.45, seed=202),
        roughness=0.96
    )
    mats["floor"] = make_ps1_material(
        "AC_AgedFloor",
        tex_aged_floor_stains(128, 128, c1=(0.26, 0.25, 0.20), c2=(0.20, 0.19, 0.15),
                              grout=(0.07, 0.07, 0.06), tiles=8, seed=210),
        roughness=0.84
    )
    mats["steel_rust"] = make_ps1_material(
        "AC_RustSteel",
        tex_rust_steel(64, 64, base=(0.24, 0.27, 0.24), rust=(0.38, 0.15, 0.07), rust_amt=0.46, rivets=True, seed=220),
        roughness=0.66, metallic=0.58
    )
    mats["iron_dark"] = make_ps1_material(
        "AC_DarkIron",
        tex_rust_steel(64, 64, base=(0.12, 0.13, 0.12), rust=(0.30, 0.13, 0.06), rust_amt=0.35, rivets=False, seed=221),
        roughness=0.62, metallic=0.68
    )
    mats["red_oxide"] = make_ps1_material(
        "AC_RedOxideIron",
        tex_rust_steel(64, 64, base=(0.44, 0.13, 0.09), rust=(0.24, 0.11, 0.06), rust_amt=0.36, rivets=False, seed=224),
        roughness=0.72, metallic=0.45
    )
    mats["brass_old"] = make_ps1_material(
        "AC_OldBrass",
        tex_brass(64, 64, base=(0.56, 0.42, 0.18), ornate=False, seed=222),
        roughness=0.42, metallic=0.76
    )
    mats["hazard_old"] = make_ps1_material(
        "AC_AgedHazard",
        tex_hazard(64, 64, yellow=(0.56, 0.42, 0.12), black=(0.10, 0.09, 0.08), seed=223),
        roughness=0.88
    )
    mats["mirror"] = make_ps1_material(
        "AC_TarnishedMirror",
        tex_tarnished_mirror(128, 128, tint=(0.30, 0.42, 0.40), ripple=(0.70, 0.86, 0.82), seed=230),
        roughness=0.16, metallic=0.62, emission_strength=0.38, use_vcol=False
    )
    # Neutral pale carved-stone albedo so Three.js dynamically tints SCP-093 cleanly to ANY canon color!
    mats["disc"] = make_ps1_material(
        "AC_SCP093Disc",
        tex_scp093_disc(128, 128, hue=(0.94, 0.94, 0.94)),
        roughness=0.42, metallic=0.06, emission_strength=0.0, use_vcol=False
    )
    mats["disc_pedestal"] = make_ps1_material(
        "AC_SCP093DiscPed",
        tex_scp093_disc(128, 128, hue=(0.94, 0.94, 0.94)),
        roughness=0.48, metallic=0.05, emission_strength=0.0, use_vcol=False
    )
    mats["tape_mask"] = make_ps1_material(
        "AC_MaskingTape",
        tex_fabric(32, 32, base=(0.74, 0.67, 0.48), fold_strength=0.18, seam=False, seed=231),
        roughness=0.90, use_vcol=False
    )
    mats["tarp"] = make_ps1_material(
        "AC_QuarantineTarp",
        tex_fabric(64, 64, base=(0.46, 0.45, 0.34), fold_strength=0.38, seam=False, seed=232),
        roughness=0.76
    )
    mats["board"] = make_ps1_material(
        "AC_EvidenceBoard",
        tex_evidence_board(128, 128, bg=(0.28, 0.21, 0.13), seed=233),
        roughness=0.90, use_vcol=False
    )
    mats["clock"] = make_ps1_material(
        "AC_WallClock0400",
        tex_wall_clock_0400(64, 64),
        roughness=0.45, use_vcol=False
    )
    mats["wood_dark"] = make_ps1_material(
        "AC_AgedWood",
        tex_wood_paneling(64, 64, base=(0.25, 0.16, 0.09), planks=5, seed=234),
        roughness=0.80
    )
    mats["tape_cab"] = make_ps1_material(
        "AC_TapeCabinet",
        tex_tape_cabinet(64, 128, enamel=(0.20, 0.28, 0.25), seed=235),
        roughness=0.58, metallic=0.35
    )
    mats["crt_body"] = make_ps1_material(
        "AC_CRTBody",
        tex_rust_steel(64, 64, base=(0.38, 0.37, 0.31), rust=(0.26, 0.20, 0.12), rust_amt=0.18, rivets=False, seed=236),
        roughness=0.75, metallic=0.22
    )
    mats["crt_screen"] = make_ps1_material(
        "AC_CRTScreen",
        tex_crt_screen(64, 64, phosphor=(0.24, 0.86, 0.46), mode="debrief"),
        roughness=0.22, emission_strength=1.95, use_vcol=False
    )
    mats["fluor_dim"] = make_ps1_material(
        "AC_FluorDim",
        tex_fabric(16, 16, base=(0.82, 0.92, 0.78), fold_strength=0.04, seam=False, seed=237),
        roughness=0.25, emission_strength=2.6, use_vcol=False
    )
    mats["fluor_dead"] = make_ps1_material(
        "AC_FluorDead",
        tex_fabric(16, 16, base=(0.24, 0.26, 0.23), fold_strength=0.06, seam=False, seed=238),
        roughness=0.48
    )
    mats["tungsten"] = make_ps1_material(
        "AC_Tungsten",
        tex_fabric(16, 16, base=(1.0, 0.76, 0.38), fold_strength=0.03, seam=False, seed=239),
        roughness=0.15, emission_strength=5.0, use_vcol=False
    )
    mats["red_led"] = make_ps1_material(
        "AC_RedLamp",
        tex_fabric(16, 16, base=(0.95, 0.14, 0.08), fold_strength=0.02, seam=False, seed=240),
        roughness=0.20, emission_strength=3.8, use_vcol=False
    )
    mats["cardboard"] = make_ps1_material(
        "AC_BankerBox",
        tex_fabric(64, 64, base=(0.44, 0.35, 0.22), fold_strength=0.26, seam=True, seed=241),
        roughness=0.92
    )
    mats["crate"] = make_ps1_material(
        "AC_OliveLocker",
        tex_rust_steel(64, 64, base=(0.24, 0.27, 0.19), rust=(0.30, 0.16, 0.08), rust_amt=0.30, rivets=True, seed=242),
        roughness=0.80, metallic=0.32
    )
    mats["cable"] = make_ps1_material(
        "AC_Cable",
        tex_fabric(32, 32, base=(0.09, 0.09, 0.08), fold_strength=0.12, seam=False, seed=243),
        roughness=0.68
    )
    mats["paper"] = make_ps1_material(
        "AC_Paper",
        tex_fabric(32, 32, base=(0.78, 0.72, 0.58), fold_strength=0.16, seam=False, seed=244),
        roughness=0.92, use_vcol=False
    )
    mats["stain_decal"] = make_ps1_material(
        "AC_ResidueDecal",
        tex_residue_decal(64, 64, seed=275),
        roughness=0.28, alpha_blend=True, use_vcol=False
    )

    # --- Explorer Character Materials (1974 Weathered Surplus Explorer) ---
    mats["parka"] = make_ps1_material(
        "AC_ParkaCanvas",
        tex_fabric(64, 64, base=(0.35, 0.33, 0.23), fold_strength=0.32, seam=True, seed=250),
        roughness=0.90
    )
    mats["parka_inner"] = make_ps1_material(
        "AC_ParkaInner",
        tex_fabric(64, 64, base=(0.22, 0.20, 0.14), fold_strength=0.28, seam=False, seed=251),
        roughness=0.94
    )
    mats["scarf"] = make_ps1_material(
        "AC_WoolScarf",
        tex_fabric(64, 64, base=(0.28, 0.17, 0.13), fold_strength=0.34, seam=False, seed=259),
        roughness=0.96
    )
    mats["wool_pants"] = make_ps1_material(
        "AC_WoolTrousers",
        tex_fabric(64, 64, base=(0.20, 0.21, 0.18), fold_strength=0.28, seam=True, seed=252),
        roughness=0.92
    )
    mats["gaiters"] = make_ps1_material(
        "AC_CanvasGaiters",
        tex_fabric(64, 64, base=(0.46, 0.40, 0.28), fold_strength=0.22, seam=True, seed=253),
        roughness=0.88
    )
    mats["leather"] = make_ps1_material(
        "AC_WornLeather",
        tex_fabric(64, 64, base=(0.24, 0.14, 0.08), fold_strength=0.26, seam=False, seed=254),
        roughness=0.62
    )
    mats["harness_tan"] = make_ps1_material(
        "AC_CanvasHarness",
        tex_fabric(64, 64, base=(0.58, 0.46, 0.24), fold_strength=0.22, seam=True, seed=255),
        roughness=0.88
    )
    mats["rope"] = make_ps1_material(
        "AC_HempRope",
        tex_fabric(32, 32, base=(0.56, 0.48, 0.32), fold_strength=0.30, seam=True, seed=256),
        roughness=0.95
    )
    mats["watchcap"] = make_ps1_material(
        "AC_WoolWatchCap",
        tex_fabric(64, 64, base=(0.15, 0.16, 0.14), fold_strength=0.30, seam=False, seed=257),
        roughness=0.95
    )
    mats["hair"] = make_ps1_material(
        "AC_ExplorerHair",
        tex_fabric(32, 32, base=(0.16, 0.12, 0.09), fold_strength=0.25, seam=False, seed=262),
        roughness=0.88
    )
    mats["face"] = make_ps1_material(
        "AC_ExplorerFace",
        tex_explorer_face(64, 64),
        roughness=0.80, use_vcol=False
    )
    mats["skin"] = make_ps1_material(
        "AC_Skin",
        tex_fabric(32, 32, base=(0.70, 0.56, 0.45), fold_strength=0.12, seam=False, seed=258),
        roughness=0.80
    )
    mats["rubber_mask"] = make_ps1_material(
        "AC_VintageMaskRubber",
        tex_fabric(64, 64, base=(0.30, 0.31, 0.25), fold_strength=0.24, seam=False, seed=261),
        roughness=0.74
    )
    mats["mask_dark"] = make_ps1_material(
        "AC_MaskDarkRubber",
        tex_fabric(32, 32, base=(0.13, 0.14, 0.12), fold_strength=0.20, seam=False, seed=263),
        roughness=0.66
    )
    mats["goggle_lens"] = make_ps1_material(
        "AC_GoggleGlass",
        tex_visor_glass(64, 64, tint=(0.14, 0.26, 0.25), gleam=(0.76, 0.94, 0.88), seed=259),
        roughness=0.12, metallic=0.38, emission_strength=0.26, use_vcol=False
    )
    mats["rucksack"] = make_ps1_material(
        "AC_Rucksack",
        tex_fabric(64, 64, base=(0.30, 0.30, 0.22), fold_strength=0.32, seam=True, seed=260),
        roughness=0.90
    )
    return mats


def add_draped_tarp(name, loc, mat, col):
    """Build a realistic crumpled/folded hanging corner of quarantine tarp on the mirror frame."""
    bm = bmesh.new()
    # 4 vertical strips x 5 rows draped organically downward & outward
    cols = 4
    rows = 5
    grid = []
    for r in range(rows):
        t = r / (rows - 1)  # 0 at top, 1 at bottom tip
        row_v = []
        for c in range(cols):
            s = c / (cols - 1)  # 0 at left post, 1 toward center of mirror
            # Tarp tapers into a torn triangular hanging flap!
            x = s * (0.64 * (1.0 - 0.52 * t)) - 0.04 * t
            z = -t * 0.98
            # Realistic cloth folds billowing slightly in Y
            y = -0.04 - 0.06 * math.sin(s * math.pi * 1.8 + t * 2.2) - 0.04 * t * (1.0 - s)
            row_v.append(bm.verts.new(Vector((x, y, z))))
        grid.append(row_v)
    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
    # Solidify slightly so backfaces never disappear
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.016)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return create_mesh_obj(name, bm, mat, col, loc=loc, uv_scale=1.6, auto_uv=True, smooth=False)


def build_hub_ac(col, m):
    # 1. Plinth & Cracked Water-Stained 1960s Bunker Floor
    add_box("AC_Plinth", (6.1, 5.9, 0.24), loc=(0, 0, -0.14), mat=m["concrete_dark"], col=col, bevel=0.03, uv_scale=0.5)
    add_box("AC_Floor", (5.6, 5.4, 0.04), loc=(0, 0, -0.02), mat=m["floor"], col=col, uv_scale=0.52)

    # Faded worn containment boundary tape around the mirror zone
    add_box("AC_HazFront", (3.1, 0.14, 0.012), loc=(-0.20, 0.68, 0.006), mat=m["hazard_old"], col=col, uv_scale=1.2)
    add_box("AC_HazLeft", (0.14, 1.85, 0.012), loc=(-1.68, 1.60, 0.006), mat=m["hazard_old"], col=col, uv_scale=1.2)
    add_box("AC_HazRight", (0.14, 1.85, 0.012), loc=(1.28, 1.60, 0.006), mat=m["hazard_old"], col=col, uv_scale=1.2)

    # Rusted floor drainage grate + soft organic alpha-faded dark damp residue stains!
    add_box("AC_DrainFrame", (1.22, 0.90, 0.025), loc=(-0.18, -0.62, 0.012), mat=m["iron_dark"], col=col)
    for i in range(6):
        add_box(f"AC_GrateBar_{i}", (1.12, 0.04, 0.03), loc=(-0.18, -0.97 + i * 0.14, 0.018),
                mat=m["steel_rust"], col=col, uv_scale=1.5)
    add_box("AC_ResidueStain1", (1.35, 1.20, 0.004), loc=(-0.38, 0.22, 0.006), rot=(0, 0, 0.35),
            mat=m["stain_decal"], col=col, planar_uv='Z')
    add_box("AC_ResidueStain2", (0.95, 0.85, 0.004), loc=(0.15, 1.05, 0.006), rot=(0, 0, -0.42),
            mat=m["stain_decal"], col=col, planar_uv='Z')

    # 2. Aging Two-Tone Peeling Concrete Walls
    add_box("AC_BackWall", (5.8, 0.24, 3.45), loc=(0, 2.72, 1.725), mat=m["wall_peel"], col=col, planar_uv='Y')
    for name, px in [("AC_PilasterL", -2.56), ("AC_PilasterR", 2.56)]:
        add_box(name, (0.46, 0.42, 3.45), loc=(px, 2.52, 1.725), mat=m["concrete_dark"], col=col, bevel=0.03, uv_scale=0.45)

    add_box("AC_LeftWallBack", (0.24, 3.65, 3.45), loc=(-2.82, 0.90, 1.725), mat=m["wall_peel"], col=col, planar_uv='X')
    add_box("AC_LeftWallFront", (0.24, 1.85, 1.38), loc=(-2.82, -1.80, 0.69), mat=m["concrete_dark"], col=col, uv_scale=0.45)
    add_box("AC_LeftCap", (0.30, 1.88, 0.08), loc=(-2.82, -1.80, 1.40), mat=m["iron_dark"], col=col, bevel=0.015)

    add_box("AC_RightWallBack", (0.24, 2.85, 3.45), loc=(2.82, 1.30, 1.725), mat=m["wall_peel"], col=col, planar_uv='X')
    add_box("AC_RightWallFront", (0.24, 2.65, 0.96), loc=(2.82, -1.40, 0.48), mat=m["concrete_dark"], col=col, uv_scale=0.45)
    add_box("AC_RightCap", (0.30, 2.68, 0.08), loc=(2.82, -1.40, 0.98), mat=m["iron_dark"], col=col, bevel=0.015)

    # Crumbling fallen plaster/concrete debris chunks along back wall corner
    for idx, (rx, ry, rs) in enumerate([(-2.12, 2.42, 0.14), (-1.92, 2.46, 0.09), (1.18, 2.44, 0.11)]):
        add_box(f"AC_Rubble_{idx}", (rs, rs * 0.8, rs * 0.6), loc=(rx, ry, rs * 0.3), rot=(0.2, 0.3, idx * 0.7),
                mat=m["concrete_dark"], col=col, bevel=0.02)

    # Overhead corroded steel beams, leaking pipes & matte rusted red-oxide valve wheel!
    add_box("AC_CeilBeamBack", (5.8, 0.42, 0.26), loc=(0, 2.48, 3.35), mat=m["concrete_dark"], col=col)
    add_box("AC_CeilBeamMid", (5.8, 0.20, 0.22), loc=(0, 0.72, 3.34), mat=m["iron_dark"], col=col)
    add_box("AC_CeilBeamMid2", (5.8, 0.18, 0.18), loc=(0, -0.78, 3.32), mat=m["iron_dark"], col=col)
    for z_off, r in [(3.06, 0.06), (2.88, 0.042), (2.75, 0.032)]:
        add_cyl(f"AC_Pipe_{z_off}", r, r, 5.5, segs=8, loc=(0, 2.38, z_off), rot=(0, math.pi / 2, 0),
                mat=m["steel_rust"], col=col, uv_scale=1.2)
    # Properly mounted matte red-oxide iron pipe valve wheel with stem & spokes!
    add_cyl("AC_ValveStem", 0.02, 0.02, 0.12, segs=6, loc=(-1.72, 2.34, 2.88), rot=(math.pi / 2, 0, 0), mat=m["iron_dark"], col=col)
    add_torus_ring("AC_PipeValve", major_r=0.115, minor_r=0.015, major_segs=10, minor_segs=5,
                   loc=(-1.72, 2.28, 2.88), rot=(math.pi / 2, 0, 0), mat=m["red_oxide"], col=col)
    for k in range(2):
        add_box(f"AC_ValveSpoke_{k}", (0.21, 0.018, 0.018), loc=(-1.72, 2.28, 2.88), rot=(0, k * math.pi / 2, 0),
                mat=m["red_oxide"], col=col)

    # Fixture 0: Dim sickly aging fluorescent cage (center-right back beam)
    add_box("AC_FluorHood_0", (1.42, 0.24, 0.08), loc=(0.85, 0.72, 3.16), mat=m["iron_dark"], col=col, bevel=0.01)
    add_cyl("AC_FluorTube_0", 0.026, 0.026, 1.30, segs=8, loc=(0.85, 0.72, 3.10), rot=(0, math.pi / 2, 0), mat=m["fluor_dim"], col=col)
    add_cyl("AC_FluorChainL_0", 0.01, 0.01, 0.22, segs=5, loc=(0.28, 0.72, 3.27), mat=m["iron_dark"], col=col)
    add_cyl("AC_FluorChainR_0", 0.01, 0.01, 0.22, segs=5, loc=(1.42, 0.72, 3.27), mat=m["iron_dark"], col=col)

    # Fixture 1: DEAD fluorescent hanging crookedly over front-left (100% clear of mirror sightline!)
    add_box("AC_FluorHood_1", (1.36, 0.22, 0.08), loc=(-1.38, -0.78, 2.94), rot=(0.06, 0.26, -0.04), mat=m["steel_rust"], col=col)
    add_cyl("AC_FluorTube_1", 0.024, 0.024, 1.24, segs=8, loc=(-1.38, -0.78, 2.88), rot=(0.06, math.pi / 2 + 0.26, -0.04),
            mat=m["fluor_dead"], col=col)
    add_cyl("AC_FluorChainL_1", 0.01, 0.01, 0.24, segs=5, loc=(-1.94, -0.78, 3.20), mat=m["iron_dark"], col=col)

    # Low hanging bare caged tungsten work-lamp on twisted cord
    add_cyl("AC_WorkCord", 0.010, 0.010, 0.94, segs=5, loc=(0.14, 0.28, 2.82), rot=(0.04, -0.04, 0), mat=m["cable"], col=col)
    add_cyl("AC_WorkSocket", 0.042, 0.052, 0.10, segs=8, loc=(0.11, 0.30, 2.34), mat=m["iron_dark"], col=col)
    add_cyl("AC_WorkBulb", 0.046, 0.036, 0.11, segs=8, loc=(0.11, 0.30, 2.24), mat=m["tungsten"], col=col)
    add_torus_ring("AC_WorkCage", major_r=0.070, minor_r=0.008, major_segs=10, minor_segs=5,
                   loc=(0.11, 0.30, 2.24), mat=m["brass_old"], col=col)

    # 3. Corroded Steel Bulkhead Door + Stopped 04:00 Wall Clock + Wall Rotary Phone & Fuse Box
    add_box("AC_DoorFrame", (1.26, 0.16, 2.38), loc=(1.94, 2.56, 1.19), mat=m["iron_dark"], col=col, bevel=0.02)
    add_box("AC_DoorLeaf", (1.06, 0.10, 2.22), loc=(1.94, 2.52, 1.12), mat=m["steel_rust"], col=col, bevel=0.015, uv_scale=0.65)
    add_box("AC_DoorWindow", (0.32, 0.12, 0.24), loc=(1.94, 2.50, 1.68), mat=m["goggle_lens"], col=col)
    add_cyl("AC_DoorWheelHub", 0.04, 0.04, 0.12, segs=8, loc=(1.62, 2.44, 1.12), rot=(math.pi / 2, 0, 0), mat=m["iron_dark"], col=col)
    for k in range(4):
        add_box(f"AC_DoorSpoke_{k}", (0.28, 0.024, 0.024), loc=(1.62, 2.41, 1.12), rot=(0, k * math.pi / 4, 0), mat=m["iron_dark"], col=col)
    add_box("AC_DoorLampBase", (0.14, 0.10, 0.12), loc=(1.94, 2.54, 2.52), mat=m["iron_dark"], col=col)
    add_cyl("AC_DoorRedLamp", 0.045, 0.045, 0.08, segs=8, loc=(1.94, 2.48, 2.52), rot=(math.pi / 2, 0, 0), mat=m["red_led"], col=col)

    # Iconic Canon Detail: Institutional Wall Clock stopped at 04:00 above the breaker/phone!
    add_cyl("AC_ClockRim", 0.20, 0.20, 0.06, segs=14, loc=(-1.55, 2.57, 2.28), rot=(math.pi / 2, 0, 0), mat=m["iron_dark"], col=col)
    add_cyl("AC_ClockFace", 0.175, 0.175, 0.02, segs=14, loc=(-1.55, 2.535, 2.28), rot=(math.pi / 2, 0, 0),
            mat=m["clock"], col=col, planar_uv='Z')

    # Back-Left: Rusted Breaker Panel + Vintage Black Wall Rotary Intercom Phone + Rusted Decontamination Drum
    add_box("AC_Breaker", (0.42, 0.18, 0.62), loc=(-2.05, 2.52, 1.78), mat=m["steel_rust"], col=col, bevel=0.015)
    add_box("AC_BreakerWarn", (0.36, 0.03, 0.07), loc=(-2.05, 2.42, 2.00), mat=m["hazard_old"], col=col)
    add_box("AC_BreakerLED", (0.035, 0.03, 0.035), loc=(-1.92, 2.42, 1.60), mat=m["red_led"], col=col)
    add_box("AC_WallPhone", (0.20, 0.12, 0.25), loc=(-1.46, 2.52, 1.48), mat=m["iron_dark"], col=col, bevel=0.015)
    add_cyl("AC_PhoneDial", 0.052, 0.052, 0.025, segs=10, loc=(-1.46, 2.45, 1.46), rot=(math.pi / 2, 0, 0), mat=m["brass_old"], col=col)
    add_box("AC_PhoneHandset", (0.25, 0.07, 0.07), loc=(-1.46, 2.46, 1.61), mat=m["iron_dark"], col=col, bevel=0.014)
    add_cable("AC_PhoneCord", [(-1.55, 2.46, 1.56), (-1.58, 2.42, 1.24), (-1.46, 2.46, 1.38)],
              radius=0.012, segs=5, steps=10, mat=m["cable"], col=col)
    # Rusted 1960s steel barrel tucked into back-left corner
    add_cyl("AC_RustDrum", 0.27, 0.27, 0.84, segs=12, loc=(-2.18, 2.08, 0.42), mat=m["red_oxide"], col=col, uv_scale=1.0)
    for rz in (0.24, 0.60):
        add_torus_ring(f"AC_DrumRib_{rz}", major_r=0.275, minor_r=0.014, major_segs=12, minor_segs=5,
                       loc=(-2.18, 2.08, rz), mat=m["iron_dark"], col=col)

    # 4. HERO CENTERPIECE: Corroded Containment Mirror Gantry + Draped Folded Tarp + Unlatched Chain + SCP-093!
    my = 2.16
    mx = -0.22
    add_box("AC_MirrorBase", (2.10, 0.56, 0.16), loc=(mx, my, 0.08), mat=m["iron_dark"], col=col, bevel=0.02)
    add_box("AC_MirrorPostL", (0.18, 0.26, 2.68), loc=(mx - 0.90, my, 1.42), mat=m["steel_rust"], col=col, bevel=0.015)
    add_box("AC_MirrorPostR", (0.18, 0.26, 2.68), loc=(mx + 0.90, my, 1.42), mat=m["steel_rust"], col=col, bevel=0.015)
    add_box("AC_MirrorTopBar", (2.08, 0.30, 0.22), loc=(mx, my, 2.74), mat=m["iron_dark"], col=col, bevel=0.02)
    add_box("AC_MirrorSign", (0.64, 0.04, 0.15), loc=(mx, my - 0.15, 2.74), mat=m["hazard_old"], col=col, uv_scale=1.6)
    for sx in (mx - 0.90, mx + 0.90):
        add_box(f"AC_MirrorClamp_{sx}", (0.24, 0.32, 0.14), loc=(sx, my - 0.02, 1.45), mat=m["hazard_old"], col=col, uv_scale=1.6)
    add_box("AC_MirrorBack", (1.68, 0.10, 2.42), loc=(mx, my + 0.04, 1.42), mat=m["iron_dark"], col=col)
    add_box("AC_MirrorGlass", (1.58, 0.03, 2.30), loc=(mx, my - 0.02, 1.42), mat=m["mirror"], col=col, planar_uv='Y')

    # Real crumpled draped quarantine tarp corner + ripped masking tape + unlatched hanging steel chain!
    add_draped_tarp("AC_DrapedTarp", (mx - 0.82, my - 0.05, 2.58), m["tarp"], col)
    tape_strips = [
        ((mx + 0.54, my - 0.06, 2.36), (0.58, 0.015, 0.072), (0, -0.34, 0)),
        ((mx - 0.58, my - 0.06, 0.52), (0.56, 0.015, 0.072), (0, -0.28, 0)),
        ((mx + 0.56, my - 0.06, 0.56), (0.52, 0.015, 0.072), (0, 0.30, 0)),
    ]
    for idx, (loc, sz, rot) in enumerate(tape_strips):
        add_box(f"AC_SealTape_{idx}", sz, loc=loc, rot=rot, mat=m["tape_mask"], col=col)
    # Loose unlatched containment chain hanging down the right mirror post
    add_cable("AC_SealChain", [
        (mx + 0.88, my - 0.14, 1.45), (mx + 0.82, my - 0.18, 0.98), (mx + 0.78, my - 0.15, 0.45), (mx + 0.72, my - 0.24, 0.12)
    ], radius=0.016, segs=6, steps=12, mat=m["iron_dark"], col=col)

    # Boxy CCTV surveillance camera bolted to upper-right of mirror gantry
    add_box("AC_CamMount", (0.08, 0.22, 0.08), loc=(mx + 1.00, my - 0.14, 2.66), mat=m["iron_dark"], col=col)
    add_box("AC_CamBody", (0.16, 0.32, 0.14), loc=(mx + 1.00, my - 0.30, 2.58), rot=(-0.48, 0, 0.35), mat=m["crt_body"], col=col, bevel=0.01)
    add_cyl("AC_CamLens", 0.044, 0.048, 0.08, segs=8, loc=(mx + 0.93, my - 0.44, 2.50), rot=(math.pi / 2 - 0.48, 0, 0.35), mat=m["iron_dark"], col=col)
    add_box("AC_CamLED", (0.025, 0.025, 0.025), loc=(mx + 1.02, my - 0.42, 2.55), mat=m["red_led"], col=col)

    # Vintage Cast-Iron Specimen Pedestal + Chipped Mirror Plate + SCP-093 Disc
    py = 1.38
    add_box("AC_PedBase", (0.86, 0.72, 0.14), loc=(mx, py, 0.07), mat=m["concrete_dark"], col=col, bevel=0.02)
    add_cyl("AC_PedColumn", 0.18, 0.26, 0.74, segs=8, loc=(mx, py, 0.50), mat=m["iron_dark"], col=col)
    add_box("AC_PedTop", (0.72, 0.60, 0.08), loc=(mx, py, 0.91), mat=m["steel_rust"], col=col, bevel=0.015)
    add_box("AC_SmallMirror", (0.48, 0.42, 0.03), loc=(mx, py, 0.97), rot=(0.14, 0, 0), mat=m["mirror"], col=col, planar_uv='Z')
    add_box("AC_CradleL", (0.04, 0.08, 0.10), loc=(mx - 0.12, py + 0.02, 1.03), mat=m["brass_old"], col=col)
    add_box("AC_CradleR", (0.04, 0.08, 0.10), loc=(mx + 0.12, py + 0.02, 1.03), mat=m["brass_old"], col=col)
    add_cyl("AC_SCP093_Disc", 0.155, 0.155, 0.038, segs=18, loc=(mx, py + 0.01, 1.12),
            rot=(math.pi / 2 - 0.26, 0, 0.06), mat=m["disc_pedestal"], col=col, planar_uv='Z')

    # 5. Heavy Cast-Iron 1960s Tension Pulley Cable Winch with Spoked Handwheel
    wx, wy = 0.88, -0.82
    add_box("AC_WinchBase", (0.74, 0.66, 0.10), loc=(wx, wy, 0.05), mat=m["iron_dark"], col=col, bevel=0.015)
    add_box("AC_WinchSideL", (0.08, 0.44, 0.56), loc=(wx - 0.26, wy, 0.36), mat=m["steel_rust"], col=col, bevel=0.01)
    add_box("AC_WinchSideR", (0.08, 0.44, 0.56), loc=(wx + 0.26, wy, 0.36), mat=m["steel_rust"], col=col, bevel=0.01)
    add_cyl("AC_WinchDrum", 0.20, 0.20, 0.44, segs=12, loc=(wx, wy, 0.42), rot=(0, math.pi / 2, 0), mat=m["cable"], col=col)
    add_cyl("AC_WinchFlangeL", 0.26, 0.26, 0.035, segs=12, loc=(wx - 0.20, wy, 0.42), rot=(0, math.pi / 2, 0), mat=m["hazard_old"], col=col)
    add_cyl("AC_WinchFlangeR", 0.26, 0.26, 0.035, segs=12, loc=(wx + 0.20, wy, 0.42), rot=(0, math.pi / 2, 0), mat=m["hazard_old"], col=col)
    add_torus_ring("AC_WinchWheel", major_r=0.22, minor_r=0.02, major_segs=12, minor_segs=6,
                   loc=(wx + 0.36, wy, 0.42), rot=(0, math.pi / 2, 0), mat=m["iron_dark"], col=col)
    for k in range(3):
        add_box(f"AC_WinchSpoke_{k}", (0.02, 0.42, 0.025), loc=(wx + 0.36, wy, 0.42), rot=(k * math.pi / 3, 0, 0),
                mat=m["iron_dark"], col=col)
    add_cable("AC_TetherCable", [
        (wx, wy + 0.16, 0.34), (wx - 0.22, 0.02, 0.035), (0.30, 0.72, 0.03), (0.14, 1.56, 0.03), (0.02, 2.04, 0.04)
    ], radius=0.018, segs=6, steps=20, mat=m["cable"], col=col)

    # 6. Left Wall: Aged Evidence Corkboard + Clip-on Lamp + Banker Archive Boxes + Open Footlocker
    add_box("AC_BoardFrame", (0.09, 2.36, 1.48), loc=(-2.66, 0.58, 1.66), mat=m["wood_dark"], col=col, bevel=0.015)
    add_box("AC_BoardFace", (0.03, 2.24, 1.36), loc=(-2.61, 0.58, 1.66), mat=m["board"], col=col, planar_uv='X')
    for idx, (py_off, pz_off, rot_x) in enumerate([(-0.64, 0.26, 0.10), (0.14, -0.20, -0.07), (0.68, 0.15, 0.06)]):
        add_box(f"AC_PinDoc_{idx}", (0.012, 0.26, 0.34), loc=(-2.58, 0.58 + py_off, 1.66 + pz_off),
                rot=(rot_x, 0, 0), mat=m["paper"], col=col)
        add_box(f"AC_PinHead_{idx}", (0.025, 0.025, 0.025), loc=(-2.56, 0.58 + py_off, 1.66 + pz_off + 0.14),
                mat=m["red_led"], col=col)
    add_box("AC_BoardLampClamp", (0.12, 0.10, 0.08), loc=(-2.62, 0.58, 2.40), mat=m["iron_dark"], col=col)
    add_cyl("AC_BoardLampShade", 0.05, 0.12, 0.14, segs=10, loc=(-2.42, 0.58, 2.34), rot=(0, -0.65, 0), mat=m["steel_rust"], col=col)
    add_cyl("AC_BoardLampBulb", 0.038, 0.038, 0.04, segs=8, loc=(-2.46, 0.58, 2.28), mat=m["tungsten"], col=col)
    add_box("AC_BoardShelf", (0.34, 1.48, 0.05), loc=(-2.50, 0.58, 0.86), mat=m["wood_dark"], col=col)
    add_box("AC_ShelfJournal", (0.24, 0.34, 0.04), loc=(-2.48, 0.44, 0.90), rot=(0, 0, 0.18), mat=m["leather"], col=col)
    add_box("AC_ShelfPages", (0.20, 0.30, 0.02), loc=(-2.48, 0.44, 0.925), rot=(0, 0, 0.18), mat=m["paper"], col=col)

    add_box("AC_Footlocker", (0.88, 0.52, 0.40), loc=(-2.12, -0.58, 0.20), rot=(0, 0, 0.05), mat=m["crate"], col=col, bevel=0.015)
    add_box("AC_FootlockerLid", (0.88, 0.50, 0.07), loc=(-2.36, -0.58, 0.61), rot=(0, -1.05, 0.05), mat=m["crate"], col=col, bevel=0.01)
    add_torus_ring("AC_LockerRope", major_r=0.14, minor_r=0.03, major_segs=12, minor_segs=6,
                   loc=(-2.05, -0.56, 0.42), mat=m["rope"], col=col)
    add_box("AC_Banker1", (0.58, 0.46, 0.38), loc=(-2.12, -1.52, 0.19), rot=(0, 0, 0.18), mat=m["cardboard"], col=col, bevel=0.01)
    add_box("AC_Banker2", (0.52, 0.44, 0.34), loc=(-2.02, -1.48, 0.55), rot=(0, 0, -0.22), mat=m["cardboard"], col=col, bevel=0.01)
    add_box("AC_BankerFiles", (0.40, 0.30, 0.12), loc=(-2.02, -1.48, 0.74), rot=(0.06, 0.10, -0.22), mat=m["paper"], col=col)

    # 7. Right Side: Vintage 1960s Magnetic Tape Mainframe + Battered Debrief CRT Desk + Gooseneck Lamp
    rx, ry, rrot = 2.08, 1.56, 0.55
    cr, sr = math.cos(rrot), math.sin(rrot)
    add_box("AC_TapeRack", (0.72, 0.94, 2.12), loc=(rx, ry, 1.06), rot=(0, 0, rrot), mat=m["tape_cab"], col=col,
            bevel=0.025, planar_uv='X')
    for sy_off in (-0.21, 0.21):
        px = rx - 0.37 * cr - sy_off * sr
        py_r = ry - 0.37 * sr + sy_off * cr
        add_cyl(f"AC_ReelFlange_{sy_off}", 0.16, 0.16, 0.045, segs=14,
                loc=(px, py_r, 1.64), rot=(0, math.pi / 2, rrot), mat=m["brass_old"], col=col)
        add_cyl(f"AC_ReelTape_{sy_off}", 0.11, 0.11, 0.055, segs=12,
                loc=(px - 0.01 * cr, py_r - 0.01 * sr, 1.64), rot=(0, math.pi / 2, rrot), mat=m["cable"], col=col)
        add_cyl(f"AC_ReelHub_{sy_off}", 0.04, 0.04, 0.065, segs=8,
                loc=(px - 0.02 * cr, py_r - 0.02 * sr, 1.64), rot=(0, math.pi / 2, rrot), mat=m["steel_rust"], col=col)
    add_box("AC_RackLED", (0.04, 0.08, 0.04), loc=(rx - 0.37 * cr + 0.26 * sr, ry - 0.37 * sr - 0.26 * cr, 1.16),
            rot=(0, 0, rrot), mat=m["red_led"], col=col)

    dx, dy = 2.12, -0.18
    add_box("AC_DeskTop", (0.88, 1.56, 0.065), loc=(dx, dy, 0.80), mat=m["steel_rust"], col=col, bevel=0.01)
    for lx in (-0.36, 0.36):
        for ly in (-0.70, 0.70):
            add_box(f"AC_DeskLeg_{lx}_{ly}", (0.055, 0.055, 0.78), loc=(dx + lx, dy + ly, 0.39), mat=m["iron_dark"], col=col)
    add_box("AC_DeskDrawer", (0.72, 0.48, 0.52), loc=(dx + 0.02, dy - 0.46, 0.48), mat=m["iron_dark"], col=col, bevel=0.01)

    c_rot = 0.65
    ca, sa = math.cos(c_rot), math.sin(c_rot)
    add_box("AC_VHSDeck", (0.48, 0.52, 0.14), loc=(dx - 0.02, dy + 0.22, 0.90), rot=(0, 0, c_rot), mat=m["iron_dark"], col=col, bevel=0.01)
    add_box("AC_VHSLED", (0.025, 0.025, 0.025), loc=(dx - 0.02 - 0.24 * ca, dy + 0.22 - 0.24 * sa, 0.92), mat=m["red_led"], col=col)
    cx, cy = dx, dy + 0.24
    add_box("AC_CRTFront", (0.44, 0.54, 0.46), loc=(cx, cy, 1.20), rot=(0, 0, c_rot), mat=m["crt_body"], col=col, bevel=0.025)
    add_box("AC_CRTRear", (0.34, 0.38, 0.34), loc=(cx + 0.21 * ca, cy + 0.21 * sa, 1.18), rot=(0, 0, c_rot), mat=m["crt_body"], col=col, bevel=0.02)
    add_box("AC_CRTScreen", (0.03, 0.42, 0.32), loc=(cx - 0.225 * ca, cy - 0.225 * sa, 1.21), rot=(0, 0, c_rot),
            mat=m["crt_screen"], col=col, planar_uv='X')

    # Radio + warm gooseneck desk lamp + mug + scattered dossier folder
    add_box("AC_Radio", (0.32, 0.44, 0.19), loc=(dx + 0.06, dy - 0.44, 0.93), rot=(0, 0, -0.10), mat=m["iron_dark"], col=col, bevel=0.012)
    add_box("AC_RadioFace", (0.03, 0.34, 0.11), loc=(dx - 0.10, dy - 0.44, 0.935), rot=(0, 0, -0.10), mat=m["hazard_old"], col=col)
    add_cyl("AC_RadioAnt", 0.01, 0.005, 0.55, segs=6, loc=(dx + 0.18, dy - 0.60, 1.28), mat=m["brass_old"], col=col)
    add_cyl("AC_DeskMug", 0.045, 0.042, 0.10, segs=8, loc=(dx - 0.26, dy - 0.22, 0.88), mat=m["paper"], col=col)
    add_box("AC_DeskFolder", (0.28, 0.34, 0.025), loc=(dx - 0.22, dy - 0.55, 0.845), rot=(0, 0, 0.32), mat=m["paper"], col=col)
    add_cyl("AC_DeskLampBase", 0.08, 0.10, 0.04, segs=10, loc=(dx + 0.26, dy - 0.66, 0.85), mat=m["iron_dark"], col=col)
    add_cable("AC_DeskLampArm", [(dx + 0.26, dy - 0.66, 0.87), (dx + 0.24, dy - 0.72, 1.22), (dx + 0.02, dy - 0.60, 1.28)],
              radius=0.013, segs=6, steps=10, mat=m["brass_old"], col=col)
    add_cyl("AC_DeskLampShade", 0.048, 0.105, 0.12, segs=10, loc=(dx - 0.02, dy - 0.56, 1.23), rot=(-0.2, 0.42, 0), mat=m["steel_rust"], col=col)
    add_cyl("AC_DeskLampBulb", 0.036, 0.036, 0.036, segs=8, loc=(dx - 0.05, dy - 0.55, 1.19), mat=m["tungsten"], col=col)

    chx, chy, chrot = 1.28, -0.45, -0.58
    add_box("AC_ChairSeat", (0.42, 0.42, 0.045), loc=(chx, chy, 0.45), rot=(0, 0, chrot), mat=m["steel_rust"], col=col, bevel=0.01)
    add_box("AC_ChairBack", (0.045, 0.40, 0.40), loc=(chx - 0.19 * math.cos(chrot), chy - 0.19 * math.sin(chrot), 0.70),
            rot=(0, -0.12, chrot), mat=m["steel_rust"], col=col, bevel=0.01)
    for lx in (-0.17, 0.17):
        for ly in (-0.17, 0.17):
            c0, s0 = math.cos(chrot), math.sin(chrot)
            add_cyl(f"AC_ChLeg_{lx}_{ly}", 0.014, 0.014, 0.45, segs=6,
                    loc=(chx + lx * c0 - ly * s0, chy + lx * s0 + ly * c0, 0.225), mat=m["iron_dark"], col=col)

    add_cable("AC_Coax1", [(1.72, 1.35, 0.04), (1.28, 1.15, 0.025), (1.58, 0.35, 0.025), (1.82, 0.05, 0.28)],
              radius=0.022, segs=6, steps=16, mat=m["cable"], col=col)
    add_cable("AC_Coax2", [(1.72, -0.55, 0.03), (1.35, -1.08, 0.025), (0.95, -1.10, 0.08)],
              radius=0.018, segs=6, steps=12, mat=m["cable"], col=col)


def build_explorer_head(col, m):
    """
    Vintage 1960s Cold War Subterranean Explorer Respirator Mask (GP-5 / M17 surplus aesthetic):
    - Aged khaki-olive matte rubberized canvas full hood-mask tucked into the wool scarf & watch-cap
    - Twin large round tarnished-brass eyepieces set directly over the eyes with smoky teal-glint glass
    - Sculpted dark rubber snout + brass circular voice-diaphragm grille + corrugated hose leading to chest filter!
    - Ribbed dark wool watch-cap + leather head-harness straps + vintage brass caver headlamp on forehead
    """
    # Contoured vintage rubber hood-mask covering entire head/neck (zero exposed skin!)
    hood_rings = [
        ellipse_ring(0, 0.002, 1.485, 0.072, 0.078, segs=12),   # lower neck tucked in scarf
        ellipse_ring(0, -0.015, 1.545, 0.082, 0.094, segs=12),  # chin/jaw wrap
        ellipse_ring(0, -0.016, 1.615, 0.098, 0.112, segs=12),  # cheeks
        ellipse_ring(0, -0.012, 1.680, 0.106, 0.118, segs=12),  # eye/brow line
        ellipse_ring(0, -0.004, 1.745, 0.102, 0.112, segs=12),  # upper brow
        ellipse_ring(0, 0.004, 1.790, 0.076, 0.084, segs=12),   # crown under watch-cap
    ]
    add_loft("PAC_MaskHood", hood_rings, mat=m["rubber_mask"], col=col, uv_scale=2.2)

    # Dark rubber facepiece seal frame across front of mask (adds strong 1960s layered contrast!)
    add_box("PAC_MaskBridge", (0.044, 0.035, 0.085), loc=(0, -0.116, 1.648), rot=(0.12, 0, 0),
            mat=m["mask_dark"], col=col, bevel=0.008)

    # Twin Large Round Vintage Brass-Rimmed Gas-Mask Eyepieces directly OVER the eyes!
    for gx in (-0.052, 0.052):
        yaw = -0.26 if gx < 0 else 0.26
        # Dark rubber eye-socket gasket
        add_cyl(f"PAC_EyeGasket_{gx}", 0.046, 0.049, 0.036, segs=12, loc=(gx, -0.106, 1.652),
                rot=(math.pi / 2 + 0.06, 0, yaw), mat=m["mask_dark"], col=col)
        # Tarnished brass outer clamping bezel
        add_cyl(f"PAC_EyeRim_{gx}", 0.042, 0.043, 0.042, segs=12, loc=(gx, -0.113, 1.652),
                rot=(math.pi / 2 + 0.06, 0, yaw), mat=m["brass_old"], col=col)
        # Scratched smoky-teal concave glass lens
        add_cyl(f"PAC_EyeLens_{gx}", 0.034, 0.034, 0.046, segs=12, loc=(gx, -0.115, 1.652),
                rot=(math.pi / 2 + 0.06, 0, yaw), mat=m["goggle_lens"], col=col, planar_uv='Z')

    # Sculpted 3D 1960s Rubber Snout + Brass Voice Diaphragm Grille + Corrugated Hose Coupling!
    add_limb_tube("PAC_MaskSnout", [
        ((0.0, -0.070, 1.592), 0.058, 0.056),
        ((0.0, -0.125, 1.572), 0.050, 0.048),
        ((0.0, -0.162, 1.550), 0.042, 0.040),
        ((0.0, -0.174, 1.515), 0.034, 0.034),
    ], segs=10, mat=m["mask_dark"], col=col, uv_scale=2.5)
    # Circular tarnished-brass voice diaphragm grille on upper front of snout!
    add_cyl("PAC_VoiceGrille", 0.032, 0.034, 0.026, segs=10, loc=(0, -0.172, 1.568),
            rot=(math.pi / 2 + 0.22, 0, 0), mat=m["brass_old"], col=col)
    add_cyl("PAC_VoiceCenter", 0.020, 0.020, 0.030, segs=8, loc=(0, -0.175, 1.567),
            rot=(math.pi / 2 + 0.22, 0, 0), mat=m["iron_dark"], col=col)
    # Threaded brass coupling collar at bottom of snout where breathing hose attaches!
    add_cyl("PAC_HoseCollar", 0.036, 0.034, 0.036, segs=10, loc=(0, -0.176, 1.512),
            rot=(0.38, 0, 0), mat=m["brass_old"], col=col)

    # Corrugated Black Rubber Breathing Hose curving organically across chest to filter canister!
    hose_pts = [
        Vector((0.00, -0.180, 1.500)),
        Vector((0.02, -0.215, 1.430)),
        Vector((0.06, -0.228, 1.350)),
        Vector((0.10, -0.218, 1.275)),
        Vector((0.125, -0.195, 1.215)),
        Vector((0.132, -0.178, 1.160)),
    ]
    add_cable("PAC_BreathHose", [tuple(p) for p in hose_pts], radius=0.021, segs=8, steps=18, mat=m["mask_dark"], col=col)
    # Subtle ribbed rings along the hose so it reads unmistakably as vintage corrugated rubber!
    for i in range(1, 10):
        t = i / 10.0
        idx = min(int(t * (len(hose_pts) - 1)), len(hose_pts) - 2)
        lt = t * (len(hose_pts) - 1) - idx
        pos = hose_pts[idx].lerp(hose_pts[idx + 1], lt)
        tangent = (hose_pts[idx + 1] - hose_pts[idx]).normalized()
        q = Vector((0, 0, 1)).rotation_difference(tangent)
        add_torus_ring(f"PAC_HoseRib_{i}", major_r=0.022, minor_r=0.0055, major_segs=8, minor_segs=4,
                       loc=tuple(pos), rot=tuple(q.to_euler()), mat=m["cable"], col=col)

    # Cylindrical Olive-Steel 1960s Gas-Mask Filter Canister clipped to right chest harness strap!
    add_cyl("PAC_FilterCan", 0.052, 0.052, 0.145, segs=12, loc=(0.135, -0.180, 1.085),
            rot=(0.06, -0.05, 0), mat=m["crate"], col=col)
    add_torus_ring("PAC_FilterBandT", major_r=0.054, minor_r=0.007, major_segs=12, minor_segs=5,
                   loc=(0.135, -0.180, 1.135), rot=(0.06, -0.05, 0), mat=m["brass_old"], col=col)
    add_torus_ring("PAC_FilterBandB", major_r=0.054, minor_r=0.007, major_segs=12, minor_segs=5,
                   loc=(0.135, -0.180, 1.035), rot=(0.06, -0.05, 0), mat=m["iron_dark"], col=col)

    # Ribbed Dark Wool Expedition Watch-Cap pulled down snugly over top of mask hood!
    cap_rings = [
        ellipse_ring(0, 0.006, 1.705, 0.114, 0.124, segs=12),
        ellipse_ring(0, 0.002, 1.755, 0.116, 0.126, segs=12),
        ellipse_ring(0, 0.006, 1.810, 0.100, 0.108, segs=12),
        ellipse_ring(0, 0.010, 1.845, 0.052, 0.056, segs=12),
    ]
    add_loft("PAC_WatchCap", cap_rings, mat=m["watchcap"], col=col, uv_scale=2.2)
    add_torus_ring("PAC_CapCuff", major_r=0.113, minor_r=0.017, major_segs=14, minor_segs=6,
                   loc=(0, 0.000, 1.720), rot=(0.12, 0, 0), mat=m["watchcap"], col=col)
    # Leather headlamp strap wrapping around the watch-cap + vintage brass caver headlamp on brow!
    add_torus_ring("PAC_LampStrap", major_r=0.119, minor_r=0.010, major_segs=14, minor_segs=5,
                   loc=(0, 0.004, 1.750), rot=(0.10, 0, 0), mat=m["leather"], col=col)
    add_cyl("PAC_HeadlampBody", 0.028, 0.024, 0.048, segs=10, loc=(0, -0.118, 1.755), rot=(math.pi / 2 - 0.12, 0, 0),
            mat=m["brass_old"], col=col)
    add_cyl("PAC_HeadlampLens", 0.023, 0.023, 0.014, segs=10, loc=(0, -0.142, 1.758), rot=(math.pi / 2 - 0.12, 0, 0),
            mat=m["tungsten"], col=col)
    # Snug continuous leather mask head-harness strap hugging around temples/back + flush brass side buckles
    add_torus_ring("PAC_MaskBand", major_r=0.102, minor_r=0.010, major_segs=14, minor_segs=5,
                   loc=(0, 0.002, 1.635), rot=(0.08, 0, 0), mat=m["leather"], col=col)
    for sx in (-0.098, 0.098):
        add_box(f"PAC_MaskBuckle_{sx}", (0.018, 0.026, 0.026), loc=(sx, -0.042, 1.635), mat=m["brass_old"], col=col)


def build_player_ac(col, m):
    """
    Option AC Playable Character (Pass 2): 1974 Cold War Anomaly Field Explorer
    """
    # --- Heavy Lace-Up Leather Mountain Boots + Strapped Canvas Gaiters (symmetrical rest pose for clean rigging) ---
    for side, sx, rz in [("L", -0.135, 0.04), ("R", 0.135, -0.04)]:
        add_box(f"PAC_Sole_{side}", (0.12, 0.27, 0.044), loc=(sx, -0.045, 0.022), rot=(0, 0, rz),
                mat=m["iron_dark"], col=col, bevel=0.008)
        add_box(f"PAC_Boot_{side}", (0.11, 0.19, 0.095), loc=(sx, -0.055, 0.082), rot=(0.06, 0, rz),
                mat=m["leather"], col=col, bevel=0.016)
        add_cyl(f"PAC_Gaiter_{side}", 0.068, 0.062, 0.24, segs=8, loc=(sx, 0.0, 0.21),
                mat=m["gaiters"], col=col)
        add_cyl(f"PAC_GaiterStrap_{side}", 0.072, 0.072, 0.024, segs=8, loc=(sx, 0.0, 0.30),
                mat=m["leather"], col=col)

    # --- Worn Field Wool Trousers (aligned cleanly along Thigh -> Knee -> Shin bones) ---
    add_limb_tube("PAC_LegL", [
        ((-0.135, 0.0, 0.30), 0.068, 0.072),
        ((-0.135, -0.01, 0.48), 0.076, 0.080),
        ((-0.135, 0.0, 0.66), 0.085, 0.088),
        ((-0.125, 0.0, 0.86), 0.094, 0.096),
    ], segs=8, mat=m["wool_pants"], col=col)
    add_limb_tube("PAC_LegR", [
        ((0.135, 0.0, 0.30), 0.068, 0.072),
        ((0.135, -0.01, 0.48), 0.076, 0.080),
        ((0.135, 0.0, 0.66), 0.085, 0.088),
        ((0.125, 0.0, 0.86), 0.094, 0.096),
    ], segs=8, mat=m["wool_pants"], col=col)

    # --- Weathered 1960s Waxed-Canvas Field Parka / Expedition Anorak ---
    parka_rings = [
        ellipse_ring(0.0, 0.01, 0.62, 0.255, 0.188, segs=12, pinch_y=0.88),
        ellipse_ring(0.0, 0.00, 0.80, 0.225, 0.165, segs=12),
        ellipse_ring(0.0, 0.00, 0.98, 0.192, 0.142, segs=12),
        ellipse_ring(0.0, -0.01, 1.18, 0.205, 0.148, segs=12),
        ellipse_ring(0.0, -0.01, 1.37, 0.236, 0.152, segs=12),
        ellipse_ring(0.0, 0.00, 1.45, 0.152, 0.118, segs=12),
    ]
    add_loft("PAC_Parka", parka_rings, mat=m["parka"], col=col, uv_scale=1.5)
    add_box("PAC_StormFlap", (0.062, 0.030, 0.78), loc=(0, -0.152, 1.03), rot=(-0.05, 0, 0), mat=m["parka"], col=col)
    for px in (-0.13, 0.13):
        add_box(f"PAC_HipPocket_{px}", (0.12, 0.055, 0.16), loc=(px, -0.175, 0.80), rot=(-0.08, 0, 0.18 if px < 0 else -0.18),
                mat=m["parka"], col=col, bevel=0.01)

    # Sculpted Open-Front Parka Collar + Warm Knitted Wool Scarf + Pushed-Back Folded Expedition Hood!
    add_torus_ring("PAC_WoolScarf", major_r=0.092, minor_r=0.036, major_segs=12, minor_segs=6,
                   loc=(0, 0.00, 1.485), rot=(0.08, 0, 0), mat=m["scarf"], col=col)
    # Open folded canvas parka collar wings framing the scarf (NO conical funnel!)
    add_box("PAC_CollarL", (0.055, 0.15, 0.11), loc=(-0.115, 0.01, 1.465), rot=(0, -0.18, -0.25), mat=m["parka"], col=col, bevel=0.012)
    add_box("PAC_CollarR", (0.055, 0.15, 0.11), loc=(0.115, 0.01, 1.465), rot=(0, 0.18, 0.25), mat=m["parka"], col=col, bevel=0.012)
    # Pushed-back bunched canvas parka hood resting at the back of the neck/shoulders!
    add_box("PAC_PushedHood", (0.24, 0.13, 0.13), loc=(0, 0.115, 1.465), rot=(-0.22, 0, 0),
            mat=m["parka_inner"], col=col, bevel=0.032)

    # --- Heavy Leather Belt + Field Journal Satchel + Aged Canvas Descent Harness ---
    add_cyl("PAC_Belt", 0.202, 0.206, 0.072, segs=12, loc=(0, 0.0, 0.98), mat=m["leather"], col=col)
    add_box("PAC_BeltBuckle", (0.075, 0.042, 0.075), loc=(0, -0.205, 0.98), mat=m["brass_old"], col=col, bevel=0.008)
    add_box("PAC_Satchel", (0.085, 0.22, 0.24), loc=(-0.23, 0.01, 0.86), rot=(0, 0.14, 0.08),
            mat=m["leather"], col=col, bevel=0.015)
    add_box("PAC_SatchelPaper", (0.04, 0.16, 0.08), loc=(-0.23, -0.02, 0.98), rot=(0, 0.18, 0.12), mat=m["paper"], col=col)
    add_box("PAC_SatchelFlap", (0.095, 0.225, 0.09), loc=(-0.235, 0.01, 0.95), rot=(0, 0.14, 0.08),
            mat=m["leather"], col=col, bevel=0.01)
    add_box("PAC_PouchR", (0.075, 0.12, 0.15), loc=(0.22, -0.03, 0.92), mat=m["gaiters"], col=col, bevel=0.01)
    add_cyl("PAC_Compass", 0.038, 0.038, 0.028, segs=10, loc=(0.23, -0.11, 0.94), rot=(math.pi / 2, 0, -0.4),
            mat=m["brass_old"], col=col)

    # Aged Tan Canvas Climbing/Descent Harness + Brass Chest D-Ring (continuous flush ribbon over shoulders!)
    add_box("PAC_HarnChestF", (0.36, 0.032, 0.044), loc=(0, -0.158, 1.20), mat=m["harness_tan"], col=col)
    for sx in (-0.112, 0.112):
        add_box(f"PAC_HarnVF_{sx}", (0.044, 0.028, 0.45), loc=(sx, -0.148, 1.215), rot=(0.10, 0, 0), mat=m["harness_tan"], col=col)
        add_box(f"PAC_HarnTop_{sx}", (0.046, 0.22, 0.028), loc=(sx, 0.025, 1.425), rot=(0.12, 0, 0), mat=m["harness_tan"], col=col)
    add_torus_ring("PAC_ChestDRing", major_r=0.044, minor_r=0.010, major_segs=10, minor_segs=5,
                   loc=(0, -0.180, 1.20), rot=(math.pi / 2, 0, 0), mat=m["brass_old"], col=col)

    # (Dangling respirator replaced by worn vintage mask + corrugated breathing hose & chest filter canister!)

    # --- 1960s Aluminum-Frame Canvas Expedition Rucksack + Coiled Rope + Radio Whip Antenna ---
    add_box("PAC_PackMain", (0.31, 0.17, 0.42), loc=(0, 0.225, 1.18), mat=m["rucksack"], col=col, bevel=0.035)
    add_box("PAC_PackTopFlap", (0.32, 0.185, 0.11), loc=(0, 0.225, 1.38), mat=m["rucksack"], col=col, bevel=0.025)
    for sx in (-0.09, 0.09):
        add_box(f"PAC_PackStrap_{sx}", (0.032, 0.025, 0.36), loc=(sx, 0.315, 1.20), mat=m["leather"], col=col)
    add_cyl("PAC_Bedroll", 0.075, 0.075, 0.38, segs=10, loc=(0, 0.23, 1.48), rot=(0, math.pi / 2, 0), mat=m["rope"], col=col)
    add_torus_ring("PAC_BackRopeCoil", major_r=0.115, minor_r=0.022, major_segs=12, minor_segs=6,
                   loc=(0, 0.325, 1.12), rot=(math.pi / 2, 0, 0), mat=m["rope"], col=col)
    for sx in (-0.165, 0.165):
        add_cyl(f"PAC_FrameRail_{sx}", 0.011, 0.011, 0.54, segs=6, loc=(sx, 0.155, 1.22), mat=m["steel_rust"], col=col)
    add_cyl("PAC_RadioWhip", 0.006, 0.003, 0.72, segs=5, loc=(-0.15, 0.24, 1.78), rot=(0.08, -0.06, 0),
            mat=m["brass_old"], col=col)
    add_cyl("PAC_Canteen", 0.058, 0.062, 0.13, segs=8, loc=(0.185, 0.22, 1.04), mat=m["crate"], col=col)

    # Compact Vintage 1970s Gunmetal 16mm / Tethered Shoulder Field Camera (Right shoulder)
    add_box("PAC_CamMount", (0.065, 0.09, 0.07), loc=(0.18, 0.01, 1.46), mat=m["iron_dark"], col=col)
    add_box("PAC_ShoulderCam", (0.088, 0.20, 0.10), loc=(0.20, -0.02, 1.52), mat=m["iron_dark"], col=col, bevel=0.012)
    add_cyl("PAC_ShoulderLens", 0.032, 0.036, 0.055, segs=10, loc=(0.20, -0.13, 1.52), rot=(math.pi / 2, 0, 0), mat=m["brass_old"], col=col)
    add_box("PAC_ShoulderREC", (0.018, 0.018, 0.018), loc=(0.24, -0.11, 1.555), mat=m["red_led"], col=col)
    add_cable("PAC_CamCord", [(0.20, 0.08, 1.50), (0.20, 0.18, 1.42), (0.14, 0.24, 1.32)],
              radius=0.010, segs=5, steps=8, mat=m["cable"], col=col)

    # --- Masked Explorer Head (no exposed skin!) ---
    build_explorer_head(col, m)

    # --- Arms, Worn Leather Gloves & Hero Explorer Props (neutral downward rest pose aligned to Armature) ---
    add_shoulder_ball("PAC_ShldL", (-0.215, -0.01, 1.355), radius=0.076, mat=m["parka"], col=col)
    add_shoulder_ball("PAC_ShldR", (0.215, -0.01, 1.355), radius=0.076, mat=m["parka"], col=col)
    add_shoulder_ball("PAC_ElbowL", (-0.255, -0.02, 1.095), radius=0.062, mat=m["parka"], col=col)
    add_shoulder_ball("PAC_ElbowR", (0.255, -0.02, 1.095), radius=0.062, mat=m["parka"], col=col)

    # Left Arm + Held Glowing SCP-093 Stone Disc (bound to HandL)
    add_limb_tube("PAC_ArmL", [
        ((-0.215, -0.01, 1.355), 0.072, 0.074),
        ((-0.255, -0.02, 1.095), 0.062, 0.064),
        ((-0.245, -0.035, 0.965), 0.056, 0.058),
        ((-0.235, -0.05, 0.845), 0.048, 0.046),
    ], segs=8, mat=m["parka"], col=col)
    add_box("PAC_HandL", (0.085, 0.095, 0.095), loc=(-0.228, -0.068, 0.785), rot=(0.0, 0.0, 0.0),
            mat=m["leather"], col=col, bevel=0.012)
    # Held disc sits clearly visible on left palm (faces outward when ForeArmL bends forward in Idle/Walk!)
    add_cyl("PAC_HeldDisc", 0.11, 0.11, 0.030, segs=18, loc=(-0.225, -0.115, 0.745),
            rot=(0.35, 0.0, 0.0), mat=m["disc"], col=col, planar_uv='Z')

    # Right Arm + Chunky 1960s Battery Lantern (bound to HandR)
    add_limb_tube("PAC_ArmR", [
        ((0.215, -0.01, 1.355), 0.072, 0.074),
        ((0.255, -0.02, 1.095), 0.062, 0.064),
        ((0.245, -0.035, 0.965), 0.056, 0.058),
        ((0.235, -0.05, 0.845), 0.048, 0.046),
    ], segs=8, mat=m["parka"], col=col)
    add_box("PAC_HandR", (0.085, 0.095, 0.095), loc=(0.228, -0.068, 0.785), rot=(0.0, 0.0, 0.0),
            mat=m["leather"], col=col, bevel=0.012)
    add_box("PAC_LanternHandle", (0.03, 0.14, 0.025), loc=(0.228, -0.08, 0.735), rot=(0.0, 0.0, 0.0), mat=m["iron_dark"], col=col)
    add_box("PAC_LanternBox", (0.11, 0.18, 0.13), loc=(0.228, -0.10, 0.655), rot=(0.0, 0.0, 0.0),
            mat=m["crate"], col=col, bevel=0.014)
    add_cyl("PAC_LanternBezel", 0.062, 0.052, 0.045, segs=12, loc=(0.228, -0.20, 0.655),
            rot=(math.pi / 2, 0.0, 0.0), mat=m["brass_old"], col=col)
    add_cyl("PAC_LanternLens", 0.052, 0.052, 0.015, segs=12, loc=(0.228, -0.225, 0.655),
            rot=(math.pi / 2, 0.0, 0.0), mat=m["tungsten"], col=col)


def main():
    reset_scene()
    bg = bpy.context.scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.010, 0.012, 0.010, 1.0)
        bg.inputs[1].default_value = 0.22

    m = build_materials_ac()
    col_hub = make_collection("OptionAC_Hub")
    col_player = make_collection("OptionAC_Player")
    col_lights = make_collection("OptionAC_Lights")

    build_hub_ac(col_hub, m)
    build_player_ac(col_player, m)

    ensure_collection_vcol(col_hub, z_min=0.0, z_max=3.4, bottom_mul=0.44, top_mul=1.0,
                           tint_bottom=(0.82, 0.84, 0.78), tint_top=(1.0, 0.98, 0.94))
    ensure_collection_vcol(col_player, z_min=0.0, z_max=1.88, bottom_mul=0.56, top_mul=1.0,
                           tint_bottom=(0.86, 0.85, 0.80), tint_top=(1.0, 0.98, 0.94))

    # Rig & animate the Explorer with full locomotion clips (Idle, Walk, Run, CrouchIdle, CrouchWalk, Jump, Climb, Sit)
    player_arm = create_humanoid_armature("ExplorerArmature", col_player)
    skin_explorer_collection(col_player, player_arm)
    bake_explorer_animations(player_arm)

    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    export_collection_glb(col_hub, os.path.join(ASSETS_DIR, "hub.glb"))
    export_collection_glb(col_hub, os.path.join(PUBLIC_MODELS_DIR, "hub.glb"))
    export_rigged_collection_glb(col_player, os.path.join(ASSETS_DIR, "player.glb"))
    export_rigged_collection_glb(col_player, os.path.join(PUBLIC_MODELS_DIR, "player.glb"))

    player_arm.location.x -= 0.78
    player_arm.location.y -= 1.38

    add_light("DimFluor", 'POINT', 95, (0.76, 0.94, 0.78), (0.85, 0.70, 2.95), radius=0.45, col=col_lights)
    add_light("WorkLamp", 'POINT', 145, (1.0, 0.72, 0.36), (0.11, 0.30, 2.08), radius=0.22, col=col_lights)
    add_light("BoardLamp", 'POINT', 45, (1.0, 0.76, 0.42), (-2.15, 0.58, 2.15), radius=0.25, col=col_lights)
    add_light("DeskLamp", 'POINT', 45, (1.0, 0.76, 0.42), (1.95, -0.72, 1.15), radius=0.20, col=col_lights)
    add_light("MirrorCold", 'POINT', 60, (0.42, 0.74, 0.72), (-0.22, 1.80, 1.65), radius=0.55, col=col_lights)
    add_light("DiscRed", 'POINT', 38, (1.0, 0.18, 0.08), (-0.22, 1.30, 1.12), radius=0.14, col=col_lights)
    add_light("CRTGreen", 'POINT', 52, (0.24, 0.96, 0.46), (1.62, 0.08, 1.25), radius=0.25, col=col_lights)
    add_light("DoorRed", 'POINT', 26, (1.0, 0.15, 0.10), (1.94, 2.25, 2.50), radius=0.14, col=col_lights)
    add_light("RimExplorer", 'AREA', 85, (0.78, 0.85, 0.82), (-2.2, -4.4, 2.3), rot=(1.1, 0, -0.42), radius=1.6, col=col_lights)

    os.makedirs(BLEND_DIR, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "hub_and_player.blend"))

    if os.environ.get("RENDER_DIR"):
        render_shot(os.path.join(RENDER_DIR, "art-direction-hub.png"),
                    cam_loc=(3.85, -5.6, 3.45), target=(-0.15, 0.45, 1.15), lens=32, res=(960, 640))
        render_shot(os.path.join(RENDER_DIR, "art-direction-explorer.png"),
                    cam_loc=(-1.35, -3.55, 1.34), target=(-0.78, -1.38, 1.02), lens=48, res=(640, 760))


if __name__ == "__main__":
    main()
