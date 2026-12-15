import { smooth } from '../src/coast.js'
import { dt } from './model.js'

export const views = [
  ['Creek mouth', 0.14, 1.38, 4.12, 0, 0.21, -0.45],
  ['Upstream', 0.04, 1.32, -2.12, 0, 0.28, 1.6],
  ['Overhead', 0.31, 4.95, 1.44, -0.2, 0.02, 0.27],
  ['Underwater', 0.41, -0.305, -1.85, -0.1, 0.24, 0.48],
]
// Keys contain simulation seconds, eye xyz, then target xyz. The route
// crosses the free surface twice and uses the very same storm as free play.
const keys = [
  [0, -0.16, 1.66, 6.16, 0.06, 0.32, 1.05],
  [3.3, 0.14, 1.4, 4.12, 0, 0.18, 0.15],
  [5, 0.31, 2.08, 3.54, -0.08, 0.17, 0.58],
  [7, 0.31, 4.95, 1.44, -0.2, 0.02, 0.27],
  [9.5, 0.33, 1.45, -2.26, -0.26, 0.19, 0.93],
  [11.5, 0.36, 0.36, -1.92, -0.09, 0.16, 0.48],
  [13, 0.41, -0.27, -1.85, -0.18, 0.12, 0.48],
  [15, 0.06, -0.255, -1.63, -0.28, 0.06, 0.28],
  [17, 0.15, 0.58, -2.1, 0.04, 0.18, 0.27],
  [20, 0.04, 1.32, -2.12, 0, 0.28, 1.6],
]
export const routeTicks = Math.round(keys.at(-1)[0] / dt)
export function routePose(time) {
  const end = keys.findIndex((p) => p[0] >= time)
  if (end <= 0) return keys[end === 0 ? 0 : keys.length - 1].slice(1)
  if (keys[end][0] === time) return keys[end].slice(1)
  const a = keys[end - 1],
    b = keys[end],
    mix = smooth(a[0], b[0], time)
  return b.slice(1).map((v, i) => a[i + 1] + (v - a[i + 1]) * mix)
}
export function summary(frames) {
  if (!frames.length) return 'Collecting frames…'
  const sorted = [...frames].sort((a, b) => a - b)
  const mean = frames.reduce((s, t) => s + t) / frames.length
  const tail = sorted[Math.ceil(0.95 * frames.length) - 1]
  return (
    (1000 / mean).toFixed(1) +
    ' fps · ' +
    mean.toFixed(1) +
    ' ms mean · ' +
    tail.toFixed(1) +
    ' ms P95 · ' +
    frames.filter((t) => t > 50).length +
    ' over 50 ms'
  )
}
