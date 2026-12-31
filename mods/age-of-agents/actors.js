// Who is in town and what they are doing. The walking itself is native, one
// straight leg at a time, so this only runs when somebody sets off or turns.
// In the detailed settlements (`plan`, from towns.js) people keep to the paths
// and each has a seat of their own; in the original ones they cut across.
import { hash } from "./world.js";
import { PEOPLE } from "./art.js";
import { route } from "./roads.js";
import { nearest, hides } from "./towns.js";

const SPEED = 15; // world units a second
const FORGE = ["forge", "forge", "market", "hall"];
const STROLL = ["well", "market", "square", "south", "east", "north", "west", "gate", "hall"];
const WANDER = ["well", "market", "garden", "wood", "gate", "hall", "chapel"];
const CHAT = {
  day: ["Morning.", "Any word from the forge?", "The well is cold today.", "They say the hall is meeting.", "Mind the dragon.", "Another commit, another stone.", "Roads are quiet.", "Winter stores are low."],
  night: ["One more round!", "I love you, you know that?", "Who moved the door?", "This one's on the smith.", "I can sing. Watch.", "Shh. The dragon's asleep.", "Is that two moons?", "To the realm!"],
};
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const xy = (p) => ({ x: p[0], y: p[1] });

export class Town {
  constructor(random = Math.random) { this.people = new Map(); this.random = random; this.next = Infinity; }
  pick(list) { return list[Math.floor(this.random() * list.length)]; }

  // wanted: [{ key, home, spots | plan, role: "agent" | "person", kind, status, busy, d, size, beat }]
  sync(wanted, now, time, set = {}) {
    this.quiet = set.talk === false; this.still = set.motion === "still"; this.sober = set.revelry === false;
    const keys = new Set(wanted.map((w) => w.key));
    for (const key of this.people.keys()) if (!keys.has(key)) this.people.delete(key);
    const turned = this.time && this.time !== time;
    this.time = time;
    for (const w of wanted) {
      let p = this.people.get(w.key);
      if (!p || p.home !== w.home || p.want.plan !== w.plan) {
        this.people.delete(w.key);
        const name = this.goal(w), at = w.beat ? xy(w.beat[0]) : this.spot(w, name);
        p = { key: w.key, home: w.home, from: at, to: at, place: name, seat: at.seat, t0: now, dur: 0, left: true, moving: false, rest: now + 1500 + (hash(w.key) % 9000), status: w.status, want: w };
        this.people.set(w.key, p);
      }
      if (p.status !== w.status || p.busy !== !!w.busy) { if (p.busy !== undefined) { p.rest = now; p.news = true; } p.status = w.status; p.busy = !!w.busy; } // news: set off at once
      if (turned && w.role === "person") p.rest = Math.min(p.rest, now + (hash(w.key) % 5000)); // dusk or dawn
      p.want = w;
    }
  }

  goal(w) {
    if (w.role === "agent") {
      if (w.plan) return w.status === "working" ? "work" : w.status === "idle" ? "den" : "call";
      return w.status === "working" ? this.pick(FORGE) : w.status === "idle" ? "fire" : "square";
    }
    const { spot, job, night } = PEOPLE[w.kind];
    if (w.busy) return spot;
    const about = w.plan ? WANDER : STROLL;
    if (this.time === "night") {
      if (!night) return w.kind === "monk" ? "chapel" : this.pick(["hall", "inn"]);
      if (this.sober) return this.pick(w.plan ? ["hall", "chapel", "gate"] : ["hall", "fire", "square", "gate"]);
      return w.kind === "guard" && hash(w.key) % 2 ? this.pick(w.plan ? ["gate", "hall"] : ["gate", "square", "hall"]) : this.random() < 0.75 ? "inn" : this.pick(w.plan ? ["hall", "well"] : ["square", "fire", "well"]);
    }
    return this.random() < (job ? 0.6 : 0.3) ? spot : this.pick(about);
  }

  // Detailed: a free seat. Original: a spot plus a steady personal offset.
  spot(w, name) {
    const h = hash(w.key + name);
    if (w.plan) {
      const seats = w.plan.seats[name], taken = new Set([...this.people.values()].filter((q) => q.home === w.home && q.key !== w.key).map((q) => q.seat));
      const order = seats.map((_, i) => (i + (w.role === "agent" ? 0 : h)) % seats.length);
      const free = order.find((i) => !taken.has(name + i)), i = free ?? order[0];
      const crowd = free === undefined ? 0.035 : 0; // all taken: squeeze in beside
      return { x: seats[i][0] + ((h % 100) / 100 - 0.5) * crowd, y: seats[i][1] + (crowd && 0.012 + ((h >> 8) % 100) / 10000), seat: name + i };
    }
    const [x, y] = w.spots[name] ?? w.spots.square, wide = name === "inn" ? 0.15 : 0.07;
    return { x: x + ((h % 100) / 100 - 0.5) * wide, y: y + (((h >> 8) % 100) / 100 - 0.5) * wide * 0.6 };
  }

