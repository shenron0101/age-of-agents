#!/usr/bin/env python3
"""Builds everything the mod loads (mods/age-of-agents/art/) from art-src/.
   art.py            the detailed set (art/v2)
   art.py city-2 ... only its jobs whose name contains one of the words
   art.py --original also the first set (art/day, art/night), which is meant to stay as it is"""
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
SNOW = False  # baking the winter pictures: art-src/v2/winter -> art/v2/winter-day and winter-night
load = lambda name: aligned(name, SRC / f"{name}.png").convert("RGBA") if SNOW else Image.open(SRC / f"{name}.png").convert("RGBA")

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
    who = what.rsplit("-", 1)[0]
    beast = who.startswith(("dragon", "bear", "tiger", "fox"))
    if beast or who in FOLK:
        plain, im = im, modelled(im, time, who, beast)
        if time == "night":  # lit by a fire on the left or right; the mod fades it in near flames
            for side in ("l", "r"): write(firelit(plain, side).resize((160, 160), Image.LANCZOS), f"v2/night/fire-{side}/{what}", 88)
    write(im, f"v2/{time}/{what}", q)
    if im.width <= 420 and not SNOW and time == "day" and who not in FOLK and not what.startswith(("flame", "flag", "lantern", "scaffold", "signpost", "ship", "beacon", "crane")): edge(im, what, 9 if im.width < 300 else 11, 160)
    if im.width <= 420:
        for step, px in (("s", 112), ("t", 56)): write(im.resize((px, px), Image.LANCZOS), f"v2/{time}/{step}/{what}", 92)

# ---- people and creatures standing in the light ----

FOLK = {"water", "traveller", "smith", "guard", "watchman", "farm", "hammer", "chop", "trade", "drunk", "sing", "dance", "bard", "couple", "jig", "maid", "sit", "cook", "haggle", "monk", "lady",
        "pilgrim", "teller", "youth", "beam", "friends", "dog", "boy-go", "girl-go", *(f"{k}-{a}" for k in ("water", "traveller", "smith", "guard", "lady", "monk") for a in ("go", "talk"))}

def rounded(im):
    """Which way each point of a flat figure faces, taken from its silhouette and paint."""
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    g, al, k = ndimage.gaussian_filter, a[..., 3], im.width / 256
    luma = (a[..., :3] @ np.array([0.3, 0.59, 0.11], np.float32)) * al
    form = g(al, 7 * k) * 1.0 + g(al, 3 * k) * 0.5 + (g(luma, 1.2 * k) - g(luma, 6 * k)) * 0.9
    dy, dx = np.gradient(form)
    n = np.dstack([-dx, -dy]) * 16 * k
    return a, n / np.maximum(1, np.linalg.norm(n, axis=2, keepdims=True)), al

def modelled(im, time, who, beast):
    """Sun (upper left) or moon (upper right) along the edges, dark towards the
    ground, and for people the shadow they cast."""
    a, n, al = rounded(im)
    sun = np.array((-0.75, -0.66) if time == "day" else (0.7, -0.71), np.float32)
    turned = n @ sun
    tone = np.array((1.0, 0.84, 0.58) if time == "day" else (0.42, 0.60, 1.0), np.float32)
    rgb = a[..., :3] * (1 + 0.30 * np.clip(turned, -1, 1))[..., None]
    rgb = rgb + tone * ((np.clip(turned, 0, 1) ** 2.2) * (0.20 if time == "day" else 0.17))[..., None] * (0.35 + a[..., :3])
    size = im.width; ys = np.where((al > 0.5).any(1))[0]
    y = np.linspace(0, 1, size)[:, None]; top, low = ys[0] / size, ys[-1] / size
    rgb *= (1 - (0.18 if beast else 0.34) * smooth((y - top) / max(low - top, 0.01), 0.55, 1.0))[..., None]
    if time == "night" and not beast: rgb = rgb * 1.28 + 0.012  # still readable in the dark
    lit = np.clip(np.dstack([rgb, al]), 0, 1)
    if beast: return Image.fromarray((lit * 255).astype("uint8"))
    ground = 0.94 * size
    feet = np.where((al[int(low * size - size * 0.10):int(low * size) + 1] > 0.5).any(0))[0]
    cx, rx = (feet[0] + feet[-1]) / 2, max(size * 0.07, (feet[-1] - feet[0]) / 2 + size * 0.025)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    under = 0.50 * np.exp(-(((xx - cx) / rx) ** 2 + ((yy - ground + size * 0.018) / min(rx * 0.27, size * 0.034)) ** 2) ** 1.4)
    # The figure laid down on the ground, away from the light.
    lean, flat = (1.05 if time == "day" else -0.9), 0.30
    up = (ground - yy) / flat
    laid = ndimage.map_coordinates(al, [ground - up, xx - up * flat * lean], order=1, cval=0) * (yy <= ground)
    laid = ndimage.gaussian_filter(laid, size / 110) * np.clip(1 - up / (size * 0.95), 0, 1) * (0.40 if time == "day" else 0.30)
    dark = np.maximum(under, laid)
    out = al + dark * (1 - al)
    rgb = (lit[..., :3] * al[..., None] + np.array([0.03, 0.03, 0.05]) * (dark * (1 - al))[..., None]) / np.maximum(out, 1e-3)[..., None]
    return Image.fromarray((np.clip(np.dstack([rgb, out]), 0, 1) * 255).astype("uint8"))

