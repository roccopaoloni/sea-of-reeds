# 07 - Decisions

One entry per decision, however small. Status: **Accepted** (user chose it), **Proposed** (my suggestion, not yet confirmed), **Superseded**.

---

## D-001 - Adapt SCP-093
- Date: 2026-12-13
- Status: Proposed
- Decision: The project is an adaptation of SCP-093 (NekoChris, SCP Wiki, CC BY-SA 3.0).
- Rationale: The source already contains a world, a structure and a tone that fit the intended game.
- Consequences: Attribution and share-alike obligations apply.

## D-002 - Adventure, not friendslop
- Date: 2026-12-13
- Status: Accepted
- Decision: Build an atmospheric adventure game, not a 1-4 player party horror game.
- Rationale: The logs are reports, not a party scenario; adventure pacing and eerie vastness pull against four people shouting.
- Consequences: Co-op becomes optional and later, not the core.

## D-003 - Solo-first, co-op later
- Date: 2026-12-13
- Status: Proposed
- Decision: Design and build single player first; keep co-op as a later option.
- Rationale: Netcode multiplies scope; the adventure must be fun alone.
- Consequences: No multiplayer in the first playable.

## D-004 - The player is the next expedition
- Date: 2026-12-13
- Status: Accepted
- Decision: The player is a Foundation agent sent through after the previous test program, when the mirror reactivates.
- Rationale: Gives a reason to be in the hub, a reason to go back, and a clean knowledge boundary.
- Consequences: The previous expedition's fate becomes the opening mystery.

## D-005 - Recap as a quick cinematic
- Date: 2026-12-13
- Status: Accepted direction; format Proposed
- Decision: Recap the previous expedition in 1-2 minutes, not a long cutscene. Proposed format: a ~90 s CRT debrief tape in the hub.
- Rationale: The player needs the emotional context without losing control or sitting through lore.
- Consequences: The tape is optional to watch; the world must repeat what matters.

## D-006 - Memories are an overlay
- Date: 2026-12-13
- Status: Accepted
- Decision: Memory sequences play over the present room; the player stays where they are. They are not entered scenes.
- Rationale: Tenser, simpler, and keeps the body vulnerable in the present.
- Consequences: The present must be observable enough to stay fair while the memory plays.

## D-007 - Memory danger is attention, not permanent debuffs
- Date: 2026-12-13
- Status: Accepted
- Decision: Listening is risky, but it never applies a permanent penalty. Costs are immediate and situational: attracted Unclean, elapsed time, drained battery, closed doors. Listening can be stopped at any time and what was heard is kept.
- Rationale: Permanent taxes get optimized away and make players skip the best content; the game is already tough.
- Consequences: Essential clues must arrive early; full listening is optional depth.

## D-008 - Knowledge-gated progression
- Date: 2026-12-13
- Status: Proposed
- Decision: Progress comes from understanding (documents, conclusions, memory) rather than keys or stats.
- Rationale: Matches the source's documentary form and keeps scope cheap.
- Consequences: The journal must be a real puzzle board, not a lore dump.

## D-009 - The Unclean absorb, they do not kill
- Date: 2026-12-13
- Status: Proposed
- Decision: Being caught is a state with escape and memory-space consequences, not a death screen.
- Rationale: The source says absorbed people stay conscious inside; that is more interesting than combat.
- Consequences: Needs an escape sequence design and a failure-state plan.

## D-010 - Documents are 3D objects; light reveals layers
- Date: 2026-12-13
- Status: Proposed
- Decision: Notes are handled physically; the disc's colored light reveals different text layers.
- Rationale: Reading becomes an action, tied to the game's central object.
- Consequences: Needs a document rendering system and legibility testing.

## D-011 - No long cinematics, no walls of text
- Date: 2026-12-13
- Status: Accepted
- Decision: Keep every note to a screen and every cutscene short. Everything else is environment, sound or a playable beat.
- Rationale: The user explicitly asked for dynamic delivery.
- Consequences: Writers must cut canon aggressively.

## D-012 - Never fully explain He
- Date: 2026-12-13
- Status: Proposed
- Decision: He remains a cosmic entity the player can only partially understand.
- Rationale: The source deliberately withholds it; explanation kills the horror.
- Consequences: Endings must work with partial knowledge.

## D-013 - Keep the design record in this folder
- Date: 2026-12-13
- Status: Accepted
- Decision: All decisions go into `docs/*.md`, with each decision logged here.
- Rationale: The project outlives any one conversation.
- Consequences: These docs are the source of truth for design.

## D-014 - PS1 aesthetic through the render pipeline
- Date: 2026-12-13
- Status: Proposed
- Decision: Achieve the look with a low-res render target, vertex snapping, affine UVs, baked lighting, fog and dithering.
- Rationale: Cheap, authentic, and makes every authored asset look correct.
- Consequences: Text readability and shader portability must be tested early.

## D-015 - Five tests become acts around one hub
- Date: 2026-12-13
- Status: Proposed
- Decision: Use Blue as prologue, Green/Violet/Yellow as acts, Red as finale, with the containment cell as hub.
- Rationale: The source is already episodic; this compresses it without losing its spine.
- Consequences: Not every room of every log survives the cut.

