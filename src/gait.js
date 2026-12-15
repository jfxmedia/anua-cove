import { clamp, smooth } from './coast.js'

// The existing event clock counts .75 per alternating contact. Only
// advance it by that amount after covering a full, speed-dependent step.
// An easy walk, a brisk walk and a run share phase through speed changes.
export function stepLength(p) {
  const speed = Math.hypot(p.vx, p.vz)
  return 0.48 + 0.38 * smooth(0.12, 2.32, speed) + 0.36 * p.running
}

export function footLead(p) {
  return 0.49 * stepLength(p) - 0.3 * p.running
}

export const footWidth = (p) => 0.084 - 0.028 * p.running

// Recovery from toe release to the next heel strike. Cubic interpolation
// keeps the heel moving through the keys. The two paths are shaped from
// the foot trajectories of CMU 35_01 and 09_01, adapted to this rig.
// Keys are 10% of the swing apart. Fraction of world travel, clearance
// in metres (in addition to the ball pivot), and foot pitch in radians.
const walk = [
  [0, 0, -0.64],
  [0.033, 0.044, -0.77],
  [0.115, 0.071, -0.8],
  [0.226, 0.068, -0.7],
  [0.356, 0.058, -0.5],
  [0.5, 0.039, -0.27],
  [0.655, 0.027, -0.095],
  [0.787, 0.021, 0.044],
  [0.892, 0.026, 0.156],
  [0.965, 0.021, 0.232],
  [1, 0, 0.201],
]
const run = [
  [0, 0, -0.84],
  [0.024, 0.108, -0.97],
  [0.091, 0.197, -0.94],
  [0.195, 0.276, -0.9],
  [0.305, 0.288, -0.83],
  [0.422, 0.22, -0.71],
  [0.556, 0.145, -0.53],
  [0.698, 0.087, -0.31],
  [0.846, 0.059, -0.095],
  [0.96, 0.04, 0.035],
  [1, 0, 0.069],
]

function sample(keys, k, u, column) {
  const a = keys[Math.max(0, k - 1)][column]
  const b = keys[k][column],
    c = keys[k + 1][column]
  const d = keys[Math.min(k + 2, keys.length - 1)][column]
  const first = k === 0 ? 0 : 0.5 * (c - a)
  const last = k === keys.length - 2 ? 0 : 0.5 * (d - b)
  return b + (c - b) * u * u * (3 - 2 * u) + u * (1 - u) * (first * (1 - u) - last * u)
}

export function recovery(t, jog, out) {
  const k = Math.min(9, Math.floor(t * 10)),
    u = 10 * t - k
  for (let i = 0; i < 3; i++) {
    const a = sample(walk, k, u, i)
    out[i] = a + (sample(run, k, u, i) - a) * jog
  }
}
