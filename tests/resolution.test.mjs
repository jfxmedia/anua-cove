import test from 'node:test'
import assert from 'node:assert/strict'
import {
  autoResolution,
  effectScales,
  percentages,
  projectorWidth,
  readEffects,
  readResolution,
  readReconstruction,
  readReconstructionProfile,
  saveReconstructionProfile,
  readSuperResolution,
  saveReconstruction,
  startPercent,
  superResolution,
  renderSize,
  saveEffects,
  saveResolution,
} from '../src/resolution.js'

test('The PC and phone retain different local settings and can return to native', () => {
  const profile = () => {
    const map = new Map()
    return { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) }
  }
  const pc = profile(),
    phone = profile()
  assert.equal(readResolution(pc), 100)
  for (const percent of percentages) {
    assert.equal(saveResolution(pc, percent), true)
    assert.equal(readResolution(pc), percent)
    assert.equal(readResolution(phone), 100)
  }
  saveResolution(phone, 80)
  saveResolution(pc, 100)
  assert.equal(readResolution(phone), 80)
  assert.equal(readResolution(pc), 100)
  assert.equal(saveResolution(pc, 22), false)
})

test('handhelds start at native and only adapt if the player explicitly chooses Auto', () => {
  const map = new Map()
  const storage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) }
  assert.equal(readResolution(null, true), 100)
  assert.equal(readResolution(storage, true), 100)
  assert.equal(readResolution({ getItem: () => 'damaged' }, true), 100)
  for (const value of [...percentages, 'auto']) {
    assert(saveResolution(storage, value))
    assert.equal(readResolution(storage, true), value)
  }
  assert.equal(readResolution(storage, false), 100)
})

test('Auto eases pixel-bound 10–12 FPS load, holds at 30 and recovers one step at a time', () => {
  for (const hz of [10, 12]) {
    const scale = autoResolution()
    let percent = 100
    const run = (n, ms) => {
      for (let j = 0; j < n; j++) percent = scale.sample(ms, percent)
    }
    run(15, 1000 / hz)
    assert.equal(percent, 100)
    run(10, 1000 / hz)
    assert.equal(percent, 80)
    // The first step helps, the next step meets the target.
    run(32, 1000 / 16)
    assert.equal(percent, 67)
    run(300, 1000 / 30)
    run(200, 20)
    assert.equal(percent, 67)
    run(60, 20)
    assert.equal(percent, 75)
    run(2000, 20)
    assert.equal(percent, 100)
  }
})

test('Auto restores unhelpful reductions, waits to retry and reacts to changed load', () => {
  for (const ms of [40, 100]) {
    const scale = autoResolution()
    let percent = 100
    const run = (time, interval) => {
      for (let i = 0; i < time; i += interval) percent = scale.sample(interval, percent)
    }
    run(2100, ms)
    assert(percent < 100)
    // A paused inspection interrupts measurement without erasing the trial.
    scale.pause()
    run(3600, ms)
    assert.equal(percent, 100)
    run(12000, ms)
    assert.equal(percent, 100)
    run(2600, 1.5 * ms)
    assert(percent < 100)
  }
})

test('Auto keeps a useful first step if the next reduction buys no time', () => {
  const scale = autoResolution()
  let percent = 100
  for (let i = 0; i < 240; i++) percent = scale.sample(percent === 100 ? 46 : 40, percent)
  assert.equal(percent, 90)
})

test('Auto distinguishes GPU pressure from CPU stalls and discards old or incomplete samples', () => {
  const scale = autoResolution()
  let percent = 100
  const run = (frames, ms, times) => {
    let i = 0
    const timer = { sample: () => ({ totalMs: times[i++ % times.length] }) }
    for (let j = 0; j < frames; j++) {
      percent = scale.sample(ms, percent)
      if (j % 6 === 0) scale.profile(timer, j * ms / 1000)
    }
  }
  run(105, 40, [14, 16, 84, undefined, 15])
  assert.equal(percent, 100)
  scale.reset()
  run(48, 40, [32, 36, 35, 0])
  assert.equal(percent, 90)
  run(200, 33, [23])
  assert.equal(percent, 90)
  run(200, 33, [14])
  assert.equal(percent, 100)
  scale.reset()
  run(48, 40, [undefined, NaN, 0])
  assert.equal(percent, 90)
})

