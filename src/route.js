import { clamp, smooth } from './coast.js'
const { cos, sin, PI } = Math
// A camera operator using the same velocity, footfalls, gravity and
// collision solver as manual input. Each segment is paced in seconds.
export const duration = 40
const points = [
  [0, -0.45, 14.1, -0.027, -0.146],
  [3, -0.12, 9.2, -0.06, -0.13],
  [6, 0.1, 4.05, -0.4, -0.19],
  [7.45, 2.15, 3.58, 0, -0.23],
]
for (let i = 1; i <= 32; i++) {
  const t = i / 32,
    a = 2 * PI * t
  points.push([
    7.45 + 15.6 * t,
    2.15 + 3.73 * sin(a),
    -0.1 + 3.68 * cos(a),
    a,
    -0.23 + 0.056 * sin(2 * a),
  ])
}
points.push(
  [24.9, -0.52, 2.38, 2 * PI - 0.53, -0.27],
  [27, -1.02, -0.18, 2 * PI, -0.36],
  [30.65, -1.06, -5.03, 2 * PI, -0.48],
  [32.75, -1.06, -5.6, 2 * PI, -0.56],
  [35.1, -1.06, -6.71, PI + 0.24, 0.13],
  [duration, -1.06, -6.71, PI + 0.24, 0.13],
)
for (const point of points) if (point[0] !== duration) point[0] += 3
points.unshift([0, -0.45, 19.35, -0.026, -0.136])
export function itinerary(player, t) {
  let i = 1
  while (i < points.length - 1 && points[i][0] < t) i++
  const [a, x, z, y, p] = points[i - 1],
    [b, X, Z, Y, P] = points[i]
  const u = clamp((t - a) / (b - a)),
    m = b - a > 1 ? smooth(0, 1, u) : u
  player.yaw = y + (Y - y) * m
  player.pitch = p + (P - p) * m
  const vx = (X - x) / (b - a) + (x + (X - x) * u - player.x) * 4,
    vz = (Z - z) / (b - a) + (z + (Z - z) * u - player.z) * 4
  const speed = 2.32 / (1 + Math.min(player.depth, 1) * 0.96)
  const c = cos(player.yaw),
    s = sin(player.yaw)
  return { side: (vx * c - vz * s) / speed, forward: (-s * vx - c * vz) / speed }
}
export function runStep(player, t0, t1, simEnd) {
  if (t1 <= t0) return
  const n = Math.max(1, Math.ceil((t1 - t0) * 60)),
    dt = (t1 - t0) / n
  for (let i = 1; i <= n; i++) {
    const t = t0 + i * dt
    if (t >= 34.05 && t0 + (i - 1) * dt < 34.05) player.drop()
    player.move(itinerary(player, t), dt, simEnd - t1 + t)
  }
}

// Two turns across the waterline per measured window. Steer through the
// usual controller so foot contact, waves and drag remain in the test.
export const beachStart = [-2.8, 1.35, 0, -0.35, 2.22]
export function beachStep(player, elapsed, dt, simEnd) {
  const n = Math.ceil(dt * 60)
  for (let i = 0; i < n; i++) {
    const remaining = ((n - i - 1) * dt) / n
    const t = elapsed - remaining
    let side = 0, forward = 0
    if (t > 0) {
      const omega = (2 * PI) / 5
      const a = t * omega
      player.yaw = 0.54 * sin(a)
      player.pitch = beachStart[3] - 0.08 * (1 - cos(a))
      const vx = 1.6 * omega * cos(a) + 4 * (beachStart[0] + 1.6 * sin(a) - player.x)
      const vz = -1.75 * omega * sin(a) + 4 * (beachStart[1] + 1.75 * (cos(a) - 1) - player.z)
      const speed = 2.32 / (1 + Math.min(player.depth, 1) * 0.96)
      const c = cos(player.yaw), s = sin(player.yaw)
      side = (vx * c - vz * s) / speed
      forward = (-s * vx - c * vz) / speed
    }
    player.move({ side, forward }, dt / n, simEnd - remaining)
  }
}
