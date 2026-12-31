#!/usr/bin/env python3
"""grid.py NAME OUT.jpg [x0 y0 x1 y1]: a painting under a grid of hundredths, for tracing towns.js."""
import sys
from PIL import Image, ImageDraw
name, out, *box = sys.argv[1:]
x0, y0, x1, y1 = map(float, box) if box else (0, 0, 1, 1)
im = Image.open(f"mods/age-of-agents/art/v2/day/{name}.webp").convert("RGBA")
W = im.width
back = Image.new("RGBA", im.size, (70, 80, 90, 255)); back.alpha_composite(im)
im = back.convert("RGB").crop((int(x0 * W), int(y0 * W), int(x1 * W), int(y1 * W)))
k = 1800 / im.width
im = im.resize((1800, int(im.height * k)), Image.LANCZOS)
d = ImageDraw.Draw(im, "RGBA")
step = 0.05 if x1 - x0 > 0.6 else 0.02
n = 0
while n * step <= 1.0001:
    v = n * step
    X, Y = (v - x0) * W * k, (v - y0) * W * k
    d.line([(X, 0), (X, im.height)], fill=(255, 255, 255, 80)); d.line([(0, Y), (im.width, Y)], fill=(255, 255, 255, 80))
    for q in (4, im.height - 14): d.text((X + 2, q), f"{v:.2f}"[1:], fill="yellow")
    for q in (4, im.width - 24): d.text((q, Y + 1), f"{v:.2f}"[1:], fill="cyan")
    n += 1
im.save(out, quality=88)
