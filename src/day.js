// One simulated minute takes 15 wall seconds. Anchor once instead of summing
// capped physics steps so backgrounding a tab cannot slow the sky down.
export const maxFrameSeconds = .18
export const hourMs = 900000
export const cycleMs = 24 * hourMs
export const initialHour = 8.5
export const referenceHour = 9.7
export function wrapHour(h) {
  return h - 24 * Math.floor(h / 24)
}
export function formatTime(hour) {
  const minute = Math.floor(wrapHour(hour) * 60 + 1e-7) % 1440
  return String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
}
export function isNight(hour) {
  const h = wrapHour(hour)
  return h < 6 || h >= 18
}
// Each page load owns its clock. Only an explicit hour in the link overrides the 08:30 start.
export function islandClock(now, requested = null) {
  const hour = requested?.trim() && +requested >= 0 && +requested <= 24 ? +requested : initialHour
  let dawn = now - wrapHour(hour) * hourMs
  function set(h, at) {
    dawn = at - wrapHour(h) * hourMs
  }
  return {
    set,
    read: (at) => wrapHour(((at - dawn) % cycleMs) / hourMs),
    resume: set,
  }
}
