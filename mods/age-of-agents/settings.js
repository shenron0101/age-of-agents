// Everything the ⚙ panel can change. Pure: also run under Node by tools/test.mjs.
// Defaults come from config.json; what is chosen in the panel is saved apart
// from it (shared key "aoa.settings"), so the file never changes.
import { companion } from "./companion.js";

const sw = (key, label, hint) => ({ kind: "switch", key, label, hint });
const slide = (key, label, min, max, step, unit = "", hint) => ({ kind: "slider", key, label, min, max, step, unit, hint });
const pick = (key, label, choices, hint) => ({ kind: "choice", key, label, choices, hint });

export const GROUPS = [
  { id: "power", title: "Power", items: [
    sw("lowPower", "Low power", "A still painting: creatures still change pose and growth still shows, but nothing moves by itself."),
    sw("rest", "Rest when Herdr is not active", "The map holds still while you are in another app, and carries on when you return."),
  ] },
  { id: "growth", title: "Growth", items: [
    pick("growth", "What counts", [["smart", "Smart"], ["branch", "This branch"], ["total", "Whole repo"], ["week", "7 days"], ["month", "30 days"], ["quarter", "90 days"]], "Smart: a branch's own commits, or the whole history on the main branch."),
    { kind: "limits", key: "limits", label: "Commits needed" },
    sw("mine", "Only my commits", "Matches this computer's git email."),
    sw("noMerges", "Ignore merges"),
    { kind: "text", key: "base", label: "Main branch", placeholder: "found by itself" },
  ] },
  { id: "world", title: "World", items: [
    pick("season", "Season", [["auto", "Calendar"], ["autumn", "Autumn"], ["winter", "Winter"]], "Calendar: snow from December to February. Detailed art only."),
    pick("weather", "Weather", [["auto", "Changing"], ["fair", "Fair"], ["foul", "Rain or snow"]]),
    sw("rivers", "Rivers flow"),
    sw("birds", "Birds"),
    slide("birdEvery", "A flock every", 15, 300, 15, "s"),
    slide("flock", "Birds in a flock", 1, 10, 1),
    sw("travellers", "Travellers on the roads"),
    sw("lanterns", "Lanterns"),
    sw("smoke", "Smoke, flames and flags"),
  ] },
  { id: "people", title: "People and animals", items: [
    slide("folk", "Townsfolk", 0, 40, 1),
    slide("animals", "Animal size", 50, 200, 10, "%"),
    slide("persons", "People size", 50, 200, 10, "%"),
    sw("talk", "Small talk"),
    sw("revelry", "Tavern nightlife"),
    sw("notes", "Music notes ♪ ♫"),
  ] },
  { id: "agents", title: "Agents", items: [
    sw("tags", "Name tags up close"),
    sw("lastLine", "Last line of output"),
    sw("badge", "\"Needs you\" badge"),
  ] },
  { id: "moments", title: "Big moments", items: [
    sw("feats", "Creatures celebrate", "When an agent finishes: the dragon flies, the bear roars, the tiger leaps, the fox runs with the news."),
    sw("events", "Fireworks and ships", "A commit lights fireworks, a push sends a ship downriver, a new stage is raised before your eyes."),
    sw("beacons", "Beacons", "Lit while an agent there needs you."),
    sw("storms", "Storm clouds", "They gather over uncommitted changes."),
    pick("tour", "Cinematic tour", [["off", "Off"], ["full", "Full window"], ["always", "Always"]], "The camera wanders when the map has been left alone for two minutes."),
  ] },
  { id: "jokes", title: "Jokes", items: [
    sw("jokes", "Jokes when I click"),
    pick("market", "Where from", [["live", "Live market"], ["stored", "Stored only"]]),
    slide("jokeSecs", "On screen for", 3, 20, 1, "s"),
  ] },
  { id: "day", title: "Day and night", items: [
    pick("time", "Light", [["auto", "Auto"], ["day", "Day"], ["night", "Night"]]),
    slide("dayFrom", "Day starts", 0, 23, 1, ":00"),
    slide("dayTo", "Night falls", 1, 24, 1, ":00"),
  ] },
  { id: "display", title: "Display", items: [
    pick("art", "Art", [["v2", "Detailed"], ["v1", "Original"]]),
    sw("bloom", "Firelight glow", "Fires, lamps and windows spill light around them. Detailed art only."),
    pick("motion", "Motion", [["full", "Full"], ["calm", "Calm"], ["still", "Still"]], "Calm and Still use less of the computer."),
    pick("labels", "Place names", [["always", "Always"], ["hover", "On hover"]]),
  ] },
  ...(companion?.options?.groups ?? []),
];
export const ITEMS = Object.fromEntries(GROUPS.flatMap((g) => g.items.map((i) => [i.key, i])));

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const COUNTS = ["branch", "total", "week", "month", "quarter"];
const LIMITS = { branch: [0, 1, 4, 7, 10], total: [0, 10, 50, 100, 200], week: [0, 2, 8, 20, 40], month: [0, 5, 20, 50, 100], quarter: [0, 10, 50, 120, 250] };
export const PRESETS = { quick: 0.5, normal: 1, epic: 5 };

