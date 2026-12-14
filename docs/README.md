# SCP-093 Project

Working title: **Sea of Reeds**

> You're the expedition sent to finish reading a file that was never meant to be closed.

A first-person atmospheric PS1 / analog-horror adventure for the browser, built with Three.js, TypeScript, and Vite. You cross through SCP-093 into E-093, a wrong copy of Earth that ended in the 1950s, and come back with knowledge rather than loot.

## Status

**Playable Vertical Slice (Site-19 Annex 093 Hub + Blue Test)** — implemented and runnable (`npm run dev` / `npm run build`). Last updated 2026-12-14.

What is playable today:
- **Site-19 Annex 093 Hub (`hubScene.ts`):** 1974 containment cell with randomly assigned per-player SCP-093 disc color (`blue` / `green` / `violet` / `yellow`), first-person glowing disc pickup, and an animated disc-placement + colored liquid-mirror portal sequence before crossing.
- **Blue Test (`blueTestWorld.ts`):** Vast cerulean lowland plains with parted-grass tether path, distant abandoned barn, 48m crude dug shaft descent, concrete bunker corridor requiring all 7 doors to be explored (`L-1`, `R-1`, `L-2`, `R-2`, `L-3`, `R-3`, `07`), Room L-1 shelter + newspaper clipping + screech/closing-door escape, Room R-2 articulated hand scare, Door 07 blackout scare (dead silence, 3 knocks, silhouette reveal, violent slam, seeping sludge, and cascading corridor lamp blowout), involuntary cable surge ascent, 90° tether bend, 37 always-tracking achromatic Watchers, canon 5-shot `.38` service revolver, and the mist-shrouded Watching Giant with VHS dropout snap-kill climax and return-sprint retry.
- **PS1 / Analog Horror Pipeline & Audio:** Configurable 240p/270p/360p/native render target with Bayer 4×4 dithering, 5-bit quantization, dynamic VHS glitch/dropout/dread grading, Web Audio spatial SFX, and 1974 tether-radio voice DSP with drop-in voice files (`public/audio/voice/CHATTERBOX_BATCH_SHEET.md`).
- **Multiplayer Lobbies & WebRTC Voice (1–5 Players):** PeerJS/WebRTC host-authoritative lobbies with 6-char room codes and `?join=CODE` invite links, live 3D Annex 093 Hub lobby with unique random assignment across all 5 canon SCP-093 colors (`Blue → Green → Violet → Yellow → Red` in strict mirror order), 3D `player.glb` teammate avatars with lantern beams and tinted discs, WebRTC 3D proximity + 1974 tether-radio voice chat (`V` PTT / `M` Mute), shared Blue Test doors/scares/Giant sync, and live Spectator Mode on Giant kill or early extraction.

Next milestones: remaining voice recordings (12 of 21 lines), Green / Violet / Yellow / Red crossings, and evidence wall deduction UI.

## Document map

| File | What it covers |
| --- | --- |
| `01-vision.md` | High concept, genre, pillars, non-goals, scope |
| `02-story.md` | Player frame, narrative structure, acts, adaptation policy |
| `03-gameplay.md` | Core loop, current playable mechanics, Blue Test flow, future acts & co-op |
| `04-art.md` | PS1 visual direction, implemented render pipeline, environment, Watchers, Giant & UI |
| `04a-art-direction-spec.md` | Locked 1974 Reopened Annex & Masked Field Explorer visual spec |
| `04b-blue-prologue-world-sketch.md` | Blue Prologue Blender world sketch & reference renders (archived concept pass + live playable divergence notes) |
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
