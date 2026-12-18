"""
Build Level Violet ("E-093 · Violet Test" — Act 2: Downtown & X.E.A. Research Partners Inc.)
Models, Architecture & Characters in Blender 5.3+ for Sea of Reeds (SCP-093).

Canon Violet Test spaces authored in PS1 / 1950s-70s retro-modern analog materiality
(per docs/04a-art-direction-spec.md & SCP-093 Violet Test Log):
  1. Downtown Street, 4 Streamlined Cars, Skyscraper Canyon & Raised Expressway
     (models/assets/violet_street.glb & public/models/violet_street.glb)
     - Bare violet-tinged New York-style mid-century downtown avenue
     - 3 dirty streamlined futuristic cars filled solidly with glossy brown matter
       (V_CarDirty_1_WipeGlass for window wipe)
     - 1 immaculate unlocked streamlined car (V_CarClean_DoorL hinged openable,
       enterable cabin, V_CarClean_Dashboard void of steering/ignition with 4 blank
       GPS screens)
     - Wireless video receiver beacon (V_WirelessReceiver) at the mirror exit
     - X.E.A. Research Partners Inc. facade with ajar etched glass doors
       (V_LobbyDoorL, V_LobbyDoorR) and unpowered magnetic lock (V_MagLock)
     - Surrounding skyscrapers with splashed hardened gelatinous brown growths &
       shattered floors oozing brown matter
     - Raised encircling expressway (South climax overpass + North city-edge arc)
  2. X.E.A. Corporate Lobby & Functional/Broken Elevators
     (models/assets/violet_lobby.glb & public/models/violet_lobby.glb)
     - C-shaped reception desk, pushed-far-back chair, powered Faithful OS terminal
       with ultra-slim touch-sensitive keyboard slab (no tower, no power button)
     - Left broken elevator with open doors & empty plunging shaft
     - Right functional elevator with sliding doors, walk-in cab & keypad (missing 13 & 113)
  3. 114th Floor Dusty Observation Lounge (local Z=0, mounted high at Z=82m in-world)
     (models/assets/violet_floor114.glb & public/models/violet_floor114.glb)
     - Dust-covered couches, dominant unpowered 60"+ wide-screen LCD TV
     - Open casement windows on both opposite facades (downtown canyon + city edge)
     - Elevator indicator with glowing auto-pressed Floor 74 button (V_F114_Btn74Glow)
  4. 74th Floor — Dr. Borisizki, Blessed Purificationist Clinic & Capsule Chamber
     (models/assets/violet_floor74.glb & public/models/violet_floor74.glb)
     - Waiting room: 1953 sign-in sheet, powered Praying-Hands Faithful OS PC +
       3-button mouse, Dr. Borisizki notepad, 'The Lord's Tears' binder
     - Sketched crucifix door -> immaculate white dust-free hallway -> 2 exam rooms
       with empty open medicine cabinets -> key-coded door + C4 charge
     - Vast containment capsule chamber: 6 large bio-capsules (2 broken oozing
       amber-brown matter across floor, 1 empty, 3 with floating masked nude
       silhouettes in translucent amber Tears) + medical charts
  5. 1974 Foundation Armed Escort Agent & Dropped Gear Cluster
     (models/assets/violet_escort.glb & public/models/violet_escort.glb)
     - Cold War military-surplus helmet + vintage brass-eyepiece gas mask +
       wireless video transmitter backpack + wood-and-steel automatic service rifle
  6. Colossal Faceless Expressway Crawling Torso Unclean
     (models/assets/violet_unclean_torso.glb & public/models/violet_unclean_torso.glb)
     - Articulated 3-segment elastic arms capable of stretching from expressway to
       street, tilting featureless head for skyward bellow, and dripping brown gel

Coordinate Convention (Blender -> glTF / Three.js):
  Three.js (tx, ty, tz) = Blender (bx, bz, -by)
"""
import os
import sys
import math
import random
import shutil
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from ps1_kit import (
    reset_scene, make_collection, link_obj, create_mesh_obj,
    add_box, add_cyl, add_loft, ellipse_ring, add_limb_tube, add_cable,
    add_shoulder_ball, add_torus_ring,
    make_ps1_material, image_from_array, quantize_ps1, _hash_noise,
    ensure_collection_vcol, paint_gradient_vcol, export_collection_glb,
    add_light, render_shot,
    tex_concrete, tex_floor_tiles, tex_rust_steel, tex_wood_paneling,
    tex_fabric, tex_brass, tex_aged_floor_stains, tex_peeling_bunker_wall,
    tex_metal
)
from character_rig import (
    create_humanoid_armature,
    skin_escort_collection,
    bake_escort_animations,
    export_rigged_collection_glb,
)

BASE_DIR = os.path.dirname(SCRIPT_DIR)
PROJECT_DIR = os.path.dirname(BASE_DIR)
ASSETS_DIR = os.path.join(BASE_DIR, "assets")
PUBLIC_MODELS_DIR = os.path.join(PROJECT_DIR, "public", "models")
BLEND_DIR = os.path.join(BASE_DIR, "blend")
RENDER_DIR = os.environ.get("RENDER_DIR", os.path.join(PROJECT_DIR, "docs", "reference", "violet-test"))
DO_RENDERS = os.environ.get("SKIP_RENDERS", "0") != "1"


# ---------------------------------------------------------------------------
# Tiny 5x7 Pixel Bitmap Font Helper for Crisp PS1 Diegetic Signage & Screens
# ---------------------------------------------------------------------------

_FONT_5X7 = {
    'A': ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    'B': ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    'C': ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    'D': ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
    'E': ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    'F': ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    'G': ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
    'H': ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    'I': ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    'J': ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    'K': ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    'L': ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    'M': ["10001", "11011", "10101", "10001", "10001", "10001", "10001"],
    'N': ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    'O': ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    'P': ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    'Q': ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    'R': ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    'S': ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    'T': ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    'U': ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    'V': ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    'W': ["10001", "10001", "10001", "10001", "10101", "11011", "10001"],
    'X': ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    'Y': ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    'Z': ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    '0': ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    '1': ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    '2': ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    '3': ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    '4': ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    '5': ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    '6': ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    '7': ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    '8': ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    '9': ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
    '.': ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
    '-': ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ':': ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
    "'": ["00100", "00100", "00000", "00000", "00000", "00000", "00000"],
    ' ': ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
}


def draw_pixel_text(arr, text, x0, y0, color, scale=1, alpha=1.0):
    h, w, _ = arr.shape
    cx = x0
    for ch in text.upper():
        glyph = _FONT_5X7.get(ch, _FONT_5X7[' '])
        for r, row in enumerate(glyph):
            for c, bit in enumerate(row):
                if bit == '1':
                    py0 = y0 + r * scale
                    px0 = cx + c * scale
                    py1 = min(h, py0 + scale)
                    px1 = min(w, px0 + scale)
                    if py0 >= 0 and px0 >= 0 and py0 < h and px0 < w:
                        arr[py0:py1, px0:px1, 0] = color[0]
                        arr[py0:py1, px0:px1, 1] = color[1]
                        arr[py0:py1, px0:px1, 2] = color[2]
                        if arr.shape[2] == 4:
                            arr[py0:py1, px0:px1, 3] = np.maximum(arr[py0:py1, px0:px1, 3], alpha)
        cx += 6 * scale


# ---------------------------------------------------------------------------
# Custom PS1 Pixel-Art Textures for Level Violet (64x64 / 128x128)
# ---------------------------------------------------------------------------

