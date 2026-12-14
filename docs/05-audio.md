# 05 - Audio

Status: **Implemented** for Hub + Blue Test (`src/engine/audio.ts`, `src/engine/radioVoice.ts`, `AUDIO_CREDITS.md`, `public/audio/voice/CHATTERBOX_BATCH_SHEET.md`); memory-mix ducking planned for later acts.

## Direction

Horror lives in the quiet. Default state: room tone, plains wind, bunker pressure hum, and sparse positional sounds. Silence is used deliberately—e.g. cutting the corridor fluorescent hum dead right before Door 07's three slow knocks.

All shipped ambient beds and SFX are non-AI CC0 / Public Domain / CC BY recordings (credited in `AUDIO_CREDITS.md`), paired with procedural Web Audio synthesis for specific tactile impacts (gunshot transient, dry revolver click, analog sub-bass drops, wet drag).

## Implemented Audio Architecture (`src/engine/audio.ts`)

Four independently controllable mixer buses (`Master`, `SFX`, `Ambience`, `Drone / Music` in Settings):

1. **Continuous Ambient Loops (clean fade-in/out & elevation crossfading):**
   - Hub: `music_basement` low drone + spatial `amb_mirror` hum at the mirror glass (swells during the disc-placement activation sequence).
   - Blue Test: `plains_wind` (crossfades out with shaft depth, boosts during return phase), `bunker_pressure` (`music_dyne` lowpassed, scales with `dreadLevel`), `bunker_fluorescent` (cuts out instantly during Door 07 silence & stays dead after the corridor blackout), spatial `sludge_l3` drip inside Room L-3, and spatial `rift_hum` at the entry mirror rift.
2. **Positional & One-Shot SFX:**
   - Footsteps (`sfx_step_gravel` on plains grass, `sfx_step_thud` in concrete bunker), metal clasps, door creaks, heavy slams, metal radio screech, whispers, coughing, 90° wire twang, static bursts, electrical switch pops (corridor lamp blowouts), and dynamic proximity/dread heartbeat (`sfx_heartbeat`).
3. **Procedural Web Audio Horror FX:**
   - `playGunshot()`: 1970s camcorder-clipped `.38` service revolver crack + sub punch.
   - `playDryClick()`: empty revolver hammer click when all 5 rounds are spent.
   - `playSubDrop(intensity, durationSec)`: deep analog-horror sub-bass drop for Door 07, R-2 hand yank, disc placement contact, and Giant advances/snap-kill.
   - `playWetDrag(volume, durationSec)`: bandpassed scraping/dragging noise for R-2 body yank, Door 07 sludge seep, and unseen Giant movement.

## 1974 Tether-Radio Voice DSP (`src/engine/radioVoice.ts`)

- **Drop-in voice lines (`public/audio/voice/lines/<id>.wav|.ogg|.mp3`):** Automatically loaded in priority order `.wav` -> `.ogg` -> `.mp3`.
- **Analog Mission Control DSP chain:** Every dry voice recording is processed live through:
  - Subtle magnetic tape wow/flutter LFO (breaks digital sheen).
  - Carbon-mic narrowband EQ (highpass `420 Hz`, presence peak `1320 Hz`, lowpass `2100 Hz` for Control; slightly warmer `300–2650 Hz` for Subject).
  - Warm `tanh` WaveShaper saturation + subtle concrete control-booth slapback delay (`34 ms`).
  - Authentic NASA Quindar carrier tones (`2525 Hz` key-in, `2475 Hz` key-out) for Control.
  - Keyed narrowband radio static bed active *only* while transmitting.
- **Fallback:** Any line ID without a dedicated file falls back cleanly to heavily muffled 1969 Public Domain NASA Mission Control recordings (`nasa_quindar_1.mp3`, `nasa_quindar_2.mp3`) + live captions.
- **Voice Production Tracker:** All **21 active lines** (9 currently recorded in repo, 12 remaining) with acting cues and Chatterbox parameters are maintained in `public/audio/voice/CHATTERBOX_BATCH_SHEET.md`.

## Planned for Later Acts (Memory Mix — Decided Direction)

When interactive memory overlays are added in Acts 1–Finale:
- Present ambience ducks sharply (leaving a faint room pulse).
- Memory audio plays intimate and centered while Unclean movement remains faintly audible underneath.
- Releasing the memory snaps present room audio back to full volume.
