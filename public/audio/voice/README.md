# Real Human / Chatterbox Voice Drop-In Guide

By default, any radio line without a dedicated audio file plays a heavily-muffled **1969 Public Domain NASA Mission Control** human radio clip (`nasa_quindar_1.mp3`, `nasa_quindar_2.mp3`) through a narrowband 1974 tether-radio DSP filter chain (`src/engine/audio.ts`), paired with live captions.

## How to Drop In Voice Files

Record or generate **clean, dry mono audio** (no radio filter needed — the game applies carbon-mic bandpass, tape wow/flutter, analog saturation, control-booth slapback, keyed static, and NASA Quindar carrier tones automatically) and save them inside `public/audio/voice/lines/` as `.wav`, `.ogg`, or `.mp3` (`.wav` takes highest priority).

For the complete, up-to-date list of all **21 active radio lines**, acting cues, Chatterbox slider values, and recorded vs. missing status, see **`CHATTERBOX_BATCH_SHEET.md`**.
