// The big moments: what a creature does when its agent has finished, ships that
// carry off a push, fireworks for a commit. Pure: also played under Node by
// tools/test.mjs. Everything is in world units and moves one straight leg at a
// time, so the map only draws again when a leg ends.
import { RIVERS, BRIDGES, ROADS, route, resample } from "./roads.js";

const PROUD = 10000; // shorter jobs than this are done without a show
const AGAIN = 40000; // and nobody shows off more often than this
const FLOW = 42; // a ship's speed, world units a second
export const RING = 1500, BURST = 1700, PUFF = 1900, FLASH = 420;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// A commit was made, a branch was pushed: told from two looks at the same repository.
export function news(was, now) {
  if (!was || !now || was.branch !== now.branch) return {};
  return { commits: Math.max(0, now.total - was.total), pushed: now.unpushed === 0 && (was.unpushed > 0 || (was.unpushed === null && was.total > 0)) };
}

export class Show {
  constructor(random = Math.random) { this.random = random; this.acts = []; this.sparks = []; this.state = new Map(); this.next = Infinity; this.serial = 0; }

  // Who has just finished? agents: [{ key, status }]
  finished(agents, now) {
    const out = [], here = new Set();
    for (const a of agents) {
      here.add(a.key);
      let s = this.state.get(a.key);
      if (!s) this.state.set(a.key, (s = { status: a.status, since: now, last: -Infinity, fresh: true }));
      if (s.status === a.status) continue;
      const worked = s.status === "working" && !s.fresh ? now - s.since : s.status === "working" ? PROUD : 0;
      if ((a.status === "done" || a.status === "idle") && worked >= PROUD && now - s.last > AGAIN) { out.push(a); s.last = now; }
      Object.assign(s, { status: a.status, since: now, fresh: false });
    }
    for (const key of this.state.keys()) if (!here.has(key)) this.state.delete(key);
    return out;
  }

  // o: { key, kind, home, at: {x, y}, size, town: {x, y, d}, view: {x, y, w, h}, road: { tile, terrain, clearing } }
  perform(o, now) {
    if (this.acts.some((a) => a.key === o.key)) return null;
    const legs = this[o.kind]?.(o) ?? this.fox(o);
    const act = { id: ++this.serial, key: o.key, home: o.home, kind: o.kind, size: o.size, from: { ...o.at, h: 0 }, legs, i: 0, t0: now };
    this.acts.push(act);
    this.enter(act, now);
    this.next = Math.min(this.next, now);
    return act;
  }

  stay(p, name, dur, more = {}) { return { x: p.x, y: p.y, h: p.h ?? 0, name, dur, ...more }; }

  // Up it goes, round the land in view, a jet of fire on the way, and home.
  dragon({ at, size, view, wide = size * 1.65 }) {
    const rx = Math.max(view.w * 0.14, Math.min(view.w * 0.38, view.w / 2 - wide * 0.42)), ry = Math.max(size, view.h * 0.27), c = { x: view.x, y: view.y + size * 0.5 }, high = size * 1.5, n = 14;
    const start = Math.atan2((at.y - c.y) / ry, (at.x - c.x) / rx), turn = this.random() < 0.5 ? 1 : -1, legs = [this.stay(at, "dragon-roar", 2100, { roar: true, act: "roar" })];
    let was = at, left = true;
    const fly = (p, h, slow = 1) => {
      const dx = p.x - was.x, dy = p.y - was.y, far = Math.hypot(dx, dy * 1.3);
      if (Math.abs(dx) > far * 0.12) left = dx < 0;
      const speed = Math.max(rx, ry) * 0.62; // the wider the view, the faster, so it always takes about as long
      legs.push({ x: p.x, y: p.y, h, name: dy < -far * 0.16 ? "dragon-up" : "dragon-fly", act: "fly", left, dur: Math.max(380, (far / speed) * 1000 * slow) });
      was = p;
    };
    for (let k = 0; k <= n; k++) {
      const t = start + turn * (k / n) * 2 * Math.PI, p = { x: c.x + Math.cos(t) * rx, y: c.y + Math.sin(t) * ry };
      fly(p, high * Math.min(1, (k + 1) / 3, (n - k + 1.5) / 3), k === 0 ? 1.4 : 1);
    }
    // Fire where it heads down and across, in the later half of the round.
    let best = 5;
    for (let k = 5; k < n - 1; k++) { const l = legs[k + 1], m = legs[k]; if (l.y >= m.y - 2 && Math.abs(l.x - m.x) > Math.abs(legs[best + 1].x - legs[best].x) * 0.8) best = k; }
    const hot = legs[best + 1];
    legs.splice(best + 2, 0, { ...hot, x: hot.x + (hot.left ? -1 : 1) * size * 0.18, y: hot.y + size * 0.06, name: "dragon-fire", act: "fire", dur: 2700, fire: true });
    fly(at, 0, 1.5);
    return legs;
  }

  bear({ at }) { return [this.stay(at, "bear-roar", 2300, { roar: true, act: "roar", left: true }), this.stay(at, "bear-roar", 2300, { roar: true, act: "roar", left: true })]; }

