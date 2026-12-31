// The ⚙ panel: a small window of grouped settings beside the map. Everything
// saves at once and the maps follow.
import { div } from "gpui-kit";
import { h_flex, v_flex, Slider, SliderState, SliderTrack, SliderIndicator, SliderThumb, Input, InputState } from "gpui-base";
import { shared, setShared, layoutOptions, props, closeOverlay, spaces, checking } from "herdr";
import { GROUPS, ITEMS, PRESETS, defaults, resolve, without, preset, setLimit, live } from "./settings.js";
import { STAGES, stageFor, measure } from "./growth.js";

const PAGE = "#0d0a07", CARD = "#1d1711", EDGE = "#a08552", INK = "#fff6df", FAINT = "#d3c5a3", GOLD = "#ffcc5e", DARK = "#050403", ON = "#f0b43c", ONINK = "#1a1206";
export const PANEL = { width: 344, height: 800 };

export class Panel {
  constructor(config) { this.config = config; }

  init(cx) {
    this.open = new Set([props()?.group ?? "power"]);
    this.sliders = {};
    this.now = this.values();
    for (const item of Object.values(ITEMS)) if (item.kind === "slider") {
      const state = SliderState.new({ min: item.min, max: item.max, step: item.step, value: this.now[item.key] });
      state.on("change", (v, cx) => { this.moving = { key: item.key, value: v }; cx.notify(); });
      state.on("release", (v, cx) => { this.moving = null; this.save({ [item.key]: v }); cx.notify(); });
      this.sliders[item.key] = state;
    }
    this.base = InputState.new({ placeholder: ITEMS.base.placeholder, value: this.now.base });
    this.typing = new Set();
    const keep = (_e, cx) => { if (this.base.value().trim() !== this.now.base) this.save({ base: this.base.value().trim() }); cx.notify(); };
    this.base.on("blur", keep); this.base.on("submit", keep);
    this.bounds = [1, 2, 3, 4].map((i) => {
      const state = InputState.new({ value: "" });
      const done = (_e, cx) => {
        const n = parseInt(state.value().replace(/\D/g, ""), 10);
        if (Number.isFinite(n) && n !== this.limits()[i]) this.bound(i, n); else state.set_value(String(this.limits()[i]));
        cx.notify();
      };
      state.on("focus", () => { this.typing.add(state); });
      state.on("blur", (e, cx) => { this.typing.delete(state); done(e, cx); }); state.on("submit", done);
      return state;
    });
    this.fill();
    if (!checking()) cx.timer.every(700, (cx) => this.watch(cx));
  }

  // The live line follows the maps, which read git on their own time.
  watch(cx) {
    const seen = JSON.stringify(live.git);
    if (seen !== this.seen) { this.seen = seen; cx.notify(); }
  }

  values() { return resolve(this.config(), layoutOptions(), shared("aoa.settings")); }
  save(patch) { if (!checking()) setShared("aoa.settings", { ...(shared("aoa.settings") ?? {}), ...patch }); this.now = this.values(); this.fill(); }
  reset(group) { setShared("aoa.settings", without(shared("aoa.settings") ?? {}, group)); this.now = this.values(); this.fill(true); }
  resetAll() { setShared("aoa.settings", null); this.now = this.values(); this.fill(true); }

  // Controls that hold their own state are told what is saved.
  fill(all) {
    if (all) { for (const [key, state] of Object.entries(this.sliders)) state.set_value(this.now[key]); this.base.set_value(this.now.base); }
    this.bounds.forEach((state, i) => { const v = String(this.limits()[i + 1]); if (!this.typing.has(state) && state.value() !== v) state.set_value(v); });
  }

  // Which way of counting the numbers shown belong to: Smart uses the active space's.
  counting() {
    const s = spaces().find((x) => x.active), info = s && live.git[s.id];
    if (info) return { name: s.name, info, ...measure(info, this.now.growth) };
    return { name: s?.name, info: null, reading: !!s && live.git[s.id] === undefined, kind: this.now.growth === "smart" ? "total" : this.now.growth, count: 0 };
  }
  limits() { return this.now.limits[this.counting().kind]; }
  bound(i, n) { const { kind } = this.counting(); this.save({ limits: { ...this.now.limits, [kind]: setLimit(this.now.limits[kind], i, n) } }); }

  // ---- parts ----

  tap(id, el, act) { return el.id(id).cursor_pointer().on_click((_e, cx) => { act(cx); cx.notify(); }); }

  toggle(item) {
    const on = this.now[item.key];
    return this.tap(`set-${item.key}`, h_flex().w_full().min_h(26).items_center().justify_between().gap(10), () => this.save({ [item.key]: !on }))
      .child(this.words(item))
      .child(div().relative().flex_none().w(34).h(18).rounded(9).border(1).border_color(on ? GOLD : EDGE).bg(on ? ON : DARK)
        .child(div().id(`knob-${item.key}`).absolute().top(2).left(on ? 18 : 2).size(12).rounded(6).bg(on ? ONINK : FAINT).transition("left", 120)));
  }

  words(item) {
    return v_flex().flex_1().min_w(0).child(div().text_size(12.5).text_color(INK).child(item.label)).when(item.hint, (el) => el.child(div().text_size(10.5).line_height(1.3).text_color(FAINT).child(item.hint)));
  }

