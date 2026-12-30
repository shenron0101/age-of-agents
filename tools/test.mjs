import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageFor, measure, readGit } from "../mods/age-of-agents/growth.js";
import { assign, invite, place, shape, tileAt, MAX } from "../mods/age-of-agents/world.js";
import { ROADS, RIVERS, route, resample, lanterns } from "../mods/age-of-agents/roads.js";

const B = [0, 1, 4, 7, 10];
assert.deepEqual([0, 1, 3, 4, 7, 10, 99].map((n) => stageFor(n, B)), [0, 1, 1, 2, 3, 4, 4]);
assert.equal(measure({ onDefault: true, total: 9, ahead: 0 }, "smart").kind, "total");
assert.equal(measure({ onDefault: false, total: 9, ahead: 2 }, "smart").count, 2);

let slots = {};
for (const n of [1, 5, 6, 10]) {
  const ids = Array.from({ length: n }, (_, i) => `s${i}`);
  const next = assign(slots, ids);
  for (const id of Object.keys(slots)) assert.equal(next[id], slots[id], "moved");
  slots = next;
  for (const aspect of [0.25, 0.45, 1, 1.8, 3]) {
    const land = shape(slots, aspect);
    const at = Object.values(slots).map((v) => place(v, land.cols));
    for (let i = 0; i < at.length; i++) {
      assert.ok(at[i].x > 0 && at[i].x < land.w && at[i].y > 0 && at[i].y < land.h, "off the land");
      for (let j = 0; j < i; j++) assert.ok(Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) > 235, "overlap");
    }
    assert.ok(Math.abs(Math.log(land.w / land.h / aspect)) < 0.75, `shape ${n} ${aspect}: ${land.cols}x${land.rows}`);
  }
}
for (let cols = 1; cols <= 12; cols++) assert.equal(new Set(Array.from({ length: cols }, (_, i) => tileAt(i, cols).col)).size, cols);
const fewer = assign(slots, ["s3", "s9", "new"]);
assert.equal(fewer.s3, slots.s3); assert.equal(fewer.s9, slots.s9); assert.equal(fewer.new, 0);
// 14 spaces: ten places, nobody moves, the active and blocked ones are always in
const many = Array.from({ length: 14 }, (_, i) => `s${i}`);
const shown = invite(many, slots, ["s12", "s13"]);
assert.equal(shown.length, MAX); assert.ok(shown.includes("s12") && shown.includes("s13"));
const crowded = assign(slots, shown);
for (const id of shown) if (id in slots) assert.equal(crowded[id], slots[id]);
assert.equal(new Set(Object.values(crowded)).size, MAX);
// roads: every place can reach every other, only along listed roads
for (const t of [1, 2]) {
  const names = Object.keys(ROADS[t].at), known = new Set(ROADS[t].ways.flatMap(([a, b, ...m]) => [ROADS[t].at[a], ROADS[t].at[b], ...m]).map(String));
  for (const a of names) for (const b of names) {
    if (a === b) continue;
    const line = route(t, a, b);
    assert.ok(line, `${t}: ${a} to ${b}`);
    assert.deepEqual(line[0], ROADS[t].at[a]); assert.deepEqual(line.at(-1), ROADS[t].at[b]);
    assert.ok(line.every((p) => known.has(String(p))), "off the road");
    const pts = resample(line, 48);
    for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) < 75);
  }
}
for (const t of [1, 2, 3]) { assert.ok(lanterns(t).length > 5); assert.ok(RIVERS[t].length > 5); }

