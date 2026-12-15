"""
Reusable Blender 5.3+ Humanoid Armature, Smooth/Rigid Skinning & Animation Baker
for Sea of Reeds (SCP-093):
  - Explorer (`player.glb`): Idle, Walk, Run, CrouchIdle, CrouchWalk, Jump, Climb, Sit
  - Armed Escort (`violet_escort.glb`): Idle, Walk, Run (rifle held at low-ready)

Coordinate convention (Blender space):
  - Character faces -Y (forward = -Y, back = +Y, right = +X, left = -X, up = +Z)
  - All bones have local +X aligned to world +X so rotation_euler.x is pure sagittal pitch:
      * Upward bones (Spine, Chest, Neck, Head): +X pitches FORWARD (-Y)
      * Downward bones (Thigh, Shin, UpperArm, ForeArm): -X swings FORWARD (-Y), +X swings BACKWARD (+Y)
"""
import os
import math
import bpy
from mathutils import Vector


def _align_bone_x(eb, target_x=Vector((1.0, 0.0, 0.0))):
    """Align bone roll so bone local +X matches world +X as closely as possible."""
    y_axis = (eb.tail - eb.head).normalized()
    # Desired local Z = target_x cross y_axis
    z_axis = target_x.cross(y_axis)
    if z_axis.length < 1e-5:
        z_axis = Vector((0.0, -1.0, 0.0))
    else:
        z_axis.normalize()
    eb.align_roll(z_axis)


def create_humanoid_armature(name, col):
    """Build a clean 18-bone humanoid skeleton centered at (0, 0, 0), facing -Y."""
    arm_data = bpy.data.armatures.new(name + "_Data")
    arm_obj = bpy.data.objects.new(name, arm_data)
    col.objects.link(arm_obj)

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    def add_bone(bname, head, tail, parent=None, connected=False):
        b = eb.new(bname)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent is not None:
            b.parent = eb[parent]
            b.use_connect = connected
        _align_bone_x(b)
        return b

    # Spine chain (upward +Z)
    add_bone("Root",   (0.0, 0.0, 0.0),   (0.0, 0.0, 0.18))
    add_bone("Hips",   (0.0, 0.0, 0.88),  (0.0, 0.0, 1.02), parent="Root")
    add_bone("Spine",  (0.0, 0.0, 1.02),  (0.0, 0.0, 1.22), parent="Hips", connected=True)
    add_bone("Chest",  (0.0, 0.0, 1.22),  (0.0, 0.0, 1.46), parent="Spine", connected=True)
    add_bone("Neck",   (0.0, 0.0, 1.46),  (0.0, 0.0, 1.56), parent="Chest", connected=True)
    add_bone("Head",   (0.0, 0.0, 1.56),  (0.0, 0.0, 1.86), parent="Neck", connected=True)

    # Arms (downward -Z in neutral rest pose so pitch -X raises arm forward!)
    for tag, sx in (("L", -1.0), ("R", 1.0)):
        sh = (sx * 0.215, -0.01, 1.355)
        el = (sx * 0.255, -0.02, 1.095)
        wr = (sx * 0.235, -0.05, 0.845)
        hd = (sx * 0.225, -0.08, 0.725)
        add_bone(f"UpperArm{tag}", sh, el, parent="Chest")
        add_bone(f"ForeArm{tag}",  el, wr, parent=f"UpperArm{tag}", connected=True)
        add_bone(f"Hand{tag}",     wr, hd, parent=f"ForeArm{tag}", connected=True)

    # Legs (downward -Z in neutral rest pose)
    for tag, sx in (("L", -1.0), ("R", 1.0)):
        hip = (sx * 0.135, 0.0, 0.86)
        kn  = (sx * 0.135, 0.0, 0.48)
        an  = (sx * 0.135, 0.0, 0.11)
        toe = (sx * 0.135, -0.16, 0.04)
        add_bone(f"Thigh{tag}", hip, kn, parent="Hips")
        add_bone(f"Shin{tag}",  kn, an, parent=f"Thigh{tag}", connected=True)
        add_bone(f"Foot{tag}",  an, toe, parent=f"Shin{tag}", connected=True)

    bpy.ops.object.mode_set(mode='OBJECT')

    # Set Euler XYZ rotation mode on all pose bones for clean predictable keyframing
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'XYZ'

    return arm_obj


