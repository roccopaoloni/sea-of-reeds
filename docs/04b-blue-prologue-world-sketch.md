# 04b - Blue Prologue World Sketch (`E-093 · Blue Test`)

Status: **Archived Concept World Sketch** (Blender reference pass, 2026-12-13). The live playable Blue Test in `src/game/blueTestWorld.ts` evolved from this sketch into a larger, canon-faithful procedural + custom-shader world (vast wall-free plains with lone distant barn, 48m shaft, 7-door corridor with L-1/R-2/Door 07 blackout scares, 37 always-tracking smooth Watchers, and the mist-shrouded Watching Giant). Keep this doc as visual reference for the original Blender study (`models/blend/blue_prologue.blend` & `models/blue_prologue.html`).

This document captures the visual architecture, atmosphere rules, spatial flow, and horror beats of the **Blue Prologue** ("Sea of Reeds" first playable slice, D-019), built in Blender 5.3 (`models/blend/blue_prologue.blend`) and viewable interactively in Three.js (`models/blue_prologue.html`).

---

## Core Mood & Visual Identity

**One-line feel:** *An impossibly vast, wind-scoured prairie bathed in freezing twilight cerulean where civilization stopped in 1954—anchored only by a taut steel tether leading past silent achromatic onlookers to a crude wound in the earth, dropping into a pitch-black Holy Union bunker corridor where something is still behind the seventh door.*

In strict alignment with `04-art.md` and `04a-art-direction-spec.md`:
- **World light, not a screen filter:** Surfaces are authored in muted, dusty, neutral earth/straw/concrete/rust tones; the cold cerulean sun, overcast storm-indigo sky gradient, and height-faded ground mist tint the world organically.
- **Scale & emptiness first:** Empty windswept reeds dominate the frame; every man-made relic (crooked telegraph poles, Holy Union boundary cairn, rusted signpost, broken wheel) feels swallowed by distance and fog.
- **No combat, pure dread:** Danger is communicated entirely through scale, silence, traces of predecessors, and restraint.

---

## Spatial Flow & Key Views

### 1. Arrival on the Vast Blue Plains ("Sea of Reeds")
![Blue Plains Arrival](reference/blue-prologue/01_plains_arrival.png)
- **Monumental Steppe Scale (520m × 520m):** Non-uniform rolling steppe terrain stretching across receding valleys and storm-twilight haze beneath a horizontal bruised-indigo cloud deck.
- **Leading line & scale rulers:** A 36-meter taut steel T2 tether cable snakes from the Entry Mirror across empty wind-scoured reeds toward the Barren Patch and Hole; 14 crooked 1950s telegraph poles shrink 240 meters deep into the fog on the left alongside a skeletal rusted water tower (~88m), a long sweeping barbed-wire fence & Holy Union boundary cairn on the right, and a collapsed concrete silo (~116m).
- **Far-horizon Unclean dread:** Off-axis right at 190m looms a colossal ~42m faceless half-torso **Unclean** half-dissolved in thick blue haze, with a second phantom giant barely discernible 255m away on the far-left misty rim—leaving the center horizon hauntingly empty and infinite.

### 2. Looking Back — Entry Mirror & The 37 Silent Watchers
![Entry Mirror and Watchers](reference/blue-prologue/02_mirror_watchers.png)
- **The Entry Mirror Portal:** A slightly canted, rusted iron-framed mirror standing impossibly upright in the grass with torn quarantine tape strips, desilvered blackened edges, concentric portal ripples, and a faint warm glow of Site-19 Annex 093 deep inside the glass.
- **All 37 Watchers (Untouched by the Blue):** Arrayed across a wide, silent receding arc along the misty ridge behind the mirror stand the exact canon **37 motionless featureless figures**, rendered with an **achromatic charcoal/void-ash shader immune to the blue directional light**.