// Five whole numbers from 0 up, each larger than the one before.
export function rising(list, fallback) {
  if (!Array.isArray(list) || list.length !== 5 || !list.every((n) => Number.isFinite(n) && n >= 0)) return fallback;
  const out = [0];
  for (let i = 1; i < 5; i++) out.push(clamp(Math.round(list[i]), out[i - 1] + 1, 99995 + i));
  return out;
}
// One bound changes; its neighbours give way so that they still rise.
export function setLimit(list, i, value) {
  const out = [...list];
  out[i] = clamp(Math.round(value) || 0, i, 99990 + i);
  for (let k = i - 1; k > 0; k--) out[k] = Math.min(out[k], out[k + 1] - 1);
  for (let k = i + 1; k < 5; k++) out[k] = Math.max(out[k], out[k - 1] + 1);
  return out;
}
export const preset = (name, normal) => rising(normal.map((n) => n * PRESETS[name]), normal);

export function defaults(config = {}, look = {}) {
  const [from, to] = config.day_hours ?? [7, 19];
  return {
    growth: look.growth ?? "smart", mine: false, noMerges: false, base: config.default_branch ?? "",
    limits: Object.fromEntries(COUNTS.map((k) => [k, rising(config.thresholds?.[k], LIMITS[k])])),
    rivers: config.rivers !== false, birds: config.birds !== false, birdEvery: 60, flock: 5, travellers: config.travellers !== false, lanterns: true, smoke: true,
    folk: config.max_ambient ?? 14, animals: 100, persons: 100, talk: true, revelry: config.revelry !== false, notes: true,
    tags: true, lastLine: true, badge: true,
    season: "auto", weather: "auto", feats: true, events: true, beacons: true, storms: true, tour: "full",
    jokes: config.jokes !== false, market: "live", jokeSecs: 8,
    lowPower: false, rest: true,
    time: look.time ?? "auto", dayFrom: from, dayTo: to,
    art: "v2", bloom: true, motion: "full", labels: "always",
    ...companion?.options?.defaults,
  };
}

function good(item, value, usual) {
  if (item.kind === "switch") return typeof value === "boolean" ? value : usual;
  if (item.kind === "slider") return Number.isFinite(value) ? clamp(value, item.min, item.max) : usual;
  if (item.kind === "choice") return item.choices.some(([v]) => v === value) ? value : usual;
  if (item.kind === "limits") return Object.fromEntries(COUNTS.map((k) => [k, rising(value?.[k], usual[k])]));
  return typeof value === "string" ? value.trim().slice(0, 200) : usual;
}
// What the map obeys: saved choices where they make sense, defaults elsewhere.
export function resolve(config, look, saved) {
  const usual = defaults(config, look), out = {};
  for (const [key, item] of Object.entries(ITEMS)) out[key] = saved && typeof saved === "object" && key in saved ? good(item, saved[key], usual[key]) : usual[key];
  if (out.dayTo <= out.dayFrom) out.dayTo = Math.min(24, out.dayFrom + 1);
  return out;
}
// What the map does under low power. The saved choices are left as they are.
const QUIET = { motion: "still", tour: "off", rivers: false, birds: false, travellers: false, revelry: false, talk: false, lastLine: false, feats: false, events: false };
export const effective = (set) => (set.lowPower ? { ...set, ...QUIET } : set);
export function without(saved, group) {
  const out = { ...saved };
  for (const item of GROUPS.find((g) => g.id === group)?.items ?? []) delete out[item.key];
  return out;
}

// What the maps know, for the panel's live line. Every copy of the mod sees it.
export const live = { git: {} };