def _smoothstep(edge0, edge1, x):
    if edge1 == edge0:
        return 1.0 if x >= edge1 else 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def _assign_rigid(obj, bone_name):
    vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    idxs = [v.index for v in obj.data.vertices]
    if idxs:
        vg.add(idxs, 1.0, 'REPLACE')


def _assign_z_blend(obj, b_low, b_high, z0, z1):
    vg_l = obj.vertex_groups.get(b_low) or obj.vertex_groups.new(name=b_low)
    vg_h = obj.vertex_groups.get(b_high) or obj.vertex_groups.new(name=b_high)
    mw = obj.matrix_world
    for v in obj.data.vertices:
        wz = (mw @ v.co).z
        w_hi = _smoothstep(z0, z1, wz)
        w_lo = 1.0 - w_hi
        if w_lo > 0.001:
            vg_l.add([v.index], w_lo, 'REPLACE')
        if w_hi > 0.001:
            vg_h.add([v.index], w_hi, 'REPLACE')


def _assign_torso_weights(obj):
    """Smoothly distribute Parka / Torso weights across Hips, Spine, Chest."""
    vg_hips = obj.vertex_groups.new(name="Hips")
    vg_spine = obj.vertex_groups.new(name="Spine")
    vg_chest = obj.vertex_groups.new(name="Chest")
    mw = obj.matrix_world
    for v in obj.data.vertices:
        wz = (mw @ v.co).z
        if wz < 0.96:
            w_s = _smoothstep(0.84, 0.96, wz) * 0.5
            vg_hips.add([v.index], 1.0 - w_s, 'REPLACE')
            if w_s > 0.001:
                vg_spine.add([v.index], w_s, 'REPLACE')
        elif wz < 1.24:
            t = _smoothstep(0.96, 1.24, wz)
            w_h = (1.0 - t) * 0.5
            w_c = t * 0.65
            w_s = max(0.0, 1.0 - w_h - w_c)
            if w_h > 0.001:
                vg_hips.add([v.index], w_h, 'REPLACE')
            if w_s > 0.001:
                vg_spine.add([v.index], w_s, 'REPLACE')
            if w_c > 0.001:
                vg_chest.add([v.index], w_c, 'REPLACE')
        else:
            w_c = 0.65 + 0.35 * _smoothstep(1.24, 1.38, wz)
            w_s = 1.0 - w_c
            vg_chest.add([v.index], w_c, 'REPLACE')
            if w_s > 0.001:
                vg_spine.add([v.index], w_s, 'REPLACE')


def _bind_mesh_to_armature(obj, arm_obj):
    obj.parent = arm_obj
    obj.matrix_parent_inverse = arm_obj.matrix_world.inverted()
    mod = obj.modifiers.new(name="Armature", type='ARMATURE')
    mod.object = arm_obj


