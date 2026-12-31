// Who is in town and what they are doing. The walking itself is native, one
// straight leg at a time, so this only runs when somebody sets off or turns.
// In the detailed settlements (`plan`, from towns.js) people keep to the paths
// and each has a seat of their own; in the original ones they cut across.
//
// Nobody walks into anybody there. Everyone takes up an oval of ground. Before
// a leg, the whole of it is compared with where everybody else is and will be;
// it starts only if the ovals never meet. Otherwise: step around, or wait, or
// ask a resting townsperson to move, or go somewhere else.
import { hash } from "./world.js";
import { PEOPLE } from "./art.js";
import { Social, TALKERS } from "./social.js";
import { route } from "./roads.js";
import { nearest, hides, clear, fixtures } from "./towns.js";

const SPEED = 15; // world units a second
const FORGE = ["forge", "forge", "market", "hall"];
const STROLL = ["well", "market", "square", "south", "east", "north", "west", "gate", "hall"];
const WANDER = ["well", "market", "garden", "wood", "gate", "hall", "chapel"];
// Where each spends the working day in the detailed settlements.
const DAY = { water: ["well", "well", "garden", "hall"], traveller: ["gate", "market", "wood"], smith: ["forge", "forge", "forge", "market"], guard: ["gate", "gate", "hall"], lady: ["market", "market", "hall", "chapel"], monk: ["chapel", "garden", "well"], dog: ["hall", "market", "well", "gate"], beam: ["wood", "forge", "gate", "hall"] };
const PLAY = ["well", "market", "garden", "hall", "gate", "wood"];
const PACE = { boy: 1.9, girl: 1.9, beam: 0.8, dog: 1.2 };
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const FLAT = 0.55; // the ground is seen aslant: ovals are this much lower than wide
const WIDE = { dog: 0.13, boy: 0.13, girl: 0.13, beam: 0.36 };
export const half = (w) => (w.size * (w.role === "agent" ? 0.36 : (WIDE[w.kind] ?? 0.2))) / w.d;
// 1: two ovals touch; less: they overlap.
export const room = (a, ra, b, rb) => Math.hypot(a.x - b.x, (a.y - b.y) / FLAT) / (ra + rb);
const ANYWHERE = ["hall", "inn", "market", "well", "gate", "garden", "wood", "call", "den"];
const xy = (p) => ({ x: p[0], y: p[1] });

export class Town {
  constructor(random = Math.random) { this.people = new Map(); this.absent = new Set(); this.random = random; this.next = Infinity; this.social = new Social(this); }
  half(w) { return half(w); }
  room(a, ra, b, rb) { return room(a, ra, b, rb); }
  pick(list) { return list[Math.floor(this.random() * list.length)]; }

  // wanted: [{ key, home, spots | plan, role: "agent" | "person", kind, status, busy, d, size, beat }]
  sync(wanted, now, time, set = {}) {
    this.quiet = set.talk === false; this.still = set.motion === "still"; this.sober = set.revelry === false; this.tall = set.tall ?? 23;
    const keys = new Set(wanted.map((w) => w.key));
    for (const key of this.people.keys()) if (!keys.has(key)) this.people.delete(key);
    const turned = this.time && this.time !== time;
    this.time = time;
    // The light turns behind a dark veil: meanwhile townsfolk take new places,
    // since others are at the tables now, and the children are in bed.
    if (turned) for (const [key, p] of this.people) if (p.want.plan && !p.want.beat && (p.want.role === "person" || p.moving || p.line?.length || this.near(p.want).some((q) => q.fixed && room(p.to, half(p.want), q.to, q.r) < 1.05))) this.people.delete(key);
    for (const w of [...wanted].sort((a, b) => (b.role === "agent") - (a.role === "agent"))) { // agents choose first
      let p = this.people.get(w.key);
      if (!p || p.home !== w.home || p.want.plan !== w.plan) {
        this.people.delete(w.key);
        // Those who found no room at first come in later, through the gate.
        const late = w.plan && w.role === "person" && !w.beat && this.absent.has(w.key) && !turned;
        let name = late ? "gate" : this.goal(w), at = w.beat ? xy(w.beat[0]) : this.spot(w, name);
        if (late && at && this.near(w).some((q) => q.moving && [0, .2, .4, .6, .8, 1].some((f) => room(at, half(w), { x: q.from.x + (q.to.x - q.from.x) * f, y: q.from.y + (q.to.y - q.from.y) * f }, q.r) < 1.5))) at = null;
        if (!at && late) continue;
        if (!at) for (name of ANYWHERE) if ((at = this.spot(w, name))) break;
        if (!at && w.role === "person") { this.absent.add(w.key); continue; } // full: this one stays at home
        this.absent.delete(w.key);
        at ??= this.spot(w, name = this.goal(w), true);
        p = { key: w.key, home: w.home, from: at, to: at, end: at, place: name, seat: at.seat, t0: now, dur: 0, left: true, moving: false, rest: now + 1500 + (hash(w.key) % 9000), status: w.status, want: w };
        this.people.set(w.key, p);
      }
      if (p.status !== w.status || p.busy !== !!w.busy) { if (p.busy !== undefined) { p.rest = now; p.news = true; } p.status = w.status; p.busy = !!w.busy; } // news: set off at once
      if (turned && w.role === "person") if (!p.scene) p.rest = Math.min(p.rest, now + (hash(w.key) % 5000)); // dusk or dawn
      p.want = w;
    }
  }