def firelit(im, side):
    """The same figure beside a fire: warm from one side and a little from below."""
    a, n, al = rounded(im)
    facing = np.clip(n @ np.array((-0.93 if side == "l" else 0.93, 0.36), np.float32), -1, 1)
    base = a[..., :3].mean(2, keepdims=True) * 0.45 + a[..., :3] * 0.55
    glow = np.array([1.0, 0.55, 0.21], np.float32)
    rgb = a[..., :3] * 0.75 + (base * 1.7 + 0.03) * glow * np.clip(0.50 + 0.95 * facing, 0.10, 1.5)[..., None] + glow * (np.clip(facing, 0, 1) ** 2.5 * 0.26)[..., None]
    return Image.fromarray((np.clip(np.dstack([rgb, al]), 0, 1) * 255).astype("uint8"))

def bare(cell, share=0.72):
    """Without the pale smear painted as a shadow; ours is added later."""
    a = np.asarray(cell.convert("RGBA")).astype(float).copy()
    al, rgb, h = a[..., 3], a[..., :3], a.shape[0]
    rows = np.where((al > 200).any(1))[0]
    low = np.arange(h)[:, None] > rows[0] + (rows[-1] - rows[0]) * share
    pale = low & (al > 0) & (rgb.mean(2) > 78) & (np.ptp(rgb, axis=2) < 48)
    al[ndimage.binary_dilation(pale, iterations=2) & low & (rgb.mean(2) > 60)] = 0
    sole = np.arange(h)[:, None] > rows[-1] - (rows[-1] - rows[0]) * (0.25 if share < 0.6 else 0.09)
    al[ndimage.binary_dilation(sole & (al > 0) & (rgb.mean(2) > (105 if share < 0.6 else 125)), iterations=2) & sole] = 0
    al[(al < 200) & low] = 0
    lab, _ = ndimage.label(al > 100)
    count = np.bincount(lab.ravel()); keep = count >= 0.004 * h * h; keep[0] = True
    al[~keep[lab]] = 0
    a[..., 3] = al
    return Image.fromarray(a.astype("uint8"))

def stand(cell, scale, px=256, whole=False):
    """On the common ground line, centred on the feet, so a raised arm moves nobody."""
    al = np.asarray(cell.getchannel("A")) > 200
    ys = np.where(al.any(1))[0]; high = ys[-1] - ys[0]
    feet = np.where(al[ys[0] if whole else ys[-1] - int(high * 0.16):].any(0))[0]
    cx, k = (feet[0] + feet[-1]) / 2, 1 / scale
    return cell.transform((px, px), Image.AFFINE, (k, 0, cx - px / 2 * k, 0, k, ys[-1] - px * 0.94 * k), Image.BICUBIC) if scale > 0.7 else \
        cell.resize((round(cell.width * scale), round(cell.height * scale)), Image.LANCZOS).transform((px, px), Image.AFFINE, (1, 0, cx * scale - px / 2, 0, 1, ys[-1] * scale - px * 0.94), Image.NEAREST)

def out(pic, name, n):
    for side, im in (("", pic), ("r", pic.transpose(Image.FLIP_LEFT_RIGHT))):
        sprite(day(im, 0.95), f"v2/day/{name}-{side}{n}"); sprite(night(im, 0.86), f"v2/night/{name}-{side}{n}")

