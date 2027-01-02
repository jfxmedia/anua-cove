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

const gpuPasses = ['ripples', 'shadows', 'caustics', 'mirror', 'scenery', 'lighting', 'sea', 'exposure']
const budget30 = 1000 / 30, budget60 = 1000 / 60
const passSum = (gpu) => gpuPasses.reduce((ms, key) => ms + (gpu[key] ?? 0), 0)

// Count the draw work submitted to each pass on every benchmark frame,
// independently of sparse GPU timestamps. No allocation in ordinary play.
export function passWorkCounter(stats) {
  const values = {}
  let pass, calls = stats.calls, triangles = stats.triangles
  return {
    values,
    mark(next) {
      if (pass) values[pass] = [stats.calls - calls, stats.triangles - triangles]
      calls = stats.calls
      triangles = stats.triangles
      pass = next
    },
  }
}

function averagePassWork(samples) {
  if (!samples.every(s => s.passWork)) return undefined
  return Object.fromEntries(gpuPasses.map(pass => {
    let draws = 0, triangles = 0
    for (const s of samples) {
      const [d, t] = s.passWork[pass] ?? [0, 0]
      draws += d
      triangles += t
    }
    return [pass, { draws: draws / samples.length, triangles: triangles / samples.length }]
  }))
}


// Both details alias timestamp pairs already included in sea. Compare only
// complete instrumented samples; a skipped breaker is zero on those rows.
// The raster category includes all composite draws, not just ocean shading.
export function seaBreakdown(gpu) {
  const rows = []
  let breakerActive = 0, rejected = 0
  for (const p of gpu) {
    if (!Number.isFinite(p.exposure) || !Object.hasOwn(p, 'seaRaster')) continue
    const { sea, seaRaster, seaBreaker = 0 } = p
    const rest = sea - seaRaster - seaBreaker
    if (![sea, seaRaster, seaBreaker].every(n => Number.isFinite(n) && n >= 0) || rest < -1e-8) {
      rejected++
      continue
    }
    rows.push([sea, seaRaster, seaBreaker, Math.max(0, rest)])
    if (Object.hasOwn(p, 'seaBreaker')) breakerActive++
  }
  if (!rows.length) return rejected ? { samples: 0, breakerActive, rejected } : undefined
  const stats = (i) => {
    const { mean, p95 } = summarize(rows.map(row => row[i]))
    return { mean, p95 }
  }
  return {
    samples: rows.length, breakerActive, rejected,
    sea: stats(0), raster: stats(1), breaker: stats(2), other: stats(3),
  }
}

