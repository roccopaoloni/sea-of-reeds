"""
Generate hyper-natural 1974 Foundation Control & Subject voice lines using
Google's Gemini Native Audio TTS models with:
  1. Automatic skip of already-generated `.wav` files (pass --force to overwrite)
  2. Live model discovery + automatic multi-model failover across all available
     TTS models (3.8 Flash TTS, 3.8 Flash Lite TTS, 3.1 Flash TTS, 2.5 Flash TTS)
  3. Per-model RPM throttling (3 RPM -> ~21s per model) while rotating across
     models so you don't burn quota or stall on 429s.

Usage (PowerShell):
  $env:GEMINI_API_KEY="YOUR_KEY_HERE"
  python scripts/generate_gemini_voices.py
"""
import argparse
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import wave

API_KEY = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "audio", "voice", "lines")
os.makedirs(OUT_DIR, exist_ok=True)

# Prebuilt Gemini TTS voices:
#   CONTROL: "Charon" or "Orus" (calm, dry, grounded lower male voice)
#   SUBJECT: "Fenrir" or "Puck" (natural, human, reactive male voice)
CONTROL_VOICE = os.environ.get("CONTROL_VOICE", "Charon")
SUBJECT_VOICE = os.environ.get("SUBJECT_VOICE", "Fenrir")

# Minimum seconds between requests to the SAME model (3 RPM limit -> 21s safe spacing)
PER_MODEL_COOLDOWN_SEC = 21.0
RPM_BACKOFF_SEC = 28.0

# Fallback pool if ListModels omits any preview aliases (ordered best -> fallback; excludes 0-RPD Pro TTS)
FALLBACK_TTS_MODELS = [
    "gemini-3.8-flash-preview-tts",
    "gemini-3.8-flash-tts",
    "gemini-3.8-flash-lite-preview-tts",
    "gemini-3.8-flash-lite-tts",
    "gemini-3.1-flash-preview-tts",
    "gemini-3.1-flash-tts",
    "gemini-2.5-flash-preview-tts",
]

# (id, speaker, direction, text)
LINES = [
    ("hub_intro", "CONTROL", "Tired, dry, matter-of-fact 1970s containment technician on a headset at 4 AM, quiet and unhurried",
     "Annex zero-nine-three is live. Take S.C.P. zero-nine-three from the pedestal and step into the mirror."),
    ("hub_take_disc", "CONTROL", "Dry, clipped, practical",
     "Take S.C.P. zero-nine-three from the pedestal first."),
    ("hub_harness_ready", "CONTROL", "Calm, low, steady",
     "Harness locked. Step up to the glass when you're ready."),
    ("blue_intro", "CONTROL", "Calm, clinical 1970s mission control monitoring a grainy video feed, slight pause after 'live'",
     "Camera feed is live. Same blue plains... no landmarks. Move straight ahead along the cable."),
    ("blue_barren", "CONTROL", "Quietly noticing something off on a monitor, slight intake of breath",
     "Hold on—up ahead. The grass is dying out."),
    ("blue_hole", "CONTROL", "Uneasy, trying to stay professional and clinical",
     "Crudely dug hole... step up to the edge and drop in on the pulley."),
    ("blue_descent", "CONTROL", "Steady radio operator checking a tension gauge",
     "Pulley engaged. No ladder—use the cable to slow your drop."),
    ("blue_bottom", "CONTROL", "Quiet, puzzled, leaning close to the mic",
     "Hundred meters of cable out. Move down the dirt passage... do you still see the blue tinge?"),
    ("blue_corridor", "CONTROL", "Low, tense, observing a dark hallway on a monitor",
     "Concrete corridor. Six doors, seventh blocked by rusted shelving. Try the doors."),
    ("blue_locked_r1", "CONTROL", "Flat, concise",
     "Locked. Try the next one."),
    ("blue_locked_r3", "CONTROL", "Flat, slightly tense",
     "Locked too. Check the other side."),
    ("blue_r2_blocked", "CONTROL", "Quiet, observant",
     "Unlocked, but something's blocking it from inside."),
    ("blue_r2_push", "CONTROL", "Low, taut",
     "Push harder. See if it gives."),
    ("blue_r2_hand", "CONTROL", "Sharp intake of breath, sudden quiet dread and urgency, voice dropping",
     "Hold it—there's a hand on the floor inside. Leave it. Head back to the shaft now."),
    ("blue_l2_plugged", "CONTROL", "Unsettled, disgusted undertone",
     "Handle's gone. The hole is plugged with that brown substance."),
    ("blue_l3_melted", "CONTROL", "Quiet confusion turning to unease",
     "Room is empty... what is all over the walls? Looks like melted brown plastic."),
    ("blue_l1_unlock", "CONTROL", "Measured, slightly hushed",
     "Broken key turned. Check the clippings on the wall and that book beside the cot."),
    ("blue_clipping", "CONTROL", "Quiet, focused",
     "Only one stayed intact. Stow it, then check the unmarked book by the cot."),
    ("blue_screech_subject", "SUBJECT", "Shaken, breathless, ears ringing, speaking softly into a collar mic",
     "Control, repeat last? All I heard was screeching."),
    ("blue_screech_control", "CONTROL", "Shaken, urgent, genuinely frightened trying not to yell",
     "We didn't speak—we had to pull our headsets off. Get out of that room. The door's closing on its own."),
    ("blue_door7_after", "CONTROL", "Tense, guarded, trying to regain composure",
     "Check that blocked second door on the right, then head back down the dirt tunnel to the cable."),
    ("blue_pullup_control", "CONTROL", "Alarmed, sharp panic breaking through professional calm",
     "Wait—cable surge! Stop ascending. Why are you climbing?"),
    ("blue_pullup_subject", "SUBJECT", "Real panic, breathless, strained voice",
     "I'm not climbing! The rope is pulling me up!"),
    ("blue_pullup_hold", "CONTROL", "Urgent, tense, rapid",
     "Hold tight—pulley's running on its own. Ready yourself at the top."),
    ("blue_surface_return", "CONTROL", "Relieved exhale, still tense",
     "You're out. Follow the cable straight back to the entry point."),
    ("blue_bend", "CONTROL", "Confused dread, voice dropping low",
     "Wait... the cable's bending ninety degrees off into the grass. Turn around slowly."),
    ("blue_watchers", "CONTROL", "Frozen horror, quiet disbelief, voice trembling slightly",
     "Thirty-seven figures behind you... why isn't the blue touching them?"),
    ("blue_run", "CONTROL", "Urgent, panicked, breathless order over radio",
     "Cable just snapped taut—run back along the wire to the floating point in the air!"),
]


