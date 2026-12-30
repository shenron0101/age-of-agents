// The shape of the land and where settlements stand. Pure: tested under Node.
import { CLEARINGS } from "./roads.js";

export const TILE = { w: 900, h: 1200 }; // world units
export const STEP = { x: TILE.w - 130, y: TILE.h - 170 }; // tiles overlap and fade into each other
export const MAX = 10; // settlements on the map
const PER = 5; // clearings on each settled stretch of land

export function hash(text) {
  let h = 2166136261;
  for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}

// Which spaces get a place. Those already on the map stay; `must` (active or
// asking for you) always get in, taking the place of the last one that needn't.
export function invite(ids, slots, must) {
  if (ids.length <= MAX) return [...ids];
  const on = ids.filter((id) => id in (slots ?? {}));
  const shown = [...on, ...ids.filter((id) => !on.includes(id))].slice(0, MAX);
  for (const id of ids.filter((x) => must.includes(x) && !shown.includes(x))) {
    for (let i = shown.length - 1; i >= 0; i--) if (!must.includes(shown[i])) { shown[i] = id; break; }
  }
  return ids.filter((id) => shown.includes(id));
}

// slots: { [space id]: slot }. A space keeps its clearing while it is here.
export function assign(slots, ids) {
  const next = {}, used = new Set();
  for (const id of ids) {
    const s = slots?.[id];
    if (Number.isInteger(s) && s < MAX && !used.has(s)) { next[id] = s; used.add(s); }
  }
  let free = 0;
  for (const id of ids) {
    if (id in next) continue;
    while (used.has(free)) free++;
    next[id] = free;
    used.add(free);
  }
  return next;
}

// The land takes the shape of the panel: room for every settlement, then
// wilderness until its proportions suit the view.
export function shape(slots, aspect) {
  const need = Math.max(1, Math.floor(Math.max(-1, ...Object.values(slots)) / PER) + 1);
  let best = null;
  for (let cols = 1; cols <= 5; cols++) for (let rows = Math.ceil(need / cols); rows <= 5; rows++) {
    const w = (cols - 1) * STEP.x + TILE.w, h = (rows - 1) * STEP.y + TILE.h;
    const score = Math.abs(Math.log(w / h / aspect)) * 3 + cols * rows * 0.35;
    if (!best || score < best.score) best = { cols, rows, w, h, score };
  }
  best.tiles = Array.from({ length: best.cols * best.rows }, (_, i) => tileAt(i, best.cols));
  return best;
}

// Rows fill from the middle outwards. The first two tiles are the settled land.
export function tileAt(index, cols) {
  const row = Math.floor(index / cols), n = index % cols;
  const mid = Math.floor((cols - 1) / 2);
  const reach = Math.min(mid, cols - 1 - mid);
  const col = n === 0 ? mid : n <= 2 * reach ? mid + (n % 2 ? 1 : -1) * Math.ceil(n / 2) : n;
  return { index, col, row, x: col * STEP.x, y: row * STEP.y, terrain: Math.min(index, 2) + 1, flip: index > 2 && index % 2 === 1 };
}

export function place(slot, cols = 1) {
  const t = tileAt(Math.floor(slot / PER), cols), c = CLEARINGS[t.terrain][slot % PER];
  return { x: t.x + c[0], y: t.y + c[1] };
}
