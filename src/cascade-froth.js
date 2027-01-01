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

// The covered volume controls how much light a fold scatters. A pocket
// can concentrate bubbles, but cannot create them in clear water.
export const sheetAirGLSL = `
vec2 sheetAir(float mass,float froth,float pockets,float amount){
 float core=froth*(.28+.72*mass);
 // Approximate 1-exp(-tau) through overlapping pockets. A thick
 // collision builds a white core without clipping every cap to white.
 float tau=max(0.,amount*core*(.65+1.15*pockets+1.60*core));
 float scatter=1.-1./(1.+tau*(1.+.5*tau));
 return vec2(core,scatter);
}
// Several layers of bubbles overlap at a strike. Intercept a share of
// the remaining light in the second layer, never more than is left.
// The fine rim drains away before the deep part of the patch.
vec2 impactFoam(float air,float mass,float froth,float mound){
 float packing=smoothstep(.065,.36,mass*froth)*smoothstep(.14,.59,air);
 float bank=packing*(.46+.54*mound);
 return vec2(air+(1.-air)*air*bank,bank);
}
// A packed patch has more bubbles behind the clear window of a cap.
// Lose that backing first as the sheet drains off the stone.
vec2 sheetBacking(float air,float wall,float mass){
 float stack=smoothstep(.10,.55,air)*mass;
 return vec2(stack,air*mix(wall,1.,.82*stack));
}
`
