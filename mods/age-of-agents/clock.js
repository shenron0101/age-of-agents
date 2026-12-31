// The map's own clock. It stands still while the map rests, so nobody jumps
// ahead when it carries on. Pure: tested under Node.
export class Clock {
  constructor(now = Date.now) { this.real = now; this.lost = 0; this.since = null; }
  now() { return (this.since ?? this.real()) - this.lost; }
  get resting() { return this.since !== null; }
  // True when this changed anything.
  rest(on) {
    if (on === this.resting) return false;
    if (on) this.since = this.real(); else { this.lost += this.real() - this.since; this.since = null; }
    return true;
  }
}
