import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stageFor, measure, readGit } from "../mods/age-of-agents/growth.js";
import { assign, place, tileCount } from "../mods/age-of-agents/world.js";

const B = [0, 1, 4, 7, 10];
assert.deepEqual([0, 1, 3, 4, 7, 10, 99].map((n) => stageFor(n, B)), [0, 1, 1, 2, 3, 4, 4]);
assert.equal(measure({ onDefault: true, total: 9, ahead: 0 }, "smart").kind, "total");
assert.equal(measure({ onDefault: false, total: 9, ahead: 2 }, "smart").count, 2);

let slots = {};
for (const n of [1, 5, 20, 50]) {
  const ids = Array.from({ length: n }, (_, i) => `s${i}`);
  const next = assign(slots, ids);
  for (const id of Object.keys(slots)) assert.equal(next[id], slots[id], "moved");
  slots = next;
  const at = Object.values(slots).map(place);
  for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++)
    assert.ok(Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y) > 270, "overlap");
}
assert.equal(tileCount(slots), 10);
const fewer = assign(slots, ["s3", "s49", "new"]);
assert.equal(fewer.s3, slots.s3); assert.equal(fewer.new, 0);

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
