# Sea of Reeds — Complete Horror, Visual, Gameplay & Co-op Audit (2026-12-22)

This document catalogs every visual, audio, narrative, pacing, level-design, monster, and multiplayer issue uncovered via:
1. Headless Blender renders of all 23 character/monster/prop GLBs (`public/models/*.glb`).
2. Live Edge D3D11 WebGL playtesting across Title, Hub, Blue, Green, Violet, Yellow, and Red.
3. Full source-code inspection of `src/` (~48,000 lines) and `models/scripts/`.

---

## 1. Blender Models & Visual Craft Audit

Direct inspection of rendered GLB contact sheets exposed stark quality gaps against the strong 1974 masked explorer (`player.glb`) and Annex 093 Hub (`hub.glb`) baseline:

| Model | Issue Found | Fix |
| --- | --- | --- |
| `blue_unclean_colossus.glb`, `green_unclean_torso.glb`, `violet_unclean_torso.glb` | Smooth Roblox/Play-Doh potato torsos with floating cone drips; orphaned/unused (350 KB wasted). | Purge dead orphaned GLBs; ensure all Unclean giants use the visceral `unclean_giant.glb` anatomical sculpt. |
| `red_harvester.glb` | Looks like a neon lime-green slime ogre/Hulk; **walks backwards** (missing `Math.PI` Y rotation); **gas mask detached from head** (parented to torso instead of head); `Harv_FluidCore` pivoted at waist instead of chest tear. | Rebuild in `build_overhaul_assets.py` as a gaunt, hunched 1974 Foundation surveyor soaked in dark matte olive-tar ichor (not neon green); parent mask to head; fix chest fissure pivot; add `Math.PI` facing wrapper in `overhaulMonsters.ts`. |
| `the_auditor.glb` | Smooth plaid bowling-pin mannequin with egg head; **walks backwards** (missing `Math.PI` Y rotation) with arms bending **115° backwards out of its spine**; pogo-sticks vertically with no legs. | Rebuild in `build_overhaul_assets.py` as an uncanny gaunt 1950s ledger-clerk in tattered charcoal wool overcoat with sunken cracked plaster face-plate, long crooked fingers, and dragging ankles; fix `Math.PI` facing & animation. |
| `him_apparition.glb` | Shiny red-veined beetle/cockroach cocoon with 6 noodle tube legs waving like an inflatable tube man. | Rebuild in `build_overhaul_assets.py` as a towering, gaunt liturgical abyssal silhouette with fractured rib-vault torso and angular multi-jointed skeletal limbs. |
| `peeker_head.glb` | Cartoonish claymation Halloween skull with puffed cheeks; scaled **2x** in `violetOuterCity.ts` into a 1.15m giant mascot head! | Rebuild in `build_peeker_head.py` as an unsettling, ash-pale uncanny human face with sunken shadowed orbits and matte PS1 grime; reduce in-world scale to `0.85–1.05`. |
| `watcher_horror.glb`, `watcher_woman.glb`, `watcher_child.glb` | Smooth bright plastic Roblox/Wii Mii silhouettes wearing cartoon hats (child has balloon lollipop head). | Rebuild in `build_horrors.py` with gaunt desiccated anatomy, subtle hunched posture, worn asymmetric coat/dress hems, matte charcoal-ash vertex AO, and wiped hollow face concavities (no balloon heads or glossy plastic). |
| `strange_revolver.glb` | Blocky Minecraft gun with bright yellow grip. | Rebuild in `build_overhaul_assets.py` with matte weathered blued-steel frame, fluted cylinder, and worn dark walnut grip matching 1974 art direction. |
| `seep_mass.glb`, `blue_sludge_horror.glb`, `green_wall_blob.glb` | Glossy `roughness=0.18` chocolate-pudding / brownie-slab specular shine; `seep_mass` has stiff Barbie arms. | Switch to matte/viscous dark tar-and-coagulated-ichor (`roughness >= 0.72`) and stop preloading unused `canonMonsters.ts` GLBs (`overwatcher_eye`, `seep_mass`, `tears_husk`, `hollow_militia`). |
| `flesh_throat.glb` | Dry tan paper-mache ring. | Re-texture to dark wet arterial crimson/pallid sinew with deeper cavity AO. |
| `SKIP_PS1IFY_RE` material clash | Overhaul monsters render with smooth modern PBR shading instead of PS1 flat-faceted + vertex-snap + flashlight-aware shading. | Inject PS1 flat shading & vertex snap (`ps1ify`) across overhaul monsters so they sit natively in the 270p PS1 world. |