def poses(sheet_name, rows):
    """A sheet of conversation poses. rows: (row, name, height in the 256 px picture)."""
    im = Image.open(SRC / "v2" / f"{sheet_name}.png").convert("RGBA")
    c = im.width // 4
    for r, name, tall in rows:
        cells = [bare(im.crop((n * c, r * c, (n + 1) * c, (r + 1) * c)), 0.5 if name == "beam" else 0.72) for n in range(4)]
        first = np.where((np.asarray(cells[0].getchannel("A")) > 200).any(1))[0]
        for n, cell in enumerate(cells): out(stand(cell, tall / (first[-1] - first[0]), whole=name in ("beam", "friends")), name, n)

def footage(clip, size=640):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(SRC / "v2" / f"{clip}.mp4"), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, size, size, 3)

def keyed(c, green_clothes=False):
    """A figure off its green screen."""
    green = c[..., 1] - np.maximum(c[..., 0], c[..., 2])
    al = 1 - smooth(green, 58, 128)
    gaps, _ = ndimage.label(al < 0.5); area = np.bincount(gaps.ravel())
    specks = (gaps > 0) & (area[gaps] < 45)  # laces and buckles that took on the backdrop
    rim = ndimage.binary_dilation(al < 0.98, iterations=2)
    # The backdrop shines onto the rim: take the colour from just inside it.
    inner = ndimage.binary_erosion(al > 0.97, iterations=2)
    near = ndimage.distance_transform_edt(~inner, return_distances=False, return_indices=True)
    c[~inner] = c[near[0], near[1]][~inner]
    al = np.where(specks, 1, al)
    limit = np.maximum(c[..., 0], c[..., 2]) + (22 if green_clothes else 4)
    c[..., 1] = np.where(rim | (not green_clothes), np.minimum(c[..., 1], limit), c[..., 1])
    lab, _ = ndimage.label(al > 0.5); count = np.bincount(lab.ravel()); count[0] = 0
    al = al * ndimage.binary_dilation(count[lab] > 60, iterations=2)
    return Image.fromarray(np.dstack([c, al * 255]).clip(0, 255).astype("uint8"))

def embers(im):
    """Fire stays orange when it is lifted into daylight, instead of turning lime."""
    a = np.asarray(im).astype(np.float32).copy(); red, g, b = a[..., 0], a[..., 1], a[..., 2]
    hot = smooth(red - b, 90, 150) * smooth(red, 150, 200)
    a[..., 1] = g * (1 - hot) + np.minimum(g, red * 0.40 + b * 0.55) * hot
    return Image.fromarray(a.clip(0, 255).astype("uint8"))

