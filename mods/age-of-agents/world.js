// Where settlements stand. The map is a column of terrain tiles; each tile has
// fixed clearings painted into it. A space keeps its clearing for as long as it
// exists, so adding one never moves the others. Pure: tested under Node.

// World units: one terrain tile is TILE.w x TILE.h.
export const TILE = { w: 900, h: 1200 };
// Clearings as fractions of a tile; matched to the painted terrain.
export const CLEARINGS = [
  { x: 0.74, y: 0.145 }, { x: 0.32, y: 0.215 }, { x: 0.7, y: 0.435 }, { x: 0.63, y: 0.745 }, { x: 0.17, y: 0.44 },
];

export function hash(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}

// slots: { [space id]: slot number }. Returns a new map for exactly `ids`.
export function assign(slots, ids) {
  const next = {};
  const used = new Set();
  for (const id of ids) if (Number.isInteger(slots?.[id]) && !used.has(slots[id])) { next[id] = slots[id]; used.add(slots[id]); }
  let free = 0;
  for (const id of ids) {
    if (id in next) continue;
    while (used.has(free)) free++;
    next[id] = free;
    used.add(free);
  }
  return next;
}

export function place(slot) {
  const tile = Math.floor(slot / CLEARINGS.length);
  const c = CLEARINGS[slot % CLEARINGS.length];
  return { x: c.x * TILE.w, y: (tile + c.y) * TILE.h, tile };
}

export function tileCount(slots) {
  const top = Math.max(-1, ...Object.values(slots));
  return Math.max(1, Math.floor(top / CLEARINGS.length) + 1);
}