  goal(w) {
    if (w.role === "agent") {
      if (w.plan) return w.status === "working" ? "work" : w.status === "idle" ? "den" : "call";
      return w.status === "working" ? this.pick(FORGE) : w.status === "idle" ? "fire" : "square";
    }
    if (w.plan) return this.errand(w);
    const { spot, job, night } = PEOPLE[w.kind];
    if (w.busy) return spot;
    if (this.time === "night") {
      if (!night) return w.kind === "monk" ? "chapel" : this.pick(["hall", "inn"]);
      if (this.sober) return this.pick(["hall", "fire", "square", "gate"]);
      return w.kind === "guard" && hash(w.key) % 2 ? this.pick(["gate", "square", "hall"]) : this.random() < 0.75 ? "inn" : this.pick(["square", "fire", "well"]);
    }
    return this.random() < (job ? 0.6 : 0.3) ? spot : this.pick(STROLL);
  }

  // Detailed settlements: work by day, company by night; children chase each other.
  errand(w) {
    const { kind } = w;
    if (kind === "girl") { const boy = [...this.people.values()].find((q) => q.home === w.home && q.want.kind === "boy"); if (boy) return boy.place; }
    if (kind === "boy" || kind === "girl") return this.pick(PLAY);
    if (this.time === "night") {
      if (kind === "guard") return this.pick(["gate", "gate", "hall", "inn"]);
      if (kind === "monk") return this.pick(["chapel", "chapel", "well"]);
      return this.sober ? this.pick(["hall", "chapel", "gate"]) : this.random() < 0.7 ? "inn" : this.pick(["hall", "well"]);
    }
    return this.random() < 0.65 ? this.pick(DAY[kind] ?? WANDER) : this.pick(WANDER);
  }

  // Detailed: a free seat. Original: a spot plus a steady personal offset.
  spot(w, name, squeeze) {
    const h = hash(w.key + name);
    if (w.plan) {
      const seats = w.plan.seats[name], r = half(w), others = this.near(w);
      const order = seats.map((_, i) => (i + (w.role === "agent" ? 0 : h)) % seats.length);
      const space = (i) => Math.min(9, ...others.map((q) => Math.min(room(xy(seats[i]), r, q.end, q.r), q.moving ? 9 : room(xy(seats[i]), r, q.to, q.r))));
      const free = order.find((i) => space(i) > 1.1), i = free ?? (squeeze ? order.reduce((a, b) => (space(a) >= space(b) ? a : b)) : undefined);
      return i === undefined ? null : { ...xy(seats[i]), seat: name + i };
    }
    const [x, y] = w.spots[name] ?? w.spots.square, wide = name === "inn" ? 0.15 : 0.07;
    return { x: x + ((h % 100) / 100 - 0.5) * wide, y: y + (((h >> 8) % 100) / 100 - 0.5) * wide * 0.6 };
  }