## D-016 - One player, one color
- Date: 2026-12-13
- Status: Accepted in principle; details Open
- Decision: Each player has a single color, and that color is their lens on E-093. The disc takes the hue of whoever holds it (source rule: hue reflects the holder's regrets). A player's color determines what their light reveals, which layer of a room they can see, which memories they can hear, and which destination the mirror opens for them. In co-op, players in the same room see different layers and must describe them to each other. Solo play still follows the rule: one player, one color.
- Rationale: It is the most SCP-specific rule in the source, it gives co-op asymmetry without extra content, and it turns the disc into a character rather than a key.
- Consequences: Essential content can never be gated behind another player's color. Assignment is settled in D-017; how often it changes is settled in D-018.

## D-017 - Color comes from a short intake about regrets
- Date: 2026-12-13 (Superseded 2026-12-14 by **D-043**)
- Status: **Superseded**
- Decision: At the start (and for each co-op player), a short intake asks what you regret. The answers set your color.
- Rationale: Originally intended to tie the disc's color rule to a personal prompt.
- Consequences: Implemented initially as a 3-question CRT intake, then removed in D-043 in favor of instant random per-player color assignment so multiplayer portal routing stays snappy and unpredictable.

## D-018 - Color is fixed per crossing, re-read at act breaks
- Date: 2026-12-13
- Status: Accepted
- Decision: A color does not change mid-crossing. At act breaks it is re-evaluated against what the player has done.
- Rationale: Stable enough to plan around, but able to evolve with the story. Avoids mood-ring reactivity.
- Consequences: The player must be able to understand why it changed.

## D-019 - The first slice is the Blue prologue
- Date: 2026-12-13
- Status: Accepted
- Decision: The first playable is the Blue prologue: plains, hole, bunker corridor.
- Rationale: No enemy, cheapest art, and it teaches scale, descent, documents and the first memory overlay.
- Consequences: No Unclean AI is needed for the slice; the memory and document systems are.

## D-020 - First-person camera
- Date: 2026-12-13
- Status: Accepted
- Decision: The game is first person.
- Rationale: The player is the camera of a recovered feed; it also matches the memory overlay, where the present must be visible around the past.
- Consequences: No fixed-angle camera system. FOV and head bob are tuning matters.

## D-021 - Being absorbed is an escape sequence
- Date: 2026-12-13
- Status: Accepted
- Decision: When the Unclean catches you, you enter a short playable escape sequence inside it. Escape costs time and items and shows the minds within. It is not a plain game over.
- Rationale: The source says absorbed people remain conscious inside; that is the best horror idea available.
- Consequences: Needs its own small level/state per act, budgeted carefully.

## D-022 - Frequent checkpoints
- Date: 2026-12-13
- Status: Accepted
- Decision: The game autosaves at frequent checkpoints.
- Rationale: Horror without lost progress; the tension stays in the moment.
- Consequences: Checkpoint placement must not defuse the Unclean encounters.

## D-023 - Tears are mechanical and narrative
- Date: 2026-12-13
- Status: Accepted
- Decision: Using Tears attracts the Unclean and changes which memories the player can hear. Heavy use is an ending path, not a game over.
- Rationale: It makes the sacrament a real trade and ties it to the memory system.
- Consequences: Needs a visible enough feedback loop that players understand the trade.

## D-024 - Absorption first, rare death
- Date: 2026-12-13
- Status: Accepted
- Decision: Absorption by the Unclean is the main failure. Physical death is rare. The game uses checkpoints.
- Rationale: Keeps the horror of the source (being taken) as the main stake instead of a shooter's death loop.
- Consequences: Death still needs rules; the escape sequence carries most of the failure design.

## D-025 - The ending is a final choice where both options cost
- Date: 2026-12-13
- Status: Accepted
- Decision: The player chooses between sealing the mirror and staying. Both cost something the player chose earlier.
- Rationale: A choice between two losses is more SCP than a good/bad ending.
- Consequences: The costly thing must be established in act 1.

## D-026 - The toll is something the player chose earlier
- Date: 2026-12-13
- Status: Accepted
- Decision: To return, the disc takes an object, person or memory the player chose earlier.
- Rationale: The cost is personal and premeditated by the player.
- Consequences: Needs a clean way to select and remember the pledge.

## D-027 - The revolver is a story object
- Date: 2026-12-13
- Status: Accepted
- Decision: If the player finds the magnetic-rail revolver, it is a story object. It never solves the Unclean.
- Rationale: The source's gun is a narrative artifact with a disturbing history, not a combat solution.
- Consequences: It can open a scene, a confession or a bad ending, but no enemy needs a combat AI.

## D-028 - The journal is a hub evidence board
- Date: 2026-12-13
- Status: Accepted
- Decision: In the field, documents file themselves automatically with no menu. Deduction happens only on the evidence wall in the containment cell, where the player pins clues together and the game confirms conclusions.
- Rationale: Keeps the knowledge-gating pillar without turning exploration into spreadsheet management. The board is a place you choose to visit.
- Consequences: The hub must stay interesting to return to; the board needs a clean UI and a reason to use it beyond the main path.

## D-029 - The 1972 agent is a found journal plus one echo
- Date: 2026-12-13
- Status: Accepted
- Decision: His report is a document the player finds, and one memory echo shows a moment of his last crossing.
- Rationale: Gives the report a face without turning him into a companion.
- Consequences: The echo must not contradict what the report says.

## D-030 - The handler is a human voice with limited knowledge
- Date: 2026-12-13
- Status: Accepted
- Decision: A dry human radio voice in the hub, who knows less than they pretend.
- Rationale: A fallible voice keeps the mystery alive; an AI or a liar would make the hub about them.
- Consequences: They need reasons to be wrong that are not plot holes.

## D-031 - The pond kid is an easter egg document
- Date: 2026-12-13
- Status: Accepted
- Decision: The modern-sounding kid from the source appears as a missable document, not a companion.
- Rationale: It is a wonderful inexplicable detail, not a load-bearing character.
- Consequences: It must be findable but not required.

## D-032 - The High Fathers are one distant glimpse
- Date: 2026-12-13
- Status: Accepted
- Decision: They are shown once, far away (a sky platform), and never converse.
- Rationale: The rulers who left are scarier as a rumor with one silhouette.
- Consequences: No dialogue or AI for them.

## D-033 - Handler voice only in the slice
- Date: 2026-12-13
- Status: Accepted
- Decision: Only the handler is voiced; everything else is text and sound.
- Rationale: Cheap, keeps the quiet, and gives the hub one human presence.
- Consequences: Text must carry the rest; subtitles always.

## D-034 - Co-op shape is shared expedition, drop-in
- Date: 2026-12-13
- Status: Accepted (later feature)
- Decision: If co-op is built, it is 1-4 players in the same world, drop-in, splitting up to follow different clues.
- Rationale: The user chose it over the asymmetric field/hub version.
- Consequences: Still solo-first (D-003); the one-player-one-color rule must not block solo progress.

## D-035 - Target length is 4-6 hours
- Date: 2026-12-13
- Status: Accepted
- Decision: The full game is a tight 4-6 hours.
- Rationale: One strong idea per act, replayable, no filler.
- Consequences: Canon must be cut hard; each act earns its length.

## D-036 - Text renders at native resolution
- Date: 2026-12-13
- Status: Accepted
- Decision: The world renders at 320x240, but documents and UI text render crisp at native resolution.
- Rationale: The aesthetic should not make the game unreadable.
- Consequences: Two rendering layers to maintain; the UI must still look period-correct.

## D-037 - Stack: TypeScript + Vite + Three.js
- Date: 2026-12-13
- Status: Accepted
- Decision: Build with TypeScript, Vite and Three.js (WebGL2).
- Rationale: Types for content data and systems, fast builds, the rendering library the concept is built around.
- Consequences: The repo needs a clean content-data layer, not just scene code.

## D-038 - Co-op transport: PeerJS / WebRTC
- Date: 2026-12-13
- Status: Accepted (later feature)
- Decision: If co-op is built, players connect directly through PeerJS/WebRTC rather than a game server.
- Rationale: Friends can play without infrastructure.
- Consequences: Host-authoritative simulation; NAT/signaling edge cases; no dedicated-server features.

## D-039 - Plan for CC BY-SA compliance
- Date: 2026-12-13
- Status: Accepted
- Decision: Credit the source author, keep the same license on adapted content, and verify the terms before release.
- Rationale: The source is CC BY-SA 3.0; the project is a derivative.
- Consequences: The repo and the game need visible attribution; distribution terms must be checked before launch.

## D-040 - Working title: Sea of Reeds
- Date: 2026-12-13
- Status: Accepted
- Decision: The working title is **Sea of Reeds**.
- Rationale: It is the older name of the Red Sea, so it points at the source without being SCP-obvious, and it evokes a crossing into another land.
- Consequences: It is a working title; the final name can change.

## D-041 - Physics: capsule + raycasts
- Date: 2026-12-13
- Status: Accepted
- Decision: Use capsule movement, raycast interaction and simple collision volumes. No physics engine in the slice.
- Rationale: The game is walking, hiding and listening; an engine would add tuning cost for verbs the game does not need. Collision stays behind an interface so an engine can be added later.
- Consequences: Scripted doors and props; no ragdolls or stacking in v1.

## D-042 - Locked Art Direction: 1974 Reopened Annex & Masked Field Explorer
- Date: 2026-12-13
- Status: Accepted
- Decision: Lock in the hybrid visual direction combining aged 1960s/70s Cold War containment brutalism with decaying analog archive horror (peeling damp concrete walls, broken lighting, draped quarantine tarp over a tarnished mirror, 04:00 stopped clock, reel-to-reel tape mainframe, CRT debrief station) and a masked Cold War military-surplus Field Explorer protagonist (waxed-canvas parka, wool watch-cap + caver headlamp, vintage rubber hood-mask with brass eyepieces, snout, corrugated hose and chest filter canister, aluminum-frame rucksack, 16mm shoulder cam, boxy 1960s lantern). Full visual specification recorded in `04a-art-direction-spec.md` with reference assets in `models/`.
- Rationale: Pure clean bunker/military felt too modern and generic; pure domestic tape vault lost the Foundation containment weight; an exposed low-poly face broke the uncanny horror tone. The aged 1974 annex + masked surplus explorer hits the exact eerie, timeless, expedition-focused mood of SCP-093.
- Consequences: All future environments, props, first-person hands, mirror reflections, and co-op avatars follow `04a-art-direction-spec.md` (no modern SWAT gear, no exposed player face, strict 1950s–70s analog materiality, 64–128px nearest-filtered textures, and high-contrast chiaroscuro lighting).

## D-043 - Random per-player disc color assignment (Supersedes D-017)
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision: Remove the cryptic 3-question intake mechanic entirely and assign each player a random SCP-093 disc color (`blue`, `green`, `violet`, or `yellow`) via `pickRandomDiscColor()`.
- Rationale: Answering cryptic questions slowed down lobby entry and didn't scale cleanly to multiplayer. Random per-player color assignment keeps lobby flow immediate and makes each player's assigned color directly determine where the mirror portal takes the expedition when multiplayer and additional worlds are added.
- Consequences: Removed `INTAKE_QUESTIONS`, `showIntakeFlow`, and the Desk CRT intake prompt; untouched pedestal disc shifts immediately to the player's random color upon pickup.

## D-044 - First-person lobby disc placement animation on the mirror
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision: Before crossing into a portal from the Annex 093 Hub, play a first-person animation of the character stepping up to the mirror, reaching forward to press their glowing disc flat onto the glass, retracting their hand as the disc adheres to the surface, and triggering a colored liquid-mirror activation ripple before stepping through.
- Rationale: Physically placing SCP-093 against the mirror is the iconic SCP-093 ritual and visually signals whose color is opening the portal (especially important for future multiplayer).
- Consequences: Added `mirrorPlaceSeq` in `gameApp.ts`, reach/retract pose controls in `firstPersonRig.ts`, and world-space placed disc + ripple shader in `hubScene.ts`.

## D-045 - Bunker return gated on exploring all 7 doors
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision: Prevent Control from recalling the player early—and prevent the shaft tether cable from pulling the player back up—until every single door in the bunker corridor (`L-1`, `R-1`, `L-2`, `R-2`, `L-3`, `R-3`, and `07`, including L-1's room event, R-2's scare, and Door 07's scare) has been explored.
- Rationale: Previously, returning after L-1 or R-2 triggered extraction too soon and let players skip half the bunker. Gating return on all 7 doors ensures every environmental story beat and scare is experienced cleanly regardless of exploration order.
- Consequences: Added `getMissingBunkerDoorLabels()` / `areAllBunkerDoorsExplored()` in `blueTestWorld.ts`, updated HUD objective tracking, added early-return reminder + order-independent Control recall lines in `gameApp.ts`.

## D-046 - Door 07 climax: dead silence, three knocks, silhouette reveal, slam + sludge, and cascading corridor lamp blowout
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision: Inspecting Door 07 (the barricaded last door) triggers a multi-beat scare: fluorescent hum cuts to dead silence -> three slow heavy knocks behind the steel -> door creaks open revealing a motionless achromatic silhouette inches away -> door slams violently shut as wet brown sludge seeps under the threshold -> every corridor fluorescent lamp blows out in sequence from Door 07 back to the dirt tunnel, forcing retreat on lantern light with frantic updated Control dialog.
- Rationale: Gives the corridor's dead end a true climax that physically forces the player back down the dark hall rather than ending on a static locked message.
- Consequences: Added `door7Silhouette`, `door7VoidLight`, `door7SludgePool`, and per-fixture `blown` cascade in `blueTestWorld.ts`, plus new blackout radio lines (`blue_door7_blackout_retreat`, `blue_door7_blackout_more`).

## D-047 - Watchers always track the player
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision: All 37 achromatic Watchers continuously turn their bodies and heads to face the player (turning faster when you walk right among them, with subtle eye-level head pitch).
- Rationale: Walking among 37 motionless silhouettes that silently pivot to stay locked onto you delivers pure uncanny dread without breaking their stillness.
- Consequences: Updated `watcherFigures` in `blueTestWorld.ts` to track per-watcher head mesh, turn speed, and smooth shortest-angle yaw/pitch updates.

## D-048 - Watching Giant final stage: Uncanny VHS Dropout Snap-Kill + .38 Revolver counterplay
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision: Remove the Watching Giant's `34m` stop limit. It remains eerily motionless while observed, advancing in unseen leaps or VHS stare-dropouts down to a crushing `16.5m` overhead loom (with an urgent Control warning). Letting either timer expire one more time from close range triggers a violent VHS blackout snap-kill where its colossal smooth featureless face (showing any `.38` bullet craters) fills the screen inches away before cutting to `BLUE TEST · SIGNAL LOST` with an instant `RETRY RETURN SPRINT` button. Firing the canon 5-round `.38` revolver into its face craters it and staggers its advance timers (`2.4s`) without killing it.
- Rationale: Keeps the Giant unsettlingly still (pure analog horror, no clunky chase loop) while reminding curious players who linger or stare too long that it is lethal, and gives the canon `.38` revolver meaningful tension-driven counterplay.
- Consequences: Added `uCloseKill` mist pullback, `snapGiantInFrontOfFace`, stagger timer, `blue_giant_overhead` warning, and `showBlueTestKilled` / `retryReturnSprint`.

## D-049 - 1974 Analog Tether-Radio DSP & 21-Line Drop-In Voice Sheet
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision: Route all radio voice lines through a live Web Audio 1974 Mission Control DSP chain (tape wow/flutter, carbon-mic EQ, saturation, room slapback, keyed static, NASA Quindar tones) with `.wav`/`.ogg`/`.mp3` drop-in overrides in `public/audio/voice/lines/` and 1969 Public Domain NASA fallback recordings. Track all active lines in `public/audio/voice/CHATTERBOX_BATCH_SHEET.md`.
- Rationale: Keeps production lightweight while making any clean dry voice recording (live mic or Chatterbox) sound authentically like 1974 tethered console audio.
- Consequences: 9 of 21 active lines are currently recorded in `public/audio/voice/lines/`; 12 remain queued in `CHATTERBOX_BATCH_SHEET.md`.

## D-050 - 5-Player Canon-Ordered Multiplayer Lobbies & WebRTC Voice (Expands D-034, D-038, D-043)
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision:
  - **Max 5 players** per lobby, matching the 5 original SCP-093 canon test colors in strict order: **Blue → Green → Violet → Yellow → Red** (`CANON_COLOR_ORDER` in `src/content/intake.ts`).
  - **Transport & Lobbies:** Host-authoritative **PeerJS / WebRTC** (`src/net/networkManager.ts`) with shareable 6-character room codes and `?join=CODE` invite links; no dedicated server required.
  - **Annex 093 Hub as Live 3D Lobby:** Hosting or joining drops players directly into the 3D Annex 093 Hub. Each player receives a unique random color (guaranteeing the current required canon color—starting with Blue—is always assigned). Anyone can pick up their disc from the pedestal; only the holder of the next required canon color can activate the mirror, pulling the entire squad through together (routing to Blue Test until later color worlds are built).
  - **WebRTC Proximity + 1974 Radio Voice Chat (`src/net/voiceAudio.ts`):** Mesh WebRTC audio routed through dual Web Audio paths—3D HRTF proximity audio when close and at the same elevation, seamlessly crossfading into the 1974 tether-radio DSP filter over distance, across the 48m shaft, or while spectating. Supports Push-to-Talk (`V`), Open Mic, Mute (`M`), and silent listen-only fallback without a mic.
  - **Blue Test Co-op & Spectator Mode:** Shared host-authoritative doors, scares, 7-door checklist, Watchers, and Watching Giant; independent pulley shaft rides; remote masked explorer avatars (`player.glb` in `src/game/remotePlayerAvatar.ts`) with visible colored discs, aimed lantern beams, and `.38` muzzle flashes; Giant snap-kill or early extraction transitions the player into live teammate Spectator Mode (`[A/D]` switch feed) until all survivors extract or a team wipe triggers host-led return-sprint retry.
- Rationale: Ties lobby size and progression directly to SCP-093's 5-color canon (preventing starting on Red), preserves the eerie atmospheric tone via spatial/radio voice and masked explorer avatars, and keeps hosting zero-infrastructure via PeerJS.
- Consequences: Added `peerjs`, `src/net/` (`protocol.ts`, `networkManager.ts`, `voiceAudio.ts`), `src/game/remotePlayerAvatar.ts`, multiplayer HUD/Pause/Lobby/Settings UI, and host-authoritative sync hooks in `hubScene.ts`, `blueTestWorld.ts`, and `gameApp.ts`.

## D-051 - Level Green (Act 1 — The Farmhouse): Full Blender-to-Game Pipeline & Log-Faithful Horror Pacing
- Date: 2026-12-14
- Status: Accepted & Implemented
- Decision:
  - **Blender-to-Game Authoring (`models/scripts/build_green_test.py`):** Author the entire Level Green two-story 1950s farmhouse (with architectural corner boards, belt course, roof fascia, shuttered muntin windows, porch balusters, fireplace hearth, kitchen clutter, warm bunker desk lamp + corkboard, and open shelter stair entry), cellar, white concrete bunker, interior props, hatted rotted scarecrow, distant skeletal farm windmill, ~4km Silver Feathers city skyline, and articulated colossal crawling torso Unclean in Blender 5.3 (`models/blend/green_test.blend` + EEVEE verification renders in `docs/reference/green-test/`), exporting `green_farmhouse.glb`, `green_props.glb`, and `green_unclean_torso.glb` directly into `public/models/` for live Three.js loading in `src/game/greenTestWorld.ts`.
  - **Blue-Parity Shaders, Foliage & Atmosphere (`src/game/greenTestWorld.ts`):** Reuse `ps1Textures.ts` (`plainsGround`, `grassBlade`) across a `1200m × 1200m` vertex-colored farmland (dead dark barren tilled field surrounded by 24,000 wind-swaying emerald reed tufts parted cleanly along the dark steel tether), camera-anchored storm sky dome (`uThreat`), Blue's exact Mist-Shroud Shader on both crawling torso Unclean, 300 smooth organic achromatic Watchers (20-seg Lathe coat + curved hanging arms + gaunt cranium in linear ink-charcoal), 160 floating interior dust motes, volumetric Fresnel light cones (shelter stairs, bunker bulb, Children's window), flickering cellar light, warm bunker desk pool, trembling drawn sidearm during stealth watch, and tunnel peering-figure rim-light + VHS dropout flash.
  - **Progression & Access (Resolves Q-027):** Completing Blue Test advances the Annex 093 Hub's required canon disc color from `blue` to `green` and routes the mirror directly into Level Green (both Solo and 1–5 player Co-op), paired with a direct `ENTER GREEN TEST` button on the title screen for instant playtesting.
  - **Log-Faithful Psychological Horror Pacing:** Keep the canon ~38s cellar stealth watch of two colossal elastic-armed crawling torso Unclean tense and interactive (crouch, keep lantern off and stay still at the shelter steps) and keep the window-wipe reveal of ~300 motionless staring achromatic Watchers + egress + colossal subterranean groaning vibration purely psychological (no combat).
  - **Recovered Documents & Scope:** Match Blue Test's slice architecture with crisp native-res readable modals for Herverf Jakulsiv's Bound Diary (`DOC-E093-G1`) and the Silver Feathers / Glorious Song Clippings (`DOC-E093-G2`), procedural `Faithful OS` chime & subterranean groan audio, `uGreenGrade` PS1 post-process tinting, and full multiplayer action/snapshot sync, saving Memory Overlays and the Hub Evidence Wall for the subsequent campaign pass.
- Rationale: Establishes a fast, repeatable Blender-to-Three.js authoring workflow for Acts 1–Finale while faithfully translating every beat of the SCP-093 Green Test log into playable PS1 analog horror.
- Consequences: Added `models/scripts/build_green_test.py`, `models/blend/green_test.blend`, `public/models/green_*.glb`, `docs/reference/green-test/*.png`, `src/game/greenTestWorld.ts`, `uGreenGrade` in `ps1Pipeline.ts`, `green_jakulsiv_diary` & `green_silver_feathers_clippings` in `documents.ts`, procedural audio FX in `audio.ts`, and Green co-op sync in `protocol.ts`, `networkManager.ts`, `uiManager.ts`, and `gameApp.ts`.

## D-052 - Level Violet (Act 2 — Downtown & X.E.A. Research Partners Inc.): Full Blender-to-Game Pipeline & Blue-Parity Shaders
- Date: 2026-12-14
- Status: Accepted & Implemented (Phase 1 Blender Assets + Phase 2 Playable `violetTestWorld.ts`)
- Decision:
  - **4-Person Armed Escort Squad:** In solo play, 4 scripted 1974 Foundation armed escort NPCs (`violet_escort.glb`, matching `04a-art-direction-spec.md` Cold War surplus aesthetic—no modern SWAT) arrive through the mirror after the player enters the immaculate 4th streamlined car, place the wireless video receiver (`V_WirelessReceiver`), escort the player through X.E.A., plant the C4 breach on Floor 74, pull the player out from the parting achromatic Watchers, and leave one member behind during the expressway sprint. In co-op, extra human players replace NPC escort slots.
  - **Blue-Parity Shaders, Volumetrics & Wireless Feed Degradation:** Apply Level Blue's signature atmospheric architecture directly to Level Violet—camera-anchored bruised-violet storm-strata Sky Dome, per-zone exponential fog/exposure transitions, volumetric Fresnel light shafts (lobby troffer, Floor 114 open window sunbeams, sterile Floor 74 white hallway strips, amber containment capsule uplights), 160 floating interior dust motes (intentionally absent in Floor 74's canon dust-free white hallway), Blue's 24-segment Lathe achromatic Watchers shader (peering car face + 18 parting/closing Floor 74 Watchers), Blue's Mist-Shroud Unclean shader on both expressway crawling torsos, `uVioletGrade` PS1 post-process tinting, and canon wireless video interference after harness removal.
  - **Interactive Faithful OS Terminals & Elevator Keypad:** Implement crisp diegetic native-res modals for the Lobby `Faithful OS` login lockout (1 failed attempt powers the unit off), the Floor 74 Praying-Hands `Faithful OS` desktop & 1953 appointment viewer (left- or middle-click year folders), and an interactive elevator keypad missing floors **13** and **113** with a tense real-time ride that audibly slows/drags while passing those missing floor shafts.
  - **Expressway Climax & Found-Footage Epilogue:** Leaving X.E.A. triggers the colossal crawling torso Unclean (`violet_unclean_torso.glb`) on the raised South expressway turning, bellowing skyward, dripping evaporating brown gel, and stretching its elastic arm down to street level for an interactive sprint to the wireless receiver (shootable facial craters + brown liquid spray + stagger; VHS absorption fail + instant sprint retry if caught). Successfully extracting plays the canon recovered found-footage epilogue of the left-behind escort member firing into the descending face before darkness and the creature's retreat back onto the expressway.
