// Restore part of a short jump smeared over several cells by the hydrostatic
// solver. Only the first compression of two wet, inward-moving sheets loads
// the middle column. The normal pressure flux then releases it under gravity.
const { min, max } = Math
const gravity = 9.81

export function pileUp(model, i, [step, ax, az], fraction) {
  const { bed, depth: h, u, v, c } = model
  const l = i - step,
    r = i + step
  const a = u[l] * ax + v[l] * az
  const b = -u[r] * ax - v[r] * az
  if (a <= 0 || b <= 0 || min(h[i], h[l], h[r]) <= 0.01) return 0
  // Bound each donor by its arriving discharge and leave a continuous
  // sheet over the bed. A diagonal crosses a longer cell.
  const across = ax && az ? fraction * Math.SQRT1_2 : fraction
  const dl = h[l] * min(0.32, a * across) * min(1, h[l] / h[i])
  const dr = h[r] * min(0.32, b * across) * min(1, h[r] / h[i])
  const supply = dl + dr
  if (!supply) return 0
  const f = dl / supply,
    g = 1 - f
  const vx = f * u[l] + g * u[r],
    vz = f * v[l] + g * v[r]
  // Potential cost per unit depth transferred, divided by gravity, is
  // q*(1-f*g) minus the drop in surface elevation. Inelastic mixing
  // releases at least the kinetic head below for any q <= supply.
  const drop = f * (bed[l] + h[l]) + g * (bed[r] + h[r]) - (bed[i] + h[i])
  const opposing = f * g * ((u[l] - u[r]) ** 2 + (v[l] - v[r]) ** 2)
  const mixing = (h[i] / (h[i] + supply)) * ((u[i] - vx) ** 2 + (v[i] - vz) ** 2)
  const head = drop + (opposing + mixing) / (2 * gravity)
  const q = min(supply, 0.032, (0.9 * max(0, head)) / (1 - f * g))
  if (!q) return 0
  const ratio = q / (h[i] + q)
  u[i] += ratio * (vx - u[i])
  v[i] += ratio * (vz - v[i])
  c[i] += ratio * (f * c[l] + g * c[r] - c[i])
  h[i] += q
  h[l] -= f * q
  h[r] -= g * q
  return q
}
