# 04a - Art Direction Spec: 1974 Reopened Annex & Masked Field Explorer

Status: **Decided** (locked in D-042, 2026-12-13).

This document defines the locked visual target for **Sea of Reeds** so every future environment, prop, character, texture, shader, and lighting pass matches the exact feel established by the hub and playable explorer prototype in `models/`.

---

## Core Visual Identity

**One-line feel:** *An older, half-rotted 1960s/70s Cold War containment annex that was sealed shut for a reason and hastily reopened at 04:00—explored by a masked, military-surplus anomaly surveyor, not a modern soldier.*

The look fuses two sensibilities:
1. **Brutalist Cold War Containment (structural spine):** poured concrete, heavy bolted steel mirror gantry, bulkhead blast door, floor drainage grates, cast-iron T2 cable winch, institutional safety borders.
2. **Decaying 1970s Analog Archive (texture, dread, age):** peeling two-tone institutional paint, vertical rust & damp leaks, dead crooked light fixtures, torn quarantine tarpaulins & masking tape, stopped analog wall clocks, vintage olive-teal reel-to-reel tape mainframes, banker boxes, rotary wall phones, and phosphor-green CRT monitors.

![Reference Hub](reference/art-direction-hub.png)

---

## Color Palette & Material Language

All surfaces should look **aged, muted, matte, and slightly damp or oxidized**, letting only a few deliberate diegetic light sources cut through the dark:

| Role | Approximate Linear / Hex Feel | Notes |
| --- | --- | --- |
| Raw damp concrete | `#363830` – `#222420` | Formwork seams, heavy dark base mold/grime |
| Peeling institutional dado | `#3d4733` | Flaking blisters exposing raw gray concrete beneath |
| Oxidized rust / red-oxide iron | `#612612` / `#702117` | Vertical water drips from pipes, rusted drum, valve wheel, steel blisters |
| Aged floor tiles & residue | `#424033` / `#333026` | Cracked, scuffed, dark damp amber-brown residue smudges near drains |
| Tarnished brass & aged ochre | `#8f6b2e` / `#94753d` | Goggles/eyepiece rims, tape reels, headlamp, canvas harness, faded hazard stripes |
| Waxed-canvas explorer parka | `#59543b` | Muted drab olive-khaki, matte cloth folds, darker worn seams |
| Vintage rubber mask & scarf | `#4d4f40` / `#472b21` | Matte khaki-olive rubberized hood-mask + muted dark burgundy wool scarf |
| **Diegetic Accents (the ONLY vivid colors)** | | |
| SCP-093 Cinnabar Disc | `#c21a0d` (emissive ~0.35–0.58) | Deep carved concentric runes; never blown out to flat white/pink |
| Active Mirror Surface | `#4d6b66` → `#b3dbd4` | Desilvered blackened bronze-rot edges, hairline crack, faint spectral void ripples |
| Phosphor Debrief CRT | `#3ddb75` | Scanlined vintage green monitor glow |
| Bare Tungsten Work-Lamp | `#ffc261` | Stark, warm chiaroscuro light pools contrasting cold green/teal |
| Containment Warning Lamp | `#f22414` | Small intense red accents (bulkhead lamp, camera REC LED, breaker LED) |

---

## Hub Direction: Site-19 Annex 093

