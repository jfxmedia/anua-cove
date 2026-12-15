export function summarize(frames) {
  if (!frames.length) return null
  const sorted = frames.slice().sort((a, b) => a - b)
  const mean = frames.reduce((a, b) => a + b, 0) / frames.length
  return {
    frames: frames.length,
    mean,
    p95: sorted[Math.ceil(0.95 * frames.length) - 1],
    fps: 1000 / mean,
  }
}
export function metricString(data) {
  return data ? data.fps.toFixed(1) + ' fps   ·   ' + data.mean.toFixed(1) + ' ms' : 'Measuring…'
}

// The 40-second walk normally starts too late to catch a first-turn hitch.
// Only accumulate live foreground intervals. This sample stays on the device.
export function openingFrames() {
  let elapsed = 0,
    longest = 0,
    slow = 0
  return {
    get complete() {
      return elapsed >= 15000
    },
    add(ms) {
      if (elapsed >= 15000 || !Number.isFinite(ms) || ms <= 0) return
      elapsed += ms
      longest = Math.max(longest, ms)
      if (ms > 50) slow++
    },
    label() {
      const seconds = Math.min(15, Math.floor(elapsed / 1000))
      return (
        'Opening ' + seconds + ' s · longest ' + longest.toFixed(1) + ' ms · ' + slow + ' over 50 ms'
      )
    },
  }
}

// Correlate each completed frame interval with the preceding frame's workload.
// Callback time includes waits in the driver and can overlap GPU execution.
// Never add it to the timer query values to infer frame time.
function detail(samples, intervals) {
  const callback = summarize(samples.map((s) => s.callbackMs))
  const effects = summarize(samples.map((s) => s.effectsMs))
  const updated = samples.filter((s) => s.shoreUpdated)
  const quiet = samples.filter((s) => !s.shoreUpdated)
  const gpu = samples.map((s) => s.gpu).filter((s) => s && Number.isFinite(s.exposure))
  const gpuMs = {}
  for (const pass of [
    'ripples',
    'shadows',
    'caustics',
    'mirror',
    'scenery',
    'lighting',
    'sea',
    'exposure',
  ]) {
    const times = summarize(gpu.map((p) => p[pass]).filter(Number.isFinite))
    if (times) gpuMs[pass] = { samples: times.frames, mean: times.mean, p95: times.p95 }
  }
  return {
    over25ms: intervals.filter((ms) => ms > 25).length,
    over50ms: intervals.filter((ms) => ms > 50).length,
    callbackMs: callback.mean,
    callbackP95Ms: callback.p95,
    effectsMs: effects.mean,
    effectsP95Ms: effects.p95,
    fullShoreFrames: updated.length,
    fullShoreMs: summarize(updated.map((s) => s.shoreMs))?.mean,
    otherShoreMs: summarize(quiet.map((s) => s.shoreMs))?.mean,
    mirrorFrames: samples.filter((s) => s.mirror).length,
    gpuMs,
  }
}

export function walkProfile(frames, work) {
  const slots = [
    ['trail', 6],
    ['beach', 10.45],
    ['aroundRock', 26.05],
    ['wade', 35.75],
    ['lookBack', Infinity],
  ]
  const result = {}
  let begin = 0
  for (const [key, until] of slots) {
    let end = begin
    while (end < frames.length && work[end]?.at < until) end++
    if (end === begin) continue
    const samples = work.slice(begin, end)
    const mean = (field) => samples.reduce((total, p) => total + p[field], 0) / samples.length
    const cpu = summarize(samples.map((p) => p.shoreMs))
    const intervals = frames.slice(begin, end)
    result[key] = {
      ...summarize(intervals),
      meanDraws: mean('draws'),
      meanTriangles: mean('triangles'),
      shoreCpuMs: cpu.mean,
      shoreCpuP95Ms: cpu.p95,
      ...(Number.isFinite(samples[0].callbackMs) ? detail(samples, intervals) : {}),
    }
    begin = end
  }
  return result
}

export const sectionNames = {
  trail: 'Trail',
  beach: 'Beach',
  aroundRock: 'Boulder',
  wade: 'Shallows',
  lookBack: 'Look back',
}

// A small, human-readable clipboard report. No browser ID or raw traces.
export function walkSummary(run) {
  const lines = [
    [
      run.version ? 'Anua Cove ' + run.version : 'Anua Cove',
      run.renderer,
      run.resolution,
      run.view,
      run.shoreImplementation,
      'GI ' + (run.gi ?? 'Off'),
      ...(run.reflections ? ['Reflections ' + run.reflections] : []),
    ].join(' · '),
    run.driver,
    metricString(run) + ' · P95 ' + run.p95.toFixed(1) + ' ms · ' + run.frames + ' frames',
    'Section | FPS | P95 ms | Callback ms | Shore ms | Effects ms | Frames >50 ms | Draws | Triangles',
  ]
  const gpu = []
  for (const [key, s] of Object.entries(run.sections)) {
    lines.push(
      [
        sectionNames[key],
        ...[s.fps, s.p95, s.callbackMs, s.shoreCpuMs, s.effectsMs].map((n) => n.toFixed(1)),
        s.over50ms,
        Math.round(s.meanDraws),
        Math.round(s.meanTriangles),
      ].join(' | '),
    )
    const passes = Object.entries(s.gpuMs)
    if (passes.length)
      gpu.push(
        sectionNames[key] +
          ' · ' +
          passes.map(([name, q]) => name + ' ' + q.mean.toFixed(2) + ' (' + q.samples + ')').join(', '),
      )
  }
  if (gpu.length) lines.push('GPU pass means in ms (samples)', ...gpu)
  else lines.push('No GPU timer samples')
  return lines.join('\n')
}
