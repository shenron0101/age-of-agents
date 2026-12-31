#!/usr/bin/env python3
"""Builds everything the mod loads (mods/age-of-agents/art/) from art-src/.
   art.py            everything, on all cores
   art.py tiger ...  only jobs whose name contains one of the words"""
import json, subprocess, sys, zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "art-src", ROOT / "mods/age-of-agents/art"
smooth = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
load = lambda name: Image.open(SRC / f"{name}.png").convert("RGBA")

def save(im, name, q=88):
    p = OUT / f"{name}.webp"
    p.parent.mkdir(parents=True, exist_ok=True)
    im.save(p, quality=q, method=4)

# ---- light: the paintings are dusk; day lifts them, night sinks them into blue ----

def day(im, k=1.0):
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    rgb = a[..., :3] ** 0.76 * 1.2 * k * np.array([1.02, 1.0, 0.95], np.float32)
    grey = rgb.mean(2, keepdims=True)
    rgb = grey + (rgb - grey) * 1.08
    return Image.fromarray((np.clip(np.dstack([rgb, a[..., 3:]]), 0, 1) * 255).astype("uint8"))

def night(im, k=0.5, lights=True):
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    rgb = a[..., :3]
    grey = rgb.mean(2, keepdims=True)
    blue = (grey + (rgb - grey) * 0.6) * k * np.array([0.72, 0.9, 1.32], np.float32)
    if lights:  # fire, lamps and lit windows stay warm
        w = smooth(rgb[..., 0] - rgb[..., 2], 0.3, 0.5) * smooth(rgb[..., 0], 0.5, 0.75)
        w = ndimage.gaussian_filter(w, 1.5)[..., None]
        blue = blue * (1 - w) + rgb * 1.12 * w
    return Image.fromarray((np.clip(np.dstack([blue, a[..., 3:]]), 0, 1) * 255).astype("uint8"))

def both(im, name, q=88, day_k=1.0, night_k=0.5, lights=True):
    save(day(im, day_k), f"day/{name}", q)
    save(night(im, night_k, lights), f"night/{name}", q)

# ---- jobs ----

def terrain(name, flips):
    """Tiles overlap by 170 at the top and 130 at the sides, fading in there."""
    base = load(name).resize((1800, 2400), Image.LANCZOS)
    y, x = np.mgrid[0:2400, 0:1800] / 2.0
    top = smooth(y - 20 * np.sin(x / 48) - 11 * np.sin(x / 19 + 1), 38, 145)
    left = smooth(x - 14 * np.sin(y / 43) - 8 * np.sin(y / 17 + 2), 28, 112)
    # The far sides end where the next tile already covers them.
    end = smooth(900 - x, 1, 20) * smooth(1200 - y, 1, 24)
    for flip in ([False, True] if flips else [False]):
        im = base.transpose(Image.FLIP_LEFT_RIGHT) if flip else base.copy()
        im.putalpha(Image.fromarray((top * left * end * 255).astype("uint8")))
        both(im, f"{name}{'-flip' if flip else ''}", 84, 1.0, 0.8, False)

def trim_fringe(im):
    """Pale halo left at the rim of a cut-out."""
    a = np.asarray(im).copy()
    rgb = a[..., :3].astype(int)
    solid = a[..., 3] > 100
    rim = solid & ~ndimage.binary_erosion(solid, iterations=22)
    pale = (rgb.mean(2) > 105) & (rgb.max(2) - rgb.min(2) < 34)
    h = a.shape[0]
    pale[: int(h * 0.5)] = False  # smoke and towers live up there
    bad = ndimage.binary_dilation(rim & pale, iterations=4)
    a[..., 3] = np.where(bad, 0, a[..., 3])
    return Image.fromarray(a)