def feats(clip, who):
    """What creatures do when their work is done. who: (name, flies, frames), one per quarter."""
    film = footage(clip); h = film.shape[1] // 2
    for q, (name, flies, frames) in enumerate(who):
        cells = [keyed(film[f, q // 2 * h:(q // 2 + 1) * h, q % 2 * h:(q % 2 + 1) * h].astype(np.float32).copy()) for f in frames]
        solid = [np.asarray(c.getchannel("A")) > 128 for c in cells]
        low = max(np.where(a.any(1))[0][-1] for a in solid)
        x = np.mean([np.average(np.arange(h), weights=a.sum(0)) for a in solid]); y = np.mean([np.average(np.arange(h), weights=a.sum(1)) for a in solid])
        dx, dy = (x - h / 2, y - h / 2) if flies else (x - h / 2, low - 0.94 * h)
        for n, c in enumerate(cells):
            c = c.transform((h, h), Image.AFFINE, (1, 0, round(dx), 0, 1, round(dy)), Image.NEAREST)
            out(embers(c) if name.endswith("fire") else c, name, n)
            if not flies or name.endswith("fire"): continue
            shade = Image.new("RGBA", (h, h), (6, 7, 12, 0)); shade.putalpha(c.getchannel("A").filter(ImageFilter.GaussianBlur(5)))
            shade = shade.resize((160, 160), Image.LANCZOS)
            write(shade, f"v2/shade/{name}-{n}", 80); write(shade.transpose(Image.FLIP_LEFT_RIGHT), f"v2/shade/{name}-r{n}", 80)

def strides(clip, who, frames):
    """Walk cycles out of a video on green: four people, one per quarter. Herdr
    plays frames there and back, so one half stride makes a whole walk."""
    size = 640
    film = footage(clip, size)
    h = size // 2
    for q, (name, scale) in enumerate(who):
        for n, f in enumerate(frames[q]):
            c = film[f, q // 2 * h:(q // 2 + 1) * h, q % 2 * h:(q % 2 + 1) * h].astype(np.float32).copy()
            cell = keyed(c, name.startswith("boy"))
            # One fixed crop for the whole clip keeps the bobbing of the body.
            k = 1 / scale
            pic = cell.transform((256, 256), Image.AFFINE, (k, 0, 160 - 128 * k, 0, k, 284.5 - 240.6 * k), Image.BICUBIC)
            out(pic, name, n)

def edge(im, name, thick, px=None):
    """The line drawn around whatever the mouse points at."""
    pad = im.getchannel("A").point(lambda v: 255 if v > 150 else 0)
    ring = ImageChops.subtract(pad.filter(ImageFilter.MaxFilter(thick)), pad)
    line = Image.new("RGBA", im.size, (255, 232, 168, 0))
    line.putalpha(ImageChops.lighter(ring, ring.filter(ImageFilter.GaussianBlur(thick * 0.6))))
    write(line.resize((px, px), Image.LANCZOS) if px else line, f"v2/edge/{name}", 88)

def write(im, name, q=88):
    if SNOW:
        if not name.startswith(("v2/day/", "v2/night/")): return  # outlines are shared with the other season
        name = name.replace("v2/", "v2/winter-", 1)
    p = OUT / f"{name}.webp"
    p.parent.mkdir(parents=True, exist_ok=True)
    im.save(p, quality=q, method=4)

# ---- light: the paintings are dusk; day lifts them, night sinks them into blue ----

def day(im, k=1.0):
    if SNOW: k *= 0.70  # snow is bright enough as it is
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    rgb = a[..., :3] ** 0.76 * 1.2 * k * np.array([1.02, 1.0, 0.95], np.float32)
    grey = rgb.mean(2, keepdims=True)
    rgb = grey + (rgb - grey) * 1.08
    return Image.fromarray((np.clip(np.dstack([rgb, a[..., 3:]]), 0, 1) * 255).astype("uint8"))

def night(im, k=0.5, lights=True):
    if SNOW: k *= 0.66
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    rgb = a[..., :3]
    grey = rgb.mean(2, keepdims=True)
    blue = (grey + (rgb - grey) * 0.6) * k * np.array((0.84, 0.94, 1.14) if SNOW else (0.72, 0.9, 1.32), np.float32)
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
            cell = (bare(cell, 0.9 if action == "couple" else 0.72) if SECOND and action in FOLK else ground_shadow(cell)).resize((px, px), Image.LANCZOS)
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

# The same clouds, darker the further out they lie, from the pictures already made.
def deep():
    for time in ("day", "night"):
        def made(name): return np.asarray(Image.open(ROOT / f"mods/age-of-agents/art/v2/{time}/{name}.webp").convert("RGBA")).astype(float)
        def keep(a, name, q, size=None):
            im = Image.fromarray(np.clip(a, 0, 255).astype("uint8"))
            (im.resize(size, Image.LANCZOS) if size else im).save(ROOT / f"mods/age-of-agents/art/v2/{time}/{name}.webp", quality=q, method=6)
        for k in range(4):
            a = made(f"cloud-{k}")
            for tier, light in ((1, 0.74), (2, 0.52), (3, 0.36)): keep(a * [light, light, light, 1], f"cloud-{k}-{tier}", 82, (600, 372))
        keep(made("cloud-sea") * [0.38, 0.38, 0.38, 1], "cloud-deep", 82)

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
    path = SRC / "v2" / f"{name}.png"
    c = np.asarray((aligned(name, path) if SNOW else Image.open(path)).convert("RGB")).astype(np.float32)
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

def aligned(name, path):
    """The winter picture moved onto its summer one: it comes back a touch larger
    or shifted. Where each block went is measured, and one straight fit undoes it."""
    was, now = Image.open(path).convert("RGBA"), Image.open(SRC / "v2/winter" / f"{name}.png").convert("RGBA")
    flat = lambda im: np.asarray(Image.alpha_composite(Image.new("RGBA", im.size, (60, 60, 60, 255)), im).convert("L").resize((1024, round(1024 * im.height / im.width)), Image.LANCZOS)).astype(float)
    lines = lambda a: np.hypot(ndimage.sobel(a, 0), ndimage.sobel(a, 1))
    size, n, win = now.size, 128, np.outer(np.hanning(128), np.hanning(128))
    a, whole = lines(flat(was)), np.eye(3)
    for _ in range(3):
        k = size[0] / 1024
        b = lines(flat(now.transform(size, Image.AFFINE, tuple((np.diag([k, k, 1]) @ whole @ np.diag([1 / k, 1 / k, 1]))[:2].ravel()), Image.BICUBIC)))
        spots, went = [], []
        for y in range(0, a.shape[0] - n + 1, 64):
            for x in range(0, 1024 - n + 1, 64):
                p, q = a[y:y + n, x:x + n], b[y:y + n, x:x + n]
                if p.std() < 12 or q.std() < 12: continue
                f = np.conj(np.fft.fft2((p - p.mean()) * win)) * np.fft.fft2((q - q.mean()) * win)
                c = ndimage.gaussian_filter(np.fft.ifft2(f / (np.abs(f) + 1e-3)).real, 1, mode="wrap")
                i, j = np.unravel_index(c.argmax(), c.shape); i, j = (i + 64) % n - 64, (j + 64) % n - 64
                if np.hypot(i, j) < 24 and c.max() > 5 * c.std(): spots.append((x + 64, y + 64, 1)); went.append((j, i))
        spots, went = np.array(spots, float), np.array(went, float)
        near = np.hypot(*(went - np.median(went, axis=0)).T) < 7
        fit = np.linalg.lstsq(spots[near], went[near], rcond=None)[0].T
        whole = whole @ np.vstack([np.eye(2, 3) + fit, [0, 0, 1]])
    return now.transform(size, Image.AFFINE, tuple((np.diag([k, k, 1]) @ whole @ np.diag([1 / k, 1 / k, 1]))[:2].ravel()), Image.BICUBIC)

def events():
    """Ships, beacons and building cranes; part of the sheet came back on white."""
    c = np.asarray(Image.open(SRC / "v2/events-sheet.png").convert("RGBA")).astype(np.float32).copy()
    pale = smooth(c[..., :3].min(2), 196, 236) * (np.ptp(c[..., :3], axis=2) < 26)
    c[..., 3] *= 1 - pale
    c[..., 3][c[..., 3] < 90] = 0
    im = Image.fromarray(c.astype("uint8")); q = im.width // 4
    for r, name in enumerate(("ship", "shipf", "beacon", "crane")):
        cells = [im.crop((n * q, r * q, (n + 1) * q, (r + 1) * q)) for n in range(4)]
        for n, cell in enumerate(cells):
            a = np.asarray(cell.getchannel("A")); lab, _ = ndimage.label(a > 100); count = np.bincount(lab.ravel()); count[0] = 0
            keep = ndimage.binary_dilation(count[lab] > (260 if name != "crane" else 120), iterations=3)
            cell.putalpha(Image.fromarray((a * keep).astype("uint8")))
            solid = np.where(np.asarray(cell.getchannel("A")).max(1) > 150)[0]
            feet = np.where(np.asarray(cell.getchannel("A"))[solid[-1] - 40:solid[-1]].max(0) > 150)[0]
            moved = cell.transform((q, q), Image.AFFINE, (1, 0, (feet[0] + feet[-1]) // 2 - q // 2 if name != "crane" else 0, 0, 1, int(solid[-1] - q * 0.94)), Image.NEAREST).resize((256, 256), Image.LANCZOS)
            if name == "beacon": moved = embers(moved)
            for side, pic in (("", moved), ("r", moved.transpose(Image.FLIP_LEFT_RIGHT))):
                sprite(day(pic, 0.95), f"v2/day/{name}-{side}{n}"); sprite(night(pic, 0.86), f"v2/night/{name}-{side}{n}")

def sky():
    """Weather, sparks and rings, all drawn here."""
    def dots(n, count, size, seed, streak=0):
        rng, a = np.random.default_rng(seed), np.zeros((n, n), np.float32)
        y, x = np.mgrid[0:n, 0:n].astype(np.float32)
        for _ in range(count):
            cx, cy, r, k = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(*size), rng.uniform(0.45, 1)
            dx, dy = (x - cx + n / 2) % n - n / 2, (y - cy + n / 2) % n - n / 2  # the picture repeats without a seam
            d = ((dx + dy * 0.12) / r) ** 2 + (dy / (r * streak)) ** 2 if streak else (dx ** 2 + dy ** 2) / r ** 2
            a = np.maximum(a, np.exp(-d * 1.6) * k)
        return a
    paint = lambda a, rgb, k: Image.fromarray(np.dstack([np.full(a.shape, c) for c in rgb] + [np.clip(a * k, 0, 255)]).astype("uint8"))
    write(paint(dots(512, 60, (2.2, 4.6), 1), (255, 255, 255), 235), "v2/sky/snow-0", 80)
    write(paint(dots(512, 130, (1.3, 2.4), 2), (240, 246, 255), 190), "v2/sky/snow-1", 80)
    for n in range(4): write(paint(dots(512, 90, (0.7, 1.1), 10 + n, 26), (190, 208, 230), 120), f"v2/sky/rain-{n}", 80)
    # Drifting mist
    rng = np.random.default_rng(5); mist = sum(ndimage.zoom(rng.random((k // 2 + 1, k + 1)), (256 / (k // 2 + 1), 512 / (k + 1)), order=3) * w for k, w in ((4, .5), (8, .3), (16, .2)))
    y, x = np.mgrid[-1:1:256j, -1:1:512j]
    write(paint(np.clip((mist - 0.30) * 2.4, 0, 1) * smooth(1 - np.hypot(x, y), 0, 0.55), (206, 214, 226), 175).resize((1024, 512), Image.BICUBIC), "v2/sky/mist", 80)
    # Fireworks: every spark a streak with a bright head, falling a little
    n = 320
    for look, (tone, tip) in enumerate((((255, 176, 60), (255, 244, 200)), ((255, 70, 48), (255, 214, 170)), ((90, 160, 255), (225, 240, 255)))):
        rng, trail, head = np.random.default_rng(30 + look), Image.new("L", (n * 2, n * 2)), Image.new("L", (n * 2, n * 2))
        for ring, count in ((1.0, 34), (0.62, 22)):
            for i in range(count):
                t, far = i / count * 2 * np.pi + rng.uniform(-.08, .08), ring * rng.uniform(0.82, 1.0) * n * 0.86
                pts = [(n + np.cos(t) * far * f, n + np.sin(t) * far * f + (f ** 2) * n * 0.10) for f in np.linspace(0.45, 1, 9)]
                for k in range(8): ImageDraw.Draw(trail).line((pts[k], pts[k + 1]), fill=int(40 + 24 * k), width=3)
                ex, ey = pts[-1]; ImageDraw.Draw(head).ellipse((ex - 5, ey - 5, ex + 5, ey + 5), fill=255)
        t, h = (np.asarray(p.filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255 for p in (trail, head))
        halo = np.asarray(trail.filter(ImageFilter.GaussianBlur(14))).astype(np.float32) / 255 * 1.3 + np.asarray(head.filter(ImageFilter.GaussianBlur(9))).astype(np.float32) / 255 * 1.5
        a = np.clip(t + h + halo * 0.6, 0, 1); w = np.clip(h + t * 0.35, 0, 1)[..., None]
        rgb = np.array(tone) * (1 - w) + np.array(tip) * w
        write(Image.fromarray(np.dstack([rgb, a * 255]).clip(0, 255).astype("uint8")).resize((n, n), Image.LANCZOS), f"v2/sky/burst-{look}", 90)
    # A roar rolling out over the ground, a glint of water, and evening light
    y, x = np.mgrid[-1:1:320j, -1:1:320j]; d = np.hypot(x, y)
    write(paint(np.exp(-((d - 0.80) / 0.055) ** 2) + 0.35 * np.exp(-((d - 0.62) / 0.12) ** 2), (255, 236, 196), 200).resize((n, round(n * 0.55)), Image.LANCZOS), "v2/sky/ring", 85)  # lying on the ground
    y, x = np.mgrid[-1:1:48j, -1:1:48j]
    write(paint(np.exp(-np.abs(x) * 9 - np.abs(y) * 22) + np.exp(-np.abs(x) * 30 - np.abs(y) * 14) * 0.7 + np.exp(-(x * x + y * y) * 60), (236, 248, 255), 255), "v2/sky/glint", 90)
    y, x = np.mgrid[0:1:256j, 0:1:256j]
    sun = np.exp(-np.hypot(x - 0.05, y - 0.0) * 1.35); edge_ = smooth(np.hypot((x - .5) * 1.15, (y - .5) * 1.15), 0.38, 0.8)
    a = np.clip(sun * 0.46 + edge_ * 0.42, 0, 0.8); k = (edge_ * 0.42 / np.maximum(a, 1e-3)).clip(0, 1)[..., None]
    write(Image.fromarray(np.dstack([np.array([255, 164, 72]) * (1 - k) + np.array([18, 10, 8]) * k, a * 255]).clip(0, 255).astype("uint8")), "v2/sky/golden", 90)

def ragged(im):
    """The rim of the ground melts into the land; roofs and towers stay crisp."""
    alpha = np.asarray(im.getchannel("A")).astype(float)
    soft = ndimage.gaussian_filter(ndimage.minimum_filter(alpha, 61), 26)
    w = smooth(np.linspace(0, 1, im.height)[:, None], 0.36, 0.54)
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
        if time == "day" and not SNOW:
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
            cell = bare(moved, 0.9 if what == "haggle" else 0.72).resize((256, 256), Image.LANCZOS)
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
    "v2-pose-talk": (poses, "folk-talk", [(0, "water-talk", 200), (1, "traveller-talk", 200), (2, "smith-talk", 202), (3, "guard-talk", 230)]),
    "v2-pose-tale": (poses, "folk-tale", [(0, "lady-talk", 198), (1, "monk-talk", 202), (2, "teller", 156), (3, "youth", 122)]),
    "v2-pose-life": (poses, "folk-life", [(2, "beam", 208), (3, "friends", 200)]),
    "v2-flight": (feats, "flight", [("dragon-fly", True, [36, 42, 47, 52, 57, 62]), ("dragon-up", True, [36, 42, 48, 54, 60, 66]), ("dragon-fire", True, [48, 53, 58, 62, 66, 72]), ("dragon-roar", False, [12, 18, 22, 26, 32, 38])]),
    "v2-feats": (feats, "feats", [("bear-roar", False, [66, 57, 52, 48, 44, 38]), ("tiger-run", False, [0, 2, 4, 6, 8, 10]), ("fox-run", False, [0, 2, 3, 4, 6, 8]), ("tiger-roar", False, [70, 75, 79, 83, 88, 94])]),
    "v2-events": (events,), "v2-sky": (sky,), "v2-deep": (deep,),
    "v2-walk-a": (strides, "walk-a", [("water-go", 0.866), ("traveller-go", 0.866), ("smith-go", 0.88), ("guard-go", 0.985)], [[26, 29, 31, 34, 36, 39]] * 4),
    "v2-walk-b": (strides, "walk-b", [("lady-go", 0.866), ("monk-go", 0.866), ("boy-go", 0.72), ("girl-go", 0.70)], [[16, 21, 26, 31, 36, 41]] * 2 + [[20, 22, 24, 26, 28, 30]] * 2),
}

def again(job, *args):
    global SECOND
    SECOND = True
    try: job(*args)
    finally: SECOND = False

JOBS |= {f"v2-again-{n}": (again, *j) for n, j in list(JOBS.items()) if n.startswith(("terrain", "plot-tavern", "folk", "wild", "props", "cloud", "sea")) or n.endswith("-sheet")}

def winter(job, *args):
    global SECOND, SNOW
    SNOW = True; SECOND = job in (terrain, plot)
    try: job(*args)
    finally: SNOW = SECOND = False

JOBS |= {f"v2-winter-{n.removeprefix('v2-')}": (winter, *j) for n, j in list(JOBS.items()) if n.startswith(("terrain", "plot-tavern")) or (n.startswith("v2-") and j[0] is plot2)}

if __name__ == "__main__":
    want = [a for a in sys.argv[1:] if a != "--original"]
    todo = [j for n, j in JOBS.items() if (n.startswith("v2-") or "--original" in sys.argv) and (not want or any(w in n for w in want))]
    with ProcessPoolExecutor(max_workers=max(2, min(12, (os.cpu_count() or 4) // 2))) as pool:
        for f in [pool.submit(j[0], *j[1:]) for j in todo]: f.result()
    print(len(todo), "jobs done")
