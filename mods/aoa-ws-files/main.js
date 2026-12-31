// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Scrollbar, v_virtual_list, v_resizable, resizable_panel } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, layout } from "herdr";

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
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, child) => hit ?? find(child, id), null);
// Hidden behind another panel, this copy does no work.
const visible = () => {
  const root = layout(), panel = find(root, "panel");
  return !panel || (!panel.hidden && find(root, "panel-body")?.active === "files");
};

const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000, PREVIEW = 400000;
// A file that didn't open, in words. Only asks about it; never opens it for writing.
async function why(path, on) {
  const r = await exec("sh", ["-c", 'if [ ! -e "$1" ]; then echo missing; elif [ ! -f "$1" ]; then echo special; elif [ ! -r "$1" ]; then echo denied; else wc -c < "$1"; fi', "why", path], { on }).catch(() => null);
  const said = r?.stdout.trim();
  if (said === "missing") return "This file is no longer there";
  if (said === "special") return "Not a regular file, so there's no preview";
  if (said === "denied") return "You don't have permission to read this file";
  if (Number(said) > 1048576) return `Too large to preview (${(Number(said) / 1048576).toFixed(1)} MB; the limit is 1 MB)`;
  return "Binary file, so there's no text preview";
}

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context || !visible()) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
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

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        if (this.context.root) this.saved.set(JSON.stringify([this.context.on, this.context.root]), { folders: this.folders, file: this.file });
        this.context.watch?.pending?.cancel();
      }
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = null; this.on = on; this.entries = new Map(); this.folders = new Set();
      this.pending = new Set(); this.marks = {}; this.show(null); this.error = null; this.limited = false;
      this.loading = false;
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        if (!context.root) {
          // The project: the terminal's checkout, or its folder outside git.
          this.root = context.root = top?.code === 0 ? top.stdout.replace(/\n$/, "") : cwd;
          const saved = this.saved.get(JSON.stringify([on, context.root]));
          this.folders = new Set(saved?.folders);
          if (saved?.file) this.show(saved.file, cx);
        }
        this.watch(context.root, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[under(root, entry.slice(3))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null; this.cut = false;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(under(root, path), { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer there"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file, so there's no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        const look = settings();
        this.cut = text.length > PREVIEW;
        // The same colors as the Changes diff.
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true, soft_wrap: true, font_family: look.font_family, font_size: look.font_size,
          value: this.cut ? text.slice(0, PREVIEW) : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi6, constant: t.ansi6, boolean: t.ansi5, operator: t.foreground, punctuation: t.foreground, variable: t.foreground } });
      } catch {
        const reason = await why(under(root, path), on);
        if (this.file === path && this.current(context)) this.fileError = reason;
      }
      finally { cx.notify(); }
    });
  }

  // The open part of the tree as a flat list; only the rows on screen are drawn.
  tree(prefix = "", depth = 0, out = []) {
    if (depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      out.push({ path, entry, depth });
      if (entry.dir && this.folders.has(path)) this.tree(path, depth + 1, out);
    }
    return out;
  }

  row({ path, entry, depth }, t) {
    const open = this.folders.has(path), mark = this.marks[under(this.root, path)], on = this.file === path;
    const tone = { A: t.ansi2, D: t.ansi1, U: t.blocked, M: t.ansi3 }[mark];
    return h_flex().id(`file-${path}`).w_full().h(26).pl(10 + depth * 16).pr(14).gap(7).items_center().cursor_pointer().text_size(12.5)
      .when(on, el => el.bg(t.selected)).hover(s => s.bg(on ? t.selected : t.hover))
      .child(entry.dir ? svg(`mods/files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
      .child(svg(`mods/files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(entry.dir ? t.accent : t.muted))
      .child(div().flex_1().min_w(0).truncate().text_color(on ? "#ffffff" : tone ?? t.foreground).child(entry.name))
      .when(Boolean(mark), el => el.child(div().flex_none().text_size(11.5).font_bold().text_color(tone).child(mark)));
  }

  render(cx) {
    if (visible()) {
      if (key() !== this.context?.key) this.refresh(cx);
      else this.refreshIfDue(cx);
    }
    const t = theme(), look = settings(), rows = this.tree();
    const list = div().absolute().inset_0()
      .child(v_virtual_list("files-tree", rows.length, 26, i => rows[i]?.path ?? String(i), range => rows.slice(range.start, range.end).map(row => this.row(row, t)))
        .on_item_click((path, cx) => {
          const row = rows.find(row => row.path === path);
          if (!row) return;
          if (row.entry.dir) this.toggle(path, cx);
          else { this.show(this.file === path ? null : path, cx); cx.notify(); }
        }).size_full())
      .child(Scrollbar.vertical("files-tree").absolute().inset_0());
    const preview = () => v_flex().size_full().min_h(0).border_t(1).border_color(t.border)
      .child(h_flex().h(30).flex_none().px(14).gap(8).items_center().bg(t.raised).text_size(12)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(this.file))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(this.cut ? "Read-only · start of file" : "Read-only"))
        .child(div().id("preview-close").flex_none().cursor_pointer().text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip("Close preview")
          .on_click((_e, cx) => { this.show(null); cx.notify(); }).child(svg("mods/pane/close.svg").size(13))))
      .child(this.code
        ? Editor.new(this.code).font_family(look.font_family).text_size(look.font_size).flex_1().min_h(0)
        : div().p(14).text_color(t.muted).child(this.fileError || "Loading file…"));
    return v_flex().id("ws-files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(12.5)
      .child(h_flex().h(34).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.root?.split(/[\\/]/).pop() ?? "")))
      .child(div().flex_1().min_h(0).relative().child(!rows.length
        ? div().p(14).text_color(t.muted).child(this.error || (this.loading || !this.root ? "Loading files…" : "Empty folder"))
        : this.file ? div().absolute().inset_0().child(v_resizable("files-split").size_full().child(resizable_panel().size(230).size_range(60, 900).child(div().relative().size_full().child(list))).child(resizable_panel().child(preview()))) : list))
      .when(rows.length > 0 && Boolean(this.error), el => el.child(div().flex_none().px(14).py(6).text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(Boolean(this.limited), el => el.child(div().flex_none().px(14).py(6).text_size(11.5).text_color(t.dim).child("Showing up to 500 entries per folder and 5,000 in all")));
  }
}
