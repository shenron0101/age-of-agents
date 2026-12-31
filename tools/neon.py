#!/usr/bin/env python3
"""Renders the System panel's neon: python3 tools/neon.py [dial bar tile sign]

Everything is computed here, from distances to each tube's centre line: glass with a lit rim and a
reflection, gas with a white-hot middle, light spilling on the wall behind, clips, caps and wires.
Pictures are transparent, so they sit on any dark theme. Needs numpy, scipy and Pillow."""
import os

for name in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ.setdefault(name, "1")  # the processes below share the work
import multiprocessing
import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

OUT = pathlib.Path(__file__).resolve().parent.parent / "mods/aoa-system/art"
STEP = 2  # one picture per 2%
WORKERS = 8
PART = 0


def mine(frames):
    """The frames this process draws. ONLY=0,50 draws just those, for a quick look."""
    only = os.environ.get("ONLY")
    return [f for f in frames if str(f) in only.split(",")] if only else list(frames)[PART::WORKERS]


GAS = np.array([[0.10, 1.00, 0.38], [0.62, 1.00, 0.16], [1.00, 0.74, 0.10], [1.00, 0.36, 0.08], [1.00, 0.10, 0.17]])
LIGHT = np.array([-0.55, -0.83])  # where the room's light comes from


def gas(u):
    """Colour of the gas at 0..1 along a gauge: green, yellow, red."""
    at = np.clip(u, 0, 1) * (len(GAS) - 1)
    i = np.minimum(at.astype(int), len(GAS) - 2)
    return GAS[i] + (GAS[i + 1] - GAS[i]) * (at - i)[..., None]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def over(base, rgb, a):
    a = np.clip(a, 0, 1)[..., None]
    base[..., :3] = base[..., :3] * (1 - a) + rgb * a
    base[..., 3:] = base[..., 3:] * (1 - a) + a


def add(base, light):
    """Light has no body: it brightens what is there and shows on its own over the dark."""
    base[..., :3] += light
    base[..., 3] = np.maximum(base[..., 3], np.clip(light.max(-1), 0, 1))


def wall(h, w, seed=7):
    """Rough plaster, only ever seen where light falls on it."""
    rng = np.random.default_rng(seed)
    n = sum(k * gaussian_filter(rng.standard_normal((h, w)), s) * s for k, s in [(1.0, 1.2), (0.6, 3), (0.35, 12)])
    return np.clip(1 + 0.085 * n / n.std(), 0.6, 1.4)[..., None]


