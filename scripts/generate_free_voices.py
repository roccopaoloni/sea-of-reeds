"""
Generate grounded, analog-horror 1974 Foundation Control & Subject voice lines
using 100% FREE Microsoft Neural voices via `edge-tts` (zero API key, zero cost).

Why this works for analog horror:
  - Uses dry, weathered lower-register voices (`en-US-ChristopherNeural` for Control,
    `en-US-AndrewMultilingualNeural` for Subject) with per-line rate/pitch pacing
    and natural ellipses pauses.
  - Outputs clean `.mp3` files; the game's Web Audio 1974 tether-radio DSP chain
    applies authentic carbon-mic bandpass, tape wow/flutter, analog saturation,
    control-room slap reflection, static squelch, and NASA Quindar carrier tones.

Usage:
  python scripts/generate_free_voices.py
"""
import asyncio
import os
import edge_tts

OUT_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "public",
    "audio",
    "voice",
    "lines",
)
os.makedirs(OUT_DIR, exist_ok=True)

CONTROL_VOICE = "en-US-ChristopherNeural"
SUBJECT_VOICE = "en-US-AndrewMultilingualNeural"

# Pared-down, high-impact canon Blue Test transmissions (short, human, zero bloat!)
# (id, speaker, rate, pitch, text)
LINES = [
    # Hub (brief & grounded)
    ("hub_intro", "CONTROL", "-6%", "-4Hz",
     "Annex zero-nine-three is live. Take the disc from the pedestal... and step into the glass."),
    ("hub_take_disc", "CONTROL", "-4%", "-4Hz",
     "Take the disc from the pedestal first."),
    ("hub_harness_ready", "CONTROL", "-6%", "-5Hz",
     "Harness locked. Step up to the mirror when you're ready."),

    # Blue Test — Sparse, dread-preserving canon calls (~11 core beats)
    ("blue_intro", "CONTROL", "-9%", "-5Hz",
     "Camera feed is live. Same blue plains... no landmarks. Follow the tether straight ahead."),
    ("blue_hole", "CONTROL", "-10%", "-6Hz",
     "There's a hole in the earth ahead. Step up to the edge... and drop in on the pulley."),
    ("blue_bottom", "CONTROL", "-11%", "-6Hz",
     "Hundred meters of cable out. Move down the dirt passage... toward that light."),
    ("blue_corridor", "CONTROL", "-10%", "-6Hz",
     "Concrete hall. Six doors... seventh is barricaded. Try the doors, find a way inside."),
    ("blue_l3_melted", "CONTROL", "-12%", "-7Hz",
     "Room is empty. What is all over those walls... looks like melted brown plastic."),
    ("blue_screech_subject", "SUBJECT", "+2%", "-2Hz",
     "Control, repeat last? All I heard was metal screeching."),
    ("blue_screech_control", "CONTROL", "+5%", "-2Hz",
     "We didn't speak... we had to rip our headsets off. Get out of that room. The door's closing on its own."),
    ("blue_r2_hand", "CONTROL", "+7%", "-2Hz",
     "It moved... leave it. Get back down the dirt tunnel to the cable right now."),
    ("blue_pullup_control", "CONTROL", "+8%", "+0Hz",
     "Wait... hundred-meter cable surge! Stop climbing. Why are you ascending?"),
    ("blue_pullup_subject", "SUBJECT", "+10%", "+3Hz",
     "I'm not climbing! The rope is pulling me up!"),
    ("blue_bend", "CONTROL", "-13%", "-8Hz",
     "Hold on... the cable's bending ninety degrees into the grass. Turn around. Slowly."),
    ("blue_watchers", "CONTROL", "-4%", "-5Hz",
     "Thirty-seven figures behind you... why isn't the blue touching them? Run back along the wire!"),
]


async def generate_all() -> None:
    # Remove any old broken .wav files that spoke prompt instructions aloud
    removed = 0
    for fn in os.listdir(OUT_DIR):
        if fn.endswith(".wav"):
            os.remove(os.path.join(OUT_DIR, fn))
            removed += 1
    if removed:
        print(f"Removed {removed} old .wav files (eliminating prompt-leak recordings).\n")

    for line_id, speaker, rate, pitch, text in LINES:
        voice = CONTROL_VOICE if speaker == "CONTROL" else SUBJECT_VOICE
        out_path = os.path.join(OUT_DIR, f"{line_id}.mp3")
        comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, pitch=pitch)
        await comm.save(out_path)
        size = os.path.getsize(out_path)
        print(f"OK  {line_id:24s} [{speaker:7s}] {size:6d} B -> {os.path.basename(out_path)}")

    print(f"\nGenerated {len(LINES)} clean analog-horror voice lines (100% free via edge-tts).")


if __name__ == "__main__":
    asyncio.run(generate_all())