test('Max Auto catches recurring GPU misses at a 30 FPS mean without reducing scene resolution', () => {
  const scale = autoResolution()
  const run = (frames, cost, alternating = true) => {
    const timer = { sample: () => ({ totalMs: cost }) }
    for (let i = 0; i < frames; i++) {
      const ms = alternating ? (i % 2 ? 45 : 21) : 33
      assert.equal(scale.sample(ms, 100), 100)
      if (i % 5 === 0) scale.profile(timer, i / 30)
    }
  }
  scale.reset('full')
  run(120, 31, false)
  run(120, 16)
  run(120, undefined)
  assert.equal(scale.effects, 'full')
  scale.pause()
  run(60, 31)
  assert.equal(scale.effects, 'full')
  scale.pause()
  run(60, 31)
  assert.equal(scale.effects, 'full')
  run(36, 31)
  assert.equal(scale.effects, 'balanced')
  run(240, 31)
  assert.equal(scale.effects, 'economy')
  scale.reset('full', false)
  run(140, 31)
  assert.equal(scale.effects, 'full')
})

test('Auto ignores sporadic stalls, pauses and short slow bursts across a resize', () => {
  const scale = autoResolution()
  for (let i = 0; i < 180; i++) assert.equal(scale.sample(i % 18 ? 33 : 300, 100), 100)
  scale.reset()
  for (let i = 0; i < 14; i++) assert.equal(scale.sample(97, 100), 100)
  assert.equal(scale.sample(1600, 100), 100)
  for (let i = 0; i < 16; i++) assert.equal(scale.sample(97, 100), 100)
  scale.reset()
  for (let i = 0; i < 16; i++) assert.equal(scale.sample(97, 100), 100)
})

test('effects persist independently of the view and only choose integral projector grids', () => {
  const saved = new Map()
  const storage = { getItem: (k) => saved.get(k), setItem: (k, v) => saved.set(k, v) }
  assert.equal(readEffects(storage, true), 'balanced')
  assert.equal(readEffects(storage, false), 'full')
  saveResolution(storage, 80)
  for (const [choice, preset] of Object.entries(effectScales)) {
    assert.equal(saveEffects(storage, choice), true)
    assert.equal(readEffects(storage, true), choice)
    assert.equal(readEffects(storage, false), choice)
    assert.equal(readResolution(storage), 80)
    assert.equal(preset.caustics % 8, 0)
    assert.equal(preset.caustics / 2, { full: 768, balanced: 512, economy: 400 }[choice])
    assert.equal(preset.mirror, { full: .75, balanced: .5, economy: .34 }[choice])
  }
  for (const bad of ['__proto__', 'constructor', 'toString', '', null]) {
    assert.equal(saveEffects(storage, bad), false)
    assert.equal(readEffects({ getItem: () => bad }, true), 'balanced')
  }
})

test('Unavailable or malformed storage falls back safely', () => {
  const fail = () => {
    throw Error('storage denied')
  }
  for (const storage of [undefined, { getItem: fail, setItem: fail }]) {
    assert.equal(readResolution(storage), 100)
    assert.equal(saveResolution(storage, 80), false)
    assert.equal(readEffects(storage, true), 'balanced')
    assert.equal(saveEffects(storage, 'full'), false)
  }
  for (const item of ['NaN', '0', '90%', '125', null, '-75']) {
    assert.equal(readResolution({ getItem: () => item }), 100)
  }
})

