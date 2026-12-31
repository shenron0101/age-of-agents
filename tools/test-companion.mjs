// The place for a companion: empty as published, and what it must offer if filled.
import assert from "node:assert/strict";
import { companion } from "../mods/age-of-agents/companion.js";
import { GROUPS, ITEMS, defaults, resolve } from "../mods/age-of-agents/settings.js";
const usual = defaults({}, {});
assert.deepEqual(Object.keys(ITEMS).sort(), Object.keys(usual).sort());
assert.deepEqual(resolve({}, {}, null), usual);
if (companion) {
  assert.equal(typeof companion.start, "function");
  for (const g of companion.options?.groups ?? []) { assert.ok(GROUPS.includes(g)); for (const i of g.items) assert.ok(i.key in usual, i.key); }
}
console.log("companion ok:", companion ? "somebody is here" : "nobody here");