def plot(name, sizes, outline=True):
    im = trim_fringe(load(name))
    a = im.getchannel("A")
    if outline:
        small = a.point(lambda v: 255 if v > 110 else 0).resize((1024, 1024), Image.LANCZOS)
        ring = ImageChops.subtract(small.filter(ImageFilter.MaxFilter(11)), small)
        line = Image.new("RGBA", small.size, (255, 255, 255, 0))
        line.putalpha(ImageChops.lighter(ring, ring.filter(ImageFilter.GaussianBlur(7))))
        save(line, f"{name}-outline")
    alpha = np.asarray(a).astype(float)
    soft = ndimage.gaussian_filter(ndimage.minimum_filter(alpha, 25), 11)
    w = smooth(np.linspace(0, 1, im.height)[:, None], 0.45, 0.6)  # ground only; roofs stay crisp
    im.putalpha(Image.fromarray((alpha * (1 - w) + np.minimum(alpha, soft) * w).astype("uint8")))
    for tag, px in sizes:
        both(im.resize((px, px), Image.LANCZOS), name + tag, 88, 1.0, 0.92)

def ground_shadow(cell):
    """Cast shadows came back as pale smears: make them real, dark ones."""
    a = np.asarray(cell).copy().astype(float)
    rgb, al = a[..., :3], a[..., 3]
    h = a.shape[0]
    smear = (al < 235) & (al > 0) & (rgb.max(2) - rgb.min(2) < 40)
    smear[: int(h * 0.55)] = False
    feet = (al > 0) & (rgb.max(2) - rgb.min(2) < 32) & (rgb.mean(2) > 62)
    feet[: int(h * 0.8)] = False
    smear = ndimage.gaussian_filter((smear | ndimage.binary_dilation(feet, iterations=2) & (al > 0)).astype(float), 1.0)
    a[..., :3] = rgb * (1 - smear[..., None])
    a[..., 3] = al * (1 - 0.45 * smear)
    return Image.fromarray(a.astype("uint8"))

