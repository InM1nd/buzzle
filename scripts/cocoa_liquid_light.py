"""Side light for the drinks in «Какао-сорт» (design/art/cocoa-liquid-v2 on v1.5-ui, liquid.js illuminatedBody):
dark at the glass walls, a soft highlight at 30 % of the width. Stretched over the liquid box, so one strip serves every drink.

  python3 scripts/cocoa_liquid_light.py  ->  assets/art/cocoa/liquid_light.webp
"""
import os

from PIL import Image

W, H = 256, 4
# (position, shade alpha, light alpha): black at the walls, white highlight, the drink's own colour in the middle
STOPS = [(0.0, 0.50, 0.0), (0.14, 0.19, 0.0), (0.30, 0.0, 0.34), (0.54, 0.0, 0.0), (0.80, 0.0, 0.09), (1.0, 0.50, 0.0)]


def at(x):
    for (a, sa, la), (b, sb, lb) in zip(STOPS, STOPS[1:]):
        if a <= x <= b:
            t = (x - a) / (b - a)
            return sa + (sb - sa) * t, la + (lb - la) * t
    return 0.0, 0.0


im = Image.new("RGBA", (W, H))
for x in range(W):
    shade, light = at(x / (W - 1))
    px = (255, 244, 214, round(255 * light)) if light > shade else (34, 14, 8, round(255 * shade))
    for y in range(H):
        im.putpixel((x, y), px)
out = os.path.join(os.path.dirname(__file__), "..", "assets", "art", "cocoa", "liquid_light.webp")
im.save(out, "WEBP", lossless=True)
print(out, os.path.getsize(out), "bytes")
