// CPU, memory, swap and GPU of this computer, drawn to match the Git graph panel.
// Read-only and local: it reads /proc and runs ps and nvidia-smi, and only while on screen.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, layout, settings, shared, setShared, theme, window } from "herdr";
import { PARTS, RATES, choices, showing, heat, NEON, cpuList, parseStat, usage, parseMeminfo, parsePs, parseGpu } from "./sys.js";
import { SHAPES } from "./shapes.js";

const KEY = "aoa.system";
const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, child) => hit ?? find(child, id), null);
const visible = () => {
  const root = layout(), panel = find(root, "panel");
  return !panel || (!panel.hidden && find(root, "panel-body")?.active === "system");
};
const hot = (t, percent) => heat(percent, [t.ansi2, t.ansi3, t.ansi1].every(Boolean) ? [t.ansi2, t.ansi3, t.ansi1] : NEON);
const linux = () => window()?.platform === "linux";
const gb = kb => (kb / 1048576).toFixed(1);
const pct = v => v === null || v === undefined ? "–" : `${Math.round(v)}%`;

// The neon is pictures (tools/neon.py draws them): soft light is beyond what live shapes can do.
const ART = "mods/aoa-system/art/";
// Every picture, asked for once at no size, so a new reading never waits for its file.
const ALL = [...Array.from({ length: 51 }, (_, i) => [`dial-${i * 2}`, `bar-${i * 2}`]).flat(),
  "tile-off", ...Array.from({ length: 11 }, (_, i) => `tile-${i * 10}`),
  ...["cpu", "ram", "swap", "gpu"].map(n => `sign-${n}`), ...[..."0123456789", "dot", "percent"].map(n => `digit-${n}`)];
const preload = () => div().absolute().left(0).top(0).size(1).overflow_hidden().opacity(0)
  .children(ALL.map(n => image(`${ART}${n}.webp`).absolute().left(0).top(0).size(1)));
const near = (percent, step) => Math.round(Math.min(100, Math.max(0, percent ?? 0)) / step) * step;
const picture = (name, w, h) => image(`${ART}${name}.webp`).w(w).h(h).flex_none();

// A word or number in neon, `tall` px high. Pictures carry a margin for their glow, so they overlap.
const MARGIN = 60, SIGN = 160, DIGIT = 170;
function sign(word, tall) {
  const h = tall * (SIGN + 2 * MARGIN) / SIGN, pad = tall * MARGIN / SIGN, w = h * SHAPES[word];
  return div().relative().w(w - 2 * pad).h(tall).flex_none()
    .child(div().absolute().left(-pad).top(-pad).child(picture(`sign-${word.toLowerCase()}`, w, h)));
}
function digits(text, tall) {
  const h = tall * (DIGIT + 2 * MARGIN) / DIGIT, pad = tall * MARGIN / DIGIT, gap = tall * 0.24;
  let x = 0;
  const parts = [...text].filter(c => SHAPES[c]).map(c => {
    const w = h * SHAPES[c], name = { ".": "dot", "%": "percent" }[c] ?? c;
    const part = div().absolute().left(x - pad).top(-pad).child(picture(`digit-${name}`, w, h));
    x += w - 2 * pad + gap;
    return part;
  });
  return div().relative().w(Math.max(0, x - gap)).h(tall).flex_none().children(parts);
}

// A speedometer: a bent glass tube that lights up to the value, and a steel needle.
function dial(t, size, percent, reading, small) {
  const known = percent !== null && percent !== undefined, tall = size > 180 ? 27 : 17;
  // The picture's own margins are only glow: let them run under the neighbours.
  return div().relative().w(size).h(size * 0.86).mt(-size * 0.06).flex_none()
    .child(div().absolute().left(0).top(0).child(picture(`dial-${near(percent, 2)}`, size, size * 0.9)))
    .child(v_flex().absolute().left(0).top(size * 0.625).w(size).items_center().gap(size > 180 ? 9 : 5)
      .child(known ? digits(reading, tall) : div().h(tall).child("–"))
      .child(div().text_size(size > 180 ? 11.5 : 10.5).line_height("13px").text_color(t.muted).child(small)));
}

