// Age of Agents: the spaces of this window as settlements on a map.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, agents, panes, exec, hc, run, theme, settings, shared, setShared, layoutOptions, props, window, readTextFile, appHome, openOverlay, closeOverlay, checking, nextCommand } from "herdr";
import { TILE, STEP, assign, place, shape, tileAt, hash } from "./world.js";
import { STAGES, stageFor, measure, readGit } from "./growth.js";
import { SETTLEMENTS, TERRAIN, CREATURES, PEOPLE, PERSON_SIZE, PERIOD, FRAMES } from "./art.js";
import { flipbook, still } from "./sprite.js";
import { Town } from "./actors.js";

const ART = "mods/age-of-agents/art/";
const GLIDE = 450;
const INK = "#14110ee6", PARCHMENT = "#e4d8bd", EDGE = "#6b5a3c";
const LIGHT = { working: "#e0a33e", blocked: "#d8452e", done: "#7fb069", idle: "#8b8f97" };
const SAYS = { working: "at work", blocked: "needs you", done: "finished", idle: "asleep" };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export default class AgeOfAgents extends View {
  init(_props, cx) {
    this.size = { width: 420, height: 800 };
    this.cam = null; // { x, y: the world point in the middle, s: px per world unit }
    this.git = {}; // space id -> readGit() or null
    this.town = new Town();
    this.epoch = 0; // bumped when the scale changes: walkers start afresh from where they are
    this.config = {};
    this.lines = {};
    this.full = !!props()?.full;
    if (checking()) return;
    cx.spawn(async (cx) => {
      try { this.config = JSON.parse(await readTextFile(`${appHome()}/mods/age-of-agents/config.json`) ?? "{}"); }
      catch (e) { console.log(`age-of-agents: config.json: ${e}`); }
      await this.refresh(cx);
    });
    cx.timer.every(20000, (cx) => { if (window()?.visible) this.refresh(cx); });
    cx.timer.every(500, (cx) => { if (window()?.visible && this.town.tick(Date.now())) cx.notify(); });
    cx.timer.every(3000, (cx) => { if (window()?.visible && this.street()) this.listen(cx); });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "expand") this.expand();
        if (c === "home") { this.goHome(); this.glide(cx); }
        if (c === "far") { this.goFar(); this.glide(cx); }
        if (c === "visit") { const s = spaces().find((x) => x.active); if (s) this.visit(s, cx); }
      }
    });
  }

  // ---- data ----

  folder(s) {
    const tab = s.tabs.find((t) => t.active) ?? s.tabs[0];
    return panes().find((p) => p.tab === tab?.id && p.cwd)?.cwd || s.folder;
  }

  async refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const s of spaces()) {
        const cwd = this.folder(s);
        if (!cwd) { this.git[s.id] = null; continue; }
        try { this.git[s.id] = await readGit(exec, cwd, s.machine, this.config.default_branch); }
        catch { /* the machine is away: keep what was known */ }
      }
    } finally { this.busy = false; }
    cx.notify();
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
    const m = measure(info, layoutOptions().growth ?? "smart");
    const limits = this.config.thresholds?.[m.kind] ?? [0, 1, 4, 7, 10];
    return { name: STAGES[stageFor(m.count, limits)], count: m.count, kind: m.kind, info };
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
    this.cam = { ...this.at(s.id), s: this.closeUp() * (265 / SETTLEMENTS[this.stages[s.id].name].d) };
    this.glide(cx);
  }

  expand() {
    if (this.full) closeOverlay(props().overlay);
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
      wanted.push({ key: a.address, role: "agent", kind: CREATURES[kind] ? kind : "dragon", status: a.status, home: a.space, spots: towns[a.space].spots, d: towns[a.space].d, pane: a.pane, title: a.title, name: a.program?.name ?? a.app });
    }
    for (const p of panes()) {
      const s = home.get(p.tab);
      if (!p.terminal || seen.has(p.terminal) || p.status || !towns[s]) continue;
      wanted.push({ key: p.terminal, role: "person", kind: PEOPLE[hash(p.terminal) % PEOPLE.length], status: "idle", busy: !p.program?.shell, home: s, spots: towns[s].spots, d: towns[s].d, pane: p.pane, title: p.title, name: p.program?.name });
    }
    let extra = this.config.max_ambient ?? 6;
    for (const s of list) {
      const n = Math.min(extra, STAGES.indexOf(this.stages[s.id].name) >= 1 ? 3 : 1);
      extra -= n;
      for (let i = 0; i < n; i++) wanted.push({ key: `folk-${s.id}-${i}`, role: "person", kind: PEOPLE[(hash(s.id) + i) % PEOPLE.length], status: "idle", home: s.id, spots: towns[s.id].spots, d: towns[s.id].d });
    }
    this.town.sync(wanted, now);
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

  settlement(s, active) {
    const art = SETTLEMENTS[this.stages[s.id].name], at = this.at(s.id), z = this.cam.s;
    const d = art.d * z, hovered = this.hover === s.id;
    const move = { duration: this.gliding ? GLIDE : 0, easing: "ease-in-out" };
    const box = (el, path) => el.child(image(ART + path).id(`img-${s.id}-${path}`).size_full());
    return div().id(`town-${s.id}`).absolute().left(at.x * z - d / 2).top(at.y * z - d / 2).w(d).h(d)
      .transition("left", move).transition("top", move).transition("width", move).transition("height", move)
      .child(box(div().absolute().inset_0(), `${art.img}${d > 420 ? "" : "-small"}.png`))
      .child(box(div().id(`ring-${s.id}`).absolute().inset_0().opacity(hovered ? 1 : active ? 0.32 : 0).transition("opacity", 140), `${art.img}-outline.png`))
      .child(div().id(`hit-${s.id}`).absolute().left(d * 0.08).top(d * 0.16).w(d * 0.84).h(d * 0.7).cursor_pointer()
        .on_hover((on, cx) => { this.hover = on ? s.id : this.hover === s.id ? null : this.hover; cx.notify(); })
        .on_click((_e, cx) => {
          if (this.dragged) return;
          run("space.select", { id: s.id });
          this.visit(s, cx);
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
    const px = w.role === "agent" ? CREATURES[w.kind].size * 265 * z : PERSON_SIZE * 265 * z;
    const here = this.snap ? this.town.position(p, now) : p.to;
    const X = (at.x + (here.x - 0.5) * w.d) * z, Y = (at.y + (here.y - 0.5) * w.d) * z;
    const action = p.moving ? "walk" : w.role === "person" ? "walk" : { working: "work", blocked: "call", done: "call", idle: "sleep" }[w.status];
    const name = w.role === "agent" ? `${CREATURES[w.kind].art}-${action}` : `person-${w.kind}-walk`;
    const side = p.left ? "" : "r";
    const paths = (FRAMES[name] ?? [0, 1, 2, 3]).map((k) => `${ART}${name}-${side}${k}.png`);
    const alive = p.moving || w.role === "agent";
    const id = `who-${w.key}-${this.epoch}`;
    const move = { duration: this.snap || !p.moving ? 0 : Math.max(1, p.t0 + p.dur - now), easing: "linear" };
    if (p.moving && !this.snap) { if (p.leg?.t0 !== p.t0 || p.leg.epoch !== this.epoch) p.leg = { t0: p.t0, epoch: this.epoch, move }; }
    const el = div().id(id).absolute().w(px).h(px).left(X - px / 2).top(Y - px * 0.82)
      .transition("left", p.leg && p.moving && !this.snap ? p.leg.move : move).transition("top", p.leg && p.moving && !this.snap ? p.leg.move : move)
      .child(alive ? flipbook(`${id}-${name}${side}`, paths, PERIOD[action]) : still(paths[1], `${id}-still${side}`));
    if (w.pane) el.cursor_pointer().on_click((_e, cx) => {
      if (this.dragged) return;
      cx.stop_propagation();
      run("space.select", { id: w.home });
      run(w.role === "agent" ? "agent.focus" : "pane.focus", { terminal: w.key });
    });
    const close = this.street();
    const line = p.say ?? (close && w.role === "agent" ? this.lines[w.key] : null);
    if (w.role === "agent" && w.status === "blocked" && !close) el.child(div().absolute().top(-6).left(px / 2 - 7).size(14).rounded(7).bg(LIGHT.blocked).flex().items_center().justify_center().text_size(10).font_bold().text_color("#fff").child("!"));
    if (close && (w.role === "agent" || p.say)) {
      const wide = p.say ? 130 : 210;
      el.child(v_flex().absolute().left(px / 2 - wide / 2).bottom(px * 0.96).w(wide).items_center()
        .child(v_flex().max_w(wide).px(8).py(4).gap(1).rounded(5).bg(INK).border(1).border_color(w.role === "agent" ? LIGHT[w.status] : EDGE)
          .when(w.role === "agent", (b) => b.child(div().max_w(wide - 18).truncate().text_size(10.5).font_semibold().text_color(PARCHMENT).child(`${w.name ?? "Agent"} · ${SAYS[w.status]}`))
            .child(div().max_w(wide - 18).truncate().text_size(10).text_color("#c9bd9f").child(w.title || "")))
          .when(line, (b) => b.child(div().max_w(wide - 18).truncate().text_size(9.5).text_color("#a89c82").child(line)))));
    }
    return el;
  }

  button(id, text, tip, act) {
    return div().id(id).size(26).flex().items_center().justify_center().rounded(4).bg(INK).border(1).border_color(EDGE)
      .text_size(14).text_color(PARCHMENT).hover((s) => s.bg("#2b241b")).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(text);
  }

  render(cx) {
    const list = spaces(), now = Date.now(), k = settings().zoom ?? 1;
    const slots = assign(shared("aoa.slots") ?? {}, list.map((s) => s.id));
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
    const byDepth = [...list].sort((a, b) => this.at(a.id).y - this.at(b.id).y);
    const near = new Set(list.filter(inView).map((s) => s.id));
    const folk = this.gliding ? [] : [...this.town.people.values()].filter((p) => near.has(p.home)).sort((a, b) => a.to.y - b.to.y);

    const world = div().id("world").absolute().left(W / 2 - this.cam.x * z).top(H / 2 - this.cam.y * z).w(land.w * z).h(land.h * z)
      .transition("left", move).transition("top", move);
    const put = (id, x, y, w, h, path) => div().id(id).absolute().left(x * z).top(y * z).w(w * z + 1).h(h * z + 1)
      .transition("left", move).transition("top", move).transition("width", move).transition("height", move)
      .child(image(ART + path).id(`${id}-img`).size_full());
    const cells = Array.from({ length: land.cols * land.rows }, (_, i) => tileAt(i, land.cols)).sort((a, b) => a.row - b.row);
    for (const t of cells) world.child(put(`tile-${t.col}-${t.row}`, t.col * TILE.w, t.row * STEP, TILE.w, TILE.h,
      `${TERRAIN[(t.row) % TERRAIN.length]}${t.row ? "-over" : ""}${t.flip ? "-flip" : ""}.webp`));
    for (const s of byDepth) world.child(this.settlement(s, s.active));
    for (const p of folk) world.child(this.person(p, now));
    for (const c of this.clouds(land)) {
      if (Math.abs(c.x - this.cam.x) * z > W / 2 + c.w * z || Math.abs(c.y - this.cam.y) * z > H / 2 + c.w * z) continue;
      const bank = put(`cloud-${c.id}`, c.x - c.w / 2, c.y - c.h / 2, c.w, c.h, `cloud-${c.art}.webp`);
      world.child(bank);
    }
    if (!this.gliding) for (const s of byDepth) world.child(this.label(s, s.active));
    const sea = Math.max(W, H);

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
      .child(div().absolute().left((W - sea) / 2).top((H - sea) / 2).size(sea).child(image(`${ART}cloud-sea.webp`).id("sea").size_full()))
      .child(world)
      .child(v_flex().absolute().right(10).bottom(10).gap(5)
        .child(this.button("map-in", "+", "Closer", (cx) => { this.cam.s *= 1.6; this.glide(cx); }))
        .child(this.button("map-out", "−", "Further", (cx) => { this.cam.s /= 1.6; this.glide(cx); }))
        .child(this.button("map-home", "⌂", "Home", (cx) => { this.goHome(); this.glide(cx); }))
        .child(this.button("map-far", "◎", "The whole realm", (cx) => { this.goFar(); this.glide(cx); }))
        .child(this.button("map-full", this.full ? "×" : "⤢", this.full ? "Close" : "Fill the window", () => this.expand())));
  }
}