def skin_explorer_collection(col, arm_obj):
    """Weight & bind every PAC_* mesh in the Explorer collection to the humanoid Armature."""
    bpy.context.view_layer.update()
    for obj in list(col.all_objects):
        if obj.type != 'MESH':
            continue
        n = obj.name
        obj.vertex_groups.clear()

        # Legs & Boots
        if n in ("PAC_Sole_L", "PAC_Boot_L"):
            _assign_rigid(obj, "FootL")
        elif n in ("PAC_Sole_R", "PAC_Boot_R"):
            _assign_rigid(obj, "FootR")
        elif n in ("PAC_Gaiter_L", "PAC_GaiterStrap_L"):
            _assign_rigid(obj, "ShinL")
        elif n in ("PAC_Gaiter_R", "PAC_GaiterStrap_R"):
            _assign_rigid(obj, "ShinR")
        elif n == "PAC_LegL":
            _assign_z_blend(obj, "ShinL", "ThighL", 0.43, 0.53)
        elif n == "PAC_LegR":
            _assign_z_blend(obj, "ShinR", "ThighR", 0.43, 0.53)

        # Left Arm + Held SCP-093 Disc
        elif n in ("PAC_HandL", "PAC_HeldDisc"):
            _assign_rigid(obj, "HandL")
        elif n == "PAC_ShldL":
            _assign_rigid(obj, "Chest")
        elif n == "PAC_ElbowL":
            _assign_rigid(obj, "UpperArmL")
        elif n == "PAC_ArmL":
            _assign_z_blend(obj, "ForeArmL", "UpperArmL", 1.03, 1.15)

        # Right Arm + Battery Field Lantern
        elif n in ("PAC_HandR", "PAC_LanternHandle", "PAC_LanternBox", "PAC_LanternBezel", "PAC_LanternLens"):
            _assign_rigid(obj, "HandR")
        elif n == "PAC_ShldR":
            _assign_rigid(obj, "Chest")
        elif n == "PAC_ElbowR":
            _assign_rigid(obj, "UpperArmR")
        elif n == "PAC_ArmR":
            _assign_z_blend(obj, "ForeArmR", "UpperArmR", 1.03, 1.15)

        # Head / Gas Mask / Watch-Cap / Headlamp
        elif any(n.startswith(p) for p in (
            "PAC_Mask", "PAC_Eye", "PAC_Voice", "PAC_HoseCollar",
            "PAC_WatchCap", "PAC_CapCuff", "PAC_LampStrap", "PAC_Headlamp"
        )):
            _assign_rigid(obj, "Head")

        # Breathing hose spans Chest -> Head
        elif n == "PAC_BreathHose" or n.startswith("PAC_HoseRib_"):
            _assign_z_blend(obj, "Chest", "Head", 1.28, 1.48)

        # Neck / Scarf / Collar / Hood
        elif n in ("PAC_WoolScarf", "PAC_CollarL", "PAC_CollarR", "PAC_PushedHood"):
            _assign_rigid(obj, "Chest")

        # Hips / Belt / Satchel / Hip Pockets
        elif any(n.startswith(p) for p in (
            "PAC_Belt", "PAC_Satchel", "PAC_Pouch", "PAC_Compass", "PAC_HipPocket"
        )):
            _assign_rigid(obj, "Hips")

        # Parka & Storm Flap (smooth multi-bone torso)
        elif n in ("PAC_Parka", "PAC_StormFlap"):
            _assign_torso_weights(obj)

        # Chest gear, Rucksack, Radio Whip, Shoulder Camera, Filter Canister
        else:
            _assign_rigid(obj, "Chest")

        _bind_mesh_to_armature(obj, arm_obj)


def skin_escort_collection(col, arm_obj):
    """Weight & bind every V_Escort_* mesh to the humanoid Armature."""
    bpy.context.view_layer.update()
    for obj in list(col.all_objects):
        if obj.type != 'MESH':
            continue
        n = obj.name
        obj.vertex_groups.clear()

        if n == "V_Escort_Boot_L":
            _assign_rigid(obj, "FootL")
        elif n == "V_Escort_Boot_R":
            _assign_rigid(obj, "FootR")
        elif n == "V_Escort_LegL":
            _assign_z_blend(obj, "ShinL", "ThighL", 0.43, 0.53)
        elif n == "V_Escort_LegR":
            _assign_z_blend(obj, "ShinR", "ThighR", 0.43, 0.53)
        elif any(n.startswith(p) for p in (
            "V_Escort_Head", "V_Escort_Eye", "V_Escort_Snout",
            "V_Escort_FilterCan", "V_Escort_Helmet"
        )):
            _assign_rigid(obj, "Head")
        elif n in ("V_Escort_Belt",) or n.startswith("V_Escort_AmmoPouch"):
            _assign_rigid(obj, "Hips")
        elif n == "V_Escort_Torso":
            _assign_torso_weights(obj)
        else:
            # Arms, gloves, battle rifle, radio pack & shoulder camera move cohesively with Chest
            # (keeps rifle cleanly aligned across both hands without stretching!)
            _assign_rigid(obj, "Chest")

        _bind_mesh_to_armature(obj, arm_obj)


