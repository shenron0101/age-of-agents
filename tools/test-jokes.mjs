import assert from "node:assert/strict";
import { STORED, PATTERNS, fresh, choose, stored, readMarket } from "../mods/age-of-agents/jokes.js";
assert.equal(STORED.length, 100); assert.equal(new Set(STORED).size, 100);
const n = Object.values(PATTERNS).flat().length; assert.equal(n, 60);
const m = (move, score, mood) => ({ prices: Object.fromEntries(["bitcoin", "ethereum", "solana", "dogecoin"].map((k) => [k, { usd: 0.0464, usd_24h_change: move }])), trending: ["Zcash"], fear: { score, mood } });
for (const [move, score] of [[3.21, 80], [-4, 10], [0.1, 50], [0, 35]]) {
  const all = fresh(m(move, score, "Fear"));
  assert.ok(all.length > 30);
  for (const j of all) assert.ok(!/undefined|NaN|null|--|\[object/.test(j.text) && j.text.length <= 150, j.text);
}
assert.deepEqual(fresh({}), []); assert.deepEqual(fresh(null), []);
assert.ok(fresh({ trending: ["Zcash"] }).length === 13);
let heard = [], seen = new Set(), last;
for (let i = 0; i < 100; i++) { const r = choose(stored(), heard); heard = r.heard; assert.ok(!seen.has(r.text)); seen.add(r.text); last = r.text; }
assert.notEqual(choose(stored(), heard).text, last);
await assert.rejects(readMarket(async () => { throw new Error("offline"); }));
if (process.argv.includes("--live")) { const live = await readMarket(fetch); const f = fresh(live); console.log(f.length, "fresh today, e.g.:"); for (let i = 0; i < 4; i++) console.log(" -", choose(f, []).text); }
console.log("jokes ok; longest stored", Math.max(...STORED.map((s) => s.length)));
