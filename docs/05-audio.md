# 05 - Audio

Status: **Implemented** (updated 2026-12-15).

## Direction

Horror lives in the quiet. Default state: room tone, plains wind, bunker pressure hum, and sparse positional sounds. Silence is used deliberately—e.g. cutting the corridor fluorescent hum dead right before Door 07's three slow knocks.

Ambient beds and SFX are CC0 / Public Domain / CC BY / CC BY-SA recordings (credited in `AUDIO_CREDITS.md`). Voices are synthesised (D-063). Both are paired with procedural Web Audio synthesis for specific tactile impacts (gunshot transient, dry revolver click, analog sub-bass drops, wet drag).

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
- **In co-op Control is nearly silent (D-079):** only `COOP_ESSENTIAL` in `script.ts` is spoken, once each per session, and non-urgent lines wait for teammates to stop talking. A new line is silent in co-op unless it is added there.
- **Hotel voices:** sleepers, the count from 1 to 38 and the voices behind the doors are in `public/audio/voice/hotel/`, made by `tools/voice/generate_hotel.py` and played by `redVoices.ts`.
- **Ghost lines:** the same voice, slightly slow, with no tone and no radio between you and it.
- **Lines:** all lines are in `src/content/script.ts`, with one file per id. See `public/audio/voice/README.md`.

## The half that is not a recording (`src/engine/horrorAudio.ts`)

Room reverb per space, a bed of dread below 60 Hz, breathing, knocks, reeds moving behind you, a child humming, and the hymn. The hymn is synthesised live so it can slow down, detune and stop.

## Mix rules

- Ambience around -25 dB RMS, the radio around -20, the worst moments around -12. If Control is the loudest thing in a scene, the scene is broken.
- The master bus has a limiter. Loud creature sounds can peak over full scale without it.
- Recordings longer than two minutes are trimmed of their fades and folded into a seamless loop by `startLoop`.

## Voices the game keeps (`voiceEcho.ts`, `voiceHaunts.ts`)
- **Clips:** up to eight short clips per teammate, and of this player's own microphone, in memory only. What the dead say is not kept.
- **Playback:** `VoiceAudioManager.playClip` has three treatments: in the world (panned and muffled), the far end of the radio, and the dead whisper. While one plays, the speech gate is stricter, so that speakers do not set the microphone off.
- **Loudness:** `SpeechGate.loudness` (0 to 1) is sent with each pose for Green.
- **The lull:** `HorrorAudio.lull` and `AudioEngine.restAmbience` drain every ambient sound and bring it back.
