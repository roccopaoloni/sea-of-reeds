# 08 - Open Questions

Active design forks as of 2026-12-14. Numbers are never reused, so new questions continue after Q-026.

## Q-027 - Color-to-destination routing in Solo vs. Multiplayer (Resolved in D-051)
- **Resolution (2026-12-14):** Canon order (`Blue → Green → Violet → Yellow → Red`) advances automatically in both Solo and Multiplayer when a test is completed in the Annex 093 Hub, while the Title Screen also exposes direct `ENTER BLUE TEST` and `ENTER GREEN TEST` buttons for immediate testing.

## Q-028 - Remaining Voice Lines & Legacy Cleanup
- **Context:** 12 of the 21 active radio voice lines in `public/audio/voice/CHATTERBOX_BATCH_SHEET.md` currently use the muffled 1969 NASA fallback, and legacy `public/audio/voice/lines/blue_corridor.wav` is unused after being replaced by `blue_corridor_all_doors.wav`.
- **Action needed:** Record/generate the 12 missing `.wav` files (including `blue_corridor_all_doors.wav`, the Door 07 blackout lines, and `blue_giant_overhead.wav`) and remove the obsolete `blue_corridor.wav`.