// Correlate each completed frame interval with the preceding frame's workload.
// Callback time includes waits in the driver and can overlap GPU execution.
// Never add it to the timer query values to infer frame time.
function detail(samples, intervals) {
  const callback = summarize(samples.map((s) => s.callbackMs))
  const effects = summarize(samples.map((s) => s.effectsMs))
  const updated = samples.filter((s) => s.shoreUpdated)
  const jobs = samples.filter((s) => s.worker)
  const wait = summarize(jobs.map((s) => s.waitMs))
  const poolJobs = samples.filter(s => s.poolWorker)
  const poolWait = summarize(poolJobs.map(s => s.poolWaitMs))
  const activeShore = s => s.shoreMs - (s.waitMs ?? 0) - (s.poolWaitMs ?? 0)
  const main = summarize(samples.map(activeShore))
  const phases = {}
  if (samples.every((s) => Number.isFinite(s.basinsMs) && Number.isFinite(s.atlasMs))) {
    const measure = (values) => {
      const { mean, p95 } = summarize(values)
      return { mean, p95 }
    }
    phases.basins = measure(samples.map((s) => s.basinsMs))
    phases.atlas = measure(samples.map((s) => s.atlasMs))
    phases.survey = measure(samples.map((s) =>
      Math.max(0, activeShore(s) - s.basinsMs - s.atlasMs),
    ))
  }
  if (samples.every(s => s.basinWork)) {
    phases.byBasin = Object.fromEntries(['window', 'pool', 'sand', 'spring'].map(key => {
      const { mean, p95 } = summarize(samples.map(s => s.basinWork[key]))
      return [key, { mean, p95 }]
    }))
  }
  const spray = summarize(samples.map((s) => s.sprayDrops).filter(Number.isFinite))
  const breakers = summarize(samples.map((s) => s.breakerPatches).filter(Number.isFinite))
  const quiet = samples.filter((s) => !s.shoreUpdated)
  const gpu = samples.map((s) => s.gpu).filter((s) => s && Number.isFinite(s.exposure))
  const gpuMs = {}
  for (const pass of gpuPasses) {
    const times = summarize(gpu.map((p) => p[pass]).filter(Number.isFinite))
    if (times) gpuMs[pass] = { samples: times.frames, mean: times.mean, p95: times.p95 }
  }
  // The exposure pass closes each query batch. Sum passes from the same
  // completed batch so a cached mirror costs zero in the sampled mean.
  const sampled = summarize(gpu.map(passSum))
  // Geometry compaction is already included in the owning passes.
  const compaction = summarize(gpu.map((p) => p.compaction).filter(Number.isFinite))
  const sorted = intervals.slice().sort((a, b) => a - b)
  return {
    compactionMs: compaction && {
      samples: compaction.frames,
      mean: compaction.mean,
      p95: compaction.p95,
    },
    p50: sorted[Math.ceil(0.5 * sorted.length) - 1],
    p99: sorted[Math.ceil(0.99 * sorted.length) - 1],
    longestMs: sorted.at(-1),
    over60fpsBudget: intervals.filter((ms) => ms > 1000 / 60).length,
    over30fpsBudget: intervals.filter((ms) => ms > budget30).length,
    over100ms: intervals.filter((ms) => ms > 100).length,
    over25ms: intervals.filter((ms) => ms > 25).length,
    over50ms: intervals.filter((ms) => ms > 50).length,
    callbackMs: callback.mean,
    callbackP95Ms: callback.p95,
    effectsMs: effects.mean,
    effectsP95Ms: effects.p95,
    sprayDrops: spray && { mean: spray.mean, p95: spray.p95 },
    breakerPatches: breakers && { mean: breakers.mean, p95: breakers.p95 },
    shorePhases: phases,
    deferredFrames: samples.filter((s) => s.commitMs != null).length,
    workerJobs: jobs.length,
    workerFallbacks: jobs.filter((s) => s.worker === 'fallback').length,
    poolJobs: poolJobs.length,
    poolFallbacks: poolJobs.filter(s => s.poolWorker === 'fallback').length,
    poolWaitMs: poolWait?.mean,
    poolWaitP95Ms: poolWait?.p95,
    waitMs: wait?.mean,
    waitP95Ms: wait?.p95,
    shoreMainMs: main.mean,
    shoreMainP95Ms: main.p95,
    fullShoreFrames: updated.length,
    fullShoreMs: summarize(updated.map((s) => s.shoreMs))?.mean,
    otherShoreMs: summarize(quiet.map((s) => s.shoreMs))?.mean,
    mirrorFrames: samples.filter((s) => s.mirror).length,
    gpuMs,
    ...(gpu.length && { gpuPerFrameMs: Object.fromEntries(gpuPasses.map(key =>
      [key, gpu.reduce((ms, p) => ms + (p[key] ?? 0), 0) / gpu.length])) }),
    seaDetailMs: seaBreakdown(gpu),
    passWork: averagePassWork(samples),
    sampledGpuMs: sampled && { samples: sampled.frames, mean: sampled.mean, p95: sampled.p95 },
  }
}

function sectionStats(intervals, samples) {
  const mean = (field) => samples.reduce((total, p) => total + p[field], 0) / samples.length
  const cpu = summarize(samples.map((p) => p.shoreMs))
  return {
    ...summarize(intervals),
    meanDraws: mean('draws'),
    meanTriangles: mean('triangles'),
    ...(samples.some(s => s.gpuFoliageDraws > 0) && {
      meanGpuFoliageDraws: samples.reduce((sum, s) => sum + (s.gpuFoliageDraws ?? 0), 0) / samples.length,
    }),
    ...(samples.some(s => s.gpuRockDraws > 0) && { indirectRocks: true }),
    shoreCpuMs: cpu.mean,
    shoreCpuP95Ms: cpu.p95,
    ...(Number.isFinite(samples[0].callbackMs) ? detail(samples, intervals) : {}),
  }
}

