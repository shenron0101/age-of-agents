// Age of Agents: the spaces of this window as settlements on a map.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, panes, exec, hc, run, theme, settings, shared, setShared, layoutOptions, props, window, readTextFile, appHome, openOverlay, closeOverlay, checking, nextCommand } from "herdr";
import { TILE, assign, invite, place, shape, hash } from "./world.js";
import { STAGES, stageFor, measure, readGit } from "./growth.js";
import { SETTLEMENTS, CREATURES, PEOPLE, PERSON, UNIT, SINGS, PERIOD, FRAMES } from "./art.js";
import { flipbook, still } from "./sprite.js";
import { Town } from "./actors.js";
import { Wild, BEAT } from "./wild.js";
import { ROADS, INN, lanterns } from "./roads.js";
import { timeOf } from "./daytime.js";
import { resolve, live } from "./settings.js";
import { Panel, PANEL } from "./panel.js";
import { fresh, choose, stored, readMarket } from "./jokes.js";

const ART = "mods/age-of-agents/art/";
const GLIDE = 450;
const INK = "#14110ee6", PARCHMENT = "#e4d8bd", EDGE = "#6b5a3c";
const LIGHT = { working: "#e0a33e", blocked: "#d8452e", done: "#7fb069", idle: "#8b8f97" };
const SAYS = { working: "at work", blocked: "needs you", done: "finished", idle: "asleep" };
const KINDS = Object.keys(PEOPLE);
const LANTERNS = { 1: lanterns(1), 2: lanterns(2), 3: lanterns(3) };
let fullSeen = 0; // when a full-window map last ticked: the panel's rests meanwhile
const DUSK = 900; // the light changes behind a veil: this long down, then up
const gitWish = (set) => JSON.stringify([set.base, set.mine, set.noMerges]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export default class AgeOfAgents extends View {
  init(_props, cx) {
    if (props()?.show === "settings") { this.sub = new Panel(() => live.config ?? {}); this.sub.init(cx); return; }
    this.size = { width: 420, height: 800 };
    this.cam = null; // { x, y: the world point in the middle, s: px per world unit }
    this.git = live.git; // space id -> readGit() or null
    this.town = new Town();
    this.wild = new Wild();
    this.beatAt = 0;
    this.thrift = 0; // 0: everything; 1: less foam; 2: no foam or revellers; 3: no lanterns either
    this.epoch = 0; // bumped when the scale changes: walkers start afresh from where they are
    this.config = live.config ?? {};
    this.set = resolve(this.config, layoutOptions(), shared("aoa.settings"));
    this.lines = {};
    this.full = !!props()?.full;
    if (checking()) return;
    cx.spawn(async (cx) => {
      try { this.config = JSON.parse(await readTextFile(`${appHome()}/mods/age-of-agents/config.json`) ?? "{}"); }
      catch (e) { console.log(`age-of-agents: config.json: ${e}`); }
      live.config = this.config;
      await this.refresh(cx);
    });
    if (this.full) fullSeen = Date.now();
    cx.timer.every(20000, (cx) => { if (this.awake()) this.refresh(cx); });
    cx.timer.every(500, (cx) => {
      if (this.full) fullSeen = Date.now();
      if (this.awake() && this.town.tick(Date.now())) cx.notify();
    });
    cx.timer.every(3000, (cx) => { if (this.awake() && this.set.lastLine && this.street()) this.listen(cx); });
    cx.timer.every(BEAT, (cx) => this.step(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (this.covered()) continue; // both maps hear every command
        if (c === "expand") this.expand();
        if (c === "home") { this.goHome(); this.glide(cx); }
        if (c === "far") { this.goFar(); this.glide(cx); }
        if (c === "light") this.flipTime(cx);
        if (c === "settings") this.openSettings();
        if (c === "joke") this.tell(this.cam, cx);
        if (c === "visit") { const s = spaces().find((x) => x.active); if (s) this.visit(s, cx); }
      }
    });
  }

  awake() { return !!window()?.visible && (this.full || !this.covered()); }
  covered() { return !this.full && Date.now() - fullSeen < 1500; }

  // ---- data ----

  folder(s) {
    const tab = s.tabs.find((t) => t.active) ?? s.tabs[0];
    return panes().find((p) => p.tab === tab?.id && p.cwd)?.cwd || s.folder;
  }

  async refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    const want = this.set, asked = gitWish(want);
    try {
      for (const s of spaces()) {
        const cwd = this.folder(s);
        if (!cwd) { this.git[s.id] = null; continue; }
        try { this.git[s.id] = await readGit(exec, cwd, s.machine, want.base || null, want); }
        catch { /* the machine is away: keep what was known */ }
      }
    } finally { this.busy = false; }
    this.askedGit = asked;
    cx.notify();
    if (gitWish(this.set) !== asked) await this.refresh(cx); // changed meanwhile
  }

  // The last line each visible agent wrote, for the street-level bubbles.
  listen(cx) {
    if (this.listening) return;
    this.listening = true;
    cx.spawn(async (cx) => {
      try {
        const next = {};
        for (const a of agents().slice(0, 12)) {
          const r = await hc(["read", a.address, "--lines", "30"]);
          const text = r.stdout.split("\n").map((l) => l.replace(/[│┃╭╮╰╯─━▌▐█>❯]/g, "").trim()).filter((l) => /\p{L}{3}/u.test(l));
          next[a.address] = text.filter((l) => !/^\[hc\]|shortcuts|bypass|auto mode|tokens|esc to/i.test(l)).at(-1) ?? "";
        }
        if (JSON.stringify(next) !== JSON.stringify(this.lines)) { this.lines = next; cx.notify(); }
      } catch (e) { console.log(`age-of-agents: ${e}`); } finally { this.listening = false; }
    });
  }

  stage(s) {
    const info = this.git[s.id];
    if (!info) return { name: "camp", count: 0, info: null };
    const m = measure(info, this.set.growth);
    const limits = this.set.limits[m.kind];
    return { name: STAGES[stageFor(m.count, limits)], count: m.count, kind: m.kind, info };
  }

  // ---- day and night, and the world outside the towns ----

  wantedTime(pressed = shared("aoa.time")) { return timeOf(this.set.time, pressed, new Date(), [this.set.dayFrom, this.set.dayTo]); }

  // The button turns the light over; back where the clock is, the clock rules again.
  flipTime(cx) {
    const time = this.time === "day" ? "night" : "day";
    setShared("aoa.time", this.wantedTime(null) === time ? null : { over: this.set.time, time });
    cx.notify();
  }

  turn(cx) {
    this.veil = true;
    cx.timer.after(0, (cx) => cx.notify());
    cx.timer.after(DUSK, (cx) => { this.time = this.wantedTime(); this.veil = false; cx.notify(); });
  }

  step(cx) {
    const on = this.set;
    if (!this.awake() || !this.land || this.gliding || on.motion === "still" || (!(on.rivers && on.motion === "full") && !on.travellers && !on.birds)) return;
    const towns = {};
    for (const slot of Object.values(this.slots)) (towns[Math.floor(slot / 5)] ??= new Set()).add(slot % 5);
    this.towns = towns;
    this.wild.step({ land: this.land, towns, night: this.time === "night", travellers: on.travellers, birds: on.birds, every: on.birdEvery, flock: on.flock });
    this.beatAt = Date.now();
    cx.notify();
  }

  // ---- jokes ----

  // A new one at a point of the world. Live market first; the stored hundred
  // when it doesn't answer within two seconds.
  tell(point, cx) {
    if (!this.set.jokes) return;
    const on = this.set;
    const mine = (this.jokeId = (this.jokeId ?? 0) + 1), at = { x: point.x, y: point.y };
    cx.spawn(async (cx) => {
      const now = Date.now();
      if (on.market === "live" && !this.asking && now - (this.askedAt ?? 0) > (this.market ? 300000 : 60000)) {
        this.askedAt = now;
        this.asking = readMarket(fetch).then((m) => { this.market = m; }, () => { this.market = null; }).finally(() => { this.asking = null; });
      }
      if (this.asking) await Promise.race([this.asking, new Promise((done) => cx.timer.after(2000, done))]);
      if (mine !== this.jokeId) return;
      const { text, heard } = choose(on.market === "live" && this.market && !this.asking ? fresh(this.market) : stored(), shared("aoa.heard") ?? []);
      setShared("aoa.heard", heard);
      this.joke = { ...at, text, id: mine };
      cx.notify();
      cx.timer.after(on.jokeSecs * 1000, (cx) => { if (this.joke?.id === mine) { this.joke = null; cx.notify(); } });
    });
  }

  // ---- camera ----

  at(id) { return place(this.slots[id], this.land.cols); }
  cover() { return Math.max(this.size.width / this.land.w, this.size.height / this.land.h); } // land fills the panel
  farthest() { return Math.min(this.size.width / this.land.w, this.size.height / this.land.h) * 0.8; } // all of it, ringed by cloud
  street() { return this.cam && this.cam.s > this.closeUp() * 0.62; }
  closeUp() { return Math.min(this.size.width, this.size.height) / 270; }

  // The active settlement with its neighbours, land from edge to edge.
  goHome() {
    const s = spaces().find((x) => x.active) ?? spaces()[0];
    const at = s && this.slots[s.id] !== undefined ? this.at(s.id) : { x: this.land.w / 2, y: this.land.h / 2 };
    this.cam = { ...at, s: this.cover() * 1.35 };
    this.bound(0);
  }

  goFar() { this.cam = { x: this.land.w / 2, y: this.land.h / 2, s: this.farthest() }; }

  // Keeps the view over the land, plus a margin of cloud when wandering.
  bound(margin = 110) {
    const c = this.cam, { w, h } = this.land;
    c.s = clamp(c.s, this.farthest(), Math.max(this.cover(), this.closeUp() * 2.4));
    const hold = (v, half, size) => (size + margin * 2 <= half * 2 ? size / 2 : clamp(v, half - margin, size + margin - half));
    c.x = hold(c.x, this.size.width / 2 / c.s, w);
    c.y = hold(c.y, this.size.height / 2 / c.s, h);
  }

  zoomAt(factor, px, py) {
    const c = this.cam, before = c.s;
    c.s *= factor;
    this.bound();
    const dx = px - this.size.width / 2, dy = py - this.size.height / 2;
    c.x += dx / before - dx / c.s;
    c.y += dy / before - dy / c.s;
    this.bound();
  }

  // The scale changed: walkers restart from where they stand, then walk on.
  rescaled(cx) {
    this.epoch++;
    this.snap = true;
    this.settle?.cancel?.();
    const mine = this.epoch;
    cx.timer.after(60, (cx) => { if (mine === this.epoch) { this.snap = false; cx.notify(); } });
    cx.notify();
  }

  glide(cx) {
    this.bound();
    this.gliding = true;
    cx.notify();
    const mine = (this.glideId = (this.glideId ?? 0) + 1);
    cx.timer.after(GLIDE + 40, (cx) => { if (mine === this.glideId) { this.gliding = false; this.rescaled(cx); } });
  }

  visit(s, cx) {
    this.cam = { ...this.at(s.id), s: this.closeUp() * (UNIT / SETTLEMENTS[this.stages[s.id].name].d) };
    this.glide(cx);
  }

  expand() {
    if (this.full) { fullSeen = 0; closeOverlay(props().overlay); }
    else openOverlay({ mod: "age-of-agents", kind: "dialog", width: 0.96, height: 0.94, frame: "none", props: { full: true } });
  }

  // ---- who is where ----

  gather(list, now) {
    const home = new Map();
    for (const s of list) for (const t of s.tabs) home.set(t.id, s.id);
    const towns = Object.fromEntries(list.map((s) => [s.id, SETTLEMENTS[this.stages[s.id].name]]));
    const wanted = [];
    const seen = new Set();
    const map = { claude: "dragon", ...this.config.creatures };
    for (const a of agents()) {
      if (!towns[a.space]) continue;
      seen.add(a.address);
      const id = `${a.app ?? ""} ${a.program?.key ?? ""}`.toLowerCase();
      const kind = Object.entries(map).find(([k]) => id.split(/[^a-z0-9]+/).includes(k))?.[1] ?? this.config.other_creature ?? "fox";
      wanted.push({ key: a.address, role: "agent", kind: CREATURES[kind] ? kind : "fox", status: a.status, home: a.space, spots: towns[a.space].spots, d: towns[a.space].d, pane: a.pane, title: a.title, name: a.program?.name ?? a.app });
    }
    for (const p of panes()) {
      const s = home.get(p.tab);
      if (!p.terminal || seen.has(p.terminal) || p.status || !towns[s]) continue;
      wanted.push({ key: p.terminal, role: "person", kind: KINDS[hash(p.terminal) % 4], status: "idle", busy: !p.program?.shell, home: s, spots: towns[s].spots, d: towns[s].d, pane: p.pane, title: p.title, name: p.program?.name });
    }
    let extra = this.set.folk;
    for (const s of list) {
      const n = Math.min(extra, Math.round([1, 2, 4, 4, 4][STAGES.indexOf(this.stages[s.id].name)] * Math.max(1, this.set.folk / 14)));
      extra -= n;
      for (let i = 0; i < n; i++) wanted.push({ key: `folk-${s.id}-${i}`, role: "person", kind: KINDS[(hash(s.id) + i) % 4], status: "idle", home: s.id, spots: towns[s.id].spots, d: towns[s.id].d });
    }
    this.town.sync(wanted, now, this.time, this.set);
  }

  // ---- drawing ----

  // Two staggered rings of cloud banks along the edge of the land.
  clouds(land) {
    const key = `${land.cols}x${land.rows}`;
    if (this.ring?.key === key) return this.ring.list;
    const list = [];
    const along = (length, make) => { const n = Math.ceil(length / 105); for (let i = 0; i <= n; i++) make((i / n) * length, i); };
    const add = (x, y) => {
      const h = hash(`${list.length}-${key}`), w = 460 + (h % 160);
      list.push({ id: list.length, x: x + ((h >> 4) % 60) - 30, y: y + ((h >> 9) % 60) - 30, w, h: w * 0.62, art: h % 4 });
    };
    along(land.w, (x) => { add(x, -85); add(x, land.h + 85); });
    along(land.h, (y) => { add(-120, y); add(land.w + 120, y); });
    return (this.ring = { key, list }).list;
  }

  // Herdr cuts off a redraw that takes too long (somewhere past 40 ms) and
  // shows an error. When time runs short, details are left out: for this frame,
  // and then steadily for a while, so nothing blinks on a busy computer.
  spare() {
    if (Date.now() - this.began < 26) return true;
    if (!this.short) { this.short = true; this.thrift = Math.min(3, this.thrift + 1); this.thriftUntil = Date.now() + 45000; }
    return false;
  }

  lit(name) { return `${ART}${this.time}/${name}.webp`; }

  // A picture standing in the world, from its top left corner.
  prop(id, x, y, w, h, path) {
    const z = this.cam.s, move = { duration: this.gliding ? GLIDE : 0, easing: "ease-in-out" };
    return div().id(id).absolute().left(x * z).top(y * z).w(w * z).h(h * z)
      .transition("left", move).transition("top", move).transition("width", move).transition("height", move)
      .overflow_hidden().child(div().absolute().inset(-1).child(image(path).id(`${id}-${path}`).size_full())); // the rim of a picture can show a stray line
  }

  // Something carried one step per beat. `p` is where it will be at the next beat.
  carried(id, x, y, size, lift = 0.5) {
    const z = this.cam.s, was = (this.trail ??= new Map()).get(id), now = Date.now();
    let leg = was;
    if (!was || was.x !== x || was.y !== y) this.trail.set(id, (leg = { x, y, from: was ?? { x, y }, t0: this.beatAt }));
    leg.seen = this.wild.beat;
    const left = Math.max(0, leg.t0 + BEAT - now), f = 1 - left / BEAT;
    if (leg.epoch !== this.epoch || leg.moveFor !== leg.t0) { if (!this.snap) { leg.epoch = this.epoch; leg.moveFor = leg.t0; leg.move = { duration: Math.max(1, left), easing: "linear" }; } }
    const px = this.snap ? leg.from.x + (x - leg.from.x) * f : x, py = this.snap ? leg.from.y + (y - leg.from.y) * f : y;
    const move = this.snap ? { duration: 0 } : leg.move;
    return div().id(`${id}-${this.epoch}`).absolute().w(size * z).h(size * z).left((px - size / 2) * z).top((py - size * lift) * z)
      .transition("left", move).transition("top", move);
  }

  // Sizes in world units, as set in the panel.
  tall() { return UNIT * PERSON * this.set.persons / 100; }
  beast(kind) { return UNIT * CREATURES[kind] * this.set.animals / 100; }

  puppet(id, name, act, left, frozen) {
    const side = left ? "" : "r", frames = FRAMES[name] ?? [0, 1, 2, 3];
    const paths = frames.map((k) => this.lit(`${name}-${side}${k}`));
    const calm = this.set.motion === "still" || (this.set.motion === "calm" && !/^(dragon|bear|tiger|fox)-/.test(name));
    return frozen || calm ? still(paths[1], `${id}-still${side}${this.time}`) : flipbook(`${id}-${name}${side}${this.time}`, paths, PERIOD[act] ?? PERIOD.walk);
  }

  // Two notes bobbing over somebody's head, out of step with each other.
  notes(id, px) {
    if (!this.set.notes || this.set.motion !== "full") return [];
    const h = hash(id), size = clamp(px * 0.3, 8, 22);
    return ["♪", "♫"].map((note, i) => div().id(`${id}-note${i}`).absolute().left(px * (i ? 0.66 : 0.2)).top(-px * 0.1).text_size(size).text_color(i ? "#f0c66e" : "#e8dcc0")
      .loop("top", { from: px * 0.12, to: -px * 0.32, period: 2300 + (h % 5) * 170 + i * 640 }).loop("opacity", { from: 1.3, to: -0.3, period: 2300 + (h % 5) * 170 + i * 640 }).child(note));
  }

  // Clicking something out in the world.
  jest(el, x, y) {
    return el.cursor_pointer().on_click((_e, cx) => { if (this.dragged) return; cx.stop_propagation(); this.tell({ x, y }, cx); });
  }

  outdoors(world, tiles, seen) {
    const night = this.time === "night", on = this.set, z = this.cam.s;
    if (on.rivers && on.motion === "full") for (const t of tiles) for (const f of this.wild.foam(t)) {
      if (!seen(f.x, f.y, 90) || ((z < 0.45 || this.thrift) && f.look > 0)) continue;
      if (this.thrift > 1 || !this.spare()) break;
      world.child(this.carried(`foam-${f.id}`, f.x, f.y, f.size).opacity(f.end ? 0 : 0.85).transition("opacity", { duration: BEAT, easing: "linear" })
        .child(image(this.lit(`foam-${f.look}-${f.angle}`)).id(`foam-${f.id}-${f.angle}${this.time}`).size_full()));
    }
    const posts = [];
    if (on.lanterns && this.thrift < 3) for (const t of tiles) LANTERNS[t.terrain].forEach(([lx, y], i) => { const at = { id: `${t.index}-${i}`, x: t.x + (t.flip ? TILE.w - lx : lx), y: t.y + y }; if (seen(at.x, at.y, 60)) posts.push(at); });
    if (night) for (const p of posts) {
      if (!this.spare()) break;
      const el = this.prop(`pool-${p.id}`, p.x - 62, p.y - 62, 124, 124, `${ART}pool.webp`);
      if (on.motion === "full") el.loop("opacity", { from: 0.62, to: 1, period: 900 + (hash(p.id) % 9) * 210 });
      world.child(el);
    }
    for (const p of posts) if (this.spare()) world.child(this.prop(`lantern-${p.id}`, p.x - 19, p.y - 37, 38, 38, this.lit(night ? "lantern-on" : "lantern-off")));
    for (const t of tiles) for (const [name, [ix, iy]] of Object.entries(ROADS[t.terrain].inns)) {
      const x = t.x + ix, y = t.y + iy, id = `${t.index}${name}`;
      if (!seen(x, y, INN)) continue;
      if (night) world.child(this.prop(`inn-glow-${id}`, x - INN * 0.85, y - INN * 0.75, INN * 1.7, INN * 1.7, `${ART}glow.webp`).opacity(0.75));
      world.child(this.jest(this.prop(`inn-${id}`, x - INN / 2, y - INN / 2, INN, INN, this.lit("tavern-1")), x, y - INN * 0.25));
      if (night && on.revelry && this.tall() * z > 13 && this.thrift < 2 && this.spare()) for (const r of this.wild.revellers(t, name)) {
        const size = this.tall(), px = size * z;
        world.child(this.jest(div().id(`rev-${r.id}-${this.epoch}`).absolute().left((r.x - size / 2) * z).top((r.y - size * 0.82) * z).size(px), r.x, r.y - size)
          .child(this.puppet(`rev-${r.id}`, r.act, r.act, r.left)).children(SINGS.has(r.act) && px > 14 ? this.notes(`rev-${r.id}`, px) : []));
      }
    }
  }

  travellers(world, seen) {
    for (const w of this.wild.walkers) {
      const [lx, ly] = w.line[w.i], x = w.x + lx, y = w.y + ly, size = this.tall() * (w.kind === "cart" ? 2 : 1);
      if (!seen(x, y, 120) || !this.spare()) continue;
      const inside = w.wait > 0, id = `way-${w.id}`;
      const el = this.carried(id, x, y, size, 0.85).opacity(inside ? 0 : 1).transition("opacity", { duration: 700, easing: "linear" }).child(this.puppet(id, w.kind, w.kind, w.left));
      if (w.kind === "drunk" && size * this.cam.s > 14) el.children(this.notes(id, size * this.cam.s));
      world.child(inside ? el : this.jest(el, x, y - size));
    }
  }

  // Crows cross the view itself, high above the land.
  crows(W, H) {
    const f = this.wild.flock;
    if (!f) return [];
    const k = (this.wild.beat - f.born) / 5, x = f.left ? W + 90 - (W + 300) * k : -90 + (W + 300) * k, y = H * (f.y + f.drop * k);
    const size = clamp(30 * this.cam.s, 20, 54), move = { duration: BEAT, easing: "linear" };
    return f.birds.map((b, i) => div().id(`crow-${f.id}-${i}`).absolute().left(x + b.dx * size / 26).top(y + b.dy * size / 26).size(size)
      .transition("left", move).transition("top", move).cursor_pointer()
      .on_click((_e, cx) => { if (this.dragged) return; cx.stop_propagation(); this.tell({ x: this.cam.x, y: this.cam.y }, cx); })
      .child(this.puppet(`crow-${f.id}-${i}`, "crow", "crow", f.left)));
  }

  bubble(W, H) {
    const j = this.joke, z = this.cam.s, wide = Math.min(250, W - 24);
    if (!j || this.gliding) return null;
    const x = clamp(W / 2 + (j.x - this.cam.x) * z, wide / 2 + 12, W - wide / 2 - 12), y = clamp(H / 2 + (j.y - this.cam.y) * z, 110, H - 20);
    return v_flex().id(`joke-${j.id}`).absolute().left(x - wide / 2).bottom(H - y + 6).w(wide).items_center().cursor_pointer()
      .on_click((_e, cx) => { cx.stop_propagation(); this.joke = null; cx.notify(); })
      .child(div().max_w(wide).px(12).py(8).rounded(9).bg("#efe4c8").border(1.5).border_color("#4a3a22").text_size(12).line_height(1.35).text_color("#2a2013").child(j.text))
      .child(div().text_size(13).line_height(0.7).text_color("#efe4c8").child("▼"));
  }

  settlement(s, active) {
    const art = SETTLEMENTS[this.stages[s.id].name], at = this.at(s.id), z = this.cam.s;
    const d = art.d * z, hovered = this.hover === s.id;
    const move = { duration: this.gliding ? GLIDE : 0, easing: "ease-in-out" };
    const box = (el, path) => el.child(image(ART + path).id(`img-${s.id}-${path}`).size_full());
    return div().id(`town-${s.id}`).absolute().left(at.x * z - d / 2).top(at.y * z - d / 2).w(d).h(d)
      .transition("left", move).transition("top", move).transition("width", move).transition("height", move)
      .child(box(div().absolute().inset_0(), `${this.time}/${art.img}${d > 420 ? "" : "-small"}.webp`))
      .when(this.stages[s.id].info?.dirty, (el) => el.child(box(div().id(`works-${s.id}`).absolute().left(d * 0.73).top(d * 0.36).size(d * 0.15), `${this.time}/scaffold.webp`)))
      .child(box(div().id(`ring-${s.id}`).absolute().inset_0().opacity(hovered ? 1 : active ? 0.32 : 0).transition("opacity", 140), `${art.img}-outline.webp`))
      .child(div().id(`hit-${s.id}`).absolute().left(d * 0.08).top(d * 0.16).w(d * 0.84).h(d * 0.7).cursor_pointer()
        .on_hover((on, cx) => { this.hover = on ? s.id : this.hover === s.id ? null : this.hover; cx.notify(); })
        .on_click((_e, cx) => {
          if (this.dragged) return;
          run("space.select", { id: s.id });
          this.visit(s, cx);
          this.tell({ x: at.x, y: at.y - art.d * 0.2 }, cx);
        }));
  }

  label(s, active) {
    const st = this.stages[s.id], art = SETTLEMENTS[st.name], at = this.at(s.id), z = this.cam.s;
    const wide = 190, detail = this.hover === s.id || this.street();
    const about = st.info ? `${st.info.branch} · ${st.count} commit${st.count === 1 ? "" : "s"}${st.info.dirty ? ` · ${st.info.dirty} changed` : ""}` : "no git repository";
    return v_flex().id(`label-${s.id}`).absolute().left(at.x * z - wide / 2).top((at.y + art.d * 0.36) * z).w(wide).items_center()
      .child(v_flex().items_center().max_w(wide).px(8).py(2).rounded(3).bg(INK).border(1).border_color(active ? "#c9a55c" : EDGE)
        .child(h_flex().gap(5).items_center().max_w(wide - 18)
          .when(s.status, (el) => el.child(div().size(6).flex_none().rounded(3).bg(LIGHT[s.status])))
          .child(div().truncate().text_size(11.5).font_semibold().text_color(PARCHMENT).child(s.name)))
        .when(detail, (el) => el.child(div().max_w(wide - 18).truncate().text_size(9.5).text_color("#a89c82").child(`${st.name} · ${about}`))));
  }

  person(p, now) {
    const w = p.want, at = this.at(w.home), z = this.cam.s;
    const px = (w.role === "agent" ? this.beast(w.kind) : this.tall()) * z;
    const here = this.snap ? this.town.position(p, now) : p.to;
    const X = (at.x + (here.x - 0.5) * w.d) * z, Y = (at.y + (here.y - 0.5) * w.d) * z;
    const look = this.town.look(p);
    const id = `who-${w.key}-${this.epoch}`;
    const move = { duration: this.snap || !p.moving ? 0 : Math.max(1, p.t0 + p.dur - now), easing: "linear" };
    if (p.moving && !this.snap) { if (p.leg?.t0 !== p.t0 || p.leg.epoch !== this.epoch) p.leg = { t0: p.t0, epoch: this.epoch, move }; }
    const el = div().id(id).absolute().w(px).h(px).left(X - px / 2).top(Y - px * 0.82)
      .transition("left", p.leg && p.moving && !this.snap ? p.leg.move : move).transition("top", p.leg && p.moving && !this.snap ? p.leg.move : move)
      .child(this.puppet(id, look.name, look.act, p.left, look.still));
    if (SINGS.has(look.name) && px > 14) el.children(this.notes(id, px));
    el.cursor_pointer().on_click((_e, cx) => {
      if (this.dragged) return;
      cx.stop_propagation();
      const spot = this.town.position(p, Date.now());
      this.tell({ x: at.x + (spot.x - 0.5) * w.d, y: at.y + (spot.y - 0.5) * w.d - px / z }, cx);
      if (!w.pane) return;
      run("space.select", { id: w.home });
      run(w.role === "agent" ? "agent.focus" : "pane.focus", { terminal: w.key });
    });
    const close = this.street();
    const line = p.say ?? (close && this.set.lastLine && w.role === "agent" ? this.lines[w.key] : null);
    if (this.set.badge && w.role === "agent" && w.status === "blocked" && !(close && this.set.tags)) el.child(div().absolute().top(-6).left(px / 2 - 7).size(14).rounded(7).bg(LIGHT.blocked).flex().items_center().justify_center().text_size(10).font_bold().text_color("#fff").child("!"));
    if (close && ((w.role === "agent" && this.set.tags) || p.say)) {
      const wide = p.say ? 130 : 210;
      el.child(v_flex().absolute().left(px / 2 - wide / 2).bottom(px * 0.96 + this.lift(X, Y - px * 0.78, wide, w.role === "agent" ? 66 : 28)).w(wide).items_center()
        .child(v_flex().max_w(wide).px(8).py(4).gap(1).rounded(5).bg(INK).border(1).border_color(w.role === "agent" ? LIGHT[w.status] : EDGE)
          .when(w.role === "agent", (b) => b.child(div().max_w(wide - 18).truncate().text_size(10.5).font_semibold().text_color(PARCHMENT).child(`${w.name ?? "Agent"} · ${SAYS[w.status]}`))
            .child(div().max_w(wide - 18).truncate().text_size(10).text_color("#c9bd9f").child(w.title || "")))
          .when(line, (b) => b.child(div().max_w(wide - 18).truncate().text_size(9.5).text_color("#a89c82").child(line)))));
    }
    return el;
  }

  // How far up a bubble must go to clear those already drawn this time.
  lift(x, bottom, wide, high) {
    let up = 0;
    for (let again = true; again;) {
      again = false;
      for (const b of this.bubbles) if (Math.abs(b.x - x) < (b.wide + wide) / 2 && bottom - up > b.top && bottom - up - high < b.bottom) { up = bottom - b.top + 4; again = true; }
    }
    this.bubbles.push({ x, wide, bottom: bottom - up, top: bottom - up - high });
    return up;
  }

  button(id, text, tip, act) {
    return div().id(id).size(26).flex().items_center().justify_center().rounded(4).bg(INK).border(1).border_color(EDGE)
      .text_size(14).text_color(PARCHMENT).hover((s) => s.bg("#2b241b")).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(text);
  }

  // The panel opens beside the map, so the map can be watched while it changes.
  openSettings() {
    const k = settings().zoom ?? 1, wide = this.full ? this.size.width * k : 0;
    openOverlay({ mod: "age-of-agents", kind: "popup", frame: "none", ...PANEL, props: { show: "settings" }, at: wide ? { x: wide - PANEL.width * k, y: 60 } : { x: (this.size.width + 10) * k, y: 70 } });
  }

  render(cx) {
    if (this.sub) return this.sub.render(cx);
    this.set = resolve(this.config, layoutOptions(), shared("aoa.settings"));
    if (!checking() && this.askedGit && this.askedGit !== gitWish(this.set) && !this.busy) cx.timer.after(0, (cx) => this.refresh(cx));
    this.began = Date.now();
    this.short = false;
    if (this.thrift && this.began > this.thriftUntil) { this.thrift--; this.thriftUntil = this.began + 45000; }
    const everyone = spaces(), now = this.began, k = settings().zoom ?? 1;
    const before = shared("aoa.slots") ?? {};
    const shown = invite(everyone.map((s) => s.id), before, everyone.filter((s) => s.active || s.status === "blocked" || s.status === "done").map((s) => s.id));
    const list = everyone.filter((s) => shown.includes(s.id)), rest = everyone.length - list.length;
    const slots = assign(before, shown);
    if (!this.time) this.time = this.wantedTime();
    else if (!this.veil && !checking() && this.time !== this.wantedTime()) this.turn(cx);
    if (!checking() && list.length && JSON.stringify(slots) !== JSON.stringify(shared("aoa.slots"))) cx.timer.after(0, () => setShared("aoa.slots", slots));
    this.slots = slots;
    this.stages = Object.fromEntries(list.map((s) => [s.id, this.stage(s)]));
    const land = (this.land = shape(slots, this.size.width / this.size.height));
    if (!this.cam) this.goHome();
    this.bound();
    this.gather(list, now);
    const z = this.cam.s, { width: W, height: H } = this.size;
    const move = { duration: this.gliding ? GLIDE : 0, easing: "ease-in-out" };
    const inView = (s) => { const p = this.at(s.id); return Math.abs(p.x - this.cam.x) * z < W / 2 + 180 * z && Math.abs(p.y - this.cam.y) * z < H / 2 + 180 * z; };
    this.bubbles = [];
    const byDepth = [...list].sort((a, b) => this.at(a.id).y - this.at(b.id).y);
    const near = new Set(list.filter(inView).map((s) => s.id));
    const folk = this.gliding ? [] : [...this.town.people.values()].filter((p) => near.has(p.home)).sort((a, b) => a.to.y - b.to.y);

    const world = div().id("world").absolute().left(W / 2 - this.cam.x * z).top(H / 2 - this.cam.y * z).w(land.w * z).h(land.h * z)
      .transition("left", move).transition("top", move);
    const seen = (x, y, r) => Math.abs(x - this.cam.x) * z < W / 2 + r * z && Math.abs(y - this.cam.y) * z < H / 2 + r * z;
    const tiles = land.tiles.filter((t) => this.gliding || (Math.abs(t.x + TILE.w / 2 - this.cam.x) * z < (W + TILE.w * z) / 2 && Math.abs(t.y + TILE.h / 2 - this.cam.y) * z < (H + TILE.h * z) / 2)).sort((a, b) => a.row - b.row || a.col - b.col);
    for (const t of tiles) world.child(this.prop(`tile-${t.index}`, t.x, t.y, TILE.w, TILE.h,
      this.lit(`terrain-${t.terrain}${t.flip ? "-flip" : ""}`)));
    if (!this.gliding) this.outdoors(world, tiles, seen);
    for (const s of byDepth) world.child(this.settlement(s, s.active));
    if (!this.gliding) this.travellers(world, seen);
    for (const p of folk) if (p.want.role === "agent" || this.spare()) world.child(this.person(p, now));
    for (const c of this.clouds(land)) {
      if (Math.abs(c.x - this.cam.x) * z > W / 2 + c.w * z || Math.abs(c.y - this.cam.y) * z > H / 2 + c.w * z) continue;
      const bank = this.prop(`cloud-${c.id}`, c.x - c.w / 2, c.y - c.h / 2, c.w, c.h, this.lit(`cloud-${c.art}`));
      world.child(bank);
    }
    if (!this.gliding) for (const s of byDepth) if (this.set.labels === "always" || this.hover === s.id) world.child(this.label(s, s.active));
    const sea = Math.max(W, H);
    for (const [id, leg] of this.trail ?? []) if (leg.seen < this.wild.beat - 2) this.trail.delete(id);

    return div().id("age-of-agents").relative().size_full().overflow_hidden().bg("#12150f")
      .on_size_change((size, cx) => { this.size = { width: size.width / k, height: size.height / k }; this.cam = null; this.rescaled(cx); })
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.grab = { x: e.position.x, y: e.position.y, cx: this.cam.x, cy: this.cam.y }; this.dragged = false; })
      .on_window_mouse_move((e, cx) => {
        if (!this.grab) return;
        if (e.pressed_button !== "left") { this.grab = null; return; }
        const dx = (e.position.x - this.grab.x) / k, dy = (e.position.y - this.grab.y) / k;
        if (!this.dragged && Math.hypot(dx, dy) < 4) return;
        this.dragged = true;
        this.cam.x = this.grab.cx - dx / this.cam.s; this.cam.y = this.grab.cy - dy / this.cam.s;
        this.bound(); cx.notify();
      })
      .on_window_mouse_up("left", () => { this.grab = null; })
      .on_scroll_wheel((e, cx) => {
        cx.stop_propagation();
        const p = e.local_position ?? { x: W * k / 2, y: H * k / 2 };
        this.zoomAt(Math.exp(clamp(e.delta.y, -120, 120) * 0.004), p.x / k, p.y / k); this.rescaled(cx);
      })
      .on_pinch((e, cx) => { const p = e.local_position ?? { x: W * k / 2, y: H * k / 2 }; this.zoomAt(1 + e.delta, p.x / k, p.y / k); this.rescaled(cx); })
      .child(div().absolute().left((W - sea) / 2).top((H - sea) / 2).size(sea).child(image(this.lit("cloud-sea")).id(`sea-${this.time}`).size_full()))
      .child(world)
      .children(this.crows(W, H))
      .child(div().id("veil").absolute().inset_0().bg("#05070d").opacity(this.veil ? 1 : 0).transition("opacity", DUSK - 60))
      .when(this.joke && !this.gliding, (el) => el.child(this.bubble(W, H)))
      .when(rest > 0, (el) => el.child(v_flex().id("more").absolute().left(10).bottom(10).w(84).items_center().cursor_pointer().tooltip("Show every space in the list")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); if (this.full) this.expand(); run("layout.select", { stack: "sidebar-body", child: "agents" }); })
        .child(div().size(64).child(image(this.lit("signpost")).id(`post-${this.time}`).size_full()))
        .child(div().px(7).py(2).rounded(3).bg(INK).border(1).border_color(EDGE).text_size(11).text_color(PARCHMENT).child(`+${rest} more`))))
      .child(v_flex().absolute().right(10).bottom(10).gap(5)
        .child(this.button("map-settings", "⚙", "Settings", () => this.openSettings()))
        .child(this.button("map-light", this.time === "night" ? "☀" : "☾", this.time === "night" ? "Make it day" : "Make it night", (cx) => this.flipTime(cx)))
        .child(this.button("map-in", "+", "Closer", (cx) => { this.cam.s *= 1.6; this.glide(cx); }))
        .child(this.button("map-out", "−", "Further", (cx) => { this.cam.s /= 1.6; this.glide(cx); }))
        .child(this.button("map-home", "⌂", "Home", (cx) => { this.goHome(); this.glide(cx); }))
        .child(this.button("map-far", "◎", "The whole realm", (cx) => { this.goFar(); this.glide(cx); }))
        .child(this.button("map-full", this.full ? "×" : "⤢", this.full ? "Close" : "Fill the window", () => this.expand())));
  }
}
