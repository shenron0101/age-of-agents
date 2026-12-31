// Day or night, the season and the weather. Pure.
export function byClock(date, day = [7, 19]) {
  const h = date.getHours() + date.getMinutes() / 60;
  return h >= day[0] && h < day[1] ? "day" : "night";
}
// The map's own button wins until the choice in Settings changes.
export function timeOf(option, pressed, date, day) {
  if (pressed?.over === option && (pressed.time === "day" || pressed.time === "night")) return pressed.time;
  return option === "day" || option === "night" ? option : byClock(date, day);
}

// "winter" or "autumn", as painted. By the calendar: December to February.
export function seasonOf(option, date) {
  return option === "winter" || option === "autumn" ? option : [11, 0, 1].includes(date.getMonth()) ? "winter" : "autumn";
}
// Changing weather keeps for two hours at a time, the same for everybody that day.
export function weatherOf(option, season, date) {
  const wet = season === "winter" ? "snow" : "rain";
  if (option === "fair") return "fair";
  if (option === "foul") return wet;
  let h = date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate() + Math.floor(date.getHours() / 2) * 7919;
  h = Math.imul(h ^ (h >>> 7), 2654435761) >>> 0;
  const luck = (h >>> 8) % 100;
  return season === "winter" ? (luck < 60 ? "snow" : luck < 80 ? "mist" : "fair") : luck < 18 ? "rain" : luck < 45 ? "mist" : "fair";
}
