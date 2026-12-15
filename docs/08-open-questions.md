# 08 - Open Questions

Active design forks as of 2026-12-14. Numbers are never reused, so new questions continue after Q-026.

## Q-027 - Color-to-destination routing in Solo vs. Multiplayer (Resolved in D-051)
- **Resolution (2026-12-14):** Canon order (`Blue → Green → Violet → Yellow → Red`) advances automatically in both Solo and Multiplayer when a test is completed in the Annex 093 Hub, while the Title Screen also exposes direct `ENTER BLUE TEST` and `ENTER GREEN TEST` buttons for immediate testing.

## Q-028 - Remaining Voice Lines & Legacy Cleanup (Resolved in D-063)
- **Resolution (2026-12-15):** All 194 lines exist, synthesised locally. The old recordings were removed because the script changed.

## Q-029 - Should actors replace the synthesised voices?
- **Context:** The voices are clear and consistent but not performed. Control is the character who would gain most.
- **Options:** Keep them, record Control only (about two thirds of the lines), or record everything. Recorded `.wav` files override the synthesised ones with no code change.
