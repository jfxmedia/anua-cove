// Steady flow down the surveyed *water surface*. Solve for the bed
// compatible with that fall and the reference discharge, once, before
// laying gravel, rooting plants or sampling the moving current.
const g = 9.81
function blend(x) {
  const u = Math.max(0, Math.min(1, x))
  return u * u * (3 - 2 * u)
}

// Integral of the skewed parabolic section divided by its full width.
// Integrating 1 - (x + k (1 - x²))² on [-1, 1] removes the odd terms.
export function meanDepth(p) {
  return p.depth * (2 / 3 - 8 / 15 * p.skew * p.skew)
}

// Ferguson et al. (2025), https://doi.org/10.1029/2024WR038852.
// In the variable-power resistance law, shallow form drag and deeper
// grain friction add as f/8. Use mean depth H = (Q / width) / U.
// Solve the downstream energy balance implicitly for mean speed U.
// Friction can dissipate the incoming head but cannot reverse the jet.
function descend(head, distance, unitFlow, grain) {
  let low = 0, high = Math.sqrt(2 * g * head)
  for (let j = 0; j < 16; j++) {
    const v = .5 * (low + high)
    const depth = unitFlow / v
    const ratio = grain / depth
    const drag = ratio * ratio / 9 + Math.cbrt(ratio) / 49
    if (v * v * (.5 + distance * drag / depth) / g < head) low = v
    else high = v
  }
  return .5 * (low + high)
}

export function gradeChannel(course, discharge) {
  const source = course.at(-1)
  const velocity = p => discharge / (2 * p.width * meanDepth(p))
  const headAt = p => p.level + velocity(p) ** 2 / (2 * g)
  let speed = velocity(source)
  for (let i = course.length - 2; i >= 0; i--) {
    const p = course[i], up = course[i + 1]
    if (p.s < 4.2) break
    const distance = up.s - p.s
    const head = speed * speed / (2 * g) + Math.max(0, up.level - p.level)
    const q = discharge / (2 * p.width)
    // Effective coarse gravel (metres), with extra resistance at turns.
    // Large exposed wood and stones displace flow separately in rapids().
    const grain = .052 + .021 * Math.min(1, 3 * Math.abs(p.bend))
    const flow = descend(head, distance, q, grain)
    const shape = meanDepth(p) / p.depth
    // A spreading jet mixes into the deeper water of a scoured bowl.
    // Keep the high banks and coarse bed inside the wake chart's range.
    const bed = Math.max(.098, p.depth * (.56 + .44 * blend((p.width - .62) / .52)))
    const depth = Math.min(.46, Math.max(bed, q / (flow * shape)))
    p.depth += (depth - p.depth) * blend((source.s - 3.048 - p.s) / 2)
    speed = velocity(p)
  }

  // The original waterfall shelf fixes both the bed and velocity at
  // the outlet. Connect the first gravel bend to it by interpolating
  // total head. Blending depths here can demand more acceleration
  // through the narrowing than the available free-surface fall.
  const toe = course.findLastIndex(p => p.s <= 1.8)
  const lip = course.findIndex(p => p.s >= 4.2)
  if (toe < 0 || lip <= toe) return
  const down = course[toe], up = course[lip]
  const base = headAt(down), loss = headAt(up) - base
  for (let i = toe + 1; i < lip; i++) {
    const p = course[i]
    const head = base + loss * (p.s - down.s) / (up.s - down.s)
    if (head > p.level) p.depth *= velocity(p) / Math.sqrt(2 * g * (head - p.level))
  }
}

// The low-flow surface draws down most of a shallow chute but only a
// small part of a deep pool. Ramp the drop by elevation above the falls
// so even a flat bend cannot develop a reverse water-surface gradient.
export const stageFraction = supply => (1 - Math.sqrt(supply)) / .6
export const stageDrop = (level, supply) => .059 * blend((level - 2.47) / .13) * stageFraction(supply)

// A parabolic channel loses plan width as sqrt(depth), so the wetted
// area contracts with depth^(3/2). The effective depth incorporates
// the submerged share of the moving lanes under this approximation.
export function stageSpeed(hydraulicDepth, drop, supply) {
  const h = Math.max(.30, 1 - drop / Math.max(.001, hydraulicDepth))
  return supply / (h * Math.sqrt(h))
}

export const upperStageGLSL = `
float upperFraction(float supply){return (1.-sqrt(supply))/.6;}
float upperDrop(float level,float supply){
 return .059*smoothstep(2.47,2.60,level)*upperFraction(supply);
}
float upperSpeed(float hydraulicDepth,float drop,float supply){
 float h=max(.30,1.-drop/max(.001,hydraulicDepth));
 return supply/(h*sqrt(h));
}
`

// Accumulate seconds to the shelf by integrating ds/U. The phase then
// travels quickly over a step, spreading its crests, and slows in a pool.
export function travelTimes(count, spacing, section, discharge) {
  const times = new Float32Array(count)
  let dt = 0, total = 0
  for (let i = 0; i < count; i++) {
    const p = section(i)
    const next = spacing * 2 * p.width * meanDepth(p) / discharge
    if (i) total += .5 * (dt + next)
    times[i] = total
    dt = next
  }
  return times
}

// At normal supply each crest follows the integrated travel coordinate
// continuously. During recession apply the local correction over short
// overlapping intervals, keeping changes of runoff from rewinding the
// whole river when a shower arrives many minutes into a visit.
export const rapidHeaveGLSL = `
float rapidHeave(float travel,float speed,float clock){
 float a=fract(1.42*clock);
 vec2 age=(vec2(a,fract(a+.5))-.5)/1.42;
 vec2 u=travel+clock+(speed-1.)*age;
 vec2 phase=10.9*u;
 vec2 series=.011*sin(phase)+.0056*sin(1.63*phase+1.18*sin(2.71*u));
 return mix(series.x,series.y,smoothstep(0.,1.,abs(2.*a-1.)));
}
`