const exec = (cmd, args, { cwd }) => new Promise((ok) => execFile(cmd, args, { cwd }, (e, stdout, stderr) => ok({ code: e ? e.code ?? 1 : 0, stdout, stderr })));
const cwd = mkdtempSync(join(tmpdir(), "aoa-"));
assert.equal(await readGit(exec, cwd, null, null), null);
const g = (...a) => exec("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a], { cwd });
await g("init", "-q", "-b", "main");
await g("commit", "-q", "--allow-empty", "-m", "a");
await g("switch", "-q", "-c", "feature");
const seen = [];
for (let n = 0; n <= 10; n++) {
  if (n) await g("commit", "-q", "--allow-empty", "-m", String(n));
  const info = await readGit(exec, cwd, null, null);
  assert.equal(info.ahead, n);
  seen.push(stageFor(measure(info, "smart").count, B));
}
assert.deepEqual(seen, [0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4]);
console.log("ok");
// ---- the living world, played through quickly ----
import { Town } from "../mods/age-of-agents/actors.js";
import { Wild } from "../mods/age-of-agents/wild.js";
import { byClock, timeOf } from "../mods/age-of-agents/daytime.js";
import { SETTLEMENTS, PEOPLE, FRAMES } from "../mods/age-of-agents/art.js";
import { existsSync } from "node:fs";
const at = (h, m) => new Date(2027, 0, 1, h, m);
assert.deepEqual([[6, 59], [7, 0], [18, 59], [19, 0]].map(([h, m]) => byClock(at(h, m))), ["night", "day", "day", "night"]);
assert.equal(timeOf("auto", { over: "auto", time: "night" }, at(12, 0)), "night");
assert.equal(timeOf("day", { over: "auto", time: "night" }, at(23, 0)), "day");
const art = (n) => { for (const t of ["day", "night"]) for (const s of ["", "r"]) for (const k of FRAMES[n] ?? [0, 1, 2, 3]) assert.ok(existsSync(`mods/age-of-agents/art/${t}/${n}-${s}${k}.webp`), `${t}/${n}-${s}${k}`); };
for (const stage of Object.values(SETTLEMENTS)) {
  for (const p of Object.values(PEOPLE)) assert.ok(stage.spots[p.spot]);
  for (const n of ["", "-small"]) assert.ok(existsSync(`mods/age-of-agents/art/night/${stage.img}${n}.webp`));
}
const town = new Town(), looks = new Set();
const folk = [...Object.keys(PEOPLE).flatMap((kind) => [0, 1].map((i) => ({ key: `${kind}${i}`, role: "person", kind, status: "idle", home: "s", spots: SETTLEMENTS.town.spots, d: 300 }))),
  ...["working", "blocked", "done", "idle"].flatMap((status) => ["dragon", "bear", "tiger", "fox"].map((kind) => ({ key: kind + status, role: "agent", kind, status, home: "s", spots: SETTLEMENTS.town.spots, d: 300 }))),
  { key: "busy", role: "person", kind: "smith", busy: true, status: "idle", home: "s", spots: SETTLEMENTS.town.spots, d: 300 }];
for (const time of ["day", "night"]) for (let s = 0; s < 1500; s++) {
  const now = s * 500 + (time === "night" ? 1e6 : 0);
  town.sync(folk, now, time); town.tick(now);
  for (const p of town.people.values()) {
    const look = town.look(p); looks.add(look.name);
    if (time === "night" && s > 300) assert.ok(!["farm", "chop"].includes(look.name), "field work at night");
    if (time === "day") assert.ok(!["drunk", "sing", "dance", "sit"].includes(look.name), "drunk by day");
    if (p.want.status === "working" && !p.moving) assert.match(look.name, /-work$/); // whatever the hour
  }
}
for (const n of looks) art(n);
const wild = new Wild(), kinds = new Set(); let flocks = 0;
for (const night of [false, true]) for (let i = 0; i < 1500; i++) {
  const land = shape({ a: 7 }, 1.7);
  wild.step({ land, towns: { 0: new Set([0, 2]), 1: new Set([2]) }, night, travellers: true, birds: true });
  if (wild.flock?.born === wild.beat) flocks++;
  if (i > 5) for (const w of wild.walkers) { kinds.add(w.kind); assert.ok(w.line[w.i]); }
  assert.ok(wild.walkers.length <= 8);
}
for (const k of [...kinds, "bard", "couple", "jig", "sing", "sit", "crow"]) art(k);
assert.ok(flocks > 40 && flocks < 160, String(flocks));
const f0 = wild.foam(tileAt(0, 1)); wild.beat++; const f1 = wild.foam(tileAt(0, 1));
assert.equal(f1[5].id, f0[4].id); // carried one step downstream
console.log("living world ok:", [...looks].length, "looks,", [...kinds].join(" "));
