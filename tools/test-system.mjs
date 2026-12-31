// node tools/test-system.mjs
import assert from "node:assert/strict";
import { choices, showing, heat, cpuList, parseStat, usage, parseMeminfo, parsePs, parseGpu, PARTS } from "../mods/aoa-system/sys.js";

assert.deepEqual(cpuList("0-3,5,7-8\n"), [0, 1, 2, 3, 5, 7, 8]);
assert.deepEqual(cpuList(""), []);

const a = parseStat("cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 50 0 50 400 0 0 0 0\ncpu1 50 0 50 400 0 0 0 0\nintr 12 3");
const b = parseStat("cpu  200 0 200 900 0 0 0 0 0 0\ncpu0 150 0 150 400 0 0 0 0\ncpu1 50 0 50 500 0 0 0 0");
const u = usage(a, b, [0, 1, 2]);
assert.equal(Math.round(u.total), 67);
assert.equal(u.cores[0].use, 100);
assert.equal(u.cores[1].use, 0);
assert.deepEqual(u.cores[2], { id: 2, off: true, use: null });
assert.equal(usage(null, b, [0]).cores[0].use, null, "one reading is not a percentage");

const m = parseMeminfo("MemTotal: 1000 kB\nMemAvailable: 250 kB\nSwapTotal: 400 kB\nSwapFree: 300 kB\n");
assert.equal(m.ram.percent, 75);
assert.equal(m.swap.percent, 25);
assert.equal(parseMeminfo("MemTotal: 10 kB\nMemAvailable: 5 kB").swap.total, 0);
assert.equal(parseMeminfo(""), null);

const top = parsePs("  50 1 a\n 300 2 Web Content\n 200 3 c\n 100 4 d\nnonsense", 1000);
assert.deepEqual(top.map(p => p.name), ["Web Content", "c", "d"]);
assert.equal(top[0].percent, 30);

const [g] = parseGpu("NVIDIA GeForce RTX 3090, 26, 1977, 24576\n");
assert.equal(g.total, 24);
assert.equal(g.use, 26);
assert.equal(parseGpu("NVIDIA-SMI has failed because it couldn't communicate with the driver.").length, 0);
assert.equal(parseGpu("Card, [N/A], 10, 100")[0].use, null);

assert.equal(choices(null).rate, 2);
assert.ok(PARTS.every(([id]) => choices(null)[id] === "auto"));
assert.equal(choices({ rate: 99, gpu: "maybe", ram: "off" }).gpu, "auto");
assert.equal(choices({ ram: "off" }).ram, "off");
// Not Linux, or no GPU: Auto leaves the part out, On insists.
assert.equal(showing("auto", false), false);
assert.equal(showing("on", false), true);
assert.equal(showing("off", true), false);

assert.equal(heat(0), "#7ee08f");
assert.equal(heat(100), "#ff7b84");
assert.equal(heat(50, ["#000000", "#808080", "#ffffff"]), "#808080");
assert.equal(heat(250), heat(100));
console.log("system monitor: ok");