# ---------------------------------------------------------------------------
# Procedural Keyframe Animation Builder (NLA Strips for glTF Export)
# ---------------------------------------------------------------------------

def _reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def _set_bone(arm_obj, name, rot=(0.0, 0.0, 0.0), loc=None):
    pb = arm_obj.pose.bones.get(name)
    if not pb:
        return
    pb.rotation_euler = rot
    if loc is not None:
        pb.location = loc


def _record_action(arm_obj, action_name, frame_count, pose_fn):
    """Sample pose_fn(phase_0_to_1) across frame_count frames and push onto an NLA track."""
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()
    act = bpy.data.actions.new(name=action_name)
    arm_obj.animation_data.action = act

    # Sample every 2 frames + final loop-closing frame for compact, smooth glTF clips
    step = 2
    frames = list(range(0, frame_count, step))
    if frames[-1] != frame_count:
        frames.append(frame_count)

    for f in frames:
        phase = (f % frame_count) / float(frame_count)
        _reset_pose(arm_obj)
        pose_fn(arm_obj, phase)
        for pb in arm_obj.pose.bones:
            pb.keyframe_insert(data_path="rotation_euler", frame=f)
            if pb.name == "Hips":
                pb.keyframe_insert(data_path="location", frame=f)

    # Push to NLA track so glTF exports every clip cleanly by name!
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    strip = track.strips.new(action_name, 0, act)
    strip.action_frame_start = 0
    strip.action_frame_end = frame_count
    arm_obj.animation_data.action = None
    _reset_pose(arm_obj)
    return act