// Pair before filtering. The span can include gaps or overlapping passes,
// and the map callback can arrive several frames after this interval.
function gpuPacing(rows) {
  const groups = {}
  for (const [name, samples] of Object.entries(rows)) {
    if (!samples.length) continue
    const stats = (key) => {
      const { mean, p95 } = summarize(samples.map((s) => s[key]))
      return { mean, p95 }
    }
    groups[name] = {
      samples: samples.length,
      sumMs: stats('sumMs'),
      spanMs: stats('spanMs'),
      deliveryMs: stats('deliveryMs'),
      ...(samples.every((s) => Number.isFinite(s.gapMs) && s.gapMs >= 0 && s.gapMs <= s.spanMs) && { gapMs: stats('gapMs') }),
    }
  }
  return groups
}

// Run once when the walk ends. Group actual intervals, never average section
// percentiles or infer refresh frequency from the sparse GPU timer samples.
export function walkTotals(frames, work) {
  if (!frames.length || frames.length !== work.length) return null
  const groups = { neither: [], shore: [], mirror: [], both: [] }
  const remaining = []
  const paired = { within: [], missed: [] }
  const paired60 = { within: [], missed: [] }
  let within60 = 0, over60 = 0
  let callbackOver = 0
  for (let i = 0; i < frames.length; i++) {
    const { shoreUpdated, mirror, callbackMs, gpu, gpuPacing: timing } = work[i]
    const group = shoreUpdated ? (mirror ? 'both' : 'shore') : mirror ? 'mirror' : 'neither'
    groups[group].push(frames[i])
    if (timing && Number.isFinite(gpu?.exposure)) {
      const { spanMs, deliveryMs } = timing
      const sumMs = passSum(gpu)
      if ([sumMs, spanMs, deliveryMs].every((ms) => Number.isFinite(ms) && ms >= 0)) {
        const bucket = frames[i] > budget30 ? paired.missed : paired.within
        const row = { sumMs, spanMs, deliveryMs, gapMs: timing.gapMs }
        bucket.push(row)
        const bucket60 = frames[i] > budget60 ? paired60.missed : paired60.within
        bucket60.push(row)
      }
    }
    // For misses with a callback inside budget, measure the rest of that
    // same interval. The clock alone cannot identify what delayed the next tick.
    if (frames[i] > budget60 && Number.isFinite(callbackMs) && callbackMs >= 0 && callbackMs <= frames[i]) {
      if (callbackMs > budget60) over60++
      else within60++
      if (frames[i] <= budget30) continue
      if (callbackMs > budget30) callbackOver++
      else remaining.push(frames[i] - callbackMs)
    }
  }
  const cadence = {}
  for (const [name, intervals] of Object.entries(groups)) {
    if (!intervals.length) continue
    cadence[name] = { ...summarize(intervals), over50ms: intervals.filter((ms) => ms > 50).length }
  }
  const stats = sectionStats(frames, work)
  if (paired.within.length || paired.missed.length) {
    stats.gpuPacing = gpuPacing(paired)
    stats.gpuPacing60 = gpuPacing(paired60)
  }
  if (within60 + over60 === stats.over60fpsBudget)
    stats.missed60 = { callbackWithin: within60, callbackOver: over60 }
  if (remaining.length + callbackOver === stats.over30fpsBudget) {
    const gap = summarize(remaining)
    stats.missed30 = {
      callbackWithin: remaining.length, callbackOver,
      remainingMs: gap && { mean: gap.mean, p95: gap.p95 },
    }
  }
  return { ...stats, cadence }
}

export const coveSeconds = 12
export const coveWarmup = 2
export const coveRepeats = 3

// With fewer than 20 intervals the nearest-rank P95 is the maximum.
// Also flag a hitch that swallowed over a tenth of a measurement window.
export function sparseCove(sections) {
  const minimumMs = 0.9 * (coveSeconds - coveWarmup) * 1000
  return Object.values(sections).some((s) => s.frames < 20 || s.frames * s.mean < minimumMs)
}

