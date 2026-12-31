#!/usr/bin/env python3
"""Builds everything the mod loads (mods/age-of-agents/art/) from art-src/.
   art.py            everything, on all cores
   art.py tiger ...  only jobs whose name contains one of the words"""
import json, os, subprocess, sys, zlib
from concurrent.futures import ProcessPoolExecutor
for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS"): os.environ.setdefault(k, "1")  # one core per job; the jobs run side by side
from pathlib import Path
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "art-src", ROOT / "mods/age-of-agents/art"
smooth = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
load = lambda name: Image.open(SRC / f"{name}.png").convert("RGBA")

SECOND = False  # baking an original job again for the second set: graded, into v2/

def save(im, name, q=88):
    if SECOND:
        if not name.startswith(("day/", "night/")): return  # outlines and glows are shared
        return sprite(im, name, q)
    write(im, name, q)

def sprite(im, name, q=90, graded=True):
    """Graded, and for small pictures two smaller sizes: shrinking a big one on
    screen in a single step looks grainy."""
    time, what = name.removeprefix("v2/").split("/")
    if time == "night" and what.startswith(("dragon", "tiger", "fox")):  # agents must be findable in the dark
        a = np.asarray(im).astype(np.float32); a[..., :3] = np.clip(a[..., :3] * 1.5 + 5, 0, 255); im = Image.fromarray(a.astype("uint8"))
    if graded: im = grade(im, time)
    write(im, f"v2/{time}/{what}", q)
    if im.width <= 420 and time == "day" and not what.startswith(("flame", "flag", "lantern", "scaffold", "signpost")): edge(im, what, 9 if im.width < 300 else 11, 160)
    if im.width <= 420:
        for step, px in (("s", 112), ("t", 56)): write(im.resize((px, px), Image.LANCZOS), f"v2/{time}/{step}/{what}", 92)

def edge(im, name, thick, px=None):
    """The line drawn around whatever the mouse points at."""
    pad = im.getchannel("A").point(lambda v: 255 if v > 150 else 0)
    ring = ImageChops.subtract(pad.filter(ImageFilter.MaxFilter(thick)), pad)
    line = Image.new("RGBA", im.size, (255, 232, 168, 0))
    line.putalpha(ImageChops.lighter(ring, ring.filter(ImageFilter.GaussianBlur(thick * 0.6))))
    write(line.resize((px, px), Image.LANCZOS) if px else line, f"v2/edge/{name}", 88)

def write(im, name, q=88):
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

# ---- the finish of the second set: relief, firelight, sheen, bloom, grade ----
# Herdr draws flat pictures and has no shaders, so what a renderer would do on
# the fly is worked out here once: normals and roughness are guessed from the paint.

def grade(im, time):
    """One look over land, towns and creatures: split tones and a soft S-curve."""
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    rgb = graded(a[..., :3], time)
    return Image.fromarray((np.clip(np.dstack([rgb, a[..., 3:]]), 0, 1) * 255).astype("uint8"))

def graded(rgb, time):
    luma = (rgb @ np.array([0.3, 0.59, 0.11], np.float32))[..., None]
    low, high = (((-0.012, 0.0, 0.020), (0.012, 0.002, -0.010)) if time == "day" else ((-0.010, -0.002, 0.026), (0.030, 0.008, -0.020)))
    rgb = rgb + np.array(low, np.float32) * (1 - luma) ** 2 + np.array(high, np.float32) * luma ** 0.7
    curve = np.clip(rgb, 0, 1)
    rgb = rgb * 0.7 + curve * curve * (3 - 2 * curve) * 0.3
    grey = rgb.mean(2, keepdims=True)
    return (grey + (rgb - grey) * (0.96 if time == "day" else 1.06)) * (0.90 if time == "day" else 1.0)

