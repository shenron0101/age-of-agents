import assert from "node:assert/strict";
import { defaults, resolve, effective } from "../mods/age-of-agents/settings.js";
import { Clock } from "../mods/age-of-agents/clock.js";

// low power: the map is quiet, and what was chosen comes back with it off
const usual = defaults({}, {});
assert.deepEqual([usual.lowPower, usual.rest], [false, true]);
assert.equal(effective(usual), usual);
const chosen = { motion: "full", rivers: true, birds: true, travellers: false, tour: "always", folk: 22 };
const on = resolve({}, {}, { ...chosen, lowPower: true }), quiet = effective(on);
assert.deepEqual([quiet.motion, quiet.tour, quiet.rivers, quiet.birds, quiet.travellers, quiet.revelry, quiet.talk, quiet.lastLine, quiet.feats, quiet.events], ["still", "off", false, false, false, false, false, false, false, false]);
assert.deepEqual([quiet.folk, quiet.beacons, quiet.tags, quiet.badge], [22, true, true, true]);
assert.deepEqual([on.motion, on.rivers, on.tour], ["full", true, "always"]); // what was chosen is untouched
for (const bad of ["yes", 1, null, {}]) assert.equal(resolve({}, {}, { lowPower: bad }).lowPower, false);

// the map clock stands still while resting and does not leap on waking
let real = 1000;
const clock = new Clock(() => real);
assert.equal(clock.now(), 1000);
assert.equal(clock.rest(false), false);
assert.equal(clock.rest(true), true); assert.equal(clock.resting, true);
real = 61000;
assert.equal(clock.now(), 1000);
assert.equal(clock.rest(true), false);
assert.equal(clock.rest(false), true);
assert.equal(clock.now(), 1000);
real = 61500;
assert.equal(clock.now(), 1500);
clock.rest(true); real = 70000; clock.rest(false);
assert.equal(clock.now(), 1500);
console.log("power ok");
