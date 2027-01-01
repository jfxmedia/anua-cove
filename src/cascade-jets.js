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
  const samples = [], last = new Int16Array(strands)
  let count

  function reset() {
    last.fill(-1)
    count = 0
  }

  // Reconstruct falling folds and the churn rolling over each ledge
  // in depth. Consecutive emissions must still agree on their direction
  // and separation. Never join distant parcels across a dry interval.
  function gather(p, age, load, rough, volume, froth) {
    const { lane, x, y, z, vx, vy, vz } = p
    if (count >= sections || vx < .02 || y <= falls.y || !volume) return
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
    a.r = radius * strain * (.49 + .33 * rough + .35 * froth)
    a.load = min(1, load + .42 * froth) * min(1, 2 * (strain - .23))
    a.length = min(.048, .77 * speed / rate + .47 * a.r)
    a.rough = rough
    a.froth = froth
    a.prev = a.next = a.ring = -1
    const j = last[lane]
    last[lane] = i
    if (j < 0) return
    const b = samples[j]
    if (abs(age - b.age - 1 / rate) > .00001) return
    const dx = x - b.x, dy = y - b.y, dz = z - b.z
    const gap = dx * dx + dy * dy + dz * dz
    const travel = dx * b.vx + dy * b.vy + dz * b.vz
    if (travel < .003 || travel * travel < .28 * gap || gap > .067 ** 2 ||
        a.vx * b.vx + a.vy * b.vy + a.vz * b.vz < .80) return
    b.next = i
    a.prev = j
  }

  function section(a, v, distance, taper, shift) {
    const b = samples[a.prev] ?? a, c = samples[a.next] ?? a
    // A loose section has a soft optical edge. Keep the footprint
    // broad enough to filter the tip, then drain its coverage to zero.
    const loose = a.prev < 0 && a.next < 0
    const r = loose ? (.45 + .24 * taper) * a.r : taper * a.r
    const inv = 1 / sqrt(a.vx * a.vx + a.vy * a.vy)
    const nx = a.vy * inv, ny = -a.vx * inv
    // Smooth lateral chatter over three samples. Keep the section
    // centred near the front of the moving volume, never the camera.
    const lift = (loose ? .64 : .96) * a.r
    const x = .25 * (b.x + 2 * a.x + c.x) + nx * lift + distance * a.vx
    const y = .25 * (b.y + 2 * a.y + c.y) + ny * lift + distance * a.vy
    const z = .25 * (b.z + 2 * a.z + c.z) + distance * a.vz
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

  function sweep(start, obstacles) {
    let v = start
    for (let i = 0; i < count; i++) {
      const a = samples[i]
      if (a.prev < 0 && a.next < 0) continue
      // Rolling the vertex order by one keeps all three wire colours
      // on each facet without physically twisting the stream.
      a.shift = a.prev < 0 ? 0 : (samples[a.prev].shift + sides - 1) % sides
      a.ring = v
      section(a, v, 0, a.prev < 0 || a.next < 0 ? .27 : 1, a.shift)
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
      if (a.prev >= 0) join(samples[a.prev].ring, a.ring)
    }
    for (let j = isolated; j < v; j += 3 * sides) {
      join(j, j + sides)
      join(j + sides, j + 2 * sides)
    }
    return v
  }
  return { gather, reset, sweep }
}