def tex_asphalt_street(w=128, h=128, seed=701):
    """Weathered urban asphalt with subtle grime, cracks, and dusty aggregate."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 6)
    n2 = _hash_noise(w, h, seed + 1, 2)
    n3 = _hash_noise(w, h, seed + 2, 1)
    comb = 0.45 * n1 + 0.35 * n2 + 0.20 * n3
    base = (0.14, 0.135, 0.155)
    for c in range(3):
        arr[:, :, c] = base[c] * (0.68 + 0.62 * comb)
    # Subtle hairline asphalt crack
    yy, xx = np.mgrid[0:h, 0:w]
    crack = np.abs(np.sin(yy * 0.09 + n1 * 3.0) * 14.0 + xx - 62.0) < 1.1
    arr[:, :, :3] = np.where(crack[:, :, None], arr[:, :, :3] * 0.42, arr[:, :, :3])
    return np.clip(arr, 0.0, 1.0)


def tex_skyscraper_facade(w=128, h=128, stone=(0.24, 0.23, 0.26), glass=(0.11, 0.11, 0.15), seed=710):
    """Mid-century New York modernist skyscraper curtain wall: stone piers + dark dusty window bays."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 5)
    n2 = _hash_noise(w, h, seed + 1, 2)
    for c in range(3):
        arr[:, :, c] = stone[c] * (0.80 + 0.36 * n1)
    # 4x6 grid of dark recessed window panes with subtle sky glint
    cols, rows = 4, 6
    cw, rh = w // cols, h // rows
    rng = np.random.default_rng(seed + 9)
    for r in range(rows):
        for col in range(cols):
            x0, x1 = col * cw + 4, (col + 1) * cw - 4
            y0, y1 = r * rh + 3, (r + 1) * rh - 5
            glint = 0.72 + 0.55 * rng.random()
            for c in range(3):
                arr[y0:y1, x0:x1, c] = glass[c] * glint * (0.85 + 0.28 * n2[y0:y1, x0:x1])
            # Mullion bar
            arr[(y0 + y1) // 2:(y0 + y1) // 2 + 1, x0:x1, :3] = stone
            # Sill shadow
            arr[y1:min(h, y1 + 2), x0:x1, :3] *= 0.55
    return np.clip(arr, 0.0, 1.0)


def tex_brown_matter(w=64, h=64, seed=720):
    """Canon strange brown gelatinous/viscous organic matter (inside dirty cars, splashed on towers, broken capsules)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 6)
    n2 = _hash_noise(w, h, seed + 1, 3)
    n3 = _hash_noise(w, h, seed + 2, 1)
    swirl = 0.50 * n1 + 0.32 * n2 + 0.18 * n3
    dark = (0.14, 0.075, 0.032)
    amber = (0.34, 0.185, 0.068)
    for c in range(3):
        arr[:, :, c] = dark[c] * (1.0 - swirl) + amber[c] * swirl
    # Glossy wet ridge specular speckles
    gloss = np.clip((n2 - 0.68) * 3.2, 0.0, 1.0)
    arr[:, :, 0] += gloss * 0.22
    arr[:, :, 1] += gloss * 0.14
    arr[:, :, 2] += gloss * 0.06
    return np.clip(arr, 0.0, 1.0)


def tex_dirty_car_window(w=64, h=64, seed=725):
    """Grimy dust-caked car window with opaque brown matter pressed directly against the inside glass."""
    arr = tex_brown_matter(w, h, seed=seed) * 0.78
    arr[:, :, 3] = 1.0
    dust = _hash_noise(w, h, seed + 5, 4) * 0.65 + _hash_noise(w, h, seed + 6, 2) * 0.35
    # Grey-brown street grime coating the exterior glass
    for c, dc in enumerate((0.36, 0.33, 0.32)):
        arr[:, :, c] = arr[:, :, c] * 0.45 + dc * (0.42 + 0.38 * dust)
    # Subtle smeared diagonal hand-wipe streak hint
    yy, xx = np.mgrid[0:h, 0:w]
    streak = np.exp(-(((xx - 32) * 0.6 + (yy - 32) * 0.4) ** 2) / 160.0) * 0.35
    arr[:, :, :3] = arr[:, :, :3] * (1.0 - streak[:, :, None]) + tex_brown_matter(w, h, seed=seed)[:, :, :3] * streak[:, :, None]
    return np.clip(arr, 0.0, 1.0)


def tex_xea_etched_glass(w=128, h=128, seed=730):
    """Etched glass lobby door bearing 'X.E.A. RESEARCH PARTNERS INC.'"""
    arr = np.zeros((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 4)
    # Translucent smoky architectural glass
    arr[:, :, 0] = 0.22 + 0.08 * n
    arr[:, :, 1] = 0.25 + 0.08 * n
    arr[:, :, 2] = 0.30 + 0.10 * n
    arr[:, :, 3] = 0.44
    # Subtle diagonal sky glare
    yy, xx = np.mgrid[0:h, 0:w]
    glare = np.exp(-((xx * 0.7 - yy * 0.9 + 24.0) ** 2) / 260.0) * 0.18
    arr[:, :, :3] += glare[:, :, None]
    # Frosted etched border band
    arr[44:86, 8:w - 8, :3] = (0.70, 0.72, 0.78)
    arr[44:46, 8:w - 8, 3] = 0.85
    arr[84:86, 8:w - 8, 3] = 0.85
    arr[46:84, 8:w - 8, 3] = 0.26
    # Crisp etched white lettering
    draw_pixel_text(arr, "X.E.A.", 28, 50, (0.94, 0.94, 0.98), scale=2, alpha=0.95)
    draw_pixel_text(arr, "RESEARCH", 36, 68, (0.90, 0.91, 0.96), scale=1, alpha=0.92)
    draw_pixel_text(arr, "PARTNERS INC.", 24, 77, (0.90, 0.91, 0.96), scale=1, alpha=0.92)
    return np.clip(arr, 0.0, 1.0)


def tex_faithful_os_login(w=128, h=96):
    """Lobby PC 'Faithful OS' login screen (locked after 1 failed attempt)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    # Deep solemn slate-violet desktop backdrop
    arr[:, :, 0] = 0.10
    arr[:, :, 1] = 0.12
    arr[:, :, 2] = 0.22
    # Subtle scanlines
    arr[::2, :, :3] *= 0.86
    # Modal window
    arr[14:82, 14:114, :3] = (0.74, 0.73, 0.70)
    arr[14:26, 14:114, :3] = (0.24, 0.18, 0.38)
    draw_pixel_text(arr, "FAITHFUL OS", 20, 17, (0.95, 0.93, 0.98), scale=1)
    # Login & Password fields
    draw_pixel_text(arr, "LOGIN:", 20, 34, (0.12, 0.12, 0.15), scale=1)
    arr[32:43, 58:106, :3] = (0.95, 0.95, 0.92)
    draw_pixel_text(arr, "PASS:", 20, 50, (0.12, 0.12, 0.15), scale=1)
    arr[48:59, 58:106, :3] = (0.95, 0.95, 0.92)
    # Submit button
    arr[66:77, 46:84, :3] = (0.30, 0.24, 0.44)
    draw_pixel_text(arr, "ENTER", 50, 68, (0.95, 0.94, 0.98), scale=1)
    return np.clip(arr, 0.0, 1.0)


def tex_faithful_os_praying(w=128, h=96):
    """Floor 74 Dr. Borisizki PC 'Faithful OS' desktop: large praying hands + year folders."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    # Warm parchment-violet Holy Union desktop sky
    yy, xx = np.mgrid[0:h, 0:w]
    grad = yy / float(h)
    arr[:, :, 0] = 0.18 + 0.14 * (1.0 - grad)
    arr[:, :, 1] = 0.16 + 0.12 * (1.0 - grad)
    arr[:, :, 2] = 0.28 + 0.16 * (1.0 - grad)
    # Large centered stylized Praying Hands silhouette
    cx, cy = 72, 42
    # Halo glow behind hands
    r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    halo = np.exp(-(r ** 2) / 480.0) * 0.35
    arr[:, :, 0] += halo
    arr[:, :, 1] += halo * 0.85
    arr[:, :, 2] += halo * 0.55
    # Left & right angled hands meeting at steeple peak (x=cx, y=16..58)
    for y in range(18, 60):
        t = (y - 18) / 42.0
        half_w = int(2 + t * 14) if y < 48 else int(16 - (y - 48) * 0.5)
        arr[y, cx - half_w:cx + half_w, :3] = (0.86, 0.78, 0.64)
        # Center seam between palms
        arr[y, cx:cx + 1, :3] = (0.36, 0.28, 0.22)
    # Label under praying hands
    draw_pixel_text(arr, "FAITHFUL OS", 40, 66, (0.96, 0.92, 0.80), scale=1)
    # Left column of yellow year folders (1950..1953)
    for idx, yr in enumerate(["50", "51", "52", "53"]):
        fy = 10 + idx * 19
        arr[fy:fy + 10, 8:22, :3] = (0.86, 0.72, 0.28)
        arr[fy - 2:fy, 8:15, :3] = (0.86, 0.72, 0.28)
        draw_pixel_text(arr, yr, 9, fy + 11, (0.94, 0.94, 0.96), scale=1)
    # Bottom taskbar
    arr[h - 10:h, :, :3] = (0.20, 0.18, 0.26)
    arr[h - 9:h - 1, 2:24, :3] = (0.48, 0.34, 0.58)
    return np.clip(arr, 0.0, 1.0)


def tex_touch_keyboard(w=64, h=32):
    """Remarkably slim flat touch-sensitive keyboard slab (flush glowing grid, no raised keys)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    arr[:, :, :3] = (0.16, 0.17, 0.20)
    # Capacitive touch key outlines
    for r in range(4):
        y0 = 4 + r * 6
        for c in range(11):
            x0 = 4 + c * 5
            arr[y0:y0 + 4, x0:x0 + 4, :3] = (0.26, 0.28, 0.34)
            arr[y0 + 1:y0 + 3, x0 + 1:x0 + 3, :3] = (0.44, 0.48, 0.56)
    # Space touch strip
    arr[27:30, 16:48, :3] = (0.36, 0.40, 0.48)
    return np.clip(arr, 0.0, 1.0)


def tex_borisizki_door(w=128, h=128):
    """Clinical door sketched with 'DR. BORISIZKI / BLESSED PURIFICATIONIST' and a crucifix."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, 740, 4)
    for c, bc in enumerate((0.80, 0.81, 0.79)):
        arr[:, :, c] = bc * (0.90 + 0.16 * n)
    # Door recessed panel border
    arr[8:120, 10:118, :3] *= 0.96
    arr[8:10, 10:118, :3] *= 0.72
    arr[118:120, 10:118, :3] *= 0.72
    arr[8:120, 10:12, :3] *= 0.72
    arr[8:120, 116:118, :3] *= 0.72
    # Frosted upper glass plate
    arr[16:64, 22:106, :3] = (0.74, 0.78, 0.80)
    # Sketched Crucifix
    arr[22:48, 62:66, :3] = (0.16, 0.14, 0.15)
    arr[28:32, 52:76, :3] = (0.16, 0.14, 0.15)
    # Sketched title
    draw_pixel_text(arr, "DR. BORISIZKI", 24, 52, (0.14, 0.13, 0.16), scale=1)
    draw_pixel_text(arr, "BLESSED", 42, 72, (0.16, 0.15, 0.18), scale=1)
    draw_pixel_text(arr, "PURIFICATIONIST", 18, 82, (0.16, 0.15, 0.18), scale=1)
    return np.clip(arr, 0.0, 1.0)


def tex_lords_tears_binder(w=64, h=64):
    """Cream-and-crimson ledger binder labeled 'THE LORD'S TEARS'."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, 745, 3)
    for c, bc in enumerate((0.52, 0.14, 0.16)):
        arr[:, :, c] = bc * (0.85 + 0.25 * n)
    # Pale paper cover label
    arr[14:46, 8:56, :3] = (0.86, 0.82, 0.72)
    draw_pixel_text(arr, "THE", 22, 18, (0.14, 0.10, 0.10), scale=1)
    draw_pixel_text(arr, "LORD'S", 14, 27, (0.14, 0.10, 0.10), scale=1)
    draw_pixel_text(arr, "TEARS", 16, 36, (0.48, 0.10, 0.10), scale=1)
    return np.clip(arr, 0.0, 1.0)


def tex_medical_chart(w=64, h=64, header="MCZIRKA", seed=750):
    """Patient medical chart attached to containment capsule front."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 3)
    for c, bc in enumerate((0.88, 0.86, 0.80)):
        arr[:, :, c] = bc * (0.90 + 0.14 * n)
    # Header bar
    arr[4:13, 4:60, :3] = (0.24, 0.20, 0.30)
    draw_pixel_text(arr, header[:8], 6, 5, (0.95, 0.94, 0.92), scale=1)
    # Vitals waveform strip
    arr[16:26, 6:58, :3] = (0.12, 0.16, 0.14)
    for x in range(8, 56):
        vy = 21 + int(math.sin(x * 0.55 + seed) * 2.5)
        arr[vy:vy + 1, x:x + 1, :3] = (0.36, 0.92, 0.52)
    # Awkward typed symptom lines
    for y in range(30, 58, 5):
        ln = 34 + ((y * 13 + seed) % 18)
        arr[y:y + 2, 7:min(58, ln), :3] = (0.22, 0.22, 0.24)
    return np.clip(arr, 0.0, 1.0)


def tex_elev_keypad(w=64, h=128):
    """Touch-sense elevator keypad showing floors up to 114 (missing 13 and 113)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    arr[:, :, :3] = (0.16, 0.17, 0.20)
    # Top display readout
    arr[6:22, 8:56, :3] = (0.06, 0.05, 0.09)
    draw_pixel_text(arr, "114", 18, 9, (0.86, 0.62, 1.0), scale=1)
    # Touch-sense floor grid buttons
    for r in range(10):
        for c in range(4):
            x0 = 10 + c * 12
            y0 = 28 + r * 9
            arr[y0:y0 + 6, x0:x0 + 8, :3] = (0.32, 0.34, 0.40)
            arr[y0 + 1:y0 + 5, x0 + 1:x0 + 7, :3] = (0.48, 0.50, 0.58)
    # Highlight 74 button in eerie violet-amber glow
    arr[55:61, 22:30, :3] = (0.98, 0.72, 0.28)
    return np.clip(arr, 0.0, 1.0)


def tex_dusty_fabric(w=64, h=64, base=(0.30, 0.26, 0.32), dust=(0.64, 0.63, 0.66), seed=760):
    """Dust-coated mid-century lounge upholstery (Floor 114 couches)."""
    arr = tex_fabric(w, h, base=base, fold_strength=0.18, seam=False, seed=seed)
    n = _hash_noise(w, h, seed + 3, 4) * 0.65 + _hash_noise(w, h, seed + 4, 2) * 0.35
    d = np.clip((n - 0.35) * 1.35, 0.0, 0.68)
    for c in range(3):
        arr[:, :, c] = arr[:, :, c] * (1.0 - d) + dust[c] * d
    return np.clip(arr, 0.0, 1.0)


def tex_white_clinical_tile(w=128, h=128, seed=765):
    """Uncannily pristine, dust-free white hallway & clinic tile (Floor 74)."""
    arr = tex_floor_tiles(
        w, h,
        c1=(0.86, 0.87, 0.86),
        c2=(0.82, 0.84, 0.83),
        tiles=8,
        grout=(0.62, 0.64, 0.65),
        scuff=0.05,
        seed=seed,
    )
    return np.clip(arr, 0.0, 1.0)


def tex_car_lacquer(w=64, h=64, base=(0.56, 0.62, 0.70), grime=0.04, seed=721):
    """Smooth 1950s metallic automotive coachwork lacquer with subtle dust/oxidation (zero plaid streaks!)."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 5)
    n2 = _hash_noise(w, h, seed + 1, 2)
    mottle = (n1 * 0.65 + n2 * 0.35 - 0.5) * (0.06 + grime * 0.28)
    dust = np.clip((n1 - 0.45) * grime * 1.4, 0.0, 0.45)
    for c in range(3):
        arr[:, :, c] = base[c] * (1.0 + mottle) * (1.0 - dust) + (0.28, 0.25, 0.22)[c] * dust
    return np.clip(arr, 0.02, 1.0)


def tex_satin_chrome(w=32, h=32, seed=724):
    """Clean brushed satin automotive chrome trim without noisy dark stripes."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, seed, 4)
    val = 0.76 + (n - 0.5) * 0.12
    arr[:, :, 0] = val * 0.96
    arr[:, :, 1] = val * 0.98
    arr[:, :, 2] = val * 1.02
    return np.clip(arr, 0.05, 1.0)


def tex_car_grille(w=64, h=32):
    """Recessed horizontal slatted 1950s jet-age chrome radiator grille."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    arr[:, :, :3] = (0.06, 0.065, 0.08)
    for y in range(4, h - 3, 6):
        arr[y:y + 2, 2:w - 2, :3] = (0.76, 0.78, 0.82)
        arr[y + 2:y + 3, 2:w - 2, :3] = (0.36, 0.38, 0.42)
    # Center vertical chrome rib
    arr[2:h - 2, w // 2 - 2:w // 2 + 2, :3] = (0.80, 0.82, 0.86)
    return np.clip(arr, 0.0, 1.0)


def tex_xray_panel(w=128, h=64):
    """Cold backlit medical X-ray lightbox showing 3 unsettling half-torso dissolving ribcages."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    # Cool fluorescent lightbox cyan-white frame
    arr[:, :, :3] = (0.68, 0.84, 0.88)
    for fi in range(3):
        x0 = 6 + fi * 40
        x1 = x0 + 34
        # Dark blue-black radiograph film rectangle
        arr[6:58, x0:x1, :3] = (0.04, 0.08, 0.11)
        cx = (x0 + x1) // 2
        # Spine column stopping abruptly halfway down (foreshadowing half-torso Unclean!)
        arr[12:38, cx - 1:cx + 2, :3] = (0.76, 0.90, 0.94)
        # Ribcage arcs (dissolving raggedly on film 2 & 3!)
        for r in range(5):
            ry = 16 + r * 4
            rw = 9 - abs(r - 2) * 1
            if fi == 2 and r >= 3:
                rw = max(2, rw - 5)
            arr[ry:ry + 2, cx - rw:cx + rw, :3] = (0.58, 0.78, 0.84)
        # Faint hollow featureless skull oval on top
        for dy in range(-4, 5):
            for dx in range(-3, 4):
                if dx * dx * 1.4 + dy * dy <= 16:
                    arr[10 + dy, cx + dx, :3] = (0.62, 0.82, 0.86)
        # Lower void smear where pelvis/legs should be (missing!)
        arr[39:54, x0 + 5:x1 - 5, :3] = (0.09, 0.06, 0.05)
    return np.clip(arr, 0.0, 1.0)


def tex_anatomy_poster(w=64, h=96):
    """1953 'BLESSED PURIFICATION' clinical anatomy chart on Exam Room 02 wall."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n = _hash_noise(w, h, 754, 4)
    for c, bc in enumerate((0.84, 0.81, 0.74)):
        arr[:, :, c] = bc * (0.90 + 0.14 * n)
    arr[4:14, 4:60, :3] = (0.20, 0.18, 0.24)
    draw_pixel_text(arr, "STAGE II", 8, 6, (0.94, 0.90, 0.78), scale=1)
    # Stylized human torso diagram (crossed out / darkened below waist!)
    arr[20:30, 27:37, :3] = (0.34, 0.28, 0.26)  # head
    arr[31:56, 22:42, :3] = (0.44, 0.30, 0.22)  # upper torso
    arr[33:54, 16:21, :3] = (0.40, 0.28, 0.22)  # left arm
    arr[33:54, 43:48, :3] = (0.40, 0.28, 0.22)  # right arm
    # Red/amber cross-out band across waist & blank lower half
    arr[55:59, 14:50, :3] = (0.58, 0.14, 0.10)
    arr[62:86, 22:42, :3] = (0.72, 0.69, 0.64)
    draw_pixel_text(arr, "CLEANSED", 8, 86, (0.26, 0.14, 0.12), scale=1)
    return np.clip(arr, 0.0, 1.0)


def tex_unclean_skin(w=128, h=128, seed=770):
    """Mottled pale-gray / corpse-ochre featureless Unclean flesh."""
    arr = np.ones((h, w, 4), dtype=np.float32)
    n1 = _hash_noise(w, h, seed, 8)
    n2 = _hash_noise(w, h, seed + 1, 3)
    n3 = _hash_noise(w, h, seed + 2, 1)
    comb = 0.50 * n1 + 0.32 * n2 + 0.18 * n3
    base = (0.48, 0.45, 0.44)
    bruise = (0.28, 0.22, 0.20)
    for c in range(3):
        arr[:, :, c] = bruise[c] * (1.0 - comb) + base[c] * comb
    return np.clip(arr, 0.0, 1.0)


# ---------------------------------------------------------------------------
# Material Palette Builder
# ---------------------------------------------------------------------------

def build_violet_materials():
    m = {}

    # Urban street & skyline
    m["asphalt"] = make_ps1_material("V_Asphalt", tex_asphalt_street(seed=701), roughness=0.92)
    m["sidewalk"] = make_ps1_material("V_Sidewalk", tex_concrete(128, 128, base=(0.34, 0.33, 0.36), blocks=True, grime=0.35, seed=702), roughness=0.88)
    m["lane_paint"] = make_ps1_material("V_LanePaint", np.full((16, 16, 4), (0.62, 0.56, 0.34, 1.0), dtype=np.float32), roughness=0.88)
    m["expressway_conc"] = make_ps1_material("V_ExpresswayConc", tex_concrete(128, 128, base=(0.28, 0.27, 0.30), blocks=False, grime=0.45, seed=703), roughness=0.90)
    m["tower_a"] = make_ps1_material("V_TowerA", tex_skyscraper_facade(stone=(0.26, 0.25, 0.29), glass=(0.10, 0.10, 0.16), seed=710), roughness=0.72)
    m["tower_b"] = make_ps1_material("V_TowerB", tex_skyscraper_facade(stone=(0.21, 0.22, 0.24), glass=(0.13, 0.12, 0.18), seed=711), roughness=0.74)
    m["tower_c"] = make_ps1_material("V_TowerC", tex_skyscraper_facade(stone=(0.30, 0.28, 0.30), glass=(0.09, 0.11, 0.15), seed=712), roughness=0.70)
    m["xea_stone"] = make_ps1_material("V_XeaStone", tex_concrete(128, 128, base=(0.38, 0.36, 0.38), blocks=True, grime=0.22, seed=713), roughness=0.78)
    m["dark_metal"] = make_ps1_material("V_DarkMetal", tex_metal(64, 64, base=(0.14, 0.14, 0.16), rust=(0.24, 0.14, 0.10), rust_amt=0.18, rivets=False, seed=714), roughness=0.52, metallic=0.55)
    m["steel_brushed"] = make_ps1_material("V_SteelBrushed", tex_metal(64, 64, base=(0.46, 0.47, 0.50), rust=(0.28, 0.24, 0.22), rust_amt=0.08, rivets=False, seed=715), roughness=0.38, metallic=0.68)
    m["steel_rust"] = make_ps1_material("V_SteelRust", tex_rust_steel(seed=716), roughness=0.65, metallic=0.45)
    m["brass"] = make_ps1_material("V_Brass", tex_brass(seed=717), roughness=0.42, metallic=0.68)

    # Streamlined 1950s Jet-Age futuristic cars (clean metallic lacquer & period oxidized dirty paint!)
    m["car_dirty_body"] = make_ps1_material("V_CarDirtyBody", tex_car_lacquer(base=(0.24, 0.30, 0.32), grime=0.52, seed=721), roughness=0.46, metallic=0.36)
    m["car_dirty_burg"] = make_ps1_material("V_CarDirtyBurg", tex_car_lacquer(base=(0.30, 0.17, 0.21), grime=0.48, seed=726), roughness=0.48, metallic=0.34)
    m["car_dirty_sage"] = make_ps1_material("V_CarDirtySage", tex_car_lacquer(base=(0.27, 0.30, 0.26), grime=0.55, seed=727), roughness=0.50, metallic=0.32)
    m["car_clean_body"] = make_ps1_material("V_CarCleanBody", tex_car_lacquer(base=(0.56, 0.64, 0.74), grime=0.02, seed=722), roughness=0.18, metallic=0.66)
    m["car_chrome"] = make_ps1_material("V_CarChrome", tex_satin_chrome(seed=724), roughness=0.16, metallic=0.88, use_vcol=False)
    m["car_grille"] = make_ps1_material("V_CarGrille", tex_car_grille(), roughness=0.30, metallic=0.72, use_vcol=False)
    m["car_tire"] = make_ps1_material("V_CarTire", np.full((16, 16, 4), (0.07, 0.07, 0.08, 1.0), dtype=np.float32), roughness=0.88)
    m["car_whitewall"] = make_ps1_material("V_CarWhitewall", np.full((16, 16, 4), (0.76, 0.75, 0.72, 1.0), dtype=np.float32), roughness=0.62)
    m["car_headlight"] = make_ps1_material("V_CarHeadlight", np.full((16, 16, 4), (0.82, 0.84, 0.88, 1.0), dtype=np.float32), roughness=0.12, metallic=0.25, emission_strength=0.12, use_vcol=False)
    m["car_taillight"] = make_ps1_material("V_CarTaillight", np.full((16, 16, 4), (0.52, 0.08, 0.10, 1.0), dtype=np.float32), roughness=0.18, metallic=0.15, use_vcol=False)
    m["car_clean_trim"] = make_ps1_material("V_CarCleanTrim", tex_car_lacquer(base=(0.14, 0.15, 0.19), grime=0.02, seed=728), roughness=0.42, metallic=0.22)
    m["car_dash_fascia"] = make_ps1_material("V_CarDashFascia", tex_satin_chrome(seed=729) * np.array([0.62, 0.64, 0.68, 1.0], dtype=np.float32), roughness=0.26, metallic=0.72, use_vcol=False)
    m["car_clean_seat"] = make_ps1_material("V_CarCleanSeat", tex_fabric(64, 64, base=(0.24, 0.22, 0.28), fold_strength=0.14, seam=False, seed=723), roughness=0.66)
    m["car_dirty_glass"] = make_ps1_material("V_CarDirtyGlass", tex_dirty_car_window(seed=725), roughness=0.26)
    m["car_clean_glass"] = make_ps1_material("V_CarCleanGlass", np.full((16, 16, 4), (0.34, 0.42, 0.52, 0.26), dtype=np.float32), roughness=0.08, alpha_blend=True, use_vcol=False)
    m["blank_screen"] = make_ps1_material("V_BlankScreen", np.full((16, 16, 4), (0.025, 0.032, 0.045, 1.0), dtype=np.float32), roughness=0.08, metallic=0.22, use_vcol=False)

    # Strange brown organic matter & translucent amber Lord's Tears
    m["brown_matter"] = make_ps1_material("V_BrownMatter", tex_brown_matter(seed=720), roughness=0.20, metallic=0.05)
    m["amber_tears"] = make_ps1_material("V_AmberTears", np.full((16, 16, 4), (0.64, 0.38, 0.10, 0.46), dtype=np.float32), roughness=0.15, alpha_blend=True, use_vcol=False, emission_strength=0.22)
    m["capsule_glass"] = make_ps1_material("V_CapsuleGlass", np.full((16, 16, 4), (0.72, 0.80, 0.78, 0.24), dtype=np.float32), roughness=0.10, alpha_blend=True, use_vcol=False)

    # X.E.A. Lobby & Floor 114
    m["xea_etched_glass"] = make_ps1_material("V_XeaEtchedGlass", tex_xea_etched_glass(), roughness=0.18, alpha_blend=True, use_vcol=False)
    m["lobby_floor"] = make_ps1_material("V_LobbyFloor", tex_aged_floor_stains(128, 128, c1=(0.24, 0.24, 0.27), c2=(0.18, 0.18, 0.21), grout=(0.09, 0.09, 0.11), tiles=8, seed=731), roughness=0.45)
    m["lobby_wall"] = make_ps1_material("V_LobbyWall", tex_concrete(128, 128, base=(0.44, 0.42, 0.42), blocks=False, grime=0.22, seed=732), roughness=0.78)
    m["walnut"] = make_ps1_material("V_Walnut", tex_wood_paneling(128, 128, base=(0.24, 0.14, 0.09), seed=733), roughness=0.62)
    m["dusty_couch"] = make_ps1_material("V_DustyCouch", tex_dusty_fabric(base=(0.28, 0.25, 0.31), seed=760), roughness=0.92)
    m["dusty_carpet"] = make_ps1_material("V_DustyCarpet", tex_dusty_fabric(base=(0.20, 0.19, 0.23), dust=(0.48, 0.47, 0.50), seed=761), roughness=0.95)
    m["lcd_dead"] = make_ps1_material("V_LcdDead", np.full((16, 16, 4), (0.03, 0.03, 0.04, 1.0), dtype=np.float32), roughness=0.16, metallic=0.12)

    # Faithful OS PCs, keyboards & keypads
    fos_login_arr = tex_faithful_os_login()
    m["fos_login"] = make_ps1_material("V_FosLogin", fos_login_arr, roughness=0.22, emission_strength=1.15, emission_arr=fos_login_arr, use_vcol=False)
    fos_pray_arr = tex_faithful_os_praying()
    m["fos_praying"] = make_ps1_material("V_FosPraying", fos_pray_arr, roughness=0.22, emission_strength=1.25, emission_arr=fos_pray_arr, use_vcol=False)
    m["touch_kbd"] = make_ps1_material("V_TouchKbd", tex_touch_keyboard(), roughness=0.28, emission_strength=0.18, use_vcol=False)
    m["elev_keypad"] = make_ps1_material("V_ElevKeypad", tex_elev_keypad(), roughness=0.30, emission_strength=0.45, use_vcol=False)
    m["btn_74_glow"] = make_ps1_material("V_Btn74Glow", np.full((16, 16, 4), (1.0, 0.70, 0.24, 1.0), dtype=np.float32), roughness=0.25, emission_strength=2.2, use_vcol=False)

    # Floor 74 — Dr. Borisizki Clinic & Purification Chamber
    m["clinic_floor"] = make_ps1_material("V_ClinicFloor", tex_floor_tiles(128, 128, c1=(0.56, 0.58, 0.54), c2=(0.48, 0.51, 0.48), tiles=8, grout=(0.30, 0.32, 0.30), scuff=0.18, seed=741), roughness=0.60)
    m["clinic_wall"] = make_ps1_material("V_ClinicWall", tex_concrete(128, 128, base=(0.64, 0.66, 0.62), blocks=False, grime=0.12, seed=742), roughness=0.75)
    m["white_hall"] = make_ps1_material("V_WhiteHall", tex_white_clinical_tile(seed=765), roughness=0.42)
    m["white_wall"] = make_ps1_material("V_WhiteWall", np.full((32, 32, 4), (0.90, 0.91, 0.90, 1.0), dtype=np.float32), roughness=0.52)
    m["borisizki_door"] = make_ps1_material("V_BorisizkiDoor", tex_borisizki_door(), roughness=0.58, use_vcol=False)
    m["binder_tears"] = make_ps1_material("V_BinderTears", tex_lords_tears_binder(), roughness=0.68, use_vcol=False)
    m["paper"] = make_ps1_material("V_Paper", tex_concrete(64, 64, base=(0.86, 0.84, 0.78), blocks=False, grime=0.08, seed=748), roughness=0.88)
    m["chart_mczirka"] = make_ps1_material("V_ChartMcZirka", tex_medical_chart(header="MCZIRKA", seed=751), roughness=0.65, use_vcol=False)
    m["chart_farafan"] = make_ps1_material("V_ChartFarafan", tex_medical_chart(header="FARAFAN", seed=752), roughness=0.65, use_vcol=False)
    m["chart_generic"] = make_ps1_material("V_ChartGeneric", tex_medical_chart(header="PATIENT", seed=753), roughness=0.65, use_vcol=False)
    m["chamber_floor"] = make_ps1_material("V_ChamberFloor", tex_aged_floor_stains(128, 128, c1=(0.34, 0.36, 0.34), c2=(0.28, 0.30, 0.28), grout=(0.14, 0.15, 0.14), tiles=8, seed=755), roughness=0.55)
    m["chamber_wall"] = make_ps1_material("V_ChamberWall", tex_peeling_bunker_wall(upper=(0.38, 0.40, 0.38), dado=(0.26, 0.32, 0.28), seed=756), roughness=0.78)
    m["exam_vinyl"] = make_ps1_material("V_ExamVinyl", tex_fabric(64, 64, base=(0.24, 0.34, 0.32), fold_strength=0.14, seam=False, seed=757), roughness=0.48)
    m["patient_skin"] = make_ps1_material("V_PatientSkin", tex_unclean_skin(seed=758) * np.array([1.15, 1.08, 1.04, 1.0], dtype=np.float32), roughness=0.68)
    xray_arr = tex_xray_panel()
    m["xray_panel"] = make_ps1_material("V_XrayPanel", xray_arr, roughness=0.22, emission_strength=1.35, emission_arr=xray_arr, use_vcol=False)
    m["anatomy_poster"] = make_ps1_material("V_AnatomyPoster", tex_anatomy_poster(), roughness=0.72, use_vcol=False)
    m["curtain_cloth"] = make_ps1_material("V_CurtainCloth", tex_fabric(64, 64, base=(0.68, 0.72, 0.70), fold_strength=0.24, seam=True, seed=768), roughness=0.86)
    m["elev_marquee"] = make_ps1_material("V_ElevMarquee", np.full((16, 16, 4), (0.92, 0.78, 0.46, 1.0), dtype=np.float32), roughness=0.24, emission_strength=1.4, use_vcol=False)
    m["elev_trim"] = make_ps1_material("V_ElevTrim", np.full((16, 16, 4), (0.12, 0.12, 0.14, 1.0), dtype=np.float32), roughness=0.42, metallic=0.62)

    # Lighting / emissives / C4 / Receiver
    m["fluor_on"] = make_ps1_material("V_FluorOn", np.full((16, 16, 4), (0.94, 0.97, 0.95, 1.0), dtype=np.float32), roughness=0.30, emission_strength=2.4, use_vcol=False)
    m["fluor_dead"] = make_ps1_material("V_FluorDead", np.full((16, 16, 4), (0.28, 0.29, 0.30, 1.0), dtype=np.float32), roughness=0.65)
    m["red_led"] = make_ps1_material("V_RedLED", np.full((16, 16, 4), (0.98, 0.18, 0.14, 1.0), dtype=np.float32), roughness=0.25, emission_strength=3.0, use_vcol=False)
    m["c4_clay"] = make_ps1_material("V_C4Clay", tex_concrete(32, 32, base=(0.62, 0.60, 0.50), blocks=False, grime=0.15, seed=759), roughness=0.82)
    m["receiver_olive"] = make_ps1_material("V_ReceiverOlive", tex_metal(64, 64, base=(0.24, 0.28, 0.22), rust=(0.32, 0.20, 0.12), rust_amt=0.14, rivets=True, seed=762), roughness=0.62, metallic=0.35)

    # 1974 Foundation Armed Escort Agent (04a-art-direction-spec.md compliant!)
    m["escort_jacket"] = make_ps1_material("V_EscortJacket", tex_fabric(64, 64, base=(0.22, 0.24, 0.24), fold_strength=0.22, seam=True, seed=780), roughness=0.90)
    m["escort_pants"] = make_ps1_material("V_EscortPants", tex_fabric(64, 64, base=(0.16, 0.17, 0.16), fold_strength=0.18, seam=True, seed=781), roughness=0.92)
    m["escort_helmet"] = make_ps1_material("V_EscortHelmet", tex_metal(64, 64, base=(0.18, 0.20, 0.18), rust=(0.26, 0.18, 0.12), rust_amt=0.16, rivets=False, seed=782), roughness=0.58, metallic=0.38)
    m["mask_rubber"] = make_ps1_material("V_MaskRubber", tex_fabric(64, 64, base=(0.30, 0.31, 0.24), fold_strength=0.08, seam=False, seed=783), roughness=0.82)
    m["mask_dark"] = make_ps1_material("V_MaskDark", np.full((16, 16, 4), (0.11, 0.11, 0.11, 1.0), dtype=np.float32), roughness=0.72)
    m["goggle_lens"] = make_ps1_material("V_GoggleLens", np.full((16, 16, 4), (0.16, 0.28, 0.30, 1.0), dtype=np.float32), roughness=0.14, metallic=0.25)
    m["leather"] = make_ps1_material("V_Leather", tex_fabric(64, 64, base=(0.22, 0.14, 0.09), fold_strength=0.14, seam=False, seed=784), roughness=0.72)
    m["rifle_wood"] = make_ps1_material("V_RifleWood", tex_wood_paneling(64, 64, base=(0.28, 0.15, 0.08), seed=785), roughness=0.66)

    # Colossal Expressway Unclean & Achromatic Watcher
    m["unclean_skin"] = make_ps1_material("V_UncleanSkin", tex_unclean_skin(seed=770), roughness=0.76)
    m["watcher_void"] = make_ps1_material("V_WatcherVoid", np.full((16, 16, 4), (0.04, 0.04, 0.05, 1.0), dtype=np.float32), roughness=0.92, use_vcol=False)

    return m


# ---------------------------------------------------------------------------
# Reusable Hero Prop Builders
# ---------------------------------------------------------------------------

def _car_section_ring(y, half_w, z_bot, z_mid, z_top, crown=0.06, tuck=0.07):
    """Build a crisp 10-vertex automotive body cross-section (flat underbelly, flared fenders, sculpted deck)."""
    return [
        Vector((-half_w + tuck, y, z_bot)),
        Vector((-half_w, y, z_bot + (z_mid - z_bot) * 0.42)),
        Vector((-half_w * 1.02, y, z_mid)),
        Vector((-half_w * 0.88, y, z_top)),
        Vector((-half_w * 0.36, y, z_top + crown)),
        Vector((half_w * 0.36, y, z_top + crown)),
        Vector((half_w * 0.88, y, z_top)),
        Vector((half_w * 1.02, y, z_mid)),
        Vector((half_w, y, z_bot + (z_mid - z_bot) * 0.42)),
        Vector((half_w - tuck, y, z_bot)),
    ]


def build_streamlined_car(prefix, loc, rot_z, mats, col, clean=False, open_door=False, body_mat_key=None):
    """
    Build a sleek 1955 Jet-Age retro-futuristic concept sedan/coupe of unknown make or model:
    - True automotive silhouette: long sculpted hood w/ speed ridge, flared pontoon fenders,
      real wheel wells with whitewall tires & conical chrome turbine hubcaps, wraparound chrome
      bumpers w/ Dagmar bullet guards, recessed slatted grille, hooded twin jet-nacelle headlamps,
      swept canted tailfins w/ ruby bullet lenses, and slender chrome-framed wraparound greenhouse.
    - Dirty cars: oxidized mid-century lacquer + grime-caked windows packed solid from the inside
      with glistening amber-brown organic matter + floor seepage + wipeable driver glass panel.
    - Clean 4th car: spotless metallic silver-blue coachwork, hinged driver door (f'{prefix}_DoorL'),
      sculpted twin bucket seats, carpeted cabin, and canon blank futuristic dashboard (zero steering
      wheel or ignition, sweeping aluminum fascia w/ 4 recessed beveled dark-glass GPS displays).
    """
    cx, cy, cz = loc
    cr, sr = math.cos(rot_z), math.sin(rot_z)

    def to_world(lx, ly, lz):
        return (cx + lx * cr - ly * sr, cy + lx * sr + ly * cr, cz + lz)

    if body_mat_key and body_mat_key in mats:
        body_mat = mats[body_mat_key]
    else:
        body_mat = mats["car_clean_body"] if clean else mats["car_dirty_body"]
    glass_mat = mats["car_clean_glass"] if clean else mats["car_dirty_glass"]
    chrome = mats["car_chrome"]

    # --- 1. WHEELS: Recessed black rubber tires + crisp whitewall rings + chrome jet-turbine hubcaps ---
    for wx in (-0.84, 0.84):
        for wy in (-1.38, 1.38):
            add_cyl(f"{prefix}_Tire_{wx:.1f}_{wy:.1f}", 0.35, 0.35, 0.24, segs=14,
                    loc=to_world(wx, wy, 0.35), rot=(0, math.pi * 0.5, rot_z),
                    mat=mats["car_tire"], col=col, smooth=True)
            ww_x = wx + (0.115 if wx > 0 else -0.115)
            add_cyl(f"{prefix}_Whitewall_{wx:.1f}_{wy:.1f}", 0.25, 0.25, 0.03, segs=14,
                    loc=to_world(ww_x, wy, 0.35), rot=(0, math.pi * 0.5, rot_z),
                    mat=mats["car_whitewall"], col=col, smooth=True)
            hub_x = wx + (0.135 if wx > 0 else -0.135)
            add_cyl(f"{prefix}_Hub_{wx:.1f}_{wy:.1f}", 0.16, 0.05, 0.06, segs=12,
                    loc=to_world(hub_x, wy, 0.35), rot=(0, (math.pi * 0.5 if wx > 0 else -math.pi * 0.5), rot_z),
                    mat=chrome, col=col, smooth=True)
            # Dark wheel well housing behind tire so there's zero see-through under fender!
            add_box(f"{prefix}_WheelWell_{wx:.1f}_{wy:.1f}", (0.34, 0.82, 0.52),
                    loc=to_world(wx * 0.82, wy, 0.44), rot=(0, 0, rot_z),
                    mat=mats["car_tire"], col=col)

    # --- 2. FRONT & REAR WRAPAROUND CHROME BUMPERS, GRILLE, HOODED HEADLAMPS & CANTED TAILFINS ---
    # Front wraparound chrome bumper + twin bullet Dagmar over-riders
    add_box(f"{prefix}_BumperF", (1.84, 0.20, 0.18), loc=to_world(0, 2.38, 0.36), rot=(0, 0, rot_z),
            mat=chrome, col=col, bevel=0.05, smooth=True)
    for sx in (-0.90, 0.90):
        add_box(f"{prefix}_BumperFWrap_{sx:.1f}", (0.14, 0.46, 0.16), loc=to_world(sx, 2.18, 0.36), rot=(0, 0, rot_z),
                mat=chrome, col=col, bevel=0.04, smooth=True)
        add_cyl(f"{prefix}_DagmarF_{sx:.1f}", 0.07, 0.03, 0.18, segs=10,
                loc=to_world(sx * 0.54, 2.48, 0.42), rot=(-math.pi * 0.5, 0, rot_z),
                mat=chrome, col=col, smooth=True)
    # Recessed horizontal slatted chrome grille
    add_box(f"{prefix}_Grille", (1.16, 0.08, 0.24), loc=to_world(0, 2.34, 0.56), rot=(0, 0, rot_z),
            mat=mats["car_grille"], col=col, planar_uv='Y')
    # Hooded jet-age fender headlamp nacelles + glass headlamp lenses
    for sx in (-0.68, 0.68):
        add_cyl(f"{prefix}_HeadPod_{sx:.1f}", 0.16, 0.18, 0.52, segs=12,
                loc=to_world(sx, 2.10, 0.68), rot=(math.pi * 0.5, 0, rot_z),
                mat=body_mat, col=col, smooth=True)
        add_cyl(f"{prefix}_HeadBezel_{sx:.1f}", 0.145, 0.15, 0.08, segs=12,
                loc=to_world(sx, 2.35, 0.68), rot=(math.pi * 0.5, 0, rot_z),
                mat=chrome, col=col, smooth=True)
        add_cyl(f"{prefix}_HeadLens_{sx:.1f}", 0.12, 0.11, 0.05, segs=12,
                loc=to_world(sx, 2.38, 0.68), rot=(math.pi * 0.5, 0, rot_z),
                mat=mats["car_headlight"], col=col, smooth=True)

    # Rear wraparound chrome bumper + twin jet-exhaust cones + sleek tapered 1950s tailfins w/ ruby bullet lenses!
    add_box(f"{prefix}_BumperR", (1.82, 0.20, 0.18), loc=to_world(0, -2.38, 0.36), rot=(0, 0, rot_z),
            mat=chrome, col=col, bevel=0.05, smooth=True)
    for sx in (-0.88, 0.88):
        sgn = -1.0 if sx < 0 else 1.0
        add_box(f"{prefix}_BumperRWrap_{sx:.1f}", (0.14, 0.44, 0.16), loc=to_world(sx, -2.18, 0.36), rot=(0, 0, rot_z),
                mat=chrome, col=col, bevel=0.04, smooth=True)
        # Sleek tapered 1950s jet-age tailfin blade rising cleanly from rear fender deck
        fin_rings = [
            [Vector((sgn * 0.78, -0.96, 0.78)), Vector((sgn * 0.90, -0.96, 0.78)),
             Vector((sgn * 0.88, -0.96, 0.87)), Vector((sgn * 0.80, -0.96, 0.87))],
            [Vector((sgn * 0.79, -1.68, 0.78)), Vector((sgn * 0.93, -1.68, 0.78)),
             Vector((sgn * 0.94, -1.68, 0.98)), Vector((sgn * 0.87, -1.68, 0.98))],
            [Vector((sgn * 0.74, -2.34, 0.74)), Vector((sgn * 0.88, -2.34, 0.74)),
             Vector((sgn * 0.96, -2.34, 1.04)), Vector((sgn * 0.91, -2.34, 1.04))],
        ]
        if sgn < 0:
            fin_rings = [list(reversed(r)) for r in fin_rings]
        add_loft(f"{prefix}_Tailfin_{sx:.1f}", fin_rings, mat=body_mat, col=col,
                 loc=(cx, cy, cz), rot=(0, 0, rot_z), smooth=True, uv_scale=0.35)
        add_box(f"{prefix}_FinChrome_{sx:.1f}", (0.032, 1.38, 0.032),
                loc=to_world(sgn * 0.90, -1.66, 0.97), rot=(-0.12, -sgn * 0.06, rot_z),
                mat=chrome, col=col)
        # Recessed ruby bullet tail-lens & chrome jet-exhaust nacelle
        add_cyl(f"{prefix}_TailBezel_{sx:.1f}", 0.105, 0.115, 0.15, segs=10,
                loc=to_world(sx * 0.88, -2.32, 0.79), rot=(math.pi * 0.5, 0, rot_z),
                mat=chrome, col=col, smooth=True)
        add_cyl(f"{prefix}_TailLens_{sx:.1f}", 0.082, 0.038, 0.10, segs=10,
                loc=to_world(sx * 0.88, -2.41, 0.79), rot=(math.pi * 0.5, 0, rot_z),
                mat=mats["car_taillight"], col=col, smooth=True)
        add_cyl(f"{prefix}_Exhaust_{sx:.1f}", 0.062, 0.052, 0.18, segs=10,
                loc=to_world(sx * 0.44, -2.42, 0.28), rot=(math.pi * 0.5, 0, rot_z),
                mat=chrome, col=col, smooth=True)
    # Full-length swept chrome side spear + rocker trim (split around left door opening on clean car!)
    for sx in (-0.96, 0.96):
        if clean and sx < 0:
            add_box(f"{prefix}_SideSpearF_{sx:.1f}", (0.045, 1.02, 0.052), loc=to_world(sx, 1.40, 0.66), rot=(0, 0, rot_z),
                    mat=chrome, col=col, bevel=0.01)
            add_box(f"{prefix}_SideSpearR_{sx:.1f}", (0.045, 1.04, 0.052), loc=to_world(sx, -1.42, 0.66), rot=(0, 0, rot_z),
                    mat=chrome, col=col, bevel=0.01)
        else:
            add_box(f"{prefix}_SideSpear_{sx:.1f}", (0.045, 3.85, 0.052), loc=to_world(sx, -0.02, 0.66), rot=(0, 0, rot_z),
                    mat=chrome, col=col, bevel=0.01)
        add_box(f"{prefix}_RockerTrim_{sx:.1f}", (0.05, 1.95, 0.07), loc=to_world(sx * 0.94, 0.0, 0.27), rot=(0, 0, rot_z),
                mat=chrome, col=col)

    # Central sculptural jet-age hood ridge spear
    add_box(f"{prefix}_HoodSpear", (0.08, 1.18, 0.05), loc=to_world(0, 1.62, 0.89), rot=(0.08, 0, rot_z),
            mat=chrome, col=col, bevel=0.015)

    if not clean:
        # === 3A. DIRTY STREAMLINED CONCEPT COUPE (True Automotive Coachwork + Packed Brown Matter!) ===
        body_rings = [
            _car_section_ring(-2.36, 0.78, 0.30, 0.58, 0.78, crown=0.04, tuck=0.08),
            _car_section_ring(-1.85, 0.92, 0.26, 0.60, 0.84, crown=0.05, tuck=0.06),
            _car_section_ring(-1.00, 0.94, 0.25, 0.60, 0.86, crown=0.06, tuck=0.05),
            _car_section_ring(0.00, 0.95, 0.25, 0.60, 0.85, crown=0.05, tuck=0.05),
            _car_section_ring(1.05, 0.94, 0.25, 0.60, 0.88, crown=0.07, tuck=0.06),
            _car_section_ring(1.88, 0.90, 0.27, 0.58, 0.82, crown=0.06, tuck=0.07),
            _car_section_ring(2.36, 0.76, 0.32, 0.56, 0.72, crown=0.04, tuck=0.08),
        ]
        add_loft(f"{prefix}_Body", body_rings, mat=body_mat, col=col, loc=(cx, cy, cz), rot=(0, 0, rot_z), smooth=True, uv_scale=0.32)

        # Sleek swept wraparound greenhouse roof & chrome window framing
        add_box(f"{prefix}_RoofCap", (1.42, 1.56, 0.08), loc=to_world(0, -0.18, 1.37), rot=(0, 0, rot_z),
                mat=body_mat, col=col, bevel=0.04, smooth=True)
        add_box(f"{prefix}_RoofTrim", (1.46, 1.60, 0.03), loc=to_world(0, -0.18, 1.33), rot=(0, 0, rot_z),
                mat=chrome, col=col)
        # Slender angled A-pillars & swept fastback C-pillars (leaning INWARD toward roof!)
        for px in (-0.70, 0.70):
            add_box(f"{prefix}_APillar_{px:.1f}", (0.06, 0.08, 0.60), loc=to_world(px, 0.74, 1.11),
                    rot=(0.48, -px * 0.24, rot_z), mat=chrome, col=col)
            add_box(f"{prefix}_BPillar_{px:.1f}", (0.055, 0.075, 0.50), loc=to_world(px, -0.22, 1.12),
                    rot=(0, -px * 0.24, rot_z), mat=chrome, col=col)
            add_box(f"{prefix}_CPillar_{px:.1f}", (0.08, 0.17, 0.58), loc=to_world(px, -1.06, 1.11),
                    rot=(-0.54, -px * 0.24, rot_z), mat=body_mat, col=col)
        # Curved grime-caked panoramic windows packed solid inside with brown organic sludge!
        win_rings = [
            _car_section_ring(-1.18, 0.76, 0.84, 1.00, 1.18, crown=0.03, tuck=0.02),
            _car_section_ring(-0.72, 0.78, 0.85, 1.12, 1.34, crown=0.04, tuck=0.02),
            _car_section_ring(0.45, 0.78, 0.85, 1.12, 1.34, crown=0.04, tuck=0.02),
            _car_section_ring(0.86, 0.76, 0.85, 1.02, 1.16, crown=0.03, tuck=0.02),
        ]
        add_loft(f"{prefix}_CanopyGlass", win_rings, mat=glass_mat, col=col, loc=(cx, cy, cz), rot=(0, 0, rot_z), smooth=True, uv_scale=0.6)
        # Dense glistening brown organic mass visibly bulging inside the cabin (revealed when wiped!)
        add_box(f"{prefix}_BrownMass", (1.40, 1.72, 0.50), loc=to_world(0, -0.14, 1.08), rot=(0, 0, rot_z),
                mat=mats["brown_matter"], col=col, bevel=0.14, smooth=True)
        # Wipeable driver side window panel for hero dirty car (exact node name preserved!)
        add_box(f"{prefix}_WipeGlass", (0.04, 0.90, 0.44), loc=to_world(-0.79, 0.02, 1.10), rot=(0, 0.18, rot_z),
                mat=glass_mat, col=col, planar_uv='X')
        # Foul brown seepage puddle oozing out from beneath the lower door sill!
        add_cyl(f"{prefix}_BrownSeep", 0.76, 0.90, 0.03, segs=14, loc=to_world(-0.74, -0.10, 0.015),
                mat=mats["brown_matter"], col=col, smooth=True)
        return

    # === 3B. IMMACULATE 4TH CAR (Enterable Jet-Age Cabin + Canon Blank 4-Screen GPS Dashboard!) ===
    # Sculpted Front Nose Section (Y = +0.86..+2.36)
    nose_rings = [
        _car_section_ring(0.86, 0.94, 0.25, 0.60, 0.89, crown=0.06, tuck=0.05),
        _car_section_ring(1.45, 0.93, 0.25, 0.60, 0.88, crown=0.06, tuck=0.06),
        _car_section_ring(1.98, 0.89, 0.27, 0.58, 0.82, crown=0.05, tuck=0.07),
        _car_section_ring(2.36, 0.76, 0.32, 0.56, 0.72, crown=0.04, tuck=0.08),
    ]
    add_loft(f"{prefix}_NoseHood", nose_rings, mat=body_mat, col=col, loc=(cx, cy, cz), rot=(0, 0, rot_z), smooth=True, uv_scale=0.32)

    # Sculpted Rear Deck & Fastback Tail Section (Y = -2.36..-0.90)
    tail_rings = [
        _car_section_ring(-2.36, 0.78, 0.30, 0.58, 0.78, crown=0.04, tuck=0.08),
        _car_section_ring(-1.82, 0.92, 0.26, 0.60, 0.84, crown=0.05, tuck=0.06),
        _car_section_ring(-1.30, 0.94, 0.25, 0.60, 0.86, crown=0.06, tuck=0.05),
        _car_section_ring(-0.88, 0.94, 0.25, 0.60, 0.87, crown=0.06, tuck=0.05),
    ]
    add_loft(f"{prefix}_FastbackTail", tail_rings, mat=body_mat, col=col, loc=(cx, cy, cz), rot=(0, 0, rot_z), smooth=True, uv_scale=0.32)

    # Recessed cabin floorpan + side rocker sills
    add_box(f"{prefix}_FloorPan", (1.84, 1.88, 0.14), loc=to_world(0, -0.02, 0.32), rot=(0, 0, rot_z),
            mat=mats["car_clean_trim"], col=col, bevel=0.03)
    for sx in (-0.88, 0.88):
        add_box(f"{prefix}_Sill_{sx:.1f}", (0.14, 1.82, 0.14), loc=to_world(sx, -0.02, 0.38), rot=(0, 0, rot_z),
                mat=body_mat, col=col, bevel=0.03)

    # Sleek panoramic roof + slender chrome pillars + translucent crystal windshield/rear/right glass
    add_box(f"{prefix}_Roof", (1.44, 1.54, 0.08), loc=to_world(0, -0.14, 1.44), rot=(0, 0, rot_z),
            mat=body_mat, col=col, bevel=0.035, smooth=True)
    add_box(f"{prefix}_RoofHeadliner", (1.36, 1.46, 0.03), loc=to_world(0, -0.14, 1.39), rot=(0, 0, rot_z),
            mat=mats["car_clean_seat"], col=col)
    for px in (-0.76, 0.76):
        # Lean tops INWARD cleanly to meet roof rail edges!
        add_box(f"{prefix}_APillar_{px:.1f}", (0.06, 0.075, 0.60), loc=to_world(px, 0.76, 1.15),
                rot=(0.48, -px * 0.26, rot_z), mat=chrome, col=col)
        add_box(f"{prefix}_CPillar_{px:.1f}", (0.075, 0.16, 0.58), loc=to_world(px, -1.00, 1.15),
                rot=(-0.50, -px * 0.26, rot_z), mat=body_mat, col=col)

    # Right closed door (sculpted panel + chrome beltline + interior armrest + right window glass)
    add_box(f"{prefix}_DoorR", (0.12, 1.76, 0.56), loc=to_world(0.90, -0.01, 0.64), rot=(0, 0, rot_z),
            mat=body_mat, col=col, bevel=0.03)
    add_box(f"{prefix}_DoorRTrim", (0.05, 1.66, 0.06), loc=to_world(0.84, -0.01, 0.88), rot=(0, 0, rot_z),
            mat=chrome, col=col)
    add_box(f"{prefix}_WinR", (0.025, 1.48, 0.48), loc=to_world(0.81, -0.06, 1.18), rot=(0, -0.22, rot_z),
            mat=glass_mat, col=col)
    add_box(f"{prefix}_Windshield", (1.46, 0.03, 0.62), loc=to_world(0, 0.82, 1.18), rot=(0.54, 0, rot_z),
            mat=glass_mat, col=col)
    add_box(f"{prefix}_RearGlass", (1.42, 0.03, 0.58), loc=to_world(0, -1.00, 1.18), rot=(-0.50, 0, rot_z),
            mat=glass_mat, col=col)

    # Rear-hinged 1950s Coach ("Suicide") Driver Door (f'{prefix}_DoorL') — positive Z/Y rotation swings OUTWARD!
    # Matches violetTestWorld.ts cleanly: closed = rot_z (-0.26), open = rot_z + 0.91 (+0.65)!
    hinge_w = to_world(-0.90, -0.88, 0.64)
    bm_d = bmesh.new()
    bmesh.ops.create_cube(bm_d, size=1.0)
    bmesh.ops.scale(bm_d, vec=Vector((0.12, 1.74, 0.56)), verts=bm_d.verts)
    bmesh.ops.bevel(bm_d, geom=list(bm_d.edges), offset=0.025, segments=1, affect='EDGES', clamp_overlap=True)
    bmesh.ops.translate(bm_d, verts=bm_d.verts, vec=Vector((0.0, 0.87, 0.0)))
    door_l = create_mesh_obj(f"{prefix}_DoorL", bm_d, body_mat, col, loc=hinge_w, rot=(0, 0, rot_z))
    # Parent chrome handle, chrome side spear, and beltline trim onto closed door first, then open!
    bpy.context.view_layer.update()
    for part_name, sz, lpos, pmat in [
        (f"{prefix}_DoorLHandle", (0.04, 0.18, 0.035), (-0.97, 0.45, 0.78), chrome),
        (f"{prefix}_DoorLSpear", (0.045, 1.72, 0.052), (-0.96, -0.01, 0.66), chrome),
        (f"{prefix}_DoorLTrim", (0.05, 1.66, 0.055), (-0.84, -0.01, 0.88), chrome),
    ]:
        p_obj = add_box(part_name, sz, loc=to_world(*lpos), rot=(0, 0, rot_z), mat=pmat, col=col)
        p_obj.parent = door_l
        p_obj.matrix_parent_inverse = door_l.matrix_world.inverted()
    if open_door:
        door_l.rotation_euler = (0.0, 0.0, rot_z + 0.91)
        bpy.context.view_layer.update()

    # Sculpted Mid-Century Twin Bolster Bucket Seats + Headrests + Center Console Tunnel
    for sx in (-0.42, 0.42):
        add_box(f"{prefix}_SeatBase_{sx:.1f}", (0.58, 0.58, 0.16), loc=to_world(sx, -0.20, 0.50), rot=(0, 0, rot_z),
                mat=mats["car_clean_seat"], col=col, bevel=0.05, smooth=True)
        add_box(f"{prefix}_SeatBack_{sx:.1f}", (0.54, 0.15, 0.62), loc=to_world(sx, -0.46, 0.82), rot=(-0.20, 0, rot_z),
                mat=mats["car_clean_seat"], col=col, bevel=0.05, smooth=True)
        add_box(f"{prefix}_Headrest_{sx:.1f}", (0.28, 0.11, 0.16), loc=to_world(sx, -0.54, 1.18), rot=(-0.15, 0, rot_z),
                mat=mats["car_clean_seat"], col=col, bevel=0.03, smooth=True)
    add_box(f"{prefix}_CenterConsole", (0.26, 1.50, 0.24), loc=to_world(0, 0.08, 0.50), rot=(0, 0, rot_z),
            mat=mats["car_clean_trim"], col=col, bevel=0.04)
    add_box(f"{prefix}_ConsoleTrim", (0.20, 1.42, 0.03), loc=to_world(0, 0.08, 0.625), rot=(0, 0, rot_z),
            mat=chrome, col=col)

    # CANON BLANK FUTURISTIC DASHBOARD: ZERO steering wheel, ZERO ignition, ZERO pedals!
    # Sweeping jet-age cowling + brushed aluminum fascia + 4 recessed beveled dark-glass GPS displays
    add_box(f"{prefix}_Dashboard", (1.66, 0.48, 0.34), loc=to_world(0, 0.72, 0.80), rot=(0, 0, rot_z),
            mat=mats["car_clean_trim"], col=col, bevel=0.06, smooth=True)
    add_box(f"{prefix}_DashCowling", (1.64, 0.38, 0.09), loc=to_world(0, 0.76, 0.98), rot=(0, 0, rot_z),
            mat=body_mat, col=col, bevel=0.035, smooth=True)
    add_box(f"{prefix}_DashFascia", (1.56, 0.05, 0.24), loc=to_world(0, 0.49, 0.83), rot=(-0.16, 0, rot_z),
            mat=mats["car_dash_fascia"], col=col, bevel=0.015)
    add_box(f"{prefix}_DashChromeBar", (1.58, 0.04, 0.025), loc=to_world(0, 0.47, 0.71), rot=(-0.16, 0, rot_z),
            mat=chrome, col=col)
    for gi, gx in enumerate((-0.52, -0.18, 0.18, 0.52)):
        add_box(f"{prefix}_GPSFrame_{gi}", (0.27, 0.05, 0.19), loc=to_world(gx, 0.475, 0.84),
                rot=(-0.16, 0, rot_z), mat=chrome, col=col, bevel=0.014)
        add_box(f"{prefix}_GPS_{gi}", (0.22, 0.035, 0.145), loc=to_world(gx, 0.455, 0.84),
                rot=(-0.16, 0, rot_z), mat=mats["blank_screen"], col=col)


def build_wireless_receiver(loc, mats, col):
    """Escort team's wireless video receiver placed on the street to mark the mirror exit."""
    rx, ry, rz = loc
    # Folding tripod legs
    for i in range(3):
        ang = i * (2.0 * math.pi / 3.0) + 0.3
        add_limb_tube(
            f"V_WirelessReceiver_Leg{i}",
            [
                (Vector((rx + math.cos(ang) * 0.42, ry + math.sin(ang) * 0.42, rz)), 0.020),
                (Vector((rx, ry, rz + 0.92)), 0.018),
            ],
            segs=6, mat=mats["dark_metal"], col=col
        )
    # 1970s olive-steel transceiver box
    add_box("V_WirelessReceiver", (0.34, 0.28, 0.24), loc=(rx, ry, rz + 1.04), mat=mats["receiver_olive"], col=col, bevel=0.015)
    # Front meter face + glowing red carrier beacon LED
    add_box("V_WirelessReceiver_Panel", (0.26, 0.03, 0.16), loc=(rx, ry - 0.14, rz + 1.04), mat=mats["dark_metal"], col=col)
    add_cyl("V_WirelessReceiver_LED", 0.025, 0.025, 0.04, segs=8, loc=(rx + 0.09, ry - 0.155, rz + 1.08),
            rot=(math.pi * 0.5, 0, 0), mat=mats["red_led"], col=col)
    # Parabolic dish + tall whip antenna
    add_cyl("V_WirelessReceiver_Dish", 0.24, 0.05, 0.10, segs=12, loc=(rx, ry + 0.08, rz + 1.32),
            rot=(0.45, 0, 0), mat=mats["steel_brushed"], col=col)
    add_cyl("V_WirelessReceiver_Whip", 0.009, 0.004, 0.95, segs=6, loc=(rx - 0.12, ry, rz + 1.62), mat=mats["brass"], col=col)


def build_brown_splash_cluster(prefix, loc, width, height, normal_axis, mats, col, seed=1):
    """
    Organic bursting hardened brown-matter growth erupting OUT of shattered skyscraper windows
    and streaming downward in gnarled stalactite tendrils & weeping curtains (zero flat brown squares!).
    """
    rng = random.Random(seed)
    x0, y0, z0 = loc
    mat_b = mats["brown_matter"]
    mat_void = mats["watcher_void"]

    # Recessed dark shattered window blowout cavity behind the organic eruption
    if normal_axis == 'Y':
        add_box(f"{prefix}_BreachVoid", (width * 0.88, 0.35, height * 0.24), loc=(x0, y0, z0 + height * 0.04),
                mat=mat_void, col=col)
    else:
        add_box(f"{prefix}_BreachVoid", (0.35, width * 0.88, height * 0.24), loc=(x0, y0, z0 + height * 0.04),
                mat=mat_void, col=col)

    # Organic bulbous eruption blisters bulging irregularly out of the blown-out window frames
    for bi in range(6):
        off = rng.uniform(-width * 0.42, width * 0.42)
        dz = rng.uniform(-height * 0.10, height * 0.14)
        rx = rng.uniform(1.1, 2.4)
        ry = rng.uniform(0.75, 1.65)
        rz = rng.uniform(1.4, 3.2)
        if normal_axis == 'Y':
            blister_loc = (x0 + off, y0, z0 + dz)
            scale_vec = Vector((rx, ry, rz))
        else:
            blister_loc = (x0, y0 + off, z0 + dz)
            scale_vec = Vector((ry, rx, rz))
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        for v in bm.verts:
            # Asymmetric gnarled organic warping so no two growths ever look like geometric primitives!
            n = 0.78 + 0.36 * math.sin(v.co.x * 3.1 + bi) * math.cos(v.co.z * 2.7 - seed)
            v.co = Vector((v.co.x * scale_vec.x * n, v.co.y * scale_vec.y * n, v.co.z * scale_vec.z * n))
        create_mesh_obj(f"{prefix}_Blister_{bi}", bm, mat_b, col, loc=blister_loc, smooth=True, uv_scale=0.35)

    # 11 Sinuous tapering stalactite tendrils oozing & dripping 14..32m down the facade!
    for ti in range(11):
        off = rng.uniform(-width * 0.48, width * 0.48)
        drip_h = rng.uniform(height * 0.55, height * 1.45)
        r_top = rng.uniform(0.45, 1.05)
        r_mid = r_top * rng.uniform(0.48, 0.72)
        r_bot = rng.uniform(0.10, 0.24)
        sway1 = rng.uniform(-0.85, 0.85)
        sway2 = rng.uniform(-1.1, 1.1)
        out_bulge = rng.uniform(0.35, 0.85) * (1.0 if (y0 > 0 or x0 > 0) else -1.0)
        pts = []
        for s_i, (frac, rad, sw) in enumerate([
            (0.0, r_top, 0.0),
            (0.30, r_mid, sway1),
            (0.68, r_mid * 0.62, sway2),
            (1.0, r_bot, sway2 * 0.8),
        ]):
            tz = z0 - frac * drip_h
            bulge = out_bulge * math.sin(frac * math.pi) * 0.45
            if normal_axis == 'Y':
                pts.append((Vector((x0 + off + sw, y0 + bulge, tz)), rad))
            else:
                pts.append((Vector((x0 + bulge, y0 + off + sw, tz)), rad))
        add_limb_tube(f"{prefix}_Tendril_{ti}", pts, segs=7, mat=mat_b, col=col, smooth=True)


def build_elevator_unit(prefix, cx, door_y, cab_dir, floor_z, mats, col, include_btn74_glow=False, door_names=None):
    """
    Unified, spacious 4.2m x 3.8m X.E.A. Executive Elevator Cab & Identical Brass Portal + Obvious Wall Keypad.
    Used identically on Lobby (Floor 1), Floor 114, and Floor 74 so every floor's elevator matches seamlessly
    and fits 5 multiplayer explorers + 4 armed guards comfortably!
    cab_dir: +1 means cab extends toward +Y (Lobby, F114), -1 means cab extends toward -Y (F74).
    """
    door_l_name, door_r_name = door_names if door_names else (f"{prefix}_DoorL", f"{prefix}_DoorR")
    room_dir = -cab_dir
    cab_depth = 3.80
    cab_w = 4.20
    cab_h = 2.95
    door_h = 2.72
    cab_cy = door_y + cab_dir * (cab_depth * 0.5 + 0.08)
    back_y = door_y + cab_dir * (cab_depth + 0.08)

    # 1. Deep, Unmistakable Walk-In Elevator Portal (heavy dark-steel casing + brass reveals + sill + marquee)
    #    Projects well into the room so it reads as an elevator, not a flat door pasted onto wall paneling.
    portal_y = door_y + room_dir * 0.46
    add_box(f"{prefix}_PortalSill", (3.22, 0.92, 0.07), loc=(cx, portal_y, floor_z + 0.035),
            mat=mats["brass"], col=col, bevel=0.012)
    for sx, side in ((-1, "L"), (1, "R")):
        add_box(f"{prefix}_Frame{side}", (0.46, 0.92, door_h + 0.34),
                loc=(cx + sx * 1.51, portal_y, floor_z + (door_h + 0.34) * 0.5),
                mat=mats["elev_trim"], col=col, bevel=0.025)
        add_box(f"{prefix}_PortalReveal{side}", (0.15, 0.98, door_h + 0.10),
                loc=(cx + sx * 1.28, portal_y + room_dir * 0.03, floor_z + (door_h + 0.10) * 0.5),
                mat=mats["brass"], col=col, bevel=0.012)
    add_box(f"{prefix}_FrameTop", (3.48, 0.94, 0.50), loc=(cx, portal_y, floor_z + door_h + 0.30),
            mat=mats["elev_trim"], col=col, bevel=0.025)
    add_box(f"{prefix}_PortalLintel", (2.74, 1.02, 0.11), loc=(cx, portal_y + room_dir * 0.02, floor_z + door_h + 0.08),
            mat=mats["brass"], col=col, bevel=0.012)
    # Glowing backlit floor-indicator marquee protruding from the deep portal header
    add_box(f"{prefix}_MarqueeHousing", (1.42, 0.16, 0.38),
            loc=(cx, door_y + room_dir * 0.94, floor_z + door_h + 0.30),
            mat=mats["dark_metal"], col=col, bevel=0.012)
    add_box(f"{prefix}_MarqueeGlow", (1.20, 0.05, 0.22),
            loc=(cx, door_y + room_dir * 1.02, floor_z + door_h + 0.30),
            mat=mats["elev_marquee"], col=col)

    # 2. Identical Brushed-Steel Double Sliding Doors (2.40m wide x 2.72m tall)
    add_box(door_l_name, (1.22, 0.08, door_h), loc=(cx - 0.61, door_y, floor_z + door_h * 0.5),
            mat=mats["steel_brushed"], col=col)
    add_box(door_r_name, (1.22, 0.08, door_h), loc=(cx + 0.61, door_y, floor_z + door_h * 0.5),
            mat=mats["steel_brushed"], col=col)

    # 3. NO exterior call keypad: every elevator keypad lives INSIDE the cab, right beside the doors.
    if include_btn74_glow:
        # Placeholder marker (moved onto the interior keypad below after cab dimensions are known).
        pass

    # 4. Spacious Walk-In Executive Cab Interior (4.2m wide x 3.8m deep x 2.95m tall)
    add_box(f"{prefix}_CabFloor", (cab_w + 0.16, cab_depth + 0.16, 0.14), loc=(cx, cab_cy, floor_z - 0.07),
            mat=mats["lobby_floor"], col=col, uv_scale=0.35)
    add_box(f"{prefix}_CabCeil", (cab_w + 0.16, cab_depth + 0.16, 0.16), loc=(cx, cab_cy, floor_z + cab_h + 0.06),
            mat=mats["steel_brushed"], col=col)
    add_box(f"{prefix}_CabLight", (2.4, 2.1, 0.05), loc=(cx, cab_cy, floor_z + cab_h - 0.02),
            mat=mats["fluor_on"], col=col)
    # Cab back wall + walnut wainscoting + brass handrails
    add_box(f"{prefix}_CabBack", (cab_w + 0.16, 0.16, cab_h + 0.14), loc=(cx, back_y, floor_z + cab_h * 0.5),
            mat=mats["walnut"], col=col, uv_scale=0.28)
    add_box(f"{prefix}_CabWallW", (0.16, cab_depth + 0.16, cab_h + 0.14), loc=(cx - cab_w * 0.5, cab_cy, floor_z + cab_h * 0.5),
            mat=mats["brass"], col=col, uv_scale=0.30)
    add_box(f"{prefix}_CabWallE", (0.16, cab_depth + 0.16, cab_h + 0.14), loc=(cx + cab_w * 0.5, cab_cy, floor_z + cab_h * 0.5),
            mat=mats["brass"], col=col, uv_scale=0.30)
    # Interior front door pockets (left/right return walls inside the cab framing the 2.4m doorway)
    add_box(f"{prefix}_CabFrontL", (0.96, 0.16, cab_h), loc=(cx - 1.66, door_y + cab_dir * 0.10, floor_z + cab_h * 0.5),
            mat=mats["brass"], col=col)
    add_box(f"{prefix}_CabFrontR", (0.96, 0.16, cab_h), loc=(cx + 1.66, door_y + cab_dir * 0.10, floor_z + cab_h * 0.5),
            mat=mats["brass"], col=col)
    # Interior handrails
    add_box(f"{prefix}_RailBack", (cab_w - 0.5, 0.06, 0.06), loc=(cx, back_y - cab_dir * 0.14, floor_z + 0.96),
            mat=mats["steel_brushed"], col=col)
    add_box(f"{prefix}_RailW", (0.06, cab_depth - 0.7, 0.06), loc=(cx - cab_w * 0.5 + 0.14, cab_cy, floor_z + 0.96),
            mat=mats["steel_brushed"], col=col)
    add_box(f"{prefix}_RailE", (0.06, cab_depth - 0.7, 0.06), loc=(cx + cab_w * 0.5 - 0.14, cab_cy, floor_z + 0.96),
            mat=mats["steel_brushed"], col=col)
    # Prominent, oversized, well-lit Interior Cab Keypad on the front-left return wall facing inside the cab
    kx = cx - 1.56
    ky = door_y + cab_dir * 0.24
    add_box(f"{prefix}_CabKeyBezel", (0.54, 0.08, 0.98), loc=(kx, ky, floor_z + 1.36),
            mat=mats["elev_trim"], col=col, bevel=0.018)
    add_box(f"{prefix}_CabKeyTrim", (0.46, 0.05, 0.88), loc=(kx, ky + cab_dir * 0.035, floor_z + 1.36),
            mat=mats["brass"], col=col, bevel=0.012)
    add_box(f"{prefix}_CabKeypad", (0.36, 0.04, 0.76), loc=(kx, ky + cab_dir * 0.062, floor_z + 1.36),
            rot=(0, 0, 0.0 if cab_dir > 0 else math.pi), mat=mats["elev_keypad"], col=col, planar_uv='Y')
    add_box(f"{prefix}_CabKeyGlow", (0.36, 0.04, 0.06), loc=(kx, ky + cab_dir * 0.075, floor_z + 1.80),
            mat=mats["elev_marquee"], col=col)
    if include_btn74_glow:
        add_box("V_F114_Btn74Glow", (0.10, 0.055, 0.10), loc=(kx, ky + cab_dir * 0.088, floor_z + 1.36),
                mat=mats["btn_74_glow"], col=col)


# ---------------------------------------------------------------------------
# 1. Downtown Street + Cars + X.E.A. Facade + Skyscrapers + Raised Expressway
# ---------------------------------------------------------------------------

def build_violet_street(mats, col):
    """Build the violet-tinged downtown canyon, 4 streamlined cars, X.E.A. exterior, skyline & expressway."""
    # Main avenue asphalt road (X: -8.2..+8.2, Y: -82..+13.0) — ZERO overlap with sidewalks or plaza!
    add_box("V_StreetAsphalt", (16.4, 95.0, 0.24), loc=(0.0, -34.5, -0.12), mat=mats["asphalt"], col=col, uv_scale=0.18)
    # Non-overlapping sidewalks (top flush at Z=+0.06), split cleanly around 4th St intersection (Y: -60..-48)
    for sx in (-12.31, 12.31):
        add_box(f"V_SidewalkN_{sx:.0f}", (8.18, 61.0, 0.26), loc=(sx, -17.5, -0.07), mat=mats["sidewalk"], col=col, uv_scale=0.24)
        add_box(f"V_SidewalkS_{sx:.0f}", (8.18, 22.0, 0.26), loc=(sx, -71.0, -0.07), mat=mats["sidewalk"], col=col, uv_scale=0.24)
    # Plaza apron strictly between road (Y=13.0) and lobby floor (Y=22.0) — ZERO Z-fighting!
    add_box("V_XeaPlaza", (32.8, 8.94, 0.28), loc=(0.0, 17.49, -0.06), mat=mats["sidewalk"], col=col, uv_scale=0.24)
    # Faded yellow centerline & crosswalk bars strictly above road top (Z=+0.015, never coplanar!)
    for dy in range(-74, 10, 6):
        if -61 <= dy <= -47:
            continue
        add_box(f"V_LaneMark_{dy}", (0.22, 2.8, 0.008), loc=(0.0, dy, 0.015), mat=mats["lane_paint"], col=col)
    for cy_cw in (10.8, -46.8, -61.2):
        for cx in (-5.5, -3.5, -1.5, 1.5, 3.5, 5.5):
            add_box(f"V_Crosswalk_{cy_cw:.0f}_{cx:.1f}", (0.72, 2.4, 0.008), loc=(cx, cy_cw, 0.015), mat=mats["lane_paint"], col=col)

    # Dead mid-century downtown streetlamps along both curbs all the way down Vesper Ave
    for ly in (-68.0, -44.0, -22.0, -6.0, 10.0):
        for sgn in (-1, 1):
            px = sgn * 8.6
            add_cyl(f"V_StreetLampPole_{sgn}_{ly:.0f}", 0.10, 0.07, 6.8, segs=8, loc=(px, ly, 3.4), mat=mats["dark_metal"], col=col)
            add_box(f"V_StreetLampArm_{sgn}_{ly:.0f}", (1.8, 0.10, 0.10), loc=(px - sgn * 0.85, ly, 6.75), mat=mats["dark_metal"], col=col)
            add_box(f"V_StreetLampHead_{sgn}_{ly:.0f}", (0.62, 0.28, 0.14), loc=(px - sgn * 1.65, ly, 6.68), mat=mats["fluor_dead"], col=col, bevel=0.03)

    # Wireless video receiver beacon marking the mirror exit at (0.8, -11.5, 0)
    build_wireless_receiver((0.8, -11.5, 0.0), mats, col)

    # === 4 STREAMLINED FUTURISTIC CARS ===
    # 3 Dirty cars in distinct weathered 1950s lacquers packed with brown matter
    build_streamlined_car("V_CarDirty_1", (-4.6, -5.2, 0.0), rot_z=0.14, mats=mats, col=col, clean=False, body_mat_key="car_dirty_body")
    build_streamlined_car("V_CarDirty_2", (-5.0, 6.2, 0.0), rot_z=-0.08, mats=mats, col=col, clean=False, body_mat_key="car_dirty_burg")
    build_streamlined_car("V_CarDirty_3", (5.2, -7.8, 0.0), rot_z=2.92, mats=mats, col=col, clean=False, body_mat_key="car_dirty_sage")
    # 1 Immaculate unlocked 4th car (player enters & examines blank GPS dashboard!)
    build_streamlined_car("V_CarClean", (4.2, 4.6, 0.0), rot_z=-0.26, mats=mats, col=col, clean=True, open_door=True)

    # === X.E.A. RESEARCH PARTNERS INC. EXTERIOR FACADE (Y = 22.0) ===
    # Monumental travertine piers & dark anodized lintel framing the ajar etched glass doors
    for px in (-11.0, -5.8, -2.4, 2.4, 5.8, 11.0):
        add_box(f"V_XeaPier_{px:.1f}", (1.35, 1.2, 5.2), loc=(px, 22.0, 2.6), mat=mats["xea_stone"], col=col, uv_scale=0.32)
    add_box("V_XeaHeaderBeam", (24.0, 1.4, 1.35), loc=(0.0, 22.0, 4.75), mat=mats["xea_stone"], col=col, uv_scale=0.30)
    add_box("V_XeaCanopy", (12.5, 2.8, 0.34), loc=(0.0, 20.6, 4.15), mat=mats["dark_metal"], col=col, bevel=0.04)
    # Storefront side glazing panels
    for gx in (-4.1, 4.1, -8.4, 8.4):
        add_box(f"V_XeaFrontGlass_{gx:.1f}", (2.4, 0.08, 3.6), loc=(gx, 22.0, 2.0), mat=mats["car_clean_glass"], col=col)
    # Ajar Etched Glass Double Doors bearing "X.E.A. RESEARCH PARTNERS INC."
    # Left door pivoted at (-1.55, 22.0, 0.15) slightly ajar inward
    bm_dl = bmesh.new()
    bmesh.ops.create_cube(bm_dl, size=1.0)
    bmesh.ops.scale(bm_dl, vec=Vector((1.48, 0.06, 3.2)), verts=bm_dl.verts)
    bmesh.ops.translate(bm_dl, verts=bm_dl.verts, vec=Vector((0.74, 0.0, 1.6)))
    bm_dl.faces.ensure_lookup_table()
    create_mesh_obj("V_LobbyDoorL", bm_dl, mats["xea_etched_glass"], col, loc=(-1.55, 22.0, 0.16), rot=(0, 0, 0.34), auto_uv=False)
    # Apply crisp planar UV on etched doors
    for dname, dx_off, rot_a in [("V_LobbyDoorL", 0.74, 0.34), ("V_LobbyDoorR", -0.74, -0.58)]:
        if dname == "V_LobbyDoorL":
            obj = bpy.data.objects.get(dname)
            if obj:
                bpy.data.objects.remove(obj, do_unlink=True)
        add_box(dname, (1.48, 0.06, 3.2),
                loc=(-1.55 + dx_off * math.cos(rot_a) if dname.endswith('L') else 1.55 + dx_off * math.cos(rot_a),
                     22.0 + dx_off * math.sin(rot_a), 1.76),
                rot=(0, 0, rot_a), mat=mats["xea_etched_glass"], col=col, planar_uv='Y')
        # Vertical stainless push bar
        add_cyl(f"{dname}_Handle", 0.025, 0.025, 0.95, segs=8,
                loc=(-0.45 if dname.endswith('L') else 0.65, 22.25 if dname.endswith('L') else 22.45, 1.35),
                mat=mats["steel_brushed"], col=col)
    # Unpowered Magnetic Lock Housing above doors
    add_box("V_MagLock", (0.72, 0.18, 0.14), loc=(0.0, 22.0, 3.45), mat=mats["dark_metal"], col=col, bevel=0.015)
    add_box("V_MagLock_DeadLED", (0.04, 0.04, 0.04), loc=(0.24, 21.90, 3.45), mat=mats["fluor_dead"], col=col)

    # Upper X.E.A. Tower shaft rising behind facade (leaving Floor 114 window band open at Z=82..87!)
    add_box("V_XeaTowerLower", (24.0, 22.0, 76.5), loc=(0.0, 33.0, 43.45), mat=mats["tower_a"], col=col, uv_scale=0.06)
    add_box("V_XeaTowerCrown", (24.0, 22.0, 12.0), loc=(0.0, 33.0, 93.0), mat=mats["tower_a"], col=col, uv_scale=0.06)

    # === SURROUNDING DOWNTOWN SKYSCRAPERS + BROWN GROWTHS & SHATTERED FLOORS ===
    # Hero avenue towers (directly lining street & framed outside Floor 114 South windows!)
    tower_specs = [
        # (name, x, y, w, d, h, mat_key, has_splash, has_shattered)
        ("West_A", -25.0, 10.0, 17.0, 18.0, 92.0, "tower_b", True, False),
        ("West_B", -26.0, -14.0, 18.0, 20.0, 106.0, "tower_c", False, True),
        ("West_C", -26.0, 36.0, 18.0, 22.0, 84.0, "tower_a", False, False),
        ("East_A", 25.0, 8.0, 17.0, 18.0, 98.0, "tower_c", True, True),
        ("East_B", 26.0, -16.0, 18.0, 20.0, 88.0, "tower_b", True, False),
        ("East_C", 26.0, 36.0, 18.0, 22.0, 112.0, "tower_a", False, False),
        # Mid-distance downtown canyon visible from Floor 114 South windows (kept South of Outer City Y=-42..-78!)
        ("South_HeroL", -28.0, -94.0, 20.0, 20.0, 104.0, "tower_a", True, True),
        ("South_HeroR", 28.0, -96.0, 20.0, 20.0, 112.0, "tower_b", True, True),
        ("South_Center", 0.0, -114.0, 24.0, 20.0, 118.0, "tower_c", True, True),
        ("Far_W1", -56.0, -4.0, 20.0, 22.0, 82.0, "tower_a", False, False),
        ("Far_W2", -64.0, -32.0, 20.0, 20.0, 96.0, "tower_b", True, False),
        ("Far_E1", 56.0, -6.0, 20.0, 22.0, 88.0, "tower_c", False, True),
        ("Far_E2", 64.0, -34.0, 20.0, 20.0, 104.0, "tower_a", False, False),
        # Shorter edge towers toward the North city perimeter (leaving clear view of encircling expressway!)
        ("Edge_W", -36.0, 64.0, 18.0, 16.0, 56.0, "tower_b", True, False),
        ("Edge_E", 38.0, 62.0, 18.0, 16.0, 62.0, "tower_c", False, False),
    ]
    for idx, (tag, tx, ty, tw, td, th, mkey, splash, shattered) in enumerate(tower_specs):
        add_box(f"V_Skyline_{tag}", (tw, td, th), loc=(tx, ty, th * 0.5), mat=mats[mkey], col=col, uv_scale=0.055)
        # Rooftop parapet & mechanical penthouse
        add_box(f"V_SkylinePent_{tag}", (tw * 0.45, td * 0.45, 5.5), loc=(tx, ty, th + 2.75), mat=mats["expressway_conc"], col=col, uv_scale=0.12)
        if splash:
            # Massive organic hardened brown-matter eruption bursting out of shattered upper windows!
            face_y = ty + td * 0.5 + 0.18 if ty < 18 else ty - td * 0.5 - 0.18
            face_x = tx + (tw * 0.5 + 0.18 if tx < 0 else -tw * 0.5 - 0.18)
            if abs(tx) < 36 and ty < -30:
                build_brown_splash_cluster(f"V_BrownGrowth_{tag}", (tx, face_y, min(th - 14.0, 76.0)), tw * 0.68, 26.0, 'Y', mats, col, seed=800 + idx)
            else:
                build_brown_splash_cluster(f"V_BrownGrowth_{tag}", (face_x, ty, min(th - 14.0, 74.0)), td * 0.64, 24.0, 'X', mats, col, seed=800 + idx)
        if shattered:
            # Shattered hollow upper floor cavity with organic dripping ooze tendrils (NO square collar block!)
            sh_z = min(th - 12.0, 82.0)
            add_box(f"V_ShatteredBand_{tag}", (tw + 0.25, td + 0.25, 4.6), loc=(tx, ty, sh_z), mat=mats["watcher_void"], col=col)
            # Jagged broken vertical window mullions left standing inside the dark cavity
            rng_s = random.Random(900 + idx)
            for mi in range(5):
                mx = tx + rng_s.uniform(-tw * 0.42, tw * 0.42)
                my = ty + (td * 0.5 + 0.14 if ty < 18 else -td * 0.5 - 0.14)
                add_box(f"V_ShatMull_{tag}_{mi}", (0.35, 0.35, rng_s.uniform(1.8, 4.2)),
                        loc=(mx, my, sh_z + rng_s.uniform(-0.8, 0.8)), mat=mats["dark_metal"], col=col)
            # Weeping organic brown tendrils spilling out over the shattered ledge!
            face_y = ty + td * 0.5 + 0.22 if ty < 18 else ty - td * 0.5 - 0.22
            for di in range(7):
                ox = rng_s.uniform(-tw * 0.44, tw * 0.44)
                dh = rng_s.uniform(6.0, 16.5)
                add_limb_tube(
                    f"V_ShatOoze_{tag}_{di}",
                    [
                        (Vector((tx + ox, face_y, sh_z - 1.6)), rng_s.uniform(0.55, 1.05)),
                        (Vector((tx + ox + rng_s.uniform(-0.5, 0.5), face_y + 0.35, sh_z - 1.6 - dh * 0.5)), rng_s.uniform(0.32, 0.62)),
                        (Vector((tx + ox + rng_s.uniform(-0.7, 0.7), face_y + 0.15, sh_z - 1.6 - dh)), rng_s.uniform(0.10, 0.22)),
                    ],
                    segs=6, mat=mats["brown_matter"], col=col, smooth=True
                )

    # === RAISED ENCIRCLING EXPRESSWAY ===
    # 1. South Climax Overpass spanning over Vesper Avenue (Y = -36, Z = 13.5m)
    add_box("V_ExpresswaySouth_Deck", (165.0, 12.5, 1.8), loc=(0.0, -36.0, 13.5), mat=mats["expressway_conc"], col=col, uv_scale=0.10)
    add_box("V_ExpresswaySouth_Road", (165.0, 10.6, 0.14), loc=(0.0, -36.0, 14.44), mat=mats["asphalt"], col=col, uv_scale=0.12)
    for py in (-41.9, -30.1):
        add_box(f"V_ExpresswaySouth_Rail_{py:.1f}", (165.0, 0.55, 1.15), loc=(0.0, py, 14.95), mat=mats["expressway_conc"], col=col, uv_scale=0.14)
    for px in (-48.0, -24.0, -10.5, 10.5, 24.0, 48.0):
        add_box(f"V_ExpresswaySouth_Pier_{px:.1f}", (2.4, 3.2, 13.5), loc=(px, -36.0, 6.75), mat=mats["expressway_conc"], col=col, uv_scale=0.12)

    # 2. North City-Edge Encircling Expressway visible from opposite Floor 114 windows (closer at Y = +88, Z = 14.5m!)
    add_box("V_ExpresswayNorth_Deck", (220.0, 14.0, 2.0), loc=(0.0, 88.0, 14.5), mat=mats["expressway_conc"], col=col, uv_scale=0.10)
    add_box("V_ExpresswayNorth_Road", (220.0, 11.8, 0.16), loc=(0.0, 88.0, 15.56), mat=mats["asphalt"], col=col, uv_scale=0.12)
    for py in (81.5, 94.5):
        add_box(f"V_ExpresswayNorth_Rail_{py:.1f}", (220.0, 0.6, 1.25), loc=(0.0, py, 16.1), mat=mats["expressway_conc"], col=col, uv_scale=0.14)
    for px in (-75.0, -45.0, -15.0, 15.0, 45.0, 75.0):
        add_box(f"V_ExpresswayNorth_Pier_{px:.1f}", (2.8, 3.6, 14.5), loc=(px, 88.0, 7.25), mat=mats["expressway_conc"], col=col, uv_scale=0.12)


# ---------------------------------------------------------------------------
# 2. X.E.A. Research Partners Inc. — Corporate Lobby (Z = 0.0..5.0)
# ---------------------------------------------------------------------------

def build_violet_lobby(mats, col):
    """Build the corporate lobby seamlessly behind Y=22: C-desk, pushed chair, Faithful OS PC, twin elevators."""
    # Floor & Ceiling (X: -11..+11, Y: 22..41)
    add_box("V_LobbyFloor", (22.0, 19.2, 0.32), loc=(0.0, 31.6, 0.0), mat=mats["lobby_floor"], col=col, uv_scale=0.28)
    add_box("V_LobbyCeiling", (22.0, 19.2, 0.30), loc=(0.0, 31.6, 5.05), mat=mats["lobby_wall"], col=col, uv_scale=0.22)

    # Side walls (West X=-11, East X=+11) & Back elevator bulkhead wall (Y=40.8) with twin elevator cutouts
    add_box("V_LobbyWallW", (0.4, 19.2, 5.1), loc=(-11.0, 31.6, 2.55), mat=mats["lobby_wall"], col=col, uv_scale=0.22)
    add_box("V_LobbyWallE", (0.4, 19.2, 5.1), loc=(11.0, 31.6, 2.55), mat=mats["lobby_wall"], col=col, uv_scale=0.22)
    # Back wall segments around Left Broken Elevator (X=-4.0..-2.0) and Right Spacious Elevator (X=+2.3..+4.7)
    add_box("V_LobbyBack_L", (7.0, 0.5, 5.1), loc=(-7.5, 40.8, 2.55), mat=mats["walnut"], col=col, uv_scale=0.30)
    add_box("V_LobbyBack_Mid", (4.3, 0.5, 5.1), loc=(0.15, 40.8, 2.55), mat=mats["walnut"], col=col, uv_scale=0.30)
    add_box("V_LobbyBack_R", (6.3, 0.5, 5.1), loc=(7.85, 40.8, 2.55), mat=mats["walnut"], col=col, uv_scale=0.30)
    add_box("V_LobbyElevHeader_-3", (2.2, 0.5, 2.3), loc=(-3.0, 40.8, 3.95), mat=mats["walnut"], col=col, uv_scale=0.30)
    add_box("V_LobbyElevHeader_3", (2.6, 0.5, 2.2), loc=(3.5, 40.8, 4.02), mat=mats["walnut"], col=col, uv_scale=0.30)

    # Tall lobby columns & dead ceiling troffers
    for cx in (-6.5, 6.5):
        for cy in (27.5, 35.5):
            add_box(f"V_LobbyCol_{cx:.1f}_{cy:.1f}", (0.85, 0.85, 4.9), loc=(cx, cy, 2.55), mat=mats["xea_stone"], col=col, uv_scale=0.35)
    for fx in (-5.5, 0.0, 5.5):
        for fy in (26.0, 32.0, 37.5):
            mat_f = mats["fluor_on"] if (fx == 0.0 and fy == 32.0) else mats["fluor_dead"]
            add_box(f"V_LobbyTroffer_{fx:.1f}_{fy:.1f}", (2.2, 0.75, 0.08), loc=(fx, fy, 4.88), mat=mat_f, col=col)

    # Corporate waiting benches & dead potted planters
    for sx in (-8.8, 8.8):
        add_box(f"V_LobbyBench_{sx:.1f}", (0.85, 3.4, 0.44), loc=(sx, 31.5, 0.38), mat=mats["car_clean_seat"], col=col, bevel=0.04)
        add_box(f"V_LobbyPlanter_{sx:.1f}", (0.85, 0.85, 0.65), loc=(sx, 25.0, 0.48), mat=mats["xea_stone"], col=col)
        add_cyl(f"V_LobbyDeadStem_{sx:.1f}", 0.04, 0.02, 1.3, segs=6, loc=(sx, 25.0, 1.35), mat=mats["walnut"], col=col)

    # === C-SHAPED RECEPTIONIST DESK (centered around X=0, Y=31.2) ===
    desk_r = 2.65
    segs = 7
    for i in range(segs):
        a = math.radians(-150 + i * (120.0 / (segs - 1)))  # opens toward +Y (behind desk)
        dx = math.cos(a) * desk_r
        dy = 31.6 + math.sin(a) * (desk_r * 0.72)
        add_box(f"V_LobbyDeskSeg_{i}", (1.18, 0.72, 1.04), loc=(dx, dy, 0.68),
                rot=(0, 0, a + math.pi * 0.5), mat=mats["walnut"], col=col, bevel=0.02)
        add_box(f"V_LobbyDeskTop_{i}", (1.24, 0.82, 0.07), loc=(dx, dy, 1.22),
                rot=(0, 0, a + math.pi * 0.5), mat=mats["steel_brushed"], col=col, bevel=0.01)

    # Pushed-Far-Back Rolling Office Chair (left in a hurry!)
    chx, chy = 1.65, 34.4
    add_cyl("V_LobbyChair_Base", 0.32, 0.32, 0.06, segs=10, loc=(chx, chy, 0.22), mat=mats["dark_metal"], col=col)
    add_cyl("V_LobbyChair_Stem", 0.04, 0.04, 0.36, segs=8, loc=(chx, chy, 0.42), mat=mats["steel_brushed"], col=col)
    add_box("V_LobbyChair_Seat", (0.50, 0.48, 0.08), loc=(chx, chy, 0.62), rot=(0, 0, -0.58), mat=mats["car_clean_seat"], col=col, bevel=0.025)
    add_box("V_LobbyChair_Back", (0.48, 0.08, 0.54), loc=(chx + 0.14, chy + 0.20, 0.92), rot=(-0.12, 0, -0.58), mat=mats["car_clean_seat"], col=col, bevel=0.025)

    # === LOBBY FAITHFUL OS PC TERMINAL (No tower, no power button + Ultra-Slim Touch Keyboard!) ===
    pcx, pcy, pcz = 1.35, 30.35, 1.26
    pc_rot = 1.18
    cp, sp = math.cos(pc_rot), math.sin(pc_rot)
    add_box("V_LobbyPC_Stand", (0.20, 0.16, 0.04), loc=(pcx, pcy, pcz + 0.02), rot=(0, 0, pc_rot), mat=mats["dark_metal"], col=col)
    add_box("V_LobbyPC_Neck", (0.06, 0.05, 0.20), loc=(pcx, pcy, pcz + 0.13), rot=(0, 0, pc_rot), mat=mats["dark_metal"], col=col)
    add_box("V_LobbyPC_Frame", (0.58, 0.05, 0.44), loc=(pcx, pcy, pcz + 0.36), rot=(0, 0, pc_rot), mat=mats["dark_metal"], col=col, bevel=0.01)
    # Screen angled toward lobby center/receptionist so Faithful OS login reads cleanly left-to-right!
    add_box("V_LobbyPCScreen", (0.52, 0.02, 0.38),
            loc=(pcx - 0.03 * sp, pcy + 0.03 * cp, pcz + 0.36),
            rot=(0, 0, pc_rot + math.pi), mat=mats["fos_login"], col=col, planar_uv='Y')
    # Remarkably slim touch-sensitive keyboard slab (1.2cm thin!)
    add_box("V_LobbyKeyboard", (0.44, 0.17, 0.012),
            loc=(pcx - 0.24 * sp, pcy + 0.24 * cp, pcz + 0.006),
            rot=(0, 0, pc_rot), mat=mats["touch_kbd"], col=col, planar_uv='Z')

    # === TWIN ELEVATORS (Y = 40.8) ===
    # Left Elevator (X = -3.0): BROKEN — doors open, empty vertical shaft & snapped cable!
    add_box("V_LobbyElevL_FrameL", (0.14, 0.54, 2.75), loc=(-4.05, 40.8, 1.54), mat=mats["steel_brushed"], col=col)
    add_box("V_LobbyElevL_FrameR", (0.14, 0.54, 2.75), loc=(-1.95, 40.8, 1.54), mat=mats["steel_brushed"], col=col)
    # Doors jammed slightly visible in open pockets
    add_box("V_LobbyElevL_DoorL", (0.28, 0.08, 2.68), loc=(-3.88, 41.02, 1.50), mat=mats["steel_rust"], col=col)
    add_box("V_LobbyElevL_DoorR", (0.28, 0.08, 2.68), loc=(-2.12, 41.02, 1.50), mat=mats["steel_rust"], col=col)
    # Empty shaft interior plunging down & up
    add_box("V_LobbyElevL_ShaftBack", (2.3, 0.25, 16.0), loc=(-3.0, 43.3, 0.0), mat=mats["expressway_conc"], col=col, uv_scale=0.25)
    add_box("V_LobbyElevL_ShaftW", (0.25, 2.6, 16.0), loc=(-4.15, 42.1, 0.0), mat=mats["expressway_conc"], col=col, uv_scale=0.25)
    add_box("V_LobbyElevL_ShaftE", (0.25, 2.6, 16.0), loc=(-1.85, 42.1, 0.0), mat=mats["expressway_conc"], col=col, uv_scale=0.25)
    for rx in (-3.95, -2.05):
        add_box(f"V_ShaftRail_{rx:.2f}", (0.08, 0.12, 16.0), loc=(rx, 42.1, 0.0), mat=mats["steel_rust"], col=col)
    add_cable("V_ShaftBrokenCable", [(-3.1, 42.3, 7.5), (-2.8, 42.0, 4.2), (-3.3, 41.8, 1.4), (-2.7, 42.2, -3.0)],
              radius=0.026, segs=6, steps=18, mat=mats["dark_metal"], col=col)

    # Right Elevator (X = +3.5): UNIFIED SPACIOUS 4.2m x 3.8m CAB + BRASS PORTAL + OBVIOUS WALL KEYPAD!
    build_elevator_unit(
        "V_LobbyElevR",
        cx=3.5,
        door_y=40.98,
        cab_dir=1,
        floor_z=0.16,
        mats=mats,
        col=col,
        include_btn74_glow=False,
        door_names=("V_LobbyElevR_DoorL", "V_LobbyElevR_DoorR"),
    )


# ---------------------------------------------------------------------------
# 3. 114th Floor — Dusty Lounge, 60"+ Dead LCD TV & Open Skyline Windows
# ---------------------------------------------------------------------------

def build_violet_floor114(mats, col):
    """
    Build Floor 114 Observation Lounge at local Z = 0.0 (mounted at Z = 82.0m in world!).
    Layout:
      - Elevator bank centered at Y = 34.0 opening South (-Y) toward the 60"+ dead LCD TV wall
      - Dusty couches & walnut coffee tables across the lounge
      - Open floor-to-ceiling windows on South (Y = 22.0, skyscraper canyon & brown growths)
        AND North (Y = 44.0, city edges & encircling expressway with crawling torso Unclean!)
    """
    # Floor & Ceiling (X: -12..+12, Y: 22..44)
    add_box("V_F114_Floor", (24.0, 22.0, 0.28), loc=(0.0, 33.0, -0.14), mat=mats["dusty_carpet"], col=col, uv_scale=0.35)
    add_box("V_F114_Ceiling", (24.0, 22.0, 0.28), loc=(0.0, 33.0, 4.65), mat=mats["lobby_wall"], col=col, uv_scale=0.22)
    # West & East solid structural end walls
    add_box("V_F114_WallW", (0.4, 22.0, 4.7), loc=(-12.0, 33.0, 2.30), mat=mats["lobby_wall"], col=col, uv_scale=0.22)
    add_box("V_F114_WallE", (0.4, 22.0, 4.7), loc=(12.0, 33.0, 2.30), mat=mats["lobby_wall"], col=col, uv_scale=0.22)

    # Central Elevator Core Island (X: -5.4..+6.0, Y: 33.2..37.5) — spacious 4.2m x 3.8m cab + wide lounge walkways!
    add_box("V_F114_CoreBack", (11.4, 0.4, 4.6), loc=(0.3, 37.5, 2.30), mat=mats["walnut"], col=col, uv_scale=0.25)
    add_box("V_F114_CoreW", (0.4, 4.3, 4.6), loc=(-5.4, 35.35, 2.30), mat=mats["walnut"], col=col, uv_scale=0.25)
    add_box("V_F114_CoreE", (0.4, 4.3, 4.6), loc=(6.0, 35.35, 2.30), mat=mats["walnut"], col=col, uv_scale=0.25)
    add_box("V_F114_CoreFrontL", (7.7, 0.3, 4.6), loc=(-1.55, 33.2, 2.30), mat=mats["walnut"], col=col)
    add_box("V_F114_CoreFrontR", (1.3, 0.3, 4.6), loc=(5.35, 33.2, 2.30), mat=mats["walnut"], col=col)
    add_box("V_F114_ElevHeader", (2.6, 0.3, 1.9), loc=(3.5, 33.2, 3.68), mat=mats["walnut"], col=col)
    build_elevator_unit(
        "V_F114",
        cx=3.5,
        door_y=33.32,
        cab_dir=1,
        floor_z=0.0,
        mats=mats,
        col=col,
        include_btn74_glow=True,
        door_names=("V_F114_ElevDoorL", "V_F114_ElevDoorR"),
    )

    # === DOMINANT 60"+ WIDE-SCREEN DEAD LCD TV WALL (directly in front of elevator!) ===
    add_box("V_F114_TVWall", (4.6, 0.38, 3.2), loc=(1.2, 27.6, 1.60), mat=mats["xea_stone"], col=col, uv_scale=0.30)
    add_box("V_F114_TVBezel", (2.25, 0.09, 1.32), loc=(1.2, 27.82, 1.85), mat=mats["dark_metal"], col=col, bevel=0.015)
    add_box("V_F114_LCDTV", (2.10, 0.04, 1.18), loc=(1.2, 27.86, 1.85), mat=mats["lcd_dead"], col=col)
    add_box("V_F114_TVConsole", (2.8, 0.56, 0.52), loc=(1.2, 28.05, 0.26), mat=mats["walnut"], col=col, bevel=0.02)

    # === MANY DUST-COVERED COUCHES & TABLES ===
    couch_specs = [
        ("C0", 1.2, 30.8, 0.0),
        ("C1", -7.8, 28.5, math.pi * 0.5),
        ("C2", -7.8, 25.2, 0.22),
        ("C3", 7.8, 28.5, -math.pi * 0.5),
    ]
    for cid, cx, cy, rot_z in couch_specs:
        cr, sr = math.cos(rot_z), math.sin(rot_z)
        add_box(f"V_F114_CouchSeat_{cid}", (2.45, 0.92, 0.44), loc=(cx, cy, 0.24), rot=(0, 0, rot_z),
                mat=mats["dusty_couch"], col=col, bevel=0.05)
        add_box(f"V_F114_CouchBack_{cid}", (2.45, 0.24, 0.54), loc=(cx - 0.36 * sr, cy + 0.36 * cr, 0.68), rot=(0, 0, rot_z),
                mat=mats["dusty_couch"], col=col, bevel=0.04)
        for ax in (-1.12, 1.12):
            add_box(f"V_F114_CouchArm_{cid}_{ax:.1f}", (0.24, 0.92, 0.34),
                    loc=(cx + ax * cr, cy + ax * sr, 0.56), rot=(0, 0, rot_z),
                    mat=mats["dusty_couch"], col=col, bevel=0.03)
    # Dust sheet casually thrown over the west lounge couch
    add_box("V_F114_DustSheetC1", (2.15, 1.02, 0.035), loc=(-7.82, 28.52, 0.79), rot=(0, 0, math.pi * 0.5),
            mat=mats["curtain_cloth"], col=col)
    # Low coffee tables
    for tx, ty in [(1.2, 29.4), (-6.0, 26.8), (6.0, 26.8)]:
        add_box(f"V_F114_Table_{tx:.0f}_{ty:.0f}", (1.55, 0.85, 0.38), loc=(tx, ty, 0.19), mat=mats["walnut"], col=col, bevel=0.015)

    # === EXECUTIVE BOARDROOM (north bay, dusty & abandoned) — reads unmistakably as a corporate top floor! ===
    add_box("V_F114_BoardTableTop", (4.9, 1.42, 0.12), loc=(0.0, 40.35, 0.78), mat=mats["walnut"], col=col, bevel=0.025)
    for bx in (-1.65, 1.65):
        add_box(f"V_F114_BoardPedestal_{bx:.1f}", (0.72, 1.0, 0.68), loc=(bx, 40.35, 0.39),
                mat=mats["walnut"], col=col, bevel=0.02)
    for i, bx in enumerate((-1.72, -0.58, 0.58, 1.72)):
        for sy, back_dy, rot_y in ((39.38, -0.26, 0.0), (41.32, 0.26, math.pi)):
            add_box(f"V_F114_ExecChairSeat_{i}_{sy:.0f}", (0.56, 0.54, 0.11), loc=(bx, sy, 0.48), rot=(0, 0, rot_y),
                    mat=mats["leather"], col=col, bevel=0.025)
            add_box(f"V_F114_ExecChairBack_{i}_{sy:.0f}", (0.56, 0.09, 0.62), loc=(bx, sy + back_dy, 0.82), rot=(0, 0, rot_y),
                    mat=mats["leather"], col=col, bevel=0.025)
            add_cyl(f"V_F114_ExecChairPost_{i}_{sy:.0f}", 0.035, 0.035, 0.34, segs=8,
                    loc=(bx, sy, 0.24), mat=mats["dark_metal"], col=col)
    # One executive chair knocked over beside the board table
    add_box("V_F114_FallenChairSeat", (0.56, 0.54, 0.11), loc=(3.05, 39.9, 0.20), rot=(1.25, 0.2, 0.55),
            mat=mats["leather"], col=col, bevel=0.025)
    add_box("V_F114_FallenChairBack", (0.56, 0.09, 0.62), loc=(3.20, 40.14, 0.25), rot=(1.25, 0.2, 0.55),
            mat=mats["leather"], col=col, bevel=0.025)
    # Dead linear pendant fixture over the boardroom table (hanging slightly crooked, no light)
    add_box("V_F114_PendantBar", (3.4, 0.24, 0.10), loc=(0.0, 40.35, 3.62), rot=(0, 0.025, 0),
            mat=mats["dark_metal"], col=col)
    add_box("V_F114_PendantLens", (3.12, 0.15, 0.03), loc=(0.0, 40.35, 3.56), rot=(0, 0.025, 0),
            mat=mats["lcd_dead"], col=col)
    for rx in (-1.35, 1.35):
        add_cyl(f"V_F114_PendantRod_{rx:.1f}", 0.014, 0.014, 0.90, segs=6,
                loc=(rx, 40.35, 4.10), mat=mats["dark_metal"], col=col)
    # Scattered abandoned boardroom papers & a dead carafe
    for pi, (px, py, pr) in enumerate(((-1.1, 40.2, 0.2), (0.35, 40.55, -0.35), (1.35, 40.15, 0.55), (-0.2, 39.2, 0.8))):
        add_box(f"V_F114_BoardPaper_{pi}", (0.34, 0.44, 0.012), loc=(px, py, 0.855 if py > 38.8 else 0.04),
                rot=(0, 0, pr), mat=mats["paper"], col=col)
    add_cyl("V_F114_BoardCarafe", 0.06, 0.08, 0.26, segs=10, loc=(0.75, 40.42, 0.97),
            mat=mats["car_clean_glass"], col=col)

    # Executive corner desk on the west side (dead monitor + banker lamp + dust)
    add_box("V_F114_ExecDeskTop", (1.15, 2.45, 0.09), loc=(-9.55, 34.2, 0.77), mat=mats["walnut"], col=col, bevel=0.02)
    add_box("V_F114_ExecDeskPedW", (0.92, 0.56, 0.72), loc=(-9.55, 33.25, 0.36), mat=mats["walnut"], col=col)
    add_box("V_F114_ExecDeskPedE", (0.92, 0.56, 0.72), loc=(-9.55, 35.15, 0.36), mat=mats["walnut"], col=col)
    add_box("V_F114_ExecMonBase", (0.30, 0.22, 0.035), loc=(-9.72, 34.25, 0.835), mat=mats["dark_metal"], col=col)
    add_box("V_F114_ExecMonNeck", (0.05, 0.06, 0.20), loc=(-9.72, 34.25, 0.94), mat=mats["dark_metal"], col=col)
    add_box("V_F114_ExecMonFrame", (0.06, 0.78, 0.48), loc=(-9.70, 34.25, 1.17), mat=mats["dark_metal"], col=col, bevel=0.01)
    add_box("V_F114_ExecMonScreen", (0.035, 0.70, 0.40), loc=(-9.66, 34.25, 1.17), mat=mats["lcd_dead"], col=col)
    add_box("V_F114_ExecDeskPhone", (0.22, 0.30, 0.09), loc=(-9.52, 35.0, 0.86), mat=mats["dark_metal"], col=col, bevel=0.015)
    add_box("V_F114_ExecInTray", (0.34, 0.44, 0.06), loc=(-9.45, 33.55, 0.84), rot=(0, 0, -0.1), mat=mats["dark_metal"], col=col)
    add_box("V_F114_ExecInTrayPaper", (0.28, 0.36, 0.025), loc=(-9.45, 33.55, 0.885), rot=(0, 0, -0.1), mat=mats["paper"], col=col)
    # High-back executive chair behind the desk, turned slightly toward the windows
    add_box("V_F114_ExecChairSeat", (0.62, 0.62, 0.12), loc=(-10.55, 34.2, 0.50), rot=(0, 0, -0.25),
            mat=mats["leather"], col=col, bevel=0.03)
    add_box("V_F114_ExecChairBack", (0.12, 0.64, 0.92), loc=(-10.82, 34.12, 1.02), rot=(0, 0, -0.25),
            mat=mats["leather"], col=col, bevel=0.03)
    add_cyl("V_F114_ExecChairPost", 0.04, 0.04, 0.38, segs=8, loc=(-10.55, 34.2, 0.24), mat=mats["dark_metal"], col=col)

    # Credenza with abandoned files and a trophy/plaque along the East wall
    add_box("V_F114_Credenza", (0.62, 2.6, 0.86), loc=(11.25, 39.2, 0.43), mat=mats["walnut"], col=col, bevel=0.02)
    add_box("V_F114_CredenzaTop", (0.72, 2.74, 0.07), loc=(11.18, 39.2, 0.895), mat=mats["walnut"], col=col, bevel=0.015)
    for fi in range(4):
        add_box(f"V_F114_FileBox_{fi}", (0.42, 0.34, 0.26), loc=(11.05, 38.45 + fi * 0.46, 1.06),
                rot=(0, 0, (fi % 2) * 0.08 - 0.04), mat=mats["paper"], col=col)
    add_box("V_F114_TrophyBase", (0.24, 0.24, 0.10), loc=(11.10, 40.20, 0.98), mat=mats["walnut"], col=col)
    add_cyl("V_F114_TrophyStem", 0.03, 0.03, 0.24, segs=8, loc=(11.10, 40.20, 1.15), mat=mats["brass"], col=col)
    add_cyl("V_F114_TrophyCup", 0.11, 0.06, 0.22, segs=10, loc=(11.10, 40.20, 1.36), mat=mats["brass"], col=col)

    # Company plaque & framed archival photos on the solid West wall
    add_box("V_F114_PlaqueBack", (0.08, 2.8, 0.86), loc=(-11.76, 39.5, 2.42), mat=mats["walnut"], col=col, bevel=0.02)
    add_box("V_F114_PlaquePlate", (0.04, 2.45, 0.58), loc=(-11.70, 39.5, 2.42), mat=mats["brass"], col=col)
    for pi, (py, pz) in enumerate(((38.6, 1.75), (40.5, 2.15), (39.3, 1.72))):
        add_box(f"V_F114_FramedPhoto_{pi}", (0.07, 0.82, 0.62), loc=(11.74, py, pz), mat=mats["walnut"], col=col)
        add_box(f"V_F114_FramedPhotoArt_{pi}", (0.04, 0.68, 0.48), loc=(11.70, py, pz), mat=mats["lcd_dead"], col=col)

    # Dead plants in brass planters by the windows (dusty, brittle leaves)
    for pi, (px, py) in enumerate(((-9.3, 42.8), (9.2, 42.7), (8.8, 23.0))):
        add_cyl(f"V_F114_Planter_{pi}", 0.30, 0.24, 0.48, segs=10, loc=(px, py, 0.24), mat=mats["brass"], col=col)
        add_cyl(f"V_F114_PlantStem_{pi}", 0.035, 0.045, 0.80, segs=6, loc=(px, py, 0.84),
                rot=(0.12 * (pi - 1), 0.1, 0.08), mat=mats["escort_pants"], col=col)
        for li in range(4):
            la = li * 1.35
            add_box(f"V_F114_PlantLeaf_{pi}_{li}", (0.07, 0.46, 0.025),
                    loc=(px + math.cos(la) * 0.20, py + math.sin(la) * 0.20, 1.02 + li * 0.10),
                    rot=(0.55, 0.0, la), mat=mats["curtain_cloth"], col=col)

    # Dead recessed ceiling troffer grid (most panels dark, one half-dead flicker panel near reception)
    for ti, (tx, ty) in enumerate(((-6.5, 26.8), (6.5, 26.8), (-6.5, 31.5), (6.5, 31.5),
                                   (-8.0, 40.6), (8.0, 40.6), (0.0, 32.4), (0.0, 30.8))):
        dm = mats["fluor_dead"] if ti != 0 else mats["fluor_on"]
        add_box(f"V_F114_Troffer_{ti}", (1.35, 0.55, 0.04), loc=(tx, ty, 4.49), mat=dm, col=col)

    # === OPEN PANORAMIC WINDOW BAYS ON BOTH SOUTH (Y=22.0) & NORTH (Y=44.0) SIDES ===
    for side_tag, wy, open_dir in [("South", 22.05, 1.0), ("North", 43.95, -1.0)]:
        # Low knee wall sill & ceiling mullion header
        add_box(f"V_F114_Sill_{side_tag}", (24.0, 0.42, 0.72), loc=(0.0, wy, 0.36), mat=mats["xea_stone"], col=col)
        add_box(f"V_F114_Header_{side_tag}", (24.0, 0.42, 0.52), loc=(0.0, wy, 4.30), mat=mats["dark_metal"], col=col)
        # Vertical window mullions every 3m with several casement windows swung OPEN!
        for mx in range(-12, 13, 3):
            add_box(f"V_F114_Mullion_{side_tag}_{mx}", (0.16, 0.24, 3.45), loc=(mx, wy, 2.40), mat=mats["dark_metal"], col=col)
            if mx < 12:
                # Leave center bays WIDE OPEN (casements angled outward) so violet sunlight streams in!
                if mx in (-6, -3, 0, 3):
                    add_box(f"V_F114_OpenCasement_{side_tag}_{mx}", (0.08, 1.45, 3.15),
                            loc=(mx + 0.12, wy - open_dir * 0.65, 2.38), rot=(0, 0, open_dir * 0.32),
                            mat=mats["car_clean_glass"], col=col)
                else:
                    add_box(f"V_F114_ClosedPane_{side_tag}_{mx}", (2.84, 0.05, 3.30),
                            loc=(mx + 1.5, wy, 2.40), mat=mats["car_clean_glass"], col=col)


# ---------------------------------------------------------------------------
# 4. 74th Floor — Dr. Borisizki Clinic, White Hallway & 6 Containment Capsules
# ---------------------------------------------------------------------------

def build_capsule_patient(prefix, loc, mats, col):
    """Sculpted pale low-poly nude floating human silhouette wearing a dark breathing mask inside a capsule."""
    px, py, pz = loc
    skin = mats["patient_skin"]
    # Drifting weightless torso loft
    torso_rings = [
        ellipse_ring(px, py, pz + 0.85, 0.14, 0.11, segs=10),  # hips
        ellipse_ring(px, py, pz + 1.10, 0.12, 0.09, segs=10),  # waist
        ellipse_ring(px, py - 0.02, pz + 1.40, 0.17, 0.12, segs=10),  # chest
        ellipse_ring(px, py - 0.01, pz + 1.54, 0.07, 0.07, segs=10),  # neck
    ]
    add_loft(f"{prefix}_Body", torso_rings, mat=skin, col=col, smooth=True)
    # Tilted drifting head + dark rubber breathing mask + overhead air hose
    add_shoulder_ball(f"{prefix}_Head", (px, py - 0.03, pz + 1.68), radius=0.11, mat=skin, col=col)
    add_cyl(f"{prefix}_BreathMask", 0.055, 0.042, 0.09, segs=8, loc=(px, py - 0.12, pz + 1.64),
            rot=(math.pi * 0.5 + 0.25, 0, 0), mat=mats["mask_dark"], col=col)
    add_cable(f"{prefix}_MaskHose", [(px, py - 0.16, pz + 1.62), (px + 0.12, py - 0.18, pz + 1.92), (px + 0.06, py, pz + 2.38)],
              radius=0.018, segs=6, steps=12, mat=mats["mask_dark"], col=col)
    # Weightless drifting arms & legs
    for sgn, tag in ((-1, "L"), (1, "R")):
        add_limb_tube(
            f"{prefix}_Arm{tag}",
            [
                (Vector((px + sgn * 0.18, py - 0.02, pz + 1.42)), 0.048),
                (Vector((px + sgn * 0.26, py - 0.08, pz + 1.18)), 0.040),
                (Vector((px + sgn * 0.20, py - 0.16, pz + 0.96)), 0.032),
            ],
            segs=7, mat=skin, col=col, smooth=True
        )
        add_limb_tube(
            f"{prefix}_Leg{tag}",
            [
                (Vector((px + sgn * 0.09, py, pz + 0.86)), 0.064),
                (Vector((px + sgn * 0.11, py - 0.06, pz + 0.52)), 0.050),
                (Vector((px + sgn * 0.09, py + 0.04, pz + 0.18)), 0.038),
            ],
            segs=7, mat=skin, col=col, smooth=True
        )


def build_containment_capsule(idx, loc, state, chart_mat, mats, col):
    """
    Build one of the 6 large purification containment capsules (~3.2m tall).
    state in {'broken', 'empty', 'occupied'}.
    """
    cx, cy, cz = loc
    prefix = f"V_Capsule_{idx}"

    # Heavy circular steel base plinth & upper manifold cap
    add_cyl(f"{prefix}_Base", 0.86, 0.80, 0.42, segs=14, loc=(cx, cy, cz + 0.21), mat=mats["dark_metal"], col=col)
    add_cyl(f"{prefix}_BaseRim", 0.82, 0.82, 0.10, segs=14, loc=(cx, cy, cz + 0.46), mat=mats["brass"], col=col)
    add_cyl(f"{prefix}_TopCap", 0.80, 0.86, 0.46, segs=14, loc=(cx, cy, cz + 3.05), mat=mats["dark_metal"], col=col)
    add_cyl(f"{prefix}_TopRim", 0.82, 0.82, 0.10, segs=14, loc=(cx, cy, cz + 2.78), mat=mats["brass"], col=col)
    # Overhead feed pipe connecting capsule to ceiling manifold
    add_cyl(f"{prefix}_Pipe", 0.12, 0.12, 2.2, segs=8, loc=(cx, cy, cz + 4.30), mat=mats["steel_rust"], col=col)
    # 3 Vertical reinforcement ribs
    for ri in range(3):
        ang = ri * (2.0 * math.pi / 3.0) + math.pi * 0.5
        add_cyl(f"{prefix}_Strut_{ri}", 0.045, 0.045, 2.35, segs=6,
                loc=(cx + math.cos(ang) * 0.78, cy + math.sin(ang) * 0.78, cz + 1.62), mat=mats["steel_brushed"], col=col)

    if state == 'broken':
        # Jagged partial glass shards at base & top + thick amber-brown spill coating the chamber floor!
        add_cyl(f"{prefix}_GlassBot", 0.72, 0.72, 0.48, segs=12, loc=(cx, cy, cz + 0.72), mat=mats["capsule_glass"], col=col, cap_ends=False)
        add_cyl(f"{prefix}_GlassTop", 0.72, 0.72, 0.36, segs=12, loc=(cx, cy, cz + 2.58), mat=mats["capsule_glass"], col=col, cap_ends=False)
        # Organic glossy brownish-amber spill spreading from the broken capsule across the floor!
        spill_dir = 1.0 if cx < 0 else -1.0
        add_cyl(f"{prefix}_SpillCore", 1.25, 1.45, 0.05, segs=12, loc=(cx + spill_dir * 0.55, cy - 0.25, cz + 0.025),
                mat=mats["brown_matter"], col=col, smooth=True)
        add_cyl(f"{prefix}_SpillTrail", 0.85, 1.05, 0.04, segs=10, loc=(cx + spill_dir * 1.95, cy - 0.65, cz + 0.02),
                mat=mats["brown_matter"], col=col, smooth=True)
        add_box(f"{prefix}_BaseSludge", (0.95, 0.95, 0.18), loc=(cx, cy, cz + 0.52), mat=mats["brown_matter"], col=col, bevel=0.06, smooth=True)
        # Dangling snapped breathing hose
        add_cable(f"{prefix}_DeadHose", [(cx, cy, cz + 2.78), (cx + spill_dir * 0.28, cy - 0.22, cz + 1.95), (cx + spill_dir * 0.55, cy - 0.45, cz + 0.72)],
                  radius=0.022, segs=6, steps=12, mat=mats["mask_dark"], col=col)
    elif state == 'empty':
        add_cyl(f"{prefix}_Glass", 0.72, 0.72, 2.30, segs=14, loc=(cx, cy, cz + 1.62), mat=mats["capsule_glass"], col=col, cap_ends=False)
        add_cyl(f"{prefix}_Residue", 0.68, 0.68, 0.08, segs=12, loc=(cx, cy, cz + 0.52), mat=mats["brown_matter"], col=col)
        add_cable(f"{prefix}_EmptyHose", [(cx, cy, cz + 2.78), (cx + 0.08, cy - 0.10, cz + 2.10), (cx - 0.04, cy - 0.12, cz + 1.55)],
                  radius=0.020, segs=6, steps=10, mat=mats["mask_dark"], col=col)
    else:
        # Occupied: Floating nude patient with breathing mask suspended inside translucent amber Tears!
        build_capsule_patient(f"{prefix}_Patient", (cx, cy, cz + 0.58), mats, col)
        add_cyl(f"{prefix}_AmberFluid", 0.68, 0.68, 2.15, segs=14, loc=(cx, cy, cz + 1.62), mat=mats["amber_tears"], col=col)
        add_cyl(f"{prefix}_Glass", 0.73, 0.73, 2.30, segs=14, loc=(cx, cy, cz + 1.62), mat=mats["capsule_glass"], col=col, cap_ends=False)

    # Attached Front Medical Chart Lectern facing center aisle (toward X=0)
    dir_x = 1.0 if cx < 0 else -1.0
    chx, chy = cx + dir_x * 1.05, cy - 0.35
    rot_z = -math.pi * 0.5 if cx < 0 else math.pi * 0.5
    add_cyl(f"V_ChartStand_{idx}", 0.035, 0.035, 1.12, segs=8, loc=(chx, chy, cz + 0.56), mat=mats["steel_brushed"], col=col)
    add_box(f"V_ChartBack_{idx}", (0.44, 0.05, 0.56), loc=(chx, chy, cz + 1.24), rot=(-0.38, 0, rot_z), mat=mats["dark_metal"], col=col)
    add_box(f"V_Chart_{idx}", (0.38, 0.03, 0.48), loc=(chx + dir_x * 0.03, chy, cz + 1.25), rot=(-0.38, 0, rot_z),
            mat=chart_mat, col=col, planar_uv='Y')


def build_violet_floor74(mats, col):
    """
    Build Floor 74 at local Z = 0.0:
      - Area A (Y=20..30): 1953 Doctor's Waiting & Reception Area (Sign-in sheet, Faithful OS Praying-Hands PC,
        Dr. Borisizki notepad, 'The Lord's Tears' binder, sketched crucifix door).
      - Area B (Y=30..44): Uncannily pristine white dust-free hallway + 2 Examination Rooms (empty med cabinets)
        + key-coded steel door with C4 charge.
      - Area C (Y=44..62): Vast Purification Containment Capsule Chamber (6 large capsules + charts).
    """
    # === AREA A: 1953 DOCTOR'S WAITING & RECEPTION AREA (X: -7..+7, Y: 20..30, Z: 0..3.4) ===
    add_box("V_F74_WaitFloor", (14.0, 10.0, 0.24), loc=(0.0, 25.0, -0.12), mat=mats["clinic_floor"], col=col, uv_scale=0.35)
    add_box("V_F74_WaitCeil", (14.0, 10.0, 0.24), loc=(0.0, 25.0, 3.52), mat=mats["clinic_wall"], col=col)
    # South wall split cleanly around the Floor 74 UNIFIED spacious elevator doorway (X: 2.3..4.7)
    add_box("V_F74_WaitWallSL", (9.3, 0.35, 3.5), loc=(-2.35, 20.0, 1.75), mat=mats["clinic_wall"], col=col)
    add_box("V_F74_WaitWallSR", (2.3, 0.35, 3.5), loc=(5.85, 20.0, 1.75), mat=mats["clinic_wall"], col=col)
    add_box("V_F74_WaitWallSTop", (2.6, 0.35, 0.8), loc=(3.5, 20.0, 3.12), mat=mats["clinic_wall"], col=col)
    add_box("V_F74_WaitWallW", (0.35, 10.0, 3.5), loc=(-7.0, 25.0, 1.75), mat=mats["clinic_wall"], col=col)
    add_box("V_F74_WaitWallE", (0.35, 10.0, 3.5), loc=(7.0, 25.0, 1.75), mat=mats["clinic_wall"], col=col)
    # Partition wall at Y=30 with Dr. Borisizki's Doctor's Door opening at X=-0.85..+0.85
    add_box("V_F74_DivL", (6.15, 0.32, 3.5), loc=(-3.92, 30.0, 1.75), mat=mats["clinic_wall"], col=col)
    add_box("V_F74_DivR", (6.15, 0.32, 3.5), loc=(3.92, 30.0, 1.75), mat=mats["clinic_wall"], col=col)
    add_box("V_F74_DivTop", (1.8, 0.32, 1.15), loc=(0.0, 30.0, 2.92), mat=mats["clinic_wall"], col=col)
    # Unified spacious elevator on Floor 74 — IDENTICAL brass portal, doors, cab & OBVIOUS wall keypad!
    build_elevator_unit(
        "V_F74",
        cx=3.5,
        door_y=20.02,
        cab_dir=-1,
        floor_z=0.0,
        mats=mats,
        col=col,
        include_btn74_glow=False,
        door_names=("V_F74_ElevDoorL", "V_F74_ElevDoorR"),
    )
    # Overhead fluorescent tubes
    for fx in (-3.2, 3.2):
        add_box(f"V_F74_WaitFluor_{fx:.1f}", (1.8, 0.38, 0.08), loc=(fx, 25.0, 3.36), mat=mats["fluor_on"], col=col)

    # Waiting room chairs along West wall + brass wall crucifix
    for wy in (22.2, 24.0, 25.8, 27.6):
        add_box(f"V_F74_ChairSeat_{wy:.1f}", (0.56, 0.56, 0.08), loc=(-5.8, wy, 0.44), mat=mats["exam_vinyl"], col=col, bevel=0.02)
        add_box(f"V_F74_ChairBack_{wy:.1f}", (0.08, 0.54, 0.52), loc=(-6.06, wy, 0.72), mat=mats["exam_vinyl"], col=col, bevel=0.02)
        for lx in (-0.22, 0.22):
            for ly in (-0.22, 0.22):
                add_cyl(f"V_F74_ChairLeg_{wy:.1f}_{lx:.1f}_{ly:.1f}", 0.018, 0.018, 0.44, segs=6,
                        loc=(-5.8 + lx, wy + ly, 0.22), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_WallCrossV", (0.06, 0.08, 0.78), loc=(-6.78, 25.0, 2.05), mat=mats["brass"], col=col)
    add_box("V_F74_WallCrossH", (0.06, 0.48, 0.08), loc=(-6.78, 25.0, 2.22), mat=mats["brass"], col=col)

    # Reception Desk (East side, X=3.4, Y=26.2) with all 4 canon hero props!
    add_box("V_F74_Desk", (1.15, 3.4, 0.96), loc=(3.4, 26.2, 0.48), mat=mats["walnut"], col=col, bevel=0.02)
    add_box("V_F74_DeskTop", (1.26, 3.52, 0.06), loc=(3.4, 26.2, 0.99), mat=mats["clinic_floor"], col=col)
    # 1. Powered Faithful OS PC showing Praying Hands & Year Folders + 3-Button Mouse (center button detail!)
    add_box("V_F74_PCStand", (0.18, 0.20, 0.04), loc=(3.48, 26.2, 1.04), mat=mats["dark_metal"], col=col)
    add_box("V_F74_PCFrame", (0.06, 0.58, 0.44), loc=(3.46, 26.2, 1.32), mat=mats["dark_metal"], col=col, bevel=0.01)
    # Rotate Z=pi so planar_uv='X' reads cleanly left-to-right when viewed from -X waiting room!
    add_box("V_F74_PCScreen", (0.02, 0.52, 0.38), loc=(3.42, 26.2, 1.32), rot=(0, 0, math.pi), mat=mats["fos_praying"], col=col, planar_uv='X')
    add_box("V_F74_Keyboard", (0.17, 0.44, 0.014), loc=(3.18, 26.2, 1.028), mat=mats["touch_kbd"], col=col, planar_uv='Z')
    add_box("V_F74_Mouse", (0.11, 0.07, 0.032), loc=(3.18, 26.58, 1.036), mat=mats["steel_brushed"], col=col, bevel=0.012)
    add_box("V_F74_MouseMidBtn", (0.04, 0.018, 0.012), loc=(3.15, 26.58, 1.052), mat=mats["brass"], col=col)
    # 2. 1953 Sign-In Sheet on clipboard
    add_box("V_F74_SignInBoard", (0.28, 0.36, 0.02), loc=(3.06, 25.15, 1.03), rot=(0, 0, 0.16), mat=mats["walnut"], col=col)
    add_box("V_F74_SignInSheet", (0.24, 0.31, 0.01), loc=(3.06, 25.15, 1.045), rot=(0, 0, 0.16), mat=mats["chart_generic"], col=col, planar_uv='Z')
    # 3. Notepad: 'From the desk of Dr. Borisizki, Blessed Purificationist'
    add_box("V_F74_Notepad", (0.20, 0.26, 0.025), loc=(3.14, 27.15, 1.035), rot=(0, 0, -0.22), mat=mats["paper"], col=col)
    # 4. HERO ARTIFACT: 'The Lord's Tears' Ring Binder!
    add_box("V_F74_LordsTearsBinder", (0.30, 0.36, 0.065), loc=(3.10, 27.62, 1.055), rot=(0, 0, 0.12),
            mat=mats["binder_tears"], col=col, bevel=0.01, planar_uv='Z')

    # Doctor's Office Door — PROPERLY HINGED at left edge (-0.81, 30.0, 1.19) with parented front & back brass handles!
    add_box("V_F74_DoctorDoorFrameL", (0.10, 0.38, 2.46), loc=(-0.86, 30.0, 1.23), mat=mats["walnut"], col=col)
    add_box("V_F74_DoctorDoorFrameR", (0.10, 0.38, 2.46), loc=(0.86, 30.0, 1.23), mat=mats["walnut"], col=col)
    add_box("V_F74_DoctorDoorFrameT", (1.82, 0.38, 0.10), loc=(0.0, 30.0, 2.44), mat=mats["walnut"], col=col)
    bm_doc = bmesh.new()
    bmesh.ops.create_cube(bm_doc, size=1.0)
    bmesh.ops.scale(bm_doc, vec=Vector((1.62, 0.08, 2.38)), verts=bm_doc.verts)
    bmesh.ops.translate(bm_doc, verts=bm_doc.verts, vec=Vector((0.81, 0.0, 0.0)))
    doc_door = create_mesh_obj("V_F74_DoctorDoor", bm_doc, mats["borisizki_door"], col, loc=(-0.81, 30.0, 1.19), auto_uv=False)
    # Crisp planar UV on the Y faces so 'DR. BORISIZKI / BLESSED PURIFICATIONIST' reads cleanly!
    bm_uv = bmesh.new()
    bm_uv.from_mesh(doc_door.data)
    uv_layer = bm_uv.loops.layers.uv.verify()
    for face in bm_uv.faces:
        for loop in face.loops:
            v = loop.vert.co
            u = v.x / 1.62
            vv = (v.z + 1.19) / 2.38
            loop[uv_layer].uv = (u, vv)
    bm_uv.to_mesh(doc_door.data)
    bm_uv.free()
    bpy.context.view_layer.update()
    # Parent both front and back brass lever handles + lock plate onto the hinged door so they swing together!
    for h_name, h_sz, h_loc in [
        ("V_F74_DoctorDoorPlateF", (0.07, 0.02, 0.22), (0.62, 29.95, 1.04)),
        ("V_F74_DoctorDoorHandleF", (0.14, 0.06, 0.035), (0.58, 29.91, 1.04)),
        ("V_F74_DoctorDoorPlateB", (0.07, 0.02, 0.22), (0.62, 30.05, 1.04)),
        ("V_F74_DoctorDoorHandleB", (0.14, 0.06, 0.035), (0.58, 30.09, 1.04)),
    ]:
        h_obj = add_box(h_name, h_sz, loc=h_loc, mat=mats["brass"], col=col)
        h_obj.parent = doc_door
        h_obj.matrix_parent_inverse = doc_door.matrix_world.inverted()
    # Dark wood baseboards along waiting room walls
    add_box("V_F74_BaseboardW", (0.06, 10.0, 0.16), loc=(-6.80, 25.0, 0.08), mat=mats["walnut"], col=col)
    add_box("V_F74_BaseboardE", (0.06, 10.0, 0.16), loc=(6.80, 25.0, 0.08), mat=mats["walnut"], col=col)

    # === AREA B: UNCANNY WHITE DUST-FREE HALLWAY & 2 EXAMINATION ROOMS (Y = 30..44) ===
    add_box("V_F74_HallFloor", (14.0, 14.0, 0.24), loc=(0.0, 37.0, -0.12), mat=mats["white_hall"], col=col, uv_scale=0.35)
    add_box("V_F74_HallCeil", (14.0, 14.0, 0.24), loc=(0.0, 37.0, 3.52), mat=mats["white_wall"], col=col)
    add_box("V_F74_OuterWallW", (0.35, 14.0, 3.5), loc=(-7.0, 37.0, 1.75), mat=mats["white_wall"], col=col)
    add_box("V_F74_OuterWallE", (0.35, 14.0, 3.5), loc=(7.0, 37.0, 1.75), mat=mats["white_wall"], col=col)
    # Bright pristine ceiling light strips down white hallway
    for hy in (32.5, 37.0, 41.5):
        add_box(f"V_F74_HallLight_{hy:.1f}", (1.2, 2.2, 0.06), loc=(0.0, hy, 3.38), mat=mats["fluor_on"], col=col)
    # Corridor partition walls with doorways into West & East Examination Rooms (Y=35.5..37.1)
    for sx in (-1.9, 1.9):
        add_box(f"V_F74_CorWallS_{sx:.1f}", (0.24, 5.5, 3.5), loc=(sx, 32.75, 1.75), mat=mats["white_wall"], col=col)
        add_box(f"V_F74_CorWallN_{sx:.1f}", (0.24, 6.9, 3.5), loc=(sx, 40.55, 1.75), mat=mats["white_wall"], col=col)
        add_box(f"V_F74_CorTop_{sx:.1f}", (0.24, 1.6, 1.15), loc=(sx, 36.3, 2.92), mat=mats["white_wall"], col=col)

    # === TWO RICHLY DETAILED CLINICAL EXAMINATION ROOMS (WEST: PURIFICATION PREP, EAST: DR. BORISIZKI'S STUDY) ===
    for sgn, rtag in ((-1, "W"), (1, "E")):
        rx = sgn * 4.5
        # Exam table with crisp paper drape & headrest pillow
        add_box(f"V_F74_ExamBase_{rtag}", (0.88, 1.90, 0.72), loc=(rx, 37.0, 0.36), mat=mats["white_wall"], col=col)
        add_box(f"V_F74_ExamDrawers_{rtag}", (0.90, 0.72, 0.50), loc=(rx, 37.0, 0.36), mat=mats["steel_brushed"], col=col)
        add_box(f"V_F74_ExamPad_{rtag}", (0.94, 1.98, 0.14), loc=(rx, 37.0, 0.78), mat=mats["exam_vinyl"], col=col, bevel=0.03)
        add_box(f"V_F74_ExamPaper_{rtag}", (0.76, 1.65, 0.015), loc=(rx, 37.0, 0.858), mat=mats["paper"], col=col)
        add_box(f"V_F74_ExamPillow_{rtag}", (0.48, 0.30, 0.10), loc=(rx, 37.75, 0.90), mat=mats["white_wall"], col=col, bevel=0.03)

        # Proper 4-Spoke Chrome Rolling Doctor Stool (NO cone leg!)
        sx_st = rx - sgn * 1.15
        sy_st = 35.6
        if rtag == "W":
            add_cyl(f"V_F74_StoolSeat_{rtag}", 0.19, 0.19, 0.07, segs=12, loc=(sx_st, sy_st, 0.54), mat=mats["exam_vinyl"], col=col)
            add_cyl(f"V_F74_StoolPost_{rtag}", 0.026, 0.026, 0.44, segs=8, loc=(sx_st, sy_st, 0.30), mat=mats["steel_brushed"], col=col)
            for sp_a in (0.0, math.pi * 0.5):
                add_box(f"V_F74_StoolBase_{rtag}_{sp_a:.1f}", (0.44, 0.032, 0.032), loc=(sx_st, sy_st, 0.07),
                        rot=(0, 0, sp_a), mat=mats["steel_brushed"], col=col)
        else:
            # Overturned stool in East room (signs of struggle / haste!)
            add_cyl(f"V_F74_StoolSeat_{rtag}", 0.19, 0.19, 0.07, segs=12, loc=(sx_st + 0.15, sy_st - 0.1, 0.20),
                    rot=(1.42, 0.25, 0.4), mat=mats["exam_vinyl"], col=col)
            add_cyl(f"V_F74_StoolPost_{rtag}", 0.026, 0.026, 0.44, segs=8, loc=(sx_st - 0.05, sy_st - 0.22, 0.16),
                    rot=(1.42, 0.25, 0.4), mat=mats["steel_brushed"], col=col)

        # Proper Cylindrical Stainless-Steel Step-On Clinic Trash Can (cylinder + lid + foot pedal, NOT a cone!)
        tx_bin = sgn * 6.32
        ty_bin = 37.8
        add_cyl(f"V_F74_TrashCan_{rtag}", 0.18, 0.17, 0.48, segs=14, loc=(tx_bin, ty_bin, 0.24), mat=mats["steel_brushed"], col=col)
        add_cyl(f"V_F74_TrashLid_{rtag}", 0.19, 0.185, 0.04, segs=14, loc=(tx_bin, ty_bin, 0.50),
                rot=(0.0, sgn * (0.28 if rtag == "E" else 0.0), 0.0), mat=mats["steel_brushed"], col=col)
        add_box(f"V_F74_TrashPedal_{rtag}", (0.10, 0.09, 0.025), loc=(tx_bin - sgn * 0.20, ty_bin, 0.04), mat=mats["dark_metal"], col=col)

        # Overhead Privacy Curtain Track & Half-Drawn Clinical Curtain
        add_cyl(f"V_F74_CurtainRail_{rtag}", 0.015, 0.015, 3.6, segs=6, loc=(rx, 39.2, 2.75),
                rot=(0, math.pi * 0.5, 0), mat=mats["steel_brushed"], col=col)
        add_box(f"V_F74_Curtain_{rtag}", (1.55, 0.04, 2.25), loc=(rx + sgn * 0.85, 39.2, 1.62), mat=mats["curtain_cloth"], col=col)

        # Open EMPTY Wall Medicine Cabinet!
        mx = sgn * 6.65
        add_box(f"V_F74_MedCab_{rtag}", (0.34, 1.15, 0.92), loc=(mx, 39.8, 1.55), mat=mats["steel_brushed"], col=col)
        add_box(f"V_F74_MedCabVoid_{rtag}", (0.26, 1.02, 0.80), loc=(mx - sgn * 0.06, 39.8, 1.55), mat=mats["dark_metal"], col=col)
        add_box(f"V_F74_MedCabDoor_{rtag}", (0.04, 0.52, 0.88), loc=(mx - sgn * 0.32, 39.22, 1.55), rot=(0, 0, sgn * 1.15), mat=mats["white_wall"], col=col)

    # --- WEST EXAM ROOM 01 SPECIFIC PROPS: X-Ray Lightbox, Amber IV Stand, Medical Cart & Scrub Sink ---
    # 1. Glowing Wall-Mounted X-Ray Lightbox (dissolving half-torso radiographs!)
    add_box("V_F74_XrayHousing", (0.14, 1.52, 0.82), loc=(-6.76, 36.2, 1.65), mat=mats["dark_metal"], col=col, bevel=0.015)
    add_box("V_F74_XrayScreen", (0.03, 1.40, 0.70), loc=(-6.68, 36.2, 1.65), rot=(0, 0, math.pi), mat=mats["xray_panel"], col=col, planar_uv='X')
    # 2. Chrome IV Drip Stand w/ Amber Lord's Tears Bag beside West Exam Table
    add_cyl("V_F74_IVPole", 0.018, 0.018, 1.95, segs=8, loc=(-3.65, 38.25, 0.98), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_IVBaseA", (0.48, 0.035, 0.035), loc=(-3.65, 38.25, 0.05), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_IVBaseB", (0.035, 0.48, 0.035), loc=(-3.65, 38.25, 0.05), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_IVBag", (0.14, 0.06, 0.24), loc=(-3.80, 38.25, 1.72), mat=mats["amber_tears"], col=col, bevel=0.02)
    add_cable("V_F74_IVTube", [(-3.80, 38.25, 1.60), (-4.05, 38.0, 1.18), (-4.25, 37.65, 0.88)],
              radius=0.010, segs=6, steps=10, mat=mats["mask_dark"], col=col)
    # 3. Rolling Stainless Medical Cart w/ Amber Specimen Vials & Steel Tray
    add_box("V_F74_MedCartTop", (0.90, 0.56, 0.04), loc=(-5.4, 33.4, 0.84), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_MedCartShelf", (0.86, 0.52, 0.03), loc=(-5.4, 33.4, 0.36), mat=mats["steel_brushed"], col=col)
    for lx in (-0.40, 0.40):
        for ly in (-0.23, 0.23):
            add_cyl(f"V_F74_CartLeg_{lx:.1f}_{ly:.1f}", 0.016, 0.016, 0.84, segs=6,
                    loc=(-5.4 + lx, 33.4 + ly, 0.42), mat=mats["steel_brushed"], col=col)
    for vi in range(4):
        add_cyl(f"V_F74_CartVial_{vi}", 0.028, 0.028, 0.14, segs=8, loc=(-5.68 + vi * 0.11, 33.42, 0.93), mat=mats["amber_tears"], col=col)
    add_box("V_F74_CartClipboard", (0.26, 0.34, 0.02), loc=(-5.10, 33.36, 0.875), rot=(0, 0, 0.22), mat=mats["walnut"], col=col)
    add_box("V_F74_CartPaper", (0.22, 0.29, 0.01), loc=(-5.10, 33.36, 0.89), rot=(0, 0, 0.22), mat=mats["paper"], col=col)
    # 4. Clinical Scrub Sink & Wall Mirror on North Wall of West Room
    add_box("V_F74_SinkCab", (1.25, 0.58, 0.86), loc=(-4.5, 43.35, 0.43), mat=mats["white_wall"], col=col)
    add_box("V_F74_SinkBasin", (0.72, 0.42, 0.06), loc=(-4.5, 43.35, 0.88), mat=mats["steel_brushed"], col=col)
    add_cyl("V_F74_SinkFaucet", 0.02, 0.02, 0.24, segs=6, loc=(-4.5, 43.55, 1.00), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_SinkMirror", (0.95, 0.04, 0.72), loc=(-4.5, 43.72, 1.62), mat=mats["car_clean_glass"], col=col)

    # --- EAST EXAM ROOM 02 SPECIFIC PROPS: Dr. Borisizki's Study Desk, Reel-to-Reel Tape Recorder, Specimen Cabinet & Anatomy Chart ---
    # 1. Dr. Borisizki's Private Desk (South-East corner, X=+5.3, Y=33.0) + Vintage Reel-to-Reel Tape Recorder!
    add_box("V_F74_StudyDesk", (1.55, 0.82, 0.78), loc=(5.3, 33.0, 0.39), mat=mats["walnut"], col=col, bevel=0.02)
    add_box("V_F74_StudyDeskTop", (1.64, 0.90, 0.05), loc=(5.3, 33.0, 0.805), mat=mats["walnut"], col=col)
    # 1953 Reel-to-Reel Clinical Dictation Tape Recorder
    add_box("V_F74_TapeBody", (0.48, 0.34, 0.14), loc=(5.2, 33.05, 0.90), mat=mats["dark_metal"], col=col, bevel=0.012)
    add_cyl("V_F74_TapeReelL", 0.095, 0.095, 0.025, segs=12, loc=(5.07, 33.08, 0.985), mat=mats["steel_brushed"], col=col)
    add_cyl("V_F74_TapeReelR", 0.095, 0.095, 0.025, segs=12, loc=(5.33, 33.08, 0.985), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_TapeLED", (0.03, 0.03, 0.025), loc=(5.38, 32.92, 0.96), mat=mats["red_led"], col=col)
    # Warm Brass Banker's Desk Lamp
    add_cyl("V_F74_LampBase", 0.09, 0.10, 0.04, segs=10, loc=(5.85, 33.15, 0.85), mat=mats["brass"], col=col)
    add_cyl("V_F74_LampStem", 0.015, 0.015, 0.36, segs=6, loc=(5.85, 33.15, 1.03), mat=mats["brass"], col=col)
    add_box("V_F74_LampShade", (0.24, 0.14, 0.09), loc=(5.80, 33.10, 1.22), rot=(0.25, 0, -0.3), mat=mats["exam_vinyl"], col=col, bevel=0.02)
    # 2. Tall Hollow Glass-Front Steel Specimen Cabinet on North Wall stocked with VISIBLE glowing Amber Tears jars!
    #    Built as real panels (not a solid box) so the jars sit clearly on shelves behind the glass.
    add_box("V_F74_SpecCabBack", (1.65, 0.07, 2.15), loc=(4.6, 43.595, 1.075), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_SpecCabSideL", (0.08, 0.56, 2.15), loc=(3.81, 43.35, 1.075), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_SpecCabSideR", (0.08, 0.56, 2.15), loc=(5.39, 43.35, 1.075), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_SpecCabTop", (1.65, 0.56, 0.08), loc=(4.6, 43.35, 2.11), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_SpecCabBottom", (1.65, 0.56, 0.08), loc=(4.6, 43.35, 0.04), mat=mats["steel_brushed"], col=col)
    add_box("V_F74_SpecCabGlowStrip", (1.28, 0.05, 0.025), loc=(4.6, 43.44, 2.055), mat=mats["btn_74_glow"], col=col)
    for shelf_i, sy_sh in enumerate((0.65, 1.18, 1.68)):
        add_box(f"V_F74_SpecShelf_{shelf_i}", (1.46, 0.50, 0.03), loc=(4.6, 43.32, sy_sh), mat=mats["steel_brushed"], col=col)
        jar_z = sy_sh + 0.15
        for ji in range(3):
            jx = 4.10 + ji * 0.50
            add_cyl(f"V_F74_SpecJar_{shelf_i}_{ji}", 0.088, 0.088, 0.26, segs=12,
                    loc=(jx, 43.30, jar_z), mat=mats["amber_tears"], col=col)
            add_cyl(f"V_F74_SpecJarLid_{shelf_i}_{ji}", 0.066, 0.092, 0.045, segs=12,
                    loc=(jx, 43.30, jar_z + 0.145), mat=mats["brass"], col=col)
            add_box(f"V_F74_SpecJarLabel_{shelf_i}_{ji}", (0.105, 0.012, 0.085),
                    loc=(jx, 43.205, jar_z + 0.015), mat=mats["paper"], col=col)
    add_box("V_F74_SpecGlass", (1.50, 0.03, 1.90), loc=(4.6, 43.04, 1.10), mat=mats["capsule_glass"], col=col)
    add_box("V_F74_SpecHandle", (0.06, 0.05, 0.34), loc=(5.26, 43.00, 1.12), mat=mats["brass"], col=col, bevel=0.01)
    # 3. Wall 'STAGE II BLESSED PURIFICATION' Anatomy Chart on East Wall
    add_box("V_F74_AnatomyPoster", (0.03, 0.92, 1.32), loc=(6.76, 36.2, 1.65), mat=mats["anatomy_poster"], col=col, planar_uv='X')
    # 4. Eerie dark amber-brown hand-drag smear on East Exam Table vinyl
    add_box("V_F74_ExamSmear", (0.42, 0.65, 0.012), loc=(4.45, 36.65, 0.868), rot=(0, 0, 0.35), mat=mats["brown_matter"], col=col)

    # Key-Coded Security Door at end of hallway (Y = 44.0) — warped shut, forced open by the escort (no C4)
    add_box("V_F74_EndWallL", (5.1, 0.45, 3.5), loc=(-4.45, 44.0, 1.75), mat=mats["white_wall"], col=col)
    add_box("V_F74_EndWallR", (5.1, 0.45, 3.5), loc=(4.45, 44.0, 1.75), mat=mats["white_wall"], col=col)
    add_box("V_F74_EndWallTop", (3.8, 0.45, 1.10), loc=(0.0, 44.0, 2.95), mat=mats["white_wall"], col=col)
    add_box("V_F74_KeyCodeDoor", (1.82, 0.14, 2.42), loc=(0.0, 44.0, 1.21), mat=mats["steel_brushed"], col=col, bevel=0.015)
    add_box("V_F74_KeyPad", (0.16, 0.05, 0.26), loc=(1.12, 43.76, 1.32), mat=mats["elev_keypad"], col=col, planar_uv='Y')
    # Warped/buckled door seam + old pry bar jammed in the jamb (explains why the door is stuck without explosives)
    add_box("V_F74_DoorPryBar", (0.05, 0.55, 0.04), loc=(0.98, 43.78, 1.18), rot=(0.18, 0.0, 0.35),
            mat=mats["steel_rust"], col=col)

    # === AREA C: VAST CONTAINMENT CAPSULE CHAMBER (X: -11.5..+11.5, Y: 44.2..62.5, Z: 0..5.4) ===
    add_box("V_F74_ChamberFloor", (23.0, 18.6, 0.28), loc=(0.0, 53.4, -0.14), mat=mats["chamber_floor"], col=col, uv_scale=0.30)
    add_box("V_F74_ChamberCeil", (23.0, 18.6, 0.30), loc=(0.0, 53.4, 5.45), mat=mats["chamber_wall"], col=col, uv_scale=0.20)
    add_box("V_F74_ChamberWallN", (23.0, 0.45, 5.5), loc=(0.0, 62.6, 2.70), mat=mats["chamber_wall"], col=col, uv_scale=0.22)
    add_box("V_F74_ChamberWallW", (0.45, 18.6, 5.5), loc=(-11.5, 53.4, 2.70), mat=mats["chamber_wall"], col=col, uv_scale=0.22)
    add_box("V_F74_ChamberWallE", (0.45, 18.6, 5.5), loc=(11.5, 53.4, 2.70), mat=mats["chamber_wall"], col=col, uv_scale=0.22)
    add_box("V_F74_ChamberWallSL", (10.5, 0.45, 5.5), loc=(-6.25, 44.25, 2.70), mat=mats["chamber_wall"], col=col, uv_scale=0.22)
    add_box("V_F74_ChamberWallSR", (10.5, 0.45, 5.5), loc=(6.25, 44.25, 2.70), mat=mats["chamber_wall"], col=col, uv_scale=0.22)
    add_box("V_F74_ChamberWallSTop", (2.2, 0.45, 3.0), loc=(0.0, 44.25, 3.95), mat=mats["chamber_wall"], col=col, uv_scale=0.22)

    # Central floor drainage grate & overhead fluid manifold pipe rails
    add_box("V_F74_DrainGrate", (1.2, 14.5, 0.03), loc=(0.0, 53.5, 0.015), mat=mats["dark_metal"], col=col)
    for mx in (-5.2, 5.2):
        add_cyl(f"V_F74_ManifoldMain_{mx:.1f}", 0.20, 0.20, 17.5, segs=10,
                loc=(mx, 53.5, 4.95), rot=(math.pi * 0.5, 0, 0), mat=mats["steel_rust"], col=col)
    for cy_beam in (48.5, 53.5, 58.5):
        add_box(f"V_F74_CeilRib_{cy_beam:.1f}", (22.6, 0.48, 0.42), loc=(0.0, cy_beam, 5.15), mat=mats["expressway_conc"], col=col)

    # === 6 LARGE CONTAINMENT CAPSULES (2 Broken + 1 Empty + 3 Occupied with Floating Masked Humans!) ===
    capsule_specs = [
        (1, (-4.8, 50.0, 0.0), 'broken', mats["chart_generic"]),
        (2, (4.8, 50.0, 0.0), 'broken', mats["chart_generic"]),
        (3, (-5.2, 55.0, 0.0), 'empty', mats["chart_generic"]),
        (4, (5.2, 55.0, 0.0), 'occupied', mats["chart_mczirka"]),
        (5, (-5.2, 60.0, 0.0), 'occupied', mats["chart_farafan"]),
        (6, (5.2, 60.0, 0.0), 'occupied', mats["chart_generic"]),
    ]
    for cid, cloc, cstate, cmat in capsule_specs:
        build_containment_capsule(cid, cloc, cstate, cmat, mats, col)


# ---------------------------------------------------------------------------
# 5. 1974 Foundation Armed Escort Agent (04a-art-direction-spec.md Compliant)
# ---------------------------------------------------------------------------

def build_violet_escort(mats, col):
    """
    Build the 1974 Foundation Armed Escort Agent (4-person squad model).
    Strict 04a-art-direction-spec.md fidelity:
      - Cold War steel M1-style surplus helmet over khaki-olive rubber hood-mask
        with twin round brass eyepieces, dark rubber snout, brass voice grille & side filter canister.
      - Dark charcoal-olive waxed-canvas field jacket, heavy leather webbing/pouches,
        wireless video transmitter backpack with whip antenna & red REC tally LED.
      - Chunky 1960s/70s wood-and-steel automatic battle rifle (FAL/M14 silhouette).
      - Articulated named parts so Three.js can animate walking, aiming, planting C4, and firing!
    """
    # Legs (boots + wool trousers)
    for side, sx in (("L", -0.13), ("R", 0.13)):
        add_box(f"V_Escort_Boot_{side}", (0.11, 0.24, 0.12), loc=(sx, -0.04, 0.06), mat=mats["leather"], col=col, bevel=0.015)
        add_limb_tube(
            f"V_Escort_Leg{side}",
            [
                (Vector((sx, 0.0, 0.12)), 0.068, 0.072),
                (Vector((sx, -0.02, 0.48)), 0.076, 0.080),
                (Vector((sx, 0.0, 0.86)), 0.090, 0.092),
            ],
            segs=8, mat=mats["escort_pants"], col=col
        )

    # Torso: dark slate-olive field parka + leather ammo webbing + wireless transmitter backpack
    torso_rings = [
        ellipse_ring(0.0, 0.0, 0.68, 0.24, 0.18, segs=12),
        ellipse_ring(0.0, 0.0, 0.94, 0.21, 0.15, segs=12),
        ellipse_ring(0.0, -0.01, 1.20, 0.22, 0.16, segs=12),
        ellipse_ring(0.0, -0.01, 1.39, 0.24, 0.15, segs=12),
        ellipse_ring(0.0, 0.0, 1.47, 0.14, 0.11, segs=12),
    ]
    add_loft("V_Escort_Torso", torso_rings, mat=mats["escort_jacket"], col=col, uv_scale=1.6)
    add_cyl("V_Escort_Belt", 0.21, 0.21, 0.07, segs=12, loc=(0, 0, 0.96), mat=mats["leather"], col=col)
    for px in (-0.14, -0.05, 0.05, 0.14):
        add_box(f"V_Escort_AmmoPouch_{px:.2f}", (0.065, 0.05, 0.13), loc=(px, -0.18, 0.96), mat=mats["leather"], col=col, bevel=0.008)
    for sx in (-0.11, 0.11):
        add_box(f"V_Escort_WebStrap_{sx:.2f}", (0.045, 0.03, 0.44), loc=(sx, -0.155, 1.20), mat=mats["leather"], col=col)

    # 1974 Wireless Video Transmitter Pack + Whip Antenna + Shoulder Wireless Camera!
    add_box("V_Escort_RadioPack", (0.28, 0.16, 0.36), loc=(0, 0.23, 1.20), mat=mats["receiver_olive"], col=col, bevel=0.02)
    add_cyl("V_Escort_WhipAnt", 0.007, 0.003, 0.86, segs=6, loc=(-0.12, 0.24, 1.80), rot=(0.06, -0.06, 0), mat=mats["brass"], col=col)
    add_box("V_Escort_ShoulderCam", (0.085, 0.20, 0.10), loc=(0.20, -0.02, 1.52), mat=mats["dark_metal"], col=col, bevel=0.01)
    add_cyl("V_Escort_CamLens", 0.032, 0.036, 0.055, segs=10, loc=(0.20, -0.13, 1.52), rot=(math.pi * 0.5, 0, 0), mat=mats["brass"], col=col)
    add_box("V_Escort_CamREC", (0.02, 0.02, 0.02), loc=(0.24, -0.11, 1.555), mat=mats["red_led"], col=col)

    # Head: Vintage rubber hood-mask + twin round brass eyepieces + snout + Cold War steel M1 surplus helmet!
    hood_rings = [
        ellipse_ring(0, 0.0, 1.49, 0.075, 0.080, segs=12),
        ellipse_ring(0, -0.015, 1.58, 0.095, 0.110, segs=12),
        ellipse_ring(0, -0.010, 1.67, 0.105, 0.116, segs=12),
        ellipse_ring(0, 0.0, 1.76, 0.095, 0.104, segs=12),
    ]
    add_loft("V_Escort_Head", hood_rings, mat=mats["mask_rubber"], col=col, uv_scale=2.2)
    for gx in (-0.050, 0.050):
        yaw = -0.24 if gx < 0 else 0.24
        add_cyl(f"V_Escort_EyeRim_{gx:.2f}", 0.042, 0.043, 0.042, segs=12, loc=(gx, -0.112, 1.655),
                rot=(math.pi * 0.5 + 0.06, 0, yaw), mat=mats["brass"], col=col)
        add_cyl(f"V_Escort_EyeLens_{gx:.2f}", 0.033, 0.033, 0.046, segs=12, loc=(gx, -0.114, 1.655),
                rot=(math.pi * 0.5 + 0.06, 0, yaw), mat=mats["goggle_lens"], col=col)
    add_limb_tube(
        "V_Escort_Snout",
        [
            (Vector((0.0, -0.08, 1.59)), 0.052),
            (Vector((0.0, -0.15, 1.56)), 0.042),
            (Vector((0.0, -0.17, 1.52)), 0.034),
        ],
        segs=8, mat=mats["mask_dark"], col=col
    )
    add_cyl("V_Escort_FilterCan", 0.050, 0.050, 0.11, segs=10, loc=(0.085, -0.165, 1.54),
            rot=(math.pi * 0.5, 0, 0.55), mat=mats["receiver_olive"], col=col)
    # Cold War Surplus Steel M1-Style Dome Helmet (flared brim hugging the brow over the gas mask!)
    helm_rings = [
        ellipse_ring(0, 0.012, 1.685, 0.142, 0.162, segs=14),
        ellipse_ring(0, 0.008, 1.725, 0.136, 0.152, segs=14),
        ellipse_ring(0, 0.004, 1.785, 0.118, 0.130, segs=14),
        ellipse_ring(0, 0.002, 1.835, 0.068, 0.074, segs=14),
    ]
    add_loft("V_Escort_Helmet", helm_rings, mat=mats["escort_helmet"], col=col, uv_scale=2.0)
    # Parka collar & worn leather gloves
    add_torus_ring("V_Escort_Collar", major_r=0.118, minor_r=0.036, major_segs=12, minor_segs=6,
                   loc=(0, 0.0, 1.465), mat=mats["escort_jacket"], col=col)
    add_box("V_Escort_GloveL", (0.08, 0.09, 0.06), loc=(-0.08, -0.36, 1.13), mat=mats["leather"], col=col, bevel=0.012)
    add_box("V_Escort_GloveR", (0.08, 0.09, 0.06), loc=(0.11, -0.25, 1.12), mat=mats["leather"], col=col, bevel=0.012)

    # Arms positioned at low-ready holding the 1960s/70s wood-and-steel automatic battle rifle
    add_shoulder_ball("V_Escort_ShldL", (-0.22, -0.01, 1.35), radius=0.075, mat=mats["escort_jacket"], col=col)
    add_shoulder_ball("V_Escort_ShldR", (0.22, -0.01, 1.35), radius=0.075, mat=mats["escort_jacket"], col=col)
    add_limb_tube(
        "V_Escort_ArmL",
        [
            (Vector((-0.22, -0.01, 1.35)), 0.068),
            (Vector((-0.25, -0.14, 1.12)), 0.058),
            (Vector((-0.08, -0.34, 1.13)), 0.048),
        ],
        segs=8, mat=mats["escort_jacket"], col=col
    )
    add_limb_tube(
        "V_Escort_ArmR",
        [
            (Vector((0.22, -0.01, 1.35)), 0.068),
            (Vector((0.24, -0.12, 1.10)), 0.058),
            (Vector((0.12, -0.24, 1.12)), 0.048),
        ],
        segs=8, mat=mats["escort_jacket"], col=col
    )
    # 1960s/70s Automatic Service Rifle (FAL / M14 silhouette — wood stock & handguard, dark steel receiver & mag)
    add_box("V_Escort_RifleStock", (0.045, 0.28, 0.11), loc=(0.14, -0.12, 1.14), rot=(0.06, 0, 0.42), mat=mats["rifle_wood"], col=col, bevel=0.008)
    add_box("V_Escort_RifleRec", (0.052, 0.34, 0.085), loc=(0.03, -0.34, 1.16), rot=(0, 0, 0.42), mat=mats["dark_metal"], col=col, bevel=0.006)
    add_box("V_Escort_RifleMag", (0.038, 0.085, 0.19), loc=(0.01, -0.38, 1.04), rot=(-0.14, 0, 0.42), mat=mats["dark_metal"], col=col)
    add_box("V_Escort_RifleHand", (0.048, 0.24, 0.062), loc=(-0.09, -0.56, 1.17), rot=(0, 0, 0.42), mat=mats["rifle_wood"], col=col, bevel=0.008)
    add_cyl("V_Escort_RifleBarrel", 0.015, 0.014, 0.42, segs=8, loc=(-0.21, -0.78, 1.18), rot=(math.pi * 0.5, 0, 0.42), mat=mats["dark_metal"], col=col)


# ---------------------------------------------------------------------------
# 6. Colossal Faceless Expressway Crawling Torso Unclean (3-Seg Elastic Arms + Dripping Gel)
# ---------------------------------------------------------------------------

def build_violet_unclean_torso(mats, col):
    """
    Colossal faceless half-body crawling Torso Unclean for the elevated expressway climax.
    Centered at (0, 0, 0), facing +Y in Blender (-Z in Three.js).
    Includes:
      - V_Unclean_Torso: massive hunched upper torso ending abruptly with zero hips/legs
      - V_Unclean_Head: featureless oval cranium pivoted at neck (tilts up to bellow, descends on victim)
      - V_Unclean_Arm{Left,Right}_{Upper,Fore,Hand}: 3-segment elastic arms capable of stretching
        down from the 13.5m expressway to street level!
      - V_Unclean_GelDrip_0..5: glossy brown gel droplets dripping beneath chest & forearms.
    """
    skin = mats["unclean_skin"]
    torso_rings = [
        ellipse_ring(0.0, -4.4, 0.5, 3.1, 2.1, segs=14, tilt_x=0.45),
        ellipse_ring(0.0, -2.8, 2.7, 4.3, 3.0, segs=14, tilt_x=0.38),
        ellipse_ring(0.0, -1.0, 5.6, 5.4, 3.6, segs=14, tilt_x=0.28),
        ellipse_ring(0.0, 0.9, 8.9, 6.4, 4.1, segs=14, tilt_x=0.18),
        ellipse_ring(0.0, 1.9, 11.3, 4.8, 3.2, segs=14, tilt_x=0.10),
        ellipse_ring(0.0, 2.3, 12.5, 2.4, 2.1, segs=14, tilt_x=0.05),
    ]
    add_loft("V_Unclean_Torso", torso_rings, mat=skin, col=col, smooth=True, uv_scale=0.18)

    # Featureless oval Head pivoted at neck (0, 2.4, 12.5)
    bm_h = bmesh.new()
    bmesh.ops.create_uvsphere(bm_h, u_segments=16, v_segments=12, radius=1.0)
    bmesh.ops.scale(bm_h, vec=Vector((2.15, 2.55, 3.0)), verts=bm_h.verts)
    bmesh.ops.translate(bm_h, verts=bm_h.verts, vec=Vector((0.0, 1.0, 1.85)))
    create_mesh_obj("V_Unclean_Head", bm_h, skin, col, loc=(0.0, 2.4, 12.5), smooth=True, uv_scale=0.22)

    # 3-Segment Articulated Elastic Arms (origin at shoulder -> elbow -> wrist for seamless Three.js stretching!)
    for sgn, side in ((-1, "Left"), (1, "Right")):
        u_rings = [
            ellipse_ring(0, 0.0, 0, 1.85, 1.85, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 4.0, -1.0, 1.40, 1.40, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 8.0, -2.0, 1.20, 1.20, segs=10, tilt_x=math.pi * 0.5),
        ]
        add_loft(f"V_Unclean_Arm{side}_Upper", u_rings, mat=skin, col=col, loc=(sgn * 6.0, 1.0, 9.2), smooth=True, uv_scale=0.22)
        f_rings = [
            ellipse_ring(0, 0.0, 0, 1.18, 1.18, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 4.5, -1.4, 0.96, 0.96, segs=10, tilt_x=math.pi * 0.5),
            ellipse_ring(0, 9.0, -2.8, 0.88, 0.88, segs=10, tilt_x=math.pi * 0.5),
        ]
        add_loft(f"V_Unclean_Arm{side}_Fore", f_rings, mat=skin, col=col, loc=(sgn * 6.0, 9.0, 7.2), smooth=True, uv_scale=0.22)
        # Elongated grasping palm/fingers
        add_box(f"V_Unclean_Arm{side}_Hand", (2.1, 2.6, 0.95), loc=(sgn * 6.0, 19.0, 4.2), mat=skin, col=col, bevel=0.28, smooth=True)

    # Dripping Brown Gel Globs clinging beneath chest & shoulders (canon detail!)
    drip_locs = [(-2.6, 1.5, 4.2), (0.4, 2.4, 3.4), (2.8, 1.2, 4.8), (-5.8, 6.2, 6.8), (5.8, 6.5, 6.5), (0.0, 3.2, 1.8)]
    for di, (dx, dy, dz) in enumerate(drip_locs):
        add_cyl(f"V_Unclean_GelDrip_{di}", 0.55, 0.14, 2.2, segs=8, loc=(dx, dy, dz), mat=mats["brown_matter"], col=col, smooth=True)


# ---------------------------------------------------------------------------
# EEVEE Preview Lighting & Atmosphere (Preview_Only collection, never exported!)
# ---------------------------------------------------------------------------

def build_preview_stage(mats, col_prev):
    """Add eerie violet overcast sky, sun, interior lights, and preview-only peering Watcher face."""
    scene = bpy.context.scene
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        # Pale violet-gray overcast downtown daylight (world light, legible urban scale!)
        bg.inputs[0].default_value = (0.34, 0.27, 0.46, 1.0)
        bg.inputs[1].default_value = 1.65

    # Violet-tinted overcast directional sun slicing down the avenue canyon
    add_light("V_Prev_Sun", 'SUN', 3.4, (0.90, 0.80, 1.0), (0, 0, 80), rot=(0.52, 0.18, -0.28), col=col_prev)
    add_light("V_Prev_StreetFill", 'AREA', 2600, (0.80, 0.70, 1.0), (0.0, -4.0, 22.0), rot=(0.15, 0, 0), radius=18.0, col=col_prev)
    add_light("V_Prev_XeaEntryGlow", 'POINT', 140, (0.86, 0.82, 0.96), (0.0, 23.2, 3.0), radius=0.8, col=col_prev)
    add_light("V_Prev_ExpresswayKey", 'AREA', 3800, (0.86, 0.74, 1.0), (0.0, -18.0, 26.0), rot=(-0.65, 0, 0), radius=16.0, col=col_prev)

    # Dedicated clean 3-point hero lighting for Escort Agent study
    add_light("V_Prev_EscortKey", 'POINT', 145, (0.92, 0.88, 1.0), (-2.9, -12.6, 2.0), radius=0.6, col=col_prev)
    add_light("V_Prev_EscortRim", 'POINT', 90, (0.76, 0.62, 1.0), (-0.2, -9.2, 2.2), radius=0.4, col=col_prev)

    # Inside Immaculate 4th Car: crisp interior fill + eerie peering Watcher silhouette right outside passenger window!
    rot_c = -0.26
    cr, sr = math.cos(rot_c), math.sin(rot_c)
    def car_w(lx, ly, lz):
        return (4.2 + lx * cr - ly * sr, 4.6 + lx * sr + ly * cr, lz)
    add_light("V_Prev_CarDashLight", 'POINT', 42, (0.86, 0.82, 1.0), car_w(-0.15, 0.15, 1.32), radius=0.35, col=col_prev)
    add_shoulder_ball("V_Prev_CarWatcherHead", car_w(1.08, 0.35, 1.18), radius=0.145, mat=mats["watcher_void"], col=col_prev)
    add_box("V_Prev_CarWatcherShoulders", (0.36, 0.24, 0.56), loc=car_w(1.16, 0.35, 0.82), rot=(0, 0, rot_c), mat=mats["watcher_void"], col=col_prev, bevel=0.06)
    add_light("V_Prev_CarWatcherRim", 'POINT', 65, (0.86, 0.76, 1.0), car_w(1.55, 0.85, 1.48), radius=0.35, col=col_prev)

    # Lobby chiaroscuro lighting
    add_light("V_Prev_LobbyMain", 'POINT', 380, (0.90, 0.86, 0.98), (0.0, 32.5, 4.4), radius=1.5, col=col_prev)
    add_light("V_Prev_LobbyDeskKey", 'POINT', 120, (0.84, 0.78, 1.0), (0.5, 34.5, 2.6), radius=0.8, col=col_prev)
    add_light("V_Prev_ElevShaftCold", 'POINT', 110, (0.68, 0.62, 0.88), (-3.0, 41.8, 2.2), radius=0.5, col=col_prev)
    add_light("V_Prev_ElevCabWarm", 'POINT', 125, (1.0, 0.92, 0.78), (3.0, 42.3, 2.55), radius=0.4, col=col_prev)

    # Floor 114 (mounted at Z = 82.0 during preview!)
    add_light("V_Prev_F114_WindowSun", 'AREA', 900, (0.92, 0.82, 1.0), (0.0, 20.5, 84.8), rot=(1.25, 0, 0), radius=12.0, col=col_prev)
    add_light("V_Prev_F114_LoungeFill", 'POINT', 260, (0.82, 0.76, 0.96), (-2.0, 31.5, 85.8), radius=1.5, col=col_prev)
    add_light("V_Prev_F114_SkylineFill", 'AREA', 12000, (0.86, 0.74, 1.0), (0.0, -10.0, 92.0), rot=(1.3, 0, 0), radius=30.0, col=col_prev)

    # Floor 74 (mounted at Z = 40.0 during preview!)
    add_light("V_Prev_F74_Wait1", 'POINT', 210, (0.94, 0.96, 0.90), (-0.6, 25.0, 43.0), radius=0.9, col=col_prev)
    add_light("V_Prev_F74_PCGlow", 'POINT', 32, (0.96, 0.84, 0.62), (2.7, 26.2, 41.5), radius=0.25, col=col_prev)
    add_light("V_Prev_F74_Hall", 'POINT', 190, (0.98, 0.99, 1.0), (0.0, 36.5, 43.1), radius=0.8, col=col_prev)
    add_light("V_Prev_F74_Chamber1", 'POINT', 340, (0.88, 0.90, 0.84), (0.0, 49.0, 44.6), radius=1.4, col=col_prev)
    add_light("V_Prev_F74_Chamber2", 'POINT', 320, (0.96, 0.74, 0.40), (0.0, 58.0, 44.6), radius=1.4, col=col_prev)
    for cx, cy in [(5.2, 55.0), (-5.2, 60.0), (5.2, 60.0)]:
        add_light(f"V_Prev_CapGlow_{cx:.1f}_{cy:.1f}", 'POINT', 58, (1.0, 0.66, 0.22), (cx, cy, 41.8), radius=0.5, col=col_prev)


def main():
    reset_scene()
    mats = build_violet_materials()

    col_street = make_collection("Violet_Street")
    col_lobby = make_collection("Violet_Lobby")
    col_f114 = make_collection("Violet_Floor114")
    col_f74 = make_collection("Violet_Floor74")
    col_escort = make_collection("Violet_Escort")
    col_unclean = make_collection("Violet_Unclean_Torso")
    col_prev = make_collection("Preview_Only")

    print("[VIOLET] Building Downtown Street, 4 Streamlined Cars, Skyscrapers & Expressway...")
    build_violet_street(mats, col_street)
    ensure_collection_vcol(col_street, z_min=0.0, z_max=18.0, bottom_mul=0.68, top_mul=1.0)

    print("[VIOLET] Building X.E.A. Research Partners Inc. Lobby & Twin Elevators...")
    build_violet_lobby(mats, col_lobby)
    ensure_collection_vcol(col_lobby, z_min=0.0, z_max=5.0, bottom_mul=0.62, top_mul=1.0)

    print("[VIOLET] Building 114th Floor Dusty Lounge & 60\" LCD TV...")
    build_violet_floor114(mats, col_f114)
    ensure_collection_vcol(col_f114, z_min=0.0, z_max=4.6, bottom_mul=0.65, top_mul=1.0)

    print("[VIOLET] Building 74th Floor Dr. Borisizki Clinic & 6 Containment Capsules...")
    build_violet_floor74(mats, col_f74)
    ensure_collection_vcol(col_f74, z_min=0.0, z_max=5.4, bottom_mul=0.72, top_mul=1.0)

    print("[VIOLET] Building 1974 Foundation Armed Escort Agent...")
    build_violet_escort(mats, col_escort)
    ensure_collection_vcol(col_escort, z_min=0.0, z_max=1.88, bottom_mul=0.58, top_mul=1.0)
    escort_arm = create_humanoid_armature("EscortArmature", col_escort)
    skin_escort_collection(col_escort, escort_arm)
    bake_escort_animations(escort_arm)

    print("[VIOLET] Building Colossal Expressway Crawling Torso Unclean...")
    build_violet_unclean_torso(mats, col_unclean)
    ensure_collection_vcol(col_unclean, z_min=0.0, z_max=15.0, bottom_mul=0.64, top_mul=1.0)

    # Export clean GLBs BEFORE repositioning collections for EEVEE preview shots!
    os.makedirs(ASSETS_DIR, exist_ok=True)
    os.makedirs(PUBLIC_MODELS_DIR, exist_ok=True)
    os.makedirs(BLEND_DIR, exist_ok=True)

    exports = [
        (col_street, "violet_street.glb", False),
        (col_lobby, "violet_lobby.glb", False),
        (col_f114, "violet_floor114.glb", False),
        (col_f74, "violet_floor74.glb", False),
        (col_escort, "violet_escort.glb", True),
        (col_unclean, "violet_unclean_torso.glb", False),
    ]
    for col, fname, is_rigged in exports:
        out_assets = os.path.join(ASSETS_DIR, fname)
        out_public = os.path.join(PUBLIC_MODELS_DIR, fname)
        if is_rigged:
            export_rigged_collection_glb(col, out_assets)
        else:
            export_collection_glb(col, out_assets)
        shutil.copy2(out_assets, out_public)
        print(f"[COPIED] {out_public}")

    # Reposition Floor 114 -> Z=82.0, Floor 74 -> Z=40.0, Escort -> (-1.6, -10.5, 0), Unclean -> Expressway (0, -36, 14.5)
    # so the master .blend & all 8 EEVEE renders show every space in proper architectural context!
    for o in col_f114.all_objects:
        o.location = o.location + Vector((0.0, 0.0, 82.0))
    for o in col_f74.all_objects:
        o.location = o.location + Vector((0.0, 0.0, 40.0))
    escort_arm.location = escort_arm.location + Vector((-1.4, -10.5, 0.0))
    # Place Unclean perched dramatically on the raised South expressway with CONNECTED elastic arms reaching down!
    for o in col_unclean.all_objects:
        o.location = o.location + Vector((0.0, -36.0, 14.5))
    # Pose Right arm stretching cleanly downward over the expressway parapet toward the street (connected at shoulder & elbow!)
    arm_ru = bpy.data.objects.get("V_Unclean_ArmRight_Upper")
    arm_rf = bpy.data.objects.get("V_Unclean_ArmRight_Fore")
    arm_rh = bpy.data.objects.get("V_Unclean_ArmRight_Hand")
    if arm_ru and arm_rf and arm_rh:
        arm_ru.rotation_euler = Euler((-0.42, 0.0, -0.18), 'XYZ')
        # Compute exact elbow world position from rotated upper arm end (0, 8.0, -2.0)
        elbow_r = arm_ru.location + (arm_ru.rotation_euler.to_matrix() @ Vector((0.0, 8.0, -2.0)))
        arm_rf.location = elbow_r
        arm_rf.rotation_euler = Euler((-0.95, 0.0, -0.18), 'XYZ')
        arm_rf.scale = Vector((1.0, 1.38, 1.0))  # elastic stretch!
        wrist_r = elbow_r + (arm_rf.rotation_euler.to_matrix() @ Vector((0.0, 9.0 * 1.38, -2.8)))
        arm_rh.location = wrist_r
        arm_rh.rotation_euler = Euler((-0.95, 0.0, -0.18), 'XYZ')
    # Pose Left arm gripping the expressway parapet ledge firmly
    arm_lu = bpy.data.objects.get("V_Unclean_ArmLeft_Upper")
    arm_lf = bpy.data.objects.get("V_Unclean_ArmLeft_Fore")
    arm_lh = bpy.data.objects.get("V_Unclean_ArmLeft_Hand")
    if arm_lu and arm_lf and arm_lh:
        arm_lu.rotation_euler = Euler((-0.26, 0.0, 0.22), 'XYZ')
        elbow_l = arm_lu.location + (arm_lu.rotation_euler.to_matrix() @ Vector((0.0, 8.0, -2.0)))
        arm_lf.location = elbow_l
        arm_lf.rotation_euler = Euler((-0.55, 0.0, 0.22), 'XYZ')
        wrist_l = elbow_l + (arm_lf.rotation_euler.to_matrix() @ Vector((0.0, 9.0, -2.8)))
        arm_lh.location = wrist_l
        arm_lh.rotation_euler = Euler((-0.55, 0.0, 0.22), 'XYZ')
    # Tilt featureless head skyward mid-bellow!
    u_head = bpy.data.objects.get("V_Unclean_Head")
    if u_head:
        u_head.rotation_euler = Euler((0.28, 0.0, 0.10), 'XYZ')

    blend_path = os.path.join(BLEND_DIR, "violet_test.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print(f"[SAVED] {blend_path}")

    if DO_RENDERS:
        print("[VIOLET] Setting up EEVEE preview stage & rendering 8 design shots...")
        build_preview_stage(mats, col_prev)

        # 1. Downtown Street Canyon + 4 Streamlined Cars + Wireless Receiver + X.E.A. Facade
        render_shot(
            os.path.join(RENDER_DIR, "01_downtown_street_cars.png"),
            cam_loc=(-1.2, -16.5, 2.4),
            target=(0.6, 12.0, 4.8),
            lens=24.0,
        )
        # 1b. Close-Up 3/4 Study of the New Streamlined 1950s Jet-Age Cars (Clean + Dirty)
        render_shot(
            os.path.join(RENDER_DIR, "01b_cars_closeup.png"),
            cam_loc=(-0.6, 0.4, 1.45),
            target=(4.2, 4.6, 0.72),
            lens=34.0,
        )
        # 2. Inside Immaculate 4th Car: Driver's Eye View Across Blank 4-GPS Dashboard + Peering Watcher Outside!
        rot_c = -0.26
        cr, sr = math.cos(rot_c), math.sin(rot_c)
        def car_w(lx, ly, lz):
            return (4.2 + lx * cr - ly * sr, 4.6 + lx * sr + ly * cr, lz)
        render_shot(
            os.path.join(RENDER_DIR, "02_car_interior_dashboard.png"),
            cam_loc=car_w(-0.24, -0.02, 1.15),
            target=car_w(0.32, 0.58, 0.96),
            lens=21.0,
        )
        # 3. X.E.A. Corporate Lobby: C-Desk, Glowing Faithful OS Login, Slim Touch Keyboard, Pushed Chair & Twin Elevators!
        render_shot(
            os.path.join(RENDER_DIR, "03_xea_lobby_faithful_os.png"),
            cam_loc=(-4.6, 26.8, 2.25),
            target=(0.35, 35.8, 1.48),
            lens=22.0,
        )
        # 4. 114th Floor Dusty Lounge: Dusty Couches, Dead 60"+ LCD TV & Open Skyline Windows w/ Brown Growths
        render_shot(
            os.path.join(RENDER_DIR, "04_floor114_lounge_skyline.png"),
            cam_loc=(-7.2, 31.8, 84.0),
            target=(1.8, 22.0, 83.2),
            lens=21.0,
        )
        # 5. 74th Floor Clinic Waiting Area: Chairs, Wall Cross, 1953 Sign-In, Faithful OS Praying Hands, Binder & Dr. Borisizki Door
        render_shot(
            os.path.join(RENDER_DIR, "05_floor74_clinic_waiting.png"),
            cam_loc=(-4.4, 22.8, 41.85),
            target=(1.4, 27.6, 41.25),
            lens=20.0,
        )
        # 6. 74th Floor Vast Containment Capsule Chamber: ALL 6 Capsules (2 Foreground Broken Amber-Spill, 1 Empty, 3 Floating Masked Humans)
        render_shot(
            os.path.join(RENDER_DIR, "06_floor74_containment_capsules.png"),
            cam_loc=(0.0, 44.6, 42.35),
            target=(0.0, 55.0, 41.55),
            lens=19.0,
        )
        # 7. Hero Study of 1974 Foundation Armed Escort Agent (Cold War Surplus Gear)
        render_shot(
            os.path.join(RENDER_DIR, "07_escort_agent_squad.png"),
            cam_loc=(-2.65, -13.0, 1.36),
            target=(-1.4, -10.5, 1.06),
            lens=42.0,
            res=(720, 800),
        )
        # 8. Expressway Climax: Colossal Crawling Torso Unclean Reaching Down Over the Raised Expressway!
        render_shot(
            os.path.join(RENDER_DIR, "08_expressway_unclean_climax.png"),
            cam_loc=(3.2, -3.5, 2.3),
            target=(0.5, -34.0, 17.0),
            lens=22.0,
        )

    print("[VIOLET] Blender pipeline complete!")


if __name__ == "__main__":
    main()
