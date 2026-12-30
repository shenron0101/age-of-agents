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
  if (mode === "total") return { kind: "total", count: info.total };
  if (mode === "month") return { kind: "month", count: info.month };
  if (mode === "branch") return { kind: "branch", count: info.ahead };
  return info.onDefault ? { kind: "total", count: info.total } : { kind: "branch", count: info.ahead };
}

const num = (r) => (r.code === 0 ? parseInt(r.stdout, 10) || 0 : 0);

// Everything git says about a folder, or null when it is not a repository.
export async function readGit(exec, cwd, on, preferred) {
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
  const [total, month, ahead, dirty] = await Promise.all([
    git("rev-list", "--count", "HEAD"),
    git("rev-list", "--count", "--since=30.days", "HEAD"),
    onDefault ? Promise.resolve({ code: 0, stdout: "0" }) : git("rev-list", "--count", `${base}..HEAD`),
    git("status", "--porcelain", "--untracked-files=normal"),
  ]);
  return {
    branch, base, onDefault, total: num(total), month: num(month), ahead: num(ahead),
    dirty: dirty.code === 0 ? dirty.stdout.split("\n").filter(Boolean).length : 0,
  };
}
