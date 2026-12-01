# -*- coding: utf-8 -*-
"""#76 winter puzzle overlays:
- mark.webp: honey-crystal snowflake medallion built from the approved winter snowflake tile (balanced_cell_snowflake.webp)
  with a crisp frosty rim and soft drop shadow so it matches the tiles' faceted style and pops on all 5 colours.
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

# the mark: honey-crystal snowflake hex medallion (built at 2x = 256px, downscaled to 128px for crisp edges)
S = 256
sf = Image.open("assets/art/tiles/balanced_cell_snowflake.webp").convert("RGBA")
pad = int(S * 0.08)
inner_w = S - 2 * pad
inner_h = int(round(inner_w * sf.height / sf.width))
mini = ImageEnhance.Brightness(ImageEnhance.Contrast(sf.resize((inner_w, inner_h), Image.LANCZOS)).enhance(1.08)).enhance(1.05)
m = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ox, oy = (S - inner_w) // 2, (S - inner_h) // 2
alpha = mini.split()[3]
# soft warm-dark drop shadow
sh = Image.new("RGBA", (S, S), (0, 0, 0, 0))
sh.paste(Image.new("RGBA", (inner_w, inner_h), (26, 14, 6, 195)), (ox, oy + 7), alpha)
m.alpha_composite(sh.filter(ImageFilter.GaussianBlur(8)))
# crisp bright frosty-cream outer rim so the golden bevel pops even on yellow cells
rim = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rim.paste(Image.new("RGBA", (inner_w, inner_h), (255, 253, 248, 248)), (ox, oy), alpha.filter(ImageFilter.MaxFilter(9)))
m.alpha_composite(rim)
m.alpha_composite(mini, (ox, oy))
m.resize((128, 128), Image.LANCZOS).save(OUT + "mark.webp", "WEBP", quality=94, method=6)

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
