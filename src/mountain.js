import { CatmullRomCurve3, Vector3 } from 'three'
import { shapeTerrain, summit } from './headland.js'
import { gridData, route as originalRoute } from './mountain-survey.js'
export { originalRoute }

// Survey recovered from the v0.116 game. Two metre grid, signed centimetres, little endian.
const bytes = atob(gridData)
const survey = new Int16Array(bytes.length / 2)
for (let n = 0; n < survey.length; n++)
  survey[n] = bytes.charCodeAt(n * 2) | (bytes.charCodeAt(n * 2 + 1) << 8)
export function originalMountainHeight(x, z) {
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
export function mountainHeight(x, z) {
  return shapeTerrain(x, z, originalMountainHeight(x, z))
}

// Turn above the fig grove and follow the saddle inland, keeping the
// steep climb on the ridge. These bends (x, z, tread elevation in metres) are
// resampled at the survey's 1.5 m spacing for the walk.
const approach = originalRoute.slice(0, 627)
const bends = [
  approach.at(-1),
  [536, 56, 72.35], [533.03, 60.8, 72.47], [526.1, 62.4, 71.12],
  [522.81, 62.26, 71.18], [517.8, 61.7, 70.54], [512.82, 62.86, 69.43],
  [508.9, 66.45, 68.18], [506, 73.3, 66.997], [498.07, 77.2, 66.514], [492.1, 82.44, 66.691],
  [490.75, 89.59, 67.216], [486.49, 96.55, 68.091], [479.34, 102.97, 69.091],
  [471.87, 107.64, 70.353], [465.93, 112.09, 71.303], [461.27, 115.94, 71.762],
  [458.28, 120.96, 72.195], [454.98, 123.77, 72.459], [452.33, 127.38, 73.416],
  [448.52, 128.65, 74.387], [445.11, 131.42, 75.46], [442.97, 133.21, 76.14],
  [438.91, 138.77, 77.83], [437.48, 141.25, 78.53], [433.5, 146.46, 80.13],
  [431.09, 149.05, 80.991], [426.87, 154.87, 82.722], [425.55, 160.46, 84.107],
  [427.06, 164.64, 85.125], [426.7, 171.88, 86.799], [431.92, 173.09, 87.348],
  [436.99, 174.39, 88.49], [441.56, 174.96, 89.052], [448.51, 186.56, 89.455],
  [458.85, 180.46, 92.387], [469.4, 172.38, 95.628], [472.45, 166.85, 97.019],
  [476.15, 155.15, 99.825], [475.77, 142.52, 101.287], [468.35, 144.71, 100.793],
  [459.51, 147.93, 101.665], [450.65, 153.39, 103.578], [445, 161.52, 105.646],
  [448.59, 167.6, 106.802], [453.71, 170.9, 107.762], [462.72, 168.28, 109.71],
  [466.98, 161.3, 111.35], [466.19, 154.84, 112.525], [459.22, 154.04, 113.761],
  [453.06, 158.44, 115.487], [453.6, 163.54, 116.434], [459, 163.45, 117.545],
  [summit.x, summit.z, summit.y],
]
const ascent = new CatmullRomCurve3(bends.map(([x, z, h]) => new Vector3(x, h, z)))
ascent.arcLengthDivisions = 600
export const route = approach.concat(
  ascent
    .getSpacedPoints(Math.round(ascent.getLength() / 1.5))
    .slice(1, -1)
    .map(({ x, y, z }) => [x, z, y]),
  [bends.at(-1)],
)

const cell = (n) => Math.floor(n / 8)
function trailIndex(route) {
  const segments = new Map()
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
  return (x, z) => nearest(segments, x, z)
}
function nearest(segments, x, z) {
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
// Keep the survey lookup for placement decisions made with the original seed.
export const originalNearestTrail = trailIndex(originalRoute)
export const nearestTrail = trailIndex(route)

export function trailStart(station, yaw, pitch = -0.13) {
  if (station === -1) {
    station = route.length - 1
  }
  const [x, z] = route[station],
    [nextX, nextZ] = route[station + 3] ?? route[station - 3]
  return [x, z, yaw ?? Math.atan2(x - nextX, z - nextZ), pitch, 2.22, 0]
}
