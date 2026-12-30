// Day or night. Pure.
export function byClock(date, day = [7, 19]) {
  const h = date.getHours() + date.getMinutes() / 60;
  return h >= day[0] && h < day[1] ? "day" : "night";
}
// The map's own button wins until the choice in Settings changes.
export function timeOf(option, pressed, date, day) {
  if (pressed?.over === option && (pressed.time === "day" || pressed.time === "night")) return pressed.time;
  return option === "day" || option === "night" ? option : byClock(date, day);
}
