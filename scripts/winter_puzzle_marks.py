# -*- coding: utf-8 -*-
"""#76 winter puzzle overlays:
- mark.webp: a sapphire disc with an icy snowflake, round so it never reads as a tile and pops on all 5 colours.
- ice.webp: translucent pale blue hexagon with a frosty rim and glints (240x208, drawn at 4x)."""
import math
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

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

# the mark: a sapphire disc with an icy snowflake (drawn at 4x = 384 px, downscaled to 96 px)
S = 384
m = Image.new("RGBA", (S, S), (0, 0, 0, 0))
sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(sh).ellipse((22, 34, S - 22, S - 10), fill=(10, 20, 60, 170))
m.alpha_composite(sh.filter(ImageFilter.GaussianBlur(10)))
d = ImageDraw.Draw(m)
d.ellipse((14, 10, S - 14, S - 18), fill=(232, 244, 255, 255))                       # icy silver rim
d.ellipse((34, 30, S - 34, S - 38), fill=(16, 52, 150, 255))                         # deep sapphire
body = Image.new("RGBA", (S, S), (0, 0, 0, 0)); db = ImageDraw.Draw(body)
for k in range(10):                                                                 # soft glow towards the lit corner
    t = k / 9
    r = 150 * (1 - 0.8 * t)
    c = (int(16 + 60 * t), int(52 + 95 * t), int(150 + 80 * t), 255)
    db.ellipse((S / 2 - 22 - r, S / 2 - 32 - r, S / 2 - 22 + r, S / 2 - 32 + r), fill=c)
mask = Image.new("L", (S, S), 0); ImageDraw.Draw(mask).ellipse((34, 30, S - 34, S - 38), fill=255)
m.paste(body, (0, 0), Image.composite(body.split()[3], Image.new("L", (S, S), 0), mask))
d = ImageDraw.Draw(m)
for k in range(8):                                                                  # facet lines
    a = math.pi / 4 * k + math.pi / 8
    d.line((S / 2, S / 2 - 4, S / 2 + 150 * math.cos(a), S / 2 - 4 + 150 * math.sin(a)), fill=(120, 175, 255, 70), width=3)
d.ellipse((34, 30, S - 34, S - 38), outline=(150, 200, 255, 255), width=6)
d.arc((52, 46, S - 52, S - 56), 200, 290, fill=(255, 255, 255, 230), width=9)        # glint
snowflake(d, S / 2, S / 2 - 4, S * 0.27, 18, (240, 249, 255, 255))
m.resize((96, 96), Image.LANCZOS).save(OUT + "mark.webp", "WEBP", quality=94, method=6)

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