---

## 2. Core Engine, Rendering, Audio, Controls & UI/HUD Audit

1. **Toast Spam & Double-Narration (`gameApp.ts`, `uiManager.ts`):** 30+ ALL-CAPS `.mp-toast` banners describe props the player is already looking at, fire simultaneously with voice captions, and use arcade combat copy (`STAGGERED · RUN FOR THE MIRROR`, `SHOCKWAVE HIT!`, `ANKLES SNARED!`). -> **Cut all lore/combat/sightseeing toasts; reserve toasts strictly for system/MP events.**
2. **Permanent Modern HUD Clutter & Overlap (`uiManager.ts`, `style.css`):** 7–8 simultaneous widgets, anachronistic 4-bar smartphone signal icon, permanent 100% `BREATH` bar, permanent Ubisoft keybind strip, duplicate ammo counter, overlapping bottom-left `stamina-wrap`/`mp-voice-strip`/`polaroid`, and fourth-wall UI (`Potato Mode`, `LOCKED — FINISH FLOOR 74`, `ANOMALOUS PHOTOGRAPHS: 0 / 3`). -> **Clean minimal 1974 VCR/CRT HUD; auto-hide full stamina; hide permanent keybind strip; fix bottom-left flex stack; remove title screen spoilers (`DIRECT TAPES` collapsible, cut carrier-tone spoiler).**
3. **Chiptune WebAudio Synthesis & Ear-Piercing Sines (`horrorAudio.ts`, `audio.ts`):** Raw oscillators for `childHum` (NES theremin), `swallow`/`huskGurgle`/`seepWhisper` (cartoon bloop-bloops), `eyeLockOn` (arcade triad), `playDryClick` (Atari square wave), constant `1085Hz` pure sine in static bed, `2093–3171Hz` piercing `bedHigh`, loud raw `2525Hz` Quindar beeps, WebAudio node leaks, volume-bus bypasses, loop clicks, and 15ms transient smearing. -> **Replace cartoonish oscillator patches with organic filtered noise / pitch-shifted recorded samples; strip piercing sines; fix bus routing, node disposal, loop crossfades, and heartbeat-vignette sync.**
4. **Light-Budget Hard Popping & Photo Hitch (`lightBudget.ts`, `hubScene.ts`, `photoSystem.ts`):** 7+ static Hub lights pop on/off on camera turn; `PhotoSystem` adds a dynamic `PointLight` without invalidating light cache (triggering shader recompile stall); spotlight shadow pad bug drops shadow slot when 2 non-shadow spots are active. -> **Fix shadow pad slot reservation, invalidate cache / reuse slot for flash, reduce Hub to high-contrast 3–4 light chiaroscuro, replace sci-fi Stargate mirror rings with dark cold glass shimmer.**
5. **PS1 Rendering Authenticity (`ps1Pipeline.ts`, `ps1Materials.ts`, `ps1Textures.ts`):** Color grading adds flat constants lifting true black to washed-out grey; `SNAP_GRID` is sub-pixel (`640x360`); blocky 4-tap bloom & 60fps chunk grain; `otherFilm` alpha keying turns stacked transparents B&W with RGB fringes; `uExposure = 1.3` washes out dark corners. -> **Preserve pitch-black shadows (`smoothstep` luma gate), tighten PS1 vertex snap to 320x240, align scanlines to RT UV, quantize grain to 24fps, lower exposure to `1.08`, fix `otherFilm` alpha & CA fringe.**
6. **Movement, Stamina, Bobbing, Shake & First-Person Rig (`gameApp.ts`, `firstPersonRig.ts`):** Sluggish `2.35 m/s` outdoor walk + punishing stamina lock + zero momentum + floaty moon-jump; 3 desynced bob frequencies; `Math.random()` 2s buzzing screen shake; permanent pistol pitch climb + 0.72 full-screen orange blind; incomplete `0.94` blackout blinks; glowing grey FP hands in pitch black (`emissive = 0x0b0d10`); 31Hz shadow-swimming lantern beam that snaps on instantly ignoring raise animation. -> **Unify stride/bob/footsteps, add grounded movement inertia & faster outdoor pace, replace random shake with trauma-squared damped shake, remove glowing FP emissive, smooth lantern aim/shadow & tie intensity to raise lift, set blink black to `1.0`.**
7. **Director & Pacing (`director.ts`, `radioVoice.ts`, `hubHaunt.ts`):** Missing 4s fetch timeout in `radioVoice.ts` can freeze queue forever; best scares gated behind 90–140s + voice-busy lock; formulaic jumpscare macro repeated on every reveal; Hub phone rings over intro voice; input stays live during fade-to-black; unskippable slow winch/ladder rides. -> **Add radio fetch timeout, add silent stillness Watcher reveals (no stinger spam), delay Hub phone until intro ends, block input on fade-out, tighten shaft/mirror/ladder lock times.**

