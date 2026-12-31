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
import { Town, room, half as girth } from "../mods/age-of-agents/actors.js";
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
  for (const p of Object.values(PEOPLE)) if (p.job) assert.ok(stage.spots[p.spot]);
  for (const n of ["", "-small"]) assert.ok(existsSync(`mods/age-of-agents/art/night/${stage.img}${n}.webp`));
}
const town = new Town(), looks = new Set();
const folk = [...Object.keys(PEOPLE).slice(0, 4).flatMap((kind) => [0, 1].map((i) => ({ key: `${kind}${i}`, role: "person", kind, status: "idle", home: "s", spots: SETTLEMENTS.town.spots, d: 300 }))),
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
for (const n of looks) art(n.replace("watchman", "guard"));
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
// ---- settings ----
import { readFileSync } from "node:fs";
import { GROUPS, ITEMS, COUNTS, PRESETS, defaults, resolve, setLimit, preset, without } from "../mods/age-of-agents/settings.js";
const config = JSON.parse(readFileSync("mods/age-of-agents/config.json", "utf8"));
const usual = defaults(config, {});
for (const k of ["branch", "total", "month"]) assert.deepEqual(usual.limits[k], config.thresholds[k]);
assert.deepEqual([usual.dayFrom, usual.dayTo, usual.folk, usual.rivers, usual.birds, usual.travellers, usual.revelry], [...config.day_hours, config.max_ambient, config.rivers, config.birds, config.travellers, config.revelry]);
assert.deepEqual(Object.keys(ITEMS).sort(), Object.keys(usual).sort());
assert.deepEqual(resolve(config, {}, null), usual);
assert.equal(resolve(config, { growth: "month" }, null).growth, "month");
assert.equal(resolve(config, { growth: "month" }, { growth: "total" }).growth, "total");
const junk = Object.fromEntries(Object.keys(ITEMS).map((k) => [k, { nonsense: 1 }]));
assert.deepEqual(resolve(config, {}, junk), usual);
for (const bad of [null, 5, "x", [], { limits: { total: [0, "a"] } }, { flock: NaN }]) assert.deepEqual(resolve(config, {}, bad), usual);
assert.equal(resolve(config, {}, { flock: 999 }).flock, 10);
const night = resolve(config, {}, { dayFrom: 20, dayTo: 5 }); assert.ok(night.dayTo > night.dayFrom);
const up = (l) => l[0] === 0 && l.every((n, i) => !i || n > l[i - 1]);
for (const k of COUNTS) {
  assert.ok(up(usual.limits[k]));
  for (const p of Object.keys(PRESETS)) assert.ok(up(preset(p, usual.limits[k])));
  for (let i = 1; i < 5; i++) for (const n of [0, 1, 3, 7, 60, 5000, 1e9, NaN]) assert.ok(up(setLimit(usual.limits[k], i, n)), `${k} ${i} ${n}`);
}
assert.equal(setLimit([0, 1, 4, 7, 10], 2, 50)[2], 50);
assert.deepEqual(without({ birds: false, jokes: false }, "world"), { jokes: false });
assert.equal(new Set(GROUPS.map((g) => g.id)).size, GROUPS.length);
// ways of counting: old, foreign and merge commits
const cwd2 = mkdtempSync(join(tmpdir(), "aoa-")), days = (n) => new Date(Date.now() - n * 864e5).toISOString();
const as = (who, date, ...a) => new Promise((ok) => execFile("git", ["-c", `user.name=${who}`, "-c", `user.email=${who}@example.invalid`, "-c", "commit.gpgsign=false", ...a], { cwd: cwd2, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }, (e, out) => ok(out)));
await as("me", days(0), "init", "-q", "-b", "main"); await as("me", days(0), "config", "user.email", "me@example.invalid");
for (const [who, age] of [["me", 200], ["you", 60], ["me", 20], ["you", 3]]) await as(who, days(age), "commit", "-q", "--allow-empty", "-m", "x");
await as("me", days(2), "switch", "-q", "-c", "side"); await as("me", days(2), "commit", "-q", "--allow-empty", "-m", "s");
await as("me", days(1), "switch", "-q", "main"); await as("me", days(1), "merge", "-q", "--no-ff", "-m", "m", "side");
const tell = async (o) => { const i = await readGit(exec, cwd2, null, null, o); return COUNTS.slice(1).map((k) => measure(i, k).count); };
assert.deepEqual(await tell(), [6, 3, 4, 5]);
assert.deepEqual(await tell({ noMerges: true }), [5, 2, 3, 4]);
assert.deepEqual(await tell({ mine: true }), [4, 2, 3, 3]);
console.log("settings ok");

// ---- detailed settlements: paths, seats and what hides whom ----
import { TOWNS, nearest, solid, hides, ground, fixtures } from "../mods/age-of-agents/towns.js";

import { CROWD, EARLY } from "../mods/age-of-agents/art.js";
let told = 0;
for (const [name, plan] of Object.entries(TOWNS)) {
  const clear = (line, what) => { for (let i = 1; i < line.length; i++) for (let k = 0; k <= 20; k++) { const q = [0, 1].map((j) => line[i - 1][j] + (line[i][j] - line[i - 1][j]) * k / 20); for (const [n, p] of Object.entries(plan.pieces)) assert.ok(!solid(p, q), `${name}: ${what} runs through ${n} at ${q}`); } };
  for (const [a, b, ...mid] of plan.ways) clear([plan.at[a], ...mid, plan.at[b]], `${a}-${b}`);
  const first = Object.keys(plan.at)[0], all = [];
  for (const n of Object.keys(plan.at)) if (n !== first) assert.ok(route(plan, first, n), `${name}: no way to ${n}`);
  for (const k of ["work", "den", "call", ...Object.values(PEOPLE).map((p) => p.spot), "inn", "hall", "garden", "wood", "gate"]) assert.ok(plan.seats[k]?.length, `${name}: no ${k}`);
  for (const [k, seats] of Object.entries(plan.seats)) for (const s of seats) { clear([plan.at[nearest(plan, s)], s], `to ${k}`); all.push(s); }
  for (const p of Object.values(plan.pieces)) {
    const x = p.base[1][0], y = ground(p, x);
    if (!p.through) { assert.ok(hides(p, x, y - 0.006, 0.05, 0.08), `${name}: behind`); assert.ok(!hides(p, x, y + 0.02, 0.05, 0.08), `${name}: in front`); }
  }
  for (const t of ["day", "night"]) for (const f of [plan.img, `${plan.img}-small`, `${plan.img}-glow`, ...Object.keys(plan.pieces).map((n) => `piece-${plan.img}-${n}`)]) assert.ok(existsSync(`mods/age-of-agents/art/v2/${t}/${f}.webp`), f);
  // A day and a night of town life: nobody shares a seat or cuts through a wall.
  let seed = 7; // the same story every run; try others with SEED=n
  seed += Number(process.env.SEED ?? 0) * 7919;
  const dice = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const t = new Town(dice), who = [...CROWD.map((kind, i) => ({ key: `p${i}`, role: "person", kind, status: "idle", home: "s", plan, d: plan.d, size: 23 })),
    ...["working", "idle", "blocked"].map((status, i) => ({ key: `a${i}`, role: "agent", kind: "dragon", status, home: "s", plan, d: plan.d, size: 40 })),
    ...plan.patrols.map((beat, i) => ({ key: `b${i}`, role: "person", kind: "guard", beat, status: "idle", home: "s", plan, d: plan.d, size: 23 }))];
  let walked = 0, longest = 0, tight = 9;
  const waits = new Map(), half = (p) => girth(p.want), names = new Set(); let chats = 0, tales = 0, apart = 0, company = 0, alone = 0, was = new Set();
  for (const [k, p] of [["teller", plan.tale.teller], ["youth", plan.tale.youth], ...plan.tale.around.map((p) => ["listener", p])]) for (const [n, q] of Object.entries(plan.pieces)) assert.ok(!solid(q, p), `${name}: ${k} inside ${n}`);
  for (const time of ["day", "night"]) for (let i = 0; i < 1600; i++) {
    const now = i * 250 + (time === "night" ? 1e6 : 0);
    t.sync(who.filter((w) => !(time === "night" && EARLY.has(w.kind))), now, time); t.tick(now);
    const on = new Set(t.social.scenes.filter((s) => s.on));
    for (const s of on) if (!was.has(s)) { if (s.tale) tales++; else { chats++; assert.ok(s.cast.length > 1); const [a, b] = s.cast; assert.ok(a.left !== b.left || s.cast.length > 2, "back to back"); } }
    for (const s of on) for (const p of s.cast) { assert.ok(!(p.moving && (p.speaks || !s.tale)), "talking while walking away"); if (!s.tale) apart = Math.max(apart, Math.hypot(p.to.x - s.cast[0].to.x, p.to.y - s.cast[0].to.y)); }
    was = on;
    for (const p of t.people.values()) if (t.social && ["water", "traveller", "smith", "guard", "lady", "monk"].includes(p.want.kind) && !p.want.beat) { if (p.scene) company++; else alone++; }
    for (const p of t.people.values()) { const l = t.look(p); if (p.want.role === "person") names.add(l.name); if (p.want.kind === "lady") assert.match(l.name, /^lady/); }
    for (const p of t.people.values()) {
      if (p.want.beat) continue;
      if (p.waiting) waits.set(p.key, (waits.get(p.key) ?? 0) + 1); else waits.set(p.key, 0);
      longest = Math.max(longest, waits.get(p.key));
      for (const q of t.near(p.want)) if (q.fixed || q.key > p.key) {
        const gap = room(t.position(p, now), half(p), q.fixed ? q.to : t.position(q, now), q.r);
        tight = Math.min(tight, gap);
      }
    }
    for (const p of t.people.values()) {
      if (p.moving) walked++;
      if (!p.want.beat) { const q = t.position(p, now); for (const [n, piece] of Object.entries(plan.pieces)) assert.ok(![-0.003, 0.003].every((e) => solid(piece, [q.x, q.y + e])), `${name}: ${p.key} inside ${n}`); }
    }
  }
  console.log(`  ${name}: ${t.people.size} of ${who.length} out, closest ${tight.toFixed(2)} (1 = touching), longest wait ${longest / 4} s, ${walked} steps, ${chats} chats, ${tales} tales, in company ${Math.round(100 * company / (company + alone))}%`);
  assert.ok(chats >= 3 && company / (company + alone) > 0.15 && apart < 0.09, `${name}: ${chats} chats, ${tales} tales, ${apart} apart`);
  for (const f of [...fixtures(plan, true, false), ...fixtures(plan, false, false)]) names.add(f.name);
  for (const n of names) for (const side of ["", "r"]) for (const k of FRAMES[n] ?? [0, 1, 2, 3]) for (const dir of ["day/", "day/t/", "night/s/", ...(n === "hen" ? [] : ["night/fire-l/", "night/fire-r/"])]) assert.ok(existsSync(`mods/age-of-agents/art/v2/${dir}${n}-${side}${k}.webp`), `${dir}${n}-${side}${k}`);
  assert.ok(tight > 0.97, `${name}: somebody walked into somebody`);
  told += tales;
  assert.ok(longest < 60, `${name}: somebody is stuck`);
  assert.ok(walked > 500, `${name}: nobody walks`);
}
for (const n of ["cook", "haggle", "monk", "lady", "flame", "flag", "hen", "dog", "dragon-walk", "farm"]) for (const t of ["day", "night"]) for (const step of ["", "s/", "t/"]) for (const k of [0, 3]) assert.ok(existsSync(`mods/age-of-agents/art/v2/${t}/${step}${n}-r${k}.webp`), n);
assert.ok(told >= 5, `only ${told} stories told`);
console.log("detailed settlements ok");
// ---- the big moments ----
import { Show, news } from "../mods/age-of-agents/show.js";
import { seasonOf, weatherOf } from "../mods/age-of-agents/daytime.js";
assert.deepEqual([[10, 30], [11, 1], [1, 28], [2, 1]].map(([m, d]) => seasonOf("auto", new Date(2026, m, d))), ["autumn", "winter", "winter", "autumn"]);
const skies = { winter: new Set(), autumn: new Set() };
for (const s of ["winter", "autumn"]) for (let h = 0; h < 2400; h += 2) skies[s].add(weatherOf("auto", s, new Date(2027, 0, 1, h)));
assert.deepEqual([...skies.winter].sort(), ["fair", "mist", "snow"]); assert.deepEqual([...skies.autumn].sort(), ["fair", "mist", "rain"]);
assert.equal(weatherOf("foul", "winter", new Date()), "snow"); assert.equal(weatherOf("fair", "autumn", new Date()), "fair");
const repo = (total, unpushed, branch = "main") => ({ total, unpushed, branch });
assert.deepEqual(news(repo(3, 1), repo(4, 2)), { commits: 1, pushed: false });
assert.deepEqual(news(repo(4, 2), repo(4, 0)), { commits: 0, pushed: true });
assert.deepEqual(news(repo(4, null), repo(4, 0)), { commits: 0, pushed: true });
assert.deepEqual(news(repo(4, null), repo(4, null)), { commits: 0, pushed: false });
assert.deepEqual(news(repo(4, 0), repo(9, 0, "other")), {}); assert.deepEqual(news(null, repo(1, 0)), {});
{ // who has finished: only after real work, once, and not when the map has just opened
  const show = new Show(), look = (status, now) => show.finished([{ key: "a", status }], now).length;
  assert.deepEqual([look("idle", 0), look("working", 1000), look("idle", 4000), look("working", 5000), look("done", 20000), look("idle", 21000), look("working", 22000), look("done", 40000), look("working", 41000), look("done", 70000)], [0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  assert.equal(new Show().finished([{ key: "b", status: "done" }], 0).length, 0);
}
for (let slot = 0; slot < 10; slot++) for (const kind of ["dragon", "bear", "tiger", "fox"]) for (const wide of [250, 1500]) {
  const show = new Show(), land = shape(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, i])), 1), tile = land.tiles[Math.floor(slot / 5)], c = place(slot, land.cols), at = { x: c.x + 20, y: c.y + 10 };
  const act = show.perform({ key: "k", kind, home: "s", at, size: 50, town: { ...c, d: 270 }, wide, road: { tile, terrain: tile.terrain, clearing: slot % 5 } }, 0);
  const last = act.legs.at(-1), all = act.legs.reduce((s, l) => s + l.dur, 0), names = new Set(act.legs.map((l) => l.name));
  assert.ok(Math.hypot(last.x - at.x, last.y - at.y) < 1 && last.h === 0, `${kind} is not back home`);
  assert.ok(all > 3000 && all < 32000, `${kind} takes ${all}`);
  assert.ok(act.legs.every((l) => [l.x, l.y, l.h, l.dur].every(Number.isFinite) && l.dur > 100));
  if (kind === "dragon") { // round its own settlement, fire once and outward
    const fire = act.legs.filter((l) => l.fire);
    assert.ok(names.has("dragon-fire") && names.has("dragon-up") && names.has("dragon-fly"));
    assert.ok(act.legs.every((l) => Math.hypot(l.x - c.x, l.y - c.y) <= Math.max(270, wide)), "dragon strays from its settlement");
    assert.ok(fire.length === 1 && (fire[0].x - c.x) * (fire[0].left ? -1 : 1) > 0, "flame points at the houses");
    assert.ok(all >= 11000 && all <= 16000, `dragon takes ${all}`);
  }
  for (const n of names) for (const t of ["day", "night"]) for (const s of ["", "r"]) for (const k of FRAMES[n]) assert.ok(existsSync(`mods/age-of-agents/art/v2/${t}/${n}-${s}${k}.webp`), `${n}-${s}${k}`);
  let now = 0, steps = 0;
  while (show.acts.length || show.sparks.length) { assert.ok(steps++ < 400, "never ends"); show.tick(now); for (const s of show.sparks) if (now >= s.at) s.seen ??= now; now = Math.max(now + 10, Math.min(show.next, now + 5000)); }
  assert.ok(now < all + 9000);
}
for (const terrain of [1, 2]) for (const near of [[0, 0], [450, 600], [900, 1200]]) {
  const show = new Show(), act = show.ship({ home: "s", tile: { x: 0, y: 0 }, terrain, near }, 0);
  assert.ok(act.legs.length >= 5 && act.legs.at(-1).y > 1100); assert.equal(show.ship({ home: "s", tile: { x: 0, y: 0 }, terrain, near }, 0), null);
}
for (const t of ["winter-day", "winter-night"]) for (const n of ["terrain-1", "terrain-2", "terrain-3", "terrain-3-flip", "tavern-1", ...Object.values(TOWNS).flatMap((o) => [o.img, `${o.img}-small`, `${o.img}-glow`, ...Object.keys(o.pieces).map((k) => `piece-${o.img}-${k}`)])]) assert.ok(existsSync(`mods/age-of-agents/art/v2/${t}/${n}.webp`), `${t}/${n}`);
console.log("big moments ok");