- Rationale: Locks down every major narrative/interactive fork from the SCP-093 Violet Test log while bringing Level Blue's atmospheric depth, custom shaders, and tactile analog-horror pacing into Act 2.
- Consequences: Added `models/scripts/build_violet_test.py`, `models/blend/violet_test.blend`, 6 exported GLBs in `models/assets/` & `public/models/`, 8 EEVEE renders in `docs/reference/violet-test/`, `docs/04c-violet-test-world-sketch.md`, `src/game/violetTestWorld.ts`, `uVioletGrade` in `ps1Pipeline.ts`, Violet procedural SFX in `audio.ts`, 3 canon documents in `documents.ts`, Faithful OS / Elevator / Violet debrief modals in `uiManager.ts`, and full Hub/Title/Co-op integration in `protocol.ts`, `networkManager.ts`, and `gameApp.ts`.

## D-053 - Horror overhaul: the whole campaign, rebuilt around one voice
- Date: 2026-12-15
- Status: Accepted & Implemented
- Decision: The five crossings and the endings are playable start to finish, with one story under all of them. The subject was a night watchman. There was a fire and a locked door, and thirty-seven people were behind it. Nothing says so before Red. The Watchers are those thirty-seven, and the subject is the thirty-eighth.
- PS1 geometry: every Three.js material gets integer vertex snapping and semi-affine UVs (`src/engine/ps1Materials.ts`), on top of the existing dither and tape pass.
- Characters: Watchers, escorts, hands and Unclean are sculpted as signed-distance fields and rigged from Blender (`sdf_sculpt.py`, `character_rig.py`, `build_horrors.py`, `build_props.py`).
- Rationale: The old build had good set pieces but no reason for them to belong together, and the story was told in report prose.
- Consequences: Supersedes the copy, documents and end reports in D-050 to D-052. Docs 02, 03, 05 and 06 updated.