  slider(item) {
    const state = this.sliders[item.key], v = this.moving?.key === item.key ? this.moving.value : this.now[item.key];
    return v_flex().w_full().child(h_flex().w_full().justify_between().child(this.words(item)).child(div().flex_none().text_size(12).text_color(GOLD).child(`${v}${item.unit}`)))
      .child(Slider.new(state).w_full().child(SliderTrack.new(state).flex().items_center().h(20).w_full().child(
        SliderIndicator.new(state).relative().w_full().h(5).rounded(3).bg(DARK).border(1).border_color(EDGE).range_style((f) => f.rounded(3).bg(ON))
          .child(SliderThumb.new(state).size(14).rounded(7).bg(INK).ml(-7)))));
  }

  chips(id, choices, current, act) {
    return h_flex().w_full().flex_wrap().gap(5).children(choices.map(([value, label]) => this.tap(`${id}-${value}`, div(), () => act(value))
      .px(9).py(3).rounded(4).border(1).border_color(value === current ? GOLD : EDGE).bg(value === current ? ON : DARK).text_size(11.5).text_color(value === current ? ONINK : INK).child(label)));
  }

  choice(item) { return v_flex().w_full().gap(4).child(this.words(item)).child(this.chips(`set-${item.key}`, item.choices, this.now[item.key], (v) => this.save({ [item.key]: v }))); }

  text(item) {
    return h_flex().w_full().items_center().justify_between().gap(10).child(this.words(item))
      .child(Input.new(this.base).w(150).h(26).px(8).rounded(4).border(1).border_color(EDGE).bg(DARK).text_size(12).text_color(INK));
  }

  counts(item) {
    const c = this.counting(), limits = this.now.limits[c.kind], usual = defaults(this.config(), layoutOptions()).limits[c.kind];
    const what = { branch: "on this branch", total: "in the whole repo", week: "in 7 days", month: "in 30 days", quarter: "in 90 days" }[c.kind];
    const step = (i, sign) => this.tap(`lim-${i}-${sign}`, div(), () => this.bound(i, limits[i] + sign * (limits[i] >= 50 ? 10 : limits[i] >= 20 ? 5 : 1)))
      .size(24).flex().flex_none().items_center().justify_center().rounded(4).border(1).border_color(EDGE).bg(DARK).text_size(14).text_color(INK).child(sign > 0 ? "+" : "−");
    const fit = Object.keys(PRESETS).find((n) => String(preset(n, usual)) === String(limits));
    return v_flex().w_full().gap(5)
      .child(h_flex().w_full().justify_between().child(div().text_size(12.5).text_color(INK).child(`${item.label} ${what}`)))
      .children([1, 2, 3, 4].map((i) => h_flex().w_full().items_center().gap(5)
        .child(div().flex_1().text_size(12).text_color(FAINT).child(STAGES[i][0].toUpperCase() + STAGES[i].slice(1)))
        .child(step(i, -1)).child(Input.new(this.bounds[i - 1]).w(58).h(24).px(6).rounded(4).border(1).border_color(EDGE).bg(DARK).text_size(12).text_color(INK)).child(step(i, 1))))
      .child(this.chips("preset", [["quick", "Quick"], ["normal", "Normal"], ["epic", "Epic"]], fit, (n) => this.save({ limits: { ...this.now.limits, [c.kind]: preset(n, usual) } })))
      .child(div().text_size(11.5).text_color(GOLD).child(c.info ? `${c.name}: ${c.count} commit${c.count === 1 ? "" : "s"} → ${STAGES[stageFor(c.count, limits)]}` : c.reading ? `${c.name}: reading its history…` : `${c.name ?? "This space"}: no git repository → camp`));
  }

  row(item) {
    return { switch: () => this.toggle(item), slider: () => this.slider(item), choice: () => this.choice(item), text: () => this.text(item), limits: () => this.counts(item) }[item.kind]();
  }

  render(cx) {
    this.now = this.values();
    const kind = this.counting().kind;
    if (kind !== this.kind) { this.kind = kind; cx.timer.after(0, () => this.fill()); }
    return v_flex().id("aoa-settings").size_full().bg(PAGE).border(1).border_color(EDGE).rounded(8).overflow_hidden()
      .child(h_flex().flex_none().w_full().h(40).px(14).items_center().justify_between().border_b(1).border_color(EDGE)
        .child(div().text_size(14).font_semibold().text_color(INK).child("Realm settings"))
        .child(h_flex().gap(12).child(this.tap("reset-all", div(), () => this.resetAll()).text_size(11.5).text_color(FAINT).child("Reset all"))
          .child(this.tap("close", div(), () => closeOverlay(props().overlay)).text_size(16).text_color(INK).child("×"))))
      .when(this.now.lowPower, (el) => el.child(div().flex_none().w_full().px(14).py(6).text_size(11).text_color(GOLD).child("Low power is on: movement and weather are paused.")))
      .child(v_flex().id("aoa-settings-list").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8).children(GROUPS.map((g) => {
        const open = this.open.has(g.id);
        return v_flex().flex_none().w_full().rounded(6).bg(CARD).border(1).border_color("#5c4b2e")
          .child(this.tap(`group-${g.id}`, h_flex().w_full().h(34).px(10).items_center().justify_between(), () => { open ? this.open.delete(g.id) : this.open.add(g.id); })
            .child(div().text_size(13).font_semibold().text_color(GOLD).child(`${open ? "▾" : "▸"}  ${g.title}`)))
          .when(open, (el) => el.child(v_flex().w_full().px(12).pb(10).gap(9).children(g.items.map((i) => this.row(i)))
            .child(h_flex().w_full().justify_end().child(this.tap(`reset-${g.id}`, div(), () => this.reset(g.id)).text_size(11).text_color(FAINT).child("Reset group")))));
      })));
  }
}
