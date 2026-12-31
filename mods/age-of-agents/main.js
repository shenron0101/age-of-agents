// Age of Agents: the spaces of this window as settlements on a map.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, panes, exec, hc, run, theme, settings, shared, setShared, layoutOptions, props, window, readTextFile, appHome, openOverlay, closeOverlay, checking, nextCommand } from "herdr";
import { TILE, assign, invite, place, shape, hash } from "./world.js";
import { STAGES, stageFor, measure, readGit } from "./growth.js";
import { SETTLEMENTS, CREATURES, PEOPLE, CROWD, EARLY, HOMES, NEWER, SIZE, UNIT, SINGS, PERIOD, FRAMES } from "./art.js";
import { TOWNS, within, hides, fixtures } from "./towns.js";
import { Hall, HALL, plainTerminals } from "./hall.js";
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
const KINDS = Object.keys(PEOPLE).slice(0, 4);
for (const t of Object.values(TOWNS)) t.newer = true;
const LANTERNS = { 1: lanterns(1), 2: lanterns(2), 3: lanterns(3) };
let fullSeen = 0; // when a full-window map last ticked: the panel's rests meanwhile
const DUSK = 900; // the light changes behind a veil: this long down, then up
const gitWish = (set) => JSON.stringify([set.base, set.mine, set.noMerges]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export default class AgeOfAgents extends View {
  init(_props, cx) {
    if (props()?.show === "settings") { this.sub = new Panel(() => live.config ?? {}); this.sub.init(cx); return; }
    if (props()?.show === "hall") { this.sub = new Hall(); return; }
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
      if (this.awake()) { this.stir(cx); if (this.mouse && this.street()) this.pointAt(this.mouse, cx); } // they walk away under it
    });
    cx.timer.every(3000, (cx) => { if (this.awake() && this.set.lastLine && this.street()) this.listen(cx); });
    cx.timer.every(BEAT, (cx) => this.step(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        for (let n = 0; n < 100 && !this.land; n++) await new Promise((done) => cx.timer.after(100, done)); // just loaded: not drawn yet
        if (this.covered() || !this.land) continue; // both maps hear every command
        try { this.obey(c, cx); } catch (e) { console.log(`age-of-agents: ${c}: ${e}`); }
      }
    });
  }

  obey(c, cx) {
    const s = spaces().find((x) => x.active);
    if (c === "expand") this.expand();
    if (c === "home") { this.goHome(); this.glide(cx); }
    if (c === "far") { this.goFar(); this.glide(cx); }
    if (c === "light") this.flipTime(cx);
    if (c === "settings") this.openSettings();
    if (c === "hall" && s) this.openHall(s.id);
    if (c === "joke") this.tell(this.cam, cx);
    if (c === "visit" && s) this.visit(s, cx);
  }

  // Moves the townsfolk on, and wakes again just when the next leg ends.
  stir(cx) {
    if (this.town.tick(Date.now())) cx.notify();
    const wait = this.town.next - Date.now();
    if (wait >= 480 || this.stirring) return;
    this.stirring = true;
    cx.timer.after(Math.max(60, wait), (cx) => { this.stirring = false; if (this.awake()) this.stir(cx); });
  }

  // How a space's settlement looks: its picture and, when detailed, its plan.
  art(id) { const name = this.stages[id].name; return this.set.art === "v1" ? SETTLEMENTS[name] : TOWNS[name]; }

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
    if (!this.awake() || !this.land || this.gliding || on.motion === "still" || (!(on.rivers && on.motion === "full") && !on.travellers && !on.birds && !on.smoke)) return;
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
    c.s = clamp(c.s, this.farthest(), Math.max(this.cover(), this.closeUp() * 3.2));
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
    this.cam = { ...this.at(s.id), s: this.closeUp() * (UNIT / this.art(s.id).d) };
    this.glide(cx);
  }

  expand() {
    if (this.full) { fullSeen = 0; closeOverlay(props().overlay); }
    else openOverlay({ mod: "age-of-agents", kind: "dialog", width: 0.96, height: 0.94, frame: "none", props: { full: true } });
  }

  // ---- who is where ----

  gather(list, now) {
    const towns = Object.fromEntries(list.map((s) => [s.id, this.art(s.id)]));
    const ground = (id) => ({ d: towns[id].d, ...(towns[id].newer ? { plan: towns[id] } : { spots: towns[id].spots }) });
    const wanted = [];
    const map = { claude: "dragon", ...this.config.creatures };
    for (const a of agents()) {
      if (!towns[a.space]) continue;
      const id = `${a.app ?? ""} ${a.program?.key ?? ""}`.toLowerCase();
      const kind = Object.entries(map).find(([k]) => id.split(/[^a-z0-9]+/).includes(k))?.[1] ?? this.config.other_creature ?? "fox";
      wanted.push({ key: a.address, role: "agent", kind: CREATURES[kind] ? kind : "fox", status: a.status, home: a.space, ...ground(a.space), size: this.beast(CREATURES[kind] ? kind : "fox"), pane: a.pane, title: a.title, name: a.program?.name ?? a.app });
    }
    // As many as each settlement holds; when that is too many in all, each gives up some.
    const homes = list.map((s) => Math.round((towns[s.id].newer ? HOMES : [1, 2, 4, 4, 4])[STAGES.indexOf(this.stages[s.id].name)] * Math.max(1, this.set.folk / 14)));
    const share = Math.min(1, this.set.folk / Math.max(1, homes.reduce((a, b) => a + b, 0))), night = this.time === "night";
    for (const [at, s] of list.entries()) {
      const n = Math.round(homes[at] * share);
      for (let i = 0; i < n; i++) if (!(night && towns[s.id].newer && EARLY.has(CROWD[i % CROWD.length]))) wanted.push({ key: `folk-${s.id}-${i}`, role: "person", kind: towns[s.id].newer ? CROWD[i % CROWD.length] : KINDS[(hash(s.id) + i) % 4], status: "idle", home: s.id, ...ground(s.id), size: this.tall() });
      if (towns[s.id].newer && this.set.folk > 0) towns[s.id].patrols.forEach((beat, i) => wanted.push({ key: `beat-${s.id}-${i}`, role: "person", kind: "guard", beat, status: "idle", home: s.id, ...ground(s.id), size: this.tall() }));
    }
    this.town.sync(wanted, now, this.time, { ...this.set, tall: this.tall() });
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

  // A picture in this light; `px`: how large it will be drawn. The detailed set
  // has small pictures in two more sizes, which look cleaner than one shrunk a lot.
  lit(name, px) {
    const newer = NEWER.has(name.split("-")[0]) || (this.set.art === "v2" && !name.startsWith("foam"));
    return `${ART}${newer ? "v2/" : ""}${this.time}/${newer ? this.step2(px) : ""}${name}.webp`;
  }
  step2(px) { const real = (px ?? 999) * (settings().zoom ?? 1); return real <= 60 ? "t/" : real <= 125 ? "s/" : ""; }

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
  tall() { return SIZE[this.set.art].person * this.set.persons / 100; }
  beast(kind) { return SIZE[this.set.art].beast(kind) * this.set.animals / 100; }

  // `lit`: outlined. `fire`: { side, glow, move } when a fire shines on it.
  puppet(id, name, act, left, frozen, frame, px, lit, only, fire) {
    const side = left ? "" : "r", real = px * (settings().zoom ?? 1);
    let frames = only ?? FRAMES[name] ?? [0, 1, 2, 3];
    if (frames.length > 4 && (real < 46 || this.thrift)) frames = [0, 2, 3, 5]; // too small to see them all
    const cut = this.set.art === "v2" ? this.step2(px) : "", calm = this.set.motion === "still" || (this.set.motion === "calm" && !/^(dragon|bear|tiger|fox)-/.test(name));
    const held = frozen || calm, show = held ? [frame ?? frames[1]] : frames, over = [];
    if (fire) over.push({ tag: `f${fire.side}`, paths: show.map((k) => `${ART}v2/night/fire-${fire.side}/${name}-${side}${k}.webp`), opacity: fire.glow, move: fire.move });
    if (lit) over.push({ tag: "lit", paths: show.map((k) => `${ART}v2/edge/${name}-${side}${k}.webp`) });
    const paths = show.map((k) => this.lit(`${name}-${side}${k}`, px)), tags = `${side}${this.time}${cut}${over.map((o) => o.tag).join("")}`;
    return held ? still(paths[0], `${id}-still${tags}`, over) : flipbook(`${id}-${name}${tags}${show.length}`, paths, PERIOD[act] ?? PERIOD.walk, over);
  }

  // How strongly the nearest fire lights somebody there, and from which side.
  firelight(art, x, y) {
    let best = { glow: 0, side: "l" };
    for (const [fx, fy, size] of art.flames) {
      const glow = Math.exp(-((Math.hypot(fx - x, (fy - y) * 1.7) / (0.05 + size * 1.9)) ** 1.5));
      if (glow > best.glow) best = { glow, side: fx < x ? "l" : "r" };
    }
    return best;
  }
  fire(art, from, to, px, move) {
    if (this.time !== "night" || this.set.art !== "v2" || !this.set.bloom || this.thrift || px < 14) return null;
    const a = this.firelight(art, from.x, from.y), b = this.firelight(art, to.x, to.y), near = a.glow > b.glow ? a : b;
    return near.glow < 0.1 ? null : { side: near.side, glow: Math.min(0.92, b.glow * 1.25), move };
  }

  // Two notes bobbing over somebody's head, out of step with each other.
  notes(id, px) {
    if (!this.set.notes || this.set.motion !== "full") return [];
    const h = hash(id), size = clamp(px * 0.3, 8, 22);
    return ["♪", "♫"].map((note, i) => div().id(`${id}-note${i}`).absolute().left(px * (i ? 0.66 : 0.2)).top(-px * 0.1).text_size(size).text_color(i ? "#f0c66e" : "#e8dcc0")
      .loop("top", { from: px * 0.12, to: -px * 0.32, period: 2300 + (h % 5) * 170 + i * 640 }).loop("opacity", { from: 1.3, to: -0.3, period: 2300 + (h % 5) * 170 + i * 640 }).child(note));
  }

  // Clicking a building out in the world. People are left in peace.
  jest(el, x, y) {
    return !this.set.jokes ? el : el.cursor_pointer().on_click((_e, cx) => { if (this.dragged) return; cx.stop_propagation(); this.tell({ x, y }, cx); });
  }

  // ---- pointing, up close ----
  // From afar a settlement is one thing. At street level it is its agents and
  // buildings (townsfolk are only looked at): what the mouse is on is found by its drawn shape.

  pick(mx, my) {
    const z = this.cam.s, wx = this.cam.x + (mx - this.size.width / 2) / z, wy = this.cam.y + (my - this.size.height / 2) / z, now = Date.now();
    for (const id of Object.keys(this.stages)) {
      const art = this.art(id), at = this.at(id), x = (wx - at.x) / art.d + 0.5, y = (wy - at.y) / art.d + 0.5;
      if (x < 0 || x > 1 || y < 0 || y > 1) continue;
      const people = [];
      const add = (key, px, py, size, wide, tall, p) => { const s = size / art.d; if (Math.abs(x - px) < s * wide && y < py + s * 0.08 && y > py - s * tall) people.push({ home: id, key, y: py, p, x: at.x + (px - 0.5) * art.d, top: at.y + (py - 0.5) * art.d - size * tall }); };
      for (const p of this.town.people.values()) if (p.home === id && p.want.role === "agent") { const q = this.town.position(p, now); add(p.key, q.x, q.y, p.want.size, 0.42, 0.72, p); }
      const built = art.newer ? Object.entries(art.pieces).filter(([, p]) => within(p, x, y)).sort((a, b) => Math.max(...b[1].base.map((q) => q[1])) - Math.max(...a[1].base.map((q) => q[1]))) : [];
      const hidden = (o) => o.p && art.newer && this.town.behind(o.p, now).some((n) => built.some(([m]) => m === n));
      const who = people.sort((a, b) => b.y - a.y).find((o) => !hidden(o));
      if (who) return who;
      if (built.length) return { home: id, key: `${id}|${built[0][0]}`, piece: built[0][0], x: wx, top: wy };
      const h = art.spots?.hall; // the original art has no drawn shapes: only its hall
      if (h && Math.abs(x - h[0]) < 0.09 && y < h[1] + 0.03 && y > h[1] - 0.16) return { home: id, key: `${id}|hall`, piece: "hall", x: wx, top: wy };
      return { home: id, key: null, x: wx, top: wy };
    }
    return null;
  }

  pointAt(mouse, cx) {
    this.mouse = mouse;
    const was = this.point?.key;
    this.point = mouse && this.street() && !this.grab ? this.pick(mouse.x, mouse.y) : null;
    if ((this.point?.key ?? null) !== (was ?? null)) cx.notify();
  }

  press(id, cx) {
    if (this.mouse) this.point = this.pick(this.mouse.x, this.mouse.y);
    const o = this.point, s = spaces().find((x) => x.id === (o?.home ?? id)), art = this.art(s.id);
    if (o?.piece && o.piece === (art.hall ?? "hall")) return this.openHall(s.id);
    if (o) this.tell({ x: o.x, y: o.top }, cx);
    if (o?.p?.want.pane) { run("space.select", { id: s.id }); run("agent.focus", { terminal: o.p.key }); }
    else if (!o?.key && !s.active) { run("space.select", { id: s.id }); this.visit(s, cx); }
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
    for (const p of posts) if (this.spare()) world.child(this.prop(`lantern-${p.id}`, p.x - 19, p.y - 37, 38, 38, this.lit(night ? "lantern-on" : "lantern-off", 38 * z)));
    for (const t of tiles) for (const [name, [ix, iy]] of Object.entries(ROADS[t.terrain].inns)) {
      const x = t.x + ix, y = t.y + iy, id = `${t.index}${name}`;
      if (!seen(x, y, INN)) continue;
      if (night) world.child(this.prop(`inn-glow-${id}`, x - INN * 0.85, y - INN * 0.75, INN * 1.7, INN * 1.7, `${ART}glow.webp`).opacity(0.75));
      world.child(this.jest(this.prop(`inn-${id}`, x - INN / 2, y - INN / 2, INN, INN, this.lit("tavern-1")), x, y - INN * 0.25));
      if (night && on.revelry && this.tall() * z > 10 && this.thrift < 2 && this.spare()) for (const r of this.wild.revellers(t, name)) {
        const size = this.tall(), px = size * z;
        world.child(div().id(`rev-${r.id}-${this.epoch}`).absolute().left((r.x - size / 2) * z).top((r.y - size * 0.82) * z).size(px)
          .child(this.puppet(`rev-${r.id}`, r.act, r.act, r.left, false, undefined, px)).children(SINGS.has(r.act) && px > 14 ? this.notes(`rev-${r.id}`, px) : []));
      }
    }
  }

  travellers(world, seen) {
    for (const w of this.wild.walkers) {
      const [lx, ly] = w.line[w.i], x = w.x + lx, y = w.y + ly, size = this.tall() * (w.kind === "cart" ? 2 : 1);
      if (!seen(x, y, 120) || !this.spare()) continue;
      const inside = w.wait > 0, id = `way-${w.id}`, own = this.set.art === "v2" && ["water", "traveller"].includes(w.kind);
      const el = this.carried(id, x, y, size, 0.85).opacity(inside ? 0 : 1).transition("opacity", { duration: 700, easing: "linear" }).child(this.puppet(id, own ? `${w.kind}-go` : w.kind, own ? "go" : w.kind, w.left, false, undefined, size * this.cam.s));
      if (w.kind === "drunk" && size * this.cam.s > 14) el.children(this.notes(id, size * this.cam.s));
      world.child(el);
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
      .child(this.puppet(`crow-${f.id}-${i}`, "crow", "crow", f.left, false, undefined, size)));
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
    const art = this.art(s.id), at = this.at(s.id), z = this.cam.s, from = art.newer ? "v2/" : "";
    const d = art.d * z, hovered = this.hover === s.id;
    const move = { duration: this.gliding ? GLIDE : 0, easing: "ease-in-out" };
    const box = (el, path) => el.child(image(ART + path).id(`img-${s.id}-${path}`).size_full());
    return div().id(`town-${s.id}`).absolute().left(at.x * z - d / 2).top(at.y * z - d / 2).w(d).h(d)
      .transition("left", move).transition("top", move).transition("width", move).transition("height", move)
      .child(box(div().absolute().inset_0(), `${from}${this.time}/${art.img}${d > 420 ? "" : "-small"}.webp`))
      .when(this.stages[s.id].info?.dirty, (el) => el.child(box(div().id(`works-${s.id}`).absolute().left(d * ((art.works?.[0] ?? 0.805) - 0.075)).top(d * ((art.works?.[1] ?? 0.51) - 0.15)).size(d * 0.15), this.lit("scaffold", d * 0.15).slice(ART.length))))
      .child(box(div().id(`ring-${s.id}`).absolute().inset_0().opacity(this.street() ? 0 : hovered ? 1 : active ? 0.32 : 0).transition("opacity", 140), `${from}${art.img}-outline.webp`))
      .child(div().id(`hit-${s.id}`).absolute().left(d * 0.08).top(d * 0.16).w(d * 0.84).h(d * 0.7).cursor_pointer()
        .on_hover((on, cx) => { this.hover = on ? s.id : this.hover === s.id ? null : this.hover; cx.notify(); })
        .on_click((_e, cx) => {
          if (this.dragged) return;
          if (this.street()) { cx.stop_propagation(); return this.press(s.id, cx); }
          run("space.select", { id: s.id });
          this.visit(s, cx);
          this.tell({ x: at.x, y: at.y - art.d * 0.2 }, cx);
        }))
      .child(this.hallDoor(s, art, d));
  }

  // The campfire or hall: a click shows the ordinary terminals of the space.
  hallDoor(s, art, d) {
    const [l, t, r, b] = art.newer ? art.pieces[art.hall].box : [art.spots.hall[0] - 0.09, art.spots.hall[1] - 0.16, art.spots.hall[0] + 0.09, art.spots.hall[1] + 0.03];
    const el = div().id(`hall-${s.id}`).absolute().left(l * d).top(t * d).w((r - l) * d).h((b - t) * d).cursor_pointer()
      .on_hover((on, cx) => { this.hallHover = on ? s.id : this.hallHover === s.id ? null : this.hallHover; if (on) this.hover = s.id; cx.notify(); })
      .on_click((_e, cx) => { if (this.dragged) return; cx.stop_propagation(); if (this.street()) this.press(s.id, cx); else this.openHall(s.id); });
    if (art.newer) el.child(div().absolute().left(-0.02 * d).top(-0.02 * d).w((r - l + 0.04) * d).h((b - t + 0.04) * d).id(`hall-ring-${s.id}`).opacity(this.hallHover === s.id && !this.street() ? 1 : 0).transition("opacity", 140)
      .child(image(`${ART}v2/edge/piece-${art.img}-${art.hall}.webp`).id(`hall-img-${s.id}-${art.img}`).size_full()));
    return el;
  }

  openHall(id) { openOverlay({ mod: "age-of-agents", kind: "popup", frame: "none", ...HALL, props: { show: "hall", space: id }, at: "pointer" }); }

  // How many terminals wait at the hall.
  badge(s) {
    const art = this.art(s.id), at = this.at(s.id), z = this.cam.s, n = plainTerminals(s).length, [x, y] = art.badge ?? [art.spots.hall[0], art.spots.hall[1] - 0.16];
    if (!n || art.d * z < 130) return null;
    const lit = this.hallHover === s.id;
    return h_flex().id(`badge-${s.id}`).absolute().left((at.x + (x - 0.5) * art.d) * z - 20).top((at.y + (y - 0.5) * art.d) * z - 20).w(40).justify_center().cursor_pointer()
      .on_hover((on, cx) => { this.hallHover = on ? s.id : null; cx.notify(); })
      .on_click((_e, cx) => { if (this.dragged) return; cx.stop_propagation(); this.openHall(s.id); })
      .child(div().px(5).py(1).rounded(4).bg("#0d0a07").border(1).border_color(lit ? "#ffcc5e" : EDGE).text_size(10).font_semibold().text_color(lit ? "#ffcc5e" : PARCHMENT).child(`›_ ${n}`));
  }

  // Moving parts painted over a detailed settlement: flames, flags, hens,
  // water and smoke.
  life(world, s) {
    const art = this.art(s.id), at = this.at(s.id), z = this.cam.s, d = art.d, on = this.set;
    if (!art.newer || on.motion !== "full" || this.thrift > 1 || d * z < 150) return;
    const X = (x) => (at.x + (x - 0.5) * d) * z, Y = (y) => (at.y + (y - 0.5) * d) * z, close = d * z > 330, night = this.time === "night";
    const stage = (id, x, y, px, name, left) => div().id(`${id}-${this.epoch}`).absolute().left(X(x) - px / 2).top(Y(y) - px * 0.94).size(px).child(this.puppet(id, name, name, left, false, undefined, px));
    if (on.smoke) {
      art.flames.forEach(([x, y, size], i) => { const px = size * 1.45 * d * z; if (px > 7 && this.spare()) world.child(stage(`flame-${s.id}-${i}`, x, y, px, "flame", i % 2 === 0)); });
      art.flags.forEach(([x, y, size, left, tip], i) => {
        const px = size * 1.5 * d * z;
        if (px < 8 || (!close && i > 2) || !this.spare()) return;
        // The pole stands an eighth in from the picture's edge.
        world.child(div().id(`flag-${s.id}-${i}-${this.epoch}`).absolute().left(X(x) - px * (left ? 0.865 : 0.135)).top(Y(y) - px * (tip ? 0.94 : 0.25)).size(px).child(this.puppet(`flag-${s.id}-${i}`, "flag", "flag", !left, false, undefined, px)));
      });
      if (this.thrift === 0) art.smoke.slice(0, close ? 5 : 2).forEach(([x, y, size], i) => {
        for (let k = 0; k < 4; k++) {
          if (!this.spare()) return;
          const n = this.wild.beat - k, h = hash(`${s.id}${i}${n}`), wide = size * d * (0.7 + k * 0.45);
          world.child(this.carried(`smoke-${s.id}-${i}-${n}`, at.x + (x - 0.5 + k * size * 0.22) * d, at.y + (y - 0.5 - k * size * 0.75) * d, wide)
            .opacity([0, 0.75, 0.45, 0][k]).transition("opacity", { duration: BEAT, easing: "linear" }).child(image(this.lit(`smoke-${h % 3}`)).id(`puff-${s.id}-${i}-${n}-${this.time}`).size_full()));
        }
      });
      if (art.water && close) for (let i = 0; i < 6; i++) {
        const [x, y, size] = art.water, px = Math.max(1.5, d * z * 0.004);
        world.child(div().id(`drop-${s.id}-${art.img}-${i}-${this.epoch}`).absolute().left(X(x + (i - 2.5) * size * 0.16)).size(px).rounded(px).bg("#cfe6f5")
          .loop("top", { from: Y(y - size * (0.55 - Math.abs(i - 2.5) * 0.1)), to: Y(y + size * 0.25), period: 700 + i * 90 }).loop("opacity", { from: 0.9, to: 0.2, period: 700 + i * 90 }));
      }
    }
  }

  // Those who stay at their work: they stand among the others, in depth order.
  fixed(s, f, i) {
    const art = this.art(s.id), at = this.at(s.id), z = this.cam.s, px = this.tall() * f.size * z, [x, y] = f.at, id = `${f.name}-${s.id}-${i}`;
    const X = (at.x + (x - 0.5) * art.d) * z, Y = (at.y + (y - 0.5) * art.d) * z, tale = /teller|youth/.test(f.name) ? this.town.social.tale(s.id) : null;
    const still = (f.name === "teller" || f.name === "youth") && !tale, spot = { x, y };
    const el = div().id(`${id}-${this.epoch}`).absolute().left(X - px / 2).top(Y - px * 0.94).size(px)
      .child(this.puppet(id, f.name, f.name, f.left, still, still ? 0 : undefined, px, false, undefined, f.name === "hen" ? null : this.fire(art, spot, spot, px, { duration: 0 })));
    if (SINGS.has(f.name) && px > 14) el.children(this.notes(id, px));
    if (tale?.line && f.name === "teller" && this.street()) this.above.push(div().id(`${id}-words`).absolute().left(X - px / 2).top(Y - px * 0.94).size(px).child(this.speech(tale.line, X, Y, px * 0.72, px)));
    return el;
  }

  // Words over somebody's head; `high`: how tall they are, in pixels.
  speech(text, X, Y, high, px) {
    const wide = 150;
    return v_flex().absolute().left(px / 2 - wide / 2).bottom(high + px * 0.08 + this.lift(X, Y - high, wide, 28)).w(wide).items_center()
      .child(div().max_w(wide).px(7).py(3).rounded(7).bg("#efe4c8").border(1).border_color("#4a3a22").text_size(9.5).line_height(1.25).text_color("#2a2013").child(text));
  }

  // Light spilling from fires, lamps and windows, over everybody near them.
  bloom(world, s) {
    const art = this.art(s.id), at = this.at(s.id), z = this.cam.s, d = art.d * z, id = `bloom-${s.id}-${art.img}-${this.time}`;
    if (!art.newer || !this.set.bloom || d < 90 || !this.spare()) return;
    const el = div().id(`${id}-${this.set.motion}`).absolute().left(at.x * z - d / 2).top(at.y * z - d / 2).size(d).child(image(`${ART}v2/${this.time}/${art.img}-glow.webp`).id(`${id}-img`).size_full());
    if (this.set.motion === "full") el.loop("opacity", { from: 0.66, to: 1, period: 1100 + (hash(s.id) % 7) * 130 }); else el.opacity(0.85);
    world.child(el);
  }

  // People of one settlement from back to front, with the pieces of the
  // picture they are behind laid over them.
  crowd(world, s, folk, now) {
    const art = this.art(s.id), at = this.at(s.id), z = this.cam.s, d = art.d * z, items = [], over = {}, night = this.time === "night";
    for (const p of folk) {
      const y = this.town.position(p, now).y;
      items.push({ y, p });
      if (art.newer) for (const n of this.town.behind(p, now)) over[n] = Math.max(over[n] ?? 0, y);
    }
    if (art.newer && this.set.folk > 0 && this.set.motion === "full" && this.thrift < 2 && d > 330) fixtures(art, night, !this.set.revelry).forEach((f, i) => {
      const [x, y] = f.at, size = (this.tall() * f.size) / art.d;
      items.push({ y, f, i });
      for (const n of Object.keys(art.pieces)) if (hides(art.pieces[n], x, y, size * 0.7, size * 0.8)) over[n] = Math.max(over[n] ?? 0, y);
    });
    for (const [n, y] of Object.entries(over)) items.push({ y: y + 1e-5, n });
    if (this.point?.piece && this.point.home === s.id && art.newer) items.push({ y: Math.max(over[this.point.piece] ?? 0, ...art.pieces[this.point.piece].base.map((q) => q[1])) + 2e-5, edge: this.point.piece });
    for (const { p, n, edge, f, i } of items.sort((a, b) => a.y - b.y)) {
      if (edge) {
        const [l, t, r, b] = art.pieces[edge].box;
        world.child(div().id(`edge-${s.id}-${edge}`).absolute().left(at.x * z - d / 2 + (l - 0.02) * d).top(at.y * z - d / 2 + (t - 0.02) * d).w((r - l + 0.04) * d).h((b - t + 0.04) * d)
          .child(image(`${ART}v2/edge/piece-${art.img}-${edge}.webp`).id(`edge-${s.id}-${art.img}-${edge}-img`).size_full()));
        continue;
      }
      if (f) { if (this.spare()) world.child(this.fixed(s, f, i)); continue; }
      if (p) { if (p.want.role === "agent" || this.spare()) world.child(this.person(p, now)); continue; }
      const [l, t, r, b] = art.pieces[n].box;
      world.child(div().id(`cover-${s.id}-${n}`).absolute().left(at.x * z - d / 2 + l * d).top(at.y * z - d / 2 + t * d).w((r - l) * d).h((b - t) * d)
        .child(image(`${ART}v2/${this.time}/piece-${art.img}-${n}.webp`).id(`cover-${s.id}-${art.img}-${n}-${this.time}`).size_full()));
    }
  }

  label(s, active) {
    const st = this.stages[s.id], art = this.art(s.id), at = this.at(s.id), z = this.cam.s;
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
    const px = w.size * (w.kind === "dog" ? 0.62 : 1) * z;
    const here = this.snap ? this.town.position(p, now) : p.to;
    const X = (at.x + (here.x - 0.5) * w.d) * z, Y = (at.y + (here.y - 0.5) * w.d) * z;
    const look = this.town.look(p);
    const id = `who-${w.key}-${this.epoch}`;
    const move = { duration: this.snap || !p.moving ? 0 : Math.max(1, p.t0 + p.dur - now), easing: "linear" };
    if (p.moving && !this.snap) { if (p.leg?.t0 !== p.t0 || p.leg.epoch !== this.epoch) p.leg = { t0: p.t0, epoch: this.epoch, move }; }
    const el = div().id(id).absolute().w(px).h(px).left(X - px / 2).top(Y - px * 0.82)
      .transition("left", p.leg && p.moving && !this.snap ? p.leg.move : move).transition("top", p.leg && p.moving && !this.snap ? p.leg.move : move)
      .child(this.puppet(id, look.name, look.act, p.left, look.still, look.frame, px, w.role === "agent" && this.point?.key === w.key, look.frames, this.fire(this.art(w.home), this.snap || !p.moving ? here : p.from, here, px, p.leg && p.moving && !this.snap ? p.leg.move : move)));
    if (SINGS.has(look.name) && px > 14) el.children(this.notes(id, px));
    if (w.role === "agent") el.cursor_pointer().on_click((_e, cx) => {
      if (this.dragged) return;
      cx.stop_propagation();
      if (this.street()) return this.press(w.home, cx);
      const spot = this.town.position(p, Date.now());
      this.tell({ x: at.x + (spot.x - 0.5) * w.d, y: at.y + (spot.y - 0.5) * w.d - px / z }, cx);
      if (!w.pane) return;
      run("space.select", { id: w.home });
      run("agent.focus", { terminal: w.key });
    });
    // One line up close; the rest when nearer still, or pointed at.
    const words = [], close = this.street(), more = this.point?.key === w.key || this.cam.s > this.closeUp() * 1.5;
    const line = close && more && this.set.lastLine ? this.lines[w.key] : null;
    if (close && p.say) words.push(this.speech(p.say, X, Y, px * (/boy|girl/.test(w.kind) ? 0.5 : 0.78), px));
    if (this.set.badge && w.role === "agent" && w.status === "blocked" && !(close && this.set.tags)) el.child(div().absolute().top(-6).left(px / 2 - 7).size(14).rounded(7).bg(LIGHT.blocked).flex().items_center().justify_center().text_size(10).font_bold().text_color("#fff").child("!"));
    if (close && w.role === "agent" && this.set.tags) {
      const wide = 210;
      words.push(v_flex().absolute().left(px / 2 - wide / 2).bottom(px * 0.96 + this.lift(X, Y - px * 0.78, wide, more ? 66 : 26)).w(wide).items_center()
        .child(v_flex().max_w(wide).px(8).py(4).gap(1).rounded(5).bg(INK).border(1).border_color(LIGHT[w.status])
          .child(div().max_w(wide - 18).truncate().text_size(10.5).font_semibold().text_color(PARCHMENT).child(`${w.name ?? "Agent"} · ${SAYS[w.status]}`))
          .when(more && w.title, (b) => b.child(div().max_w(wide - 18).truncate().text_size(10).text_color("#c9bd9f").child(w.title)))
          .when(line, (b) => b.child(div().max_w(wide - 18).truncate().text_size(9.5).text_color("#a89c82").child(line)))));
    }
    // Words lie over the firelight, and go along with whoever says them.
    if (words.length) this.above.push(div().id(`${id}-words`).absolute().w(px).h(px).left(X - px / 2).top(Y - px * 0.82).transition("left", p.leg && p.moving && !this.snap ? p.leg.move : move).transition("top", p.leg && p.moving && !this.snap ? p.leg.move : move).children(words));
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
    this.above = [];
    const byDepth = [...list].sort((a, b) => this.at(a.id).y - this.at(b.id).y);
    const near = new Set(list.filter(inView).map((s) => s.id));

    const world = div().id("world").absolute().left(W / 2 - this.cam.x * z).top(H / 2 - this.cam.y * z).w(land.w * z).h(land.h * z)
      .transition("left", move).transition("top", move);
    const seen = (x, y, r) => Math.abs(x - this.cam.x) * z < W / 2 + r * z && Math.abs(y - this.cam.y) * z < H / 2 + r * z;
    const tiles = land.tiles.filter((t) => this.gliding || (Math.abs(t.x + TILE.w / 2 - this.cam.x) * z < (W + TILE.w * z) / 2 && Math.abs(t.y + TILE.h / 2 - this.cam.y) * z < (H + TILE.h * z) / 2)).sort((a, b) => a.row - b.row || a.col - b.col);
    for (const t of tiles) world.child(this.prop(`tile-${t.index}`, t.x, t.y, TILE.w, TILE.h,
      this.lit(`terrain-${t.terrain}${t.flip ? "-flip" : ""}`)));
    if (!this.gliding) this.outdoors(world, tiles, seen);
    for (const s of byDepth) world.child(this.settlement(s, s.active));
    if (!this.gliding) this.travellers(world, seen);
    if (!this.gliding) for (const s of byDepth) if (near.has(s.id)) {
      this.life(world, s);
      this.crowd(world, s, [...this.town.people.values()].filter((p) => p.home === s.id), now);
      this.bloom(world, s);
      for (const el of this.above.splice(0)) world.child(el);
    }
    for (const c of this.clouds(land)) {
      if (Math.abs(c.x - this.cam.x) * z > W / 2 + c.w * z || Math.abs(c.y - this.cam.y) * z > H / 2 + c.w * z) continue;
      const bank = this.prop(`cloud-${c.id}`, c.x - c.w / 2, c.y - c.h / 2, c.w, c.h, this.lit(`cloud-${c.art}`));
      world.child(bank);
    }
    if (!this.gliding) for (const s of byDepth) if (this.set.labels === "always" || this.hover === s.id) world.child(this.label(s, s.active));
    if (!this.gliding) for (const s of byDepth) if (near.has(s.id)) { const b = this.badge(s); if (b) world.child(b); }
    const sea = Math.max(W, H);
    for (const [id, leg] of this.trail ?? []) if (leg.seen < this.wild.beat - 2) this.trail.delete(id);

    return div().id("age-of-agents").relative().size_full().overflow_hidden().bg("#12150f")
      .on_size_change((size, cx) => { this.size = { width: size.width / k, height: size.height / k }; this.cam = null; this.rescaled(cx); })
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.grab = { x: e.position.x, y: e.position.y, cx: this.cam.x, cy: this.cam.y }; this.dragged = false; })
      .on_mouse_move((e, cx) => this.pointAt({ x: e.local_position.x / k, y: e.local_position.y / k }, cx))
      .on_hover((on, cx) => { if (!on) this.pointAt(null, cx); })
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
