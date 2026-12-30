#!/usr/bin/env python3
"""Turns raw art (art-src/) into what the mod loads (mods/age-of-agents/art/).
  terrain NAME | settlement NAME | sheet NAME ROW=action,... """
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "art-src", ROOT / "mods/age-of-agents/art"

def save(im, name, colors=None):
    p = OUT / name
    p.parent.mkdir(parents=True, exist_ok=True)
    im.save(p, optimize=True)

def terrain(name):
    im = Image.open(SRC / f"{name}.png").convert("RGB")
    im.save(OUT / f"{name}.jpg", quality=90)

def settlement(name):
    im = Image.open(SRC / f"{name}.png").convert("RGBA")
    a = im.getchannel("A")
    rgb = np.asarray(im.convert("RGB")).astype(float) / 255
    im = Image.fromarray((np.clip(rgb ** 0.82 * 1.08, 0, 1) * 255).astype("uint8")).convert("RGBA")  # lift it off the forest
    # Outline first, from the hard silhouette; then soften the plot's rim into the terrain.
    solid = a.point(lambda v: 255 if v > 110 else 0)
    small = solid.resize((1024, 1024), Image.LANCZOS)
    ring = ImageChops.subtract(small.filter(ImageFilter.MaxFilter(11)), small)
    glow = ring.filter(ImageFilter.GaussianBlur(7)).point(lambda v: min(255, int(v * 1.1)))
    line = Image.new("RGBA", small.size, (255, 255, 255, 0))
    line.putalpha(ImageChops.lighter(ring, glow))
    save(line, f"{name}-outline.png")
    inner = a.filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(10))
    y = np.linspace(0, 1, im.height)[:, None]
    # only the ground (lower part) is feathered; roofs and towers stay crisp
    w = np.clip((y - 0.45) / 0.15, 0, 1)
    mixed = np.asarray(a) * (1 - w) + np.minimum(np.asarray(a), np.asarray(inner)) * w
    im.putalpha(Image.fromarray(mixed.astype("uint8")))
    save(im.resize((1400, 1400), Image.LANCZOS), f"{name}.png")
    save(im.resize((560, 560), Image.LANCZOS), f"{name}-small.png")

def cut_white(im):
    """Some sheets come back on white with cast shadows; make both transparent."""
    from scipy import ndimage
    rgb = np.asarray(im.convert("RGB")).astype(float)
    lum, sat = rgb.mean(2), rgb.max(2) - rgb.min(2)
    pale = (lum > 168) & (sat < 22)
    lab, _ = ndimage.label(pale)
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    gone = np.isin(lab, edge[edge > 0]) | ((lum > 238) & (sat < 10))
    keep = ndimage.binary_opening(~gone, iterations=2)
    alpha = ndimage.gaussian_filter(ndimage.binary_erosion(keep, iterations=1).astype(float), 1.0)
    im.putalpha(Image.fromarray((alpha * 255).astype("uint8")))
    return im

def sheet(name, rows, n=4, px=320):
    im = Image.open(SRC / f"{name}.png").convert("RGBA")
    if im.getchannel("A").getextrema()[0] == 255:
        im = cut_white(im)
    c = im.width // n
    a = np.asarray(im.getchannel("A")) > 40
    for r, action in enumerate(rows):
        # One crop for the whole row keeps frames registered; feet share a baseline.
        for k in range(n):
            cell = im.crop((k * c, r * c, (k + 1) * c, (r + 1) * c))
            box = cell.getchannel("A").point(lambda v: 255 if v > 60 else 0).getbbox()
            if action.startswith("person"):  # stand every frame on the same spot
                moved = Image.new("RGBA", cell.size)
                moved.paste(cell, (c // 2 - (box[0] + box[2]) // 2, int(c * 0.94) - box[3]))
                cell = moved
            cell = cell.resize((px, px), Image.LANCZOS)
            save(cell, f"{action}-{k}.png")
            save(cell.transpose(Image.FLIP_LEFT_RIGHT), f"{action}-r{k}.png")
        touch = [bool(a[r * c:(r + 1) * c, k * c].any()) for k in range(1, n)]
        print(action, "bleeds across cells" if any(touch) else "clean")

if __name__ == "__main__":
    kind, name, *rest = sys.argv[1:]
    {"terrain": terrain, "settlement": settlement}.get(kind, lambda n: sheet(n, rest))(name)
