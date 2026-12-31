// Everything outside the towns: river foam, travellers, drunks, birds, music.
// It all moves one step per beat, together: one redraw carries the whole world
// for BEAT ms while the native transitions do the moving.
import { RIVERS, BRIDGES, ROADS, INN, route, resample } from "./roads.js";
import { TILE, hash } from "./world.js";

export const BEAT = 3000;
const PACE = 50; // world units a traveller covers in a beat
const DRIFT = 44; // and the river

const memo = new Map();
const once = (key, make) => { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); };
const mirror = (flip, x) => (flip ? TILE.w - x : x);
const riverPoints = (terrain) => once(`r${terrain}`, () => resample(RIVERS[terrain], DRIFT));

export class Wild {
  constructor(random = Math.random) { this.random = random; this.beat = 0; this.walkers = []; this.flock = null; this.nextFlock = 3; this.serial = 0; }
  pick(list) { return list[Math.floor(this.random() * list.length)]; }

  // Patches of foam for one tile. A patch keeps its id as it is carried down.
  foam(tile) {
    const pts = riverPoints(tile.terrain), out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const id = i - this.beat, h = hash(`f${id}`), a = pts[i], b = pts[i + 1];
      const across = ((h % 100) / 100 - 0.5) * 30, len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
      const dx = tile.flip ? a[0] - b[0] : b[0] - a[0];
      const angle = ((Math.round(Math.atan2(b[1] - a[1], dx) / (Math.PI / 12)) % 12) + 12) % 12;
      out.push({ id: `${tile.index}~${id}`, x: tile.x + mirror(tile.flip, a[0] + nx * across), y: tile.y + a[1] + ny * across, look: ((h >>> 7) % 3), angle, size: 54 + ((h >>> 10) % 26), end: i === 0 || i === pts.length - 2 || BRIDGES[tile.terrain].some((q) => Math.hypot(q[0] - a[0], q[1] - a[1]) < 48) });
    }
    return out;
  }

  // towns: { [tile index]: Set of occupied clearing numbers }
  step({ land, towns, night, travellers, birds, every = 60, flock = 5 }) {
    this.beat++;
    const settled = land.tiles.filter((t) => t.terrain < 3 && (t.index === 0 || towns[t.index]?.size));
    this.walkers = this.walkers.filter((w) => settled.some((t) => t.index === w.tile) && w.night === night && travellers);
    if (travellers) for (const t of settled) {
      const mine = this.walkers.filter((w) => w.tile === t.index).length;
      if (mine < (night ? 4 : 3) && this.random() < 0.5) this.walkers.push(this.depart(t, night, mine));
    }
    for (const w of this.walkers) {
      if (w.wait > 0) { w.wait--; if (w.wait === 0) this.onward(w, towns); continue; }
      if (this.crowded(w)) { w.held = (w.held ?? 0) + 1; continue; } // let the one in front get on
      w.held = 0;
      if (w.i < w.line.length - 1) { const x = w.line[w.i][0]; w.i++; w.left = w.line[w.i][0] < x; if (w.i === w.line.length - 1) w.wait = 2 + Math.floor(this.random() * 4); }
    }
    this.walkers = this.walkers.filter((w) => !w.gone);

    this.nextFlock = Math.min(this.nextFlock, this.beat + this.gap(every, 1)); // the setting was turned up
    if (this.flock) {
      if (night || this.beat > this.flock.born + 6) this.flock = null;
    } else if (birds && !night && this.beat >= this.nextFlock) {
      const left = this.random() < 0.5; // flying towards the left
      this.flock = { id: ++this.serial, born: this.beat, left, y: 0.15 + this.random() * 0.6, drop: this.random() * 0.2 - 0.05, birds: Array.from({ length: Math.max(1, Math.round(flock * (0.6 + 0.8 * this.random()))) }, (_, i) => ({ dx: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 26 + this.random() * 10, dy: Math.ceil(i / 2) * 17 + this.random() * 8 })) };
      this.nextFlock = this.beat + this.gap(every, this.random());
    }
  }

  // Would the next step land on another traveller? Nobody waits for ever.
  crowded(w) {
    const n = w.line[w.i + 1];
    if (!n || (w.held ?? 0) > 4) return false;
    return this.walkers.some((o) => o !== w && o.tile === w.tile && !(o.wait > 0) && Math.hypot(o.line[o.i][0] - n[0], (o.line[o.i][1] - n[1]) / 0.6) < (w.kind === "cart" || o.kind === "cart" ? 34 : 17));
  }

  // Beats until the next flock: from half to one and a half times the wish.
  gap(every, luck) { return Math.max(1, Math.round((every * 1000 / BEAT) * (0.5 + luck))); }

  // Where people may be heading: towns that are there, and the taverns.
  goals(tile, towns) {
    const road = ROADS[tile < 1 ? 1 : 2];
    return Object.keys(road.at).filter((n) => n in road.inns || towns?.[tile]?.has(road.town[n]));
  }

  depart(t, night, n) {
    const w = { id: ++this.serial, tile: t.index, terrain: t.terrain, x: t.x, y: t.y, night, kind: night ? (n % 4 === 3 ? "watchman" : n % 4 === 2 ? "maid" : "drunk") : this.pick(["cart", "pilgrim", "traveller", "water"]), wait: 1, line: [[0, 0]], i: 0, left: true };
    w.at = this.pick(Object.keys(ROADS[t.terrain].inns));
    w.line = [ROADS[t.terrain].at[w.at]];
    return w;
  }

  onward(w, towns) {
    const goals = this.goals(w.tile, towns).filter((g) => g !== w.at);
    // Drunks mostly wander out of the tavern and back in again.
    const to = w.kind === "drunk" && w.home === undefined ? this.pick(goals) : w.kind === "drunk" ? w.home : this.pick(goals);
    if (w.kind === "drunk") w.home = w.home === undefined ? w.at : undefined;
    const line = to && to !== w.at ? route(w.terrain, w.at, to) : null;
    if (!line) { w.gone = true; return; }
    w.line = resample(line, w.kind === "drunk" ? PACE * 0.6 : w.kind === "cart" ? PACE * 1.3 : PACE);
    if (w.kind === "drunk") w.line = w.line.map((p, i) => (i && i < w.line.length - 1 ? [p[0] + (this.random() - 0.5) * 26, p[1] + (this.random() - 0.5) * 16] : p));
    else { // keep to the right, so those coming the other way pass by
      const l = w.line, lane = w.kind === "cart" ? 10 : 11;
      w.line = l.map((p, i) => { if (!i || i === l.length - 1) return p; const dx = l[i + 1][0] - l[i - 1][0], dy = l[i + 1][1] - l[i - 1][1], n = Math.hypot(dx, dy) || 1; return [p[0] - (dy / n) * lane, p[1] + (dx / n) * lane * 0.7]; });
    }
    Object.assign(w, { i: 0, at: to, wait: 0 });
  }

  // Performers outside a roadside tavern after dark.
  revellers(tile, name) {
    const [x, y] = ROADS[tile.terrain].inns[name], h = hash(`${tile.index}${name}`);
    const acts = [["bard", -0.36, 0.24], ["couple", -0.12, 0.36], [h % 2 ? "jig" : "sing", 0.16, 0.35], ["sit", 0.33, 0.24]];
    return acts.map(([act, dx, dy]) => ({ id: `${tile.index}${name}${act}`, act, x: tile.x + x + dx * INN, y: tile.y + y + dy * INN, left: act === "bard" ? false : h % 3 > 0 }));
  }
}
