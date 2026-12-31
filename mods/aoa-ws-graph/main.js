// Git history of the focused terminal's repository, drawn from commit parents (lanes.js).
// Read-only and local: only git log / show / rev-parse / for-each-ref run here, with every
// transport refused, so not even a partial clone can fetch.
import { View, div, svg, PathBuilder } from "gpui-kit";
import { h_flex, v_flex, v_resizable, resizable_panel, v_virtual_list, Scrollbar } from "gpui-base";
import { exec, focused, layout, panes, settings, spaces, theme, window } from "herdr";
import { lanes } from "./lanes.js";

const READ = ["--no-optional-locks", "--no-pager", "-c", "core.fsmonitor=false", "-c", "protocol.allow=never", "-c", "log.showSignature=false"];
const PAGE = 300, ROW = 27, LABELS = 25, LANE = 14, MAX_LANES = 14;
const HUES = ["ansi4", "ansi5", "ansi2", "ansi3", "ansi6", "ansi1"];
const SOLID = "#050608"; // behind text and dots, so lines don't run through them
const tall = c => ROW + (c.refs.length ? LABELS : 0);

// A branch and the remotes that point at the same commit read as one label: "main  origin".
function labels(refs) {
  const own = refs.filter(r => r.kind !== "remote").map(r => ({ ...r, at: [] })), out = [...own];
  for (const r of refs.filter(r => r.kind === "remote")) {
    const cut = r.name.indexOf("/"), twin = own.find(o => o.kind !== "tag" && o.name === r.name.slice(cut + 1));
    if (twin) twin.at.push(r.name.slice(0, cut)); else out.push({ ...r, at: [] });
  }
  return out;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}
const find = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((hit, child) => hit ?? find(child, id), null);
const visible = () => {
  const root = layout(), panel = find(root, "panel");
  return !panel || (!panel.hidden && find(root, "panel-body")?.active === "graph");
};

function ago(seconds) {
  const s = Math.max(0, Date.now() / 1000 - seconds);
  for (const [unit, size] of [["y", 31557600], ["mo", 2629800], ["w", 604800], ["d", 86400], ["h", 3600], ["m", 60]])
    if (s >= size) return `${Math.floor(s / size)}${unit}`;
  return "now";
}

function refs(text) {
  return text.split(", ").filter(Boolean).flatMap(ref => {
    const head = ref.startsWith("HEAD -> ");
    const name = head ? ref.slice(8) : ref;
    if (name === "HEAD") return [{ kind: "head", name: "HEAD (detached)" }];
    if (name.startsWith("tag: ")) return [{ kind: "tag", name: name.slice(5).replace("refs/tags/", "") }];
    if (/^refs\/remotes\/[^/]+\/HEAD$/.test(name)) return [];
    if (name.startsWith("refs/remotes/")) return [{ kind: "remote", name: name.slice(13) }];
    return [{ kind: head ? "head" : "branch", name: name.replace("refs/heads/", "") }];
  });
}

export default class Graph extends View {
  init(_props, cx) {
    this.key = null; this.commits = []; this.rows = []; this.width = 0; this.at = null; this.details = null;
    this.all = localStorage.getItem("all") === "yes"; // Current: what HEAD contains. All: every branch and tag.
    this.handle = cx.focus_handle();
    // Refs are compared every few seconds, only while this panel is on screen.
    cx.timer.every(4000, cx => { if (visible() && window()?.active !== false) this.refresh(cx); });
  }

  git(args) { return exec("git", [...READ, ...args], { cwd: this.cwd, on: this.on }); }

