#!/usr/bin/env python3
"""contact.py OUT.jpg COLUMNS CELL NAME... : a contact sheet of art-src pictures."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw
out, cols, cell, *names = sys.argv[1:]; cols, cell = int(cols), int(cell)
rows = -(-len(names) // cols)
sheet = Image.new("RGB", (cols * cell, rows * cell), (74, 80, 88))
for i, n in enumerate(names):
    im = Image.open(Path(__file__).parent.parent / "art-src" / f"{n}.png").convert("RGBA")
    clear = im.getchannel("A").getextrema()[0] == 0
    im.thumbnail((cell, cell)); sheet.paste(im, (i % cols * cell, i // cols * cell), im)
    ImageDraw.Draw(sheet).text((i % cols * cell + 6, i // cols * cell + 6), n + ("" if clear else " (opaque)"), fill="white")
sheet.save(out, quality=90)
