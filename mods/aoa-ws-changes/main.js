import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, v_virtual_list, v_resizable, resizable_panel } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, layout } from "herdr";
import { changed, emphasise, language, spans, wrap } from "./text.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const key = () => JSON.stringify(location());
const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, child) => hit ?? find(child, id), null);
// Hidden behind another panel, this copy does no work.
const visible = () => {
  const root = layout(), panel = find(root, "panel");
  return !panel || (!panel.hidden && find(root, "panel-body")?.active === "changes");
};

// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const countLines = (text) => text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
const MAX_LINES = 5000;
// Widest advance among common code fonts (0.55 to 0.602 em), so a wrapped row never overflows.
const rowHeight = size => Math.ceil(size * 1.55), charWidth = size => size * 0.605;

// Text draws a tab as nothing: pad each to the next 4-column stop.
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

// Numbers, colors and compares each diff line once, so a frame only draws the rows on screen.
function diffRows(lines, path) {
  const lang = language(path ?? "");
  let old = 0, next = 0, was = null, now = null; // was, now: a comment or string left open on each side
  const paint = (row, side) => {
    const open = side === "-" ? was : now, result = spans(row.text, lang, open);
    row.spans = result.spans;
    if (side !== "+") was = result.open;
    if (side !== "-") now = result.open;
    return row;
  };
  const rows = lines.map((line) => {
    const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/.exec(line);
    if (match) { old = +match[1]; next = +match[2]; was = now = null; return { kind: "@", text: line }; }
    const kind = line[0], text = untab(line.slice(1)).replace(/\r$/, "");
    if (kind === "-") return paint({ kind, old: old++, text }, "-");
    if (kind === "+") return paint({ kind, next: next++, text }, "+");
    if (kind === " ") return paint({ kind, old: old++, next: next++, text }, " ");
    return { kind: "", text: line.replace(/^\\ /, "") };
  });
  // A run of removals followed by additions is an edit: line them up and mark the words that differ.
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind !== "-") { i++; continue; }
    let mid = i;
    while (rows[mid]?.kind === "-") mid++;
    let end = mid;
    while (rows[end]?.kind === "+") end++;
    for (let k = 0; k < Math.min(mid - i, end - mid); k++) {
      const a = rows[i + k], b = rows[mid + k], diff = changed(a.text, b.text);
      if (!diff) continue;
      a.spans = emphasise(a.spans, diff.before);
      b.spans = emphasise(b.spans, diff.after);
    }
    i = Math.max(end, i + 1);
  }
  return rows;
}