## D-054 - The tone rule
- Date: 2026-12-15
- Status: Accepted & Implemented
- Decision: The real Control always opens with a carrier tone, and the caption shows a blue square. Something else uses the same voice and the same name without the tone. The player is told once, in the first minute. Obeying a voice with no tone is punished.
- Rationale: It turns the safest thing in the game, the guide in your ear, into something to check. It costs no UI and no meter.
- Consequences: All dialogue lives in `src/content/script.ts`, where `ghost` lines have no tone. Captions must always carry the mark, or the rule is unfair to anyone playing without sound.

## D-055 - Being caught puts you inside
- Date: 2026-12-15
- Status: Accepted & Implemented (solo; co-op goes to spectator mode)
- Decision: An Unclean does not kill you. You wake up in its throat with everyone else and crawl for the light, holding on when it swallows (`insideWorld.ts`). Then you retry from the last checkpoint. The first crawl is the longest.
- Rationale: Follows D-009. Failure becomes a scene instead of a menu, and there is no permanent penalty.

## D-056 - The land camera
- Date: 2026-12-15
- Status: Accepted & Implemented
- Decision: Hold right mouse to raise an instant camera. The film sees what the player cannot: a figure in a harness, closer in each picture it appears in. Photographs are pinned up in the Annex between crossings. They change when nobody is looking at them, and they are the evidence for one of the Red choices.
- Rationale: The player frightens themselves at a moment they chose. It also gives looking closely a cost and a use.

