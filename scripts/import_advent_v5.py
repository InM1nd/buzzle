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

# light for the opening (drawn here, not in the mockup): a soft warm glow and a ray burst behind the gift
import math  # noqa: E402

def fx():
    n = 256
    g = Image.new("RGBA", (n, n))
    px = g.load()
    for y in range(n):
        for x in range(n):
            r = math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2)
            a = max(0.0, 1 - r) ** 2.2
            px[x, y] = (255, 214, 120, round(255 * a))
    g.save(os.path.join(DST, "glow.webp"), "WEBP", quality=90, method=6)
    n, rays = 384, 14
    im = Image.new("RGBA", (n, n))
    px = im.load()
    for y in range(n):
        for x in range(n):
            dx, dy = x - n / 2 + 0.5, y - n / 2 + 0.5
            r = math.hypot(dx, dy) / (n / 2)
            if r >= 1:
                continue
            ang = (math.atan2(dy, dx) / (2 * math.pi) * rays) % 1
            wedge = max(0.0, 1 - abs(ang - 0.5) * 2 / 0.42)  # soft-edged ray
            fall = (1 - r) ** 1.4 * min(1.0, r * 5)
            px[x, y] = (255, 236, 170, round(255 * 0.85 * wedge * fall))
    im.save(os.path.join(DST, "rays.webp"), "WEBP", quality=88, method=6)
    print("fx: glow.webp, rays.webp")

fx()
