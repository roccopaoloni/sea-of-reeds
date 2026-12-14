# SCP-093 Blue Test — 21-Line Chatterbox & Voice Recording Batch Sheet

Drop finished files into **`public/audio/voice/lines/`** using the exact filenames below (`.wav`, `.ogg`, or `.mp3` are auto-loaded in that priority order—no code changes needed). Any line without a file automatically falls back to the muffled 1969 NASA Mission Control radio clip + live captions.

> **Important:** Record or generate **clean, dry audio**. Do **not** add radio distortion or static—the game's Web Audio 1974 tether-radio DSP chain (`src/engine/audio.ts`) automatically applies carbon-mic narrowband filtering, tape wow/flutter, analog saturation, control-booth slapback, keyed static, and NASA Quindar carrier tones.

> **Legacy cleanup note:** `blue_corridor.wav` is no longer referenced by code—it has been superseded by `blue_corridor_all_doors.wav` (`#07`) to reflect the all-doors bunker requirement.

---

## Recommended Chatterbox Settings

- **Model:** Chatterbox-Turbo (350M) or Chatterbox (500M) on Hugging Face Spaces / local GPU.
- **Reference Clip (Zero-Shot Voice Clone):**
  - **CONTROL:** Trim a clean 6–10 second male speech snippet from `public/audio/voice/nasa_quindar_1.mp3` (or any dry, low-register 1960s/1970s documentary/ATC male voice).
  - **SUBJECT:** Use a slightly younger, closer-mic'd, more breathy male voice clip (different speaker so the 2 back-and-forth exchanges pop immediately).
- **Sliders:**
  - `Exaggeration` (`Exag`): `0.25–0.35` for tired, clinical 4 AM Control; `0.65–0.88` for genuine panic/terror.
  - `CFG / Pace` (`CFG`): `0.50` default; drop to `0.35–0.40` for slower, heavier dread; bump to `0.55–0.65` for urgent rapid delivery.

---

## The 21 Active Lines

Status legend: **In repo** = `.wav` already present in `public/audio/voice/lines/`; **Missing** = needs recording/generation (uses NASA fallback until added).

### Annex 093 Hub (3 lines)

| # | Filename | Status | Speaker | Exag | CFG | Direction (Live Mic / Acting Cue) | Exact Text to Paste / Speak |
|---|---|---|---|---|---|---|---|
| 01 | `hub_intro.wav` | In repo | CONTROL | `0.25` | `0.42` | Tired, flat 4 AM containment tech on intercom | `Annex zero-nine-three is live. Take the disc from the pedestal... and step into the glass.` |
| 02 | `hub_take_disc.wav` | In repo | CONTROL | `0.25` | `0.50` | Dry, clipped, matter-of-fact | `Take the disc from the pedestal first.` |
| 03 | `hub_harness_ready.wav` | In repo | CONTROL | `0.28` | `0.45` | Low, steady, quiet exhale | `Harness locked. Step up to the mirror when you're ready.` |

### Blue Test — Surface & Descent (3 lines)

| # | Filename | Status | Speaker | Exag | CFG | Direction (Live Mic / Acting Cue) | Exact Text to Paste / Speak |
|---|---|---|---|---|---|---|---|
| 04 | `blue_intro.wav` | In repo | CONTROL | `0.30` | `0.42` | Clinical 1974 mission control watching grainy feed | `Camera feed is live. Same blue plains... no landmarks. Follow the tether straight ahead.` |
| 05 | `blue_hole.wav` | In repo | CONTROL | `0.35` | `0.40` | Quiet unease, leaning closer to console mic | `There's a hole in the earth ahead. Step up to the edge... and drop in on the pulley.` |
| 06 | `blue_bottom.wav` | In repo | CONTROL | `0.35` | `0.40` | Low, hushed, slightly puzzled | `Hundred meters of cable out. Move down the dirt passage... toward that light.` |

### Blue Test — Concrete Bunker (10 lines)

