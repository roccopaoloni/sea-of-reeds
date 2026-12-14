"""Pack the exported .glb files into assets/bundle.js as a file:// CORS-free fallback."""
import os
import json
import base64

ASSETS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
FILES = ["hub.glb", "player.glb"]

bundle = {}
for fname in FILES:
    path = os.path.join(ASSETS_DIR, fname)
    with open(path, "rb") as f:
        bundle[fname] = base64.b64encode(f.read()).decode("ascii")

out_path = os.path.join(ASSETS_DIR, "bundle.js")
with open(out_path, "w", encoding="utf-8") as out:
    out.write("window.__GLB_BUNDLE__ = ")
    json.dump(bundle, out)
    out.write(";\n")

print(f"Wrote {out_path} ({os.path.getsize(out_path) // 1024} KB)")