test('Only the scene scales. High DPI, rotation, viewport limits and rounding keep the same field of view', () => {
  const limits = { width: 4096, height: 4096 }
  const size = (width, height, dpr, pct) => renderSize({ width, height }, dpr, limits, pct)
  assert.deepEqual(size(1280, 720, 2, 85), {
    width: 2176,
    height: 1224,
    outputWidth: 2560,
    outputHeight: 1440,
    scale: 0.85,
  })
  assert.deepEqual(size(720, 1280, 2, 85), {
    width: 1224,
    height: 2176,
    outputWidth: 1440,
    outputHeight: 2560,
    scale: 0.85,
  })
  assert.deepEqual(size(4096, 2048, 2, 75), {
    width: 3072,
    height: 1536,
    outputWidth: 4096,
    outputHeight: 2048,
    scale: 0.375,
  })
  assert.equal(size(321, 539, 1.25, 90).width, 361)
  assert.equal(size(1, 1, 1, 50).width, 2)
  assert.equal(size(1024, 700, 1, 0).width, 1024)
})

test('sunlight follows internal pixels, keeps the reference and never changes on rotation', () => {
  const { full, balanced, economy } = effectScales
  for (const [width, height, b, e] of [
    [320, 512, 640, 512],
    [800, 500, 768, 608],
    [1000, 1000, 896, 704],
    [1920, 1080, balanced.caustics, economy.caustics],
  ]) {
    for (const [preset, expected] of [[full, 1536], [balanced, b], [economy, e]]) {
      assert.equal(projectorWidth(preset, width, height), expected)
      assert.equal(projectorWidth(preset, height, width), expected)
      assert.equal(expected % 8, 0)
    }
  }
})

test('Auto restores an unhelpful effect reduction and can still find a useful scene reduction', () => {
  const s = autoResolution()
  let percent = 100
  s.reset('full')
  // Missing timestamps: secondary targets do not help, but scene pixels do.
  for (let i = 0; i < 200; i++) percent = s.sample(percent === 100 ? 48 : 32, percent)
  assert.equal(s.effects, 'full')
  assert(percent < 100)
  // Manual scene with Auto effects: do not sacrifice quality for CPU load.
  s.reset('full', false)
  for (let i = 0; i < 200; i++) assert.equal(s.sample(48, 100), 100)
  assert.equal(s.effects, 'full')
})

test('only an explicitly selected matching mode restores temporal reconstruction', () => {
  const items = new Map()
  const profile = { getItem: k => items.get(k), setItem: (k, v) => items.set(k, v) }
  const current = handheld => readSuperResolution(profile, readResolution(profile, handheld, true))
  assert.deepEqual(superResolution, {
    native: 100, aa: 100, automatic: 'auto', ultra: 85, quality: 75, balanced: 67, performance: 50,
  })
  for (const handheld of [true, false]) {
    items.clear()
    assert.equal(current(handheld), 'native')
    items.set('anua.superResolution', 'aa')
    assert.equal(current(handheld), 'native')
    items.set('anua.renderScale', 'damaged')
    assert.equal(current(handheld), 'native')
    items.set('anua.renderScale', '75')
    assert.equal(current(handheld), 'custom')
    for (const [mode, value] of Object.entries(superResolution)) {
      assert(saveResolution(profile, value, mode))
      assert.equal(current(handheld), mode)
      assert.equal(readResolution(profile, handheld, true), value)
      if (mode === 'automatic') assert.equal(readResolution(profile), 100, 'numeric-only inlet')
      assert(saveResolution(profile, value))
      assert.equal(current(handheld), value === 100 || (!handheld && value === 'auto') ? 'native' : 'custom')
    }
    assert(saveResolution(profile, 75, 'quality'))
    assert(!saveResolution(profile, 67, 'quality'))
    assert(!saveResolution(profile, 75, 'constructor'))
    assert.equal(current(handheld), 'quality')
    items.set('anua.renderScale', '80')
    assert.equal(current(handheld), 'custom')
    items.set('anua.superResolution', 'unknown')
    assert.equal(current(handheld), 'custom')
    assert(saveResolution(profile, 'auto'))
    assert.equal(current(handheld), handheld ? 'custom' : 'native')
  }
  assert.equal(readSuperResolution({ getItem() { throw Error('blocked') } }, 75), 'custom')
  assert.equal(saveResolution(undefined, 85, 'ultra'), false)
})

