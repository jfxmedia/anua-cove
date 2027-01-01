// Keep each browser profile independent, including the desktop launcher.
const key = 'anua.renderScale'
const upscaleKey = 'anua.superResolution'
const sharpnessKey = 'anua.sharpness'
const trackingKey = 'anua.surfaceTracking'
const profileKey = 'anua.reconstructionProfile'
const mirrorKey = 'anua.reflections'
const effectsKey = 'anua.effectScale'

// Presets are shortcuts for the existing saved controls. A manual edit
// takes effect immediately without a separate preset overriding it on load.
export const phoneGraphics = {
  smooth: { resolution: 75, effects: 'balanced', reflections: 'adaptive' },
  max: { resolution: 'auto', effects: 'auto', reflections: 'adaptive' },
}

// Mirror and lighting are fractions of the internal view on each axis.
// Caustics cover a fixed 32 × 40 m area regardless of view orientation.
// Multiples of 8 keep the half-width ray grid integral at a 4:5 aspect.
export const effectScales = Object.freeze({
  full: Object.freeze({ mirror: 0.58, lighting: 0.69, caustics: 1280 }),
  balanced: Object.freeze({ mirror: 0.44, lighting: 0.58, caustics: 1024 }),
  economy: Object.freeze({ mirror: 0.34, lighting: 0.5, caustics: 800 }),
})

// Size the world-space ray grid only on a scene resize, never on a camera
// turn or a waterline crossing. Use coarse steps to avoid rebuilding it on
// every small browser resize. The Full reference is independent of display size.
export function projectorWidth(effects, width, height) {
  if (effects === effectScales.full) return effects.caustics
  const pixels = width * height
  const tier = pixels < 400000 ? 0 : pixels < 1000000 ? 1 : pixels < 2000000 ? 2 : 3
  return effects === effectScales.balanced ? 640 + tier * 128 : 512 + tier * 96
}

export function readEffects(storage, handheld) {
  try {
    const value = storage?.getItem(effectsKey)
    if (value === 'auto' || Object.hasOwn(effectScales, value)) return value
  } catch {}
  return handheld ? 'balanced' : 'full'
}