  // The points to walk through from here to there.
  way(p, to) {
    const w = p.want, here = [p.to.x, p.to.y], end = [to.x, to.y];
    if (!w.plan) return [end];
    const a = nearest(w.plan, here), b = nearest(w.plan, end), line = (a === b ? [w.plan.at[a]] : route(w.plan, a, b)) ?? [];
    // Neighbours on the same patch of ground don't walk to the path and back.
    const direct = a === b && Math.hypot(here[0] - end[0], here[1] - end[1]) < 0.06;
    return [...(direct ? [] : line.filter((q, i) => i || !same(q, here))), end];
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
    if (w.role === "agent") {
      const act = p.moving ? "walk" : { working: "work", blocked: "call", done: "call", idle: "sleep" }[w.status];
      return { name: `${w.kind}-${act}`, act };
    }
    const who = PEOPLE[w.kind], dark = this.time === "night", night = dark && !w.busy;
    if (w.beat) return { name: dark ? "watchman" : "guard", act: "walk", still: !p.moving };
    if (p.moving) return night && !this.sober && who.night === "drunk" ? { name: "drunk", act: "drunk" } : { name: w.kind, act: who.night ? "walk" : w.kind };
    if (w.kind === "dog") return { name: "dog", act: "dog", still: true, frame: 3 };
    if (night && p.place === "inn" && who.night) return { name: who.night, act: who.night };
    if (!night && p.place === who.spot && who.job && who.job !== "guard") return { name: who.job, act: who.job };
    return { name: w.kind, act: "walk", still: true };
  }

  // Sets off on the next leg of p.line.
  leg(p, now) {
    const w = p.want, [x, y] = p.line.shift(), here = p.to, far = Math.hypot(x - here.x, y - here.y);
    const slow = (this.time === "night" && w.role === "person" ? 0.7 : 1) * (w.plan && w.role === "person" ? 0.75 : 1);
    Object.assign(p, { from: here, to: { x, y }, t0: now, dur: this.still ? 1 : Math.max(1, (far * w.d / (SPEED * slow)) * 1000), left: Math.abs(x - here.x) < 0.002 ? p.left : x < here.x, moving: true });
  }

  arrive(p, now) {
    const w = p.want, settled = w.role === "agent" && w.status !== "working";
    Object.assign(p, { moving: false, from: p.to, say: null });
    const spot = w.role === "person" && (p.place === "inn" || p.place === PEOPLE[w.kind].spot);
    p.rest = settled ? Infinity : now + (w.beat ? 2500 + this.random() * 6000 : w.role === "agent" ? 9000 + this.random() * 25000 : spot ? 14000 + this.random() * 26000 : 4000 + this.random() * 8000);
    // Two people resting near each other have a word.
    if (w.role === "person" && w.kind !== "dog" && !w.beat && !this.quiet && this.random() < 0.5) {
      const near = [...this.people.values()].find((q) => q !== p && q.home === p.home && q.want.role === "person" && q.want.kind !== "dog" && !q.moving && Math.hypot(q.to.x - p.to.x, q.to.y - p.to.y) < 0.13);
      if (near) { p.say = this.pick(CHAT[this.time] ?? CHAT.day); p.sayUntil = now + 7000; p.left = near.to.x < p.to.x; near.left = !p.left; }
    }
  }

  // Moves the story on. True when something must be drawn again; `next` is
  // when the next leg ends.
  tick(now) {
    let changed = false;
    this.next = Infinity;
    for (const p of this.people.values()) {
      const w = p.want, settled = w.role === "agent" && w.status !== "working";
      if (p.moving && now >= p.t0 + p.dur - 20) {
        const crossing = w.plan && Object.values(w.plan.at).some((q) => q[0] === p.to.x && q[1] === p.to.y);
        if (p.news && crossing) { p.line = []; p.moving = false; p.from = p.to; p.rest = now; } // the plan changed: turn at the crossing
        else if (p.line?.length) this.leg(p, now);
        else this.arrive(p, now);
        changed = true;
      }
      if (!p.moving && now >= p.rest && !(this.still && w.role === "person")) {
        p.news = false;
        if (w.beat) {
          const back = Math.hypot(p.to.x - w.beat[0][0], p.to.y - w.beat[0][1]) > 0.004;
          p.line = back ? [...w.beat].reverse().slice(1) : w.beat.slice(1);
          this.leg(p, now); changed = true;
        } else {
          const place = this.goal(w), stay = w.plan && place === p.place && p.seat, to = stay ? p.to : this.spot(w, place);
          if (stay || Math.hypot(to.x - p.to.x, to.y - p.to.y) < 0.02) { p.rest = settled ? Infinity : now + 8000; if (p.place !== place) { p.place = place; p.seat = to.seat; } changed = true; }
          else { p.line = this.way(p, to); Object.assign(p, { place, seat: to.seat, say: null }); this.leg(p, now); changed = true; }
        }
      } else if (p.say && now > p.sayUntil) { p.say = null; changed = true; }
      if (p.moving) {
        this.next = Math.min(this.next, p.t0 + p.dur);
        if (w.plan) { const cover = this.behind(p, now).join(); if (cover !== p.cover) { p.cover = cover; changed = true; } }
      }
    }
    return changed;
  }
}
