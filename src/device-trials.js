// One tab, one build and one fixed sea seed. Settings are read back from the
// completed route. A requested flag alone is never evidence of a measured path.
const stack = 'adaptiveWater=1&gpuFoliage=1&clusterLod=1'
const control = 'msaa=1&upscale=control'
const reconstruct = 'msaa=1&upscale=reconstruct'
export const modes = ['walk', 'motion', 'cove']
export const profiles = [
  ['reference', 'Reference', ''],
  ['scalar', 'Scalar foam transfer', 'foamTransfer=scalar'],
  ['water', 'Adaptive water', 'adaptiveWater=1'],
  ['foliage', 'GPU foliage', 'gpuFoliage=1'],
  ['terrain', 'Terrain clusters', 'clusterLod=1'],
  ['native-stack', 'Native stack', stack],
  ['scaled', '75% · 4× MSAA', '', 75],
  ['control', '75% · 1× control', control, 75],
  ['reconstruction', 'Reconstruction', reconstruct, 75],
  ['stack-control', 'Stack · 1× control', stack + '&' + control, 75],
  ['combined', 'All experiments', stack + '&' + reconstruct, 75],
].map(([id, name, query, percent = 100]) => ({ id, name, query, percent }))

export function trialPlan(quick) {
  // Run the same order twice. Even the final profile has over 10 minutes
  // of actual foreground play before its repeat. Only the start can be cold.
  return (quick ? [1] : [1, 2]).flatMap((pass) =>
    profiles.flatMap((profile) =>
      (quick ? ['walk'] : modes).map((mode) => ({ profile, mode, pass })),
    ),
  )
}

export function trialQuery(index, step) {
  const params = new URLSearchParams('verify&trials=1&stats=0&step=' + index)
  for (const [k, v] of new URLSearchParams(step.profile.query)) params.set(k, v)
  return '?' + params
}

// Reject mixed versions, different output sizes, disabled effects, substituted
// shaders, and fallbacks. Keep the reference in the same device profile.
export function measureTrial(report, step, run, foamTransfer) {
  const { profile, pass, mode } = step
  const q = new URLSearchParams(profile.query)
  const path = run.renderPath
  if (
    run.driver !== report.driver ||
    run.route !== report.route ||
    run.version !== report.version ||
    run.browser !== report.browser ||
    run.outputResolution !== report.outputResolution
  )
    throw Error('Device, display or version changed')
  if (
    run.effectScale !== report.effectScale ||
    run.reflections !== report.reflections ||
    run.gi !== 'Off' ||
    run.view !== 'First person' ||
    !run.waterLayers.surface ||
    !run.waterLayers.particleEffects ||
    run.waterLayers.mesh ||
    run.waterLayers.particles
  )
    throw Error('Graphics settings changed')
  const actual = run.cove ? (run.cove.motion ? 'motion' : 'cove') : 'walk'
  if (
    mode !== actual ||
    run.island ||
    !run.totals ||
    !run.frames ||
    !(run.mean > 0 && run.p95 > 0) ||
    (mode === 'walk' && !run.sections.wade)
  )
    throw Error('Incomplete route')
  if (
    run.shoreImplementation !== 'WebAssembly' ||
    foamTransfer !== (q.get('foamTransfer') ?? 'simd')
  )
    return 'Foam control unavailable'
  if (
    run.renderPercent !== profile.percent ||
    run.samples !== (q.has('msaa') ? 0 : 4) ||
    (run.upscale ?? null) !== q.get('upscale')
  )
    return 'Sampling mode unavailable'
  for (const flag of ['adaptiveWater', 'gpuFoliage', 'clusterLod'])
    if (!!path[flag] !== q.has(flag)) return flag + ' unavailable'
  if (
    path.gpuFoliage &&
    mode === 'walk' &&
    !Object.values(run.sections).some((s) => s.meanGpuFoliageDraws > 0)
  )
    return 'No indirect foliage draws'
  // Session storage has a finite quota. Keep discrete section timings,
  // including the wade and each beach repeat, without raw per-frame traces.
  const row = {
    pass,
    profile: profile.id,
    mode,
    elapsed: report.elapsed,
    foamTransfer,
    upscale: run.upscale ?? null,
  }
  for (const key of [
    'resolution',
    'outputResolution',
    'renderPercent',
    'samples',
    'effectScale',
    'effectSizes',
    'reflections',
    'gi',
    'renderPath',
    'waterLayers',
    'shoreImplementation',
    'frames',
    'fps',
    'mean',
    'p95',
    'seconds',
    'totals',
    'sections',
    'gpuTimerAvailable',
    'wetSteps',
    'movingShadowFrames',
    'waterContacts',
    'sprayReturns',
    'rippleImpacts',
    'waveletSteps',
    'reconstructionBytes',
  ])
    row[key] = run[key]
  return row
}

// Bound the tab checkpoint even on devices that supply full per-basin GPU
// diagnostics. Keep counts and pass samples, never every individual frame.
function compactStats(stats) {
  return Object.fromEntries(
    Object.entries(stats).filter(
      ([key, value]) =>
        Number.isFinite(value) ||
        ['gpuMs', 'sampledGpuMs', 'compactionMs', 'cadence'].includes(key),
    ),
  )
}

export function checkpoint(report, step, run, foamTransfer) {
  const value = measureTrial(report, step, run, foamTransfer)
  if (typeof value === 'string') {
    report.skipped.push({
      profile: step.profile.id,
      pass: step.pass,
      mode: step.mode,
      reason: value,
    })
  } else {
    value.totals = compactStats(value.totals)
    value.sections = Object.fromEntries(
      Object.entries(value.sections).map(([k, v]) => [k, compactStats(v)]),
    )
    report.rows.push(value)
  }
  report.elapsed += step.mode === 'walk' ? 40 : 36
}

// Navigation rebuilds the real device pipelines, so control and candidate
// never share shader state. Consume the checkpoint once to prevent replays
// on accidental reload, duplicate clicks or restoration from browser history.
export function takeProgress(storage, key, search) {
  const raw = storage.getItem(key)
  storage.removeItem(key)
  if (!raw) throw Error('No active comparison')
  const report = JSON.parse(raw)
  const index = report.rows.length + report.skipped.length
  const step = trialPlan(report.quick)[index]
  if (!step || trialQuery(index, step) !== search) throw Error('Test order changed')
  return report
}

export function checkDevice(report, current) {
  for (const field of [
    'driver',
    'version',
    'route',
    'browser',
    'outputResolution',
    'effectScale',
    'reflections',
  ])
    if (report[field] !== current[field]) throw Error('Device, display or version changed')
}