## D-057 - Yellow: the hymn
- Date: 2026-12-15
- Status: Superseded by D-076. The hymn remains
- Decision: An office floor with a hymn playing. The Unclean sleeps while it plays. The terminal you need is the one that stops it. Then: elevator, floor -54 safe with the rail revolver, -110 tanks, and the observation deck.
- Rationale: One clear rule, taught by sound, then taken away. Being quiet and still is the whole skill.

## D-058 - Red and the three endings
- Date: 2026-12-15
- Status: Superseded by D-073. The three endings remain
- Decision: The disc chamber plays the fire back in three parts, then the mirror makes an offer. Accept, stay, or (with enough photographs) put the evidence on the glass. Every choice costs something. Endings are `unclean`, `lost` and `clean`. Their title-screen names only appear once seen.
- Rationale: Fulfils D-025. He is still never explained.

## D-059 - The Annex decays
- Date: 2026-12-15
- Status: Accepted & Implemented (`hubHaunt.ts`)
- Decision: Every return makes the hub a little less right. It dims, reeds come up through the floor, the phone rings, the photographs move, and in the end the Watchers stand facing the wall. Nobody on the radio mentions any of it.
- Rationale: The safe room should stop being safe without ever attacking the player.

## D-060 - A director that mostly does nothing
- Date: 2026-12-15
- Status: Accepted & Implemented (`director.ts`)
- Decision: Tension rises while the player is left alone and is spent by scares. Quiet earns loud. Ambient scares are local to each player, so in co-op nobody else saw it.
- Rationale: Random jump scares become noise. "Did you see that?" is the best co-op scare available.

