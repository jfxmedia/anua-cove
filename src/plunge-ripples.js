import { rate } from './cascade.js'

// The pool already receives the bulk momentum. Resolve the smaller
// cavities under the moving jet on the wide ripple grid only. As in
// wake-input's cavity, displace water across faces, but sum overlapping
// parcels before rounding so that thin strands can act together.
export function plungeRipples(creek, kicks, ppm, width, height) {
  const flux = new Map()
  const bounds = { first: height, end: 0 }
  const radius = 0.175 * ppm
  const inverse = 1 / (radius * radius)
  let left, south
  function transfer(sum, key) {
    // Five 0.32 mm quanta per face keep short waves above the encoded
    // slope resolution downstream. Even a converging jet moves at most
    // 6.4 mm per cell on one tick. Opposite faces cancel in a broad load.
    const amount = Math.round(5 * Math.tanh(sum * 0.5))
    if (!amount) return
    const a = key >> 1
    const vertical = key & 1
    const b = a + (vertical ? width : 1)
    const j = Math.floor(a / width)
    const x = left + (a - j * width + 0.5) / ppm
    const z = south + (j + 0.5) / ppm
    if (!creek.inPool(x, z) || !creek.inPool(x + (1 - vertical) / ppm, z + vertical / ppm)) return
    // Leave room for unrelated entry or drop impulses already in kicks.
    const q = amount > 0
      ? Math.min(amount, kicks[a] - 1, 255 - kicks[b])
      : Math.max(amount, 1 - kicks[b], kicks[a] - 255)
    kicks[a] -= q
    kicks[b] += q
    bounds.first = Math.min(bounds.first, j)
    bounds.end = Math.max(bounds.end, j + 1 + vertical)
  }
  return function plunge(time, origin, shift) {
    const tick = Math.floor(time * rate + 1e-6)
    const { strikes } = creek.cascade
    // The propagation shader reads kicks in the old texture coordinates
    // on the first tick after a scroll. Stay inside both wet interiors.
    left = origin.x - shift.x / ppm
    south = origin.y - shift.y / ppm
    const r = radius + 0.5
    const x0 = 1 + r + Math.max(0, shift.x), x1 = width - 1 - r + Math.min(0, shift.x)
    const z0 = 1 + r + Math.max(0, shift.y), z1 = height - 1 - r + Math.min(0, shift.y)
    bounds.first = height
    bounds.end = 0
    flux.clear()
    for (let k = strikes.length - 1; k >= 0; k--) {
      const e = strikes[k]
      if (e.i < tick) break
      if (e.i !== tick || e.stage !== 2 || e.obstacle || e.returning || !(e.vy < 0)) continue
      if (!creek.inPool(e.x, e.z)) continue
      // Centre the load halfway through a tick of horizontal travel.
      const cx = (e.x - left + e.vx / (2 * rate)) * ppm - 0.5
      const cz = (e.z - south + e.vz / (2 * rate)) * ppm - 0.5
      if (cx < x0 || cx >= x1 || cz < z0 || cz >= z1) continue
      // The steep lip of the cavity drives shorter waves than the broad
      // depression. A rougher, faster stream opens a wider mouth. Scale
      // by radius so the narrow lip still displaces water on either grid.
      const speed = -e.vy
      const mouth = ppm * (.096 + .035 * speed / (speed + 2) + .022 * (e.rough ?? 0))
      const core = 1 / (mouth * mouth)
      const strength = radius / mouth
      // An inclined stream sends more of the displaced water downstream.
      // Bias the opposing faces, retaining one equal/opposite transfer
      // per wet face even when a wall clips the high side of the rim.
      const tilt = .84 / (mouth * Math.hypot(e.vx, speed, e.vz))
      const dx = e.vx * tilt, dz = e.vz * tilt
      // Split the load between both scales before quantization. Very
      // small strands can excite a ripple together but not in isolation.
      const gain = .4 * e.volume * speed / .0001
      for (let j = Math.ceil(cz - r); j <= cz + r; j++) {
        const z = j - cz
        for (let i = Math.ceil(cx - r); i <= cx + r; i++) {
          const x = i - cx
          const key = 2 * (i + j * width)
          const a = (x + .5) ** 2 + z * z, b = x * x + (z + .5) ** 2
          const u = 1 - a * inverse, v = 1 - b * inverse
          const bias = 1 + x * dx + z * dz
          if (u > 0) {
            const lip = Math.max(0, 1 - a * core)
            const load = .34 * u ** 3 + strength * lip ** 3 * (bias + .5 * dx)
            flux.set(key, (flux.get(key) ?? 0) + gain * (x + .5) * load)
          }
          if (v > 0) {
            const lip = Math.max(0, 1 - b * core)
            const load = .34 * v ** 3 + strength * lip ** 3 * (bias + .5 * dz)
            flux.set(key + 1, (flux.get(key + 1) ?? 0) + gain * (z + .5) * load)
          }
        }
      }
    }
    flux.forEach(transfer)
    return bounds
  }
}
