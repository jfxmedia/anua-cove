import { smooth } from './coast.js'
import { meetingDrift } from './beach-flow.js'

const { abs, min, max, sqrt } = Math
const gravity = 9.81

// Sample at solver time, before spray selection and independent of the camera.
// The western basin carries air in c. The spring carries freshwater there,
// so only the spring supplies a salt fraction. Neither foam map is a source.
export function coveImpact(front, i, impact, salt = 1) {
  const { model, w, solid, weight, dx } = front.pool
  const { u, v, depth: h, bed } = model
  if (solid[i] || weight[i] < 1 || h[i] < 0.01 || h[i] > 0.52) return
  const load =
    impact * smooth(0.18, 0.65, salt) * smooth(0.01, 0.035, h[i]) * (1 - smooth(0.25, 0.52, h[i]))
  if (load < 0.055) return

  // Inspect the two pairs of actual flux faces. A corner can turn two
  // currents, but only the strongest compression spends this cell's head.
  let best = 0,
    step = 0,
    drop,
    incoming,
    ahead,
    speed,
    side,
    drive
  for (let axis = 0; axis < 2; axis++) {
    const stride = axis ? w : 1
    const normal = axis ? v : u
    const tangent = axis ? u : v
    const sign = normal[i - stride] + normal[i + stride] < 0 ? -1 : 1
    const back = i - sign * stride,
      toe = i + sign * stride
    const a = sign * normal[back]
    if (a <= 0.15 || h[back] < 0.01) continue
    const wall = solid[toe] && bed[toe] >= bed[i] + h[i] && h[toe] < 0.004
    if (!wall && h[toe] < 0.008) continue
    const b = wall ? 0 : sign * normal[toe]
    const closing = a - b
    if (closing <= 0.1 || (!wall && abs(tangent[back] - tangent[toe]) > 2.6 * closing)) continue
    const downstream = wall ? i : toe
    const jump = max(0, bed[back] + h[back] - bed[downstream] - h[downstream])
    // A bore needs a falling surface. At a wall or a head-on meeting
    // the lost normal motion can lift water even on a nearly level bed.
    if (!wall && b >= -0.04 && jump < 0.065 * dx) continue
    const stopped = a - max(0, b)
    // Bound launch speed with the larger of the two normal losses.
    // The same incoming sheet cannot spend its kinetic head twice.
    const energy = 2 * gravity * jump + max(stopped * stopped, 2 * a * max(0, -b))
    const power = load * smooth(0.15, 0.46, a) * smooth(0.1, 0.38, closing) * smooth(0.12, 0.57, energy)
    if (power <= best || energy < 0.51 ** 2) continue
    best = power
    drive = sqrt(energy)
    step = sign * stride
    drop = jump
    incoming = a
    ahead = b
    side = (axis ? -1 : 1) * sign * tangent[i]
    // A wall partly reflects the surface flow. A crossing stalls at the
    // momentum balance. A spilling bore advances with the shallower side.
    if (wall) speed = -0.22 * a
    else if (b < 0) speed = meetingDrift(a, b, h[back], h[toe])
    else speed = min(1.65, a + sqrt(gravity * h[toe]))
  }
  if (best > 0.055) {
    const nx = abs(step) === 1 ? step : 0
    front.launch(i, nx, nx ? 0 : step / w, drop, incoming, ahead, speed, side, best, drive)
  }
}
