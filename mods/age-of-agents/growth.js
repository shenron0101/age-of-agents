// How big a settlement is. Pure rules first (also run under Node by
// tools/test.mjs), then the git reads, which take `exec` as an argument.

export const STAGES = ["camp", "hamlet", "village", "town", "city"];

export function stageFor(count, thresholds) {
  let stage = 0;
  thresholds.forEach((min, i) => { if (count >= min) stage = i; });
  return Math.min(stage, STAGES.length - 1);
}

// Which count drives growth, and which thresholds it is measured against.
export function measure(info, mode) {
  const kind = ["branch", "total", "week", "month", "quarter"].includes(mode) ? mode : info.onDefault ? "total" : "branch";
  return { kind, count: (kind === "branch" ? info.ahead : info[kind]) ?? 0 };
}

const num = (r) => (r.code === 0 ? parseInt(r.stdout, 10) || 0 : 0);

// Everything git says about a folder, or null when it is not a repository.
export async function readGit(exec, cwd, on, preferred, { mine = false, noMerges = false } = {}) {
  const git = (...args) => exec("git", args, { cwd, on, timeout: 15000 });
  const inside = await git("rev-parse", "--is-inside-work-tree");
  if (inside.code !== 0) return null;
  const branch = (await git("symbolic-ref", "-q", "--short", "HEAD")).stdout.trim() || "(detached)";
  let base = null;
  const remote = await git("symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD");
  const candidates = [preferred, remote.code === 0 ? remote.stdout.trim() : null, "main", "master", "trunk"].filter(Boolean);
  for (const name of candidates) {
    if ((await git("rev-parse", "-q", "--verify", `${name}^{commit}`)).code === 0) { base = name; break; }
  }
  const onDefault = !base || branch === base || `origin/${branch}` === base;
  const only = noMerges ? ["--no-merges"] : [];
  if (mine) {
    const me = (await git("config", "user.email")).stdout.trim();
    only.push("--fixed-strings", `--author=<${me || "nobody"}>`);
  }
  const count = (...what) => git("rev-list", "--count", ...only, ...what);
  const [total, week, month, quarter, ahead, dirty, unpushed] = await Promise.all([
    count("HEAD"), count("--since=7.days", "HEAD"), count("--since=30.days", "HEAD"), count("--since=90.days", "HEAD"),
    onDefault ? Promise.resolve({ code: 0, stdout: "0" }) : count(`${base}..HEAD`),
    git("status", "--porcelain", "--untracked-files=normal"), git("rev-list", "--count", "@{upstream}..HEAD"),
  ]);
  return {
    branch, base, onDefault, total: num(total), week: num(week), month: num(month), quarter: num(quarter), ahead: num(ahead),
    unpushed: unpushed.code === 0 ? num(unpushed) : null, // null: this branch was never pushed
    dirty: dirty.code === 0 ? dirty.stdout.split("\n").filter(Boolean).length : 0,
  };
}
