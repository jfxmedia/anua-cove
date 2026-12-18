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

export function readResolution(storage, handheld = false) {
  try {
    const saved = storage?.getItem(key)
    if (handheld && saved === 'auto') return 'auto'
    const value = Number(saved)
    if (percentages.includes(value)) return value
  } catch {}
  return 100
}

export function saveResolution(storage, percent) {
  if (!storage || (percent !== 'auto' && !percentages.includes(percent))) return false
  try {
    storage.setItem(key, String(percent))
    return true
  } catch {
    return false
  }
}

// Measure delivered frames, including GPU back pressure. Discard the first
// few frames after reallocating targets. One hitch or a suspended tab should
// never lower the scene resolution. Leave 50% for explicit manual selection.
export function autoResolution() {
  let elapsed, count, late, fastWindows, warmup
  function reset() {
    elapsed = count = late = fastWindows = 0
    warmup = 600
  }
  reset()
  function sample(ms, percent) {
    if (!(ms > 0 && ms <= 500)) {
      reset()
      return percent
    }
    if (warmup > 0) {
      warmup -= Math.min(ms, 100)
      return percent
    }
    elapsed += ms
    count++
    if (ms > 37) late++
    if (elapsed < 1200 || count < 12) return percent

    const mean = elapsed / count
    const slow = mean > 37 && late > count / 4
    fastWindows = mean < 26 && late < count / 10 ? fastWindows + 1 : 0
    elapsed = count = late = 0
    const index = percentages.indexOf(percent)
    let next = percent
    if (slow) {
      const step = mean > 65 ? 3 : mean > 48 ? 2 : 1
      next = Math.max(67, percentages[Math.min(index + step, percentages.length - 1)])
    } else if (fastWindows >= 4 && index > 0) next = percentages[index - 1]
    if (next !== percent) reset()
    return next
  }
  return { reset, sample }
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
