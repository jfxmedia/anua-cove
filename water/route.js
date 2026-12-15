import { smooth } from '../src/coast.js'
import { summarize } from '../src/telemetry.js'

export const springView = [7.85, 14.18, 0.52, -0.45, 12.1, 22]
export const duration = 12
// Wall time determines the exact camera pose on both passes. The one
// second lead-in lets exposure and the water fields settle before timing.
export function shot(seconds) {
  const t = 12.1 + seconds
  if (seconds < 4) {
    const u = smooth(0, 4, seconds)
    return {
      name: 'Spring',
      t,
      x: 7.85 - 0.42 * u,
      y: 1.36 - 0.19 * u,
      z: 14.18 - 0.62 * u,
      yaw: 0.52 - 0.17 * u,
      pitch: -0.45 - 0.07 * u,
    }
  }
  if (seconds < 8) {
    const u = smooth(4, 8, seconds)
    return {
      name: 'Breakers',
      t,
      x: -2.68 + 0.45 * u,
      y: 1.43 - 1.04 * u,
      z: 0.85 - 3.7 * u,
      yaw: -0.53 + 0.63 * u,
      pitch: -0.35 + 0.19 * u,
    }
  }
  const u = smooth(8, 12, seconds)
  return {
    name: 'Dive',
    t,
    x: -2.27 + 0.6 * u,
    y: 0.25 - 1.29 * smooth(8, 9.7, seconds),
    z: -15.65 - 1.7 * u,
    yaw: 2.73 + 0.54 * u,
    pitch: -0.28 + 0.48 * u,
  }
}

export function measurement(samples) {
  const stats = summarize(samples)
  return stats && { ...stats, stalls: samples.filter((v) => v > 50).length }
}
