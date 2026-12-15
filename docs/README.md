# SCP-093 Project

Working title: **Sea of Reeds**

> You're the expedition sent to finish reading a file that was never meant to be closed.

A first-person atmospheric PS1 / analog-horror adventure for the browser, built with Three.js, TypeScript, and Vite. You cross through SCP-093 into E-093, a wrong copy of Earth that ended in the 1950s, and come back with knowledge rather than loot.

## Status

**Playable Vertical Slice (Site-19 Annex 093 Hub + Blue Test + Green Test + Violet Test)** — implemented and runnable (`npm run dev` / `npm run build`). Last updated 2026-12-14.

What is playable today:
- **Site-19 Annex 093 Hub (`hubScene.ts`):** 1974 containment cell with canon-ordered per-player SCP-093 disc color (`blue` → `green` → `violet` → `yellow` → `red`), first-person glowing disc pickup, and an animated disc-placement + colored liquid-mirror portal sequence before crossing.
- **Blue Test (`blueTestWorld.ts`):** Vast cerulean lowland plains with parted-grass tether path, distant abandoned barn, 48m crude dug shaft descent, concrete bunker corridor requiring all 7 doors to be explored (`L-1`, `R-1`, `L-2`, `R-2`, `L-3`, `R-3`, `07`), Room L-1 shelter + newspaper clipping + screech/closing-door escape, Room R-2 articulated hand scare, Door 07 blackout scare (dead silence, 3 knocks, silhouette reveal, violent slam, seeping sludge, and cascading corridor lamp blowout), involuntary cable surge ascent, 90° tether bend, 37 always-tracking achromatic Watchers, canon 5-shot `.38` service revolver, and the mist-shrouded Watching Giant with VHS dropout snap-kill climax and return-sprint retry.
- **Green Test (`greenTestWorld.ts` + Blender GLBs):** Deep green-tinged abandoned farmland with rotted scarecrow, distant ~4km Silver Feathers city skyline, Blender-authored two-story 1950s farmhouse (`green_farmhouse.glb`, `green_props.glb`, `green_unclean_torso.glb`), torn cellar shelter door, boy's & girl's bicycles, boy's clothes descending the cellar steps, stone cellar with swaying broken lights & canned goods, clay-ringed submarine floor hatch descending ~53m into a white concrete bunker (3 bunks, 3 skeletons, empty six-shooter & 3 spent casings, readable Herverf Jakulsiv diary & Silver Feathers newspaper clippings, trash bags with 1950s toys, amber-oozing Ethernet wall jack), tunnel peering-figure scare, interactive ~38s cellar stealth watch of two colossal elastic-armed crawling torso Unclean, rusty kitchen ceiling hatch, dusty 1950s kitchen & living room with fused `Faithful OS` laptop & nailed front door, completely silent wooden staircase, Master bedroom (stinking jewelry & thrown-open wardrobe), Shared Children's bedroom (window dust wipe revealing ~300 staring achromatic figures around the house), and eerie egress under the colossal subterranean groaning vibration.
- **Violet Test (`violetTestWorld.ts` + 6 Blender GLBs):** Bruised-violet New York–style mid-century downtown canyon with 3 dirty streamlined futuristic cars packed with foul brown matter (wipeable driver window + coughing stench), 1 immaculate unlocked car with enterable blank 4-GPS no-steering dashboard & peering achromatic Watcher outside the glass, arrival of 4 articulated 1974 Foundation armed escort agents (`violet_escort.glb`, replaced by human teammates in co-op) placing the blinking Wireless Video Receiver and transferring feed to degraded wireless telemetry, X.E.A. Research Partners Inc. lobby (ajar etched glass doors, C-shaped desk, pushed-back chair, interactive `Faithful OS` login lockout terminal with touch-key slab, broken open left elevator shaft & powered right elevator with interactive touch keypad missing floors `13` & `113` and eerie missing-floor transit drag), Floor 114 dusty observation lounge (dead 60"+ LCD TV, volumetric violet sunlight shafts, opposite open skyline windows overlooking brown-gel-splashed skyscrapers & the distant crawling expressway Unclean, auto-lit Floor `74` button), Floor 74 Dr. Borisizki, Blessed Purificationist's clinic (1953 sign-in sheet, interactive Praying-Hands `Faithful OS` desktop with clickable/middle-clickable year folders, *"The Lord's Tears"* binder, sketched crucifix door into an uncannily pristine white dust-free hallway, empty exam-room medicine cabinets, C4 lock breach into the 6-capsule containment chamber with 2 broken amber-spilling tubes, 1 empty tube, 3 floating masked humans, Jennifer McZirka & Alberious Farafan patient charts, and 18 always-tracking achromatic Watchers that physically part and close ranks around the escort), culminating in the raised-expressway Unclean bellow & elastic arm reach sprint (shootable face craters + brown fluid spray + instant sprint retry) and canon recovered found-footage epilogue of the left-behind escort member.
- **PS1 / Analog Horror Pipeline & Audio:** Configurable 240p/270p/360p/native render target with Bayer 4×4 dithering, 5-bit quantization, dynamic VHS glitch/dropout/dread grading (`uBlueGrade`, `uGreenGrade`, & `uVioletGrade` + wireless feed interference), Web Audio spatial SFX (including procedural Faithful OS chime, capacitive touch beeps, elevator missing-floor drag & brass ding, C4 detonation, subterranean groan, and expressway Unclean bellow), and 1974 tether-radio voice DSP with drop-in voice files (`public/audio/voice/CHATTERBOX_BATCH_SHEET.md`).
- **Multiplayer Lobbies & WebRTC Voice (1–5 Players):** PeerJS/WebRTC host-authoritative lobbies with 6-char room codes and `?join=CODE` invite links, live 3D Annex 093 Hub lobby with unique random assignment across all 5 canon SCP-093 colors (`Blue → Green → Violet → Yellow → Red` in strict mirror order), 3D `player.glb` teammate avatars with lantern beams and tinted discs, WebRTC 3D proximity + 1974 tether-radio voice chat (`V` PTT / `M` Mute), shared Blue, Green & Violet Test co-op sync, and live Spectator Mode.

Next milestones: remaining voice recordings, Yellow / Red crossings, and hub evidence wall deduction UI.

## Document map

| File | What it covers |
| --- | --- |
| `01-vision.md` | High concept, genre, pillars, non-goals, scope |
| `02-story.md` | Player frame, narrative structure, acts, adaptation policy |
| `03-gameplay.md` | Core loop, current playable mechanics, Blue Test flow, future acts & co-op |
| `04-art.md` | PS1 visual direction, implemented render pipeline, environment, Watchers, Giant & UI |
| `04a-art-direction-spec.md` | Locked 1974 Reopened Annex & Masked Field Explorer visual spec |
| `04b-blue-prologue-world-sketch.md` | Blue Prologue Blender world sketch & reference renders (archived concept pass + live playable divergence notes) |
| `04c-violet-test-world-sketch.md` | Violet Test Phase 1 Blender architecture, GLB assets, named interactive nodes & 8 EEVEE reference renders |
| `05-audio.md` | Sound direction, implemented Web Audio & 1974 tether-radio DSP, voice drop-in sheet |
| `06-tech.md` | Platform, implemented stack, render pipeline, actual `src/` architecture, multiplayer plan |
| `07-decisions.md` | Decision log (D-001 through D-050) |
| `08-open-questions.md` | Unresolved forks, with options |
| `reference/scp-093-canon-digest.md` | What the SCP-093 source material actually says |

## Conventions

- Status tags: **Implemented**, **Decided**, **Proposed**, **Open**, **Superseded**.
- Every new design decision gets an entry in `07-decisions.md`.
- Source facts live in `reference/`; our adaptation choices live in `02-story.md`.

## Source and license

The project adapts **SCP-093** by NekoChris (rewrite) from the SCP Wiki, licensed **CC BY-SA 3.0**.
Source: https://scp-wiki.wikidot.com/scp-093
Audio credits and non-AI CC0 / Public Domain / CC BY sources are tracked in `AUDIO_CREDITS.md`. Confirm full CC BY-SA 3.0 compliance before public release.
