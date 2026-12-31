// Frame animation without a timer. Herdr shows only an animated image's first
// frame, so frames are stacked and cut in and out by native opacity loops: a
// linear loop is a triangle wave p (0 -> 1 -> 0), and frame k shows while
// k/n < p < (k+1)/n. An outer fade cuts it off above, an inner one below.
import { div, image } from "gpui-kit";

const HARD = 60; // steepness: higher is a crisper cut
const LAP = 2; // frames overlap this many steps, so no gap shows between them

// `over`: pictures lying over it, frame by frame in step with it: an outline,
// or firelight as [{ tag, paths, opacity, move }].
const layer = (o, id, k) => {
  const el = div().id(`${id}-${o.tag}${k}`).absolute().inset_0().child(image(o.paths[k]).id(`${id}-${o.tag}${k}-img`).size_full());
  return o.opacity === undefined ? el : el.opacity(o.opacity).transition("opacity", o.move);
};

export function still(path, id, over = []) {
  return over.length ? div().id(`${id}-${over.map((o) => o.tag).join("")}`).relative().size_full().child(image(path).id(id).size_full()).children(over.map((o) => layer(o, id, 0))) : image(path).id(id).size_full();
}

export function flipbook(id, paths, period, over = []) {
  const n = paths.length;
  return div().id(id).relative().size_full().children(paths.map((path, k) => {
    const lo = k / n, hi = (k + 1) / n;
    const inner = div().id(`${id}-i${k}`).absolute().inset_0().child(image(path).id(`${id}-p${k}`).size_full());
    for (const o of over) inner.child(layer(o, id, k));
    if (k > 0) inner.loop("opacity", { from: -lo * HARD, to: (1 - lo) * HARD, period, easing: "linear" });
    const outer = div().id(`${id}-o${k}`).absolute().inset_0().child(inner);
    if (k < n - 1) outer.loop("opacity", { from: hi * HARD + LAP, to: (hi - 1) * HARD + LAP, period, easing: "linear" });
    return outer;
  }));
}