| # | Filename | Status | Speaker | Exag | CFG | Direction (Live Mic / Acting Cue) | Exact Text to Paste / Speak |
|---|---|---|---|---|---|---|---|
| 07 | `blue_corridor_all_doors.wav` | **Missing** | CONTROL | `0.35` | `0.42` | Guarded, firm, observing dark concrete hall on CRT | `Concrete hall. Six side doors... and a seventh barricaded at the end. Check every single one before we pull you up.` |
| 08 | `blue_l3_melted.wav` | In repo | CONTROL | `0.42` | `0.38` | Quiet confusion turning to disgust | `Room is empty. What is all over those walls... looks like melted brown plastic.` |
| 09 | `blue_screech_subject.wav` | In repo | SUBJECT | `0.62` | `0.48` | Shaken, ears ringing, breathless into collar mic | `Control, repeat last? All I heard was metal screeching.` |
| 10 | `blue_screech_control.wav` | In repo | CONTROL | `0.72` | `0.55` | Genuinely rattled, urgent, trying not to shout | `We didn't speak... we had to rip our headsets off. Get out of that room. The door's closing on its own.` |
| 11 | `blue_r2_hand.wav` | **Missing** | CONTROL | `0.78` | `0.58` | Sharp intake of breath, sudden dread & urgency *(plays if R-2 was the final door)* | `It moved... leave it. Get back down the dirt tunnel to the cable right now.` |
| 12 | `blue_r2_hand_more_doors.wav` | **Missing** | CONTROL | `0.72` | `0.55` | Rattled but keeping protocol *(plays if R-2 triggers while other doors remain unchecked)* | `It moved... stay clear of R-two. Check the remaining doors in that hall before we haul you up.` |
| 13 | `blue_door7_blackout_retreat.wav` | **Missing** | CONTROL | `0.85` | `0.62` | Pure alarm after every corridor lamp pops out *(plays if Door 07 was the final door)* | `Every lamp in that hall just blew... something behind oh-seven is awake. Do not look back, run for the cable NOW!` |
| 14 | `blue_door7_blackout_more.wav` | **Missing** | CONTROL | `0.80` | `0.60` | Urgent, clipped, shouting over dying feed *(plays if Door 07 pops lamps with doors still unchecked; caption lists exact door IDs)* | `Every corridor light just popped... keep your lantern up! Check the remaining doors fast and get back to the shaft!` |
| 15 | `blue_doors_incomplete.wav` | **Missing** | CONTROL | `0.40` | `0.48` | Firm, stopping early retreat at shaft cable *(caption lists exact remaining door IDs)* | `Hold on... we still have unchecked doors. Explore every door in that corridor before we pull you up.` |
| 16 | `blue_all_doors_done.wav` | **Missing** | CONTROL | `0.68` | `0.56` | Tense relief turning immediate *(plays when final non-R2/non-07 door completes 7/7)* | `Every door is logged. Get back down the dirt tunnel to the cable right now.` |

### Blue Test — Extraction Climax (5 lines)

| # | Filename | Status | Speaker | Exag | CFG | Direction (Live Mic / Acting Cue) | Exact Text to Paste / Speak |
|---|---|---|---|---|---|---|---|
| 17 | `blue_pullup_control.wav` | **Missing** | CONTROL | `0.78` | `0.60` | Alarmed, professional calm cracking | `Wait... hundred-meter cable surge! Stop climbing. Why are you ascending?` |
| 18 | `blue_pullup_subject.wav` | **Missing** | SUBJECT | `0.88` | `0.62` | Real breathless panic, strained voice | `I'm not climbing! The rope is pulling me up!` |
| 19 | `blue_bend.wav` | **Missing** | CONTROL | `0.48` | `0.35` | Voice dropping very low, slow creeping dread | `Hold on... the cable's bending ninety degrees into the grass. Turn around. Slowly.` |
| 20 | `blue_watchers.wav` | **Missing** | CONTROL | `0.82` | `0.52` | Frozen horror breaking into desperate order | `Thirty-seven figures behind you... why isn't the blue touching them? Run back along the wire!` |
| 21 | `blue_giant_overhead.wav` | **Missing** | CONTROL | `0.88` | `0.64` | Desperate warning when Giant snaps to 16.5m overhead loom | `It's right on top of you... do not stare at it! Shoot it or sprint for the mirror!` |

---

## Quick Recording Checklist (If Voicing Live)

- **Already recorded (9 lines):** `#01`–`#06`, `#08`–`#10`.
- **Remaining to record/generate (12 lines):** `#07`, `#11`–`#21`.
- **CONTROL** (19 lines total, 11 remaining): speak slightly off-axis, flat and clinical early on (`#01`–`#07`), let unease creep in at `#08`/`#15`, and break into genuine urgency from `#10` onward.
- **SUBJECT** (2 lines — `#09` done, `#18` remaining): stand close to the mic, breathe out right before speaking so it feels trapped inside a field harness.
- Note on dynamic captions (`#14`, `#15`): the on-screen subtitle dynamically inserts the exact unchecked door labels (e.g., `(R-3, 07)`), while the spoken text above stays natural and order-independent so a single audio file works for any exploration order.