  refresh(cx, force = false) {
    const { cwd, on } = location(), key = JSON.stringify([on, cwd]);
    if (key !== this.key) {
      this.key = key; this.cwd = cwd; this.on = on; this.signature = null; this.limit = PAGE; this.busy = false;
      this.commits = []; this.rows = []; this.at = this.details = this.message = null; this.more = false;
    }
    if (this.busy) return;
    if (!cwd) { this.message = "No folder"; return; }
    this.busy = true;
    cx.spawn(async cx => {
      const current = () => this.key === key;
      try {
        const every = this.all;
        const [repo, head, all] = await Promise.all([
          this.git(["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"]),
          this.git(["rev-parse", "-q", "--verify", "HEAD^{commit}"]),
          this.git(["for-each-ref", "--format=%(objectname) %(refname)", "refs/heads", "refs/remotes", "refs/tags"]),
        ]);
        if (!current()) return;
        if (repo.code !== 0) {
          this.fail(/not a git repository/i.test(repo.stderr) ? "Not a Git repository" : repo.stderr);
          return;
        }
        const symbolic = await this.git(["symbolic-ref", "-q", "HEAD"]);
        if (!current()) return;
        const signature = `${every}|${head.stdout}|${symbolic.stdout}|${all.stdout}|${this.limit}`;
        if (!force && signature === this.signature) return;
        if (head.code !== 0 && !all.stdout.trim()) { this.fail("No commits yet"); this.signature = signature; return; }
        const scope = [...(head.code === 0 ? ["HEAD"] : []), ...(every ? ["--branches", "--remotes", "--tags"] : [])];
        if (!scope.length) { this.fail("No commits on this branch yet"); this.signature = signature; return; }
        const [log, count] = await Promise.all([this.git(["log", "--date-order", "-n", String(this.limit + 1), "--decorate=full",
          "--format=tformat:%x1e%H%x1f%P%x1f%ct%x1f%D%x1f%an%x1f%s", ...scope, "--"]), this.git(["rev-list", "--count", ...scope, "--"])]);
        if (!current() || every !== this.all) return;
        if (log.code !== 0) { this.fail(log.stderr); return; }
        const commits = log.stdout.split("\x1e").slice(1).map(record => {
          const [hash, parents, time, names, author, ...subject] = record.replace(/\n$/, "").split("\x1f");
          return { hash, parents: parents.split(" ").filter(Boolean), time: Number(time), refs: refs(names), author, subject: subject.join(" ") };
        });
        this.more = commits.length > this.limit;
        this.commits = commits.slice(0, this.limit);
        this.rows = lanes(this.commits);
        this.lanes = this.rows.reduce((n, row) => Math.max(n, row.width), 1);
        this.signature = signature; this.message = null;
        this.total = count.code === 0 ? Number(count.stdout) : null;
        this.branch = symbolic.code === 0 ? symbolic.stdout.trim().replace("refs/heads/", "") : `detached at ${head.stdout.slice(0, 7)}`;
        const [dir, common] = repo.stdout.trim().split("\n");
        this.linked = Boolean(common) && dir !== common;
        if (this.at && !this.commits.some(c => c.hash === this.at)) this.at = this.details = null;
      } catch (e) { if (current()) this.fail(String(e?.message ?? e)); }
      finally { if (current()) { this.busy = false; cx.notify(); } }
    });
  }

  fail(text) {
    this.commits = []; this.rows = []; this.at = this.details = this.branch = this.total = null; this.more = false; this.signature = null;
    this.message = text.trim().split("\n")[0].replace(/^fatal: /, "") || "Git failed";
  }

