import { clamp, smooth } from './coast.js'
import { STEP_HEIGHT, supportHeight } from './rock-floor.js'

// Sample along actual travel, including a strafe. The median of three
// adjacent gradients rejects a single lip. The residual predicts the
// height the free foot has to clear before the body reaches it.
export function terrainGait(p, floor, rise, dx, dz, dt) {
  const distance = Math.hypot(dx, dz)
  let grade = 0,
    up = 0,
    down = 0
  if (distance > 0.05 * dt && !p.swimming && !p.airborne && !p.launchIn && !p.climb) {
    const span = 0.36
    const x = (dx * span) / distance,
      z = (dz * span) / distance
    const back = supportHeight(p, p.x - x, p.z - z, floor)
    const near = supportHeight(p, p.x + x, p.z + z, floor)
    const far = supportHeight(p, p.x + 2 * x, p.z + 2 * z, floor)
    const a = floor - back,
      b = near - floor,
      c = far - near
    const trend = clamp(a + b + c - Math.min(a, b, c) - Math.max(a, b, c), -0.2, 0.2)
    grade = trend / span
    // Do not prepare a landing on the far side of an unwalkable drop.
    if (Math.abs(b) <= STEP_HEIGHT) {
      const next = Math.abs(c) <= STEP_HEIGHT ? c - trend : 0
      const high = Math.max(b - trend, next)
      const low = Math.max(trend - b, -next)
      up = clamp(high, 0, STEP_HEIGHT) * smooth(0.045, 0.1, high)
      down = clamp(low, 0, STEP_HEIGHT) * smooth(0.045, 0.1, low)
    }
  }
  p.grade += (grade - p.grade) * (1 - Math.exp(-9 * dt))
  p.stepUp += (up - p.stepUp) * (1 - Math.exp(-(up > p.stepUp ? 16 : 7) * dt))
  p.stepDown += (down - p.stepDown) * (1 - Math.exp(-(down > p.stepDown ? 16 : 7) * dt))
  // Physical support changes instantly. Let both camera rigs transfer
  // their weight over several substeps without filtering a ballistic arc.
  if (p.swimming || p.airborne || p.climb) p.eyeOffset = 0
  else {
    if (Math.abs(rise) > 0.035) p.eyeOffset -= rise
    p.eyeOffset *= Math.exp(-12 * dt)
  }
}

export function caution(p) {
  return Math.max(
    smooth(0.065, 0.49, Math.abs(p.grade)),
    smooth(0.025, 0.34, Math.max(p.stepUp, p.stepDown)),
  )
}

// The existing event clock counts .75 per alternating contact. Only
// advance it by that amount after covering a full, speed-dependent step.
// An easy walk, a brisk walk and a run share phase through speed changes.
export function stepLength(p) {
  const speed = Math.hypot(p.vx, p.vz)
  const extension = 0.04 * smooth(3.35, 3.86, speed)
  const level = 0.48 + 0.38 * smooth(0.12, 2.32, speed) + (0.36 + extension) * p.running
  return level * (1 - 0.19 * caution(p)) * (1 - 0.2 * (p.pivot ?? 0))
}

// Avoid projecting a whole stride down a direction the hips are leaving.
// Physics and animation use the same distance to predict the next contact.
export const projectedStep = (p) => stepLength(p) * (1 - 0.86 * (p.pivot ?? 0))

export function footLead(p) {
  // Bring the next heel closer under the hip during a change of direction.
  return (0.49 * stepLength(p) - 0.3 * p.running) * (1 - 0.76 * (p.pivot ?? 0))
}

export const footWidth = (p) => 0.084 - 0.028 * p.running + 0.052 * (p.pivot ?? 0)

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