test('sharpness and motion tracking persist independently of scale and degrade safely', () => {
  const items = new Map()
  const storage = { getItem: k => items.get(k), setItem: (k, v) => items.set(k, v) }
  const denied = { getItem() { throw Error('blocked') }, setItem() { throw Error('blocked') } }
  for (const missing of [null, denied, storage])
    assert.deepEqual(readReconstruction(missing), { sharpness: 0, tracking: true })
  assert(saveResolution(storage, 100, 'aa'))
  for (const n of [0, 27, 100]) {
    assert(saveReconstruction(storage, n, false))
    assert.deepEqual(readReconstruction(storage), { sharpness: n, tracking: false })
    assert.equal(readSuperResolution(storage, 100), 'aa')
  }
  assert(saveResolution(storage, 'auto', 'automatic'))
  for (const bad of [-1, 2.5, 125, null, '25', NaN]) assert(!saveReconstruction(storage, bad, true))
  assert(!saveReconstruction(denied, 25, true))
  assert(!saveReconstruction(storage, 25, 'false'))
  assert.deepEqual(readReconstruction(storage), { sharpness: 100, tracking: false })
  items.set('anua.sharpness', '200')
  items.set('anua.surfaceTracking', 'bad')
  assert.deepEqual(readReconstruction(storage), { sharpness: 0, tracking: true })
})

test('reconstruction profiles tune existing modes without opting manual or native saves into temporal', () => {
  const items = new Map()
  const storage = { getItem: k => items.get(k), setItem: (k, v) => items.set(k, v) }
  const denied = { getItem() { throw Error('blocked') }, setItem() { throw Error('blocked') } }
  for (const missing of [null, denied, storage]) assert.equal(readReconstructionProfile(missing), 'advanced')
  assert(!saveReconstructionProfile(denied, 'linear'))
  assert(saveResolution(storage, 75, 'quality'))
  assert(saveReconstruction(storage, 42, false))
  assert.equal(readReconstructionProfile(storage), 'advanced')
  for (const profile of ['classic', 'advanced', 'linear', 'neural']) {
    assert(saveReconstructionProfile(storage, profile))
    assert.equal(readReconstructionProfile(storage), profile)
    assert.deepEqual(readReconstruction(storage), { sharpness: 42, tracking: false })
    assert.equal(readSuperResolution(storage, 75), 'quality')
  }
  for (const bad of [null, '', 'constructor', 'LINEAR', ['linear'], 'NEURAL', ['neural']]) {
    assert(!saveReconstructionProfile(storage, bad))
    assert.equal(readReconstructionProfile(storage), 'neural')
  }
  for (const percent of [75, 100]) {
    assert(saveResolution(storage, percent))
    assert(saveReconstruction(storage, 58, true))
    assert.equal(readSuperResolution(storage, percent), percent === 100 ? 'native' : 'custom')
    assert.equal(readReconstructionProfile(storage), 'neural')
  }
  items.set('anua.reconstructionProfile', 'bad')
  assert.equal(readReconstructionProfile(storage), 'advanced')
  assert.deepEqual(readReconstruction(storage), { sharpness: 58, tracking: true })
})

