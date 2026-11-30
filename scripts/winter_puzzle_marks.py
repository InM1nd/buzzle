# -*- coding: utf-8 -*-
"""#76 winter puzzle overlays, drawn in code: the snowflake mark on a daily / weekend cell (collect it in a chain) and the
ice that covers a frozen cell (240x208, the tile canvas; a flat-top hexagon like the tiles)."""
import math
from PIL import Image, ImageDraw, ImageFilter

OUT = "assets/art/winter/"

def snowflake(d, cx, cy, r, w, fill):
    for k in range(6):
        a = math.pi / 3 * k - math.pi / 2
        ex, ey = cx + r * math.cos(a), cy + r * math.sin(a)
        d.line((cx, cy, ex, ey), fill=fill, width=w)
        for t, br in ((0.55, 0.32), (0.8, 0.22)):
            bx, by = cx + r * t * math.cos(a), cy + r * t * math.sin(a)
            for s in (-1, 1):
                b = a + s * math.pi / 4
                d.line((bx, by, bx + r * br * math.cos(b), by + r * br * math.sin(b)), fill=fill, width=w)
    d.ellipse((cx - w, cy - w, cx + w, cy + w), fill=fill)

# the mark: a white snowflake on a blue disc with a white rim, 96 px (drawn at 4x)
S = 384
m = Image.new("RGBA", (S, S))
d = ImageDraw.Draw(m)
d.ellipse((8, 8, S - 8, S - 8), fill=(255, 255, 255, 255))
d.ellipse((30, 30, S - 30, S - 30), fill=(52, 132, 214, 255))
d.ellipse((30, 30, S - 30, S * 0.55), fill=(84, 160, 232, 255))
snowflake(d, S / 2, S / 2, S * 0.3, 22, (255, 255, 255, 255))
m.resize((96, 96), Image.LANCZOS).save(OUT + "mark.webp", "WEBP", quality=92, method=6)

# the ice: translucent pale blue hexagon with a frosty rim and two glints, 240 x 208 (drawn at 4x)
W, H, K = 240, 208, 4
hexpts = [(W * K * x, H * K * y) for x, y in ((0.25, 0.02), (0.75, 0.02), (0.995, 0.5), (0.75, 0.98), (0.25, 0.98), (0.005, 0.5))]
ice = Image.new("RGBA", (W * K, H * K))
d = ImageDraw.Draw(ice)
d.polygon(hexpts, fill=(214, 238, 255, 150))
rim = Image.new("RGBA", ice.size); dr = ImageDraw.Draw(rim)
dr.line(hexpts + [hexpts[0]], fill=(255, 255, 255, 235), width=10 * K)
ice.alpha_composite(rim.filter(ImageFilter.GaussianBlur(3 * K)))
d = ImageDraw.Draw(ice)
d.line(hexpts + [hexpts[0]], fill=(255, 255, 255, 255), width=3 * K)
d.line((W * K * 0.3, H * K * 0.22, W * K * 0.46, H * K * 0.12), fill=(255, 255, 255, 220), width=7 * K)
d.line((W * K * 0.26, H * K * 0.36, W * K * 0.33, H * K * 0.3), fill=(255, 255, 255, 190), width=6 * K)
snowflake(d, W * K / 2, H * K * 0.53, H * K * 0.2, 6 * K, (255, 255, 255, 170))
ice.resize((W, H), Image.LANCZOS).save(OUT + "ice.webp", "WEBP", quality=90, method=6)
print("ok")
