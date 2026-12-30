// Frame animation without a timer. Herdr shows only an animated image's first
// frame, so frames are stacked and cut in and out by native opacity loops: a
// linear loop is a triangle wave p (0 -> 1 -> 0), and frame k shows while
// k/n < p < (k+1)/n. An outer fade cuts it off above, an inner one below.
import { div, image } from "gpui-kit";

const HARD = 60; // steepness: higher is a crisper cut
const LAP = 2; // frames overlap this many steps, so no gap shows between them

export function still(path, id) {
  return image(path).id(id).size_full();
}

export function flipbook(id, paths, period) {
  const n = paths.length;
  return div().id(id).relative().size_full().children(paths.map((path, k) => {
    const lo = k / n, hi = (k + 1) / n;
    const inner = div().id(`${id}-i${k}`).absolute().inset_0().child(image(path).id(`${id}-p${k}`).size_full());
    if (k > 0) inner.loop("opacity", { from: -lo * HARD, to: (1 - lo) * HARD, period, easing: "linear" });
    const outer = div().id(`${id}-o${k}`).absolute().inset_0().child(inner);
    if (k < n - 1) outer.loop("opacity", { from: hi * HARD + LAP, to: (hi - 1) * HARD + LAP, period, easing: "linear" });
    return outer;
  }));
}
