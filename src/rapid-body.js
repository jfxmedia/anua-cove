import { creekAt, creekGravel } from './jungle-creek.js'
import { stageDrop, stageSpeed } from './upper-grade.js'
import { flowFraction } from './rain-cycle.js'
import { smooth } from './coast.js'

const { min, max, hypot } = Math

// The rendered knee and ankle move independently of the torso. Copy them
// before the rig mutates again. Neither observer nor render quality decides
// whether the traveler is in this reach.
export function wadingLegs(p, time, contactPose, previous) {
  if (!contactPose || p.swimming || p.x <= 17.1 || p.z < 15 || p.z > 63) return
  const reach = creekAt(p.x, p.z)
  if (!reach || reach.bank > .72) return
  const body = contactPose(p, time)
  const legs = []
  for (const { from, a, b, radius } of body) {
    if (from.name !== 'KneeL' && from.name !== 'KneeR') continue
    const old = previous?.find(leg => leg.id === from.name)
    // Keep just two poses. Never reference an older linked history.
    const pose = { x: b.x, y: b.y, z: b.z, kx: a.x, ky: a.y, kz: a.z }
    legs.push({ id: from.name, radius, pose, before: old?.pose ?? pose,
      distance: old?.distance ?? 0, side: old?.side ?? (from.name === 'KneeL' ? -1 : 1) })
  }
  return legs.length ? legs : undefined
}

// Sample the moving shin where it meets the surface. Use the velocity of
// that material point, not the speed of the waterline sliding up the shin.
export function partCurrent(field, p, t) {
  const f = min(1, max(0, 1 + (t - p.time) / p.dt))
  const supply = flowFraction(t)
  for (const leg of p.legs) {
    const { before: a, pose: b, radius: r } = leg
    const x = a.x + f * (b.x - a.x), y = a.y + f * (b.y - a.y), z = a.z + f * (b.z - a.z)
    const kx = a.kx + f * (b.kx - a.kx), ky = a.ky + f * (b.ky - a.ky), kz = a.kz + f * (b.kz - a.kz)
    const foot = creekAt(x, z)
    if (!foot || foot.s == null) continue
    const height = foot.level - stageDrop(foot.level, supply) + foot.lift * supply
    const u = min(1, max(0, (height - y) / max(.04, ky - y)))
    const cx = x + u * (kx - x), cz = z + u * (kz - z)
    const site = u ? creekAt(cx, cz) : foot
    if (!site || site.bank >= 0 || site.s == null) continue
    const drop = stageDrop(site.level, supply)
    const rise = site.lift * supply - drop
    const depth = site.depth + rise - creekGravel(cx, cz, site)
    const draft = min(depth, site.level + rise - y + r)
    if (draft <= .006) {
      leg.distance = 0
      continue
    }
    // The swimmer's capped drift is for controls. Here adjacent legs may
    // straddle a back eddy and a much faster jet, or move with the water.
    const speed = stageSpeed(site.hydraulicDepth, drop, supply)
    const vx = ((b.x - a.x) * (1 - u) + (b.kx - a.kx) * u) / p.dt
    const vz = ((b.z - a.z) * (1 - u) + (b.kz - a.kz) * u) / p.dt
    const dx = vx - site.vx * speed, dz = vz - site.vz * speed
    const slip = hypot(dx, dz)
    if (slip <= .06) continue
    const fx = dx / slip, fz = dz / slip
    // A surface-piercing cylinder develops a breaking bow as the speed
    // rises. Use velocity head for compression and Froude for the onset
    // of spilling. Thresholds are tuned proxies, not human gait data.
    const head = slip * slip / 19.62
    const load = smooth(.006, r, draft) * min(1, slip / 1.25)
    const bow = smooth(.004, r, head)
    const air = smooth(.24, .94, head / min(depth, 2 * r))
    if (load <= .001) continue
    field.until = t + 4.2
    field.stamp(cx, cz, 3 * r, fx, fz, load, 'shin', false, bow, air)

    // Alternate separated vortices after water has passed a few radii.
    // Release into world space, so a lifted leg leaves its wake behind.
    leg.distance += min(4, slip) / 60
    if (leg.distance < 5 * r || field.eddies.length >= 24) continue
    leg.distance %= 5 * r
    const side = leg.side = -leg.side
    field.eddies.push({
      x: cx - r * (1.55 * fx + side * fz), z: cz - r * (1.55 * fz - side * fx),
      vx: .72 * site.vx * speed - .12 * fx, vz: .72 * site.vz * speed - .12 * fz,
      side, born: t, strength: load * (.35 + .55 * air),
    })
  }
}