export default class System extends View {
  init(_props, cx) {
    this.width = 0; this.settingsOpen = false; this.last = 0;
    this.stat = null; this.statAt = 0; this.cpu = null; this.mem = null; this.top = []; this.gpus = null; this.gpuError = null; this.host = "";
    // One tick a second; the chosen rate decides which ticks read.
    cx.timer.every(1000, cx => {
      if (visible() && window()?.visible !== false && Date.now() - this.last >= choices(shared(KEY)).rate * 1000 - 100) this.sample(cx);
    });
  }

  wants(cfg, id) { return showing(cfg[id], id === "gpu" ? this.gpuFound() : linux()); }
  gpuFound() { return Boolean(this.gpus?.length); }

  sample(cx) {
    if (this.busy) return;
    this.busy = true;
    const cfg = choices(shared(KEY)), now = Date.now();
    this.last = now;
    cx.spawn(async cx => {
      const read = async (cmd, args) => {
        const r = await exec(cmd, args, { timeout: 8000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || `${cmd} failed`).trim().split("\n")[0]);
        return r.stdout;
      };
      try {
        await Promise.all([this.readCpu(cfg, read), this.readMemory(cfg, read), this.readGpu(cfg, read, now)]);
      } finally { this.busy = false; cx.notify(); }
    });
  }

  async readCpu(cfg, read) {
    if (!linux() || (cfg.dial === "off" && cfg.cores === "off")) return;
    try {
      const look = async () => {
        const [present, host, ...stat] = (await read("cat", ["/sys/devices/system/cpu/present", "/proc/sys/kernel/hostname", "/proc/stat"])).split("\n");
        return { present, host, stat: parseStat(stat.join("\n")) };
      };
      // Usage is the change between two looks. After a pause (panel closed, window hidden) the last
      // one is too old to compare with, so take a fresh pair.
      let before = Date.now() - this.statAt < cfg.rate * 3000 ? this.stat : null;
      if (!before) { before = (await look()).stat; await read("sleep", ["0.5"]); }
      const now = await look();
      this.cpu = usage(before, now.stat, cpuList(now.present));
      this.stat = now.stat; this.statAt = Date.now(); this.host = now.host; this.cpuError = null;
    } catch (e) { this.cpu = null; this.cpuError = String(e.message ?? e); }
  }

  async readMemory(cfg, read) {
    if (!linux() || (cfg.ram === "off" && cfg.swap === "off" && cfg.top === "off")) return;
    try {
      this.mem = parseMeminfo(await read("cat", ["/proc/meminfo"]));
      this.top = cfg.top === "off" ? [] : parsePs(await read("ps", ["-eo", "rss=,pid=,comm=", "--sort=-rss"]), this.mem?.ram.total);
      this.memError = null;
    } catch (e) { this.mem = null; this.top = []; this.memError = String(e.message ?? e); }
  }

  async readGpu(cfg, read, now) {
    // Without a card, look again only now and then.
    if (cfg.gpu === "off" || (this.gpuError && now < this.gpuRetry)) return;
    try {
      this.gpus = parseGpu(await read("nvidia-smi", ["--query-gpu=name,utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"]));
      this.gpuError = this.gpus.length ? null : "No NVIDIA GPU found";
    } catch { this.gpus = null; this.gpuError = "No NVIDIA GPU found"; }
    if (this.gpuError) this.gpuRetry = now + 60000;
  }

  save(patch, cx) {
    setShared(KEY, { ...choices(shared(KEY)), ...patch });
    this.gpuError = null; this.last = 0;
    this.sample(cx);
    cx.notify();
  }

  section(t, id, title, note) {
    return v_flex().id(id).flex_none().w_full().px(14).pt(13).pb(9).gap(10).border_b(1).border_color(t.border)
      .child(h_flex().gap(9).items_center()
        .child(sign(title, 17))
        .child(div().flex_1())
        .child(div().min_w(0).truncate().text_color(t.muted).child(note ?? "")));
  }

  missing(t, text) { return div().text_color(t.muted).child(text ?? (linux() ? "Reading…" : "Needs Linux")); }

