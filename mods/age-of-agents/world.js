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

// Rows overlap: the next row's top fades in over the one above.
export const STEP = TILE.h - 170;

// The land takes the shape of the panel. Enough tiles for every settlement,
// then more wilderness until it is at least as wide and as tall as the view.
export function shape(slots, aspect) {
  const top = Math.max(-1, ...Object.values(slots));
  const need = Math.max(1, Math.floor(top / CLEARINGS.length) + 1);
  let best = null;
  for (let cols = 1; cols <= 12; cols++) {
    const rows = Math.max(1, Math.ceil(need / cols));
    for (let r = rows; r <= rows + 3; r++) {
      const w = cols * TILE.w, h = (r - 1) * STEP + TILE.h;
      const off = Math.abs(Math.log(w / h / aspect)); // how far from the panel's shape
      const score = off * 3 + cols * r * 0.35;
      if (!best || score < best.score) best = { cols, rows: r, w, h, score };
    }
  }
  return best;
}

// Tiles fill a row from its middle outwards, so few settlements stay central.
export function tileAt(index, cols) {
  const row = Math.floor(index / cols), n = index % cols;
  const mid = Math.floor((cols - 1) / 2);
  const right = cols - 1 - mid;
  const col = n === 0 ? mid : n <= 2 * Math.min(mid, right) ? mid + (n % 2 ? 1 : -1) * Math.ceil(n / 2) : n;
  return { col, row, flip: col % 2 === 1 }; // every other column is mirrored, so sides join
}

export function place(slot, cols = 1) {
  const t = tileAt(Math.floor(slot / CLEARINGS.length), cols);
  const c = CLEARINGS[slot % CLEARINGS.length];
  return { x: (t.col + (t.flip ? 1 - c.x : c.x)) * TILE.w, y: t.row * STEP + c.y * TILE.h };
}
