// One simulated minute takes 15 wall seconds. Anchor once instead of summing
// capped physics steps so backgrounding a tab cannot slow the sky down.
export const hourMs = 900000
export const cycleMs = 24 * hourMs
export const initialHour = 12
export const referenceHour = 9.7
const key = 'anua.cove.clock.1'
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
export function islandClock(now, storage, requested = null, defaultHour = initialHour) {
  let dawn,
    saved = true
  // Explicit starts and test captures are temporary. Do not rewrite a
  // player's saved time unless they move the slider.
  if (requested !== null && requested.trim() !== '' && +requested >= 0 && +requested <= 24) {
    dawn = now - wrapHour(+requested) * hourMs
    saved = false
  } else {
    try {
      const existing = storage?.getItem(key)
      if (existing != null && Number.isSafeInteger(+existing) && +existing > 0) dawn = +existing
    } catch {}
  }
  function set(hour, at) {
    saved = true
    dawn = Math.round(at - wrapHour(hour) * hourMs)
    try {
      storage?.setItem(key, String(dawn))
    } catch {}
  }
  if (dawn === undefined) set(defaultHour, now)
  return {
    set,
    read: (at) => wrapHour(((at - dawn) % cycleMs) / hourMs),
    resume(hour, at) {
      if (saved) set(hour, at)
      else dawn = at - hour * hourMs
    },
  }
}