// The interval ending at a restart belongs to the final frame of the
// previous pass. Drop warm-up by the work that started each interval.
export function coveProfile(intervals, samples) {
  if (intervals.length !== samples.length) return null
  const frames = [],
    work = [],
    sections = {}
  for (let pass = 0; pass < coveRepeats; pass++) {
    const start = frames.length
    for (let i = 0; i < intervals.length; i++) {
      if (samples[i].repeat !== pass || samples[i].warmup) continue
      frames.push(intervals[i])
      work.push(samples[i])
    }
    if (frames.length === start) return null
    sections['pass' + (pass + 1)] = sectionStats(frames.slice(start), work.slice(start))
  }
  const means = Object.values(sections)
    .map((s) => s.mean)
    .sort((a, b) => a - b)
  return {
    frames,
    work,
    sections,
    medianMeanMs: means[1],
    spreadMs: means[2] - means[0],
    seconds: frames.reduce((sum, ms) => sum + ms, 0) / 1000,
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
    result[key] = sectionStats(frames.slice(begin, end), work.slice(begin, end))
    begin = end
  }
  return result
}

export const sectionNames = {
  pass1: 'Beach 1',
  pass2: 'Beach 2',
  pass3: 'Beach 3',
  trail: 'Trail',
  beach: 'Beach',
  aroundRock: 'Boulder',
  wade: 'Shallows',
  lookBack: 'Look back',
}

const fixed = (n, places = 1) => (Number.isFinite(n) ? n.toFixed(places) : '–')
const pair = (mean, p95) => fixed(mean) + '/' + fixed(p95)
const count = (n, frames) => n + ' (' + fixed((n * 100) / frames) + '%)'