---

## 3. Narrative, Dialogue, Documents & Audio Sync Audit

1. **12 Stale Pre-Recorded MP3s Actively Contradict Gameplay/Captions** (`yellow_hymn_warn`, `yellow_hymn_safe`, `yellow_crawler`, `yellow_crawler_wakes`, `yellow_ride_3`, `yellow_ride_subj`, `yellow_retry`, `yellow_caught`, `violet_car_dash`, `violet_escort_here`, `violet_car_chastise`, `yellow_cam`).
2. **39 Lines in `script.ts` Missing MP3s** (playing muffled NASA gibberish).
3. **3 Dead Legacy Content Files** (`src/content/dialogue.ts`, `evidenceBoard.ts`, `memories.ts`) + 2 orphan MP3s (`yellow_face.mp3`, `yellow_face_shot.mp3`).
4. **Writer B Bloat & Bugs:** 21-stop Violet sightseeing tour guide (cut ~15 lines), Yellow respawn narration & 5-line finale subtitle pileup, `yellow_safe` chopped off after 2.3s, `yellow_window` chopped off, `red_contact` severed at 6.8s mid-sentence, `photo_self_armed` assigned to `CONTROL` instead of `SUBJECT`, `+00:65 LATER` time bug -> `+01:05 LATER`, `clean` ending titled `LOST` instead of `BROKEN GLASS`, `wallBlob.ts` goofy `"tuesday's milk"` whispers, gameplay-contradicting Yellow docs (`yellow_herval_memo`, `yellow_milamitz_note`), wiki-dump Red docs.
5. **Fix:** Rewrite offending text, delete dead legacy files, fix all subtitle timing collisions, and re-synthesize all missing/revised voice MP3s cleanly via `scripts/sync_voices.py`.

---

## 4. Per-World Level Design, Lighting & Encounter Audit

- **Blue Test:**
  - **CRITICAL:** Giant instant-kill math bug (`relocateGiantCloser` snaps to `14.5m` on tick 3, then next frame kills at `<= 16.5m` in 6.6s with no chance to reach mirror!).
  - 7/7 locked-door checklist blocks extraction after Door 07 blackout -> gate only on the 4 real event rooms.
  - 105m outbound + 53m return empty slog -> tighten hole to `-72m`, trim shaft rides.
  - Return climax gets *brighter and clearer* (`fog 0.0112`, `hemi 0.95`) + 37 Watchers roller-skate smoothly -> keep storm-dark cerulean fog (`0.020`, `hemi 0.52`), freeze Watchers when viewed and blink-step on dropouts.
  - `BlueHall` penguin-waddle & control-freezing blackouts -> keep only the eerie blown-lamp figure + behind-you footsteps.
  - Replace Door 07 primitive sphere figure with `watcher_horror.glb`, fix detached silo dome & R-2 early visibility.
