import { land } from './coast.js'
import { trailStart } from './mountain.js'
import { beachStart, beachStep } from './route.js'
import { sendWave } from './sets.js'
import { walkTotals, summarize } from './telemetry.js'

// One clock per stop. The two settling seconds include the scene cut,
// camera reset, water warm-up and any uploads for the new part of the island.
export const stops = [
  ['Beach', beachStart],
  ['Brush', [-0.7, 20.66, 0, -0.3]],
  ['Jungle sprint', trailStart(714)],
  ['Fast turns', [5.82, 1.75, 1.25, -0.23]],
  ['Dive', [-2.27, -17.5, 0, -0.17]],
  ['Climb', [17.6045945, -0.1478432, (11 * Math.PI) / 6, -0.23]],
  ['Summit', trailStart(-1)],
  ['Sunset', [-5.83, 2.27, -0.888, -0.292], 18.25],
  ['Big wave', [-2.68, 0.85, -0.53, -0.35]],
]
// Use established camera positions around the western cove, including the
// exact reference twice to expose within-run drift at identical settings.
export const waterStops = [
  ['Cove first', [-5.83, 2.27, -0.888, -0.292]],
  ['Clear shallows', [-2.3, -6, -0.25, -1.02]],
  ['Foam lip', [-2.68, 0.85, -0.53, -0.35]],
  ['Rock runoff', [-11.83, -1.56, -1.093, -0.745]],
  ['East pools', [11.58, -0.52, 0.16, -0.82]],
  ['Dive', [-2.27, -17.5, 0, -0.17]],
  ['Cove last', [-5.83, 2.27, -0.888, -0.292]],
]
export const stopsFor = mode => mode === 'water-detail' ? waterStops : stops
export const stopSeconds = 10
export const settle = 2
export function islandRun(mode) {
  const laps = mode === 'endurance' ? 10 : 1
  return {
    mode,
    laps,
    length: laps * stopsFor(mode).length * stopSeconds,
    counters: {},
    segments: [],
    intervals: [],
    sections: {},
    trace: laps === 1 ? [] : undefined,
  }
}

export function islandStep(player, index, phase, elapsed, mode) {
  const route = stopsFor(mode)
  const [name, [x, z, yaw, pitch]] = route[index % route.length]
  const time = 1 + phase
  if (!phase) Object.assign(player, { x, z, yaw, pitch, heading: yaw, y: land(x, z) + 1.62 })
  const t = phase - settle
  const dt = Math.min(phase, elapsed, 0.18)
  if (name === 'Beach') beachStep(player, t, dt, time)
  else {
    const input = { forward: 0, side: 0 }
    if (t + 1e-8 >= 0) {
      const crossed = (at) => t + 1e-8 >= at && t - elapsed + 1e-8 < at
      switch (name) {
        case 'Brush':
          input.side = Math.cos(t * 1.8) * 0.72
          break
        case 'Jungle sprint':
          input.forward = 1
          input.fast = true
          player.yaw = yaw + 0.24 * Math.sin(t * 1.8)
          if (crossed(2) || crossed(5)) player.jump(time)
          break
        case 'Fast turns':
          player.yaw = yaw + Math.PI * Math.sin(2.1 * t)
          input.side = 0.5 * Math.cos(t * 2)
          break
        case 'Dive':
          if (crossed(0.5) || crossed(5)) player.jump(time)
          input.forward = 0.8
          player.pitch = t < 4 ? -0.47 : 0.13
          break
        case 'Climb':
          if (crossed(0.4)) player.jump(time)
          if (t > 4.5) player.yaw = yaw + 0.9 * (t - 4.5)
          break
        case 'Big wave':
          if (crossed(0)) sendWave(1 + settle)
          break
        default:
          if (mode !== 'water-detail') player.yaw = yaw + 0.75 * Math.sin(t * 0.7)
      }
    }
    player.move(input, dt, time)
  }
  return time
}

// Fold each window at the next scene cut. Endurance keeps all intervals
// and the worst frame per stop without retaining 15 minutes of draw objects.
export function finishStop(run, heap, counters = {}) {
  const { island, frames, workload, repeat } = run
  const start = workload.findIndex((s) => !s.warmup)
  if (start < 0 || workload.length !== frames.length) return false
  const times = frames.slice(start),
    samples = workload.slice(start)
  // mapAsync may still fill the timer object after the cut. Detach incomplete
  // samples so the saved trace, worst frame and run totals use the same cutoff.
  for (const sample of samples) {
    if (sample.gpu && !Number.isFinite(sample.gpu.exposure)) {
      sample.gpu = undefined
      sample.gpuPacing = undefined
    }
  }
  const route = stopsFor(island.mode)
  const name = route[repeat % route.length][0]
  const stats = walkTotals(times, samples)
  const worst = times.indexOf(stats.longestMs)
  const cpu = {}
  for (const key of ['movementMs', 'actorMs', 'cullMs', 'dispatchMs', 'ageMs']) {
    cpu[key] = summarize(samples.map((s) => s[key]).filter(Number.isFinite))
  }
  for (const key of ['fixed', 'moving', 'caustic']) counters[key] = samples.filter((s) => s[key]).length
  for (const [key, value] of Object.entries(counters))
    island.counters[key] = (island.counters[key] ?? 0) + value
  const jumps = times.slice(1).map((ms, i) => Math.abs(ms - times[i]))
  const segment = {
    name,
    lap: Math.floor(repeat / route.length) + 1,
    offset: island.intervals.length,
    heapMiB: heap ? +(heap / 1048576).toFixed(1) : undefined,
    stats,
    counters,
    cpu,
    worst: samples[worst],
    jumpP95Ms: summarize(jumps)?.p95,
    sparse: times.length < 20 || times.length * stats.mean < 7200,
    swimming: samples.some((s) => s.swimming),
    climbing: samples.some((s) => s.climbing),
    diving: samples.some((s) => s.diving),
    depth: summarize(samples.map(s => s.depth).filter(Number.isFinite)),
    submergedFrames: samples.filter(s => s.diving).length,
  }
  island.segments.push(segment)
  island.sections[name] = stats
  for (const ms of times) island.intervals.push(ms)
  if (island.trace) for (const item of samples) island.trace.push(item)
  frames.length = workload.length = 0
  return true
}