  // Round the settlement in great leaps, and a roar to finish.
  tiger({ at, size, town }) {
    const rx = town.d * 0.53, ry = town.d * 0.34, c = { x: town.x, y: town.y + town.d * 0.04 }, n = 16, legs = [], turn = this.random() < 0.5 ? 1 : -1;
    const start = Math.atan2((at.y - c.y) / ry, (at.x - c.x) / rx);
    let was = at, left = true;
    const run = (p, h) => { const far = Math.hypot(p.x - was.x, p.y - was.y); if (Math.abs(p.x - was.x) > far * 0.15) left = p.x < was.x; legs.push({ ...p, h, name: "tiger-run", act: "run2", left, dur: clamp(far * 9, 240, 900) }); was = p; };
    for (let k = 0; k <= n; k++) { const t = start + turn * (k / n) * 2 * Math.PI; run({ x: c.x + Math.cos(t) * rx, y: c.y + Math.sin(t) * ry }, k % 2 ? 0 : size * 0.3); }
    run(at, 0);
    legs.push(this.stay(at, "tiger-roar", 2400, { roar: true, act: "roar", left: true }));
    return legs;
  }

  // Off down the road to the next tavern with the news, and back.
  fox({ at, road }) {
    const on = road && ROADS[road.terrain], gate = on && Object.keys(on.town).find((n) => on.town[n] === road.clearing);
    const lines = gate ? Object.keys(on.inns).map((n) => route(road.terrain, gate, n)).filter(Boolean) : [];
    const long = (l) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
    const line = lines.sort((a, b) => long(a) - long(b))[0], legs = [];
    let was = at, left = true;
    const dash = (p) => { const far = Math.hypot(p.x - was.x, p.y - was.y); if (Math.abs(p.x - was.x) > 3) left = p.x < was.x; legs.push({ ...p, h: 0, name: "fox-run", act: "dash", left, dur: clamp(far * 7.5, 160, 1400) }); was = p; };
    const there = line ? resample(line, 52).map(([x, y]) => ({ x: road.tile.x + x, y: road.tile.y + y })) : Array.from({ length: 9 }, (_, k) => ({ x: at.x + Math.sin(k * 0.78) * 90, y: at.y + (1 - Math.cos(k * 0.78)) * 40 }));
    there.forEach(dash);
    if (line) [...there].reverse().slice(1).forEach(dash);
    dash(at);
    return legs;
  }

  // A cog takes the push downriver. It dives under the bridges.
  ship({ home, tile, terrain, near }, now) {
    if (this.acts.some((a) => a.key === `ship-${home}`)) return null;
    const pts = resample(RIVERS[terrain], 40), d = (p) => Math.hypot(p[0] - near[0], p[1] - near[1]);
    let i = pts.reduce((b, p, k) => (d(p) < d(pts[b]) ? k : b), 0);
    i = clamp(i - 2, 0, pts.length - 7);
    const line = pts.slice(i), legs = [];
    line.slice(1).forEach((p, k) => {
      const q = line[k], dx = p[0] - q[0], dy = p[1] - q[1], far = Math.hypot(dx, dy);
      legs.push({ x: tile.x + p[0], y: tile.y + p[1], h: 0, name: Math.abs(dx) < Math.abs(dy) * 0.45 ? "shipf" : "ship", act: "ship", left: dx < 0, dur: (far / FLOW) * 1000,
        hidden: k === line.length - 2 || BRIDGES[terrain].some((b) => Math.hypot(b[0] - p[0], b[1] - p[1]) < 46) });
    });
    const act = { id: ++this.serial, key: `ship-${home}`, home, kind: "ship", size: 50, from: { x: tile.x + line[0][0], y: tile.y + line[0][1], h: 0 }, legs, i: 0, t0: now };
    this.acts.push(act); this.next = Math.min(this.next, now);
    return act;
  }

  spark(kind, x, y, size, look, at, up = 0) { this.sparks.push({ id: ++this.serial, kind, x, y, size, look, at, up }); this.next = Math.min(this.next, at); }
  fireworks(x, y, d, count, now) {
    for (let i = 0; i < count; i++) this.spark("burst", x + (this.random() - 0.5) * d * 0.9, y - d * (0.25 + this.random() * 0.35), d * (0.42 + this.random() * 0.3), i % 3, now + i * 420 + this.random() * 200);
  }
  // Dust all round something that rises.
  dust(x, y, d, now) { for (let i = 0; i < 12; i++) { const t = (i / 12) * 2 * Math.PI; this.spark("puff", x + Math.cos(t) * d * 0.4, y + Math.sin(t) * d * 0.26, d * 0.42, i % 3, now + (i % 4) * 90, d * 0.12); } }

  enter(act, now) {
    const leg = act.legs[act.i];
    if (leg.roar) for (const wait of [250, 900]) this.spark("ring", leg.x, leg.y, act.size * 3.4, 0, now + wait);
  }

  // Moves on to the next leg. True when something must be drawn again.
  tick(now) {
    let changed = false;
    this.next = Infinity;
    this.acts = this.acts.filter((a) => {
      while (now >= a.t0 + a.legs[a.i].dur - 15) {
        const leg = a.legs[a.i];
        changed = true;
        if (a.i === a.legs.length - 1) return false;
        a.from = leg; a.i++;
        a.t0 = now - a.t0 - leg.dur > 1200 ? now : a.t0 + leg.dur; // held up for long: go on from here
        this.enter(a, now);
      }
      this.next = Math.min(this.next, a.t0 + a.legs[a.i].dur);
      return true;
    });
    const life = { ring: RING, burst: BURST, puff: PUFF, flash: FLASH };
    this.sparks = this.sparks.filter((s) => {
      if (now < s.at) { this.next = Math.min(this.next, s.at); return true; }
      if (s.seen === undefined || s.seen > now) { changed = true; this.next = Math.min(this.next, now + 40); return now - s.at < 4000; } // to be drawn small first
      if (!s.open) { s.open = true; changed = true; }
      if (now >= s.seen + life[s.kind]) { changed = true; return false; }
      this.next = Math.min(this.next, s.seen + life[s.kind]);
      return true;
    });
    return changed;
  }

  busy(key) { return this.acts.find((a) => a.key === key); }
}
