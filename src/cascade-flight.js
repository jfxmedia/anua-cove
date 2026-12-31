import { rate } from './cascade.js'
import { drain } from './cascade-froth.js'
import { falls } from './jungle-creek.js'

const { floor, min, max, sqrt, PI } = Math
const top = falls.y + falls.drop, gravity = 9.81
// Index by downstream travel and lateral position. The longest reach is
// 72 mm in space, hence at most sqrt(2) times that in the travel chart.
const bin = .11, width = 25, rows = 49

// Follow water leaving the wall without carrying the rock's groove IDs
// into the air. Rebuild support at the actual render time, also on a seek.
export function cascadeFlight() {
  const head = new Int32Array(width * rows)
  const samples = []

  function gather(p, lag, survival, i) {
    const a = samples[i] ??= {}
    a.x = p.x + p.vx * lag
    // Match the film solver between ticks. Position, neck thickness
    // and the orientation of any shed drop share this free-fall arc.
    const dv = gravity * lag
    a.y = p.y + lag * (p.vy - .5 * dv)
    a.z = p.z + p.vz * lag
    const col = floor((a.z - falls.z) / bin) + 12
    const row = floor((falls.x - a.x + top - a.y) / bin) + 1
    if (col < 1 || col >= width - 1 || row < 1 || row >= rows - 1) return false
    a.cell = row * width + col
    a.next = head[a.cell]
    head[a.cell] = i
    a.p = p
    // Positive vx in the curtain chart is downstream, toward -X.
    a.vx = -p.vx
    a.vy = p.vy - dv
    a.vz = p.vz
    a.speed = max(.28, sqrt(a.vx ** 2 + a.vy ** 2 + a.vz ** 2))
    a.radius = sqrt(p.volume * rate / (PI * a.speed))
    a.flight = p.airborne + lag
    a.progress = min(1, gravity * a.flight / a.speed)
    a.froth = p.froth * survival
    // Constant discharge through an accelerating section reduces its
    // cross-section. A rough, stretched neck breaks earlier.
    a.reach = min(.072, .018 + 4.5 * a.radius) * (1 - a.progress * (.18 + .21 * p.rough))
    return true
  }

  function support(a) {
    // Keep the first centimetres connected to the issuing film. Further
    // down, even two samples from one groove can separate. Relative motion
    // across a tick prevents crossing jets from forming a lasting bridge.
    let wet = max(0, min(1, 1.5 - 24 * a.flight))
    for (let j = a.cell - width; j <= a.cell + width && wet < 1; j += width) {
      for (let k = j - 1; k <= j + 1; k++) {
        for (let i = head[k]; i >= 0; i = samples[i].next) {
          const b = samples[i]
          if (a === b || a.p.stage !== b.p.stage) continue
          const reach = min(a.reach, b.reach)
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
          const distance = dx * dx + dy * dy + dz * dz
          if (distance >= reach * reach) continue
          const shear = (b.vx - a.vx) ** 2 + (b.vy - a.vy) ** 2 + (b.vz - a.vz) ** 2
          const gap = (distance + shear / (rate * rate)) / (reach * reach)
          wet = max(wet, min(1, 2.25 * (1 - gap)))
        }
      }
    }
    return wet
  }

  return function flight(flow, lag, deposit, shed) {
    head.fill(-1)
    const survival = drain(1, lag, false)
    let count = 0
    for (const { points } of flow.film.channels) for (const p of points) {
      if (!p.wall && !p.run && gather(p, lag, survival, count)) count++
    }
    for (let i = 0; i < count; i++) {
      const a = samples[i], p = a.p
      const neck = support(a)
      if (neck > 0) {
        a.span = min(.063, .025 + 2.15 * a.radius) * (1 - .51 * a.progress) * (.64 + .36 * neck)
        const load = min(1, 49 * a.radius) * neck
        deposit(a, (flow.tick - p.born) / rate + lag, load, p.rough, p.volume * neck, a.froth)
      }
      if (shed && neck < .65) shed(a, 1 - neck / .65)
    }
  }
}