  // A straight tube, like a sign only partly switched on, with its reading beside it.
  bar(percent, inner) {
    const w = inner - 58;
    return h_flex().gap(8).items_center().justify_between()
      .child(div().ml(-6).child(picture(`bar-${near(percent, 2)}`, w, w * 288 / 1980)))
      .child(digits(pct(percent), 15));
  }

  cores(t, inner) {
    // 4, 6, 8 or 12 across, so the usual core counts make a full block.
    const list = this.cpu.cores, columns = [12, 8, 6, 4].find(n => n * 58 <= inner) ?? 4;
    const w = Math.floor((inner + 6) / columns), h = Math.round(w * 120 / 195);
    const rows = Array.from({ length: Math.ceil(list.length / columns) }, (_, i) => list.slice(i * columns, (i + 1) * columns));
    return v_flex().mx(-3).children(rows.map(row => h_flex().children(row.map(c => {
      const dead = c.off || c.use === null;
      return div().id(`core-${c.id}`).relative().w(w).h(h).flex_none()
        .tooltip(c.off ? `Core ${c.id} is switched off` : `Core ${c.id}: ${pct(c.use)}`)
        .child(div().absolute().left(0).top(0).child(picture(`tile-${dead ? "off" : near(c.use, 10)}`, w, h)))
        .child(v_flex().absolute().left(0).top(0).w(w).h(h).items_center().justify_center()
          .child(div().text_size(9).line_height("10px").text_color(c.off ? t.unknown : t.muted).child(String(c.id)))
          .child(div().text_size(12).line_height("14px").font_semibold().text_color(c.off ? t.unknown : "#ffffff").child(c.off ? "off" : pct(c.use))));
    }))));
  }

  readings(t, cfg, inner) {
    const out = [], show = id => this.wants(cfg, id);
    if (show("dial") || show("cores")) {
      const off = this.cpu?.cores.filter(c => c.off).length ?? 0, n = this.cpu?.cores.length;
      let cpu = this.section(t, "sys-cpu", "CPU", n ? `${n} virtual cores${off ? `, ${off} off` : ""}` : "");
      if (!this.cpu) cpu = cpu.child(this.missing(t, this.cpuError));
      else {
        if (show("dial")) cpu = cpu.child(h_flex().justify_center().child(dial(t, Math.min(250, inner), this.cpu.total, pct(this.cpu.total), "usage")));
        if (show("cores")) cpu = cpu.child(this.cores(t, inner));
      }
      out.push(cpu);
    }
    const ram = this.mem?.ram, swap = this.mem?.swap;
    if (show("ram") || show("top")) {
      let box = this.section(t, "sys-ram", "RAM", ram ? `${gb(ram.used)} of ${gb(ram.total)} GB` : "");
      if (!this.mem) box = box.child(this.missing(t, this.memError));
      else {
        if (show("ram")) box = box.child(this.bar(ram.percent, inner));
        if (show("top")) box = box.child(v_flex().gap(3).children(this.top.map(p => h_flex().id(`proc-${p.pid}`).gap(8).items_center()
          .tooltip(`Process ${p.pid}, ${gb(p.rss)} GB`)
          .child(div().size(9).flex_none().rounded_full().bg(hot(t, p.percent)))
          .child(div().flex_1().min_w(0).truncate().child(p.name))
          .child(div().flex_none().text_color(t.muted).child(`${p.percent.toFixed(1)}%`)))));
      }
      out.push(box);
    }
    // A computer with no swap has nothing to show unless asked for.
    if (showing(cfg.swap, linux() && (!swap || swap.total > 0))) {
      let box = this.section(t, "sys-swap", "SWAP", swap?.total ? `${gb(swap.used)} of ${gb(swap.total)} GB` : "");
      box = !this.mem ? box.child(this.missing(t, this.memError))
        : !swap.total ? box.child(this.missing(t, "No swap set up"))
        : box.child(this.bar(swap.percent, inner));
      out.push(box);
    }
    if (show("gpu")) {
      if (!this.gpuFound()) out.push(this.section(t, "sys-gpu", "GPU", "").child(this.missing(t, this.gpuError ?? "Reading…")));
      else for (const [i, g] of this.gpus.entries()) {
        const size = Math.min(190, Math.floor(inner / 2) - 2);
        out.push(this.section(t, `sys-gpu-${i}`, "GPU", `${this.gpus.length > 1 ? `${i + 1}: ` : ""}${g.name.replace(/^NVIDIA /, "")}`)
          .child(h_flex().gap(4).justify_center()
            .child(dial(t, size, g.use, pct(g.use), "usage"))
            .child(dial(t, size, g.used / g.total * 100, g.used.toFixed(1), `GB of ${Math.round(g.total)} VRAM`))));
      }
    }
    return out.length ? out : [div().id("sys-none").p(14).text_color(t.muted).child(linux() || this.gpuFound() ? "Everything is switched off. Use ⚙ to bring parts back." : "Nothing to read on this computer. ⚙ explains why.")];
  }

