// Visible microbubbles in a thin sheet clear much faster than the trapped
// air delivered to the pool. Keep this optical tracer out of the pressure
// solve. Normal impact energy and incoming corrugations replenish only
// the clear fraction. A grazing contact contributes little or nothing.
export function churn(froth, speed, rough) {
  const energy = Math.max(0, speed * speed - .2) * (.72 + 1.1 * rough)
  return froth + (1 - froth) * .9 * energy / (4.1 + energy)
}

// The film keeps tumbling on stone. A free sheet stretches and clears
// more quickly. Rates in inverse seconds are tuned for this short cascade.
export function drain(froth, dt, supported) {
  return froth && froth * Math.exp(-(supported ? 3.1 : 5.8) * dt)
}

// Render between solver ticks, including the portion of a tick immediately
// after the first collision. Skipped shelves have no contact or runout.
export function sheetFroth(p, stage, age) {
  const s = p.live
  if (s) return drain(s.froth, Math.max(0, age - s.age), s.run)
  const a = p.arcs[stage]
  if (stage < 2 && !a.skip && age >= a.hit) return drain(a.churn, age - a.hit, true)
  return drain(a.froth, age - a.start, false)
}