export function saveEffects(storage, value) {
  if (!storage || (value !== 'auto' && !Object.hasOwn(effectScales, value))) return false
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
export const percentages = Object.freeze([100, 90, 85, 80, 75, 67, 60, 50])

// Percentages are per axis. Never infer temporal rendering from a pre-existing
// manual percentage, even if it exactly matches a named mode.
export const superResolution = Object.freeze({
  native: 100, aa: 100, automatic: 'auto', ultra: 85, quality: 75, balanced: 67, performance: 50,
})
const temporalSteps = [
  superResolution.ultra, superResolution.quality, superResolution.balanced, 60, superResolution.performance,
]

export function startPercent(mode, resolution, handheld) {
  if (mode === 'automatic') return handheld ? superResolution.quality : superResolution.ultra
  return resolution === 'auto' ? 100 : resolution
}

export function readSuperResolution(storage, resolution) {
  try {
    const name = storage?.getItem(upscaleKey)
    if (Object.hasOwn(superResolution, name) && superResolution[name] === resolution &&
      storage.getItem(key) === String(resolution)) return name
  } catch {}
  return resolution === 100 ? 'native' : 'custom'
}

// A profile only tunes an explicitly selected temporal mode. Keep it when
// switching to manual resolution or changing sharpness at native resolution.
const profiles = ['classic', 'advanced', 'linear', 'neural']

export function readReconstructionProfile(storage) {
  try {
    const profile = storage?.getItem(profileKey)
    if (profiles.includes(profile)) return profile
  } catch {}
  return 'advanced'
}

export function saveReconstructionProfile(storage, profile) {
  if (!storage || !profiles.includes(profile)) return false
  try {
    storage.setItem(profileKey, profile)
    return true
  } catch {
    return false
  }
}

export function readReconstruction(storage) {
  try {
    const value = Number(storage?.getItem(sharpnessKey))
    return {
      sharpness: Number.isInteger(value) && value >= 0 && value <= 100 ? value : 0,
      tracking: storage?.getItem(trackingKey) !== 'false',
    }
  } catch {
    return { sharpness: 0, tracking: true }
  }
}

export function saveReconstruction(storage, sharpness, tracking) {
  if (!storage || !Number.isInteger(sharpness) || sharpness < 0 || sharpness > 100 ||
    typeof tracking !== 'boolean') return false
  try {
    storage.setItem(sharpnessKey, String(sharpness))
    storage.setItem(trackingKey, String(tracking))
    return true
  } catch {
    return false
  }
}

export function readResolution(storage, handheld = false, allowTemporal = false) {
  try {
    const saved = storage?.getItem(key)
    // The inlet and desktop diagnostics only accept numerical percentages.
    if (saved === 'auto' && (handheld || (allowTemporal && storage.getItem(upscaleKey) === 'automatic')))
      return 'auto'
    const value = Number(saved)
    if (percentages.includes(value)) return value
  } catch {}
  return 100
}

export function saveResolution(storage, percent, mode = 'custom') {
  if (!storage || (percent !== 'auto' && !percentages.includes(percent))) return false
  if (mode !== 'custom' && (!Object.hasOwn(superResolution, mode) || superResolution[mode] !== percent))
    return false
  try {
    storage.setItem(key, String(percent))
    storage.setItem(upscaleKey, mode)
    return true
  } catch {
    return false
  }
}

// Measure delivered frames, including GPU back pressure. Discard the first
// few frames after reallocating targets. One hitch or a suspended tab should
// never lower the scene resolution. Only temporal Automatic can step down to 50%.
export function autoResolution() {
  let quality, ceiling, effectsOnly, budget, steps
  const levels = ['economy', 'balanced', 'full']
  let elapsed, count, late, fastWindows, strainedWindows, warmup
  let cappedWindows, recoveryDelay
  let trial, blocked, blockedPace, blockedEffects, blockedEffectsPace
  let priorLowGpu
  const gpu = []
  function pause() {
    elapsed = count = late = fastWindows = strainedWindows = cappedWindows = 0
    warmup = 600
    gpu.length = 0
    priorLowGpu = null
  }
  function reset(preset = null, scene = true, target = 1000 / 30, temporal = false) {
    quality = ceiling = levels.indexOf(preset)
    effectsOnly = !scene
    steps = temporal ? temporalSteps : percentages
    budget = target
    pause()
    recoveryDelay = 0
    trial = null
    blocked = blockedPace = blockedEffects = blockedEffectsPace = 0
  }
  // The timer skips busy frames. Retain just this window's handles, so
  // late GPU results cannot affect a different render size or study.
  function profile(timer, seconds) {
    if (!timer || warmup > 0) return
    const stamp = timer.sample(seconds)
    if (stamp) gpu.push(stamp)
    return stamp
  }
  reset()
  function sample(ms, percent) {
    if (!(ms > 0 && ms <= 500)) {
      pause()
      return percent
    }
    if (warmup > 0) {
      warmup -= Math.min(ms, 100)
      return percent
    }
    elapsed += ms
    count++
    if (ms > budget * 1.11) late++
    if (elapsed < 1200 || count < 12) return percent

    const mean = elapsed / count
    const slow = mean > budget * 1.11 && late > count / 4
    const index = steps.indexOf(percent)
    const times = gpu.filter((s) => s.totalMs > 0 && Number.isFinite(s.totalMs))
    gpu.length = 0
    // A single timestamp might cover an atypical mirror refresh. Require a
    // median of at least three completed samples. In temporal Automatic,
    // one adjacent incomplete window can retain reliable low-GPU evidence
    // at the same pixel/effect budget. Otherwise alternating ready/late
    // queries reset both recovery counters, or trigger CPU-bound cuts.
    // Never carry an overload, reuse a borrowed estimate again, or bridge
    // a pause/resize or sharp cadence change. Any sparse contrary GPU
    // sample restores the usual cadence fallback immediately.
    const measured = times.length >= 3 ? times.sort((a, b) => a.totalMs - b.totalMs)[times.length >> 1] : null
    const low = budget * .75
    let median = measured
    if (!median && steps === temporalSteps && priorLowGpu && priorLowGpu.percent === percent &&
        priorLowGpu.quality === quality && mean <= priorLowGpu.mean * 1.2 &&
        times.every(s => s.totalMs < low)) {
      // Use the more expensive estimate even when a sparse query exists.
      median = times.reduce((a, b) => a.totalMs >= b.totalMs ? a : b, priorLowGpu)
    }
    priorLowGpu = steps === temporalSteps && measured?.totalMs < low
      ? { totalMs: measured.totalMs, values: { reconstruction: measured.values?.reconstruction }, percent, quality, mean }
      : null
    const borrowed = !measured && median !== null
    const gpuMs = median?.totalMs ?? null
    // Recovery probes used to scale even display-sized work by the scene
    // pixel ratio. Keep the measured reconstruction dispatch in the budget
    // once, at its current cost. It is already included in the GPU total.
    const resolve = median?.values?.reconstruction
    const fixed = resolve > 0 && resolve < gpuMs ? resolve : 0
    const projected = pct => fixed + (gpuMs - fixed) * (pct / percent) ** 2
    const room =
      gpuMs === null
        ? mean < budget * 0.78
        : mean <= budget * 1.05 && projected(steps[index - 1] ?? percent) < budget * 0.75
    // An incomplete but consistent window can preserve a recovery streak,
    // not count as another measured headroom window or trigger a raise.
    fastWindows = room && late < count / 10 ? fastWindows + Number(!borrowed) : 0
    // Chrome may cap presentation at 60 Hz without exposing GPU timestamps.
    // Probe a higher temporal scale after sustained on-time frames, backing
    // off for another twelve windows after any reduction to avoid oscillation.
    const capped = steps === temporalSteps && gpuMs === null && (index > 0 || quality < ceiling) &&
      mean <= budget * 1.03 && late < count / 10 && !recoveryDelay
    cappedWindows = capped ? cappedWindows + 1 : 0
    if (recoveryDelay) recoveryDelay--
    // Max Auto can average 30 FPS by alternating short and missed frames.
    // Require sustained GPU pressure before trimming secondary targets.
    // Keep the stricter mean test for reductions to scene resolution.
    const strained =
      !effectsOnly && quality > 0 && gpuMs !== null && gpuMs >= budget * 0.9 &&
      mean >= budget * 0.96 && late >= count / 4
    strainedWindows = strained ? strainedWindows + 1 : 0
    elapsed = count = late = 0

    // Only keep a reduction if it meets the target or improves delivery.
    // Two consecutive windows avoid undoing it over one busy wave.
    if (trial) {
      if (!slow || mean <= trial.mean * 0.94) trial = null
      else if (++trial.misses < 2) return percent
      else {
        const restore = trial.percent
        quality = trial.quality
        if (trial.kind === 'effects') {
          blockedEffectsPace = trial.mean
          blockedEffects = 20
        } else {
          blockedPace = trial.mean
          blocked = 20
        }
        trial = null
        pause()
        return restore
      }
    }
    if (blocked) {
      if (!slow || mean > blockedPace * 1.2) blocked = 0
      else blocked--
    }
    if (blockedEffects) {
      if (!slow || mean > blockedEffectsPace * 1.2) blockedEffects = 0
      else blockedEffects--
    }
    let next = percent
    // Less than 75% of a 30 Hz budget on GPU suggests a CPU or frame cap.
    const overloaded = slow && (gpuMs === null || gpuMs >= budget * 0.75)
    if (!blocked && (overloaded || strainedWindows >= 2)) {
      // Spend secondary pixels before softening the foam and shoreline.
      // Do not change the player's manual scene size in effects-only Auto.
      if (quality > 0 && !blockedEffects) {
        // Treat reducing secondary targets as a trial too. On a CPU-bound
        // phone without timestamp queries, blindly cycling all the way
        // down needlessly blurs secondary detail without improving cadence.
        if (slow) trial = { kind: 'effects', percent, quality, mean, misses: 0 }
        quality--
        // Also allow capped displays to recover effects once the scene
        // has reached its ceiling. Delay that probe after a recent cut.
        if (steps === temporalSteps) recoveryDelay = 12
        pause()
        return percent
      }
      if (effectsOnly) return percent
      if (steps === temporalSteps) {
        // Between Balanced and Performance, a 60% input can recover a
        // modest miss with 44% more samples than 50%. Skip it if even
        // ideal pixel scaling would still miss the frame budget.
        const cost = gpuMs ?? mean
        const skip = percent === 67 && cost * (60 / 67) ** 2 > budget
        next = steps[index + (skip ? 2 : 1)] ?? percent
      } else {
        const step = mean > 65 ? 3 : mean > 48 ? 2 : 1
        next = Math.max(67, steps[Math.min(index + step, steps.length - 1)])
      }
      if (next < percent) {
        recoveryDelay = 12
        trial = { kind: 'scene', percent, quality, mean, misses: 0 }
      }
    } else if ((fastWindows >= 4 && !borrowed) || cappedWindows >= 8) {
      if (!effectsOnly && index > 0) {
        // Bypass the intermediate allocation if Balanced already fits.
        const skip = steps === temporalSteps && percent === 50 &&
          gpuMs !== null && projected(67) < budget * .75
        next = steps[index - (skip ? 2 : 1)]
      } else if (quality < ceiling) {
        quality++
        pause()
      }
    }
    if (next !== percent) pause()
    return next
  }
  return {
    reset,
    pause,
    profile,
    sample,
    get effects() {
      return levels[quality]
    },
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
