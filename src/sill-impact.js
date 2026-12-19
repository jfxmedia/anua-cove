import { smooth } from './coast.js'

// A shallow jet crossing a submerged ledge loses normal momentum as it
// enters a deeper, slower pool. Sample the same two flux faces as the
// roller. A bed step under level water cannot create a splash.
export function sillLoad(pool, i, nx, nz) {
  const { model, solid, w } = pool
  const { bed, depth: h, u, v } = model
  const a = Math.sign(nx)
  const b = w * Math.sign(nz)
  const l = i - a,
    r = i + a,
    s = i - b,
    t = i + b
  if (solid[i] || solid[l] || solid[r] || solid[s] || solid[t]) return 0
  if (Math.min(h[l], h[r], h[s], h[t]) < 0.006) return 0
  const x = nx * nx,
    z = nz * nz
  const feed = x * h[l] + z * h[s]
  const toe = x * h[r] + z * h[t]
  if (feed < 0.012 || toe - feed <= 0.025) return 0
  const drop = x * (bed[l] - bed[r]) + z * (bed[s] - bed[t]) + feed - toe
  if (drop <= 0.006) return 0
  // The incoming jet outruns its gravity waves. The receiving water must
  // be subcritical. Opposing sheets are handled by the collision solver.
  const incoming = x * (u[l] * nx + v[l] * nz) + z * (u[s] * nx + v[s] * nz)
  const ahead = x * (u[r] * nx + v[r] * nz) + z * (u[t] * nx + v[t] * nz)
  if (
    incoming <= 0.49 ||
    incoming * incoming <= 9.81 * feed ||
    ahead < 0 ||
    ahead * ahead >= 9.81 * toe
  )
    return 0
  return (
    smooth(0.15, 0.6, incoming - ahead) *
    smooth(0.012, 0.052, feed) *
    smooth(0.025, 0.117, toe - feed) *
    smooth(0.006, 0.032, drop)
  )
}