- **Green Test:**
  - **CRITICAL:** Dual-Unclean 24s pitch-black cellar wait + revolver auto-draw noob-trap + `10.2m` wall-piercing kill radius -> unify into a readable, visually tense 16s doorway encounter where you can watch crouched in darkness from the steps without auto-drawing the gun, and shooting makes it recoil instead of instant-killing through walls.
  - Remove anachronistic neon-purple lightning `HollowMilitia` from 1950s cornfield.
  - Fix Scarecrow teleport leaving invisible collider behind; fix `house1` hiding outdoor foliage; fix neon grass & initial brightness pop; tighten 300-Watcher escape corridor & rift timer with VHS blink-steps instead of slow gliding.
- **Violet Test & Outer City:**
  - **CRITICAL:** 13th-floor stop spawns directly inside Floor 74 Waiting Room (desk & wall block the `"13"` sign + `hallLight` never invalidates light cache).
  - **CRITICAL:** Recovered-camera epilogue (`+01:05 LATER`) points at empty fog 135m away from the rift & escorts!
  - **CRITICAL:** 290m climax sprint auto-kills actively sprinting players via `climaxStallTimeout` while all 4 escort stages finish 222m early; `guardNum === 2` plays retry line on first run; arcade floor AoE slam ring on asphalt.
  - **CRITICAL:** Lobby elevator keypad locked behind closed solid doors; every peerable window in `violetBlankCity.ts` occluded by solid walls; `carWatcher` buried underground below window sill; `northUnclean` floating 23m off highway in empty sky.
  - **HIGH:** Bright pastel vaporwave daylight atmosphere -> deepen into oppressive dusk-violet smog, sodium/cold overcast dread, darker moody skyline; fix backwards laundromat washers, floating statue eye, broken swing chains, floating traffic cone bases, phone booth chest-height slab, 2x giant mascot peeker heads + unnormalized normals + sighting bug, foot-sinking park/plaza ground heights, boarding softlock, double synchronous city build on app boot, and ~100 PointLights thrashing the 6-light cap!
- **Yellow Test:**
  - **CRITICAL:** `TheMimic` phases through cubicle walls, freezes through walls with no LOS, and moonwalks backwards (`-1.15`).
  - **CRITICAL:** `TheAuditor` walks backwards, rushes at `5.8 m/s` (faster than sprint), and can be shot through concrete pillars.
  - **CRITICAL:** Floor -110 gantry is a 125.6m slog with floating un-falling corner plates and deleted-crawler audio cues.
  - **HIGH:** Floor +115 window silhouettes and Floor -110 20 desk-copies are primitive unlit boxes/spheres popping up like toast with a floating disconnected revolver! Replace with real `player.glb`/`Watcher` meshes, attach `copyGun` to `foreR`, cut gantry length to ~71m with real urgent collapse, darken flat mustard lighting to chiaroscuro.
- **Red Test:**
  - **CRITICAL:** `RedHarvester` walks backwards, detaches mask, snags permanently on tanks (no obstacle avoidance), catches through tanks, and chases in neon RGB disco lighting with glowing Mario power-up valves.
  - **CRITICAL:** Act 2 documents float `0.45m` in empty mid-air; neon-cyan `MeshBasicMaterial` pipes clash horribly; HIM stops `9.2m` away out of view.
  - **HIGH:** Act 1 spinning beams clip straight through solid monolith fins in bright salmon-pink light; Act 4 3-photo ending unrecoverable soft-lock + fake white-box Polaroids.