  select(hash, cx) {
    this.at = this.at === hash ? null : hash; this.seek = this.at; this.details = null; this.copied = false;
    this.handle.focus();
    if (this.at) cx.spawn(async cx => {
      let details;
      try {
        const [text, files] = await Promise.all([
          this.git(["show", "-s", "--format=%aI%x1f%cn%x1f%cI%x1f%B", hash, "--"]),
          this.git(["show", "--format=", "--numstat", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", "--diff-merges=first-parent", hash, "--"]),
        ]);
        if (text.code !== 0) throw new Error(text.stderr);
        const [date, committer, committed, ...body] = text.stdout.split("\x1f");
        details = { date, committer, committed, body: body.join("").trim(),
          files: files.code === 0 ? files.stdout.split("\0").filter(l => l.includes("\t")).map(l => {
            const [add, del, ...path] = l.trim().split("\t");
            return { add, del, path: path.join("\t") };
          }) : null };
      } catch (e) { details = { error: String(e?.message ?? e).split("\n")[0] }; }
      if (this.at === hash) { this.details = details; cx.notify(); }
    });
    cx.notify();
  }

  hue(t, n) { return t[HUES[n % HUES.length]]; }

  // One row's lines and dot. Columns past the limit aren't drawn at all, and the footer says so.
  cell(t, row, columns, merge, head, height) {
    const w = columns * LANE + 12, mid = ROW / 2, x = col => col * LANE + LANE / 2 + 6;
    const line = (color, draw) => globalThis.window.paint_path(draw(PathBuilder.stroke(2)).build(), color).absolute().top(0).left(0).w(w).h(height);
    const shown = l => l.col < columns;
    const own = row.col < columns, cx = x(row.col), hue = n => this.hue(t, n);
    return div().relative().w(w).h(height).flex_none().overflow_hidden()
      .children(row.through.filter(shown).map(l => line(hue(l.color), p => p.move_to(x(l.col), 0).line_to(x(l.col), height))))
      .when(own && row.up, el => el.child(line(hue(row.color), p => p.move_to(cx, 0).line_to(cx, mid))))
      .children(own ? row.down.filter(shown).map(l => {
        const to = x(l.col), r = Math.min(7, Math.abs(to - cx)) * Math.sign(to - cx);
        return line(hue(l.color), p => l.col === row.col
          ? p.move_to(cx, mid).line_to(cx, height)
          : p.move_to(cx, mid).line_to(to - r, mid).cubic_bezier_to(to, mid + 7, to, mid, to, mid).line_to(to, height));
      }) : [])
      .when(own, el => el.child(merge || head
        ? div().absolute().left(cx - 5.5).top(mid - 5.5).size(11).rounded_full().bg(SOLID).border(2).border_color(head ? "#ffffff" : hue(row.color))
        : div().absolute().left(cx - 4.5).top(mid - 4.5).size(9).rounded_full().bg(hue(row.color))));
  }

  // The checked-out branch is filled; other local branches and tags are tinted in their lane's colour; remote-only ones are outlined.
  chip(t, ref, color, max) {
    const head = ref.kind === "head", remote = ref.kind === "remote", ink = ref.kind === "tag" ? t.ansi3 : color;
    return h_flex().min_w(0).max_w(max).h(19).px(6).gap(6).items_center().border(1).text_size(11).line_height("17px").overflow_hidden()
      .border_color(remote ? t.foreground : head ? "#cfe5ff" : ink).bg(head ? "#cfe5ff" : remote ? SOLID : ink + "40").text_color(head ? "#0b2a4d" : t.foreground)
      .when(ref.kind === "tag", el => el.child(div().flex_none().text_color(t.ansi3).child("tag")))
      .child(div().min_w(0).truncate().font_medium().child(ref.name))
      .children(ref.at.map(name => div().flex_none().text_color(head ? "#4a6b91" : t.muted).child(name)));
  }

  row(t, i, width, columns) {
    const c = this.commits[i], on = this.at === c.hash, height = tall(c), color = this.hue(t, this.rows[i].color);
    const many = width >= 520, wide = width >= 640, quiet = on ? "#ffffff" : t.muted;
    const chips = labels(c.refs), room = width - columns * LANE - 12 - 26, fit = Math.max(1, Math.min(chips.length, Math.floor(room / 130)));
    return h_flex().id(`commit-${c.hash}`).relative().w_full().h(height).pr(12).gap(8).items_start().cursor_pointer()
      .when(on, el => el.bg(t.selected)).when(!on, el => el.hover(s => s.bg(t.hover)))
      .child(this.cell(t, this.rows[i], columns, c.parents.length > 1, c.refs.some(r => r.kind === "head"), height))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().h(ROW).gap(10).items_center()
          .child(div().flex_1().min_w(0).truncate().text_color(on || c.parents.length < 2 ? t.foreground : t.muted).when(c.parents.length < 2, el => el.font_medium()).child(c.subject || "(no message)"))
          .when(wide, el => el.child(div().w(110).flex_none().truncate().text_size(11.5).text_color(quiet).child(c.author)))
          .when(many, el => el.child(div().flex_none().text_size(11.5).text_color(quiet).child(c.hash.slice(0, 7))))
          .child(div().w(30).flex_none().text_right().text_size(11.5).text_color(quiet).child(ago(c.time))))
        .when(chips.length > 0, el => el.child(h_flex().gap(5).min_w(0).children(chips.slice(0, fit).map(ref => this.chip(t, ref, color, Math.floor(room / fit) - 6)))
          .when(chips.length > fit, el => el.child(div().flex_none().text_size(11).text_color(quiet).child(`+${chips.length - fit}`))))));
  }

  step(by, cx) {
    const next = this.commits[this.commits.findIndex(c => c.hash === this.at) + by];
    if (next) this.select(next.hash, cx);
  }