def surface(rgb):
    """Normals from the paint's light and dark at two scales; crevices; sheen."""
    luma = rgb @ np.array([0.3, 0.59, 0.11], np.float32)
    g = ndimage.gaussian_filter
    height = 1.0 * (g(luma, 1.0) - g(luma, 6)) + 2.2 * (g(luma, 5) - g(luma, 24))
    dy, dx = np.gradient(height)
    n = np.dstack([-dx * 9, -dy * 9, np.ones_like(luma)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    hollow = np.clip((g(luma, 9) - luma) * 2.2, 0, 0.35)
    cool = smooth(rgb[..., 2] - rgb[..., 0], -0.04, 0.10)  # slate and water; not cloth, thatch or earth
    return n, hollow, cool

def finish(im, time, fires):
    """The lit painting, and its bloom as a separate picture to flicker over it."""
    src = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    paint, alpha = src[..., :3], src[..., 3]
    n, hollow, cool = surface(paint)
    base = np.asarray((day(im) if time == "day" else night(im, 0.92))).astype(np.float32)[..., :3] / 255
    size = im.width
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size
    sun = np.array((-0.55, -0.5, 0.67) if time == "day" else (0.5, -0.55, 0.67), np.float32)
    lit = base * (1 + (0.85 if time == "day" else 0.7) * (n @ sun - sun[2]))[..., None] * (1 - hollow * 0.8)[..., None]
    warm = np.array([1.0, 0.56, 0.22], np.float32)
    for fx, fy, fs in fires:
        dx, dy = fx - x, (fy - fs * 0.5 - y) * 1.7  # the ground is seen aslant
        far = np.hypot(dx, dy)
        reach = 0.05 + fs * 1.9
        fall = np.exp(-(far / reach) ** 1.5)
        facing = np.clip((n[..., 0] * dx + n[..., 1] * dy) / (far + 1e-3) * 0.9 + n[..., 2] * 0.55, 0, 1.3)
        lit += (paint * 0.8 + 0.03) * warm * (fall * facing * (0.30 if time == "day" else 0.85))[..., None]
    half = sun + np.array([0, 0, 1], np.float32); half /= np.linalg.norm(half)
    shine = np.clip(n @ half, 0, 1) ** 38 * cool
    lit += shine[..., None] * (np.array([0.07, 0.07, 0.06]) if time == "day" else np.array([0.10, 0.14, 0.21])).astype(np.float32)
    out = np.clip(graded(np.clip(lit, 0, 1.4), time), 0, 1)
    done = Image.fromarray((np.dstack([out, alpha]) * 255).astype("uint8"))

    # Whatever burns or is lit from inside spills over its surroundings.
    m = 700
    small = np.asarray(im.resize((m, m), Image.LANCZOS).convert("RGBA")).astype(np.float32) / 255
    r, b = small[..., 0], small[..., 2]
    burns = smooth(r - b, 0.42, 0.62) * smooth(r, 0.72, 0.92) * small[..., 3]
    glow = sum(ndimage.gaussian_filter(burns, s) * w for s, w in ((3, 0.55), (10, 0.9), (30, 1.5)))
    yy, xx = np.mgrid[0:m, 0:m].astype(np.float32) / m
    for fx, fy, fs in fires: glow += (0.26 if time == "day" else 0.38) * np.exp(-(((xx - fx) ** 2 + ((yy - fy + fs * 0.45) * 1.25) ** 2) / (fs * 1.25) ** 2))
    glow = 1 - np.exp(-glow * (0.55 if time == "day" else 1.15))
    core = np.clip(glow * 1.3, 0, 1)[..., None]
    tint = np.array([1.0, 0.47, 0.13]) * (1 - core) + np.array([1.0, 0.76, 0.40]) * core
    bloom = Image.fromarray((np.dstack([tint, np.clip(glow, 0, 0.62)]) * 255).astype("uint8"))
    return done, bloom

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

def plans():
    return json.loads(subprocess.run(["node", str(ROOT / "tools/traces.mjs")], capture_output=True, text=True, check=True).stdout)

def plot2(name, time):
    im, plan = unkey(name), next(p for p in plans().values() if p["img"] == name)
    lit, bloom = finish(ragged(im.copy()).resize((1400, 1400), Image.LANCZOS), time, plan["flames"])
    write(lit, f"v2/{time}/{name}", 90)
    write(lit.resize((560, 560), Image.LANCZOS), f"v2/{time}/{name}-small", 90)
    write(bloom, f"v2/{time}/{name}-glow", 88)
    pieces(name, plan, lit, time)
    if time == "night": return
    small = im.getchannel("A").point(lambda v: 255 if v > 110 else 0).resize((1024, 1024), Image.LANCZOS)
    ring = ImageChops.subtract(small.filter(ImageFilter.MaxFilter(11)), small)
    line = Image.new("RGBA", small.size, (255, 255, 255, 0))
    line.putalpha(ImageChops.lighter(ring, ring.filter(ImageFilter.GaussianBlur(7))))
    write(line, f"v2/{name}-outline")

def pieces(name, plan, im, time):
    """Things people can be behind, cut from the finished picture along towns.js.
    Each is worked out inside its own box, not across the whole picture."""
    n = im.width
    def cut(p, room):
        l, t, r, b = p["box"]
        box = (round((l - room) * n), round((t - room) * n), round((r + room) * n), round((b + room) * n))
        big = Image.new("L", ((box[2] - box[0]) * 2, (box[3] - box[1]) * 2))
        ImageDraw.Draw(big).polygon([((x * n - box[0]) * 2, (y * n - box[1]) * 2) for x, y in p["cut"]], fill=255)
        part = im.crop(box)
        mask = big.resize(part.size, Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.8))
        return part, ImageChops.multiply(part.getchannel("A"), mask)
    for what, p in plan["pieces"].items():
        part, alpha = cut(p, 0)
        part.putalpha(alpha)
        write(part, f"v2/{time}/piece-{name}-{what}", 92)
        if time == "day":
            part, alpha = cut(p, 0.02)
            part.putalpha(alpha)
            edge(part, f"piece-{name}-{what}", 9)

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
                    for time in ("day", "night"): sprite(pic, f"v2/{time}/flame-{side}{n}", graded=False)
                else:
                    sprite(day(pic, 0.95), f"v2/day/{what}-{side}{n}"); sprite(night(pic, 0.86), f"v2/night/{what}-{side}{n}")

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
                sprite(day(pic, 0.95), f"v2/day/{what}-{side}{n}"); sprite(night(pic, 0.86), f"v2/night/{what}-{side}{n}")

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
    **{f"v2-{n}-{t}": (plot2, n, t) for n in ("camp-2", "hamlet-2", "village-2", "town-2", "city-2") for t in ("day", "night")},
    "v2-life": (life,), "v2-folk": (folk2,), "v2-smoke": (smoke,),
}

def again(job, *args):
    global SECOND
    SECOND = True
    try: job(*args)
    finally: SECOND = False

JOBS |= {f"v2-again-{n}": (again, *j) for n, j in list(JOBS.items()) if n.startswith(("terrain", "plot-tavern", "folk", "wild", "props", "cloud", "sea")) or n.endswith("-sheet")}

if __name__ == "__main__":
    want = sys.argv[1:]
    todo = [j for n, j in JOBS.items() if not want or any(w in n for w in want)]
    with ProcessPoolExecutor(max_workers=max(2, min(12, (os.cpu_count() or 4) // 2))) as pool:
        for f in [pool.submit(j[0], *j[1:]) for j in todo]: f.result()
    print(len(todo), "jobs done")
