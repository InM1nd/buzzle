# -*- coding: utf-8 -*-
"""1.7 winter tile sets (design/art/winter-glyph-styles-v2): snow on the top edge, frost at the sides, for each of the
five tile styles. 720x624 sprites (hexagon in 704x610 at 8,7) -> 240x208, the 512 bomb scaled so its 368 px box is 80 %
of the tile, like import_tile_styles.py. The snowflake tile is imported already (<style>_cell_snowflake.webp).
Usage: python3 scripts/import_winter_glyphs.py <path to design/art/winter-glyph-styles-v2>"""
import sys
from PIL import Image

W, H = 240, 208
SRC = sys.argv[1].rstrip("/") + "/"
OUT = "assets/art/tiles/"

def tile(path):
    im = Image.open(path).convert("RGBA")
    if im.getbbox()[0] > 0:
        im = im.crop((8, 7, 712, 617))
    return im.resize((W, H), Image.LANCZOS)

def bomb512(path):
    k = H * 0.8 / 368
    n = round(512 * k)
    b = Image.open(path).convert("RGBA").resize((n, n), Image.LANCZOS)
    out = Image.new("RGBA", (W, H)); out.alpha_composite(b, ((W - n) // 2, (H - n) // 2 - 2))
    return out

for style in ["classic", "pastel", "wax", "balanced", "mellow"]:
    for name in ["cell0", "cell1", "cell2", "cell3", "cell4", "cell_wild"]:
        tile(f"{SRC}{style}/{name}.png").save(f"{OUT}w{style}_{name}.webp", "WEBP", quality=88, method=6)
    bomb512(f"{SRC}{style}/bomb.png").save(f"{OUT}w{style}_bomb.webp", "WEBP", quality=88, method=6)
print("ok")
