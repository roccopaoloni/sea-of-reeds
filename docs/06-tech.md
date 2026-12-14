# 06 - Tech

Status: Core engine, PS1/analog-horror render pipeline, Web Audio + 1974 radio DSP, Hub scene, and Blue Test world **Implemented** (`npm run dev` / `npm run build`, updated 2026-12-14).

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

## Current Repository Structure

```text
src/
  main.ts                    Bootstrap & GameApp mount
  style.css                  Minimal PS1/1974 camcorder HUD & modal styling
  engine/
    assetLoader.ts           GLB loader enforcing PS1 NearestFilter & no mipmaps
    audio.ts                 Web Audio mixer, spatial loops, procedural FX & radio DSP
    input.ts                 Pointer lock, keyboard edge-presses, mouse delta
    ps1Pipeline.ts           Low-res render target + Bayer dither + analog VHS post pass
    radioVoice.ts            Queued radio voice engine (drop-in .wav/.ogg/.mp3 + NASA fallback)
    settings.ts              Persisted user settings & pub/sub
  game/
    gameApp.ts               Main loop, player controller, sequences (shaft, mirror placement, Giant kill) & story triggers
    hubScene.ts              Site-19 Annex 093 Hub, pedestal disc tinting, mirror placed disc & liquid-portal ripple shader
    blueTestWorld.ts         Playable Blue Test world (plains, barn, 48m shaft, 7-door bunker, Door 07 blackout, R-2 hand, 37 tracking Watchers, Watching Giant)
    bluePrologueScene.ts     Earlier GLB-based Blue Prologue prototype scene (kept for reference)
    firstPersonRig.ts        First-person lantern, 5-round .38 revolver, and left-hand SCP-093 disc with placement animation
    collision.ts             Horizontal AABB collision resolution & terrain helpers
    interactable.ts          Focus-based interactable lookup
    ps1Textures.ts           Procedural 64-128px PS1 canvas textures & door stencils
    remotePlayerAvatar.ts    3D masked explorer avatars (player.glb) with tinted discs, aimed lantern beams & muzzle flashes
    state.ts                 SavedGameState & localStorage persistence
  net/
    protocol.ts              Typed host-authoritative lobby, pose, world-action & Giant sync messages
    networkManager.ts        PeerJS / WebRTC lobby host/client lifecycle, 6-char codes, ?join= links & voice mesh
    voiceAudio.ts            WebRTC mic capture (PTT/Open/Mute) + dual 3D proximity / 1974 tether-radio DSP
  content/
    intake.ts                5-color canon order (Blue -> Green -> Violet -> Yellow -> Red) & unique lobby assignment
    dialogue.ts              Planned hub/debrief dialogue data for future campaign acts
    documents.ts             Planned multi-layer document data for future campaign acts
    evidenceBoard.ts         Planned evidence wall deduction pairs
    memories.ts              Planned memory echo definitions
  ui/
    uiManager.ts             Title screen, camcorder HUD, pause, settings, clipping viewer, complete & Signal Lost screens
public/
  models/                    hub.glb, player.glb, blue_prologue.glb
  audio/                     music/, ambience/, sfx/, voice/ (lines/ + CHATTERBOX_BATCH_SHEET.md)
models/                      Blender source files, generation scripts, and standalone preview viewers
docs/                        Design & technical documentation
```

## Debug / Playtest Hooks (`window.__SEA_DEBUG__`)

`GameApp` exposes lightweight playtest helpers on `window.__SEA_DEBUG__` (`enterBlue`, `enterHub`, `setLook`, `teleport`, `gotoCorridor`, `triggerReturnClimax`, `triggerWatchersView`, `fireShot`, `getState`) for rapid verification of scenes and horror sequences.

## Multiplayer & Lobbies (Implemented — D-034, D-038, D-043, D-050)

- **Transport:** Host-authoritative **PeerJS / WebRTC** (`src/net/networkManager.ts`, no dedicated game server required) with 6-character lobby codes and `?join=CODE` invite links.
- **Max 5 Players & Canon Color Order:** Up to 5 players per lobby (one per OG SCP-093 color: `blue`, `green`, `violet`, `yellow`, `red`). Players receive unique random colors while guaranteeing the required canon stage color (starting with `blue`) is held by an active player; only that color activates the Annex 093 mirror to pull the squad through.
- **WebRTC Proximity + 1974 Radio Voice (`src/net/voiceAudio.ts`):** Mesh WebRTC voice calls processed through dual Web Audio paths (3D HRTF proximity audio under ~12m, blending smoothly into the 1974 tether-radio bandpass/saturation DSP over distance, across the 48m shaft, or when spectating).
- **Blue Test Co-op Sync:** Host-authoritative doors, scares, 7-door checklist, Watchers, and Watching Giant; independent shaft rides; remote `player.glb` explorer avatars with visible lantern beams and `.38` shots; live teammate Spectator Mode on Giant kill or early extraction.

## Licensing

The project adapts **SCP-093** by NekoChris (CC BY-SA 3.0). Non-AI audio sources are credited in `AUDIO_CREDITS.md`. Confirm full CC BY-SA 3.0 compliance before public release.
