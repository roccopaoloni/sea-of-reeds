# 04 - Art

Status: PS1 + analog-horror direction, hub/character look, and render pipeline **Implemented** (see `04a-art-direction-spec.md`, `src/engine/ps1Pipeline.ts`, and D-042).

## Visual direction

PS1-era 3D recovered-footage horror: low internal resolution, Bayer 4×4 dithering, 5-bit color quantization, crisp nearest-filtered small textures, heavy exponential fog, and dynamic analog VHS stress FX (chromatic aberration, scanlines, tape tracking jitter, black dropouts, and dread desaturation). The look is justified in-fiction as a 1974 tethered shoulder-camera feed.

The second language is **similar but wrong**: familiar mid-century places (a 1954 concrete bunker, an abandoned wooden barn, future farmhouse/clinic/office towers) with one rule bent.

## Camera

**Implemented (D-020):** first person (`FirstPersonRig` attached to `PerspectiveCamera`), configurable FOV (`54°–84°`), toggleable head bob, subtle nervous tremor driven by `dreadLevel`, recoil spring on the `.38` service revolver, and animated first-person left-hand disc placement onto the hub mirror.

## Implemented PS1 / Analog Render Pipeline (`src/engine/ps1Pipeline.ts`)

1. **Low-res render target:** Renders the Three.js scene to a configurable `WebGLRenderTarget` (`240p` PS1 default, `270p`, `360p`, or `Native`) with `NearestFilter` upscaling to the viewport.
2. **Post-process shader pass:**
   - Optional PS1 **Bayer 4×4 ordered dithering** + **5-bit per channel quantization**.
   - **Dynamic analog VHS FX** driven live by `dreadLevel`, `glitchLevel`, `flashLevel`, and `blueGrade`: horizontal VHS tape tear/tracking jitter, chromatic aberration split, subtle film grain, vignette, blue-world color grading, and brief hard black tape dropouts (`dropoutBlackTimer`) during Giant snaps.
   - Optional scanlines toggle.
3. **Native-res crisp UI overlay (D-036):** Diegetic 1974 camcorder HUD (`REC 00:00:00`, tether meter, viewfinder corner ticks, single-line objective whisper, prompt, ammo pips, cinema captions) and document/debrief modals render crisp in DOM/CSS above the pixelated 3D canvas.

## Palette & Lighting

- **Site-19 Annex 093 Hub (`hub.glb`):** High-contrast chiaroscuro—bare tungsten work-lamp, sickly overhead fluorescent, phosphor CRT glow, red bulkhead warning lamp, and spectral mirror glow that shifts to match the player's disc color during placement.
- **Blue Test (`blueTestWorld.ts`):** Vast cerulean world light (directional sun + hemisphere fill + custom cloud-strata sky dome + exponential blue fog), transitioning smoothly into near-black underground darkness (`0x020304`) down the 48m shaft and concrete bunker.
- **Achromatic immunity:** The 37 Watchers and Door 07 silhouette use custom shaders immune to the blue directional light—deep linear-space ink charcoal untouched by the blue world tint.
- **Per-player disc color:** `CERULEAN BLUE` (`#4da3f5`), `VERDANT GREEN` (`#5ec97e`), `DEEP VIOLET` (`#a974eb`), `AMBER YELLOW` (`#ebb94d`) tint the held disc, the 3D disc adhered to the mirror glass, and the expanding liquid-mirror portal ripple shader.

## Key Authored Visuals (Implemented)

- **Hub & Explorer (`public/models/hub.glb`, `public/models/player.glb`):** Authored in Blender following `04a-art-direction-spec.md`, loaded with `NearestFilter` and no mipmaps.
- **Blue Test Procedural PS1 Textures (`src/game/ps1Textures.ts`):** 64–128px nearest-filtered canvas textures for plains ground, grass blades, barren dirt, concrete walls/floor/ceiling, riveted steel doors, stenciled door plates (`L-1`..`R-3`, `07`), glossy melted brown plastic sludge, wood crates, cereal boxes, blankets, newspaper clippings, and pale skin.
- **37 Watchers:** Smooth organic Lathe-sculpted human coats, curved hanging arms, and gaunt craniums (zero boxy peg-figures), continuously turning their bodies and heads to track the player.
- **Watching Giant (Unclean):** High-segment sculpted hunched upper torso, stubby planted arms, and blank flattened oval head with a custom mist-shroud shader that dissolves it into the cerulean horizon fog—and pulls the mist back (`uCloseKill`) during the close-up VHS snap-kill so its featureless face and `.38` bullet craters loom starkly inches from the lens.
- **Bunker Environmental Scares:** Volumetric Fresnel fluorescent light cones that dim and pop out sequentially during Door 07's blackout; glossy wet brown sludge pool that oozes forward beneath Door 07; articulated 5-fingered pale hand in Room R-2 that twitches and curls before being yanked into the dark.