  info(t) {
    const i = this.commits.findIndex(c => c.hash === this.at), c = this.commits[i], d = this.details;
    if (!c) return div();
    const [title, ...body] = (d?.body ?? c.subject).split("\n"), color = this.hue(t, this.rows[i].color);
    const label = (name, value) => h_flex().gap(8).items_start().child(div().w(76).flex_none().text_color(t.muted).child(name)).child(value);
    const button = (id, tip, icon, on, act) => div().id(id).size(24).flex_none().flex().items_center().justify_center().tooltip(tip)
      .text_color(on ? t.foreground : t.unknown).when(on, el => el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => act(cx))).child(svg(icon).size(13));
    const when = d?.date ? new Date(d.date) : null;
    return v_flex().size_full().text_size(12.5)
      .child(h_flex().h(34).flex_none().pl(14).pr(8).gap(8).items_center()
        .child(div().size(9).flex_none().rounded_full().bg(color))
        .child(div().id("commit-copy").flex_none().cursor_pointer().hover(s => s.text_color(t.accent)).tooltip("Copy the full hash")
          .on_click((_e, cx) => { cx.write_to_clipboard(c.hash); this.copied = true; cx.notify(); }).child(this.copied ? "Copied" : c.hash.slice(0, 10)))
        .child(div().flex_1())
        .child(button("commit-up", "Newer commit", "mods/aoa-ws-graph/up.svg", i > 0, cx => this.step(-1, cx)))
        .child(button("commit-down", "Older commit", "mods/aoa-ws-graph/down.svg", i < this.commits.length - 1, cx => this.step(1, cx)))
        .child(button("commit-close", "Close details", "mods/pane/close.svg", true, cx => this.select(c.hash, cx))))
      .child(v_flex().id("commit-info").flex_1().min_h(0).overflow_y_scrollbar().px(14).pb(12).gap(7)
        .child(div().text_size(13).font_semibold().child(title || "(no message)"))
        .when(c.refs.length > 0, el => el.child(h_flex().flex_wrap().gap(5).children(labels(c.refs).map(r => this.chip(t, r, color, 300)))))
        .when(Boolean(body.join("").trim()), el => el.child(div().text_color(t.muted).child(body.join("\n").trim())))
        .child(label("Author", div().flex_1().min_w(0).child(c.author)))
        .when(Boolean(d?.committer) && d.committer !== c.author, el => el.child(label("Committer", div().flex_1().min_w(0).child(d.committer))))
        .child(label("Date", div().flex_1().min_w(0).child(when ? `${d.date.slice(0, 10)} ${d.date.slice(11, 16)} (${ago(c.time)})` : ago(c.time))))
        .when(c.parents.length > 0, el => el.child(label(c.parents.length > 1 ? "Parents" : "Parent", h_flex().flex_1().gap(8).children(c.parents.map(p => {
          const loaded = this.commits.some(k => k.hash === p);
          return div().id(`parent-${p}`).text_color(loaded ? t.ansi4 : t.muted).when(loaded, el => el.cursor_pointer().on_click((_e, cx) => this.select(p, cx))).child(p.slice(0, 7));
        })))))
        .child(div().h(1).my(4).flex_none().bg(t.border))
        .when(Boolean(d?.error), el => el.child(div().text_color(t.blocked).child(d.error)))
        .when(!d, el => el.child(div().text_color(t.muted).child("Loading…")))
        .when(Boolean(d) && !d.error && !d.files, el => el.child(div().text_color(t.muted).child("The file list isn't available")))
        .when(Boolean(d?.files), el => el
          .child(div().text_color(t.muted).child(d.files.length ? `${d.files.length} ${d.files.length === 1 ? "file" : "files"} changed${c.parents.length > 1 ? " against the first parent" : ""}` : `No file changes${c.parents.length > 1 ? " against the first parent" : ""}`))
          .children(d.files.slice(0, 200).map((f, i) => h_flex().id(`commit-file-${i}`).gap(8)
            .child(div().flex_1().min_w(0).truncate().child(f.path))
            .child(f.add === "-" ? div().text_color(t.muted).child("binary") : h_flex().gap(6).flex_none()
              .child(div().text_color(t.ansi2).child(`+${f.add}`)).child(div().text_color(t.ansi1).child(`−${f.del}`)))))
          .when(d.files.length > 200, el => el.child(div().text_color(t.muted).child(`${d.files.length - 200} more not listed`)))));
  }

  render(cx) {
    const t = theme(), { cwd, on } = location();
    if (visible() && JSON.stringify([on, cwd]) !== this.key) this.refresh(cx);
    const width = (this.width || 440 * settings().zoom) / settings().zoom;
    const columns = Math.min(this.lanes ?? 1, MAX_LANES, Math.max(3, Math.floor(width * 0.34 / LANE)));
    const notes = [];
    if (this.more) notes.push(`Newest ${this.commits.length} commits. Older ones aren't loaded.`);
    if ((this.lanes ?? 1) > columns) notes.push(`${this.lanes - columns} of ${this.lanes} lanes don't fit and aren't drawn.`);
    const list = div().absolute().inset_0()
      .child(v_virtual_list("graph-list", this.commits.length, this.commits.map(tall), i => this.commits[i]?.hash ?? String(i),
        range => this.commits.slice(range.start, range.end).map((_c, i) => this.row(t, range.start + i, width, columns))).on_item_click((hash, cx) => this.select(hash, cx)).size_full())
      .child(Scrollbar.vertical("graph-list").absolute().inset_0());
    return v_flex().id("ws-graph").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(12.5)
      .on_size_change((size, cx) => { if (size.width !== this.width) { this.width = size.width; cx.notify(); } })
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const i = this.commits.findIndex(c => c.hash === this.at), step = { down: 1, up: -1 }[e.key];
        if (e.key === "escape" && this.at) this.select(this.at, cx);
        else if (step && this.at && this.commits[i + step]) this.select(this.commits[i + step].hash, cx);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().h(38).flex_none().pl(14).pr(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().font_semibold().child("Git graph"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(cwd?.split(/[\\/]/).pop() ?? ""))
        .child(h_flex().flex_none().border(1).border_color(t.border).children([[true, "All", "Every branch, remote and tag"], [false, "Current", "What the current branch contains"]].map(([all, name, tip]) =>
          div().id(`graph-${name}`).h(22).px(9).flex().items_center().text_size(12).cursor_pointer().tooltip(tip).when(this.all === all, el => el.bg(t.selected).font_medium()).when(this.all !== all, el => el.hover(s => s.bg(t.hover)))
            .on_click((_e, cx) => { if (this.all === all) return; this.all = all; localStorage.setItem("all", all ? "yes" : "no"); this.limit = PAGE; this.busy = false; this.signature = null; this.refresh(cx); cx.notify(); }).child(name))))
        .child(div().id("graph-refresh").size(24).flex_none().flex().items_center().justify_center().cursor_pointer().hover(s => s.bg(t.hover)).tooltip("Read again (local only, never fetches)")
          .on_click((_e, cx) => { this.refresh(cx, true); cx.notify(); }).child(svg("mods/aoa-ws-graph/refresh.svg").size(14))))
      .when(Boolean(this.branch), el => el.child(h_flex().h(32).flex_none().px(14).gap(9).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/aoa-icons/graph.svg").size(13).flex_none().text_color(t.foreground))
        .child(div().min_w(0).truncate().font_medium().child(this.branch))
        .when(this.linked, el => el.child(div().flex_none().text_color(t.muted).child("worktree")))
        .child(div().flex_1())
        .when(this.total !== null, el => el.child(div().flex_none().text_color(t.muted).child(`${this.total.toLocaleString("en-US")} ${this.total === 1 ? "commit" : "commits"}`)))))
      .child(div().flex_1().min_h(0).relative().child(this.commits.length
        ? this.at ? div().absolute().inset_0().child(v_resizable("graph-split").size_full().child(resizable_panel().child(div().relative().size_full().child(list))).child(resizable_panel().size(260).size_range(120, 900).child(div().size_full().border_t(1).border_color(t.border).child(this.info(t))))) : list
        : div().p(14).text_color(t.muted).child(this.message ?? "Loading history…")))
      .when(notes.length > 0, el => el.child(h_flex().flex_none().px(14).py(7).gap(10).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.muted)
        .child(div().flex_1().min_w(0).child(notes.join(" ")))
        .when(this.more, el => el.child(div().id("graph-more").flex_none().px(8).py(3).border(1).border_color(t.border).text_color(t.foreground).cursor_pointer().hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { this.limit += PAGE; this.refresh(cx); cx.notify(); }).child("Load more")))));
  }
}