test('Automatic bypasses intermediate work under heavy load and targets 30 FPS on phones and 60 FPS on PC', () => {
  for (const handheld of [true, false]) {
    const s = autoResolution()
    const budget = 1000 / (handheld ? 30 : 60)
    let percent = startPercent('automatic', 'auto', handheld)
    assert.equal(percent, handheld ? 75 : 85)
    assert.equal(startPercent('custom', 'auto', handheld), 100)
    assert.equal(startPercent('aa', 100, handheld), 100)
    s.reset(null, true, budget, true)
    const visited = [percent]
    const run = (seconds, cost, gpu = cost) => {
      const timer = { sample: () => ({ totalMs: gpu * budget }) }
      for (let t = 0; t < seconds * 1000; t += budget * cost) {
        const next = s.sample(budget * cost, percent)
        if (next !== percent) visited.push(next)
        percent = next
        s.profile(timer, t / 1000)
      }
    }
    run(3, 1.6, 0.3) // A slow browser frame alone is not GPU pressure.
    assert.equal(visited.length, 1)
    run(2.1, 1.7)
    assert.equal(percent, handheld ? 67 : 75)
    run(2.1, 1.4)
    if (!handheld) run(2.1, 1.3)
    assert.equal(percent, 50)
    run(4, 1)
    assert.equal(percent, 50)
    run(20, 1, 0.35)
    assert.deepEqual(visited, handheld ? [75, 67, 50, 67, 75, 85] : [85, 75, 67, 50, 67, 75, 85])
    assert.equal(s.effects, undefined)
    s.reset(null, true, budget)
    assert.equal(s.sample(16, 100), 100)
  }
})

test('Automatic recovers on a capped display without GPU timings and backs off after a reduction', () => {
  const scale = autoResolution()
  scale.reset(null, true, 1000 / 60, true)
  let percent = 75
  const run = (frames, fps) => {
    for (let i = 0; i < frames; i++) percent = scale.sample(1000 / fps, percent)
  }
  run(600, 60)
  assert.equal(percent, 75)
  run(60, 60)
  assert.equal(percent, 85)
  run(80, 38)
  assert.equal(percent, 75)
  run(1100, 60)
  assert.equal(percent, 75)
  run(600, 60)
  assert.equal(percent, 85)
})

test('Automatic absorbs a modest miss at 60% and keeps output pixels on both devices', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    for (const timed of [true, false]) {
      const scale = autoResolution()
      scale.reset(null, true, budget, true)
      let percent = 67
      function run(seconds, cost) {
        const timer = timed ? { sample: () => ({ totalMs: cost * budget }) } : null
        for (let t = 0; t < seconds * 1000; t += cost * budget) {
          percent = scale.sample(cost * budget, percent)
          scale.profile(timer, t / 1000)
        }
      }
      run(2, 1.16)
      assert.equal(percent, 60)
      const size = renderSize({ width: 1080, height: 1920 }, 1, { width: 4096, height: 4096 }, percent)
      assert.deepEqual([size.width, size.height, size.outputWidth, size.outputHeight], [648, 1152, 1080, 1920])
      run(5, 1)
      assert.equal(percent, 60)
      run(2, 1.4)
      assert.equal(percent, 50)
      if (timed) {
        run(6, .5)
        assert.equal(percent, 60, 'recover detail when 67% would exceed headroom')
      }
    }
  }
})

test('Automatic restores secondary detail on capped displays even at maximum scene size', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    const scale = autoResolution()
    scale.reset('balanced', true, budget, true)
    const run = (seconds, interval) => {
      for (let t = 0; t < seconds * 1000; t += interval) assert.equal(scale.sample(interval, 85), 85)
    }
    run(2, budget * 1.2)
    assert.equal(scale.effects, 'economy')
    run(16, budget)
    assert.equal(scale.effects, 'economy', 'avoid probing too soon after the cut')
    run(11, budget)
    assert.equal(scale.effects, 'balanced')
    run(20, budget)
    assert.equal(scale.effects, 'balanced', 'respect the device ceiling')
  }
})

