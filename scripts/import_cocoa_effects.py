"""Cocoa sort effects (design/art/cocoa-effects-v1 on v1.5-ui): steam over a finished drink, honey sparkles when a mug is done.

  git show origin/v1.5-ui:design/art/cocoa-effects-v1/steam_wisps.png > /tmp/steam.png
  git show origin/v1.5-ui:design/art/cocoa-effects-v1/completion_sparkles.png > /tmp/sparkles.png
  python3 scripts/import_cocoa_effects.py /tmp/steam.png /tmp/sparkles.png
"""
import os
import sys

from PIL import Image

DST = os.path.join(os.path.dirname(__file__), "..", "assets", "art", "cocoa")
for src, name, w in [(sys.argv[1], "steam", 192), (sys.argv[2], "sparkles", 256)]:
    im = Image.open(src).convert("RGBA").resize((w, w), Image.LANCZOS)
    out = os.path.join(DST, f"{name}.webp")
    im.save(out, "WEBP", quality=86, method=6)
    print(f"{out}: {im.size} {os.path.getsize(out) // 1024} KB")