### Architecture & Decay Rules
- **Two-tone peeling walls:** Raw water-stained concrete on the upper half, peeling institutional sage-olive enamel paint on the lower dado, with vertical rust leaks running down from corroded overhead conduit pipes.
- **Imperfect / broken infrastructure:** Never make a room feel freshly built or cleanly maintained. Include asymmetric decay—e.g. one overhead fluorescent working dimly while its twin hangs dead and crooked from a single snapped chain, fallen concrete chunks along corners, organic dark stains near floor drains.
- **Mothballed-then-reopened storytelling:** Heavy industrial fixtures should bear traces of having been sealed off and hastily uncovered—crumpled folded quarantine tarpaulin clinging to the upper mirror gantry, torn strips of pale masking tape along the frame, an unlatched chain hanging down the post, and a cracked institutional wall clock stopped at **04:00**.
- **Analog-era technology only:** 1960s/70s olive-teal reel-to-reel magnetic tape mainframes with physical spools, boxy CRT monitors over U-matic/VHS decks, black rotary wall phones (the Handler's direct line), mechanical spoked-wheel cast-iron winches, overflowing cardboard banker boxes, and battered steel footlockers.

### Lighting Formula (High-Contrast Chiaroscuro)
- Keep ambient fill **very low** (`HemisphereLight` ~0.40, dark near-black void `#060706` with subtle exponential fog).
- Build readability through **contrasting localized light pools** rather than flat room illumination:
  1. **Cold/sickly top light:** Dim flickering greenish-white fluorescent.
  2. **Warm stark key:** Bare hanging caged tungsten work-lamp + small clip-on board lamp and desk gooseneck lamp.
  3. **Spectral anomaly pull:** Cool desaturated teal spill from the active mirror + tight deep-red cinnabar spill around SCP-093.
  4. **Diegetic tech accents:** Phosphor green from the debrief CRT + tight blood-red glow over the corroded bulkhead door.
- Subtle irregular flicker on the dying fluorescent and warning lamp brings stillness alive without loud jump-scare lighting.

---

## Playable Character Direction: 1974 Masked Cold War Field Explorer

**Design rule:** *Older military-surplus subterranean explorer first; Foundation operator second. Never modern SWAT, never exposed generic human face.*

![Reference Explorer](reference/art-direction-explorer.png)

### Silhouette & Costume Breakdown
- **Head & Mask (signature silhouette):**
  - **Aged khaki-olive matte rubberized hood-mask** (1960s GP-5 / surplus subterranean survey aesthetic) covering the entire head and neck with **zero exposed skin**.
  - **Twin large round tarnished-brass eyepieces** set directly over the eyes with dark rubber gaskets and scratched smoky-teal glass lenses.
  - **Sculpted 3D dark rubber snout** featuring a circular tarnished-brass voice-diaphragm grille and threaded brass lower coupling.
  - **Corrugated black rubber breathing hose** with visible rib rings curving organically across the chest into an **olive-steel cylindrical filter canister** clipped to the chest harness.
  - **Ribbed dark wool expedition watch-cap** pulled over the crown of the hood-mask, bound by a leather strap holding a small **vintage brass caver headlamp** on the forehead.
- **Outerwear & Footwear:**
  - **Weathered 1960s waxed-canvas field parka** (thigh-length flared hem, front storm flap, bellows hip map pockets, open collar with a pushed-back bunched hood resting behind the neck and a dark wool scarf tucked at the throat).
  - **Dark wool field trousers**, **strapped khaki canvas mountain gaiters**, and **heavy lace-up brown leather expedition boots** (no modern tactical knee pads).
- **Expedition Rig & Storytelling Props:**
  - **Aged tan canvas climbing/descent harness** over the parka with a tarnished brass chest D-ring.
  - **1960s aluminum-frame canvas rucksack** with leather straps, rolled canvas bedroll across the top, **coiled hemp tether rope** strapped to the back, metal field canteen on the side, and a **thin brass field-radio whip antenna** rising above the shoulder.
  - **Compact vintage gunmetal 16mm / tethered shoulder camera** on the right shoulder with a tiny glowing red REC tally light and cord running back to the pack.
  - **Worn leather journal/map satchel** on the left hip with paper corners peeking out, plus a brass compass on the right hip.
  - **Hero held items:** Left worn leather glove cradling the carved glowing **SCP-093 cinnabar disc**; right hand carrying a chunky **1960s olive-and-brass boxy battery lantern** (warm amber beam).

### First-Person Continuity
Because the game is first person (D-020) and the player sees themselves in mirrors (and co-op later):
- First-person hands/arms must match the **weathered olive-khaki waxed-canvas parka sleeves**, **worn brown leather gloves**, **chunky 1960s box lantern**, and **carved cinnabar disc**.
- Any mirror reflection or third-person silhouette uses this exact masked explorer model.

---

## Hard Guardrails (Do / Don't)

**Do:**
- Keep every prop anchored to **1950s–1970s analog materiality** (cast iron, painted chipped steel, brass, waxed canvas, leather, Bakelite, cardboard, masking tape, magnetic tape, phosphor CRT).
- Use **weathered, stained, low-res pixel textures** (`64×64` to `128×128`, `NearestFilter` / `Closest`, no mipmaps) with **baked vertical AO/grime in vertex colors**.
- Maintain **chunky, flat-shaded, contoured low-poly geometry** (faceted silhouettes, beveled boxes, lofted garments/limbs—neither high-poly smooth meshes nor bare untextured boxes).
- Keep the player **masked and anonymous** in vintage survey/respirator gear so the tone stays eerie, timeless, and grounded.

**Don't:**
- **No modern tactical / SWAT / sci-fi military aesthetics** (no ballistic helmets, no sleek tactical visors, no MOLLE webbing, no plastic knee pads, no clean modern lab walls).
- **No exposed low-poly human faces** on the playable character (breaks the dread and risks looking generic).
- **No flat, uniform, bright lighting** or oversaturated neon colors (keep colors dusty and restrained so SCP-093 red, CRT green, and anomaly hues hit hard).
- **No clean bilinear texture filtering**—pixel crispness + Bayer 4×4 dithering + 5-bit quantization is core to the recovered-footage horror language.

---

## Technical Pipeline Reference

- **Authoring:** Blender 5.3+ scripts in `models/scripts/` (`ps1_kit.py`, `build_models.py`), master file at `models/blend/hub_and_player.blend`, exported as glTF binary (`models/assets/hub.glb`, `models/assets/player.glb`).
- **Textures:** Procedurally/pixel-authored at 64–128px, subtly dithered/quantized, packed into GLB, forced to `THREE.NearestFilter` with `generateMipmaps = false` on load.
- **Vertex AO:** Baked `Col` vertex color attribute (`bottom_mul ~0.44–0.56` up to `1.0`) giving every corner and floor contact dark grounded PS1 shading.
- **Three.js PS1 Post-Process (`models/index.html`):**
  1. Render main scene into a `270p` (or `240p`) `HalfFloatType` `WebGLRenderTarget` with `NearestFilter`.
  2. Fullscreen post pass applies ACES filmic tone mapping → linear-to-sRGB (`1/2.2`) → Bayer 4×4 ordered dithering → 5-bit per channel quantization (`floor(col * 31.0 + 0.5) / 31.0`) → subtle scanline texture and vignette.
  3. Keep UI/document text crisp at native resolution on top (D-036).