### 3. The Barren Patch & Vertigo Descent
![Hole Descent](reference/blue-prologue/03_hole_descent.png)
- **The Wound in the Earth:** A smooth radial barren patch where nothing grows surrounds excavated clay spoil mounds, splintered timber shoring, rusted corrugated iron sheets, a jabbed trench shovel, dented bucket, and a faint dried amber smear on one rim plank.
- **The 90° Tether Drop:** A rickety wooden tripod with a rusted cast-iron pulley sends the steel cable plunging vertically down the earthen shaft past rotting timber cribbing, protruding roots, iron climbing rungs, and a solitary dangling warm tungsten caged work-lamp suspended in the freezing darkness.

### 4. The Buried 1954 Bunker Corridor (Dark Chiaroscuro)
![Bunker Corridor](reference/blue-prologue/04_bunker_corridor.png)
- **Dirt-to-Concrete Breach:** At `-11.4m`, the hand-dug dirt tunnel shatters jaggedly through rebar-studded poured concrete into an elongated 26-meter ribbed 1954 Holy Union underground corridor.
- **Suffocating Darkness:** True near-black underground ambient (`0.004`) plunges the ceiling and middle stretch into total pitch darkness, broken only by a dying entrance lamp, a narrow raking warm sliver from the dropped D-class floor lantern, warm doorway spill from Room 2, and a tight cold overhead spotlight revealing the barricaded 7th Door at the vanishing point.
- **Six Side Doors (3 left, 3 right):** Stenciled heavy riveted steel doors—Door 1 ajar with wet dark-amber slime oozing onto the corridor tiles; Door 2 wide open with fragile warm refuge; Door 3 chained and padlocked; Door 4 warped; Door 5 cracked behind quarantine tape; Door 6 sealed.

### 5. Room 2 — The Survivor's Shelter
![Survivor Shelter Room 2](reference/blue-prologue/05_shelter_room2.png)
- A fragile, lonely warm tungsten desk pool surrounded by oppressive black tomb corners: a sagging iron cot with crumpled blankets, crate desk and jacket-draped chair, 1950s tabletop tube radio, cereal boxes, dried glass water bottles, bound leather book, and the corkboard pinning the red-circled canon newspaper clipping.

### 6. Room 1 — The Contaminated Wet-Sludge Chamber
![Contaminated Room 1](reference/blue-prologue/06_sludge_room1.png)
- Smooth-shaded, clearcoated wet melted-plastic Unclean sludge: rippling viscous floor puddles creeping under Door 1, rivulet cascades streaming down the back wall, melted sheets draped over the overturned cot, and stretched hourglass dripping tendrils & suspended teardrops catching greasy amber specular highlights in the dark.

### 7. Climax — The Barricaded Seventh Door
![Door 7 Barricaded Crack](reference/blue-prologue/07_door7_crack.png)
- At the corridor's dead end, a heavy rusted metal shelving unit lies toppled diagonally across **Door 7**, surrounded by spilled archive boxes.
- Door 7 stands cracked ~20 cm into pitch blackness: caught in a razor-thin cold rim light, **four long pale featureless fingers curl around the steel door edge** while a gaunt faceless head peers out down the hall—capturing the exact instant before the door silently pulls shut.

### 8. Spatial Overviews (Plains & Buried Bunker Cutaway)
![World Overview](reference/blue-prologue/08_world_overview.png)
![Bunker Cutaway](reference/blue-prologue/09_bunker_cutaway.png)

---

## Asset & Authoring Reference

- **Master Blender Scene:** `models/blend/blue_prologue.blend`
- **Generator Script:** `models/scripts/build_blue_prologue.py` (reuses `models/scripts/ps1_kit.py`)
- **Exported glTF Binary:** `models/assets/blue_prologue.glb` (461 low-poly meshes, packed 64–128px PS1 pixel textures, baked vertex-color AO)
- **Interactive PS1 Browser Viewer:** `models/blue_prologue.html` (8 camera presets, real-time 270p Bayer 4×4 PS1 post-process toggle, works offline via `models/assets/blue_prologue_bundle.js`)
