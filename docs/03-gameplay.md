# 03 - Gameplay

Status: Hub + Blue Test vertical slice **Implemented** (updated 2026-12-14); memory overlay, Tears, evidence board, and later acts **Decided / Proposed** for the full campaign.

## Core loop

1. **Hub (Site-19 Annex 093).** Pick up SCP-093 from the pedestal—shifting it from raw cinnabar red to your randomly assigned personal color—walk up to the containment mirror, and place the disc onto the glass to open the portal.
2. **Crossing (Blue Test implemented).** Explore E-093 along the steel tether cable, investigate every room/door, recover evidence, and survive the extraction climax.
3. **Return.** Cross back through the mirror rift with recovered evidence (future acts: pin conclusions on the evidence board, see hub changes, and cross via other player colors).

## Player verbs

### Implemented in the Blue Test Slice
- **Move:** `WASD` / arrows walk, `Shift` sprint, `C` / `Ctrl` crouch, `Space` jump.
- **Interact (`E`):** pick up SCP-093, place disc on mirror, descend pulley shaft, inspect/try/unlock/bash bunker doors, recover newspaper clipping, inspect book, cross back through the floating mirror rift.
- **Field Lantern (`F`):** toggle chunky 1960s narrow-beam battery lantern (auto-switches on during shaft descent; essential after Door 07 blows out the bunker corridor lights).
- **Canon `.38` Service Revolver (`R` or `1`, `LMB` fire):** 5 rounds drawn automatically during the Blue Test return climax. Does **not** kill the Watching Giant—hitting its featureless face leaves visible dark bullet craters, tilts its head, pushes back its stare timer, resets its unseen timer, and staggers its advance for `2.4s` to buy escape time.

### Planned for Full Campaign (Acts 1–Finale)
- **Hold to listen** (memory overlay).
- **Hide, peek, break line of sight.**
- **Handle 3D documents:** rotate and hold under colored disc light.
- **Use Tears** (open, heal, reveal, attract).
- **Hub evidence wall:** pin clues together to confirm deductions.

## Implemented Playthrough Flow: Hub + Blue Test

1. **Annex 093 Hub (Lobby):**
   - Each player/lobby entry receives a **randomly assigned SCP-093 disc color** (`blue`, `green`, `violet`, or `yellow` — no intake questionnaire; see D-043).
   - Touching/taking the raw cinnabar red disc from the pedestal shifts it immediately to your assigned color and equips it in your left hand.
   - Interacting with the containment mirror plays a **first-person disc placement animation** (~2.75s): you step beside the pedestal facing the glass, raise your left arm forward to press the glowing disc flat against the mirror, withdraw your hand as the 3D disc adheres to the glass, watch a liquid-portal ripple radiate across the mirror in your disc's color, and step through. (Currently routes to the implemented Blue Test; in multiplayer, the placer's color will determine the portal destination.)
2. **Blue Plains & Descent:**
   - Arrive on vast rolling cerulean plains with 32,000 swaying grass/reed tufts parted cleanly along a 105m steel tether cable and a lone distant abandoned barn & silo on the western horizon.
   - Reach the ragged barren dirt collar and descend the 48m hand-dug earthen shaft on the pulley cable; your lantern clicks on partway down.
