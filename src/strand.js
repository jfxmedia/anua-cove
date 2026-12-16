import { land, rng, smooth } from './coast.js'

const { sin, cos, PI, exp } = Math
const tau = PI * 2
// Surveys are in metres. Empty shells are measured by their longest axis.
// Groups sit in the lee of an outcrop, with a few solitary strandings.
export const strand = [
  [11.2, -2.32, 0.142, 1.2, 0],
  [10.88, -2.54, 0.071, -0.3, 1],
  [11.29, -1.94, 0.089, 2, 2],
  [12.61, -2.69, 0.095, -1.3, 1],
  [12.46, -2.56, 0.063, 0.84, 2],
  [11.34, -0.91, 0.215, 0.18, 0],
  [11.41, -1.14, 0.069, 0.65, 2],
  [12.35, -1.77, 0.095, 2.4, 3],
  [9.72, -2.65, 0.073, -2.7, 2],
  [8.76, -1.03, 0.085, 0.83, 1],
  [4.17, -0.83, 0.126, 0.69, 3],
  [3.96, -0.63, 0.054, 1.9, 2],
  [2.86, 1.38, 0.165, 2.3, 0],
  [1.62, 1.73, 0.068, 1.37, 2],
  [-0.68, 1.33, 0.086, -1.2, 1],
  [-2.13, 0.73, 0.07, 0.22, 2],
  [-3.19, 0.19, 0.115, 2.87, 3],
  [-4.92, 0.81, 0.146, -0.54, 0],
  [-5.17, 0.68, 0.048, 2.4, 2],
  [-8.32, -1.62, 0.076, 0.24, 1],
  [-8.55, -1.07, 0.084, 1.21, 2],
  [-10.9, -1.25, 0.068, 2.75, 3],
]
const seams = [
  [10.84, -1.52, 0.96],
  [11.42, -1.37, 1.5],
  [11.7, -2.88, 0.55],
  [12.57, -3.29, 1.2],
  [10.16, -2.62, -0.25],
  [3.78, -0.88, 0.91],
  [-8.84, -1.24, 1.42],
]

// Sweep a growing tube around the columella. A broad last whorl flares
// and rolls back over the aperture. The auger has a longer, tighter spire.
function whorl(u, v, auger) {
  const phase = tau * (u - 1) * (auger ? 6 : 3.6) - 1.15
  const r = exp((u - 1) * (auger ? 2.15 : 2.65))
  const end = auger ? 0 : smooth(0.934, 1, u)
  const a = tau * v
  const rib = Math.pow(0.5 + 0.5 * cos(phase * 9), 4) * Math.pow(0.5 + 0.5 * cos(a - 2.24), 7)
  const reach = (auger ? 0.089 : 0.15) * r * (1 + 0.87 * rib)
  const flare = end * end * (0.63 + 0.16 * cos(5 * a))
  const x =
    (auger ? 0.91 : 0.74) * (r - 0.07) + r * (auger ? 0.136 : 0.29) * cos(a) + 0.095 * end * cos(a)
  const radial = reach * (1.02 + cos(a - 0.5 * PI) * (1 + flare))
  const tangent = r * (auger ? 0.024 : 0.094) * cos(a) + 0.134 * end * (1 + sin(a))
  return [x, radial * cos(phase) - tangent * sin(phase), radial * sin(phase) + tangent * cos(phase)]
}

function shape(kind, u, v) {
  if (kind === 0 || kind === 3) return whorl(u, v, kind === 3)
  if (kind === 1) {
    const h = Math.pow(Math.max(0, sin(PI * u)), 0.49) * (0.88 + 0.24 * u)
    const a = (v - 0.5) * 6.08
    const tooth = Math.pow(Math.abs(2 * v - 1), 12)
    return [u, 0.28 * h * cos(a) + tooth * (0.047 + 0.018 * sin(129 * u)), 0.346 * h * sin(a)]
  }
  // Cockle valves and pieces of broken valves retain radial fluting.
  const a = (v - 0.5) * 1.94
  const ridge = 0.5 + 0.5 * cos(v * 15 * tau)
  const lip = u * (0.94 + 0.06 * ridge)
  return [lip * cos(a) * 0.78, 0.19 * sin(PI * 0.94 * u) + 0.032 * ridge * u, lip * sin(a) * 0.63]
}

export function shellBed(profile) {
  const P = [],
    I = [],
    U = [],
    C = [],
    random = rng(3371)
  function place(x, z, length, yaw, kind, chip = false, pile = 0) {
    const y = land(x, z),
      hit = profile?.at(x, z)
    if (hit && hit[1] > y + 0.004) return
    const start = P.length / 3,
      steps = chip ? 3 : [80, 22, 13, 96][kind],
      sides = chip ? 6 : [22, 30, 60, 14][kind]
    const hue = random(),
      s = sin(yaw),
      c = cos(yaw)
    const phase = random() * 0.55
    const tilt = chip ? (random() - 0.5) * 0.52 : 0
    const turn = chip && random() < 0.5 ? -1 : 1
    const parts = []
    let rest = -Infinity
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= sides; j++) {
        const u = i / steps,
          v = j / sides
        const [a, b, d] = shape(
          kind,
          chip ? 0.52 + (0.36 + 0.1 * random()) * u : u,
          chip ? phase + 0.23 * v : v,
        )
        const dx = (a - (chip ? 0.53 : 0.46)) * (chip ? 2.4 : 1)
        const dz = (d - (chip ? (phase - 0.38) * 0.9 : 0)) * (chip ? 2.4 : 1)
        const X = x + length * (dx * c - dz * s),
          Z = z + length * (dx * s + dz * c)
        const H = length * (turn * b + tilt * dx)
        rest = Math.max(rest, land(X, Z) - H)
        parts.push([X, H, Z])
        U.push(u * 0.998 + kind, v)
        C.push(0.96, 0.66 + 0.32 * hue, 0.43 + 0.42 * hue)
        if (i && j) {
          const k = start + i * (sides + 1) + j
          I.push(k - sides - 2, k - 1, k, k - sides - 2, k, k - sides - 1)
        }
      }
    for (const [X, H, Z] of parts) P.push(X, rest + H + pile - length * (chip ? 0.022 : 0.045), Z)
  }
  for (const item of strand) place(...item)
  for (const [x, z, a] of seams) {
    for (let i = 0; i < 34; i++) {
      const along = (random() + random() - 1) * 0.19,
        across = (random() + random() - 1) * 0.084
      const height = 0.012 * exp(-((along / 0.087) ** 2 + (across / 0.05) ** 2)) * (i / 34)
      place(
        x + along * cos(a) - across * sin(a),
        z + along * sin(a) + across * cos(a),
        0.017 + random() ** 2 * 0.042,
        random() * tau,
        2,
        true,
        height,
      )
    }
  }
  return [P, I, U, C]
}