  // Everybody else in the same settlement, and those who never leave their work.
  near(w) {
    const list = [];
    for (const q of this.people.values()) if (q.home === w.home && q.key !== w.key && !q.want.beat) { q.r = half(q.want); list.push(q); }
    const r = (0.2 * this.tall) / w.d, day = this.time !== "night", stay = (p, r) => list.push({ to: xy(p), end: xy(p), r, moving: false, fixed: true });
    for (const f of fixtures(w.plan, !day, this.sober)) stay(f.at, r * f.wide);
    return list;
  }

  // Who would be walked into on the way from here to `to`, setting off now?
  // Drawing apart from somebody already too close is always allowed.
  inTheWay(p, to, now, others) {
    const w = p.want, a = p.to, r = half(w), dur = this.lasts(w, a, to);
    for (const q of others) {
      const reach = r + q.r, wide = Math.hypot(to.x - a.x, to.y - a.y) + (q.moving ? Math.hypot(q.to.x - q.from.x, q.to.y - q.from.y) : 0);
      if (Math.hypot(q.to.x - a.x, q.to.y - a.y) > wide + reach * 2) continue;
      const long = Math.max(dur, q.moving ? q.t0 + q.dur - now : 0), steps = Math.max(4, Math.ceil(wide / 0.008));
      let was = room(a, r, q.fixed ? q.to : this.position(q, now), q.r);
      for (let k = 1; k <= steps; k++) {
        const t = (long * k) / steps, f = Math.min(1, t / dur), at = { x: a.x + (to.x - a.x) * f, y: a.y + (to.y - a.y) * f };
        const gap = room(at, r, q.fixed ? q.to : this.position(q, now + t), q.r);
        if (gap < 1.02 && gap < was - 1e-6) return q;
        was = Math.min(gap, 1.02);
      }
    }
    return null;
  }

  // Takes the next leg if the way is free; steps around, waits or gives up if not.
  go(p, now) {
    const w = p.want;
    if (!w.plan || w.beat || this.still) { this.leg(p, now); return; }
    const others = this.near(w), to = xy(p.line[0]), q = this.inTheWay(p, to, now, others);
    if (!q) { p.since = null; this.leg(p, now); return; }
    const here = [p.to.x, p.to.y], c = this.position(q, now), len = Math.hypot(to.x - here[0], (to.y - here[1]) / FLAT) || 1;
    const ux = (to.x - here[0]) / len, uy = (to.y - here[1]) / FLAT / len, wide = (half(w) + q.r) * 1.12;
    if ((p.turns ?? 0) < 6) for (const k of [1, -1, 1.5, -1.5]) { // right first
      const m = [c.x - uy * wide * k, c.y + ux * wide * k * FLAT];
      if (clear(w.plan, here, m) && clear(w.plan, m, p.line[0]) && !this.inTheWay(p, xy(m), now, others)) { p.turns = (p.turns ?? 0) + 1; p.line.unshift(m); this.leg(p, now); return; }
    }
    p.since ??= now;
    const waited = now - p.since;
    if (waited > 1500 && !q.fixed && !q.moving && q.want.role === "person" && !q.scene && !q.line?.length) q.rest = Math.min(q.rest, now); // excuse me
    if (waited > 4000) { // somewhere else, then
      p.since = null; p.turns = 0; p.line = []; p.waiting = false;
      if (p.scene) p.scene = null; // the others won't wait
      const place = w.role === "agent" ? this.goal(w) : this.pick(ANYWHERE.slice(0, 7)), next = this.spot(w, place);
      p.tries = (p.tries ?? 0) + 1;
      if (next && p.tries < 3 && Math.hypot(next.x - p.to.x, next.y - p.to.y) > 0.02) { p.line = this.way(p, next); Object.assign(p, { place, seat: next.seat, end: next }); }
      else { p.end = p.to; p.seat = null; p.tries = 0; p.rest = now + 5000 + this.random() * 5000; return; } // hemmed in: rest here a while
    }
    p.waiting = true; p.hold = now + 250 + (hash(p.key) % 200);
  }

  // How long a stretch takes somebody.
  lasts(w, a, b) {
    if (this.still) return 1;
    const slow = (this.time === "night" && w.role === "person" ? 0.7 : 1) * (w.plan && w.role === "person" ? 0.75 * (PACE[w.kind] ?? 1) : 1);
    return Math.max(1, (Math.hypot(b.x - a.x, b.y - a.y) * w.d / (SPEED * slow)) * 1000);
  }

