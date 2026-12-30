// What to draw for each thing. Better art drops in by changing this file only.
// Spots are fractions of the settlement picture, on ground people can stand on.
const spots = {
  forge: [0.25, 0.555], fire: [0.31, 0.53], well: [0.37, 0.6], market: [0.53, 0.6], square: [0.44, 0.635],
  hall: [0.415, 0.495], south: [0.4, 0.74], east: [0.63, 0.63], north: [0.63, 0.47], west: [0.31, 0.44], gate: [0.36, 0.86],
};
const village = { img: "village-1", spots };

// d: the settlement's width in world units.
export const SETTLEMENTS = {
  camp: { ...village, d: 235 }, hamlet: { ...village, d: 255 }, village: { ...village, d: 280 },
  town: { ...village, d: 305 }, city: { ...village, d: 335 },
};
export const TERRAIN = ["terrain-1"];

// size: width as a share of a village's width. Every action has 4 frames.
export const CREATURES = { dragon: { art: "dragon", size: 0.3 } };
export const PEOPLE = ["water", "traveller", "smith", "guard"];
export const PERSON_SIZE = 0.13;
export const PERIOD = { walk: 900, work: 1500, call: 1700, sleep: 4200 };
// Frames an action really uses (it plays there and back). Default: all four.
export const FRAMES = { "dragon-walk": [0, 1, 2], "dragon-sleep": [0, 1, 2] };
