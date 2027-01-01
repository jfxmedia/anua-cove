import { rate, strands } from './cascade.js'
import { falls } from './jungle-creek.js'

// Reserve an average of 96 cross sections per groove, within the skin's
// existing 16-bit draw. Scratch samples are shared across frames.
const sides = 6, sections = 96 * strands
export const jetVertices = sections * sides
const top = falls.y + falls.drop
const { min, max, sqrt, abs } = Math
const across = [1, .5, -.5, -1, -.5, .5]
const out = [0, sqrt(.75), sqrt(.75), 0, -sqrt(.75), -sqrt(.75)]

export function cascadeJets(position, axis, path, flux, quad, seat) {
  const samples = [], last = []
  let count, splits

  function reset() {
    last.fill(-1)
    count = splits = 0
  }

  // Reconstruct falling folds and the churn rolling over each ledge
  // in depth. Consecutive emissions must still agree on their direction
  // and separation. Never join distant parcels across a dry interval.
  function gather(p, age, load, rough, volume, froth) {
    const { lane, x, y, z, vx, vy, vz } = p
    const runoff = lane >= strands
    if (count + splits >= sections || (!runoff && vx < .02) || y < falls.y - .045 || !volume) return
    if (p.run ? froth < .16 : vy > -.22) return
    // Keep the broad, supported inlet intact through its first bend.
    if (falls.x - x + top - y < .145) return
    const speed = sqrt(vx * vx + vy * vy + vz * vz)
    const strain = p.run ? min(1, 1.8 * froth) : -vy / speed
    const radius = min(.032, sqrt(volume * rate / (Math.PI * speed)))
    if (radius < .003 || strain < .23) return
    const i = count++, a = samples[i] ??= {}
    a.x = x
    a.y = y
    a.z = z
    a.age = age
    a.vx = -vx / speed
    a.vy = vy / speed
    a.vz = vz / speed
    // Carry a short, nearly clear ridge around the turn before gravity
    // stretches it. The thinner runoff keeps its own hydraulic radius.
    a.r = radius * (p.run ? strain : .34 + .66 * strain) * (.58 + .21 * rough + .24 * froth)
    a.load = min(1, load + .42 * froth) * min(1, 2.65 * (strain - .20))
    a.speed = speed
    a.split = false
    a.length = min(.048, .77 * speed / rate + .47 * a.r)
    a.rough = rough
    a.froth = froth
    a.prev = a.next = a.ring = -1
    const j = last[lane] ?? -1
    last[lane] = i
    if (j < 0 || (runoff && !p.join)) return
    const b = samples[j]
    if (abs(age - b.age - 1 / rate) > .00001) return
    const dx = x - b.x, dy = y - b.y, dz = z - b.z
    const gap = dx * dx + dy * dy + dz * dz
    const travel = dx * b.vx + dy * b.vy + dz * b.vz
    if (travel < .003 || travel * travel < .28 * gap ||
        a.vx * b.vx + a.vy * b.vy + a.vz * b.vz < .80) return
    // A fast, coherent jet falls more than 67 mm in one 60 Hz tick.
    // Require axial stretch and a shared core, then split this chord
    // so neither half needs to relax the mesh's 85 mm safety limit.
    if (gap > .067 ** 2) {
      const reach = .5 * (a.speed + b.speed) / rate + .012 + 1.8 * min(a.r, b.r)
      if (count + splits >= sections || gap > min(.127, reach) ** 2 ||
          travel * travel < .74 * gap) return
      a.split = true
      splits++
    }
    b.next = i
    a.prev = j
  }

  function section(a, v, distance, taper, shift) {
    const b = samples[a.prev] ?? a, c = samples[a.next] ?? a
    // A loose section has a soft optical edge. Keep the footprint
    // broad enough to filter the tip, then drain its coverage to zero.
    const loose = a.prev < 0 && a.next < 0
    const r = loose ? (.30 + .22 * taper) * a.r : taper * a.r
    const inv = 1 / sqrt(a.vx * a.vx + a.vy * a.vy)
    const nx = a.vy * inv, ny = -a.vx * inv
    // Smooth lateral chatter over three samples. Keep the section
    // centred near the front of the moving volume, never the camera.
    const lift = (loose ? .64 : .96) * a.r
    // Filter the interior only. Averaging a terminal ring back into
    // its neighbour pulls the falling stream away from the pool.
    const smooth = a !== joint && a.prev >= 0 && a.next >= 0 ? .25 : 0
    const x = a.x + smooth * (b.x - 2 * a.x + c.x) + nx * lift + distance * a.vx
    const y = a.y + smooth * (b.y - 2 * a.y + c.y) + ny * lift + distance * a.vy
    const z = a.z + smooth * (b.z - 2 * a.z + c.z) + distance * a.vz
    for (let k = 0; k < sides; k++) {
      const h = across[k] * a.vz
      const dx = out[k] * nx + h * ny, dy = out[k] * ny - h * nx, dz = across[k] / inv
      const px = x + dx * r, py = y + dy * r, pz = z + dz * r
      const id = v + (k + shift) % sides
      position.setXYZ(id, px, py, pz)
      const tip = distance / a.length
      axis.setXYZ(id, dx + a.vx * tip, dy + a.vy * tip, dz + a.vz * tip)
      path.setXYZW(id, tip, loose ? 1.75 : 1.5, pz - falls.z, falls.x - px + top - py)
      flux.setXYZ(id, a.load * taper, a.rough, a.froth)
    }
  }

  function join(head, tail) {
    for (let k = 0; k < sides; k++)
      quad(head + k, head + (k + 1) % sides, tail + (k + sides - 1) % sides, tail + k)
  }

  const joint = {}
  function subdivide(a, i, v) {
    const b = samples[a.prev]
    joint.prev = a.prev
    joint.next = i
    joint.x = .5 * (b.x + a.x)
    joint.y = .5 * (b.y + a.y) + 9.81 / (8 * rate * rate)
    joint.z = .5 * (b.z + a.z)
    const x = b.vx + a.vx, y = b.vy + a.vy, z = b.vz + a.vz
    const inv = 1 / sqrt(x * x + y * y + z * z)
    joint.vx = x * inv
    joint.vy = y * inv
    joint.vz = z * inv
    joint.length = 1
    joint.rough = .5 * (a.rough + b.rough)
    joint.froth = .5 * (a.froth + b.froth)
    // Conserve local flux as the neck elongates beyond one tick's travel.
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z
    const fill = min(1, (a.speed + b.speed) / (2 * rate * sqrt(dx * dx + dy * dy + dz * dz)))
    joint.r = sqrt(fill * a.r * b.r)
    joint.load = .5 * (a.load + b.load) * fill
    section(joint, v, 0, 1, a.shift)
  }

  function sweep(start, obstacles) {
    let v = start
    for (let i = 0; i < count; i++) {
      const a = samples[i]
      if (a.prev < 0 && a.next < 0) continue
      // Rolling the vertex order by one keeps all three wire colours
      // on each facet without physically twisting the stream.
      a.shift = a.prev < 0 ? 0 : (samples[a.prev].shift + sides - 1) % sides
      if (a.split) {
        subdivide(a, i, v)
        v += sides
        a.shift = (a.shift + sides - 1) % sides
      }
      a.ring = v
      const end = a.prev < 0 || a.next < 0
      const landing = a.next < 0 && a.y <= falls.y + .045 && a.vy < -.62
      section(a, v, 0, end && !landing ? .49 : 1, a.shift)
      v += sides
    }
    // An isolated volume has no common surface with its neighbours.
    // Close it down to two tapered ends along its own momentum. Give
    // priority to connected jets when the mesh approaches its limit.
    const isolated = v
    for (let i = 0; i < count && v + 3 * sides <= start + jetVertices; i++) {
      const a = samples[i]
      if (a.ring >= 0 || a.r < .014 || a.load < .18) continue
      a.load *= min(1, (a.r - .014) / .005)
      section(a, v, -a.length, .06, 1)
      section(a, v + sides, 0, 1, 0)
      section(a, v + 2 * sides, a.length, .06, sides - 1)
      v += 3 * sides
    }
    for (const body of obstacles) seat(body, start, v)
    for (let i = 0; i < count; i++) {
      const a = samples[i]
      if (a.prev < 0) continue
      const from = samples[a.prev].ring
      if (a.split) {
        join(from, a.ring - sides)
        join(a.ring - sides, a.ring)
      } else join(from, a.ring)
    }
    for (let j = isolated; j < v; j += 3 * sides) {
      join(j, j + sides)
      join(j + sides, j + 2 * sides)
    }
    return v
  }
  return { gather, reset, sweep }
}
