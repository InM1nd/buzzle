"""Advent calendar v5 art (approved mockup design/art/winter-advent-hatches-v5 on v1.5-ui, commit 8c5500a) -> assets/art/winter/advent/.

  git archive 8c5500a design/art/winter-advent-hatches-v5/art | tar -x -C /tmp/adv5
  python3 scripts/import_advent_v5.py /tmp/adv5/design/art/winter-advent-hatches-v5/art

Resized for the app (largest use x ~2.2 density) and re-encoded; the reward samples in the mockup are not imported.
"""
import os
import sys

from PIL import Image

SRC = sys.argv[1]
DST = os.path.join(os.path.dirname(__file__), "..", "assets", "art", "winter", "advent")
# name -> target width (px)
SIZES = {"hatch": 400, "frame": 460, "gift-closed": 300, "gift-base": 420, "gift-lid": 420, "sparkles": 420,
         "hive-day": 780, "hive-night": 780, "star": 96}

os.makedirs(DST, exist_ok=True)
for name, w in SIZES.items():
    im = Image.open(os.path.join(SRC, f"{name}.webp"))
    if im.width > w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    out = os.path.join(DST, name.replace("-", "_") + ".webp")
    im.save(out, "WEBP", quality=72 if name.startswith("hive") else 84, method=6)
    print(f"{out}: {im.size} {os.path.getsize(out) // 1024} KB")
