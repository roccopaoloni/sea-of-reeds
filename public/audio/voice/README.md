# Voice lines

One file per line in `lines/`, named after its id in `src/content/script.ts`.

- **Change a line:** edit the text in `script.ts`, then run `python tools/voice/generate_lines.py <kokoro-v1.0.onnx> <voices-v1.0.bin>`. Only changed lines are recorded again.
- **Use an actor instead:** put a dry mono `.wav` with the same id in `lines/`. `.wav` wins over `.ogg`, which wins over `.mp3`. Do not add radio effects; the game does that.
- **Missing file:** the game plays a muffled 1969 NASA clip and shows the caption.
