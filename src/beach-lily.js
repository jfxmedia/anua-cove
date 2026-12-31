// Hymenocallis littoralis. A loose colony of bulbs behind the wash, with
// arching strap leaves and a single leafless scape on flowering bulbs.
import { Vector3 } from 'three'
import { rng } from './coast.js'
import { cliffX } from './headland.js'
import { nearestTrail } from './mountain.js'

const tau = 2 * Math.PI
const blade = [.73, .88, 1.12], stem = [1.48, 1.32, 1.05]
// Balance the narrow strip of green tissue used as the petal grain back
// to an ivory diffuse colour in linear space. The light still casts shadows.
const ivory = [14.1, 3.84, 15.3], pollen = [15.4, 1.94, .58]

export function beachLilies(x, z, uphill, heightAt, brush, vertex, quad, stats) {
  const random = rng(0x731eb ^ Math.round(x * 83) ^ Math.round(z * 421))
  if (random() < .26) return
  const along = (random() < .5 ? -1 : 1) * (2.16 + 1.55 * random())
  const inland = 1.15 + 1.46 * random()
  const count = 2 + Math.floor(random() * 5)
  const bearing = tau * random()
  const a = Math.cos(uphill), b = Math.sin(uphill)
  for (let j = 0; j < count; j++) {
    const angle = j * 2.4 + bearing
    const spread = Math.sqrt(j) * (.19 + random() * .12)
    const u = inland + spread * Math.cos(angle), v = along + spread * Math.sin(angle)
    const X = x + a * u - b * v, Z = z + b * u + a * v
    const y = heightAt(X, Z)
    if (y < 1.08 || y > 2.85 || X > cliffX(Z) - .75 || nearestTrail(X, Z)) continue
    // Keep the trailing blades off steep sand scarps.
    const slope = Math.hypot(
      heightAt(X + .5, Z) - heightAt(X - .5, Z),
      heightAt(X, Z + .5) - heightAt(X, Z - .5),
    )
    if (slope > .41) continue
    const root = new Vector3(X, y - .024, Z)
    const id = brush?.register(X, root.y, Z, .83) ?? 0
    const size = j === 0 ? 1 : .58 + .42 * random()
    const flower = size > .83 && random() < .48
    const yaw = bearing + 1.78 * random()
    stats.hymenocallis++
    function put(p, s, t, tone, flex, tint = blade) {
      const petal = tint === ivory || tint === pollen
      return petal
        ? vertex(p, root, 1, .316 + .044 * s, .38 + .074 * t, tint, tone, flex, id)
        : vertex(p, root, 0, .39 + .22 * s, .06 + .86 * t, tint, tone, flex, id)
    }
    // Two ranks. Integrate the changing pitch along each midrib, so even a
    // low, arching outer leaf retains its length. Young leaves stand upright.
    const leaves = Math.floor(5 + 5 * size + 2 * random())
    for (let i = 0; i < leaves; i++) {
      const old = i / leaves
      const az = yaw + Math.PI * (i % 2) + (.46 + .72 * old) * (random() - .5)
      const length = size * (.52 + .21 * random() + .15 * old)
      const width = size * (.016 + .017 * random())
      const bend = .38 + 1.91 * old + .22 * random()
      const tone = 1.19 - .39 * old + .16 * random()
      const center = root.clone()
      for (let row = 0; row <= 7; row++) {
        const t = row / 7
        if (row) {
          const pitch = 1.48 - bend * ((row - .5) / 7) ** 1.24
          const step = Math.cos(pitch) * length / 7
          center.x += Math.cos(az) * step
          center.y += Math.sin(pitch) * length / 7
          center.z += Math.sin(az) * step
        }
        const half = width * (.59 + .41 * Math.sin(t * 2.69)) * (1 - .97 * t ** 9)
        for (let side = -1; side <= 1; side++) {
          const p = center.clone()
          p.x -= Math.sin(az) * side * half
          p.z += Math.cos(az) * side * half
          p.y += Math.abs(side) * half * (.32 - .2 * t)
          const k = put(p, .5 + .5 * side, t, tone * (.6 + .4 * t), t * t * .61)
          if (row && side > -1) quad(k, 3)
        }
        if (id && (row === 3 || row === 6)) brush.sample(id, center.x, center.y, center.z, half + .038)
      }
    }
    if (!flower) continue
    // All flower parts share one hinge and tip breeze, keeping the white
    // fan, its slender tube and the staminal cup joined while brushed.
    const crown = root.clone()
    crown.y += .49 + .13 * random()
    if (id) brush.sample(id, X, crown.y, Z, .12)
    function tube(start, end, radius, from, to) {
      for (let row = 0; row <= 1; row++) for (let i = 0; i <= 5; i++) {
        const p = (row ? end : start).clone()
        p.x += radius * Math.cos(tau * i / 5)
        p.z += radius * Math.sin(tau * i / 5)
        const k = put(p, i / 5, row, .83 + .32 * row, row ? to : from, stem)
        if (row && i) quad(k, 6)
      }
    }
    tube(root, crown, .009, 0, .29)
    const heads = 4 + Math.floor(random() * 3)
    const open = 2 + Math.floor(random() * (heads - 1))
    for (let i = 0; i < heads; i++) {
      const az = yaw + i * tau / heads
      const axis = new Vector3(Math.cos(az), .75 + .55 * random(), Math.sin(az)).normalize()
      const cross = new Vector3(-Math.sin(az), 0, Math.cos(az))
      const up = new Vector3().crossVectors(cross, axis)
      const throat = crown.clone().addScaledVector(axis, .09 + .07 * random())
      tube(crown, throat, .003, .29, .29)
      if (i >= open) {
        tube(throat, throat.clone().addScaledVector(axis, .046), .005, .29, .29)
        continue
      }
      stats.lilyFlowers++
      // One scalloped white membrane links six projecting filaments.
      for (let row = 0; row <= 1; row++) for (let j = 0; j <= 12; j++) {
        const angle = tau * j / 12
        const r = row ? .026 : .004
        const p = throat.clone().addScaledVector(axis, row * (j % 2 ? .023 : .031))
          .addScaledVector(cross, r * Math.cos(angle)).addScaledVector(up, r * Math.sin(angle))
        const k = put(p, j / 12, row, .64 + .36 * row, .29, ivory)
        if (row && j) quad(k, 13)
      }
      for (let j = 0; j < 6; j++) {
        const angle = tau * j / 6
        const radial = cross.clone().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle))
        const tangential = new Vector3().crossVectors(radial, axis)
        const length = .079 + .034 * random()
        for (let row = 0; row <= 4; row++) {
          const t = row / 4
          const center = throat.clone().addScaledVector(radial, .004 + length * t * (.98 - .28 * t))
            .addScaledVector(axis, length * t * (.55 - .93 * t))
          center.y -= .014 * t * t
          for (const side of [-1, 1]) {
            const p = center.clone().addScaledVector(tangential, side * .004 * (1 - .96 * t ** 4))
            const k = put(p, .5 + .5 * side, t, .84 + .16 * t, .29, ivory)
            if (row && side > 0) quad(k, 2)
          }
        }
        for (let row = 0; row < 3; row++) {
          const t = row === 0 ? 0 : row === 1 ? .9 : 1
          const tip = throat.clone().addScaledVector(radial, .026 + .018 * t).addScaledVector(axis, .031 + .026 * t)
          for (const side of [-1, 1]) {
            const p = tip.clone().addScaledVector(tangential, side * (row === 2 ? .0038 : .0009))
            const k = put(p, .5 + .5 * side, t, 1, .29, row === 2 ? pollen : ivory)
            if (row && side > 0) quad(k, 2)
          }
        }
      }
    }
  }
}
