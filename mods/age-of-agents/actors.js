// Who is in town and what they are doing. People walk straight legs between
// spots; the walking itself is native, so this only runs when somebody sets off.
import { hash } from "./world.js";
import { PEOPLE } from "./art.js";

const SPEED = 15; // world units a second
const FORGE = ["forge", "forge", "market", "hall"];
const STROLL = ["well", "market", "square", "south", "east", "north", "west", "gate", "hall"];
const CHAT = {
  day: ["Morning.", "Any word from the forge?", "The well is cold today.", "They say the hall is meeting.", "Mind the dragon.", "Another commit, another stone.", "Roads are quiet.", "Winter stores are low."],
  night: ["One more round!", "I love you, you know that?", "Who moved the door?", "This one's on the smith.", "I can sing. Watch.", "Shh. The dragon's asleep.", "Is that two moons?", "To the realm!"],
};

export class Town {
  constructor(random = Math.random) { this.people = new Map(); this.random = random; }
  pick(list) { return list[Math.floor(this.random() * list.length)]; }

  // wanted: [{ key, home, spots, role: "agent" | "person", kind, status, busy, d }]
  sync(wanted, now, time, set = {}) {
    this.quiet = set.talk === false; this.still = set.motion === "still"; this.sober = set.revelry === false;
    const keys = new Set(wanted.map((w) => w.key));
    for (const key of this.people.keys()) if (!keys.has(key)) this.people.delete(key);
    const turned = this.time && this.time !== time;
    this.time = time;
    for (const w of wanted) {
      let p = this.people.get(w.key);
      if (!p || p.home !== w.home) {
        const name = this.goal(w), at = this.spot(w, name);
        p = { key: w.key, home: w.home, from: at, to: at, place: name, t0: now, dur: 0, left: true, moving: false, rest: now + 4000 + (hash(w.key) % 9000), status: w.status };
        this.people.set(w.key, p);
      }
      if (p.status !== w.status || p.busy !== !!w.busy) { if (p.want) p.rest = now; p.status = w.status; p.busy = !!w.busy; } // news: set off at once
      if (turned && w.role === "person") p.rest = Math.min(p.rest, now + (hash(w.key) % 5000)); // dusk or dawn
      p.want = w;
    }
  }

  goal(w) {
    if (w.role === "agent") return w.status === "working" ? this.pick(FORGE) : w.status === "idle" ? "fire" : "square";
    const job = PEOPLE[w.kind].spot;
    if (w.busy) return job;
    if (this.time === "night" && this.sober) return this.pick(["hall", "fire", "square", "gate"]);
    if (this.time === "night") return w.kind === "guard" && hash(w.key) % 2 ? this.pick(["gate", "square", "hall"]) : this.random() < 0.75 ? "inn" : this.pick(["square", "fire", "well"]);
    return this.random() < 0.6 ? job : this.pick(STROLL);
  }

  // A spot plus a steady personal offset, so a crowd doesn't stand in one place.
  spot(w, name) {
    const h = hash(w.key + name), [x, y] = w.spots[name] ?? w.spots.square, wide = name === "inn" ? 0.15 : 0.07;
    return { x: x + ((h % 100) / 100 - 0.5) * wide, y: y + (((h >> 8) % 100) / 100 - 0.5) * wide * 0.6 };
  }

  position(p, now) {
    if (!p.moving) return p.to;
    const f = Math.min(1, Math.max(0, (now - p.t0) / p.dur));
    return { x: p.from.x + (p.to.x - p.from.x) * f, y: p.from.y + (p.to.y - p.from.y) * f };
  }

  // The picture for a person or creature right now; `still` holds one frame.
  look(p) {
    const w = p.want;
    if (w.role === "agent") {
      const act = p.moving ? "walk" : { working: "work", blocked: "call", done: "call", idle: "sleep" }[w.status];
      return { name: `${w.kind}-${act}`, act };
    }
    const who = PEOPLE[w.kind], night = this.time === "night" && !w.busy;
    if (p.moving) return night && !this.sober && who.night === "drunk" ? { name: "drunk", act: "drunk" } : { name: w.kind, act: "walk" };
    if (night && p.place === "inn") return { name: who.night, act: who.night };
    if (!night && p.place === who.spot && who.job !== "guard") return { name: who.job, act: who.job };
    return { name: w.kind, act: "walk", still: true };
  }

  // Moves the story on. True when something must be drawn again.
  tick(now) {
    let changed = false;
    for (const p of this.people.values()) {
      const w = p.want, settled = w.role === "agent" && w.status !== "working";
      if (p.moving && now >= p.t0 + p.dur) {
        Object.assign(p, { moving: false, from: p.to, say: null });
        p.rest = settled ? Infinity : now + (w.role === "agent" ? 9000 + this.random() * 25000 : p.place === "inn" || p.place === PEOPLE[w.kind].spot ? 14000 + this.random() * 26000 : 4000 + this.random() * 8000);
        // Two people resting near each other have a word.
        if (w.role === "person" && !this.quiet && this.random() < 0.5) {
          const near = [...this.people.values()].find((q) => q !== p && q.home === p.home && q.want.role === "person" && !q.moving && Math.hypot(q.to.x - p.to.x, q.to.y - p.to.y) < 0.13);
          if (near) { p.say = this.pick(CHAT[this.time] ?? CHAT.day); p.sayUntil = now + 7000; p.left = near.to.x < p.to.x; near.left = !p.left; }
        }
        changed = true;
      } else if (!p.moving && now >= p.rest && !(this.still && w.role === "person")) {
        const place = this.goal(w), to = this.spot(w, place), here = this.position(p, now);
        const far = Math.hypot(to.x - here.x, to.y - here.y);
        if (far < 0.02) { p.rest = settled ? Infinity : now + 8000; if (p.place !== place) { p.place = place; changed = true; } continue; }
        const slow = this.time === "night" && w.role === "person" ? 0.7 : 1;
        Object.assign(p, { from: here, to, place, t0: now, dur: this.still ? 1 : (far * w.d / (SPEED * slow)) * 1000, left: to.x < here.x, moving: true, say: null });
        changed = true;
      } else if (p.say && now > p.sayUntil) { p.say = null; changed = true; }
    }
    return changed;
  }
}