3. **Concrete Bunker Corridor (All-7-Doors Exploration Gate — D-045):**
   - Control instructs you to check **every single door** in the hall (`L-1`, `R-1`, `L-2`, `R-2`, `L-3`, `R-3`, and barricaded `07`).
   - You **cannot return up the shaft** until all 7 doors are fully explored (including L-1's room event, R-2's scare, and Door 07's scare). Returning early to the shaft cable triggers a Control reminder listing the unchecked doors; the HUD also tracks `EXPLORE ALL DOORS (X/7)`.
   - **Room L-1 (Broken Key):** Unlocks the 1954 survivor shelter (cot, crates, cereal boxes, water bottles, wall clippings, unmarked book). Recovering the newspaper clipping crumbles the paper to ash. Inspecting/approaching the book triggers the canon **metal radio screech** while Door L-1 slowly closes on its own with live collision—forcing you to shove it open twice before it slams shut behind you.
   - **Room L-3:** Opens cleanly into an empty concrete chamber coated in glossy melted brown plastic sludge (clicks off your lantern for tension).
   - **Door L-2:** Handle missing and plugged with melted brown sludge; **R-1 / R-3:** locked.
   - **Door R-2 (Articulated Hand Scare):** Blocked initially; after L-1's screech, Door 07's peering moment cracks R-2 slightly ajar with a thump. Bashing R-2 opens a gap showing a pale articulated hand on the dark floor—its fingers twitch and curl before it is violently yanked out of sight and the door slams shut.
   - **Door 07 (Blackout Scare — D-046):** Barricaded behind toppled rusted shelving at the dead-end of the corridor. Inspecting it up close triggers a staged horror beat:
     1. **Dead silence** (corridor fluorescent hum dies; lights dim).
     2. **Three slow heavy knocks** rattling Door 07 from inches behind the steel.
     3. **Silhouette reveal:** Door 07 creaks ajar, revealing a motionless achromatic Watcher silhouette standing inches away tracking you under a cold void rim-light.
     4. **Violent slam, seeping sludge & cascading blackout:** Door 07 slams shut, wet dark-brown sludge oozes out under the threshold, and every corridor fluorescent tube pops out sequentially from Door 07 back to the dirt tunnel—plunging the hall into pitch darkness so you must retreat on lantern light alone.
4. **Involuntary Cable Surge & Return Climax:**
   - Once all 7 doors are completed, Control orders immediate extraction. Walking back down the dirt tunnel triggers an involuntary **+100m cable surge** hauling you up to the surface.
   - Follow the tether back until it **bends 90 degrees** into the grass. Turning around reveals **37 smooth achromatic Watchers** untouched by the blue light, plus the colossal mist-shrouded **Watching Giant** far out in the haze, while the east cable snaps taut with a metallic twang and your `.38` revolver draws automatically.
   - **Watchers Always Watching (D-047):** All 37 Watchers continuously turn their bodies and heads to track you (pivoting faster when you walk right among them, with subtle eye-level pitch), and the front row subtly creeps closer when you look away.
   - **Watching Giant — VHS Dropout Snap-Kill (D-048):** Its featureless head silently tracks you. Looking away too long (`~3.4s`) lets it silently relocate closer behind your back; staring at it too long (`~5.4s`, or `~4.2s` at close range) triggers a 0.28s VHS black tape dropout that snaps it closer—down to a crushing **`16.5m` overhead loom** where Control screams a final warning. Letting either timer fill one more time from close range triggers a violent **VHS blackout snap-kill** where its colossal smooth featureless face (including your bullet craters) fills the lens inches away before cutting the feed to `BLUE TEST · SIGNAL LOST` (with an immediate **`RETRY RETURN SPRINT`** option).
   - Sprinting into the floating mirror rift extracts you safely and shows the `BLUE TEST · FEED TERMINATED` debrief report (noting how many bullet marks Control saw on the Giant's face).

---

## One player, one color (Decided & Foundation Implemented)

- The disc takes the hue of its holder (`CERULEAN BLUE`, `VERDANT GREEN`, `DEEP VIOLET`, or `AMBER YELLOW`). Each player has **one color**.
- **Assignment (D-043, superseding D-017):** Assigned **randomly** per player (no cryptic questionnaire). Ready for multiplayer, where each player's random color determines where the mirror portal takes the expedition and which world layer/lens they perceive.
- **Hard rule:** Never gate essential progression behind another player's color; solo must always remain completable.

---

## Planned Systems (Acts 1–Finale)

### Memories: the overlay (Decided — D-006, D-007)
- **Hold to listen** over the present room; release anytime and keep what you heard.
- **Partial is valid:** essential clue in first ~5 seconds; deeper detail at 10–30s.
- **Blind while listening / attention is the cost:** memory audio masks the present and attracts Unclean; no permanent debuff or sanity meter.

### The Unclean & Absorption (Decided — D-009, D-021, D-024)
- In later acts (Green/Violet/Yellow), roaming Unclean are attracted to attention, movement, and Tears; being absorbed opens a short escape sequence inside them rather than a plain death screen. (In the Blue Test prologue climax, the colossal Giant enforces a tight VHS snap-kill fail state with instant return-sprint retry so curiosity carries real dread.)

### The Tears (Decided — D-023)
- Resource that heals, opens, reveals, and transforms—attracting Unclean and shifting audible memories; heavy use becomes an ending path.

### Hub Evidence Wall (Decided — D-028)
- Documents auto-file in the field; deduction happens on the containment cell's corkboard wall between crossings.

### Levels (Roadmap)
- **Prologue — Blue Plains & Bunker:** **Implemented.**
- **Act 1 — Green Farmhouse:** Cellar bunker, Faithful OS laptop, distant city & staring figures.
- **Act 2 — Violet Clinic Tower:** Purification tubes, ledger, first absorption escape.
- **Act 3 — Yellow Office Tower:** Floors -115 to 115, observation deck, six-story torso, safe with magnetic-rail revolver.
- **Finale — Red Chamber:** Wall of discs, pillar of light, final choice where both options cost (D-025, D-026).

### Co-op (Later — D-003, D-034, D-038)
- Solo-first; drop-in 1–4 shared expedition over PeerJS/WebRTC.
- Each player receives a random disc color; only the player placing their disc on the mirror sets the portal destination, and players in the same room perceive different color-tinted layers.