// Compare only like-for-like route, resolution, effect targets and GPU.
// Persist a compact summary locally. The invitation path never enters here.
export function compareIsland(run, storage) {
  const { island } = run
  // Preserve the reference run when an explicitly selected reconstruction diagnostic is active.
  const features = ['adaptiveWater', 'gpuFoliage', 'clusterLod'].filter(k => run.renderPath?.[k])
  const key = ['anua.island', island.mode, run.upscale, ...features].filter(Boolean).join('.')
  const setup = JSON.stringify([
    run.route,
    run.driver,
    run.resolution,
    run.outputResolution,
    run.samples,
    run.reflections,
    run.effectScale,
    run.effectSizes,
    run.gi,
    run.shoreImplementation,
    run.waterLayers,
    run.renderPath,
    run.seaProfile,
    island.schedule,
    island.temporal,
  ])
  const lap = (id) => {
    const values = island.segments.filter((s) => s.lap === id)
    return summarize(
      run.frameIntervalsMs.slice(values[0].offset, values.at(-1).offset + values.at(-1).stats.frames),
    ).p95
  }
  const first = lap(1),
    last = lap(island.laps)
  const lines = [
    'P95 by lap ' + first.toFixed(1) + (island.laps > 1 ? ' → ' + last.toFixed(1) : '') + ' ms',
  ]
  if (island.mode === 'water-detail') {
    const a = run.sections['Cove first'], b = run.sections['Cove last']
    if (a && b) {
      const trend = (x, y) => Number.isFinite(x) && Number.isFinite(y)
        ? x.toFixed(1) + ' → ' + y.toFixed(1) + ' ms' : 'unavailable'
      lines.push('Same cove, start → end · frame ' + trend(a.mean, b.mean) +
        ' · GPU ' + trend(a.sampledGpuMs?.mean, b.sampledGpuMs?.mean) +
        ' · shore CPU ' + trend(a.shoreMainMs, b.shoreMainMs))
      lines.push('Drift is not a temperature measurement.')
    }
  }
  const slow = island.segments.reduce((a, b) => (a.stats.longestMs > b.stats.longestMs ? a : b))
  lines.push('Longest ' + slow.stats.longestMs.toFixed(1) + ' ms in ' + slow.name)
  const heaps = island.segments.map((s) => s.heapMiB).filter(Number.isFinite)
  if (heaps.length)
    lines.push(
      'JS heap samples ' +
        heaps[0] +
        ' → ' +
        heaps.at(-1) +
        ' MiB · peak ' +
        Math.max(...heaps) +
        ' MiB',
    )
  const missing = []
  if (!island.segments.some((s) => s.diving)) missing.push('dive')
  if (island.mode !== 'water-detail' && !island.segments.some((s) => s.climbing)) missing.push('climb')
  if (missing.length) lines.push('Missing action · ' + missing.join(', '))
  if (island.segments.some((s) => s.sparse) || missing.length) {
    lines.push('Sparse sample. Repeat before comparing.')
    return lines
  }
  try {
    const prior = JSON.parse(storage?.getItem(key) || 'null')
    if (prior?.setup === setup && Number.isFinite(prior.p95) && prior.p95 > 0) {
      const change = (run.p95 / prior.p95 - 1) * 100
      lines.push('P95 ' + (change > 0 ? '+' : '') + change.toFixed(1) + '% vs previous ' + prior.version)
    }
    storage?.setItem(key, JSON.stringify({ setup, p95: run.p95, version: run.version }))
  } catch {
    /* Private browsing may disable storage. */
  }
  return lines
}

export function plotFrames(canvas, frames, budget) {
  const ctx = canvas.getContext('2d')
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  const scale = height / (budget * 3)
  for (let x = 0; x < width; x++) {
    let ms = 0
    for (let i = Math.floor((x * frames.length) / width); i < ((x + 1) * frames.length) / width; i++)
      ms = Math.max(ms, frames[i])
    ctx.fillStyle = ms > budget ? '#ffaf78' : '#8af5cc'
    ctx.fillRect(x, height, 1, -Math.ceil(ms * scale))
  }
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, height - budget * scale, width, 1)
}