test('Automatic projects display-size reconstruction cost once when probing a higher scale', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    function recover(portion) {
      const scale = autoResolution()
      let percent = 50
      const timer = { sample: () => ({ totalMs: budget * .46, values: { reconstruction: budget * portion } }) }
      scale.reset(null, true, budget, true)
      for (let t = 0; t < 6000; t += budget) {
        percent = scale.sample(budget, percent)
        scale.profile(timer, t / 1000)
      }
      return percent
    }
    assert.equal(recover(.12), 67)
    assert.equal(recover(0), 60)
    assert.equal(recover(NaN), 60)
    assert.equal(recover(.5), 60, 'invalid timing exceeding the total')
  }
})

test('Automatic recovers through alternating completed and incomplete GPU windows', () => {
  // Reproduce the real 1.2s cadence windows with sparse async timestamp
  // handles. A missing window used to reset both recovery counters even
  // though every other window had ample GPU headroom.
  for (const budget of [1000 / 30, 1000 / 60]) {
    const scale = autoResolution()
    scale.reset('balanced', true, budget, true)
    const ms = Math.floor(budget), warm = Math.ceil(600 / ms), length = Math.ceil(1200 / ms)
    let percent = 50, frame = 0
    const changes = [percent]
    const timer = { sample: () => {
      const k = Math.max(0, frame - warm)
      if (k % 6) return null
      const ready = Math.floor(k / length) % 2 === 0
      return { totalMs: ready ? budget * .25 : undefined, values: { reconstruction: budget * .12 } }
    } }
    for (frame = 0; frame < Math.ceil(40000 / ms); frame++) {
      const next = scale.sample(ms, percent)
      if (next !== percent) changes.push(next)
      percent = next
      scale.profile(timer, frame * ms / 1000)
    }
    assert.deepEqual(changes, [50, 67, 75, 85])
    assert.equal(scale.effects, 'balanced')
  }
})

test('Automatic does not cut a CPU-limited scene on isolated missing timestamp windows', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    const scale = autoResolution()
    scale.reset('balanced', true, budget, true)
    const ms = Math.ceil(budget * 1.6), warm = Math.ceil(600 / ms), length = Math.ceil(1200 / ms)
    let percent = 75, frame = 0
    const timer = { sample: () => {
      const k = Math.max(0, frame - warm)
      if (k % 6) return null
      return { totalMs: Math.floor(k / length) % 2 === 0 ? budget * .25 : undefined }
    } }
    for (frame = 0; frame < Math.ceil(40000 / ms); frame++) {
      percent = scale.sample(ms, percent)
      assert.equal(percent, 75)
      assert.equal(scale.effects, 'balanced')
      scale.profile(timer, frame * ms / 1000)
    }
  }
})

// The application calls sample before profile on every frame. Warm-up
// completes before the first measurement window. Insert exactly one stamp
// per requested sparse/completed sample, then close the 1.2s window.
function automaticTrace(budget, initial = 75) {
  const scale = autoResolution()
  scale.reset(null, true, budget, true)
  let percent = initial, at = 0
  const step = ms => {
    at += ms
    percent = scale.sample(ms, percent)
  }
  const warm = ms => {
    for (let i = 0; i < Math.ceil(600 / Math.min(ms, 100)); i++) step(ms)
  }
  const window = (ms, records, nextPercent) => {
    if (nextPercent !== undefined) percent = nextPercent
    for (const record of records) scale.profile({ sample: () => record }, at / 1000)
    for (let i = 0; i < Math.max(12, Math.ceil(1200 / ms)); i++) step(ms)
    return percent
  }
  return { scale, warm, window }
}

test('Automatic can borrow one low-GPU window only; late or empty gaps cannot extend it', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    const ms = Math.ceil(budget * 1.6)
    const low = { totalMs: budget * .25 }
    for (const gap of [[], [{ totalMs: undefined }, { totalMs: NaN }], [low, low]]) {
      const trace = automaticTrace(budget)
      trace.warm(ms)
      assert.equal(trace.window(ms, [low, low, low]), 75)
      assert.equal(trace.window(ms, gap), 75)
      assert.equal(trace.window(ms, []), 67, 'A second gap must fall back to cadence')
    }
  }
})