  // The points to walk through from here to there. Townsfolk keep to the right.
  way(p, to) {
    const w = p.want, here = [p.to.x, p.to.y], end = [to.x, to.y];
    if (!w.plan) return [end];
    const a = nearest(w.plan, here), b = nearest(w.plan, end), line = (a === b ? [w.plan.at[a]] : route(w.plan, a, b)) ?? [];
    // Neighbours on the same patch of ground don't walk to the path and back.
    const direct = a === b && Math.hypot(here[0] - end[0], here[1] - end[1]) < 0.06 && clear(w.plan, here, end);
    const full = [...(direct ? [] : line.filter((q, i) => i || !same(q, here))), end];
    if (w.role === "agent") return full;
    let from = here;
    return full.map((q, i) => {
      if (i === full.length - 1) return q;
      const on = full[i + 1], len = Math.hypot(on[0] - from[0], on[1] - from[1]) || 1, lane = half(w) * 0.6;
      const r = [q[0] - ((on[1] - from[1]) / len) * lane, q[1] + ((on[0] - from[0]) / len) * lane * FLAT];
      return (from = clear(w.plan, from, r) && clear(w.plan, r, on) ? r : q);
    });
  }

  position(p, now) {
    if (!p.moving) return p.to;
    const f = Math.min(1, Math.max(0, (now - p.t0) / p.dur));
    return { x: p.from.x + (p.to.x - p.from.x) * f, y: p.from.y + (p.to.y - p.from.y) * f };
  }

  // Names of the pieces somebody is behind right now.
  behind(p, now) {
    const { plan, size, d } = p.want, at = this.position(p, now), w = size / d;
    return plan ? Object.keys(plan.pieces).filter((n) => hides(plan.pieces[n], at.x, at.y, w * 0.7, w * 0.8)) : [];
  }

  // The picture for a person or creature right now; `still` holds one frame.
  look(p) {
    const w = p.want;
    if (p.waiting && !p.moving && (w.role === "agent" || !w.plan)) return { name: w.role === "agent" ? `${w.kind}-walk` : w.kind, act: "walk", still: true };
    if (w.role === "agent") {
      const act = p.moving ? "walk" : { working: "work", blocked: "call", done: "call", idle: "sleep" }[w.status];
      return { name: `${w.kind}-${act}`, act };
    }
    if (w.plan && !w.beat) return this.stance(p);
    const who = PEOPLE[w.kind], dark = this.time === "night", night = dark && !w.busy;
    if (w.beat) return p.moving ? { name: "guard-go", act: "go" } : { name: "guard-talk", act: "talk", still: true, frame: 0 };
    if (p.moving) return night && !this.sober && who.night === "drunk" ? { name: "drunk", act: "drunk" } : { name: w.kind, act: who.night ? "walk" : w.kind };
    if (w.kind === "dog") return { name: "dog", act: "dog", still: true, frame: 3 };
    if (night && p.place === "inn" && who.night) return { name: who.night, act: who.night };
    if (!night && p.place === who.spot && who.job && who.job !== "guard") return { name: who.job, act: who.job };
    return { name: w.kind, act: "walk", still: true };
  }

  // Townsfolk of the detailed settlements: always the same person, whatever they do.
  stance(p) {
    const { kind } = p.want, night = this.time === "night";
    if (kind === "dog") return p.moving ? { name: "dog", act: "dog" } : { name: "dog", act: "dog", still: true, frame: 3 };
    if (kind === "beam") return { name: "beam", act: "beam", still: !p.moving, frame: p.moving ? undefined : 0 };
    if (!TALKERS.has(kind)) return p.moving ? { name: `${kind}-go`, act: "run" } : { name: `${kind}-go`, act: "run", still: true, frame: 3 };
    if (p.moving) return night && !this.sober && kind === "traveller" && !p.scene ? { name: "drunk", act: "drunk" } : { name: `${kind}-go`, act: "go" };
    if (p.scene?.on) return p.speaks ? { name: `${kind}-talk`, act: "talk", frames: [1, 2] } : { name: `${kind}-talk`, act: "talk", still: true, frame: p.laughs ? 3 : 0 };
    if (!p.scene && kind === "smith" && !night && p.place === "forge") return { name: "hammer", act: "hammer" };
    if (!p.scene && kind === "smith" && night && p.place === "inn" && !this.sober) return { name: "sing", act: "sing" };
    return { name: `${kind}-talk`, act: "talk", still: true, frame: 0 };
  }