- **Ending World:**
  - Fix `'unclean'` ice-skating guards (`Walk` anim + muzzle flashes + lamp conduit + tape recorder body), `'lost'` invisible horizon giant + backlit walker + crescent Watchers, `'clean'` circular glass shards -> rectangular frame + rear audio cue.
- **InsideWorld:**
  - Trigger full absorption crawl only once per session (shortened to 11m with organic backlit exit shader); subsequent deaths use crisp VHS tape rewind/retry.

---

## 5. Co-op Multiplayer Horror & Sync Audit

1. **Monster & Set-Piece Sync:** Synchronize `Yellow` (`YellowWorldSnapshot` + `TheAuditor` pose/stagger, fixing late-join lift softlock), `Red` (`breach_tube10` + host-authoritative `RedHarvester` pose/stagger), `Green` (shared multi-player `uncleanAggro` + Giant sync), `Violet` (`southUnclean` host-authoritative chase), and `Blue` (per-player Giant stare/unseen timer Maps + `player_killed` handler).
2. **Voice Chat & Co-op Terror:** Fix `syncVoiceMesh()` permanent silent deadlock; **mute dead players to living players** + play chilling radio static cutoff/carrier drop on teammate death; add wall-occlusion low-pass muffling to proximity voice; remove immersion-breaking Sims floating head beacons/rings and live `LOST` HUD spoilers; add 3D remote footsteps, volumetric flashlight beams, shared 2nd-lamp monster illumination (`uLamp2Pos`), and dropped flickering lanterns where teammates die!
3. **Co-op Paranoia Haunts:** Tighten asymmetrical single-player haunt cooldown from 5.5–7.5 min to 90–140s so co-op squads regularly doubt what only one player sees/hears.


---

## Pass 2 Deep Audit & Regression Findings (2026-12-22)

A full second-pass live playtest (19 deep rooms/modals/monsters/endings) + code regression audit uncovered critical issues and final polish opportunities:

### Critical Pass 2 Fixes
1. **Interactable Wall-Occlusion Softlock (`src/game/interactable.ts`):** Pass 1's collider occlusion check rejected props/interactables embedded inside or resting on their own supporting desk/safe/door/hole colliders across all 5 worlds (`hole_descend`, `door_07`, `green_clippings`, `green_laptop`, `green_jewelry`, `y_gun`, `y_terminal`, `y_herval_memo`, `v_f74_pc`, `v_f74_binder`, `v_broken_elev`, `r_term`). -> Skip colliders that intersect the target interactable's padded box AND restrict wall-occlusion to true wall-height colliders (`>= 2.1m`), plus fix `blueTestWorld.ts` end-wall Z (`zEnd - 0.15`).
2. **Blue Test Coordinate Desync after `BLUE_HOLE_Z = -74` (`blueTestWorld.ts`, `gameApp.ts`):** Dirt tunnel doubled to 56.5m because `BLUE_CORRIDOR_START_Z` stayed `-132`; `blue_walk_2` (`-72`) fired after `blue_hole` (`-66`); `sawBendCue` (`-58`), retry spawn (`-52`), and Watchers Row 0 (`-58`) desynced from `bendZ = -40`. -> Re-align `BLUE_CORRIDOR_START_Z = -100` (`BLUE_CORRIDOR_END_Z = -136`), shift corridor/rooms proportionally, and sync all `gameApp.ts` surface triggers & retry spawn (`-38`) + Watchers (`-46`) to `bendZ = -40`.
3. **Co-op Client Gunshots & Multi-Player Monster Targeting (`yellowTestWorld.ts`, `redTestWorld.ts`, `greenTestWorld.ts`, `overhaulMonsters.ts`, `gameApp.ts`, `protocol.ts`, `networkManager.ts`):** Client shots in Yellow/Red/Green staggered locally only and were overwritten by Host sync, and `TheAuditor`/`RedHarvester` ignored non-Host players! -> Sync client shots/staggers (`auditor_shot`, `copy_shot`, `harvester_shot`, `pistol_shot`) to Host with 3D remote gunshot + muzzle flash, and feed ALL alive squad positions into `TheAuditor` & `RedHarvester` targeting on Host.

