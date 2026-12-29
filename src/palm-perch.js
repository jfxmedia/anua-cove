import { captureFrond, frondVertex } from './grackle-fronds.js'
import { ribRadius } from './palms.js'

// Follow both vertices of the supporting edge, using the FROND displacement
// in surfaces.js before interpolating, just as the rasterizer does.
const { sin, fround } = Math

export function gust({ x, y, z, bend }, time, out = {}) {
  const t = fround(time)
  const gain = bend * (0.48 + 0.26 * sin(0.57 * t - 0.21 * z) + 0.18 * sin(0.93 * t + 0.37 * x))
  const wave = sin(0.63 * x + 0.39 * z - 1.52 * t) + 0.47 * sin(2.49 * t + 0.95 * z + y)
  const ripple = sin(4.6 * t + 3.8 * x + y)
  out.x = x + gain * 0.138 * wave
  out.y = y + gain * (0.18 * wave + 0.056 * ripple)
  out.z = z + gain * (0.082 * wave + 0.009 * ripple)
  return out
}

function support(a, b, radius) {
  const dx = b.x - a.x,
    dz = b.z - a.z
  return {
    type: 'palm',
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    z: (a.z + b.z) / 2,
    yaw: Math.atan2(dz, -dx),
    slope: (b.y - a.y) / Math.hypot(dx, dz),
    radius,
  }
}

// Choose exposed sections around the crown. The middle third of a green
// frond can sway freely while still having enough width for a grasp.
export function palmPerches(sites, crown, canopy) {
  return (geometry, first, stride, steps, frond, dry, pairs) => {
    const rib = canopy && captureFrond(canopy, crown, frond, geometry, first, stride, steps, pairs)
    if (dry || !sites) return
    for (let j = Math.floor((steps * 2) / 3); j >= Math.floor(steps * 0.42); j--) {
      const a = rib?.[j] ?? frondVertex(geometry, first + j * stride)
      const b = rib?.[j + 1] ?? frondVertex(geometry, first + (j + 1) * stride)
      const radius = (ribRadius(j / steps) + ribRadius((j + 1) / steps)) / 2
      const rest = support(a, b, radius)
      // Keep clear of the dense inner skirt. The more exposed upper
      // fronds can carry a bird one segment farther along their rib.
      const upper = rest.y > crown.y + 0.9
      if (radius < (upper ? 0.01 : 0.012)) continue
      if (Math.hypot(rest.x - crown.x, rest.z - crown.z) < (upper ? 2.3 : 1.9)) break
      if (Math.abs(rest.slope) > 0.6) continue
      // Upper and lower fronds can share a bearing with ample headroom.
      if (
        sites.some(
          (p) => p.crown === crown && Math.hypot(rest.x - p.x, rest.y - p.y, rest.z - p.z) < 1.3,
        )
      ) break
      sites.push({
        ...rest,
        crown,
        frond,
        sample(time) {
          return support(gust(a, time), gust(b, time), radius)
        },
      })
      break
    }
  }
}
