// Shared by the private test page and its local collector. Neither side
// needs a URL, browser profile, user agent, machine name or raw frame trace.
import { privateReport } from '../../src/walk-report.js'

export const width = 1280,
  height = 720
export function isArc(driver) {
  return (
    typeof driver === 'string' &&
    driver.length <= 300 &&
    /\bIntel\b/i.test(driver) &&
    /\bArc\b/i.test(driver) &&
    !/NVIDIA|GeForce|SwiftShader|llvmpipe|Microsoft Basic|WARP|software|\p{Cc}/iu.test(driver)
  )
}

export function measure(run) {
  if (!isArc(run.driver)) throw Error('An Intel Arc WebGL renderer is required.')
  if (run.gi !== 'Off' || run.view !== 'First person' || run.scale !== 1)
    throw Error('Expected the standard first-person walk at 100% with GI off.')
  const report = privateReport(run)
  const [w, h] = report.resolution.split(' × ').map(Number)
  if (Math.abs(w - width) > 2 || Math.abs(h - height) > 2)
    throw Error('The browser changed the render size.')
  if (
    report.seconds > 44 ||
    report.fps <= 0 ||
    report.mean <= 0 ||
    report.p95 <= 0 ||
    Math.abs(report.frames / report.seconds - report.fps) > 0.1 ||
    Math.abs(report.mean * report.fps - 1000) > 1 ||
    Object.keys(report.sections).length !== 5
  )
    throw Error('Incomplete walk. Keep the tab visible and retry.')
  return { ...report, gi: run.gi, scale: run.scale }
}

export function pair(runs) {
  if (!Array.isArray(runs) || runs.length !== 2) throw Error('Two coast walks are required.')
  const [first, second] = runs.map(measure)
  for (const key of [
    'driver',
    'resolution',
    'view',
    'scale',
    'gi',
    'shoreImplementation',
    'gpuTimerAvailable',
  ]) {
    if (first[key] !== second[key])
      throw Error('Settings changed between walks. Repeat at matching settings.')
  }
  const delta = {}
  for (const key of ['mean', 'p95', 'fps'])
    delta[key] = +(100 * (second[key] / first[key] - 1)).toFixed(2)
  return { runs: [first, second], delta }
}