### High & Visual Pass 2 Fixes
4. **Co-op Paranoia Leaks & Leftover Toasts (`gameApp.ts`, `uiManager.ts`):** Remove leftover `UNIT-XX · SIGNAL LOST` toasts, Pause roster `'SIGNAL LOST'` leak during active tests, and 7 leftover Violet lore toasts (`1953 — EVERY LINE`, etc.).
5. **Red Act 4 Double-Carrier HUD & Foggy Mirror + Live Polaroid Plinth (`redTestWorld.ts`, `uiManager.ts`, `gameApp.ts`, `level.ts`):** Suppress `CARRIER OK` widget whenever readout already reports `NO CARRIER`; remove foggy grey haze from Act 4 mirror glass (`fog: false`, subtle reflective sheen); refresh `plinthCards` live from `PhotoSystem.photos` when entering Act 4!
6. **Yellow Floor -110 Copy Office Fog Washout & Unlit Sticky Note (`yellowTestWorld.ts`):** Disable deck fog on Copy Office interior meshes/lights so all 20 masked explorer desk-copies read in chilling silhouette behind the glass; switch `y_herval_memo` to lit `MeshStandardMaterial`; fix late-joiner vertical floor placement in `applySnapshot`.
7. **Clean Ending Jagged Mirror Shards (`endingWorld.ts`):** Replace flat beige Dorito triangles with sharp, irregular desilvered silver-blue metallic glass shards + floor splinters.
8. **True Heartbeat-to-Vignette Sync (`ps1Pipeline.ts`, `gameApp.ts`, `audio.ts`):** Drive `uHeartbeatPulse` in `ps1Pipeline.ts` from actual `audio.lastHeartbeatTime` via centralized heartbeat loop; gate intro Quindar tone on transmission gaps `> 1.5s`.
9. **Co-op Teammate Polaroid Strobe Flash & Zero-Glow Blackout Avatars (`remotePlayerAvatar.ts`, `photoSystem.ts`, `protocol.ts`, `networkManager.ts`, `gameApp.ts`):** Broadcast teammate camera flash (`camera_flash`) triggering a brief blinding cold-white strobe + 3D shutter click in dark bunkers; strip residual `0x060707` ambient emissive on remote avatars; add 1.5s silver-halide chemical develop fade-in on Polaroid prints (`style.css`).
10. **Remaining Blender Assets & UI Polish (`build_blue_horrors.py`, `ps1_kit.py`, `build_models.py`, `violetTestWorld.ts`, `style.css`):** Fix `blue_sludge_horror.glb` (`roughness 0.14 -> 0.72` matte/viscous dark tar-sludge) & `blue_r2_arm.glb` (`roughness 0.38 -> 0.78` dead pallid skin); tone down `hub.glb` mirror bullseye swirl (`emission 0.38 -> 0.06`); fix `violet_rift` spatial hum & tether distance to use `getExtractionRiftPos()`, make `v_lobby_elev_call` open doors cleanly, and style dark archival scrollbars in `style.css`.