## D-061 - Paper has two sides
- Date: 2026-12-15
- Status: Accepted & Implemented (`documents.ts`, `showDocument`)
- Decision: Six documents, each short enough to read in a few seconds. Each has a TURN IT OVER button, and the back is where the truth is. Replaces the disc-layer idea in D-010. Control reports and debrief screens are gone: co-op ends on one line, "5 went in. 2 came out."
- Rationale: 02-story already said no note longer than a screen. Now none of them is.

## D-062 - Fixed light budget, static batching, shader warm-up
- Date: 2026-12-15
- Status: Accepted & Implemented (`lightBudget.ts`, `batchStatic.ts`, `GameApp.warmEverything`)
- Decision: Every frame renders with exactly 8 point, 2 spot, 1 directional and 1 hemisphere light, chosen by how much they matter. Static meshes sharing a material are merged per cell at load. All shaders compile behind the title screen.
- Rationale: Three.js recompiles every material when the light count changes. Turning the lantern on froze the game for 4 to 14 seconds, always at the worst moment.
- Consequences: Never add lights expecting more than the budget to show at once. Worlds must keep a reference to any mesh they intend to move or hide, or it will be merged. Green and Violet went from 32-57 fps to the 144 fps cap on the development machine.

## D-063 - Synthesised voices, and a limiter
- Date: 2026-12-15
- Status: Accepted & Implemented. **Reverses the recorded-voice plan in `CHATTERBOX_BATCH_SHEET.md`.**
- Decision: All 194 lines are generated locally with Kokoro-82M by `tools/voice/generate_lines.py` and credited as synthesised. The radio sits below the scares in the mix, the master bus has a limiter, and the long drones loop on their body instead of their fades.
- Rationale: 194 lines needed two consistent voices. Any line can be replaced by an actor: drop a `.wav` with the same id into the folder and it wins.
- Consequences: The 10 earlier `.wav` recordings were removed because their words no longer match the script. They are in git history.

