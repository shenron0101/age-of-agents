// Who is in town and what they are doing. Movement is a list of straight legs
// between spots; drawing is native, so this only runs when somebody sets off.
import { hash } from "./world.js";

const SPEED = 16; // world units a second
const WORK = ["forge", "forge", "market", "hall"];
const STROLL = ["well", "market", "square", "south", "east", "north", "west", "gate", "hall"];
const CHAT = ["Morning.", "Any word from the forge?", "The well is cold today.", "They say the hall is meeting.", "Mind the dragon.", "Another commit, another stone.", "Roads are quiet.", "Winter stores are low."];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export class Town {
  constructor() { this.people = new Map(); }

  // wanted: [{ key, home, spots, role: "agent" | "person", status, busy, d }]
  sync(wanted, now) {
    const keys = new Set(wanted.map((w) => w.key));
    for (const key of this.people.keys()) if (!keys.has(key)) this.people.delete(key);
    for (const w of wanted) {
      let p = this.people.get(w.key);
      if (!p || p.home !== w.home) {
        const at = this.spot(w, this.goal(w));
        p = { key: w.key, home: w.home, from: at, to: at, t0: now, dur: 0, left: true, moving: false, rest: now + 1500 + (hash(w.key) % 6000), status: w.status };
        this.people.set(w.key, p);
      }
      if (p.status !== w.status) { p.status = w.status; p.rest = now; } // news: set off at once
      p.want = w;
    }
  }

  goal(w) {
    if (w.role === "agent") return w.status === "working" ? pick(WORK) : w.status === "idle" ? "fire" : "square";
    return w.busy ? pick(["forge", "market", "well"]) : pick(STROLL);
  }

  // A spot plus a steady personal offset, so a crowd doesn't stand in one place.
  spot(w, name) {
    const h = hash(w.key + name);
    const [x, y] = w.spots[name] ?? [0.45, 0.62];
    return { x: x + ((h % 100) / 100 - 0.5) * 0.07, y: y + (((h >> 8) % 100) / 100 - 0.5) * 0.045 };
  }

  position(p, now) {
    if (!p.moving) return p.to;
    const f = Math.min(1, Math.max(0, (now - p.t0) / p.dur));
    return { x: p.from.x + (p.to.x - p.from.x) * f, y: p.from.y + (p.to.y - p.from.y) * f };
  }

  // Moves the story on. True when something must be drawn again.
  tick(now) {
    let changed = false;
    for (const p of this.people.values()) {
      const w = p.want;
      if (p.moving && now >= p.t0 + p.dur) {
        p.moving = false;
        p.from = p.to;
        const calm = w.role === "agent" && w.status !== "working";
        p.rest = calm ? Infinity : now + 5000 + Math.random() * (w.role === "agent" ? 25000 : 9000);
        // Two people resting near each other have a word.
        p.say = null;
        if (w.role === "person" && Math.random() < 0.5) {
          const near = [...this.people.values()].find((q) => q !== p && q.home === p.home && q.want.role === "person" && !q.moving && Math.hypot(q.to.x - p.to.x, q.to.y - p.to.y) < 0.13);
          if (near) { p.say = pick(CHAT); p.left = near.to.x < p.to.x; near.left = !p.left; near.rest = Math.max(near.rest, now + 4000); }
        }
        changed = true;
      } else if (!p.moving && now >= p.rest) {
        const to = this.spot(w, this.goal(w));
        const here = this.position(p, now);
        const far = Math.hypot(to.x - here.x, to.y - here.y);
        if (far < 0.02) { p.rest = w.role === "agent" && w.status !== "working" ? Infinity : now + 8000; continue; }
        Object.assign(p, { from: here, to, t0: now, dur: (far * w.d / SPEED) * 1000, left: to.x < here.x, moving: true, say: null });
        changed = true;
      }
    }
    return changed;
  }
}
