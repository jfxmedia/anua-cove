// Survey recovered from the v0.116 game. Two metre grid, signed centimetres, little endian.
import { gridData, route } from './mountain-survey.js'
export { route }
const bytes = atob(gridData)
const survey = new Int16Array(bytes.length / 2)
for (let n = 0; n < survey.length; n++)
  survey[n] = bytes.charCodeAt(n * 2) | (bytes.charCodeAt(n * 2 + 1) << 8)
export function mountainHeight(x, z) {
  const u = (x + 80) * 0.5,
    v = (z + 240) * 0.5
  if (u < 0 || v < 0 || u >= 590 || v >= 325) return -12
  const col = Math.floor(u),
    row = Math.floor(v),
    dx = u - col,
    dz = v - row,
    index = col + 591 * row
  return (
    ((survey[index] * (1 - dx) + survey[index + 1] * dx) * (1 - dz) +
      (survey[index + 591] * (1 - dx) + survey[index + 592] * dx) * dz) *
    0.01
  )
}
const segments = new Map()
const cell = (n) => Math.floor(n / 8)
for (let n = 1; n < route.length; n++) {
  const [startX, startZ, height] = route[n - 1],
    [nextX, nextZ, nextHeight] = route[n],
    dx = nextX - startX,
    dz = nextZ - startZ,
    segment = {
      x: startX,
      z: startZ,
      h: height,
      dx,
      dz,
      dh: nextHeight - height,
      inv: 1 / (dx * dx + dz * dz),
    }
  for (let D = cell(Math.min(startZ, nextZ) - 6); D <= cell(Math.max(startZ, nextZ) + 6); D++)
    for (let P = cell(Math.min(startX, nextX) - 6); P <= cell(Math.max(startX, nextX) + 6); P++) {
      const c = P + 256 * D
      if (!segments.has(c)) {
        segments.set(c, [])
      }
      segments.get(c).push(segment)
    }
}
export function nearestTrail(x, z) {
  const candidates = segments.get(cell(x) + 256 * cell(z))
  if (!candidates) return null
  let distance2 = 36,
    height = 0
  for (const o of candidates) {
    const A = x - o.x,
      r = z - o.z,
      a = Math.min(1, Math.max(0, (A * o.dx + r * o.dz) * o.inv)),
      Q = (A - a * o.dx) ** 2 + (r - a * o.dz) ** 2
    if (Q < distance2) {
      distance2 = Q
      height = o.h + a * o.dh
    }
  }
  return distance2 === 36
    ? null
    : {
        distance: Math.sqrt(distance2),
        height,
      }
}
export function trailStart(station, yaw, pitch = -0.13) {
  if (station === -1) {
    station = route.length - 1
  }
  const [x, z] = route[station],
    [nextX, nextZ] = route[station + 3] ?? route[station - 3]
  return [x, z, yaw ?? Math.atan2(x - nextX, z - nextZ), pitch, 2.22, 0]
}
