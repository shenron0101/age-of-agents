// What is painted into each terrain picture, in its own 900 x 1200 units.
// Traced by hand: new land needs its own entry here.

export const CLEARINGS = {
  1: [[666, 174], [288, 258], [630, 522], [567, 894], [142, 492]],
  2: [[215, 180], [670, 385], [375, 570], [700, 775], [195, 880]],
  3: [],
};

// Centre lines, upstream to downstream.
export const RIVERS = {
  1: [[330, 40], [370, 90], [430, 130], [480, 190], [530, 250], [545, 300], [490, 350], [420, 410], [330, 460], [285, 520], [310, 600], [285, 670], [240, 740], [160, 800], [112, 880], [122, 960], [200, 1035], [290, 1100], [370, 1185]],
  2: [[450, 5], [457, 90], [492, 140], [450, 205], [432, 268], [372, 325], [300, 380], [200, 430], [110, 490], [90, 570], [122, 645], [210, 705], [320, 742], [420, 805], [482, 865], [488, 940], [415, 1030], [330, 1092], [230, 1140], [130, 1190]],
  3: [[437, 285], [430, 340], [382, 392], [350, 460], [312, 540], [300, 620], [280, 690], [255, 750], [230, 830], [240, 920], [230, 1010], [170, 1080], [120, 1170]],
};

// Where a road passes over the water: foam dives under these.
export const BRIDGES = { 1: [[490, 335], [283, 650]], 2: [[400, 290], [335, 1055]], 3: [[275, 685]] };

// at: places people go (t* a town's gate, inn* a tavern's door). Each road
// joins two named points through the points between them.
export const ROADS = {
  1: {
    at: { t0: [640, 262], j: [540, 335], t1: [400, 288], t1b: [235, 330], t4: [178, 425], t4b: [190, 604], l: [365, 668], t2: [500, 592], t3: [520, 815], t3b: [530, 1010], inn0: [462, 694], inn1: [545, 1082] },
    ways: [["t0", "j", [602, 310]], ["j", "t1", [470, 306]], ["t1", "t1b", [310, 292]], ["t1b", "t4", [207, 388]], ["t4", "t4b", [150, 520]], ["t4b", "l", [272, 633]], ["l", "t2", [430, 628]], ["l", "t3", [410, 720], [470, 780]], ["t3", "t3b", [448, 895], [470, 970]], ["l", "inn0", [408, 702]], ["t3b", "inn1", [506, 1058]]],
    inns: { inn0: [480, 664], inn1: [562, 1050] },
    town: { t0: 0, t1: 1, t1b: 1, t2: 2, t3: 3, t3b: 3, t4: 4, t4b: 4 },
  },
  2: {
    at: { t0: [310, 238], b: [440, 300], t1: [560, 338], k: [560, 492], t1b: [612, 432], h: [606, 560], m: [553, 655], t2: [480, 605], t3: [560, 768], n: [700, 890], t3b: [750, 868], p: [600, 1030], o: [390, 1083], t4: [262, 980], inn0: [648, 606], inn1: [548, 1016] },
    ways: [["t0", "b", [370, 268]], ["b", "t1", [500, 318]], ["b", "k", [405, 350], [425, 415], [480, 452]], ["k", "t1b"], ["k", "h"], ["h", "m"], ["h", "inn0"], ["m", "t2"], ["m", "t3", [520, 700]], ["t3", "n", [650, 835]], ["n", "t3b"], ["n", "p", [697, 960]], ["p", "inn1"], ["p", "o", [490, 1072]], ["o", "t4", [330, 1040]]],
    inns: { inn0: [665, 576], inn1: [562, 984] },
    town: { t0: 0, t1: 1, t1b: 1, t2: 2, t3: 3, t3b: 3, t4: 4 },
  },
  3: { at: { a: [0, 565], z: [900, 620] }, ways: [["a", "z", [110, 605], [200, 655], [300, 690], [400, 730], [480, 745], [600, 710], [740, 660]]], inns: {}, town: {} },
};
export const INN = 150; // a tavern's width

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wayPoints = (road, [a, b, ...mid]) => [road.at[a], ...mid, road.at[b]];

// Points along a line, `gap` apart, both ends included.
export function resample(line, gap) {
  const total = line.slice(1).reduce((sum, p, i) => sum + dist(line[i], p), 0);
  const n = Math.max(1, Math.round(total / gap)), out = [line[0]];
  let i = 0, walked = 0;
  for (let k = 1; k < n; k++) {
    const want = (total * k) / n;
    while (walked + dist(line[i], line[i + 1]) < want) walked += dist(line[i], line[++i]);
    const f = (want - walked) / dist(line[i], line[i + 1]);
    out.push([line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f]);
  }
  return [...out, line.at(-1)];
}

// The shortest way along the roads, as a line of points; null if there is none.
// `road`: a terrain number, or a settlement's own { at, ways }.
export function route(road, from, to) {
  road = ROADS[road] ?? road;
  const best = { [from]: 0 }, back = {}, open = [from];
  while (open.length) {
    open.sort((a, b) => best[a] - best[b]);
    const here = open.shift();
    if (here === to) break;
    for (const way of road.ways) {
      if (way[0] !== here && way[1] !== here) continue;
      const next = way[0] === here ? way[1] : way[0];
      const line = wayPoints(road, way), cost = best[here] + line.slice(1).reduce((s, p, i) => s + dist(line[i], p), 0);
      if (cost < (best[next] ?? Infinity)) { best[next] = cost; back[next] = [here, way[0] === here ? line : line.reverse()]; open.push(next); }
    }
  }
  if (!(to in back)) return null;
  const legs = [];
  for (let at = to; at !== from; at = back[at][0]) legs.unshift(back[at][1]);
  return legs.flatMap((l, i) => (i ? l.slice(1) : l));
}

// Lantern posts beside every road, not crowding each other.
export function lanterns(terrain, gap = 105) {
  const out = [];
  for (const way of ROADS[terrain].ways) {
    const pts = resample(wayPoints(ROADS[terrain], way), gap);
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]], len = dist(a, b) || 1, side = out.length % 2 ? 1 : -1;
      const p = [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / len) * 17 * side, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / len) * 17 * side];
      if (out.every((q) => dist(p, q) > 72)) out.push(p);
    }
  }
  return out;
}
