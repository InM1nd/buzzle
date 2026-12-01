# -*- coding: utf-8 -*-
"""#76 cocoa sort look, drawn in code: the cafe-wall light (a warm glow in the middle, darker edges, so the drinks and the
glass read against the brown backdrop) and the chalkboard on the counter front (slate with faint chalk smudges)."""
import random
from PIL import Image, ImageDraw, ImageFilter

random.seed(76)
OUT = "assets/art/cocoa/"

# wall light: 270 x 480, stretched over the screen
W, H = 270, 480
glow = Image.new("RGBA", (W, H))
px = glow.load()
for y in range(H):
    for x in range(W):
        dx, dy = (x - W / 2) / (W / 2), (y - H * 0.46) / (H * 0.56)
        r = min(1.0, (dx * dx + dy * dy) ** 0.5)
        light = max(0.0, 1 - r / 0.78) ** 1.6          # warm cream in the middle
        dark = max(0.0, (r - 0.62) / 0.38) ** 1.4       # vignette at the edges
        if light >= dark:
            px[x, y] = (255, 236, 205, int(118 * light))
        else:
            px[x, y] = (24, 11, 5, int(150 * dark))
glow.save(OUT + "wall_light.webp", "WEBP", quality=90, method=6)

# chalkboard: 600 x 200, stretched over the counter front
CW, CH = 600, 200
board = Image.new("RGBA", (CW, CH), (38, 50, 44, 255))
d = ImageDraw.Draw(board)
for _ in range(9000):  # grain
    x, y = random.randrange(CW), random.randrange(CH)
    v = random.randint(-9, 9)
    d.point((x, y), fill=(38 + v, 50 + v, 44 + v, 255))
smudge = Image.new("RGBA", (CW, CH))
ds = ImageDraw.Draw(smudge)
for _ in range(14):  # wiped chalk
    x, y = random.randrange(-40, CW), random.randrange(-20, CH)
    w, h = random.randint(80, 220), random.randint(18, 50)
    ds.ellipse((x, y, x + w, y + h), fill=(235, 240, 232, random.randint(10, 22)))
board.alpha_composite(smudge.filter(ImageFilter.GaussianBlur(14)))
board.convert("RGB").save(OUT + "chalkboard.webp", "WEBP", quality=82, method=6)
print("ok")
