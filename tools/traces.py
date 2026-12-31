#!/usr/bin/env python3
"""traces.py STAGE OUT.jpg: a painting with its traced plan drawn over it."""
import json, subprocess, sys
from PIL import Image, ImageDraw
stage, out = sys.argv[1:]
t = json.loads(subprocess.run(["node", "tools/traces.mjs"], capture_output=True, text=True, check=True).stdout)[stage]
im = Image.open(f"mods/age-of-agents/art/v2/day/{t['img']}.webp").convert("RGBA").resize((1800, 1800))
b = Image.new("RGBA", im.size, (60, 70, 80, 255)); b.alpha_composite(im)
im = b.convert("RGB"); d = ImageDraw.Draw(im, "RGBA")
s = lambda ps: [(x * 1800, y * 1800) for x, y in ps]
for n, p in t["pieces"].items():
    d.polygon(s(p["cut"]), outline=(0, 255, 255, 255)); d.line(s(p["base"]), fill=(255, 0, 255, 255), width=4)
for a, z, *mid in t["ways"]: d.line(s([t["at"][a], *mid, t["at"][z]]), fill=(255, 255, 0, 230), width=5)
for n, p in t["at"].items(): d.text((p[0] * 1800 + 6, p[1] * 1800 - 14), n, fill="yellow")
for n, ps in t["seats"].items():
    for x, y in s(ps): d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(255, 80, 40)); d.text((x + 7, y - 5), n, fill="white")
for k, c in (("flames", "orange"), ("smoke", "white"), ("flags", "red")):
    for x, y, *_ in t[k]: d.ellipse([x * 1800 - 7, y * 1800 - 7, x * 1800 + 7, y * 1800 + 7], outline=c, width=3)
for p in t["patrols"]: d.line(s(p), fill=(0, 255, 0, 230), width=5)
im.crop((0, 60, 1800, 1700)).save(out, quality=86)