// A local, human-readable clipboard report. No browser ID or raw traces.
export function walkSummary(run) {
  const lines = [
    [
      run.version ? 'Anua Cove ' + run.version : 'Anua Cove',
      run.route,
      run.renderer,
      run.resolution,
      run.view,
      run.shoreImplementation,
      'GI ' + (run.gi ?? 'Off'),
      run.reflections && 'Reflections ' + run.reflections,
    ]
      .filter(Boolean)
      .join(' · '),
    run.driver,
  ]
  if (run.renderPath) {
    const p = run.renderPath
    lines.push(`Path · sea ${p.sea} · ${p.textures} textures / ${p.samplers} samplers · ASTC ${p.astc ? 'granted' : 'unavailable'} · resolution ${p.resolutionMode} · temporal ${p.temporal ? 'on' : 'off'}`,
      'Loaded compressed maps · ' + (p.compressedMaps.map(([id, format]) => id + ':' + format).join(', ') || 'none'))
  }
  if (run.waterLayers) {
    const { surface, mesh, particleEffects, particles } = run.waterLayers
    const on = (value) => (value ? 'on' : 'off')
    lines.push(`Water ${on(surface)} · Mesh ${on(mesh)} · Particle sim ${on(particleEffects)} · Markers ${on(particles)}`)
  }
  if (run.renderPercent != null) {
    lines.push(
      [
        run.quality,
        run.lighting,
        'MSAA ' + (run.samples ? run.samples + '×' : 'off'),
        'Render ' + run.renderPercent + '%',
        ...(run.upscale ? ['Upscale ' + run.upscale] : []),
        ...(run.renderPath?.adaptiveWater ? ['Adaptive water'] : []),
        ...(run.renderPath?.clusterLod ? ['Terrain clusters'] : []),
        ...(run.seaProfile ? ['Sea diagnostic ' + run.seaProfile] : []),
        'Output ' + run.outputResolution,
        (run.island ? (run.island.mode === 'water-detail' ? 'Water detail test ' : 'Island test ') : run.cove?.motion ? 'Beach movement ' : run.cove ? 'Beach test ' : 'Walk ') + run.walkNumber,
        fixed(run.foregroundSeconds, 0) + ' s foreground before start',
        fixed(run.seconds) + ' s measured',
      ].join(' · '),
    )
  }
  if (run.effectSizes) {
    const { mirror, lighting, caustics } = run.effectSizes
    lines.push(
      `Effects ${run.effectScale} · mirror ${mirror} · lighting ${lighting} · caustics ${caustics}`,
    )
  }
  if (run.island) {
    const { laps, schedule, summary } = run.island
    lines.push((run.island.mode === 'water-detail' ? 'Water detail · seven 8 s measured views after 2 s settling each' : 'Island') + ' · ' + laps + ' lap(s) · ' + schedule +
      (run.island.temporal ? ' · temporal' : ' · spatial') + ' · final lap table', ...summary)
    lines.push('Section | Frame change P95 | Input and physics | Character and plants | Camera culling | Worker fallbacks')
    for (const s of run.island.segments.filter(s => s.lap === laps)) {
      lines.push([s.name, fixed(s.jumpP95Ms), ...['movementMs', 'actorMs', 'cullMs'].map(k =>
        pair(s.cpu[k]?.mean, s.cpu[k]?.p95)), s.stats.workerFallbacks].join(' | '))
    }
    if (run.island.mode === 'water-detail') {
      lines.push('Water view | Water depth mean/P95 (m) | Diving frames | GPU samples / frames')
      for (const s of run.island.segments) lines.push([
        s.name, pair(s.depth?.mean, s.depth?.p95), s.submergedFrames,
        (s.stats.sampledGpuMs?.samples ?? 0) + '/' + s.stats.frames,
      ].join(' | '))
    }
  }
  if (run.cove) {
    lines.push(
      'Cove at noon · three 10 s windows after 2 s warm-up each',
      'Median pass mean ' +
        fixed(run.cove.medianMeanMs) +
        ' ms · range width ' +
        fixed(run.cove.spreadMs) +
        ' ms',
    )
  }
  if (run.cove?.pacing) {
    const p = run.cove.pacing
    lines.push(
      'Frame change P95 ' + fixed(p.jumpP95Ms) + ' ms · runs above 1.5× pass median ' +
        p.episodes + ' · longest ' + p.longest + ' frames · 400–650 ms gaps ' +
        p.halfSecondGaps + '/' + p.gaps.length,
      'Slow frames / active frames · ' + Object.entries(p.groups)
        .map(([key, g]) => key + ' ' + g.slow + '/' + g.frames).join(' · '),
      'Shore mode ' + run.cove.schedule + (p.age ? ' · dispatch to commit P95 ' + fixed(p.age.p95) + ' ms' : ''),
    )
  }
  if (run.cove && sparseCove(run.sections)) lines.push('Sparse beach sample. Repeat before comparing.')
  const all = run.totals
  lines.push(metricString(run) + ' · P95 ' + fixed(run.p95) + ' ms · ' + run.frames + ' frames')
  if (all) {
    lines.push(
      'Frame ms · median ' +
        fixed(all.p50) +
        ' · P99 ' +
        fixed(all.p99) +
        ' · max ' +
        fixed(all.longestMs),
      [
        'Over budget',
        '60 fps ' + count(all.over60fpsBudget, run.frames),
        '30 fps ' + count(all.over30fpsBudget, run.frames),
        '>25 ms ' + count(all.over25ms, run.frames),
        '>50 ms ' + count(all.over50ms, run.frames),
        '>100 ms ' + count(all.over100ms, run.frames),
      ].join(' · '),
      'Updates · fixed shadows ' +
        run.fixedShadowFrames +
        ' · moving shadows ' +
        run.movingShadowFrames +
        ' · caustics ' +
        run.causticFrames,
    )
  }
  const rows = Object.entries(run.sections).map(([key, s]) => [sectionNames[key] ?? key, s])
  if (all) rows.unshift(['All', all])
  if (rows.some(([, s]) => s.indirectRocks))
    lines.push('Draws include indirect spring rocks. Triangle counts exclude those rocks.')
  if (rows.some(([, s]) => s.meanGpuFoliageDraws > 0))
    lines.push('GPU foliage enabled · Draws include indirect leaves. Triangle counts exclude those leaves.')
  lines.push(
    'Section | FPS | P95 ms | Frames | Mean ms | P99 ms | >30 fps budget | >50 ms | >100 ms | Draws | Triangles',
  )
  const cpu = [],
    gpu = [],
    pacing = [],
    seaDetails = []
  const waterDetail = run.island?.mode === 'water-detail'
  for (const [name, s] of rows) {
    lines.push(
      [
        name,
        fixed(s.fps),
        fixed(s.p95),
        s.frames,
        fixed(s.mean),
        fixed(s.p99),
        s.over30fpsBudget,
        s.over50ms,
        s.over100ms,
        Math.round(s.meanDraws),
        Math.round(s.meanTriangles),
      ].join(' | '),
    )
    const missed = s.missed30
    cpu.push(
      [
        name,
        pair(s.callbackMs, s.callbackP95Ms),
        pair(s.shoreCpuMs, s.shoreCpuP95Ms),
        pair(s.effectsMs, s.effectsP95Ms),
        s.fullShoreFrames,
        s.mirrorFrames,
        ...(run.island ? [
          s.missed60 ? s.missed60.callbackWithin + '/' + s.missed60.callbackOver : '–',
          missed ? missed.callbackWithin + '/' + missed.callbackOver : '–',
          missed?.remainingMs ? pair(missed.remainingMs.mean, missed.remainingMs.p95) : '–',
        ] : []),
      ].join(' | '),
    )
    const timing = waterDetail ? s.gpuPacing : s.gpuPacing60
    if (run.island && timing) {
      for (const [group, p] of Object.entries(timing)) {
        pacing.push([name, group, p.samples, ...[p.sumMs, p.spanMs, p.deliveryMs, p.gapMs]
          .map(q => q ? pair(q.mean, q.p95) : '–')].join(' | '))
      }
    }
    const sea = s.seaDetailMs
    if (sea?.samples) {
      const ms = (q) => fixed(q.mean, 2) + '/' + fixed(q.p95, 2)
      seaDetails.push(name + ' · sea ' + ms(sea.sea) + ' · raster ' + ms(sea.raster) +
        ' · breaker ' + ms(sea.breaker) + ' · other ' + ms(sea.other) +
        ' (' + sea.samples + ' samples, ' + sea.breakerActive + ' with breaker)')
    }
    if (sea?.rejected) seaDetails.push(name + ' · rejected ' + sea.rejected + ' inconsistent sea samples')
    const passes = Object.entries(s.gpuMs ?? {})
    if (!passes.length) continue
    const total = s.sampledGpuMs
    const label = total ? ' · sum ' + pair(total.mean, total.p95) + ' (' + total.samples + ')' : ''
    gpu.push(
      name +
        label +
        ' · ' +
        passes.map(([key, q]) => key + ' ' + fixed(q.mean, 2) + ' (' + q.samples + ')').join(', '),
    )
  }
  lines.push(
    'Elapsed ms mean/P95 | Callback | Shore | Effects | Full shore frames | Mirror frames' +
      (run.island ? ' | 60 FPS misses by callback within/over budget | 30 FPS misses by callback within/over budget | Remaining ms for within-budget callbacks at 30 FPS' : ''),
    ...cpu,
  )
  if (all?.workerJobs != null) {
    lines.push(
      'Shore excluding wait per frame ' +
        pair(all.shoreMainMs, all.shoreMainP95Ms) +
        ' ms · uncovered wait per job ' +
        pair(all.waitMs, all.waitP95Ms) +
        ' ms · jobs ' +
        all.workerJobs +
        ' · fallbacks ' +
        all.workerFallbacks,
    )
  }
  if (all?.poolJobs) {
    lines.push('Parallel pool · jobs ' + all.poolJobs + ' · fallbacks ' + all.poolFallbacks +
      ' · uncovered wait per job ' + pair(all.poolWaitMs, all.poolWaitP95Ms) + ' ms mean/P95')
  }
  if (all?.sprayDrops && all.breakerPatches) {
    const { sprayDrops, breakerPatches } = all
    lines.push(
      'Submitted per frame mean/P95 · spray drops ' + pair(sprayDrops.mean, sprayDrops.p95) +
      ' · 3D breaker patches ' + pair(breakerPatches.mean, breakerPatches.p95),
    )
  }
  if (all?.shorePhases?.basins) {
    const { basins, atlas, survey } = all.shorePhases
    lines.push(
      'Shore CPU ms per frame mean/P95 · basins ' + pair(basins.mean, basins.p95) +
      ' · atlas copy ' + pair(atlas.mean, atlas.p95) +
      ' · survey and dispatch ' + pair(survey.mean, survey.p95) +
      ' · deferred updates ' + all.deferredFrames,
    )
  }
  if (all) {
    lines.push(
      'Shore elapsed ms · full ' + fixed(all.fullShoreMs) + ' · other ' + fixed(all.otherShoreMs),
      'Frame ms by update · mean/P95 (frames, >50 ms)',
      Object.entries(all.cadence)
        .map(([key, s]) => key + ' ' + pair(s.mean, s.p95) + ' (' + s.frames + ', ' + s.over50ms + ')')
        .join(' · '),
    )
  }
  if (all?.shorePhases?.byBasin) {
    lines.push('Basin CPU ms per frame mean/P95 · window / selection, fixed pool, swash sand, spring')
    for (const [name, s] of rows) {
      const b = s.shorePhases?.byBasin
      if (b) lines.push(name + ' · ' + Object.entries(b).map(([k, q]) => k + ' ' + pair(q.mean, q.p95)).join(' · '))
    }
  }
  if (all?.gpuPerFrameMs && all.sampledGpuMs) {
    lines.push('GPU ms per sampled frame · skipped passes counted as zero · ' +
      Object.entries(all.gpuPerFrameMs).map(([k, v]) => k + ' ' + fixed(v, 2)).join(' · ') +
      ' · coverage ' + all.sampledGpuMs.samples + '/' + run.frames)
  }
  if (all?.passWork) {
    lines.push('Submitted per frame mean · pass draws / triangles · skipped passes count as zero',
      Object.entries(all.passWork).map(([key, q]) =>
        key + ' ' + fixed(q.draws) + '/' + Math.round(q.triangles)).join(' · '))
  }
  if (gpu.length) {
    lines.push('GPU ms · sampled sum mean/P95 · pass means when active (samples)', ...gpu)
    if (pacing.length) lines.push(
      'Paired ms mean/P95 · span runs from earliest pass start to latest end. Query delivery includes queued work and browser scheduling.',
      'Gaps count time between timestamped passes. Their cause is unknown.',
      (waterDetail ? 'Water view | 30' : 'Section | 60') +
        ' FPS budget | Samples | Pass sum | GPU span | Query submit to map callback | Gaps',
      ...pacing,
    )
    if (seaDetails.length) lines.push('GPU sea breakdown included above · paired ms mean/P95 · raster = all composite draws', ...seaDetails)
    const compaction = all?.compactionMs
    if (compaction) {
      lines.push(
        'Geometry compaction included above · mean/P95 ms ' +
          fixed(compaction.mean, 2) +
          '/' +
          fixed(compaction.p95, 2) +
          ' (' +
          compaction.samples +
          ')',
      )
    }
    if (all)
      lines.push(
        'GPU pass P95 ms · ' +
          Object.entries(all.gpuMs)
            .map(([key, q]) => key + ' ' + fixed(q.p95, 2))
            .join(', '),
      )
  } else
    lines.push(
      run.gpuTimerAvailable ? 'GPU timer available · no completed samples' : 'No GPU timer samples',
    )
  return lines.join('\n')
}

