"""Record the men of the hotel (RED) with Kokoro into public/audio/voice/hotel. Heard in the room, not on the radio.

    python generate_hotel.py <kokoro-v1.0.onnx> <voices-v1.0.bin>
"""
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

OUT = Path(__file__).resolve().parents[2] / 'public/audio/voice/hotel'
MEN = ['am_onyx', 'am_echo', 'bm_george', 'am_eric', 'am_fenrir', 'bm_lewis', 'am_liam', 'am_adam', 'bm_daniel', 'am_michael', 'bm_fable']
SUBJECT = {'am_puck': 0.45, 'am_echo': 0.55}
CONTROL = {'am_michael': 0.62, 'am_onyx': 0.38}
TENS = ['', '', 'twenty', 'thirty']
ONES = ('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen '
        'eighteen nineteen').split()

DOOR = [
    "It's me. Open the door.", "I can't breathe in here.", 'Please. Please.', 'You have the key. I can see it.',
    "Don't leave me in here.", "It's hot. The handle's hot.", 'Is somebody there? Hello?', "Why aren't you opening it?",
]
HERE = ["It's this one. Open it.", "I'm in here. This door.", "This is the one. Hurry.", "Right here. In front of you."]
SLEEP = ['...is it time?...', '...who has the key...', "...don't let it shut...", '...thirty-six... thirty-seven...', "...I can smell it...", '...not yet...']


def main() -> None:
    tts = Kokoro(sys.argv[1], sys.argv[2])
    OUT.mkdir(parents=True, exist_ok=True)

    def style(v):
        return tts.get_voice_style(v) if isinstance(v, str) else sum(tts.get_voice_style(k) * w for k, w in v.items())

    def rec(name, text, voice, speed, loud=0.11):
        wav, rate = tts.create(text, voice=style(voice), speed=speed, lang='en-us')
        on = np.abs(wav) > 0.01
        wav = wav[max(0, on.argmax() - rate // 60): len(wav) - max(0, on[::-1].argmax() - rate // 10)]
        wav = np.tanh(wav * (loud / (float(np.sqrt(np.mean(wav ** 2))) or 1)))
        sf.write(OUT / f'{name}.mp3', wav.astype('float32'), rate, format='MP3')
        print(f'{name:8s} {len(wav) / rate:4.1f}s {text}')

    for n in range(1, 39):
        word = ONES[n] if n < 20 else TENS[n // 10] + ('' if n % 10 == 0 else '-' + ONES[n % 10])
        rec(f'n{n:02d}', word.capitalize() + '.', SUBJECT if n == 38 else MEN[(n * 7) % len(MEN)], 0.78 if n < 38 else 0.7)
    for i, t in enumerate(DOOR):
        rec(f'door{i + 1}', t, MEN[(i * 3 + 1) % len(MEN)], 0.92)
    for i, t in enumerate(HERE):
        rec(f'here{i + 1}', t, CONTROL, 0.92)
    for i, t in enumerate(SLEEP):
        rec(f'sleep{i + 1}', t.strip('.'), MEN[(i * 5 + 2) % len(MEN)], 0.66, 0.08)


main()