def _model_sort_key(name: str):
    """Prefer newest Flash TTS models first; put Pro TTS last (often 0 RPD on free tier)."""
    low = name.lower()
    is_pro = "pro" in low
    is_lite = "lite" in low
    m = re.search(r"gemini-(\d+)\.(\d+)", low)
    ver = (int(m.group(1)), int(m.group(2))) if m else (0, 0)
    return (1 if is_pro else 0, -ver[0], -ver[1], 1 if is_lite else 0, low)


def discover_tts_models(api_key: str) -> list[str]:
    """Query the live Gemini ListModels API so exact preview/GA TTS IDs always work."""
    override = os.environ.get("GEMINI_TTS_MODELS") or os.environ.get("GEMINI_TTS_MODEL")
    if override:
        return [m.strip() for m in override.split(",") if m.strip()]

    discovered: list[str] = []
    try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}&pageSize=200"
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        for entry in data.get("models", []):
            raw_name = entry.get("name", "")
            short = raw_name.split("/")[-1]
            methods = entry.get("supportedGenerationMethods", [])
            if "tts" in short.lower() and ("generateContent" in methods or not methods):
                # Skip 2.5 Pro TTS by default since free tier quota is 0 RPD
                if "pro" in short.lower():
                    continue
                discovered.append(short)
    except Exception as e:
        print(f"[warn] Could not list live models ({e}); using built-in TTS model list.")

    # Merge discovered models first, then any fallback IDs not already listed
    seen = set()
    ordered: list[str] = []
    for name in sorted(discovered, key=_model_sort_key) + FALLBACK_TTS_MODELS:
        if name not in seen:
            seen.add(name)
            ordered.append(name)
    return ordered


class ModelPool:
    def __init__(self, models: list[str]):
        self.models = list(models)
        self.next_ready: dict[str, float] = {m: 0.0 for m in models}
        self.retired: set[str] = set()
        self.consecutive_429: dict[str, int] = {m: 0 for m in models}
        self.cursor = 0

    def active_models(self) -> list[str]:
        return [m for m in self.models if m not in self.retired]

    def acquire(self) -> str | None:
        active = self.active_models()
        if not active:
            return None
        now = time.monotonic()

        # Prefer a model that is ready right now (round-robin across ready models!)
        for offset in range(len(active)):
            idx = (self.cursor + offset) % len(active)
            m = active[idx]
            if self.next_ready[m] <= now:
                self.cursor = (idx + 1) % len(active)
                return m

        # All active models are cooling down for RPM — wait for whichever opens soonest
        soonest = min(active, key=lambda m: self.next_ready[m])
        wait = max(0.0, self.next_ready[soonest] - now)
        if wait > 0.2:
            print(f"  [rate-limit] Waiting {wait:.1f}s for {soonest} RPM window...")
            time.sleep(wait)
        return soonest

    def mark_success(self, model: str) -> None:
        self.consecutive_429[model] = 0
        self.next_ready[model] = time.monotonic() + PER_MODEL_COOLDOWN_SEC

    def mark_error(self, model: str, status_code: int, body: str) -> None:
        low = body.lower()
        if status_code in (400, 403, 404):
            print(f"  [fallback] Retiring {model} (HTTP {status_code})")
            self.retired.add(model)
            return

        if status_code == 429:
            self.consecutive_429[model] += 1
            is_daily = (
                "perday" in low
                or "per_day" in low
                or "daily" in low
                or "rpd" in low
                or "limit: 0" in low
                or "quota exceeded for metric" in low and "day" in low
            )
            if is_daily or self.consecutive_429[model] >= 2:
                print(f"  [fallback] Retiring {model} (quota exhausted / repeated 429)")
                self.retired.add(model)
            else:
                # Extract retry delay if API provided one, else default RPM backoff
                retry_s = RPM_BACKOFF_SEC
                m = re.search(r"retry in (\d+(?:\.\d+)?)s", low)
                if m:
                    retry_s = max(float(m.group(1)) + 1.5, 10.0)
                print(f"  [fallback] {model} hit RPM limit; cooling down {retry_s:.0f}s and switching model...")
                self.next_ready[model] = time.monotonic() + retry_s
            return

        # 500 / 503 transient server error
        print(f"  [fallback] {model} returned HTTP {status_code}; cooling down 15s and switching model...")
        self.next_ready[model] = time.monotonic() + 15.0