def soft(a, sigma):
    """A wide blur, done small: past a few pixels nobody can tell, and it is hundreds of times faster."""
    f = max(1, int(sigma / 4))
    if f == 1:
        return gaussian_filter(a, sigma)
    h, w = a.shape
    pic = Image.fromarray(a.astype(np.float32)).resize((max(8, w // f), max(8, h // f)), Image.BOX)
    return np.asarray(Image.fromarray(gaussian_filter(np.asarray(pic), sigma / f, mode="constant")).resize((w, h), Image.BICUBIC), float).clip(0)


def bloom(emit, unit, spread=1.0):
    return sum(k * np.stack([soft(emit[..., c], s * unit * spread) for c in range(3)], -1)
               for k, s in [(0.50, 1.3), (0.55, 3.5), (0.60, 9), (0.55, 20)])


def tube(img, d, n, w, lit, color, plaster, power=1.0, spread=1.0, mask=1.0):
    """d: distance to the centre line, n: unit direction away from it, w: half width, lit: 0..1."""
    t, facing = d / w, (n * LIGHT).sum(-1)
    inside = smooth(1 + 1.1 / w, 1 - 1.1 / w, t) * mask
    rim = np.clip(t, 0, 1) ** 5
    lit3 = np.broadcast_to(np.asarray(lit, float), d.shape)[..., None]
    # The gas: full colour at the edge, nearly white in the middle.
    hot = np.exp(-(t / 0.50) ** 2)[..., None]
    glow = (color * (1 - hot) + (color * 0.25 + 0.80) * hot) * (1 - 0.30 * rim[..., None])
    emit = color * (inside * smooth(1.0, 0.55, t))[..., None] * lit3 * power
    spill = bloom(emit, w, spread)
    # A tube throws a faint shadow on the wall, down and to the right.
    add(img, spill * 0.75 * plaster)
    # Unlit: clouded glass, clear in the middle, with a bright rim on the side facing the room.
    side = np.clip(facing * 0.5 + 0.5, 0, 1)
    glass = np.array([0.15, 0.17, 0.21]) + (rim * (0.16 + 0.34 * side))[..., None] * np.array([0.8, 0.9, 1.0])
    glass = glass + spill * 0.5
    body = glass * (1 - lit3) + glow * lit3
    # Reflections of the room: one sharp streak, one soft on the far side.
    streak = np.exp(-((t * facing - 0.52) / 0.13) ** 2) * inside
    far = np.exp(-((t * facing + 0.62) / 0.16) ** 2) * inside
    body = body + (streak * 0.50 + far * 0.10)[..., None] * (1 - 0.45 * lit3)
    over(img, body, inside * (0.80 + 0.20 * lit3[..., 0]))
    # Glare in front of the glass, as a lens would catch it.
    add(img, spill * 0.16)
    return spill


def drawn(h, w, paint):
    m = Image.new("L", (w * 2, h * 2))
    paint(ImageDraw.Draw(m))
    return np.asarray(m.resize((w, h), Image.LANCZOS), float) / 255


def solid(img, mask, shade, spill, take=0.8):
    """Something opaque in front (a clip, a cap), coloured by the light around it."""
    over(img, np.clip(np.asarray(shade) + spill * take * 0.55, 0, 1), mask)


def shadow(img, mask, dx, dy, blur, strength):
    over(img, np.zeros(3), soft(np.roll(mask, (dy, dx), (0, 1)), blur) * strength)


def vignette(img, reach):
    """Lets the light die away before the picture's edge, so no box shows."""
    h, w = img.shape[:2]
    y, x = np.mgrid[:h, :w].astype(float)
    img *= (smooth(0, 1, np.minimum(x, w - 1 - x) / reach) * smooth(0, 1, np.minimum(y, h - 1 - y) / reach))[..., None]


def save(img, name, size):
    a = np.clip(img[..., 3:], 0, 1)
    rgb = np.where(a > 1e-4, img[..., :3] / np.maximum(a, 1e-4), 0)
    # Roll bright light off gently instead of clipping it.
    rgb = np.where(rgb > 0.8, 0.8 + 0.2 * np.tanh((rgb - 0.8) / 0.35), rgb)
    pre = np.concatenate([np.clip(rgb, 0, 1) * a, a], -1).astype(np.float32)
    small = np.stack([np.asarray(Image.fromarray(pre[..., c]).resize(size, Image.LANCZOS)) for c in range(4)], -1)
    a = np.clip(small[..., 3:], 0, 1)
    out = np.concatenate([np.clip(small[..., :3] / np.maximum(a, 1e-4), 0, 1), a], -1)
    # A little noise keeps soft light from showing rings.
    out[..., 3] += np.random.default_rng(1).uniform(-0.5, 0.5, a.shape[:2]) / 255 * (a[..., 0] > 0.004)
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT / f"{name}.webp", quality=88, alpha_quality=92, method=6)


def dial():
    W, H, C, R, w = 1000, 900, 500, 385, 23
    y, x = np.mgrid[:H, :W].astype(float)
    px, py = x - C, y - C
    r = np.hypot(px, py) + 1e-6
    deg = (np.degrees(np.arctan2(py, px)) - 135) % 360
    on = deg <= 270
    ends = [np.array([C + R * np.cos(np.radians(a)), C + R * np.sin(np.radians(a))]) for a in (135, 405)]
    to = [np.hypot(x - e[0], y - e[1]) for e in ends]
    near = np.argmin(to, 0)
    d = np.where(on, np.abs(r - R), np.minimum(*to))
    sign = np.sign(r - R)
    n = np.stack([px / r * sign, py / r * sign], -1)
    for i, e in enumerate(ends):
        out = np.stack([x - e[0], y - e[1]], -1) / (to[i][..., None] + 1e-6)
        n = np.where((~on & (near == i))[..., None], out, n)
    u = np.where(on, deg / 270, near.astype(float))
    color, plaster = gas(u), wall(H, W)
    polar = lambda a, rad: np.array([C + rad * np.cos(np.radians(a)), C + rad * np.sin(np.radians(a))])
    quad = lambda a, r0, r1, half: [tuple(2 * (polar(a, rr) + s * half * np.array([-np.sin(np.radians(a)), np.cos(np.radians(a))]))) for rr, s in [(r0, -1), (r1, -1), (r1, 1), (r0, 1)]]
    line = lambda pts, wd: drawn(H, W, lambda g: g.line([tuple(2 * np.array(p)) for p in pts], fill=255, width=int(wd * 2), joint="curve"))
    # End caps run on along the tube; a lead drops from each.
    caps, leads = 0, 0
    for a, way in ((135, -1), (405, 1)):
        end, tan = polar(a, R), way * np.array([-np.sin(np.radians(a)), np.cos(np.radians(a))])
        caps = np.maximum(caps, line([end - tan * 14, end + tan * 44], w * 2 + 12))
        p0, p1, p2, p3 = end + tan * 40, end + tan * 96, np.array([C + way * 170, 850]), np.array([C + way * 60, 900])
        s = np.linspace(0, 1, 40)[:, None]
        leads = np.maximum(leads, line((1 - s) ** 3 * p0 + 3 * (1 - s) ** 2 * s * p1 + 3 * (1 - s) * s * s * p2 + s ** 3 * p3, 9))
    clips = drawn(H, W, lambda g: [g.polygon(quad(135 + a, R - w - 13, R + w + 13, 7), fill=255) for a in (34, 101, 169, 236)])
    ticks = np.max([drawn(H, W, lambda g, v=v: g.polygon(quad(135 + v * 2.7, R - 74 - (16 if v % 50 == 0 else 7 if v % 10 == 0 else 0), R - 56, 3.2 if v % 50 == 0 else 2), fill=255)) for v in range(0, 101, 5)], 0)
    tick_color, tick_at = color * 0.55 + 0.45, np.round(u * 20) * 5
    round_ = np.clip(1 - (d / (w + 6)) ** 2, 0, 1)
    for value in mine(range(0, 101, STEP)):
        img = np.zeros((H, W, 4))
        lit = smooth(value / 100 + 0.008, value / 100 - 0.012, u) if value else 0
        shadow(img, leads, 8, 12, 7, 0.5)
        spill = tube(img, d, n, w, lit, color, plaster)
        passed = (tick_at <= value) & (value > 0)
        over(img, np.where(passed[..., None], tick_color, np.array([0.30, 0.33, 0.39])), ticks * 0.9)
        solid(img, leads, (0.055 + 0.07 * gaussian_filter(leads, 2) ** 6)[..., None], spill, 0.5)
        shadow(img, clips, 5, 7, 5, 0.6)
        solid(img, clips, (0.20 + 0.45 * round_ ** 2 * np.clip((n * LIGHT).sum(-1) + 0.4, 0, 1))[..., None] * np.array([0.95, 1, 1.08]), spill)
        shadow(img, caps, 5, 7, 6, 0.6)
        solid(img, caps, (0.05 + 0.20 * np.exp(-((d / w * (n * LIGHT).sum(-1) - 0.6) / 0.22) ** 2))[..., None], spill, 0.35)
        # Needle: a folded steel blade, one face to the light, on a machined hub.
        a = 135 + value * 2.7
        side = np.array([-np.sin(np.radians(a)), np.cos(np.radians(a))])
        tip, tail = polar(a, R - 82), polar(a, -58)
        half = [drawn(H, W, lambda g, s=s: g.polygon([tuple(2 * q) for q in (tail, tail + s * side * 9, polar(a, 0) + s * side * 11, tip + s * side * 1.6, tip)], fill=255)) for s in (1, -1)]
        hub = smooth(37, 35, r)
        shadow(img, np.maximum(np.clip(half[0] + half[1], 0, 1), hub), 9, 14, 8, 0.75)
        near_gas = gas(np.array(value / 100)) * (0.45 if value else 0)
        for s, m in zip((1, -1), half):
            face = 0.42 + 0.42 * float(np.dot(side * s, LIGHT))
            over(img, np.clip(face * np.array([0.96, 1, 1.06]) + near_gas * smooth(60, 320, r)[..., None] * 0.8, 0, 1), m)
        angle = np.arctan2(py, px)
        turned = 0.30 + 0.16 * np.cos(2 * (angle + 0.9)) ** 3 + 0.03 * np.sin(r * 2.2)
        over(img, np.clip(turned, 0.05, 1)[..., None] * np.array([0.95, 1, 1.07]) + near_gas * 0.12, hub)
        over(img, np.full(3, 0.05), smooth(3, 1, np.abs(r - 23)) * 0.8)
        over(img, np.full(3, 0.75), np.exp(-(np.hypot(px + 9, py + 12) / 7) ** 2) * 0.55)
        vignette(img, 95)
        save(img, f"dial-{value}", (440, 396))


def bar():
    W, H, w, cy, x0, x1 = 1980, 288, 36, 140, 92, 1888
    y, x = np.mgrid[:H, :W].astype(float)
    cx = np.clip(x, x0, x1)
    d = np.hypot(x - cx, y - cy) + 1e-6
    n = np.stack([(x - cx) / d, (y - cy) / d], -1)
    u = (cx - x0) / (x1 - x0)
    color, plaster = gas(u), wall(H, W, 3)
    box = lambda a, b, half, rad: drawn(H, W, lambda g: g.rounded_rectangle([2 * a, 2 * (cy - half), 2 * b, 2 * (cy + half)], 2 * rad, fill=255))
    caps = np.maximum(box(34, x0 + 22, w + 7, 12), box(x1 - 22, W - 34, w + 7, 12))
    leads = np.maximum(box(-20, 40, 6, 2), box(W - 40, W + 20, 6, 2))
    clips = np.max([box(p - 9, p + 9, w + 16, 5) for p in (x0 + (x1 - x0) * f for f in (0.2, 0.5, 0.8))], 0)
    across = (y - cy) / w
    for value in mine(range(0, 101, STEP)):
        img = np.zeros((H, W, 4))
        lit = smooth(value / 100 + 0.006, value / 100 - 0.008, u) if value else 0
        spill = tube(img, d, n, w, lit, color, plaster, spread=0.8)
        # Keep the light inside the picture, so no edge shows.
        vignette(img, 88)
        solid(img, leads, np.full(3, 0.07), spill, 0.4)
        shadow(img, clips, 5, 8, 5, 0.6)
        solid(img, clips, (0.16 + 0.42 * np.exp(-((across + 0.65) / 0.35) ** 2))[..., None] * np.array([0.95, 1, 1.08]), spill)
        shadow(img, caps, 5, 8, 6, 0.6)
        solid(img, caps, (0.05 + 0.22 * np.exp(-((across + 0.6) / 0.22) ** 2))[..., None], spill, 0.35)
        save(img, f"bar-{value}", (660, 96))


def strokes(img, lines, w, color, lit, plaster, caps=True, power=1.0, spread=1.0):
    """Any drawing made of tubes: each line is its own bent piece of glass."""
    H, W = img.shape[:2]
    y, x = np.mgrid[:H, :W].astype(float)
    best, normal = np.full((H, W), 1e9), np.zeros((H, W, 2))
    for pts in lines:
        for a, b in zip(pts[:-1], pts[1:]):
            v = b - a
            s = np.clip(((x - a[0]) * v[0] + (y - a[1]) * v[1]) / max(v @ v, 1e-9), 0, 1)
            qx, qy = x - a[0] - s * v[0], y - a[1] - s * v[1]
            dd = np.hypot(qx, qy) + 1e-6
            m = dd < best
            best = np.where(m, dd, best)
            normal = np.where(m[..., None], np.stack([qx / dd, qy / dd], -1), normal)
    spill = tube(img, best, normal, w, lit, np.broadcast_to(np.asarray(color, float), (H, W, 3)), plaster, power, spread)
    if caps:
        # Blacked-out ends, where the glass turns back through the wall.
        for pts in lines:
            if np.hypot(*(pts[0] - pts[-1])) < 1:
                continue
            for e in (pts[0], pts[-1]):
                solid(img, smooth(w * 1.02, w * 0.72, np.hypot(x - e[0], y - e[1])), np.full(3, 0.06), spill, 0.3)


def tile():
    W, H, w = 780, 480, 13
    plaster = wall(H, W, 5)
    # A frame of glass that stops short at the bottom: the two ends of one bent tube.
    l, t, r, b, q, gap = 44, 44, W - 44, H - 44, 58, 46
    arc = lambda cx, cy, a0, a1: [(cx + q * np.cos(a), cy + q * np.sin(a)) for a in np.radians(np.linspace(a0, a1, 10))]
    pts = [(W / 2 - gap, b)] + arc(l + q, b - q, 90, 180) + arc(l + q, t + q, 180, 270) + arc(r - q, t + q, 270, 360) + arc(r - q, b - q, 0, 90) + [(W / 2 + gap, b)]
    for name in mine(["off", *range(0, 101, 10)]):
        img = np.zeros((H, W, 4))
        off = name == "off"
        level = 0 if off else name
        c = gas(np.array(level / 100))
        if not off:
            y, x = np.mgrid[:H, :W].astype(float)
            inside = smooth(l - 6, l + 20, x) * smooth(r + 6, r - 20, x) * smooth(t - 6, t + 20, y) * smooth(b + 6, b - 20, y)
            over(img, c * 0.30 * plaster, inside * (0.35 + 0.30 * level / 100))
        strokes(img, [np.array(pts, float)], w, c, 0 if off else 0.55 + 0.45 * level / 100, plaster, power=0.45 + 0.75 * level / 100)
        y, x = np.mgrid[:H, :W].astype(float)
        img *= (smooth(0, 30, x) * smooth(W, W - 30, x) * smooth(0, 30, y) * smooth(H, H - 30, y))[..., None]
        save(img, f"tile-{name}", (130, 80))


def curve(cx, cy, rx, ry, a0, a1):
    return [(cx + rx * np.cos(a), cy + ry * np.sin(a)) for a in np.radians(np.linspace(a0, a1, max(4, int(abs(a1 - a0) / 9))))]


# One-stroke letters on a 0..width by 0..1 grid, bent the way a tube bender would.
GLYPHS = {
    "C": (.68, [curve(.36, .5, .34, .5, -48, -312)]),
    "P": (.60, [[(.04, 1), (.04, 0)] + curve(.30, .27, .28, .27, -90, 90) + [(.17, .54)]]),
    "U": (.66, [[(.03, 0)] + curve(.33, .68, .30, .32, 180, 0) + [(.63, 0)]]),
    "R": (.64, [[(.04, 1), (.04, 0)] + curve(.30, .26, .28, .26, -90, 90) + [(.20, .52), (.62, 1)]]),
    "A": (.72, [[(.02, 1), (.32, .06)] + curve(.36, .07, .045, .07, -160, -20) + [(.40, .06), (.70, 1)], [(.20, .68), (.52, .68)]]),
    "M": (.82, [[(.03, 1), (.08, .03), (.41, .66), (.74, .03), (.79, 1)]]),
    "S": (.60, [curve(.30, .26, .26, .26, -25, -270) + curve(.30, .76, .27, .24, -90, 155)]),
    "W": (.94, [[(.02, 0), (.24, .97), (.47, .28), (.70, .97), (.92, 0)]]),
    "G": (.72, [curve(.36, .5, .34, .5, -48, -360) + [(.44, .5)]]),
    "0": (.60, [curve(.30, .5, .28, .5, -80, 262)]),
    "1": (.34, [[(.04, .22), (.24, .02), (.24, 1)]]),
    "2": (.58, [curve(.29, .28, .26, .28, -165, 35) + [(.03, 1), (.57, 1)]]),
    "3": (.58, [curve(.28, .25, .25, .25, -150, 85) + curve(.27, .74, .29, .26, -85, 155)]),
    "4": (.62, [[(.46, 1), (.46, .02), (.03, .70), (.60, .70)]]),
    "5": (.58, [[(.53, .01), (.11, .01), (.07, .45)] + curve(.28, .69, .28, .31, -120, 145)]),
    "6": (.60, [[(.44, .01)] + curve(.31, .67, .28, .32, -165, -500)]),
    "7": (.56, [[(.03, .01), (.54, .01), (.20, 1)]]),
    "8": (.60, [curve(.30, .25, .24, .25, 80, -260) + curve(.30, .75, .28, .25, -80, 262)]),
    "9": (.60, [[(.17, .99)] + curve(.30, .33, .28, .32, 15, -320)]),
    ".": (.12, [[(.06, .97), (.061, 1.0)]]),
    "%": (.80, [curve(.18, .22, .15, .20, -80, 262), curve(.62, .78, .15, .20, -80, 262), [(.66, .02), (.14, .98)]]),
}


def sign():
    share = mine(["sign-cpu", "sign-ram", "sign-swap", "sign-gpu", *(f"digit-{c}" for c in [*"0123456789", "dot", "percent"])])
    def write(text, name, color, tall, w, space=0.30):
        pad = 60
        widths = [GLYPHS[c][0] for c in text]
        W = int(2 * pad + tall * (sum(widths) + space * (len(text) - 1)))
        W += W % 4 and 4 - W % 4
        H, at, lines = 2 * pad + tall, float(pad), []
        for c, wide in zip(text, widths):
            lines += [np.array([(at + px * tall, pad + py * tall) for px, py in line]) for line in GLYPHS[c][1]]
            at += (wide + space) * tall
        if name not in share:
            return W / H
        img = np.zeros((H, W, 4))
        strokes(img, lines, w, color, 1, wall(H, W, 11), caps=False, spread=0.62)
        vignette(img, 58)
        save(img, name, (round(W * 0.36), round(H * 0.36)))
        return W / H
    shape = {}
    for text, color in {"CPU": (0.15, 0.55, 1.0), "RAM": (0.72, 0.28, 1.0), "SWAP": (0.05, 0.88, 1.0), "GPU": (1.0, 0.18, 0.62)}.items():
        shape[text] = round(write(text, f"sign-{text.lower()}", color, 160, 11), 3)
    for c in "0123456789.%":
        shape[c] = round(write(c, "digit-" + {".": "dot", "%": "percent"}.get(c, c), (1.0, 0.55, 0.22), 170, 11), 3)
    # Width over height of each picture; every one has the same margin, 60 of 280 or 290.
    if PART == 0:
        (OUT.parent / "shapes.js").write_text("// Written by tools/neon.py: width / height of each sign.\nexport const SHAPES = " + repr(shape).replace("'", '"') + ";\n")


def work(job, part):
    global PART
    PART = part
    {"dial": dial, "bar": bar, "tile": tile, "sign": sign}[job]()


if __name__ == "__main__":
    jobs = sys.argv[1:] or ["dial", "bar", "tile", "sign"]
    parts = 1 if os.environ.get("ONLY") else WORKERS
    with multiprocessing.Pool(WORKERS) as pool:
        pool.starmap(work, [(job, part) for job in jobs for part in range(parts)], chunksize=1)
