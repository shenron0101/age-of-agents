// Town life: who stops to talk with whom, and who comes to hear the old man's
// story. A person who is resting plays host; one or two who are free walk over
// and stand beside them, facing in. They speak in turn, laugh, and part.
import { CHATS, GREET, TALES, KIDS } from "./talk.js";
import { clear, hides } from "./towns.js";

export const TALKERS = new Set(["water", "traveller", "smith", "guard", "lady", "monk"]);
const REACH = 125; // how far somebody goes for a chat, in world units
const FLAT = 0.55;
const far = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) / FLAT);

export class Social {
  constructor(town) { this.town = town; this.scenes = []; this.due = new Map(); this.taleDue = new Map(); this.met = new Map(); this.next = Infinity; this.looked = 0; }

  // Is the tale being told there, and which line is he at?
  tale(home) { return this.scenes.find((s) => s.home === home && s.tale && s.on); }

  step(now) {
    let changed = false;
    this.next = Infinity;
    for (const s of [...this.scenes]) changed = this.play(s, now) || changed;
    if (now - this.looked >= 900 || now < this.looked) {
      this.looked = now;
      const homes = new Map();
      for (const p of this.town.people.values()) if (p.want.role === "person" && p.want.plan && !p.want.beat) (homes.get(p.home) ?? homes.set(p.home, []).get(p.home)).push(p);
      for (const [home, folk] of homes) { changed = this.greet(folk, now) || changed; changed = this.invite(home, folk, now) || changed; }
    }
    return changed;
  }

  free(p) { return TALKERS.has(p.want.kind) && !p.scene && !p.moving && !p.line?.length && !p.want.busy; }

  invite(home, folk, now) {
    const t = this.town, able = folk.filter((p) => this.free(p)), talkers = folk.filter((p) => TALKERS.has(p.want.kind));
    const here = this.scenes.filter((s) => s.home === home), plan = folk[0].want.plan;
    if (!this.due.has(home)) { this.due.set(home, now + 3000 + t.random() * 4000); this.taleDue.set(home, now + 12000 + t.random() * 25000); return false; }
    if (able.length < 1) return false;
    if (plan.tale && now >= this.taleDue.get(home) && !here.some((s) => s.tale)) {
      const spots = plan.tale.around.map(([x, y]) => ({ x, y })), cast = [];
      for (const p of able) { if (cast.length >= Math.ceil(talkers.length * 0.6)) break; const to = spots.find((q) => this.fits(p, q, [], false)); if (to) { spots.splice(spots.indexOf(to), 1); cast.push([p, to]); } }
      this.taleDue.set(home, now + (cast.length ? 70000 + t.random() * 50000 : 4000));
      if (cast.length) { this.open({ home, tale: true, lines: t.pick(TALES), host: null, cast: cast.map(([p]) => p) }, cast, now); return true; }
    }
    if (now < this.due.get(home) || here.filter((s) => !s.tale).length >= Math.max(1, Math.ceil(talkers.length / 3)) || able.length < 2) return false;
    this.due.set(home, now + 1500 + t.random() * 4000);
    const host = t.pick(able), guests = able.filter((p) => p !== host && far(p.to, host.to) * p.want.d < REACH).sort((a, b) => far(a.to, host.to) - far(b.to, host.to)).slice(0, 3);
    const cast = [], many = t.random() < 0.35 ? 2 : 1;
    while (guests.length && cast.length < many) {
      const g = guests.splice(Math.floor(t.random() * guests.length), 1)[0], to = this.beside(host, g, cast.map(([, q]) => q));
      if (to) cast.push([g, to]);
    }
    if (!cast.length) return false;
    const all = CHATS[t.time] ?? CHATS.day, first = t.pick(all), then = t.pick(all);
    this.open({ home, host, lines: then === first || t.random() < 0.3 ? first : [...first, ...then], cast: [host, ...cast.map(([g]) => g)] }, cast, now);
    return true;
  }

  open(s, walks, now) {
    Object.assign(s, { on: false, i: -1, began: now, turnAt: now + 45000 });
    this.scenes.push(s);
    if (s.host) Object.assign(s.host, { scene: s, rest: Infinity, say: null });
    for (const [p, to] of walks) {
      Object.assign(p, { scene: s, rest: Infinity, say: null, tries: 0 });
      if (far(p.to, to) < 0.004) { if (s.tale) p.left = p.want.plan.tale.teller[0] < p.to.x; continue; }
      p.line = this.town.way(p, to); Object.assign(p, { place: "scene", seat: null, end: to });
      this.town.go(p, now);
    }
  }

