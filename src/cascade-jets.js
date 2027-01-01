import { rate, strands } from './cascade.js'
import { falls } from './jungle-creek.js'

// Reserve at most 96 cross sections per groove, within the skin's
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

  // Reconstruct only the thick, free-falling parts of the sheet in
  // depth. Consecutive emissions must still agree on their direction
  // and separation. Never join distant parcels across a dry interval.
  function gather(p, age, load, rough, volume, froth) {
    const { lane, x, y, z, vx, vy, vz } = p
    if (count >= sections || vy > -.22 || vx < .02 || y <= falls.y || !volume) return
    // Keep the broad, supported inlet intact through its first bend.
    if (falls.x - x + top - y < .145) return
    const speed = sqrt(vx * vx + vy * vy + vz * vz)
    const strain = -vy / speed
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
    a.r = radius * strain * (.39 + .31 * rough + .21 * froth)
    a.load = min(1, load) * min(1, 2 * (strain - .23))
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

  function sweep(start, obstacles) {
    let v = start
    for (let i = 0; i < count; i++) {
      const a = samples[i]
      if (a.prev < 0 && a.next < 0) continue
      const b = samples[a.prev] ?? a, c = samples[a.next] ?? a
      // Rolling the vertex order by one keeps all three wire colours
      // on each facet without physically twisting the stream.
      a.shift = b === a ? 0 : (b.shift + sides - 1) % sides
      a.ring = v
      const taper = b === a || c === a ? .27 : 1
      const r = taper * a.r
      const inv = 1 / sqrt(a.vx * a.vx + a.vy * a.vy)
      const nx = a.vy * inv, ny = -a.vx * inv
      // Smooth lateral chatter over three samples. Keep the section
      // centred near the front of the moving volume, never the camera.
      const lift = .78 * a.r
      const x = .25 * (b.x + 2 * a.x + c.x) + nx * lift
      const y = .25 * (b.y + 2 * a.y + c.y) + ny * lift
      const z = .25 * (b.z + 2 * a.z + c.z)
      for (let k = 0; k < sides; k++) {
        const h = across[k] * a.vz
        const dx = out[k] * nx + h * ny, dy = out[k] * ny - h * nx, dz = across[k] / inv
        const px = x + dx * r, py = y + dy * r, pz = z + dz * r
        const id = v + (k + a.shift) % sides
        position.setXYZ(id, px, py, pz)
        axis.setXYZ(id, dx, dy, dz)
        path.setXYZW(id, 0, 1.5, pz - falls.z, falls.x - px + top - py)
        flux.setXYZ(id, a.load * taper, a.rough, a.froth)
      }
      v += sides
    }
    for (const body of obstacles) seat(body, start, v)
    for (let i = 0; i < count; i++) {
      const a = samples[i]
      if (a.prev < 0) continue
      const b = samples[a.prev]
      for (let k = 0; k < sides; k++)
        quad(b.ring + k, b.ring + (k + 1) % sides, a.ring + (k + sides - 1) % sides, a.ring + k)
    }
    return v
  }
  return { gather, reset, sweep }
}
