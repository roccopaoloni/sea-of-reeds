"""
Sync missing and revised voice lines from `src/content/script.ts` into
`public/audio/voice/lines/<id>.mp3` using free Microsoft Neural TTS (`edge-tts`),
preserving all untouched existing recordings.

Usage:
  python scripts/sync_voices.py
  python scripts/sync_voices.py --force id1 id2 ...
"""
import argparse
import asyncio
import hashlib
import json
import os
import re
import sys
import edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT_TS = os.path.join(ROOT, "src", "content", "script.ts")
OUT_DIR = os.path.join(ROOT, "public", "audio", "voice", "lines")
MANIFEST_PATH = os.path.join(OUT_DIR, "manifest.json")

CONTROL_VOICE = "en-US-ChristopherNeural"
SUBJECT_VOICE = "en-US-AndrewMultilingualNeural"

# Lines whose dialogue text was revised during the overhaul (re-synthesize to match script.ts)
REVISED_IDS = {
    "hub_phone_4",
    "blue_giant_overhead",
    "green_unclean_aggro",
    "green_groan_vibe",
    "violet_intro",
    "violet_chamber_open",
    "violet_expressway_bellow",
    "violet_sprint_retry",
    "violet_car_chastise",
    "violet_car_dash",
    "violet_escort_here",
    "violet_tether_cut",
    "violet_city_blank_house",
    "violet_city_blank_house_subj",
    "violet_city_blank_shop",
    "violet_city_eye_alert",
    "violet_city_husk_breach",
    "violet_city_militia",
    "violet_city_peeker",
    "violet_city_midtown",
    "violet_city_core",
    "violet_city_home2",
    "violet_city_icecream",
    "violet_city_park",
    "violet_city_cemetery",
    "violet_city_diner",
    "violet_city_menu",
    "violet_city_marquee",
    "violet_city_cinema",
    "violet_city_tvwall",
    "violet_city_laundromat",
    "violet_city_change",
    "violet_city_statue",
    "violet_city_subway2",
    "violet_city_mannequins",
    "violet_city_ticker",
    "violet_city_mercer",
    "violet_city_hotel",
    "violet_city_hotelbell",
    "violet_maul_1",
    "violet_maul_2",
    "violet_maul_3",
    "violet_maul_4",
    "violet_epilogue_later",
    "yellow_hymn_warn",
    "yellow_hymn_safe",
    "yellow_ride_3",
    "yellow_ride_subj",
    "yellow_vault_lock",
    "yellow_vault_caught",
    "yellow_crawler",
    "yellow_cam",
    "yellow_crawler_wakes",
    "yellow_final_reveal",
    "yellow_final_turn",
    "yellow_final_remind",
    "yellow_final_reflect",
    "yellow_final_open",
    "yellow_mimic_caught",
    "yellow_retry",
    "yellow_caught",
    "red_tanks",
    "end_unclean_2",
    "end_unclean_4",
    "photo_harvester",
    "photo_mimic",
    "photo_self_armed",
}

ENTRY_RE = re.compile(
    r"^\s*([a-z0-9_]+)\s*:\s*([CUSG])\(\s*(['\"])((?:\\.|(?!\3).)*)\3\s*\)",
    re.MULTILINE,
)


def parse_script_ts() -> dict[str, dict]:
    with open(SCRIPT_TS, "r", encoding="utf-8") as f:
        src = f.read()

    # Restrict to the SCRIPT = { ... } block
    start = src.find("export const SCRIPT")
    if start < 0:
        raise RuntimeError("Could not find `export const SCRIPT` in script.ts")
    block = src[start:]
    end = block.find("\n};")
    if end > 0:
        block = block[:end]

    entries: dict[str, dict] = {}
    for m in ENTRY_RE.finditer(block):
        line_id = m.group(1)
        kind = m.group(2)
        text = m.group(4).replace("\\'", "'").replace('\\"', '"').replace("\\n", " ")
        entries[line_id] = {
            "who": "SUBJECT" if kind == "S" else "CONTROL",
            "text": text,
            "ghost": kind == "G",
            "urgent": kind == "U",
        }
    return entries


def compute_hash(entry: dict) -> str:
    payload = f"{entry['who']}|{entry['ghost']}|{entry['urgent']}|{entry['text']}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()[:12]


def voice_params(entry: dict) -> tuple[str, str, str]:
    who = entry["who"]
    ghost = entry["ghost"]
    urgent = entry["urgent"]
    if who == "SUBJECT":
        if urgent:
            return SUBJECT_VOICE, "+5%", "+1Hz"
        return SUBJECT_VOICE, "-3%", "-2Hz"
    if ghost:
        return CONTROL_VOICE, "-11%", "-7Hz"
    if urgent:
        return CONTROL_VOICE, "+4%", "-2Hz"
    return CONTROL_VOICE, "-7%", "-5Hz"


async def sync_voices(force_ids: set[str]) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    entries = parse_script_ts()
    manifest: dict[str, str] = {}
    if os.path.exists(MANIFEST_PATH):
        with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
            manifest = json.load(f)

    targets: list[str] = []
    for line_id, entry in entries.items():
        mp3_path = os.path.join(OUT_DIR, f"{line_id}.mp3")
        missing = not os.path.exists(mp3_path) or os.path.getsize(mp3_path) < 1024
        h = compute_hash(entry)
        if missing or (line_id in force_ids and manifest.get(line_id) != h):
            targets.append(line_id)

    print(f"Found {len(entries)} lines in script.ts; synthesizing {len(targets)} missing/revised lines...")
    for line_id in targets:
        entry = entries[line_id]
        voice, rate, pitch = voice_params(entry)
        out_path = os.path.join(OUT_DIR, f"{line_id}.mp3")
        last_err = None
        for attempt in range(4):
            try:
                comm = edge_tts.Communicate(text=entry["text"], voice=voice, rate=rate, pitch=pitch)
                await asyncio.wait_for(comm.save(out_path), timeout=20.0)
                last_err = None
                break
            except Exception as err:
                last_err = err
                await asyncio.sleep(1.5 * (attempt + 1))
        if last_err is not None:
            raise last_err
        size = os.path.getsize(out_path)
        manifest[line_id] = compute_hash(entry)
        with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=1)
            f.write("\n")
        tag = "GHOST  " if entry["ghost"] else f"{entry['who']:7s}"
        print(f"  OK  {line_id:30s} [{tag}] {size:6d} B", flush=True)
        await asyncio.sleep(0.25)

    # Prune deleted/orphan keys from manifest
    for orphan in [k for k in list(manifest.keys()) if k not in entries]:
        del manifest[orphan]

    for line_id, entry in entries.items():
        if line_id not in manifest:
            manifest[line_id] = compute_hash(entry)
    with open(MANIFEST_PATH, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
        f.write("\n")

    # Verify 100% parity
    still_missing = [
        lid for lid in entries
        if not os.path.exists(os.path.join(OUT_DIR, f"{lid}.mp3"))
        or os.path.getsize(os.path.join(OUT_DIR, f"{lid}.mp3")) < 1024
    ]
    if still_missing:
        print(f"ERROR: Still missing {len(still_missing)} lines: {still_missing}", file=sys.stderr)
        sys.exit(1)

    print(f"\nParity verified: {len(entries)}/{len(entries)} script lines have valid .mp3 audio on disk!")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", nargs="*", default=[], help="Extra line IDs to regenerate")
    args = ap.parse_args()
    force = set(REVISED_IDS) | set(args.force)
    asyncio.run(sync_voices(force))