  // Sets off on the next leg of p.line.
  leg(p, now) {
    const w = p.want, [x, y] = p.line.shift(), here = p.to;
    p.waiting = false;
    Object.assign(p, { from: here, to: { x, y }, t0: now, dur: this.lasts(w, here, { x, y }), left: Math.abs(x - here.x) < 0.002 ? p.left : x < here.x, moving: true });
  }

  arrive(p, now) {
    const w = p.want, settled = w.role === "agent" && w.status !== "working";
    Object.assign(p, { moving: false, waiting: false, turns: 0, from: p.to, end: p.to, say: null });
    const spot = w.role === "person" && (p.place === "inn" || p.place === PEOPLE[w.kind].spot);
    p.rest = settled ? Infinity : now + (w.beat ? 2500 + this.random() * 6000 : w.role === "agent" ? 9000 + this.random() * 25000 : spot ? 14000 + this.random() * 26000 : 4000 + this.random() * 8000);
    if (w.kind === "boy" || w.kind === "girl") p.rest = now + (this.random() < 0.2 ? 6000 + this.random() * 6000 : 500 + this.random() * 1200);
    if (w.kind === "beam") p.rest = now + 3000 + this.random() * 4000;
    if (w.plan && TALKERS.has(w.kind)) p.rest += 7000; // time to be spoken to
    if (p.scene) p.rest = Infinity;
    if (p.scene?.tale) p.left = w.plan.tale.teller[0] < p.to.x;
  }

  // Moves the story on. True when something must be drawn again; `next` is
  // when the next leg ends.
  tick(now) {
    let changed = !this.still && this.social.step(now);
    this.next = this.still ? Infinity : this.social.next;
    for (const p of this.people.values()) {
      const w = p.want, settled = w.role === "agent" && w.status !== "working";
      if (p.moving && now >= p.t0 + p.dur - 20) {
        if (p.news && w.plan && p.line?.length) { Object.assign(p, { line: [], moving: false, waiting: false, from: p.to, end: p.to, rest: now }); } // the plan changed: turn at the crossing
        else if (p.line?.length) { p.moving = false; p.from = p.to; this.go(p, now); }
        else this.arrive(p, now);
        changed = true;
      }
      if (!p.moving && p.line?.length) { // waiting for the way to clear
        if (now >= p.hold) { this.go(p, now); if (p.moving || !p.line.length) changed = true; }
        if (!p.moving && p.line.length) this.next = Math.min(this.next, p.hold);
      } else if (!p.moving && !p.scene && now >= p.rest && !(this.still && w.role === "person")) {
        p.news = false;
        if (w.beat) {
          const back = Math.hypot(p.to.x - w.beat[0][0], p.to.y - w.beat[0][1]) > 0.004;
          p.line = back ? [...w.beat].reverse().slice(1) : w.beat.slice(1);
          this.leg(p, now); changed = true;
        } else {
          const place = this.goal(w), stay = w.plan && place === p.place && p.seat, to = stay ? p.to : this.spot(w, place) ?? (w.role === "agent" ? ANYWHERE.map((n) => this.spot(w, n)).find(Boolean) : null);
          if (!to) { p.rest = now + 4000; p.place = w.role === "agent" ? place : p.place; }
          else if (stay || Math.hypot(to.x - p.to.x, to.y - p.to.y) < 0.02) { p.rest = settled ? Infinity : now + 8000; if (p.place !== place) { p.place = place; p.seat = to.seat; } changed = true; }
          else { p.line = this.way(p, to); Object.assign(p, { place, seat: to.seat, end: to, say: null }); this.go(p, now); changed = true; }
        }
      }
      if (p.say && now > p.sayUntil) { p.say = null; changed = true; }
      if (p.moving) {
        this.next = Math.min(this.next, p.t0 + p.dur);
        if (w.plan) { const cover = this.behind(p, now).join(); if (cover !== p.cover) { p.cover = cover; changed = true; } }
      }
    }
    return changed;
  }
}
