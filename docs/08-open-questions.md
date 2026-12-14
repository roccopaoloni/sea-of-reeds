# 08 - Open Questions

Active design forks as of 2026-12-14. Numbers are never reused, so new questions continue after Q-026.

## Q-027 - Color-to-destination routing in Solo vs. Multiplayer
- **Context:** Under D-043, each player receives a random disc color (`blue`, `green`, `violet`, `yellow`) in the Annex 093 Hub, and placing their disc on the mirror will determine where the portal takes the expedition once additional crossings exist.
- **Open fork:** In solo play once Green/Violet/Yellow acts are built, how does a single player reach the other color crossings?
  - **Option A:** Each new crossing re-rolls or shifts the player's color after completing their current act so solo progresses cleanly through Blue → Green → Violet → Yellow → Red.
  - **Option B:** The player can also swap to recovered/archived resonance discs in the Hub (while still keeping random personal colors as the multiplayer default).

## Q-028 - Remaining Voice Lines & Legacy Cleanup
- **Context:** 12 of the 21 active radio voice lines in `public/audio/voice/CHATTERBOX_BATCH_SHEET.md` currently use the muffled 1969 NASA fallback, and legacy `public/audio/voice/lines/blue_corridor.wav` is unused after being replaced by `blue_corridor_all_doors.wav`.
- **Action needed:** Record/generate the 12 missing `.wav` files (including `blue_corridor_all_doors.wav`, the Door 07 blackout lines, and `blue_giant_overhead.wav`) and remove the obsolete `blue_corridor.wav`.