// Compare adjacent intervals within a single uninterrupted pass. Collapse
// consecutive frames over 1.5 times that pass's median into one episode.
export function beachPacing(frames, work, sections) {
  const jumps = [], gaps = []
  const groups = {}
  let episodes = 0, longest = 0, streak = 0, since = 0
  for (let i = 0; i < frames.length; i++) {
    const ms = frames[i], sample = work[i]
    if (work[i - 1]?.repeat !== sample.repeat) {
      streak = 0
      since = 0
    } else jumps.push(Math.abs(ms - frames[i - 1]))
    const slow = ms > 1.5 * sections['pass' + (sample.repeat + 1)].p50
    if (slow && !streak) {
      if (since) gaps.push(since)
      episodes++
      since = ms
    } else if (since) since += ms
    streak = slow ? streak + 1 : 0
    longest = Math.max(longest, streak)
    for (const name of ['dispatch', 'commit', 'hud', 'fixed', 'mirror', 'other']) {
      const active = name === 'dispatch' ? sample.dispatchMs != null
        : name === 'commit' ? sample.commitMs != null
        : name === 'other' ? !sample.shoreUpdated && sample.dispatchMs == null && !sample.hud && !sample.fixed && !sample.mirror
        : sample[name]
      if (!active) continue
      const g = groups[name] ??= { frames: 0, slow: 0 }
      g.frames++
      if (slow) g.slow++
    }
  }
  return {
    jumpP95Ms: summarize(jumps)?.p95, episodes, longest, groups,
    halfSecondGaps: gaps.filter((ms) => ms >= 400 && ms <= 650).length,
    gaps, age: summarize(work.map((w) => w.ageMs).filter(Number.isFinite)),
  }
}
