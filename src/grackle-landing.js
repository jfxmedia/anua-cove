import { smooth } from './coast.js'

// Flexible supports mainly change the balance corrections after foot contact.
// Crandell et al. https://doi.org/10.1371/journal.pone.0199662
// Rates, probabilities and correction angles are estimates for the cove rig.
export function landingResponse(b, site, t) {
  if (site.type !== 'palm' && site.type !== 'branch') return null
  const at = (time) => (site.sample ? site.sample(time) : site)
  const grip = at(t)
  const after = at(t + 0.12)
  const speed = Math.hypot(after.x - grip.x, after.y - grip.y, after.z - grip.z) / 0.12
  const thin = 1 - smooth(0.009, 0.021, grip.radius ?? 0.016)
  const steep = smooth(0.1, 0.6, Math.abs(grip.slope ?? 0))
  const effort = 0.42 * thin + 0.38 * smooth(0.012, 0.1, speed) + 0.2 * steep
  const duration = 0.19 + 0.115 * effort + 0.047 * b.balance()
  const rate = 10.2 + 1.9 * effort + 0.7 * b.balance()
  return b.balance() < 0.06 + 0.88 * effort ? { duration, effort, rate } : null
}

export function landingSpace(b, site, t, duration) {
  // A clearance fold on approach stays in force until both feet grip.
  // A raised stroke can clear the rib below, but only if the rest of
  // the canopy leaves room through the follow-through.
  const canopy = b.habitat.canopy
  if (canopy) {
    for (let i = 0; i <= 4; i++) {
      const time = t + (duration * i) / 4
      const p = site.sample ? site.sample(time) : site
      if (canopy.clearance(p.x, p.y + 0.115, p.z, time, site) < 0.21) return false
    }
  }
  return true
}

// Keep advancing the authored action on the fixed simulation clock. Ease
// the last stroke into the fold, ready for an uninterrupted touch-and-go.
export function settleBeat(b, dt) {
  const { duration, rate } = b.landing
  const tail = smooth(0.08, duration, b.sinceLanding)
  b.phase += 2 * Math.PI * dt * rate * (1 - 0.55 * tail)
  if (b.sinceLanding >= duration) b.landing = null
}