def bake_explorer_animations(arm_obj):
    """Bake 8 full humanoid locomotion & posture clips for player.glb."""
    bpy.context.scene.render.fps = 24

    # 1. Idle (2.0s subtle breathing & relaxed gear carry)
    def pose_idle(a, p):
        s = math.sin(p * 2.0 * math.pi)
        c = math.cos(p * 2.0 * math.pi)
        _set_bone(a, "Hips",      rot=(0.0, 0.0, s * 0.025), loc=(0.0, s * 0.008, 0.0))
        _set_bone(a, "Spine",     rot=(0.03 + s * 0.02, 0.0, 0.0))
        _set_bone(a, "Chest",     rot=(0.02 + s * 0.025, 0.0, -s * 0.02))
        _set_bone(a, "Head",      rot=(-0.03 - s * 0.02, 0.0, c * 0.04))
        # Left arm holds SCP-093 disc slightly up & forward; right arm carries field lantern
        _set_bone(a, "UpperArmL", rot=(-0.22 + s * 0.03, 0.0, 0.08))
        _set_bone(a, "ForeArmL",  rot=(-0.92 + s * 0.04, 0.0, -0.18))
        _set_bone(a, "UpperArmR", rot=(-0.18 - s * 0.03, 0.0, -0.06))
        _set_bone(a, "ForeArmR",  rot=(-0.72 - s * 0.03, 0.0, 0.12))
        _set_bone(a, "ThighL",    rot=(-0.03, 0.0, 0.03))
        _set_bone(a, "ShinL",     rot=(0.05, 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(0.03, 0.0, -0.03))
        _set_bone(a, "ShinR",     rot=(0.04, 0.0, 0.0))

    # 2. Walk (1.0s brisk field explorer stride)
    def pose_walk(a, p):
        ang = p * 2.0 * math.pi
        s = math.sin(ang)
        c = math.cos(ang)
        bob = abs(math.cos(ang)) * 0.045 - 0.025
        _set_bone(a, "Hips",      rot=(0.04, s * 0.03, -s * 0.08), loc=(0.0, bob, 0.0))
        _set_bone(a, "Spine",     rot=(0.05, 0.0, s * 0.05))
        _set_bone(a, "Chest",     rot=(0.04, 0.0, s * 0.07))
        _set_bone(a, "Head",      rot=(-0.07, 0.0, -s * 0.05))
        # Legs: opposite swing + natural knee bend on recovery
        leg_l = -s * 0.56
        leg_r = s * 0.56
        knee_l = max(0.0, c) * 0.62 + max(0.0, s) * 0.16
        knee_r = max(0.0, -c) * 0.62 + max(0.0, -s) * 0.16
        _set_bone(a, "ThighL",    rot=(leg_l, 0.0, 0.02))
        _set_bone(a, "ShinL",     rot=(knee_l, 0.0, 0.0))
        _set_bone(a, "FootL",     rot=(-knee_l * 0.35 - leg_l * 0.35, 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(leg_r, 0.0, -0.02))
        _set_bone(a, "ShinR",     rot=(knee_r, 0.0, 0.0))
        _set_bone(a, "FootR",     rot=(-knee_r * 0.35 - leg_r * 0.35, 0.0, 0.0))
        # Arms swing opposite to legs while keeping gear readable
        _set_bone(a, "UpperArmL", rot=(-0.22 + s * 0.32, 0.0, 0.06))
        _set_bone(a, "ForeArmL",  rot=(-0.78 - max(0.0, -s) * 0.25, 0.0, -0.14))
        _set_bone(a, "UpperArmR", rot=(-0.22 - s * 0.34, 0.0, -0.06))
        _set_bone(a, "ForeArmR",  rot=(-0.66 - max(0.0, s) * 0.22, 0.0, 0.10))

    # 3. Run (0.67s urgent sprint lean + deep stride)
    def pose_run(a, p):
        ang = p * 2.0 * math.pi
        s = math.sin(ang)
        c = math.cos(ang)
        bob = abs(math.cos(ang)) * 0.075 - 0.055
        _set_bone(a, "Hips",      rot=(0.14, s * 0.04, -s * 0.13), loc=(0.0, bob, 0.0))
        _set_bone(a, "Spine",     rot=(0.14, 0.0, s * 0.08))
        _set_bone(a, "Chest",     rot=(0.10, 0.0, s * 0.11))
        _set_bone(a, "Head",      rot=(-0.24, 0.0, -s * 0.08))
        leg_l = -s * 0.92 - 0.12
        leg_r = s * 0.92 - 0.12
        knee_l = max(0.0, c) * 1.15 + max(0.0, s) * 0.30 + 0.12
        knee_r = max(0.0, -c) * 1.15 + max(0.0, -s) * 0.30 + 0.12
        _set_bone(a, "ThighL",    rot=(leg_l, 0.0, 0.02))
        _set_bone(a, "ShinL",     rot=(knee_l, 0.0, 0.0))
        _set_bone(a, "FootL",     rot=(-knee_l * 0.35, 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(leg_r, 0.0, -0.02))
        _set_bone(a, "ShinR",     rot=(knee_r, 0.0, 0.0))
        _set_bone(a, "FootR",     rot=(-knee_r * 0.35, 0.0, 0.0))
        _set_bone(a, "UpperArmL", rot=(-0.20 + s * 0.68, 0.0, 0.08))
        _set_bone(a, "ForeArmL",  rot=(-1.18, 0.0, -0.14))
        _set_bone(a, "UpperArmR", rot=(-0.20 - s * 0.68, 0.0, -0.08))
        _set_bone(a, "ForeArmR",  rot=(-1.05, 0.0, 0.10))

    # 4. CrouchIdle (deep stealth crouch)
    def pose_crouch_idle(a, p):
        s = math.sin(p * 2.0 * math.pi)
        # Note: Hips bone local +Y is world +Z, so loc.y = -0.30 drops hips 0.30m down!
        _set_bone(a, "Hips",      rot=(0.18, 0.0, 0.0), loc=(0.0, -0.30 + s * 0.012, 0.0))
        _set_bone(a, "Spine",     rot=(0.24 + s * 0.02, 0.0, 0.0))
        _set_bone(a, "Chest",     rot=(0.18 + s * 0.02, 0.0, 0.0))
        _set_bone(a, "Head",      rot=(-0.48, 0.0, 0.0))
        _set_bone(a, "ThighL",    rot=(-1.05, 0.0, 0.08))
        _set_bone(a, "ShinL",     rot=(1.42, 0.0, 0.0))
        _set_bone(a, "FootL",     rot=(-0.45, 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(-0.92, 0.0, -0.08))
        _set_bone(a, "ShinR",     rot=(1.32, 0.0, 0.0))
        _set_bone(a, "FootR",     rot=(-0.42, 0.0, 0.0))
        _set_bone(a, "UpperArmL", rot=(-0.38, 0.0, 0.10))
        _set_bone(a, "ForeArmL",  rot=(-0.88, 0.0, -0.16))
        _set_bone(a, "UpperArmR", rot=(-0.36, 0.0, -0.10))
        _set_bone(a, "ForeArmR",  rot=(-0.78, 0.0, 0.14))

    # 5. CrouchWalk (sneaking crouched gait)
    def pose_crouch_walk(a, p):
        ang = p * 2.0 * math.pi
        s = math.sin(ang)
        c = math.cos(ang)
        bob = abs(math.cos(ang)) * 0.035
        _set_bone(a, "Hips",      rot=(0.20, s * 0.03, -s * 0.08), loc=(0.0, -0.30 + bob, 0.0))
        _set_bone(a, "Spine",     rot=(0.24, 0.0, s * 0.06))
        _set_bone(a, "Chest",     rot=(0.18, 0.0, s * 0.06))
        _set_bone(a, "Head",      rot=(-0.50, 0.0, -s * 0.05))
        _set_bone(a, "ThighL",    rot=(-0.96 - s * 0.44, 0.0, 0.07))
        _set_bone(a, "ShinL",     rot=(1.28 + max(0.0, c) * 0.45, 0.0, 0.0))
        _set_bone(a, "FootL",     rot=(-0.38, 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(-0.96 + s * 0.44, 0.0, -0.07))
        _set_bone(a, "ShinR",     rot=(1.28 + max(0.0, -c) * 0.45, 0.0, 0.0))
        _set_bone(a, "FootR",     rot=(-0.38, 0.0, 0.0))
        _set_bone(a, "UpperArmL", rot=(-0.36 + s * 0.24, 0.0, 0.09))
        _set_bone(a, "ForeArmL",  rot=(-0.86, 0.0, -0.16))
        _set_bone(a, "UpperArmR", rot=(-0.36 - s * 0.24, 0.0, -0.09))
        _set_bone(a, "ForeArmR",  rot=(-0.78, 0.0, 0.14))

    # 6. Jump (mid-air tucked legs + balancing arms)
    def pose_jump(a, p):
        s = math.sin(p * 2.0 * math.pi)
        _set_bone(a, "Hips",      rot=(-0.06, 0.0, 0.0), loc=(0.0, 0.06 + s * 0.02, 0.0))
        _set_bone(a, "Spine",     rot=(0.10, 0.0, 0.0))
        _set_bone(a, "Chest",     rot=(0.08, 0.0, 0.0))
        _set_bone(a, "Head",      rot=(-0.12, 0.0, 0.0))
        _set_bone(a, "ThighL",    rot=(-0.72 + s * 0.08, 0.0, 0.05))
        _set_bone(a, "ShinL",     rot=(1.02, 0.0, 0.0))
        _set_bone(a, "FootL",     rot=(0.24, 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(-0.42 - s * 0.08, 0.0, -0.05))
        _set_bone(a, "ShinR",     rot=(0.68, 0.0, 0.0))
        _set_bone(a, "FootR",     rot=(0.22, 0.0, 0.0))
        _set_bone(a, "UpperArmL", rot=(-0.85, 0.0, 0.34))
        _set_bone(a, "ForeArmL",  rot=(-0.65, 0.0, -0.12))
        _set_bone(a, "UpperArmR", rot=(-0.75, 0.0, -0.32))
        _set_bone(a, "ForeArmR",  rot=(-0.60, 0.0, 0.12))

    # 7. Climb (alternating hand-over-hand ladder / rope climb!)
    def pose_climb(a, p):
        ang = p * 2.0 * math.pi
        s = math.sin(ang)
        c = math.cos(ang)
        _set_bone(a, "Hips",      rot=(0.06, s * 0.05, s * 0.08), loc=(0.0, c * 0.035, 0.0))
        _set_bone(a, "Spine",     rot=(0.06, 0.0, -s * 0.06))
        _set_bone(a, "Chest",     rot=(0.04, 0.0, -s * 0.08))
        _set_bone(a, "Head",      rot=(-0.22, 0.0, 0.0))
        # Left arm reaches high overhead when s > 0, pulls down when s < 0 (opposite on right!)
        arm_l = -1.65 - s * 0.85
        arm_r = -1.65 + s * 0.85
        fore_l = -0.55 + s * 0.35
        fore_r = -0.55 - s * 0.35
        _set_bone(a, "UpperArmL", rot=(arm_l, 0.0, 0.16))
        _set_bone(a, "ForeArmL",  rot=(fore_l, 0.0, -0.10))
        _set_bone(a, "UpperArmR", rot=(arm_r, 0.0, -0.16))
        _set_bone(a, "ForeArmR",  rot=(fore_r, 0.0, 0.10))
        # Opposite knee lifts high onto next rung
        th_l = -0.68 + s * 0.56
        th_r = -0.68 - s * 0.56
        sh_l = 0.85 - s * 0.58
        sh_r = 0.85 + s * 0.58
        _set_bone(a, "ThighL",    rot=(th_l, 0.0, 0.06))
        _set_bone(a, "ShinL",     rot=(max(0.1, sh_l), 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(th_r, 0.0, -0.06))
        _set_bone(a, "ShinR",     rot=(max(0.1, sh_r), 0.0, 0.0))

    # 8. Sit (seated neatly inside the streamlined Violet car!)
    def pose_sit(a, p):
        s = math.sin(p * 2.0 * math.pi)
        _set_bone(a, "Hips",      rot=(-0.08, 0.0, 0.0), loc=(0.0, -0.36, 0.0))
        _set_bone(a, "Spine",     rot=(0.04 + s * 0.015, 0.0, 0.0))
        _set_bone(a, "Chest",     rot=(0.04 + s * 0.015, 0.0, 0.0))
        _set_bone(a, "Head",      rot=(0.0, 0.0, s * 0.04))
        _set_bone(a, "ThighL",    rot=(-1.48, 0.0, 0.06))
        _set_bone(a, "ShinL",     rot=(1.42, 0.0, 0.0))
        _set_bone(a, "FootL",     rot=(0.06, 0.0, 0.0))
        _set_bone(a, "ThighR",    rot=(-1.48, 0.0, -0.06))
        _set_bone(a, "ShinR",     rot=(1.42, 0.0, 0.0))
        _set_bone(a, "FootR",     rot=(0.06, 0.0, 0.0))
        _set_bone(a, "UpperArmL", rot=(-0.48, 0.0, 0.08))
        _set_bone(a, "ForeArmL",  rot=(-0.72, 0.0, -0.18))
        _set_bone(a, "UpperArmR", rot=(-0.48, 0.0, -0.08))
        _set_bone(a, "ForeArmR",  rot=(-0.72, 0.0, 0.18))

    _record_action(arm_obj, "Idle",       48, pose_idle)
    _record_action(arm_obj, "Walk",       24, pose_walk)
    _record_action(arm_obj, "Run",        16, pose_run)
    _record_action(arm_obj, "CrouchIdle", 48, pose_crouch_idle)
    _record_action(arm_obj, "CrouchWalk", 24, pose_crouch_walk)
    _record_action(arm_obj, "Jump",       24, pose_jump)
    _record_action(arm_obj, "Climb",      24, pose_climb)
    _record_action(arm_obj, "Sit",        24, pose_sit)


def bake_escort_animations(arm_obj):
    """Bake crisp Idle, Walk, Run clips for the Armed Escort Agent (`violet_escort.glb`)."""
    bpy.context.scene.render.fps = 24

    def pose_idle(a, p):
        s = math.sin(p * 2.0 * math.pi)
        c = math.cos(p * 2.0 * math.pi)
        _set_bone(a, "Hips",  rot=(0.0, 0.0, s * 0.02), loc=(0.0, s * 0.006, 0.0))
        _set_bone(a, "Spine", rot=(0.02 + s * 0.015, 0.0, 0.0))
        _set_bone(a, "Chest", rot=(0.02 + s * 0.015, 0.0, -s * 0.015))
        _set_bone(a, "Head",  rot=(-0.02, 0.0, c * 0.08))

    def pose_walk(a, p):
        ang = p * 2.0 * math.pi
        s = math.sin(ang)
        c = math.cos(ang)
        bob = abs(math.cos(ang)) * 0.04 - 0.02
        _set_bone(a, "Hips",   rot=(0.04, s * 0.03, -s * 0.06), loc=(0.0, bob, 0.0))
        _set_bone(a, "Spine",  rot=(0.05, 0.0, s * 0.04))
        _set_bone(a, "Chest",  rot=(0.03, 0.0, s * 0.04))
        _set_bone(a, "Head",   rot=(-0.06, 0.0, -s * 0.04))
        leg_l = -s * 0.54
        leg_r = s * 0.54
        knee_l = max(0.0, c) * 0.58 + max(0.0, s) * 0.14
        knee_r = max(0.0, -c) * 0.58 + max(0.0, -s) * 0.14
        _set_bone(a, "ThighL", rot=(leg_l, 0.0, 0.02))
        _set_bone(a, "ShinL",  rot=(knee_l, 0.0, 0.0))
        _set_bone(a, "FootL",  rot=(-knee_l * 0.35 - leg_l * 0.35, 0.0, 0.0))
        _set_bone(a, "ThighR", rot=(leg_r, 0.0, -0.02))
        _set_bone(a, "ShinR",  rot=(knee_r, 0.0, 0.0))
        _set_bone(a, "FootR",  rot=(-knee_r * 0.35 - leg_r * 0.35, 0.0, 0.0))

    def pose_run(a, p):
        ang = p * 2.0 * math.pi
        s = math.sin(ang)
        c = math.cos(ang)
        bob = abs(math.cos(ang)) * 0.07 - 0.045
        _set_bone(a, "Hips",   rot=(0.12, s * 0.04, -s * 0.10), loc=(0.0, bob, 0.0))
        _set_bone(a, "Spine",  rot=(0.12, 0.0, s * 0.06))
        _set_bone(a, "Chest",  rot=(0.08, 0.0, s * 0.07))
        _set_bone(a, "Head",   rot=(-0.18, 0.0, -s * 0.06))
        leg_l = -s * 0.88 - 0.10
        leg_r = s * 0.88 - 0.10
        knee_l = max(0.0, c) * 1.08 + max(0.0, s) * 0.25 + 0.10
        knee_r = max(0.0, -c) * 1.08 + max(0.0, -s) * 0.25 + 0.10
        _set_bone(a, "ThighL", rot=(leg_l, 0.0, 0.02))
        _set_bone(a, "ShinL",  rot=(knee_l, 0.0, 0.0))
        _set_bone(a, "FootL",  rot=(-knee_l * 0.35, 0.0, 0.0))
        _set_bone(a, "ThighR", rot=(leg_r, 0.0, -0.02))
        _set_bone(a, "ShinR",  rot=(knee_r, 0.0, 0.0))
        _set_bone(a, "FootR",  rot=(-knee_r * 0.35, 0.0, 0.0))

    _record_action(arm_obj, "Idle", 48, pose_idle)
    _record_action(arm_obj, "Walk", 24, pose_walk)
    _record_action(arm_obj, "Run",  16, pose_run)


def export_rigged_collection_glb(col, filepath):
    """Export an animated Armature + skinned mesh collection to a self-contained GLB."""
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    objs = [o for o in col.all_objects if o.type in ('MESH', 'ARMATURE')]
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
        export_apply=False,
        export_skins=True,
        export_animations=True,
        export_animation_mode='NLA_TRACKS',
        export_nla_strips=True,
        export_optimize_animation_size=True,
    )
    print(f"[EXPORTED RIGGED] {filepath} ({len(objs)} objs, {os.path.getsize(filepath)//1024} KB)")
