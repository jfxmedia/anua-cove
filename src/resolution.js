// Keep each browser profile independent, including the desktop launcher.
const key = 'anua.renderScale'
const mirrorKey = 'anua.reflections'
const effectsKey = 'anua.effectScale'

// Mirror and lighting are fractions of the internal view on each axis.
// Caustics cover a fixed 32 × 40 m area regardless of view orientation.
// Multiples of 8 keep the half-width ray grid integral at a 4:5 aspect.
export const effectScales = Object.freeze({
  full: Object.freeze({ mirror: 0.58, lighting: 0.69, caustics: 1280 }),
  balanced: Object.freeze({ mirror: 0.44, lighting: 0.58, caustics: 1024 }),
  economy: Object.freeze({ mirror: 0.34, lighting: 0.5, caustics: 800 }),
})

export function readEffects(storage, handheld) {
  try {
    const value = storage?.getItem(effectsKey)
    if (Object.hasOwn(effectScales, value)) return value
  } catch {}
  return handheld ? 'balanced' : 'full'
}

export function saveEffects(storage, value) {
  if (!storage || !Object.hasOwn(effectScales, value)) return false
  try {
    storage.setItem(effectsKey, value)
    return true
  } catch {
    return false
  }
}

export function readReflections(storage, handheld) {
  try {
    const choice = storage?.getItem(mirrorKey)
    if (choice === 'standard' || choice === 'adaptive') return choice
  } catch {}
  return handheld ? 'adaptive' : 'standard'
}
export function saveReflections(storage, choice) {
  if (!storage || (choice !== 'standard' && choice !== 'adaptive')) return false
  try {
    storage.setItem(mirrorKey, choice)
    return true
  } catch {
    return false
  }
}
export const percentages = Object.freeze([100, 90, 85, 80, 75, 67, 50])

export function readResolution(storage) {
  try {
    const value = Number(storage?.getItem(key))
    if (percentages.includes(value)) return value
  } catch {}
  return 100
}

export function saveResolution(storage, percent) {
  if (!storage || !percentages.includes(percent)) return false
  try {
    storage.setItem(key, String(percent))
    return true
  } catch {
    return false
  }
}

export function renderSize(display, dpr, limits, percent) {
  const width = display.width * dpr
  const height = display.height * dpr
  const fit = Math.min(1, limits.width / width, limits.height / height)
  const ratio = percentages.includes(percent) ? percent / 100 : 1
  const outputWidth = Math.max(2, Math.round(width * fit))
  const outputHeight = Math.max(2, Math.round(height * fit))
  return {
    outputWidth,
    outputHeight,
    width: Math.max(2, Math.round(outputWidth * ratio)),
    height: Math.max(2, Math.round(outputHeight * ratio)),
    scale: fit * ratio,
  }
}