def synthesize_wav(model: str, line_id: str, speaker: str, direction: str, text: str) -> None:
    voice = CONTROL_VOICE if speaker == "CONTROL" else SUBJECT_VOICE
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={API_KEY}"
    # Pass direction strictly in systemInstruction so Gemini TTS NEVER speaks the prompt aloud!
    payload = {
        "systemInstruction": {
            "parts": [{
                "text": (
                    f"Speak ONLY the exact user text aloud. Never read instructions, labels, or quotes. "
                    f"Acting style: {direction}."
                )
            }]
        },
        "contents": [{"parts": [{"text": text}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice}
                }
            },
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    part = data["candidates"][0]["content"]["parts"][0]["inlineData"]
    mime = part.get("mimeType", "audio/L16;codec=pcm;rate=24000")
    raw = base64.b64decode(part["data"])

    out_path = os.path.join(OUT_DIR, f"{line_id}.wav")
    if "wav" in mime.lower() or raw[:4] == b"RIFF":
        with open(out_path, "wb") as f:
            f.write(raw)
    else:
        rate_match = re.search(r"rate=(\d+)", mime)
        sample_rate = int(rate_match.group(1)) if rate_match else 24000
        with wave.open(out_path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sample_rate)
            wf.writeframes(raw)

    print(f"OK   {line_id:24s} [{model}] -> {os.path.basename(out_path)} ({os.path.getsize(out_path)} B)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate Gemini TTS voice lines with resume & model fallback.")
    parser.add_argument("--force", action="store_true", help="Regenerate lines even if .wav already exists.")
    args = parser.parse_args()

    if not API_KEY:
        print("Set GEMINI_API_KEY first:")
        print('  $env:GEMINI_API_KEY="AIza..."')
        print("  python scripts/generate_gemini_voices.py")
        sys.exit(1)

    models = discover_tts_models(API_KEY)
    pool = ModelPool(models)
    print(f"TTS model pool ({len(models)}): {', '.join(models)}")
    print(f"Voices: CONTROL={CONTROL_VOICE}, SUBJECT={SUBJECT_VOICE}\n")

    skipped = 0
    generated = 0
    failed = 0

    for line_id, speaker, direction, text in LINES:
        out_path = os.path.join(OUT_DIR, f"{line_id}.wav")
        if not args.force and os.path.exists(out_path) and os.path.getsize(out_path) > 1024:
            print(f"SKIP {line_id:24s} (already exists: {os.path.getsize(out_path)} B)")
            skipped += 1
            continue

        done = False
        while not done:
            model = pool.acquire()
            if not model:
                print(f"STOP {line_id:24s} — all TTS models exhausted or unavailable.")
                failed += 1
                break
            try:
                synthesize_wav(model, line_id, speaker, direction, text)
                pool.mark_success(model)
                generated += 1
                done = True
            except urllib.error.HTTPError as e:
                body = e.read().decode("utf-8", "ignore")
                print(f"ERR  {line_id:24s} [{model}] HTTP {e.code}: {body[:160].strip()}")
                pool.mark_error(model, e.code, body)
            except Exception as e:
                print(f"ERR  {line_id:24s} [{model}]: {e}")
                pool.mark_error(model, 503, str(e))

        if not pool.active_models():
            break

    remaining = sum(
        1 for line_id, *_ in LINES
        if not (os.path.exists(os.path.join(OUT_DIR, f"{line_id}.wav")) and os.path.getsize(os.path.join(OUT_DIR, f"{line_id}.wav")) > 1024)
    )
    print(f"\nDone: {generated} generated, {skipped} skipped, {remaining} remaining.")


if __name__ == "__main__":
    main()