## D-064 - Set pieces for the walks nobody was watching
- Date: 2026-12-15
- Status: Accepted & Implemented (`setPieces.ts`, `greenTestWorld.ts`, `yellowTestWorld.ts`, `redTestWorld.ts`)
- Decision: The game was replayed at walking speed and every long empty stretch was given something to fear:
  - **Blue, the hall:** locked doors answer a few seconds after you leave them. On the way back a dead lamp is lit with a man under it. Then the lamp in your hand cuts out and he is walking ahead of you, in step, with his back to you. The last time, he has turned round.
  - **Green, the shelter:** while you hide, the Unclean's face comes down to the door and looks in. Moving or light brings it through. A voice without the tone says to come up. Coming up gets you caught.
  - **Violet, floor 74:** after the panic, wet bare footprints run from the tanks to your heels, and keep being made as you walk.
  - **Violet, the ride down:** the lift stops at thirteen, which does not exist. The doors open on darkness with a woman in it, and shut. Control says to count yourselves. She is in the lift, at the back.
  - **Yellow, the second ride:** the passengers from the first ride have left greasy outlines on the walls, and one of them is yours. The light goes, and only yours is left.
  - **Yellow, the last run:** on the final leg the Unclean goes under the walkway, comes up in front of the exit and lays its face across the path. A shot from the gun in the safe makes it say "Mother" and lift. With no bullets left, it lifts by itself after about eight seconds, if the walkway lasts that long.
  - **Red, the mirror:** the reflection stops copying you when you move. If you stand still for long enough, it moves first.
- Rationale: Quiet is only frightening when it pays off. Each of these uses something the player is already doing: walking, hiding, looking.
- Consequences: Figures on these walks must be placed where the player is facing. The first version of the Blue walk put one behind a player who had no reason to turn, and nobody would have seen it.

## D-065 - Co-op is the main way to play
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Every scene is judged first by what it is like with somebody else there. Solo stays complete.
- Rationale: Until now co-op was the solo game with company. Nothing needed a second person.

## D-066 - The dead can be pulled back (`coop.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: A dead player's lantern stays lit where they fell. Holding E hauls them out. It takes longer each time and is loud. Replaces spectating until the round ends.
- Rationale: Spectating punished whoever died first. Going back for someone is the best decision a co-op horror game can offer.

## D-067 - Players do not all see the same thing (`coop.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: The rider is hidden from its victim only. The double is seen by its victim only. Some cable tugs come from nobody.
- Rationale: It makes players talk to each other, and doubt what they are told.

## D-068 - Violet ends on a silent walk, not a chase (`violetFinale.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: A blind giant listens over the avenue. Walk while it breathes; stand still and stay silent when it stops. One escort is lost each silence. A fifth lamp waits at the glass. **Replaces the expressway bellow, chase and shooting.**
- Rationale: The chase was wacky and only running and shooting. Violet's idea is a count that comes out wrong, and its ending should be that idea.

## D-069 - Nothing in the city is a joke (`violetOuterCity.ts`)
- Date: 2026-12-23
- Status: Superseded by D-084
- Decision: Pose gags, floating letters, gnomes, duck, toaster, cone, popcorn, coffee boost and joke toasts are gone. What stays reacts quietly and once.
- Rationale: One laugh costs several minutes of dread.

## D-070 - Groups can stop and come back (`coopStage`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: The host's furthest co-op stage is saved, and the lobby offers CONTINUE or FROM THE START.
- Rationale: Few groups finish five crossings in one sitting.

## D-071 - Failure is a black card
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Death and wipes show one line on black, then retry automatically. No menus or report screens. Only the person reading a document sees it.
- Rationale: Menus let the player out of the game at its worst moment.

## D-072 - Clean numbers at the network boundary
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Every outgoing game message passes through `wireSafe`: tiny and non-finite numbers become 0. Send errors are logged once per message type.
- Rationale: One easing value that never reached zero froze every teammate after about four minutes, and the error was swallowed.

## D-073 - Red is the night it happened (`redTestWorld.ts`, `redHotel.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Red is a new level. The watchman's round, the fire, the locked rooms, the stairs and the street door, in that order. The tubes, the Harvester, the valves, HIM, the offer and the vote are gone. The endings are what each player does at the door.
- Rationale: The old Red was clicking on things, then a boss fight, then a menu. The game had been building to thirty-seven people behind a locked door, and never let the player be there.

## D-074 - It repeats what your friends have said (`voiceEcho.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: With voice chat on, short clips of teammates are kept in memory and played back from behind the wrong doors. Clips are never saved or sent, and are dropped when the teammate leaves. "Voices can be repeated back" in Settings turns it off.
- Rationale: The only way to tell a friend from the thing behind the door is to make them say something new. No scripted voice can do that.

## D-075 - A silent line is a closed line (`networkManager.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Both sides ping every 2 seconds. After 15 seconds of silence the player is removed, or the guest is told the host is gone.
- Rationale: A crashed browser stayed in the lobby for over a minute. In Red, everyone else would suffocate waiting for the key.

## D-076 - Yellow is about looking (`yellowTestWorld.ts`, `yellowSet.ts`, `yellowMaze.ts`, `yellowCast.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented. Supersedes D-057 and the Yellow parts of D-064
- Decision: Yellow is a new level. Copies that move when unseen, an Auditor that moves when seen, and an Eye that holds whatever it sees. The terminal, the crawler and the old deck are gone.
- Rationale: The copy was the best idea in the old level and could be skipped by sprinting. Now it is the level, and each floor turns its rule round.