test('Automatic responds to contrary GPU evidence and does not borrow through a foreground or grid cut', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    const ms = Math.ceil(budget * 1.6)
    const low = { totalMs: budget * .25 }, high = { totalMs: budget * 1.5 }
    for (const reason of ['sparse high', 'new expensive median', 'pause', 'stall', 'new grid', 'abrupt load step']) {
      const trace = automaticTrace(budget)
      trace.warm(ms)
      assert.equal(trace.window(ms, [low, low, low]), 75)
      if (reason === 'pause') {
        trace.scale.pause() // foreground, profile switch, or paused inspection
        trace.warm(ms)
        assert.equal(trace.window(ms, []), 67)
      } else if (reason === 'stall') {
        assert.equal(trace.scale.sample(800, 75), 75)
        trace.warm(ms)
        assert.equal(trace.window(ms, []), 67)
      } else if (reason === 'new grid') {
        assert.equal(trace.window(ms, [], 67), 50, 'Prior evidence belongs to its original render size')
      } else if (reason === 'abrupt load step') {
        assert.equal(trace.window(Math.ceil(ms * 1.35), []), 67, 'A sharp change cannot borrow the previous view cost')
      } else {
        const records = reason === 'sparse high' ? [low, high] : [high, high, high]
        assert.equal(trace.window(ms, records), 67, 'Do not delay real GPU pressure')
      }
    }
  }
})

test('Automatic uses the more expensive sparse sample rather than probing from stale headroom', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    const cadence = Math.floor(budget)
    const trace = automaticTrace(budget, 50)
    const low = { totalMs: budget * .2 }
    trace.warm(cadence)
    for (let i = 0; i < 3; i++) assert.equal(trace.window(cadence, [low,low,low]), 50)
    assert.equal(trace.window(cadence, [{ totalMs: budget * .7 }]), 50)
    // The expensive sparse estimate stopped the fourth on-time window
    // from using earlier headroom to raise the scene quality.
    for (let i = 0; i < 3; i++) assert.equal(trace.window(cadence, [low,low,low]), 50)
    assert.equal(trace.window(cadence, [low,low,low]), 67)
  }
})

test('Automatic preserves measured recovery progress without raising from a borrowed window', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    const cadence = Math.floor(budget), low = { totalMs: budget * .2 }
    const trace = automaticTrace(budget, 50)
    trace.warm(cadence)
    for (let i = 0; i < 3; i++) {
      assert.equal(trace.window(cadence, [low, low, low]), 50)
      assert.equal(trace.window(cadence, []), 50, 'A gap cannot authorize a higher scale')
    }
    assert.equal(trace.window(cadence, [low, low, low]), 67)
    // Complete timestamp loss is still supported; the ordinary capped
    // cadence recovery takes over rather than waiting forever for a query.
    const absent = automaticTrace(budget, 50)
    absent.warm(cadence)
    assert.equal(absent.window(cadence, [low, low, low]), 50)
    for (let i = 0; i < 8; i++) assert.equal(absent.window(cadence, []), 50)
    assert.equal(absent.window(cadence, []), 60)
  }
})

test('Automatic ignores a delayed low readback from before a resolution reduction', () => {
  for (const budget of [1000 / 30, 1000 / 60]) {
    const slow = Math.ceil(budget * 1.7), faster = Math.ceil(budget * 1.3)
    const high = { totalMs: budget * 1.65 }
    let done = false
    const stale = { get totalMs() { return done ? budget * .1 : undefined } }
    const trace = automaticTrace(budget)
    trace.warm(slow)
    assert.equal(trace.window(slow, [high, high, high, stale]), 67)
    // The old map completes while the new targets warm up. The lower
    // resolution actually helped; a still-slow new window may cut again.
    done = true
    trace.warm(faster)
    assert.equal(trace.window(faster, []), 50)
  }
})
