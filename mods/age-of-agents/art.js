// What to draw for each thing. Better art drops in by changing this file only.
// Spots are fractions of the settlement's picture, on ground people can stand on.
const at = (list) => Object.fromEntries(list.trim().split(/\s+/).map((s) => { const [n, x, y] = s.split(/[:,]/); return [n, [Number(x), Number(y)]]; }));

// d: width in world units. inn: where the drinking happens (every stage has some).
export const SETTLEMENTS = {
  camp: { img: "camp-1", d: 240, spots: at("forge:.25,.56 fire:.40,.58 well:.37,.43 market:.70,.55 square:.52,.62 hall:.5,.41 south:.5,.72 east:.70,.59 north:.49,.37 west:.29,.45 gate:.47,.83 garden:.77,.65 wood:.17,.60 inn:.58,.57") },
  hamlet: { img: "hamlet-1", d: 270, spots: at("forge:.30,.57 fire:.39,.50 well:.46,.56 market:.61,.50 square:.53,.59 hall:.53,.43 south:.55,.65 east:.62,.47 north:.44,.36 west:.27,.62 gate:.61,.69 garden:.56,.72 wood:.20,.57 inn:.55,.45") },
  village: { img: "village-1", d: 280, spots: at("forge:.25,.555 fire:.31,.53 well:.37,.60 market:.53,.60 square:.44,.635 hall:.415,.495 south:.40,.74 east:.63,.63 north:.63,.47 west:.31,.44 gate:.36,.86 garden:.74,.67 wood:.18,.64 inn:.62,.56") },
  town: { img: "town-1", d: 312, spots: at("forge:.25,.565 fire:.37,.45 well:.40,.52 market:.54,.55 square:.48,.59 hall:.47,.47 south:.46,.65 east:.64,.56 north:.40,.43 west:.35,.43 gate:.46,.69 garden:.60,.51 wood:.27,.60 inn:.69,.60") },
  city: { img: "city-1", d: 345, spots: at("forge:.22,.575 fire:.38,.61 well:.53,.63 market:.61,.62 square:.47,.64 hall:.33,.52 south:.47,.69 east:.64,.52 north:.32,.47 west:.30,.56 gate:.46,.74 garden:.57,.65 wood:.27,.61 inn:.67,.63") },
};

export const CREATURES = { dragon: 0.3, bear: 0.28, tiger: 0.28, fox: 0.26 }; // width as a share of UNIT
export const UNIT = 265;
export const PERSON = 0.135;
// The four who live in town, and what each does by day and by night.
export const PEOPLE = {
  water: { job: "farm", spot: "garden", night: "dance" },
  traveller: { job: "chop", spot: "wood", night: "drunk" },
  smith: { job: "hammer", spot: "forge", night: "sing" },
  guard: { job: "guard", spot: "gate", night: "sit" },
  // Only in the detailed settlements:
  lady: { spot: "market" }, monk: { spot: "chapel" }, dog: { spot: "hall" }, watchman: { spot: "gate" }, boy: { spot: "well" }, girl: { spot: "well" }, beam: { spot: "wood" },
};
// Who lives in the detailed ones; children and carriers are home after dark.
export const CROWD = ["water", "traveller", "smith", "boy", "girl", "lady", "guard", "monk", "dog", "beam", "guard", "lady", "traveller"];
export const EARLY = new Set(["boy", "girl", "beam"]);
export const HOMES = [5, 7, 8, 10, 13]; // residents by stage
export const NEWER = new Set(["cook", "haggle", "monk", "lady", "flame", "flag", "hen", "dog", "smoke", "teller", "youth", "friends", "beam", "boy", "girl", "ship", "shipf", "beacon", "crane"]); // pictures in art/v2
// Sizes in world units: the original art's giants, and the detailed set's folk who fit through doors.
export const SIZE = { v1: { person: UNIT * PERSON, beast: (kind) => UNIT * CREATURES[kind] }, v2: { person: 23, beast: (kind) => UNIT * CREATURES[kind] * 0.5 } };
export const SINGS = new Set(["sing", "bard", "dance", "couple", "jig", "drunk"]);

export const PERIOD = { walk: 900, work: 1500, call: 1700, sleep: 4200, farm: 2200, hammer: 1300, chop: 1500, trade: 3200, drunk: 1700, sing: 2100, dance: 1300, bard: 1200, couple: 1400, jig: 1000, sit: 3400, maid: 900, crow: 560, cart: 700, pilgrim: 900, watchman: 900, monk: 1100, lady: 1100, dog: 800, cook: 2600, haggle: 3800, flame: 620, go: 1150, run: 620, talk: 1500, beam: 1100, teller: 5200, youth: 6400, friends: 6000, flag: 1500, hen: 2800, fly: 1050, fire: 900, roar: 2200, run2: 520, dash: 380, ship: 2600, beacon: 640, crane: 7000 };
// Frames an action really uses (played there and back). Default: all four.
export const FRAMES = {
  "dragon-walk": [0, 1, 2], "dragon-sleep": [0, 1, 2], "bear-sleep": [0, 1, 2], "tiger-sleep": [0, 1, 2], "fox-sleep": [0, 1, 2],
  traveller: [1, 2, 3], smith: [0, 1, 2], guard: [0, 1, 3], hammer: [0, 1, 2], chop: [0, 2], sing: [0, 1, 3], couple: [1, 3], pilgrim: [2, 3], crow: [0, 1, 2], monk: [0, 1, 2], lady: [1, 3], dog: [0, 1, 2],
  beacon: [1, 2, 3], ...Object.fromEntries(["dragon-fly", "dragon-up", "dragon-fire", "dragon-roar", "bear-roar", "tiger-run", "tiger-roar", "fox-run"].map((k) => [k, [0, 1, 2, 3, 4, 5]])),
  haggle: [0, 2, 3], jig: [1, 3], teller: [0, 1, 2], youth: [0, 3], friends: [1, 3],
  ...Object.fromEntries(["water", "traveller", "smith", "guard", "lady", "monk", "boy", "girl"].map((k) => [`${k}-go`, [0, 1, 2, 3, 4, 5]])),
};