## D-077 - The Eye belongs to the players first
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Upstairs, one player can fly the Eye to hold copies for the others. On the deck it works for itself. At the end somebody has to shoot it, and it was also what kept the copies still.
- Rationale: It used to float there for no reason. Now everybody knows what it does before it is turned on them.

## D-078 - Moving things are streamed, events are logged (`protocol.ts`, `networkManager.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Levels can send an unlogged stream twelve times a second alongside the ordered action log. Guests stream what they can see; the host moves the monsters.
- Rationale: "Is anybody looking at it" needs everyone's answer several times a second, and none of it is worth replaying to somebody who joins late.

## D-079 - Control stays off the line in co-op (`script.ts`, `radioVoice.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: With two or more players, Control speaks only nine essential lines, once each per session, plus the endings and the hub phone if somebody answers it. Story remarks, photograph comments, the subject's own replies and the false Control are solo only. Solo is unchanged.
- Rationale: Friends who played it were talking to each other, and Control talking over them was the most annoying thing in the game. The HUD already gives the objectives.
- Consequences: The tone rule (D-054) is solo only. New lines are silent in co-op by default.

## D-080 - The microphone is asked for in plain words (`uiManager.ts`, `voiceAudio.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Before hosting or joining, a notice says that live voice goes to the room, that the game reacts to speech, and that short clips are kept in memory (D-074). The player picks open mic, hold to talk, or no microphone. Nothing opens the microphone before that, and it closes when the session ends.
- Rationale: A game that repeats people's voices has to say so first. The notice must not claim that voices never leave the computer: live voice does.

## D-081 - The dead can whisper (`voiceHaunts.ts`, `voiceAudio.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: A dead player can whisper to whoever they are watching (Q, or WHISPER on touch): four seconds, then forty of waiting. It arrives thin and full of holes, only the target hears it, and nothing on screen says it happened. The host checks that the sender is dead. Otherwise the living still do not hear the dead.
- Rationale: Spectating should be something to do. Because the game sometimes fakes a whisper (D-083), a real one cannot be fully trusted.

## D-082 - Levels that listen (`greenTestWorld.ts`, `redTestWorld.ts`, `yellowTestWorld.ts`, `voiceHaunts.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Green: the Unclean hears talking, by loudness; the first time is only a warning. Red: whoever is locked in uses air faster while talking. Yellow: an answered telephone stays open, so words said near it come back on the next one and the nearest copy walks to where they were said; in the race, copies call out in their owner's voice. Blue: R-2 answers once, in a friend's voice, before it has been forced.
- Rules: No level needs a microphone to be finished. Solo never uses one. Nothing kills through the microphone without a warning first. Clips stay in memory and are never saved or sent.
- Rejected: holding Yellow's copies still by talking.

## D-083 - Voice scares are rationed (`voiceHaunts.ts`, `state.ts`)
- Date: 2026-12-23
- Status: Accepted & Implemented
- Decision: Five scares can happen in Blue, Green, Violet and Yellow: the wrong friend, say it again, someone extra on the radio, a whisper nobody sent, and the lull. Each player is owed one or two of each for a whole playthrough, each in a different stage. The plan is in the save, so it holds across evenings. Two scares for the same player are at least about two and a half minutes apart, and everybody else is left alone for 45 seconds after one. A new plan is made on entering Blue with a new room, or after having reached Yellow.
- The lull: while people chat, the place slowly goes silent. When they notice and stop, three knocks come from behind one of them (footsteps in the reeds, outdoors). A dead player is offered the knock first and gives it to whoever they are watching. If nobody goes quiet, the sound comes back, and it is still owed.
- Rationale: These only work while they are rare.

## D-084 - The city is for playing in (`violetToys.ts`, `violetOuterCity.ts`)
- Date: 2026-12-24
- Status: Accepted & Implemented. Supersedes D-069
- Decision: The city has 14 toys, a stamp card and rewards that matter later (film, a shop, speed, and a gnome that forgives one mistake in the finale). The mannequin poses are back. The jokes stop at the tower.
- Rationale: Without them it was a long walk past scenery. Laughing outside also makes the tower quieter.

## D-085 - Something reaches into floor 114 (`violetTopFloor.ts`)
- Date: 2026-12-24
- Status: Accepted & Implemented
- Decision: The lights of the city go out towards you, a face fills the window, and a blind hand comes in through the glass and follows noise. Players distract it and reach the lift.
- Rationale: The old floor was looking out of one side and then the other. Nothing on it could touch you.

## D-086 - Floor 74 is a waiting room (`violetWard.ts`)
- Date: 2026-12-24
- Status: Accepted & Implemented
- Decision: A board counts up while the chairs fill behind you. On the way out it calls 093, and the figures move only while the lights are off. A ticket has to be taken and handed in.
- Rationale: It uses Violet's idea, a count that includes you, and gives the floor something to do.

## D-087 - The giant touches the ground (`giantIK.ts`, `violetFinale.ts`)
- Date: 2026-12-24
- Status: Accepted & Implemented. The rules of D-068 are unchanged
- Decision: It crawls, with each hand planted on the road until it is lifted.
- Rationale: It floated up and down, and nothing that size is frightening without weight.

## D-088 - The host passes on voices that cannot get through (`voiceMesh.ts`)
- Date: 2026-12-24
- Status: Accepted & Implemented
- Decision: Voice is still a direct call between each pair of players. When a pair of guests has had no working call for about six seconds, the host forwards each one's voice to the other, and stops once the direct call works. Failed calls are retried with growing waits, taking turns at who dials. A lost signalling connection is picked back up.
- Rationale: Two players whose networks refused each other could not hear each other, while everybody else heard both and the game itself (which runs through the host) looked fine.
- Consequences: Everybody in the room, the host above all, needs this version. If the blocked pair includes the host, only the retries help; a TURN server would be needed for the rest.

## D-088 - Spectators hear the living (`voiceAudio.ts`, `gameApp.ts`)
- Date: 2026-12-24
- Status: Accepted & Implemented
- Decision: A spectator listens from the head of whoever they watch, whose voice is clear. Other living players keep their direction and never drop below an audible level. The living still do not hear the dead, except for a whisper (D-081).
- Rationale: Everybody alive used to arrive as faint radio, too quiet to follow.
