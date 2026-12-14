// Both ends construct a fresh allowlisted report. Never send or persist
// the full local download, raw frame trace, URL, browser ID or ticket.
export const reportPath = '/api/coast-walk'
export const siteOrigin = 'https://anua-cove.jesf777.workers.dev'
const summary = ['frames', 'fps', 'mean', 'p95']
const section = [
  ...summary,
  'meanDraws',
  'meanTriangles',
  'shoreCpuMs',
  'shoreCpuP95Ms',
  'fullShoreFrames',
  'otherShoreMs',
  'fullShoreMs',
  'mirrorFrames',
  'over25ms',
  'over50ms',
  'callbackMs',
  'callbackP95Ms',
  'effectsMs',
  'effectsP95Ms',
]
function fields(input, names) {
  const out = {}
  for (const key of names) {
    const n = input[key]
    if (n === undefined && (key === 'otherShoreMs' || key === 'fullShoreMs')) continue
    if (!Number.isFinite(n) || n < 0 || n > 1e9) throw Error('Invalid measurement')
    out[key] = Math.round(n * 1000) / 1000
  }
  return out
}

export function privateReport(run) {
  if (
    typeof run.driver !== 'string' ||
    run.driver.length > 300 ||
    /[\x00-\x1f]/.test(run.driver) ||
    typeof run.resolution !== 'string' ||
    !/^\d{1,5} × \d{1,5}$/.test(run.resolution) ||
    !['First person', 'Third person'].includes(run.view) ||
    !['JavaScript', 'WebAssembly'].includes(run.shoreImplementation) ||
    typeof run.gpuTimerAvailable !== 'boolean'
  )
    throw Error('Invalid device report')
  const sections = {}
  let total = 0
  for (const key of ['trail', 'beach', 'aroundRock', 'wade', 'lookBack']) {
    const value = run.sections[key]
    if (!value) continue
    const gpuMs = {}
    for (const pass of ['shadows', 'caustics', 'mirror', 'scenery', 'lighting', 'sea', 'exposure']) {
      if (value.gpuMs[pass]) gpuMs[pass] = fields(value.gpuMs[pass], ['samples', 'mean', 'p95'])
    }
    sections[key] = { ...fields(value, section), gpuMs }
    total += sections[key].frames
  }
  const stats = fields(run, [...summary, 'seconds'])
  if (total !== stats.frames || !total || stats.seconds < 40 || stats.seconds > 180)
    throw Error('Incomplete walk')
  return {
    ...stats,
    driver: run.driver,
    resolution: run.resolution,
    view: run.view,
    shoreImplementation: run.shoreImplementation,
    gpuTimerAvailable: run.gpuTimerAvailable,
    sections,
  }
}
