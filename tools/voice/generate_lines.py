"""Record every line of src/content/script.ts with Kokoro (local TTS, Apache 2.0) into public/audio/voice/lines.

    python generate_lines.py <kokoro-v1.0.onnx> <voices-v1.0.bin> [--only id,id] [--force]

Needs: pip install kokoro-onnx soundfile numpy. Output is dry mono; the game adds the radio.
Only lines whose text changed are re-recorded (see lines/manifest.json).
"""
import hashlib, json, re, sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/audio/voice/lines'
LINE = re.compile(r"^  (\w+): ([CUSG])\((['\"])(.*)\3\),$")

# (voice blend, speed)
CAST = {
    'C': ({'am_michael': 0.62, 'am_onyx': 0.38}, 0.88),
    'U': ({'am_michael': 0.75, 'am_onyx': 0.25}, 1.08),
    'S': ({'am_puck': 0.45, 'am_echo': 0.55}, 0.9),
    'G': ({'am_michael': 0.55, 'am_onyx': 0.45}, 0.76),
}


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    only = next((a.split('=', 1)[1].split(',') for a in sys.argv if a.startswith('--only=')), None)
    tts = Kokoro(args[0], args[1])
    styles = {k: sum(tts.get_voice_style(v) * w for v, w in blend.items()) for k, (blend, _) in CAST.items()}
    OUT.mkdir(parents=True, exist_ok=True)
    man_path = OUT / 'manifest.json'
    manifest = json.loads(man_path.read_text()) if man_path.exists() else {}
    seen = {}
    for row in (ROOT / 'src/content/script.ts').read_text(encoding='utf8').splitlines():
        m = LINE.match(row)
        if not m:
            continue
        lid, who, _, text = m.groups()
        text = text.replace("\\'", "'").replace('\\"', '"')
        key = hashlib.sha1(f'{who}|{CAST[who]}|{text}'.encode()).hexdigest()[:12]
        seen[lid] = key
        path = OUT / f'{lid}.mp3'
        if (only and lid not in only) or (manifest.get(lid) == key and path.exists() and '--force' not in sys.argv):
            continue
        spoken = text.strip('"').replace('...', ' ... ').strip(' .') + ('' if text.endswith(('?', '!')) else '.')
        wav, rate = tts.create(spoken, voice=styles[who], speed=CAST[who][1], lang='en-us')
        loud = np.abs(wav) > 0.01
        wav = wav[max(0, loud.argmax() - rate // 50): len(wav) - max(0, loud[::-1].argmax() - rate // 10)]
        rms = float(np.sqrt(np.mean(wav ** 2))) or 1
        wav = np.tanh(wav * (0.11 / rms))
        sf.write(path, wav.astype('float32'), rate, format='MP3')
        manifest[lid] = key
        print(f'{lid:28s} {len(wav) / rate:5.1f}s  {text}')
    man_path.write_text(json.dumps({k: manifest[k] for k in seen if k in manifest}, indent=1))
    for f in OUT.glob('*.mp3'):
        if f.stem not in seen:
            print('orphan', f.name)


main()