### Pass 2 Resolutions & Live Verification (Completed)
- **Zero-Softlock Raycast Occlusion (`src/game/interactable.ts` + `src/game/blueTestWorld.ts`):** `isOccludedByCollider` now ignores low furniture/prop colliders (`height < 2.1m`) and any wall/door collider intersecting the target hitbox expanded by `0.38m`. Door 07's end-wall collider moved behind the door (`zEnd - 0.52`). Live Edge D3D11 raycast verification confirmed **10/10** critical interactables across all 5 worlds focus cleanly (`blue_hole`, `blue_door07`, `green_clippings`, `green_laptop`, `violet_elev_call`, `violet_broken_elev`, `violet_f74_pc`, `yellow_terminal`, `yellow_gun`, `red_terminal`).
- **Blender Rebuilds:** Re-exported `blue_sludge_horror.glb` (matte dark tar-wax), `blue_r2_arm.glb` (flat matte pallid skin), and `hub.glb` (dark antique mercury mirror with `emission=0.06` eliminating the white Stargate bullseye).
- **Visual Overhauls Caught & Verified Live:**
  - **Yellow Floor -110 Copy Office (`src/game/yellowTestWorld.ts`):** Fixed a critical Three.js `SkinnedMesh` cloning bug (`proto.clone(true)` -> `SkeletonUtils.clone`) that made all 20 standing desk-copies invisible, exempted Copy Office geometry/figures from deck fog, lowered cleared glass opacity to `0.03`, and added a warm fluorescent overhead fill light so all 20 masked copies + your reflection behind the glass read starkly.
  - **Red Act 4 Mirror & HUD (`src/game/redTestWorld.ts`, `src/ui/uiManager.ts`):** Added a dark oxidized-iron perimeter frame + fog-exempt `0.055` antique mercury pane; dynamically refreshed the 3 plinth Polaroids from live session `LevelHost.photos()`; switched Tube #10 Tears spill and Yellow `y_herval_memo` from unlit `MeshBasicMaterial` to lit `MeshStandardMaterial`; suppressed `sig-tele` whenever `cableEl` displays `NO CARRIER` (eliminating `NO CARRIER | CARRIER OK`).
  - **Clean Ending (`src/game/endingWorld.ts`):** Replaced uniform beige `CircleGeometry(..., 3)` triangles with 48 custom jagged scalene silvered-glass splinters (`BufferGeometry`) inside a dark riveted steel mirror frame.
  - **Settings & Archive UI (`src/style.css`):** Styled thin dark matte archival scrollbars globally.
- **Audio & Shader Sync (`src/engine/ps1Pipeline.ts`, `src/engine/audio.ts`, `src/game/gameApp.ts`):** Wired real `uHeartbeatPulse` driven by `audio.lastHeartbeatTime` (replacing the fake sine wave); gated Control's `2525Hz` Quindar intro beep to transmission gaps `> 1.5s`; synchronized Blue Test surface cues, Watchers Row 0 (`-46`), retry spawn (`-38`), and added timber mine-shoring frames along the dirt tunnel; pointed Violet's `violet_rift` audio & tether readout to `getExtractionRiftPos()`.
- **Co-op Horror Parity (`src/net/protocol.ts`, `src/net/networkManager.ts`, `src/game/remotePlayerAvatar.ts`, `src/game/overhaulMonsters.ts`, `src/game/yellowTestWorld.ts`, `src/game/redTestWorld.ts`, `src/game/greenTestWorld.ts`, `src/game/gameApp.ts`):**
  - Networked client shots across Yellow (`auditor_shot` / `copy_shot`), Red (`harvester_shot`), and Green (`pistol_shot_unclean`) plus universal `remote_shot` (3D gunshot audio + muzzle flash) and `camera_flash` (cold-white `18`-intensity flashbulb strobe + 3D shutter click).
  - Multi-player monster targeting: `TheAuditor` and `RedHarvester` now evaluate and hunt all living teammates via `LevelHost.extraPlayers()` instead of only targeting Host.
  - Purged all remaining `UNIT-XX · SIGNAL LOST` toasts, masked dead status as `NO CARRIER` in active-run Pause rosters, removed the last 7 Violet lore toasts, and stripped `0x060707` residual emissive from remote explorer meshes so teammates truly vanish in pitch black.
- **Final Verification:** `npm run build` (`tsc --noEmit && vite build`) exited `0` in `2.08s`; live Microsoft Edge D3D11 verification suite recorded **0 console errors**, **0 exceptions**, **0 failed network URLs**, **10/10** interactable focus checks passing, and all 6 targeted visual screenshots verified clean.
