# SCP-093 Project

Working title: **Sea of Reeds**

> You're the expedition sent to finish reading a file that was never meant to be closed.

A first-person atmospheric PS1 / analog-horror adventure for the browser, built with Three.js, TypeScript, and Vite. You cross through SCP-093 into E-093, a wrong copy of Earth that ended in the 1950s, and come back with knowledge rather than loot.

## Status

**Playable start to finish** (updated 2026-12-23): Annex 093 hub, Blue, Green, Violet, Yellow and Red crossings, and three endings. Built for 2-5 player co-op; also playable alone. Run it with `npm run dev`.

| Crossing | Place | What it does to you |
| --- | --- | --- |
| Hub | Site-19 Annex 093, 1974 | The safe room. Less safe each time. |
| Blue | Plains, a dug hole, a hall with seven doors | Teaches the cable, the tone and the thirty-seven |
| Green | A farmhouse at harvest | Hide, keep still, look out of the wrong window |
| Violet | A downtown tower missing floors 13 and 113 | A city to play in, then an escort of four that counts as five, a hand through the window, a waiting room, and a walk home in silence |
| Yellow | An office tower staffed by you | They move when you look away. Then something moves when you don't |
| Red | A dormitory with thirty-eight beds | The night of the fire, done again |

The decisions behind this version are D-053 to D-087.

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
| `05-audio.md` | Sound direction, implemented Web Audio & 1974 tether-radio DSP, voice lines |
| `06-tech.md` | Platform, implemented stack, render pipeline, actual `src/` architecture, multiplayer plan |
| `07-decisions.md` | Decision log (D-001 through D-087) |
| `08-open-questions.md` | Unresolved forks, with options |
| `09-horror-audit-and-overhaul.md` | First full audit |
| `10-second-audit-coop-and-violet.md` | Second audit: co-op rules, Violet's new ending, what was removed, what was and was not tested |
| `11-red-thirty-eight-beds.md` | The new Red level: flow, rules, endings, tests |
| `12-yellow-looking.md` | The new Yellow level: rules, co-op, tests |
| `13-violet-second-pass.md` | Violet's city toys and rewards, floors 114 and 74, the crawling giant, tests |
| `reference/scp-093-canon-digest.md` | What the SCP-093 source material actually says |

## Conventions

- Status tags: **Implemented**, **Decided**, **Proposed**, **Open**, **Superseded**.
- Every new design decision gets an entry in `07-decisions.md`.
- Source facts live in `reference/`; our adaptation choices live in `02-story.md`.

## Source and license

The project adapts **SCP-093** by NekoChris (rewrite) from the SCP Wiki, licensed **CC BY-SA 3.0**.
Source: https://scp-wiki.wikidot.com/scp-093
Recorded sounds (CC0 / Public Domain / CC BY / CC BY-SA) and the synthesised voices are credited in `AUDIO_CREDITS.md`. Confirm full CC BY-SA 3.0 compliance before public release.
