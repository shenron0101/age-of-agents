// Reading the machine: pure functions, so they run under Node too.

export const PARTS = [
  ["dial", "CPU dial"], ["cores", "Core tiles"], ["ram", "RAM"],
  ["top", "Top processes"], ["swap", "Swap"], ["gpu", "GPU"],
];
export const RATES = [1, 2, 5];

// Saved choices, with anything missing or odd put back to its default.
export function choices(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const out = { rate: RATES.includes(s.rate) ? s.rate : 2 };
  for (const [id] of PARTS) out[id] = ["on", "off"].includes(s[id]) ? s[id] : "auto";
  return out;
}
// Auto follows what the computer can provide.
export const showing = (choice, available) => choice === "on" || (choice === "auto" && available);

// Green at 0 through yellow to red at 100. The panel passes the theme's own colours, the ones the
// git graph draws its lanes with; these are for a theme that has none.
export const NEON = ["#7ee08f", "#f5cf6b", "#ff7b84"];
export function heat(percent, stops = NEON) {
  const at = Math.min(100, Math.max(0, percent || 0)) / 100 * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(at)), f = at - i;
  const rgb = hex => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16));
  const from = rgb(stops[i]), to = rgb(stops[i + 1]);
  return "#" + from.map((v, k) => Math.round(v + (to[k] - v) * f).toString(16).padStart(2, "0")).join("");
}

// "0-3,5,7-8" -> [0,1,2,3,5,7,8]
export function cpuList(text) {
  return (text ?? "").trim().split(",").flatMap(part => {
    const [a, b = a] = part.split("-").map(Number);
    return part && Number.isInteger(a) && Number.isInteger(b) ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [];
  });
}

// /proc/stat: busy and total ticks for "cpu" (all) and each online "cpuN".
export function parseStat(text) {
  const out = {};
  for (const line of (text ?? "").split("\n")) {
    const [name, ...fields] = line.trim().split(/\s+/);
    if (!/^cpu\d*$/.test(name) || fields.length < 5) continue;
    // user nice system idle iowait irq softirq steal (guest time is already inside user)
    const t = fields.slice(0, 8).map(Number), total = t.reduce((n, v) => n + v, 0);
    out[name] = { total, busy: total - t[3] - t[4] };
  }
  return out;
}

// Usage between two readings. `present` lists every core, so one switched off shows as null.
export function usage(before, after, present) {
  const part = name => {
    const a = before?.[name], b = after?.[name];
    if (!a || !b || b.total <= a.total) return null;
    return Math.min(100, Math.max(0, (b.busy - a.busy) / (b.total - a.total) * 100));
  };
  const ids = present?.length ? present : Object.keys(after ?? {}).filter(k => k !== "cpu").map(k => Number(k.slice(3)));
  return { total: part("cpu"), cores: ids.map(id => ({ id, off: !after?.[`cpu${id}`], use: part(`cpu${id}`) })) };
}

// /proc/meminfo, in kB.
export function parseMeminfo(text) {
  const kb = {};
  for (const line of (text ?? "").split("\n")) {
    const m = /^(\w+):\s+(\d+)/.exec(line);
    if (m) kb[m[1]] = Number(m[2]);
  }
  if (!kb.MemTotal) return null;
  const share = (used, total) => ({ used, total, percent: total ? used / total * 100 : 0 });
  return {
    ram: share(kb.MemTotal - (kb.MemAvailable ?? kb.MemFree ?? 0), kb.MemTotal),
    swap: share((kb.SwapTotal ?? 0) - (kb.SwapFree ?? 0), kb.SwapTotal ?? 0),
  };
}

// `ps -eo rss=,pid=,comm= --sort=-rss`
export function parsePs(text, totalKb, count = 3) {
  return (text ?? "").split("\n").flatMap(line => {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    return m ? [{ rss: Number(m[1]), pid: Number(m[2]), name: m[3], percent: totalKb ? Number(m[1]) / totalKb * 100 : 0 }] : [];
  }).sort((a, b) => b.rss - a.rss).slice(0, count);
}

// nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total --format=csv,noheader,nounits
export function parseGpu(text) {
  return (text ?? "").split("\n").flatMap(line => {
    const f = line.split(",").map(v => v.trim());
    if (f.length < 4) return [];
    const [used, total] = [Number(f.at(-2)), Number(f.at(-1))];
    const use = Number(f.at(-3));
    if (!Number.isFinite(used) || !total) return [];
    // Sizes are MiB; shown in GB as the card is sold (24576 MiB = "24 GB").
    return [{ name: f.slice(0, -3).join(", "), use: Number.isFinite(use) ? use : null, used: used / 1024, total: total / 1024 }];
  });
}