export default class Changes extends View {
  init(_props, cx) {
    this.files = []; this.rows = []; this.lines = []; this.gutterChars = 3; this.width = 0; this.message = ""; this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => {
      const hadMessage = Boolean(this.message.trim());
      this.message = this.input.value();
      if (hadMessage !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context || !visible()) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading || this.busy) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  // One visit to a folder: results from an earlier visit to the same folder are stale too.
  current(context) {
    return this.context === context && key() === context.key;
  }

  refresh(cx, force = false) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      this.context?.watch?.pending?.cancel();
      this.context = { key: next, on, dirtyAt: 0 }; this.root = null; this.files = []; this.open = null;
      this.setLines([]); this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.closed = false; this.limited = false;
      this.loading = false;
    }
    // A load left behind in another folder (a slow git, a read that never ends) must not hold this one.
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading || this.busy) return;
    if (force || (context.catchUp && !context.dirtyAt)) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: force || visiting || context.catchUp,
      allowInactive: force || visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (!this.current(context)) return;
        if (top.code !== 0) { this.root = null; this.files = []; this.setLines([]); this.open = null; this.error = "Not a git repository"; return; }
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        this.watch(root, context, cx);
        const scan = await repoStatus(root, on, request, cx, () => this.context === context);
        if (!scan || !this.current(context)) return;
        const { status, started, pollAt, watchAt } = scan;
        context.lastStatus = started;
        context.pollAt = pollAt;
        context.watchAt = watchAt;
        // A failed scan still answers the edit that asked for it: retrying at once would spin.
        if (context.dirtyAt <= started) context.dirtyAt = 0;
        if (scan.error) throw scan.error;
        if (status.code !== 0) throw new Error(status.stderr);
        if (request.urgent && request.after > started) context.catchUp = true;
        const entries = status.stdout.split("\0").filter(Boolean), shown = entries.slice(0, 1000);
        const tracked = shown.some(entry => !entry.startsWith("??"));
        const hasHead = tracked && (await git(["rev-parse", "--verify", "HEAD"])).code === 0;
        const stats = {};
        let uncounted = null;
        const results = !tracked ? [] : hasHead ? [await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])] : [await git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), await git(["diff", "--numstat", "-z", "--no-renames"])];
        for (const result of results) {
          // One file git can't read fails the count for all: still list them, and say so.
          if (result.code !== 0) { uncounted = result.stderr.trim().split("\n")[0].replace(/^(error|fatal): /, ""); continue; }
          for (const entry of result.stdout.split("\0")) {
            const [a, d, ...parts] = entry.split("\t");
            if (!parts.length) continue;
            const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const files = [];
        for (const entry of shown) {
          const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
          // Removed from the index but still on disk: git lists it twice. One row per path.
          if (fresh && files.some(f => f.path === path)) continue;
          const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
          const s = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
          const stat = stats[path] ?? { add: 0, del: 0 };
          files.push({ path, status: s, fresh, ...stat });
        }
        if (!this.current(context)) return;
        this.root = root; this.on = on; this.hasHead = hasHead; this.files = files; this.limited = entries.length > 1000; this.error = uncounted && `Line counts aren't available: ${uncounted}`;
        if (this.open && !files.some((f) => f.path === this.open)) { this.open = null; this.setLines([]); }
        // The first file's diff shows until you pick another.
        if (!this.open && !this.closed && files.length) this.open = files[0].path;
        if (this.open) {
          try { await this.load(this.open, context); }
          catch (e) { if (this.current(context)) this.setLines([` ${String(e.message ?? e).split("\n")[0].replace(/^(error|fatal): /, "")}`].map(l => l.trim())); }
        }
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  async load(path, context) {
    const file = this.files.find((f) => f.path === path), root = this.root, on = this.on;
    if (!file) return;
    let lines;
    if (file.fresh || (!this.hasHead && file.status === "A")) {
      const text = await readTextFile(`${root}/${path}`, { on }).catch(() => null);
      if (text === null) lines = ["Cannot preview this file (binary, too large, or unreadable)"];
      else if (text.includes("\0")) lines = ["Binary file · no text diff"];
      else {
        file.add = countLines(text);
        lines = [`@@ -0,0 +1,${file.add} @@`, ...text.replace(/\n$/, "").split("\n").map(l => `+${l}`)];
      }
    } else {
      const r = await exec("git", [...READ, "diff", ...(this.hasHead ? ["HEAD"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--", path], { cwd: root, on });
      if (r.code !== 0) throw new Error(r.stderr);
      const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@"));
      lines = first < 0 ? [file.binary ? "Binary file changed" : "No text diff available"] : all.slice(first);
    }
    if (this.current(context) && this.open === path) {
      const cut = lines.length > MAX_LINES ? [`Showing the first ${MAX_LINES} of ${lines.length} diff lines`] : [];
      this.setLines([...cut, ...lines.slice(0, MAX_LINES)].map(line => line.length > 4000 ? line.slice(0, 4000) + "… (line truncated)" : line));
    }
  }

  setLines(lines) {
    this.rows = diffRows(lines, this.open);
    this.gutterChars = String(this.rows.reduce((n, row) => Math.max(n, row.old ?? 0, row.next ?? 0), 100)).length;
    this.fit = null;
  }

  pick(path, cx) {
    this.open = this.open === path ? null : path; this.setLines([]); this.note = null;
    this.closed = !this.open;
    const context = this.context;
    if (this.open) cx.spawn(async (cx) => {
      try { await this.load(path, context); }
      catch (e) { if (this.current(context) && this.open === path) this.setLines([String(e.message ?? e).split("\n")[0].replace(/^(error|fatal): /, "")]); }
      cx.notify();
    });
    cx.notify();
  }

  commit(cx) {
    if (!this.message.trim() || !this.root || !this.files.length || this.conflicts() || this.busy || this.loading || this.context?.key !== key()) return;
    const root = this.root, on = this.on, context = this.context, message = this.message.trim();
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const args of [["add", "-A"], ["commit", "-m", message]]) {
          const r = await exec("git", args, { cwd: root, on, timeout: 600000 }); // commit hooks can take a while
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        if (this.current(context)) { this.message = ""; this.input.set_value(""); }
      } catch (e) { if (this.current(context)) this.note = `Commit failed: ${e}`; }
      finally { this.busy = false; this.refresh(cx, true); cx.notify(); }
    });
    cx.notify();
  }

  // Adding a conflicted file would mark it resolved.
  conflicts() { return this.files.some(f => f.status === "U"); }

  // The diff as rows of one height, wrapped to the panel. Redone only when the diff, the width or the font changes.
  wrapped(width, size) {
    const both = width >= 520, gutter = Math.ceil((this.gutterChars * (both ? 2 : 1) + (both ? 1 : 0)) * charWidth(size)) + 10;
    const columns = Math.max(16, Math.floor((width - gutter - charWidth(size) * 2 - 18) / charWidth(size)));
    const id = `${columns}|${both}|${size}`;
    if (this.fit !== id) {
      this.fit = id;
      this.lines = this.rows.flatMap(row => row.spans
        ? wrap(row.spans, columns).map((part, i) => ({ ...part, kind: row.kind, first: i === 0, old: row.old, next: row.next }))
        : [{ kind: row.kind, text: row.text }]);
    }
    return { both, gutter };
  }

  diffRow(line, t, size, { both, gutter }) {
    const height = rowHeight(size);
    if (!line.spans) return div().w_full().px(12).h(height).line_height(`${height}px`).flex_none().truncate().text_size(size - 1.5)
      .when(line.kind === "@", el => el.bg("#33507a").text_color(t.foreground)).when(line.kind !== "@", el => el.text_color(t.muted)).child(line.text);
    const { kind, first } = line, tint = kind === "+" ? t.ansi2 : kind === "-" ? t.ansi1 : null;
    const ink = { keyword: t.ansi5, string: t.ansi2, comment: t.muted, function: t.ansi4, type: t.ansi3, number: t.ansi6 };
    const pad = n => String(n ?? "").padStart(this.gutterChars);
    const number = !first ? "" : both ? `${pad(line.old)} ${pad(line.next)}` : pad(kind === "-" ? line.old : line.next);
    return h_flex().w_full().h(height).line_height(`${height}px`).flex_none().overflow_hidden().whitespace_nowrap().when(Boolean(tint), el => el.bg(kind === "+" ? "#1f5a2ed9" : "#6b2530d9"))
      .child(div().w(gutter).pr(4).flex_none().text_right().text_size(size - 1.5).text_color(tint ?? t.dim).child(number))
      .child(div().w(charWidth(size) * 2).flex_none().text_center().text_color(tint ?? t.dim).child(first && tint ? kind.replace("-", "−") : ""))
      .when(line.indent > 0, el => el.child(div().w(line.indent * charWidth(size)).flex_none()))
      .children(line.spans.map(s => div().flex_none().text_color(ink[s.kind] ?? t.foreground).when(Boolean(s.strong), el => el.bg(kind === "+" ? "#3d9a52" : "#b5404d")).child(s.text)));
  }

  fileRow(f, t) {
    const cut = f.path.lastIndexOf("/") + 1;
    const color = { A: t.ansi2, D: t.ansi1, U: t.blocked }[f.status] ?? t.ansi3;
    return h_flex().id(`change-${f.path}`).w_full().h(28).px(14).gap(8).items_center().cursor_pointer().text_size(12.5)
      .when(this.open === f.path, el => el.bg(t.selected)).hover(s => s.bg(this.open === f.path ? t.selected : t.hover))
      .child(div().w(12).flex_none().font_bold().text_size(11.5).text_color(this.open === f.path ? "#ffffff" : color).child(f.status))
      .child(h_flex().flex_1().min_w(0)
        .child(div().flex_none().max_w("75%").truncate().child(f.path.slice(cut)))
        .when(cut > 0, el => el.child(div().flex_1().min_w(0).ml(8).truncate().text_size(11.5).text_color((this.open === f.path ? "#ffffff" : t.muted)).child(f.path.slice(0, cut - 1)))))
      .when(f.fresh, el => el.child(div().flex_none().text_size(11).text_color((this.open === f.path ? "#ffffff" : t.muted)).child("untracked")))
      .when(Boolean(f.binary), el => el.child(div().flex_none().text_size(11).text_color((this.open === f.path ? "#ffffff" : t.muted)).child("binary")))
      .when(f.add > 0, el => el.child(div().flex_none().text_size(11.5).text_color(this.open === f.path ? "#ffffff" : t.ansi2).child(`+${f.add}`)))
      .when(f.del > 0, el => el.child(div().flex_none().text_size(11.5).text_color(this.open === f.path ? "#ffffff" : t.ansi1).child(`−${f.del}`)));
  }

  render(cx) {
    if (visible()) {
      if (key() !== this.context?.key) this.refresh(cx);
      else this.refreshIfDue(cx);
    }
    const t = theme(), look = settings(), size = look.font_size;
    const width = (this.width || 440 * look.zoom) / look.zoom, shape = this.wrapped(width, size);
    const add = this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0), n = this.files.length;
    const conflicts = this.conflicts();
    const enabled = Boolean(this.message.trim() && this.root && n && !conflicts && !this.busy && !this.loading);
    const list = div().absolute().inset_0()
      .child(v_virtual_list("changes-list", n, 28, i => this.files[i]?.path ?? String(i), range => this.files.slice(range.start, range.end).map(f => this.fileRow(f, t))).on_item_click((path, cx) => this.pick(path, cx)).size_full())
      .child(Scrollbar.vertical("changes-list").absolute().inset_0());
    const diff = div().absolute().inset_0().border_t(1).border_color(t.border).font_family(look.font_family ?? "JetBrains Mono").text_size(size)
      .child(v_virtual_list("changes-diff", this.lines.length, rowHeight(size), i => String(i),
        range => this.lines.slice(range.start, range.end).map(line => this.diffRow(line, t, size, shape))).size_full())
      .child(Scrollbar.vertical("changes-diff").absolute().inset_0())
      .when(!this.open, el => el.child(div().absolute().top(10).left(14).text_size(12).text_color(t.dim).child("Select a file to see its changes")));
    return v_flex().id("ws-changes").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(12.5)
      .on_size_change((next, cx) => { if (next.width !== this.width) { this.width = next.width; cx.notify(); } })
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.typing) { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .child(h_flex().h(34).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Changes"))
        .when(n > 0, el => el.child(div().px(6).h(20).flex().items_center().border(1).border_color(t.border).text_size(11.5).child(`${n}${this.limited ? "+" : ""} ${n === 1 ? "file" : "files"}`)))
        .child(div().flex_1())
        .when(n > 0, el => el.child(div().text_size(12).font_medium().text_color(t.ansi2).child(`+${add}`)))
        .when(n > 0, el => el.child(div().text_size(12).font_medium().text_color(t.ansi1).child(`−${del}`))))
      .when(this.limited, el => el.child(div().flex_none().px(14).py(5).text_size(11.5).text_color(t.dim).child("Showing the first 1,000 changed files")))
      .child(div().flex_1().min_h(0).relative().child(n
        ? div().absolute().inset_0().child(v_resizable("changes-split").size_full()
          .child(resizable_panel().size(170).size_range(56, 900).child(div().relative().size_full().child(list)))
          .child(resizable_panel().child(div().relative().size_full().child(diff))))
        : div().p(14).text_color(t.muted).child(this.error || (this.loading ? "Loading changes…" : this.root ? "No uncommitted changes" : "No folder"))))
      .when(n > 0 && Boolean(this.error), el => el.child(div().flex_none().px(14).py(6).text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(Boolean(this.note), el => el.child(div().flex_none().px(14).py(6).text_size(11.5).text_color(t.blocked).child(this.note)))
      .when(n > 0, el => el.child(v_flex().flex_none().p(10).gap(7).border_t(1).border_color(t.border)
        .when(conflicts || Boolean(this.message.trim()), el => el.child(div().px(4).text_size(11.5).text_color(conflicts ? t.blocked : t.muted)
          .child(conflicts ? "Resolve the conflicts before committing here." : "This stages every change, untracked files too, and commits. It doesn't push.")))
        .child(h_flex().gap(8)
          .child(div().id("commit-message").flex_1().min_w(0).h(30).px(10).flex().items_center().border_1().border_color(this.typing ? t.accent : t.border).cursor_text()
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(this.input).h_full().text_size(12).text_color(t.foreground)))
          .child(div().id("commit").h(30).px(12).flex().flex_none().items_center().border(1).border_color(t.border).bg(enabled ? t.selected : "#00000000").text_color(enabled ? "#ffffff" : t.muted).text_size(12).font_medium()
            .when(enabled, el => el.cursor_pointer()).on_click((_e, cx) => this.commit(cx)).child(this.busy ? "Committing…" : "Stage all & commit")))));
  }
}
