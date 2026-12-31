// Turns commits (children before parents, as `git log --topo-order`/`--date-order` gives them)
// into rows of lanes. A lane is never a guess from neighbouring rows: it stands for exactly one
// thing, a line waiting for one parent hash that a commit above named. It ends at that commit's
// row, or runs off the end when the parent wasn't loaded.
//
// Each row: { col, color, up, through, down }
//   up       true when a line from a child above enters this commit's dot
//   through  [{ col, color }] lines passing by, for other commits
//   down     [{ col, color, parent }] one line per parent, from the dot to that parent's lane
// State carries over, so more commits can be added to the end.
export function lanes(commits, state = { waiting: [], next: 0 }) {
  const waiting = state.waiting; // column -> { hash, color } | null
  const free = () => { const i = waiting.indexOf(null); return i < 0 ? waiting.length : i; };
  return commits.map(({ hash, parents }) => {
    let col = waiting.findIndex(lane => lane?.hash === hash);
    const up = col >= 0;
    if (!up) { col = free(); waiting[col] = null; }
    const color = up ? waiting[col].color : state.next++;
    waiting[col] = null;
    const through = waiting.flatMap((lane, i) => lane ? [{ col: i, color: lane.color }] : []);
    const down = [];
    for (const [i, parent] of [...new Set(parents)].entries()) {
      let to = waiting.findIndex(lane => lane?.hash === parent);
      if (to < 0) {
        // The first parent carries this commit's own line on; a merged one gets its own.
        to = i === 0 ? col : free();
        waiting[to] = { hash: parent, color: i === 0 ? color : state.next++ };
      }
      down.push({ col: to, color: waiting[to].color, parent });
    }
    while (waiting.length && !waiting.at(-1)) waiting.pop();
    return { col, color, up, through, down, width: Math.max(col, ...through.map(l => l.col), ...down.map(l => l.col)) + 1 };
  });
}
