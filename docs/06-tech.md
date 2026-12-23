# 06 - Tech

Status: **Implemented** (updated 2026-12-15).

## Platform & Stack (Implemented — D-037)

- **Platform:** Desktop web browser (WebGL2).
- **Runtime:** Three.js (`^0.170.0`).
- **Build & Tooling:** Vite (`^6.0.3`), TypeScript (`^5.7.2`, strict `tsc --noEmit`).
- **UI:** Plain DOM/CSS (`src/ui/uiManager.ts`, `src/style.css`) layered crisp at native resolution above the low-res 3D canvas (D-036).
- **Physics / Interaction (D-041):** Kinematic capsule player controller, AABB horizontal collision solver (`src/game/collision.ts`), raycast/cone interactable focus (`src/game/interactable.ts`), and dynamic door colliders.
- **Assets:** Blender glTF binary (`public/models/hub.glb`, `public/models/player.glb`, forced to `NearestFilter` without mipmaps in `src/engine/assetLoader.ts`), procedural 64–128px PS1 canvas textures (`src/game/ps1Textures.ts`), and CC0 / Public Domain audio in `public/audio/`.
- **Audio:** Custom Web Audio engine (`src/engine/audio.ts`) with 4 mixer buses, spatial `PannerNode` support, procedural horror FX (gunshot, dry click, sub-drop, wet drag), and 1974 analog tether-radio DSP (`src/engine/radioVoice.ts`).
- **Save & Settings:** `localStorage` persistence for player state (`src/game/state.ts`) and live user settings (`src/engine/settings.ts`: volumes, FOV, mouse sensitivity, resolution preset, radio voice, captions, PS1 dither, analog VHS FX, scanlines, head bob, invert Y).

## Implemented Render Pipeline (`src/engine/ps1Pipeline.ts`)

- Single-scene render into a configurable `WebGLRenderTarget` (`240p` PS1 default, `270p`, `360p`, or `0` = Native) with `NearestFilter` upscale.
- Fullscreen post-process quad applying:
  - Bayer 4×4 ordered dithering + 5-bit color quantization (toggleable).
  - Analog VHS stress effects driven by `dreadLevel`, `glitchLevel`, `flashLevel`, and `blueGrade` (chromatic aberration, horizontal tape jitter, scanlines, vignette, color grading, and hard black tape dropouts).
  - Smooth fade overlay (`setFade`) for scene transitions and VHS dropout splices.

- **Geometry:** `ps1Materials.ts` patches `THREE.ShaderChunk` before anything compiles, adding vertex snapping and semi-affine UVs to every built-in material (D-053).
- **Lights:** `budgetLights(scene, camera)` runs before every render and keeps the visible light count constant (D-062).
- **Geometry count:** worlds call `batchStatic(scene, this)` once loaded (D-062).
- **Warm-up:** `GameApp.warmEverything()` compiles every world's shaders behind the title screen.

## Where things are

```text
src/
  content/   script.ts (every spoken line), documents.ts, intake.ts (disc colours and order)
  engine/    ps1Pipeline, ps1Materials, worldFx (shared uniforms), lightBudget, batchStatic,
             audio (mixer, loops, radio), horrorAudio (rooms, dread, hymn), radioVoice (queue), input, settings
  game/      gameApp (loop, player, sequences), director (when to scare), photoSystem, firstPersonRig
             hubScene + hubHaunt, blue/green/violet TestWorld
             level.ts (interface) -> yellowTestWorld, redTestWorld, endingWorld, insideWorld
             yellowMaze, yellowSet, yellowCast (Yellow's walls, scenery and monsters)
             coop (haul, tug, rider, double, knock), violetFinale (the listening walk)
             watchers (instanced crowd), crawler (Unclean), figure (posed humans), reedField
  net/       protocol, networkManager, voiceAudio, voiceEcho
  ui/        uiManager
models/scripts/   Blender builders; sdf_sculpt.py and character_rig.py make the bodies
tools/voice/      generate_lines.py records script.ts with Kokoro
```

New places should implement `Level` rather than add another branch to `gameApp.ts`. `dialogue.ts`, `memories.ts`, `evidenceBoard.ts` and `bluePrologueScene.ts` are unused leftovers.

## Debug / Playtest Hooks (`window.__SEA_DEBUG__`)

`GameApp` exposes lightweight playtest helpers on `window.__SEA_DEBUG__` (`enterHub`, `enterBlue` ... `enterRed`, `enterInside`, `enterEnding(id)`, `setStage(n)`, `tp(x,y,z)`, `look(yaw,pitch)`, `act(action)`, `shoot()`, `level()`, `getState()`) for rapid verification of scenes and horror sequences.

## Multiplayer & Lobbies (Implemented — D-034, D-038, D-043, D-050)

- **Transport:** Host-authoritative **PeerJS / WebRTC** (`src/net/networkManager.ts`, no dedicated game server required) with 6-character lobby codes and `?join=CODE` invite links.
- **Max 5 Players & Canon Color Order:** Up to 5 players per lobby (one per OG SCP-093 color: `blue`, `green`, `violet`, `yellow`, `red`). Players receive unique random colors while guaranteeing the required canon stage color (starting with `blue`) is held by an active player; only that color activates the Annex 093 mirror to pull the squad through.
- **WebRTC Proximity + 1974 Radio Voice (`src/net/voiceAudio.ts`):** Mesh WebRTC voice calls processed through dual Web Audio paths (3D HRTF proximity audio under ~12m, blending smoothly into the 1974 tether-radio bandpass/saturation DSP over distance, across the 48m shaft, or when spectating).
- **Blue Test Co-op Sync:** Host-authoritative doors, scares, 7-door checklist, Watchers, and Watching Giant; independent shaft rides; remote `player.glb` explorer avatars with visible lantern beams and `.38` shots; live teammate Spectator Mode on Giant kill or early extraction.

- **Co-op layer (`src/game/coop.ts`):** one `CoopLine` in `GameApp`, updated every frame outside the hub. Hauls end in a `revive_req` that the host confirms. The host decides when a rider or double appears.
- **Violet finale (`src/game/violetFinale.ts`):** the host sends phase, clock and giant position (`FinaleSync`). Each client judges only its own movement and microphone.
- **Progress:** `coopStage` in the save holds the furthest co-op stage reached.
- **Batching:** `batchStatic(root, keep, cellSize, cellHeight)` takes a cell size. Violet uses 64 m cells.

## Licensing

The project adapts **SCP-093** by NekoChris (CC BY-SA 3.0). Recordings and synthesised voices are credited in `AUDIO_CREDITS.md`. Confirm full CC BY-SA 3.0 compliance before public release.