  options(t, cfg, cx) {
    const segmented = (id, items, current, pick) => h_flex().flex_none().border(1).border_color(t.border)
      .children(items.map(([value, name]) => div().id(`${id}-${value}`).h(22).px(9).flex().items_center().text_size(12).cursor_pointer()
        .when(current === value, el => el.bg(t.selected).font_medium()).when(current !== value, el => el.hover(s => s.bg(t.hover)))
        .on_click((_e, cx) => pick(value, cx)).child(name)));
    const why = id => id === "gpu" ? (this.gpuFound() ? null : this.gpuError) : linux() ? null : "Needs Linux";
    const row = (id, name, note, control) => h_flex().id(id).w_full().px(14).py(8).gap(8).items_center().border_b(1).border_color(t.border)
      .child(v_flex().flex_1().min_w(0).child(div().truncate().child(name))
        .when(Boolean(note), el => el.child(div().text_size(11.5).text_color(t.muted).child(note))))
      .child(control);
    return [
      div().id("sys-help").px(14).py(8).text_color(t.muted).border_b(1).border_color(t.border).child("Auto shows a part when this computer can read it."),
      ...PARTS.map(([id, name]) => row(`set-${id}`, name, why(id),
        segmented(`set-${id}`, [["auto", "Auto"], ["on", "On"], ["off", "Off"]], cfg[id], (v, cx) => this.save({ [id]: v }, cx)))),
      row("set-rate", "Refresh every", null, segmented("set-rate", RATES.map(r => [r, `${r} s`]), cfg.rate, (v, cx) => this.save({ rate: v }, cx))),
      div().id("sys-reset-row").px(14).py(10).child(h_flex().child(div().id("sys-reset").px(9).py(3).border(1).border_color(t.border).cursor_pointer()
        .hover(s => s.bg(t.hover)).on_click((_e, cx) => this.save(choices(null), cx)).child("Reset"))),
    ];
  }

  render(cx) {
    const t = theme(), cfg = choices(shared(KEY));
    if (visible() && !this.last) this.sample(cx);
    const width = (this.width || 440 * settings().zoom) / settings().zoom, inner = Math.max(200, Math.floor(width - 28));
    const gear = div().id("sys-settings").h(24).px(7).flex_none().flex().items_center().justify_center().cursor_pointer()
      .border(1).border_color(t.border).text_size(12).hover(s => s.bg(t.hover)).when(this.settingsOpen, el => el.bg(t.selected))
      .tooltip(this.settingsOpen ? "Back to the readings" : "Choose what is shown")
      .on_click((_e, cx) => { this.settingsOpen = !this.settingsOpen; cx.notify(); })
      .child(this.settingsOpen ? "‹ Back" : "⚙");
    return v_flex().id("aoa-system").relative().size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(12.5)
      .on_size_change((size, cx) => { if (size.width !== this.width) { this.width = size.width; cx.notify(); } })
      .child(preload())
      .child(h_flex().h(38).flex_none().pl(14).pr(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/aoa-system/speedometer.svg").size(13).flex_none().text_color(t.foreground))
        .child(div().flex_none().font_semibold().child(this.settingsOpen ? "System settings" : "System"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(this.host))
        .child(gear))
      .child(v_flex().id("system-scroll").flex_1().min_h(0).overflow_y_scrollbar()
        .children(this.settingsOpen ? this.options(t, cfg, cx) : this.readings(t, cfg, inner)));
  }
}