def sheet(name, rows, stand, px, k=1.0):
    im = load(name)
    c = im.width // 4
    for r, action in enumerate(rows):
        for n in range(4):
            cell = im.crop((n * c, r * c, (n + 1) * c, (r + 1) * c))
            if stand:  # people: every frame on the same spot
                box = cell.getchannel("A").point(lambda v: 255 if v > 200 else 0).getbbox()
                moved = Image.new("RGBA", cell.size)
                moved.paste(cell, (c // 2 - (box[0] + box[2]) // 2, int(c * 0.94) - box[3]))
                cell = moved
            cell = ground_shadow(cell).resize((px, px), Image.LANCZOS)
            both(cell, f"{action}-{n}", 90, 0.95 * k, 0.86 * k)
            both(cell.transpose(Image.FLIP_LEFT_RIGHT), f"{action}-r{n}", 90, 0.95 * k, 0.86 * k)

def props(name):
    im = load(name)
    c = im.width // 2
    for (col, row), out, px in (((0, 0), "lantern-off", 220), ((1, 0), "lantern-on", 220), ((0, 1), "scaffold", 420), ((1, 1), "signpost", 260)):
        cell = im.crop((col * c, row * c, (col + 1) * c, (row + 1) * c))
        cell = cell.crop(cell.getchannel("A").point(lambda v: 255 if v > 60 else 0).getbbox())
        side = max(cell.size)
        square = Image.new("RGBA", (side, side))
        square.paste(cell, ((side - cell.width) // 2, side - cell.height))
        both(square.resize((px, px), Image.LANCZOS), out, 90, 1.0, 0.7)

def clouds(name):
    im = load(name)
    c = im.width // 2
    for k in range(4):
        cell = im.crop((k % 2 * c, k // 2 * c, (k % 2 + 1) * c, (k // 2 + 1) * c))
        cell = cell.crop(cell.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()).resize((900, 558), Image.LANCZOS)
        for time, light in (("day", 0.68), ("night", 0.4)): save(dusk(cell, light), f"{time}/cloud-{k}")

def sea(name):
    im = load(name).resize((1600, 1600), Image.LANCZOS)
    for time, light in (("day", 0.8), ("night", 0.46)): save(dusk(im, light), f"{time}/{name}", 85)

def dusk(im, k):
    a = np.asarray(im.convert("RGBA")).astype(float)
    grey = a[..., :3].mean(2, keepdims=True)
    rgb = (grey + (a[..., :3] - grey) * 0.55) * k * np.array([0.95, 1.0, 1.08])
    al = np.clip((a[..., 3] / 255 - 0.12) / 0.88, 0, 1) ** 1.3 if a[..., 3].min() < 255 else a[..., 3] / 255
    return Image.fromarray(np.clip(np.dstack([rgb, al * 255]), 0, 255).astype("uint8"))

def light():
    n = 256
    y, x = np.mgrid[0:n, 0:n] / (n - 1) * 2 - 1
    for name, sx in (("glow", 1.0), ("pool", 1.0)):
        d = np.hypot(x, y * (1.0 if name == "glow" else 1.9))
        a = np.clip(1 - d, 0, 1) ** 2.1 * (150 if name == "glow" else 175)
        rgb = np.dstack([np.full_like(a, 255), 150 + 55 * np.clip(1 - d, 0, 1), 60 + 70 * np.clip(1 - d, 0, 1), a])
        save(Image.fromarray(rgb.astype("uint8")), name, 92)

def foam():
    """Streaks of white water at 12 angles, 15 degrees apart, three looks each."""
    n = 192
    for look in range(3):
        rng = np.random.default_rng(zlib.crc32(b"foam") + look)
        y, x = np.mgrid[0:n, 0:n] / (n - 1) * 2 - 1
        for step in range(12):
            t = np.pi * step / 12
            u, v = x * np.cos(t) + y * np.sin(t), -x * np.sin(t) + y * np.cos(t)
            a = np.zeros((n, n))
            r = np.random.default_rng(look * 77 + 5)
            for _ in range(11):
                cu, cv, ln, th, w = r.uniform(-.5, .5), r.uniform(-.34, .34), r.uniform(.12, .36), r.uniform(.012, .028), r.uniform(.35, 1)
                bend = 0.05 * np.sin(u * 7 + cu * 9)
                a = np.maximum(a, w * np.exp(-((u - cu) / ln) ** 2 * 2.2 - ((v - cv - bend) / th) ** 2))
            a *= np.clip(1.25 - np.hypot(u, v) * 1.25, 0, 1)
            for time, colour, k in (("day", (222, 236, 242), 170), ("night", (140, 172, 220), 130)):
                rgba = np.dstack([np.full((n, n), c) for c in colour] + [a * k])
                save(Image.fromarray(rgba.astype("uint8")), f"{time}/foam-{look}-{step}", 85)

# ---- second art set (art-src/v2 -> art/v2): painted on magenta, cut out here ----

def unkey(name):
    """The painting without its magenta backdrop, and without its pink tinge."""
    c = np.asarray(Image.open(SRC / "v2" / f"{name}.png").convert("RGB")).astype(np.float32)
    back = np.median(np.concatenate([c[:60].reshape(-1, 3), c[-60:].reshape(-1, 3)]), axis=0)
    tinge = lambda x: np.minimum(x[..., 0], x[..., 2]) - x[..., 1]
    a = 1 - np.clip((tinge(c) - 14) / (tinge(back[None])[0] * 0.8 - 14), 0, 1)
    seen = ndimage.label(a > 0.5)[0]
    main = np.bincount(seen.ravel())[1:].argmax() + 1
    a = a * ndimage.binary_dilation(seen == main, iterations=6)  # specks of paint out on the backdrop
    k = np.maximum(a, 0.05)[..., None]
    fg = np.clip((c - (1 - k) * back) / k, 0, 255)
    over = np.clip(tinge(fg), 0, None)
    fg[..., 0] -= over; fg[..., 2] -= over
    return Image.fromarray(np.dstack([fg, a * 255]).clip(0, 255).astype("uint8"))

def ragged(im):
    """The rim of the ground melts into the land; roofs and towers stay crisp."""
    alpha = np.asarray(im.getchannel("A")).astype(float)
    soft = ndimage.gaussian_filter(ndimage.minimum_filter(alpha, 25), 11)
    w = smooth(np.linspace(0, 1, im.height)[:, None], 0.45, 0.6)
    im.putalpha(Image.fromarray((alpha * (1 - w) + np.minimum(alpha, soft) * w).astype("uint8")))
    return im

def plot2(name):
    im = unkey(name)
    small = im.getchannel("A").point(lambda v: 255 if v > 110 else 0).resize((1024, 1024), Image.LANCZOS)
    ring = ImageChops.subtract(small.filter(ImageFilter.MaxFilter(11)), small)
    line = Image.new("RGBA", small.size, (255, 255, 255, 0))
    line.putalpha(ImageChops.lighter(ring, ring.filter(ImageFilter.GaussianBlur(7))))
    save(line, f"v2/{name}-outline")
    im = ragged(im)
    for tag, px in BIG:
        cut = im.resize((px, px), Image.LANCZOS)
        save(day(cut), f"v2/day/{name}{tag}")
        save(night(cut, 0.92), f"v2/night/{name}{tag}")
        if not tag: pieces(name, {t: Image.open(OUT / f"v2/{t}/{name}.webp").convert("RGBA") for t in ("day", "night")})

def pieces(name, lit):
    """Things people can be behind, cut from the finished picture along towns.js."""
    plans = json.loads(subprocess.run(["node", str(ROOT / "tools/traces.mjs")], capture_output=True, text=True, check=True).stdout)
    plan = next(p for p in plans.values() if p["img"] == name)
    n = lit["day"].width
    for what, p in plan["pieces"].items():
        big = Image.new("L", (n * 2, n * 2))
        ImageDraw.Draw(big).polygon([(x * n * 2, y * n * 2) for x, y in p["cut"]], fill=255)
        mask = big.resize((n, n), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.8))
        l, t, r, b = p["box"]
        box = (round(l * n), round(t * n), round(r * n), round(b * n))
        for time, im in lit.items():
            cut = im.copy()
            cut.putalpha(ImageChops.multiply(im.getchannel("A"), mask))
            save(cut.crop(box), f"v2/{time}/piece-{name}-{what}", 90)
        if what == plan["hall"]:
            solid = ImageChops.multiply(lit["day"].getchannel("A"), mask).point(lambda v: 255 if v > 110 else 0)
            ring = ImageChops.subtract(solid.filter(ImageFilter.MaxFilter(9)), solid)
            line = Image.new("RGBA", (n, n), (255, 226, 150, 0))
            line.putalpha(ImageChops.lighter(ring, ring.filter(ImageFilter.GaussianBlur(6))))
            line.crop((round((l - .02) * n), round((t - .02) * n), round((r + .02) * n), round((b + .02) * n))).save(OUT / f"v2/hall-{name}.webp", quality=88)

def life():
    """Flames, flags, hens and a dog; flames are light, so the night leaves them be."""
    im = Image.open(SRC / "v2/life-sheet.png").convert("RGBA")
    c = im.width // 4
    for r, what in enumerate(("flame", "flag", "hen", "dog")):
        for n in range(4):
            cell = im.crop((n * c, r * c, (n + 1) * c, (r + 1) * c))
            box = cell.getchannel("A").point(lambda v: 255 if v > 120 else 0).getbbox()
            moved = Image.new("RGBA", cell.size)
            x = -box[0] + c // 8 if what == "flag" else (c - box[0] - box[2]) // 2
            moved.paste(cell, (x, int(c * 0.94) - box[3]))
            cell = moved.resize((200, 200), Image.LANCZOS)
            for side, pic in (("", cell), ("r", cell.transpose(Image.FLIP_LEFT_RIGHT))):
                if what == "flame":
                    for time in ("day", "night"): save(pic, f"v2/{time}/flame-{side}{n}", 90)
                else:
                    save(day(pic, 0.95), f"v2/day/{what}-{side}{n}", 90); save(night(pic, 0.86), f"v2/night/{what}-{side}{n}", 90)

def folk2():
    im = Image.open(SRC / "v2/folk-town.png").convert("RGBA")
    c = im.width // 4
    for r, what in enumerate(("cook", "haggle", "monk", "lady")):
        for n in range(4):
            cell = im.crop((n * c, r * c, (n + 1) * c, (r + 1) * c))
            box = cell.getchannel("A").point(lambda v: 255 if v > 200 else 0).getbbox()
            moved = Image.new("RGBA", cell.size)
            moved.paste(cell, (c // 2 - (box[0] + box[2]) // 2, int(c * 0.94) - box[3]))
            cell = ground_shadow(moved).resize((256, 256), Image.LANCZOS)
            for side, pic in (("", cell), ("r", cell.transpose(Image.FLIP_LEFT_RIGHT))):
                save(day(pic, 0.95), f"v2/day/{what}-{side}{n}", 90); save(night(pic, 0.86), f"v2/night/{what}-{side}{n}", 90)

def smoke():
    """Three soft puffs, drawn here."""
    n = 160
    y, x = np.mgrid[0:n, 0:n] / (n - 1) * 2 - 1
    for look in range(3):
        rng = np.random.default_rng(40 + look)
        a = np.zeros((n, n))
        for _ in range(9):
            cx, cy, r = rng.uniform(-.38, .38), rng.uniform(-.38, .38), rng.uniform(.22, .42)
            a = np.maximum(a, np.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / r ** 2) * 1.6) * rng.uniform(.6, 1))
        a = ndimage.gaussian_filter(a * np.clip(1.1 - np.hypot(x, y), 0, 1), 3)
        for time, colour, k in (("day", (176, 172, 168), 150), ("night", (92, 98, 116), 130)):
            save(Image.fromarray(np.dstack([np.full((n, n), c) for c in colour] + [a * k]).astype("uint8")), f"v2/{time}/smoke-{look}", 85)

FOUR = ("walk", "work", "call", "sleep")
BIG, SMALL = [("", 1400), ("-small", 560)], [("", 560)]
JOBS = {
    "terrain-1": (terrain, "terrain-1", False), "terrain-2": (terrain, "terrain-2", False), "terrain-3": (terrain, "terrain-3", True),
    **{f"plot-{n}": (plot, n, BIG) for n in ("camp-1", "hamlet-1", "village-1", "town-1", "city-1")},
    "plot-tavern-1": (plot, "tavern-1", [("", 800)]),
    **{f"{c}-sheet": (sheet, f"{c}-sheet", [f"{c}-{a}" for a in FOUR], False, 320, 0.72 if c == "bear" else 1.0) for c in ("dragon", "bear", "tiger", "fox")},
    "folk-day": (sheet, "folk-day", ["farm", "hammer", "chop", "trade"], True, 256),
    "folk-night": (sheet, "folk-night", ["drunk", "sing", "dance", "bard"], True, 256),
    "folk-revel": (sheet, "folk-revel", ["couple", "jig", "maid", "sit"], True, 256),
    "folk-walk": (sheet, "folk-walk", ["water", "traveller", "smith", "guard"], True, 256),
    "wild-sheet": (sheet, "wild-sheet", ["crow", "cart", "pilgrim", "watchman"], False, 256),
    "props": (props, "props-sheet"), "clouds": (clouds, "cloud-banks"), "sea": (sea, "cloud-sea"), "light": (light,), "foam": (foam,),
    **{f"v2-{n}": (plot2, n) for n in ("camp-2", "hamlet-2", "village-2", "town-2", "city-2")},
    "v2-life": (life,), "v2-folk": (folk2,), "v2-smoke": (smoke,),
}

if __name__ == "__main__":
    want = sys.argv[1:]
    todo = [j for n, j in JOBS.items() if not want or any(w in n for w in want)]
    with ProcessPoolExecutor(max_workers=6) as pool:
        for f in [pool.submit(j[0], *j[1:]) for j in todo]: f.result()
    print(len(todo), "jobs done")