  // Room to stand there: open ground, in plain sight, and nobody on it.
  fits(p, q, also = [], sight = true) {
    const w = p.want, t = this.town, r = t.half(w), size = w.size / w.d;
    if (sight && Object.values(w.plan.pieces).some((k) => hides(k, q.x, q.y, size * 0.45, size * 0.75))) return false;
    if (also.some((o) => t.room(q, r, o, r) < 1.1)) return false;
    return t.near(w).every((o) => Math.min(t.room(q, r, o.end, o.r), t.room(q, r, o.to, o.r)) > 1.08);
  }
  beside(host, guest, taken) {
    const r = this.town.half(host.want), a = host.to, near = guest.to.x < a.x ? -1 : 1;
    for (const [dx, dy] of [[near, 0], [-near, 0], [near * 0.85, 0.42], [-near * 0.85, 0.42], [near * 0.6, -0.75], [-near * 0.6, -0.75]]) {
      const q = { x: a.x + dx * r * 2.9, y: a.y + dy * r * 2.9 * (dy < 0 ? 0.62 : 0.8) };
      if (clear(host.want.plan, [a.x, a.y], [q.x, q.y]) && this.fits(guest, q, taken)) return q;
    }
    return null;
  }

  // Moves one scene on. Those who lost their way are not waited for.
  play(s, now) {
    s.cast = s.cast.filter((p) => p.scene === s && this.town.people.get(p.key) === p);
    if (s.cast.length < (s.tale ? 1 : 2)) return this.close(s, now);
    if (!s.on) {
      const coming = s.cast.filter((p) => p.moving || p.line?.length), enough = s.cast.length - coming.length >= (s.tale ? 1 : 2);
      // Those who are there don't wait for ever: a story takes latecomers in, a chat goes on without them.
      if (coming.length && now < (enough ? s.began + 9000 : s.turnAt)) { this.next = Math.min(this.next, now + 400); return false; }
      if (!s.tale) for (const p of coming) p.scene = null;
      s.cast = s.cast.filter((p) => p.scene === s);
      if (s.cast.length < (s.tale ? 1 : 2)) return this.close(s, now);
      s.on = true; s.turnAt = now;
      if (!s.tale) for (const p of s.cast) { // face the others
        const others = s.cast.filter((q) => q !== p), x = others.reduce((n, q) => n + q.to.x, 0) / others.length;
        p.left = x < p.to.x;
      }
    }
    if (now < s.turnAt) { this.next = Math.min(this.next, s.turnAt); return false; }
    s.i++;
    for (const p of s.cast) { p.speaks = false; p.laughs = false; p.say = null; }
    if (s.i > s.lines.length) return this.close(s, now);
    if (s.i === s.lines.length) { for (const p of s.cast) p.laughs = true; s.turnAt = now + 2600; }
    else {
      const line = s.lines[s.i], quiet = this.town.quiet, long = 2300 + line.length * 48;
      s.turnAt = now + long;
      s.line = quiet ? null : line;
      if (!s.tale) { const p = s.cast[s.i % s.cast.length]; p.speaks = true; if (!quiet) { p.say = line; p.sayUntil = now + long; } }
    }
    this.next = Math.min(this.next, s.turnAt);
    return true;
  }

  close(s, now) {
    this.scenes = this.scenes.filter((o) => o !== s);
    for (const p of s.cast) if (p.scene === s) Object.assign(p, { scene: null, speaks: false, laughs: false, say: null, rest: now + 600 + this.town.random() * 5000 });
    return true;
  }

  // A word in passing, between people who meet on their way.
  greet(folk, now) {
    if (this.town.quiet) return false;
    let said = false;
    for (let i = 0; i < folk.length; i++) for (let j = 0; j < i; j++) {
      const p = folk[i], q = folk[j], kids = p.want.kind === "girl" && q.want.kind === "boy" || p.want.kind === "boy" && q.want.kind === "girl";
      if (p.scene || q.scene || p.say || q.say || !(p.moving || q.moving) || !(kids || (TALKERS.has(p.want.kind) && TALKERS.has(q.want.kind)))) continue;
      const key = `${p.key}|${q.key}`;
      if (now - (this.met.get(key) ?? -1e9) < (kids ? 15000 : 45000) || far(this.town.position(p, now), this.town.position(q, now)) > 0.075) continue;
      this.met.set(key, now);
      const who = p.moving ? p : q;
      who.say = this.town.pick(kids ? KIDS : GREET[this.town.time] ?? GREET.day); who.sayUntil = now + 2600; said = true;
    }
    return said;
  }
}
