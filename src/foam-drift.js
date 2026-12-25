import { smooth } from './coast.js'

// Backtrace two sets of texture coordinates with the shallow water. Storing
// displacement in metres keeps the pattern anchored across a moving window.
// Each phase restarts while invisible, bounding strain on long currents.
export const driftPeriod = 0.75

// Effective thickness of a filled sheet of bubbles. Only the exchange
// between this sheet and submerged tracer uses this length scale.
export const bubbleLayer = 0.008

// Only moving, stretched foam can ride beyond the 12 cm swash layer.
// Fade its last few centimetres as it slides under the rising face.
export const tailDepth = 0.17

// The rising face covers the loose web and its lifted knots together.
export function burialRate(depth, rise) {
  return 25 * smooth(0.12, tailDepth, depth) * smooth(0.06, 0.3, rise)
}

// The last exposed shoulder anchors both the bank and its lifted roots.
// Without an adjacent wall the same root is free to travel.
export function wallGrip(solid, depth, i, w) {
  const cover = Math.min(
    solid[i - 1] ? depth[i - 1] : Infinity, solid[i + 1] ? depth[i + 1] : Infinity,
    solid[i - w] ? depth[i - w] : Infinity, solid[i + w] ? depth[i + w] : Infinity,
  )
  return 1 - smooth(0.0025, 0.012, cover)
}

export const beachPathsGLSL = `
// The solved beach packs two displacements and the instantaneous velocity
// alongside the water height. Linear texture filtering works on both bytes.
vec2 flowPair(vec2 uv){
 vec4 q=textureLod(poolMap,uv,0.);
 return q.rb*65280.+q.ga*255.-32768.;
}
vec4 beachPaths(vec2 p){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=basinScale(dims);
 // Match Swash.writeBasins and writeWindow. The second spring
 // rectangle carries real sediment, including the clear river mouth.
 vec2 at=vec2(dims.x-pathWidth,2.*springHeight)+(p+sandOffset)*ppm;
 vec2 stride=vec2(0.,sandSize.y*ppm);
 if(inWindow(p)){
   at=vec2(sandStart,dims.y-windowSize.y*8.)+(p-surfOrigin)*8.;
   stride=vec2(windowSize.x*8.,0.);
 }
 return vec4(flowPair(at/dims),flowPair((at+stride)/dims))/16384.;
}
`

function fields(n) {
  return Array.from({ length: 4 }, () => new Float32Array(n))
}

function writePair(data, j, x, z) {
  // A fast roller can add to an inherited offset. Saturate at the
  // atlas range instead of wrapping across four metres in one step.
  const a = Math.max(0, Math.min(65535, Math.round(32768 + 16384 * x)))
  const b = Math.max(0, Math.min(65535, Math.round(32768 + 16384 * z)))
  data[j] = a >> 8
  data[j + 1] = a & 255
  data[j + 2] = b >> 8
  data[j + 3] = b & 255
}

// Only the upwind correction is limited. Use one typed array per
// component so the hot loop can keep all four field references local.
function transport(d, i, sx, sz, fx, fz, delta, limit) {
  const here = d[i]
  const shear = fx * (d[sx] - here) + fz * (d[sz] - here)
  return here + delta + Math.max(-limit, Math.min(limit, shear))
}

// Limit inherited shear without dragging a clear cell along with the
// foam. Each sweep can only shorten a component toward zero. Across
// opposite flows both sides taper to within one step of zero.
function shorten(value, neighbour, step) {
  return value > 0
    ? Math.min(value, Math.max(0, neighbour) + step)
    : Math.max(value, Math.min(0, neighbour) - step)
}

function relaxPath(x, z, attached, w, step) {
  // Sweep from both ends of each wet run. A coherent translation
  // survives intact, even one much larger than the local cell size.
  for (const stride of [1, w]) {
    for (let i = stride; i < attached.length; i++) {
      if (attached[i] <= 0 || attached[i - stride] <= 0 || (stride === 1 && i % w === 0)) continue
      x[i] = shorten(x[i], x[i - stride], step)
      z[i] = shorten(z[i], z[i - stride], step)
    }
    for (let i = attached.length - stride - 1; i >= 0; i--) {
      if (attached[i] <= 0 || attached[i + stride] <= 0 || (stride === 1 && (i + 1) % w === 0)) continue
      x[i] = shorten(x[i], x[i + stride], step)
      z[i] = shorten(z[i], z[i + stride], step)
    }
  }
}

// The live path can fold between handoffs when a thin front drains
// into a hollow. Limit relative displacement without pulling toward the origin.
// Equal opposite corrections preserve translation. With both edge
// vectors below 0.32 cell, the displacement gradient norm is at most
// sqrt(2) * 0.32, leaving room for the film to stretch without folding.
function limitEdge(x, z, i, j, limit, squared) {
  const a = x[i] - x[j], b = z[i] - z[j]
  const length2 = a * a + b * b
  if (length2 <= squared) return
  const fraction = 0.5 * (1 - limit / Math.sqrt(length2))
  x[i] -= fraction * a
  z[i] -= fraction * b
  x[j] += fraction * a
  z[j] += fraction * b
}

function shapePaths(fields, depth, w, dx, passes, reverse) {
  const [ax, az, bx, bz] = fields
  const limit = 0.32 * dx, squared = limit * limit
  // Opposing sweeps approximate the constraint.
  // Skip dry gaps so a stranded patch never tugs the next arrival.
  for (const stride of [1, w]) {
    for (let pass = 0; pass < passes; pass++) {
      const sign = (pass + reverse) & 1 ? -1 : 1
      for (let i = sign > 0 ? stride : depth.length - 1; i >= stride && i < depth.length; i += sign) {
        const j = i - stride
        if (depth[i] <= 0.0005 || depth[j] <= 0.0005 || (stride === 1 && i % w === 0)) continue
        limitEdge(ax, az, i, j, limit, squared)
        limitEdge(bx, bz, i, j, limit, squared)
      }
    }
  }
}

export class FoamDrift {
  constructor(n) {
    this.shape = shapePaths
    this.contacts = []
    this.slip = new Float32Array(n)
    this.film = new Float32Array(n)
    // Packing of the overlapping bubbles swept up at the advancing edge.
    // This is an optical property of the film, not another air reservoir.
    this.lip = new Float32Array(n)
    this.nextLip = new Float32Array(n)
    // The part of the lip drawn into strands by separating currents.
    // Transport it as an amount so incoming fresh foam dilutes its share.
    this.drawn = new Float32Array(n)
    this.nextDrawn = new Float32Array(n)
    // Static survey, metres above the bed within a flowing cell.
    this.peaks = new Float32Array(n)
    this.delta = new Float64Array(n)
    this.fields = fields(n)
    this.next = fields(n)
    this.phase = null
    this.lastSweep = -Infinity
    this.reverse = 0
  }
  reset() {
    this.contacts.length = 0
    this.film.fill(0)
    this.lip.fill(0)
    this.drawn.fill(0)
    this.slip.fill(0)
    for (const field of this.fields) field.fill(0)
    this.phase = null
    this.lastSweep = -Infinity
    this.reverse = 0
  }
  // A rising, aerated sheet sweeps bubbles into a ridge as it runs into
  // thinner water. Measure the incoming depth flux along the current so
  // neither flow along the edge nor a change in tide alone can charge it.
  packLip(pool, i, rise, dt, closing = 0) {
    const { model, w, dx } = pool
    const { u, v, depth, c } = model
    const d = depth[i]
    const approach = (u[i] * (depth[i - 1] - depth[i + 1]) +
      v[i] * (depth[i - w] - depth[i + w])) / (2 * dx)
    if (approach <= 0.004 || rise <= 0.004) return
    const supply = Math.max(c[i], this.film[i])
    const load = smooth(0.024, 0.16, supply) * smooth(0.003, 0.011, d) *
      (1 - smooth(0.026, 0.055, d))
    // A compressing toe sweeps its bubbles into the rounded crown
    // faster than a freely translating sheet. A backwash collision
    // sharpens the same crown without adding a second layer of air.
    const squeeze = Math.min(1, Math.max(0, closing) * dx / Math.sqrt(9.81 * d))
    const rate = (24 + 36 * squeeze) * smooth(0.004, 0.035, Math.min(rise, approach))
    this.lip[i] += Math.max(0, load - this.lip[i]) * (rate * dt / (1 + rate * dt))
  }
  // The shallow solve transports air at depth-averaged velocity. Surface
  // bubbles outrun that mean in a sheared, thinning sheet. Approximate a
  // power-law profile (surface/mean = 1 + 1/n) and taper it in deep water.
  // Move only the extra face flux, always in the direction of wet flow.
  // A resolved breaker front enables exchange with the upper layer.
  // The relaxation strip is still water. Carry its surface film and
  // tracer through wet neighbours, even before the display reaches full
  // local authority. The atlas consumers already blend by poolMix.
  spread(pool, dt) {
    const { w, dx, solid, weight, model, front } = pool
    const { n, depth, u, v, c } = model
    const { slip, delta, film } = this
    delta.fill(0)
    slip.fill(0)
    for (let i = w + 1; i < n - w - 1; i++) {
      const d = depth[i]
      if (c[i] < 0.008 || d < 0.0025 || d > 0.115 || solid[i] || weight[i] <= 0) continue
      if (i % w === 0 || i % w === w - 1) continue
      const thin = Math.min(1, (0.115 - d) / 0.09)
      const run = 0.24 * thin * Math.min(1, (u[i] * u[i] + v[i] * v[i]) / (9.81 * d))
      slip[i] = run
      if (!run) continue
      // Reserve a quarter of open capacity for each potential neighbour.
      // A donor sends to at most two faces, each capped at half its mass.
      const air = d * c[i]
      for (let axis = 0; axis < 2; axis++) {
        const velocity = axis ? v[i] : u[i]
        const j = i + (velocity > 0 ? 1 : -1) * (axis ? w : 1)
        if (depth[j] < 0.0025 || solid[j] || weight[j] <= 0 || c[j] >= 1) continue
        const transfer = Math.min(
          air * Math.min(0.5, (Math.abs(velocity) * run * dt) / dx),
          0.25 * depth[j] * (1 - c[j]),
        )
        delta[i] -= transfer
        delta[j] += transfer
      }
    }
    // After all horizontal fluxes, let submerged air reach the surface.
    // A fresh compression traps it below the lip. As that lip moves on,
    // the wake releases bubbles with a nominal rise speed of 7.5 cm/s.
    // Mix them down for longer in a deep or turbulent sheet. Integrate
    // the approach to partial coverage implicitly, debiting the same
    // air column even if the film was already close to saturation.
    const rise = 0.075 * dt
    for (let i = 0; i < n; i++) {
      const d = depth[i]
      if (delta[i]) c[i] += delta[i] / d
      if (!front || c[i] < 0.008 || d < 0.0025 || d >= 0.12 || solid[i] || weight[i] <= 0) continue
      const room = 0.3 * c[i] - film[i]
      if (room <= 0) continue
      const lift = rise * (1 - front[i]) * Math.min(1, (0.12 - d) / 0.06)
      // Even the minimum 2.5 mm sheet can supply 0.3 × 8 mm.
      const gain = (room * lift) / (lift + d * (1 + 3 * pool.shear[i]))
      film[i] += gain
      c[i] -= (bubbleLayer * gain) / d
    }
  }
  // Surface bubbles bank against a protruding stone. When the current
  // turns, the same film leaves along wet faces, including sideways.
  // Reuse the slip scratch space after spread. Only the rendered coverage
  // has memory here. Never feed it back into the conserved air column.
  bank(pool, dt) {
    const { w, dx, solid, weight, model, front } = pool
    const { n, depth, u, v, c, bed, head } = model
    const { film, delta, slip, lip, nextLip, peaks, drawn, nextDrawn } = this
    // Resolve strain gradually at 30 Hz, independent of render cadence.
    // Alternating the sweep direction avoids favouring one side of a rock.
    this.shape(this.fields, depth, w, dx, 1, this.reverse)
    this.reverse ^= 1
    this.lastSweep = pool.time
    const ticks = pool.dt ? dt / pool.dt : 0
    delta.fill(0)
    this.contacts.length = 0
    // A shallow current over a drowned ledge slows the foam before
    // the face emerges. Taper this drag with clearance relative to the
    // ledge rise. It is independent of pinning on the neighbouring sand.
    if (pool.rock) for (const i of pool.rock) {
      const d = depth[i]
      if (d <= 0.0005 || d >= 0.12 || c[i] <= 0.008) continue
      const rise = Math.min(0.1, bed[i] - pool.base[i])
      const shelter = 1 - smooth(0.15 * rise, 1.4 * rise, d)
      const hold = shelter * smooth(0.008, 0.08, c[i]) * (1 - smooth(0.05, 0.64, u[i] ** 2 + v[i] ** 2))
      if (hold) this.contacts.push(i, 0.74 * hold)
    }
    nextLip.fill(0)
    nextDrawn.fill(0)
    for (let i = w + 1; i < n - w - 1; i++) {
      const packed = lip[i]
      const coating = film[i] || packed
      if ((!coating && c[i] < 0.035) || solid[i] || weight[i] <= 0) continue
      const d = depth[i]
      if (d < 0.0025 || i % w === 0 || i % w === w - 1) continue
      const deep = d >= 0.12
      if (deep && (!drawn[i] || d >= tailDepth)) continue
      // A wet contact line resists sliding along the face. The surface
      // film is free to leave, but the stack peels off more slowly.
      const wallX = solid[i - 1] || solid[i + 1]
      const wallZ = solid[i - w] || solid[i + w]
      const tip = peaks[i] && !wallX && !wallZ ? smooth(-0.004, 0.015, peaks[i] - d) : 0
      if (!coating && !wallX && !wallZ && !tip) continue
      // Pull weak films apart under shear even when area stays constant.
      // Use the difference between the principal strain rates. Uniform
      // expansion already dilutes coverage through the outgoing flux.
      // Ignore wall velocities and the dry side of the advancing edge.
      if (!deep && film[i]) {
        // A wall leaves a one-sided difference on the wet side. Require
        // a sample on each axis and keep a dry advancing toe intact.
        const l = solid[i - 1] ? i : i - 1, r = solid[i + 1] ? i : i + 1
        const s = solid[i - w] ? i : i - w, t = solid[i + w] ? i : i + w
        if (r > l && t > s && Math.min(depth[l], depth[r], depth[s], depth[t]) >= 0.0025 &&
          Math.min(weight[l], weight[r], weight[s], weight[t]) > 0) {
          const gx = wallX ? 2 : 1, gz = wallZ ? 2 : 1
          const normal = gx * (u[r] - u[l]) - gz * (v[t] - v[s])
          const shear = gx * (v[r] - v[l]) + gz * (u[t] - u[s])
          const strain = Math.sqrt(normal * normal + shear * shear) / (2 * dx)
          // A packed collar peels by transport. Let the exposed film
          // open as it thins through the same range as bank adhesion.
          const loose = wallX || wallZ ? 1 - smooth(0.06, 0.27, film[i]) : 1
          film[i] /= 1 + (0.52 * dt * strain * loose) / (1 + 12 * film[i])
        }
      }
      // At most one cell of travel per step, even on a diagonal.
      const travel = dt * (1 + slip[i]) / dx
      const speedSum = Math.abs(u[i]) + Math.abs(v[i])
      const step = travel / Math.max(1, travel * speedSum)
      let left = packed
      // A pebble narrower than a cell intercepts part of the passing
      // sheet. Resolved walls intercept only the incident normal flux.
      let caught = tip * step * speedSum
      let acrossX = Math.abs(v[i]) > Math.abs(u[i])
      // A retreating wet edge can sweep across a cell before its last
      // shallow water drains. Release a larger fraction of the stack
      // into deeper neighbours as the supporting sheet thins. Bound
      // travel jointly on both axes, including with surface slip.
      let sweep = step
      if (packed && d < 0.012 && speedSum) {
        // The wet edge can recede faster than the depth-averaged
        // current. Estimate the fraction of the column draining over
        // this tick from the last water step. Keep the same direction
        // and leave the lip in place if infiltration alone thins it.
        const fall = ticks ? Math.max(0, head[i] - bed[i] - d) * ticks : 0
        const pull = smooth(0, 0.09, speedSum) * fall / Math.max(0.001, d - 0.0025)
        sweep = Math.min(1 / speedSum, Math.max(travel * 0.012 / d, pull / speedSum))
      }
      let extension = 0, released = 0
      let outX = 0, outZ = 0, peelX = 0, peelZ = 0
      // The outer bubbles follow faster surface flow along the return
      // channel. Limit both components together, even on a diagonal.
      const surface = 1.8 * travel
      const loose = drawn[i] ? Math.max(sweep, surface / Math.max(1, surface * speedSum)) : sweep
      // Only the packed base pins. A fast flush frees it, as does
      // overtopping a low obstacle. A loose group still slides.
      const contact = wallX || wallZ ? 1 : tip
      let pin = 0
      if (contact && coating) {
        // A wall takes the incident load. Return flow normal to it
        // strips the bank more readily than a current sliding around it.
        // At an unresolved tip use the full speed on both axes.
        const awayX = wallX && solid[i - Math.sign(u[i])]
        const awayZ = wallZ && solid[i - Math.sign(v[i]) * w]
        const pull = (tip || awayX ? 1 : 0.18) * u[i] ** 2 +
          (tip || awayZ ? 1 : 0.18) * v[i] ** 2
        const grip = 1 - smooth(0.05, 0.64, pull)
        pin = contact * smooth(0.06, 0.27, packed) * grip
        if (pin && (wallX || wallZ)) pin *= wallGrip(solid, depth, i, w)
        // Even after the stack drains, bubbles wetting an exposed face
        // resist the current. A submerged face loses its hold.
        const wet = tip || smooth(-0.008, 0.025, Math.max(
          solid[i - 1] ? bed[i - 1] : -Infinity, solid[i + 1] ? bed[i + 1] : -Infinity,
          solid[i - w] ? bed[i - w] : -Infinity, solid[i + w] ? bed[i + w] : -Infinity,
        ) - bed[i] - d)
        const hold = wet * smooth(0.008, 0.16, Math.max(packed, film[i])) * grip
        if (hold) this.contacts.push(i, 0.74 * hold)
      }
      for (let axis = 0; axis < 2; axis++) {
        const speed = axis ? v[i] : u[i]
        if (!speed) continue
        const j = i + Math.sign(speed) * (axis ? w : 1)
        const fraction = Math.abs(speed) * step
        if (solid[j]) {
          if (deep) continue
          // Only approaching, aerated water can replenish the film.
          // Fade the obstruction as the wave overtops a low pebble.
          const height = bed[j] - bed[i]
          const block = Math.min(1, Math.max(0, (height + 0.018 - depth[j]) / 0.05))
          delta[i] += fraction * block * Math.max(0, c[i] - 0.035) * 4.8 * (1 - film[i])
          const blocked = fraction * block * smooth(-0.018, 0.022, height - d)
          if (blocked > caught) acrossX = axis === 1
          caught += blocked
        } else if (coating && weight[j] > 0 && depth[j] >= 0.0025) {
          const along = axis ? wallX && !wallZ : wallZ && !wallX
          const mobility = along ? 0.18 : 1
          const share = fraction * mobility
          const amount = deep ? 0 : share * film[i]
          delta[i] -= amount
          delta[j] += amount
          if (packed) {
            const deeper = depth[j] > d
            const peel = !along && (wallX || wallZ) ? 0.48 : 1 - 0.85 * tip
            const free = deeper ? Math.abs(speed) * sweep : fraction
            const slide = mobility * peel * (1 - 0.58 * pin)
            const attached = free * slide
            let swept = attached * packed
            // At a stone the outer film follows the moving water while
            // the packed base clings. Only release into a wet, deeper
            // neighbour. The tip and the base share one flux budget.
            if (deeper) {
              const wet = smooth(0, 0.004, depth[j] - d)
              if (drawn[i]) {
                const extra = drawn[i] * (Math.abs(speed) * loose - attached) * wet
                nextDrawn[j] += extra
                released += extra
                swept += extra
              }
              // Extension between the two ends, including the speed
              // difference between the free current and a pinned base.
              const ahead = (axis ? v[j] : u[j]) * Math.sign(speed)
              const separating = Math.max(0, ahead - Math.abs(speed) * slide) * wet
              extension += separating * (1 - 0.26 * pin)
              // Water accelerating past a pinned shoulder pulls the new
              // strand out in this step. Its root still travels at slide.
              // Each face can use only its unused share of the same sweep.
              if (contact && separating && depth[j] < tailDepth) {
                const release = contact * Math.min(free - attached, dt * separating / dx)
                if (axis) peelZ = release
                else peelX = release
              }
            }
            nextLip[j] += swept
            left -= swept
            if (axis) outZ = attached
            else outX = attached
          }
        }
      }
      let nextWeb = 0
      if (packed && (extension || drawn[i])) {
        const stretch = dt * extension / dx
        const web = drawn[i] + (packed - drawn[i]) * stretch / (1 + stretch)
        const fresh = web - drawn[i]
        const x = i + Math.sign(u[i]), z = i + Math.sign(v[i]) * w
        const pullX = fresh * peelX, pullZ = fresh * peelZ
        // Resolve the film where the two surface speeds actually diverge.
        // The particles track this same coverage, never a second air source.
        if (fresh > 0 && pool.trails?.enabled && (pullX || pullZ || (!contact && packed > 0.12))) {
          pool.trails.peel(pool, i, fresh, pin, pullX, pullZ)
        }
        if (pullX) nextLip[x] += pullX
        if (pullZ) nextLip[z] += pullZ
        left -= pullX + pullZ
        nextWeb = Math.max(0, web * (1 - outX - outZ) - released - pullX - pullZ)
        nextDrawn[i] += nextWeb
        if (outX) nextDrawn[x] += web * outX + pullX
        if (outZ) nextDrawn[z] += web * outZ + pullZ
      }
      // Newly packed foam arrives throughout the step. It has half
      // the travel time of the previous bank to round either shoulder.
      let freshLoad = 0
      if (caught && c[i] > 0.04 && !deep) {
        const load = smooth(0.04, 0.22, c[i]) * smooth(0.0025, 0.012, d)
        freshLoad = Math.max(0, load - packed) * Math.min(1, 3 * caught)
      }
      // Split only the attached part of a blocked lip. Water escaping
      // around either shoulder carries it sideways. Any loose web already
      // has its own outgoing flux above. Never relay through a dry corner.
      if (caught && (freshLoad || (packed > drawn[i] && left > 0)) && !deep) {
        const stride = acrossX ? 1 : w
        const speed = acrossX ? u : v
        const a = i - stride, b = i + stride
        // A fast but nearly dry shoulder cannot carry a full arm.
        // Use the same wetting interval as the bank's incoming load.
        const l = !solid[a] && weight[a] > 0 && depth[a] >= 0.0025 && depth[a] < 0.12
          ? Math.max(0, -speed[a]) * smooth(0.0025, 0.012, depth[a]) : 0
        const r = !solid[b] && weight[b] > 0 && depth[b] >= 0.0025 && depth[b] < 0.12
          ? Math.max(0, speed[b]) * smooth(0.0025, 0.012, depth[b]) : 0
        if (l + r > 0) {
          const base = Math.max(0, left - nextWeb)
          const moved = (base + 0.5 * freshLoad) * Math.min(0.45, caught, step * (l + r))
          const share = moved * (l / (l + r))
          nextLip[a] += share
          nextLip[b] += moved - share
          left -= moved
        }
      }
      if (left + freshLoad > 0) nextLip[i] += left + freshLoad
    }
    // Drain gradually in a thin sheet. A deeper advancing face buries
    // the remaining bubbles as it overtakes the separated strands.
    const decay = Math.exp(-0.4 * dt)
    lip.fill(0)
    drawn.fill(0)
    for (let i = 0; i < n; i++) {
      // Keep the ridge through zero velocity. Outgoing flux already
      // dilutes it on a spreading sheet. Drain faster over exposed sand
      // and submerge the remnants where the next bore crosses them.
      if (weight[i] > 0 && (nextLip[i] >= 0.002 || nextDrawn[i] >= 0.00025)) {
        const d = depth[i]
        // A dense bank can float in a deeper sheet than the thin toe.
        // Its support washes out as the film spreads or the bore covers it.
        const support = smooth(0.008, 0.09, film[i])
        const shelter = smooth(0.08, 0.48, nextLip[i]) * (1 - smooth(0.016, 0.032, d))
        const loss = (0.36 + 0.68 * (1 - smooth(0.003, 0.012, d))) * (1 - 0.79 * shelter)
        if (d < 0.12 || (nextDrawn[i] && d < tailDepth && (u[i] || v[i]))) {
          // Free threads can ride over the deeper return channel even
          // after the raised stack collapses. A rising bore buries the
          // seaward tips first, as its front passes through each cell.
          const web = Math.min(nextLip[i], nextDrawn[i])
          const stackLoss = 90 * Math.max(0, d - 0.035 - 0.06 * support)
          const webLoss = 110 * Math.max(0, d - 0.1) + 12 * (front?.[i] ?? 0)
          const scale = 1 / Math.max(1, nextLip[i])
          drawn[i] = scale * web / (1 + dt * (loss + webLoss))
          if (d >= 0.12) {
            const rise = ticks ? (d + bed[i] - head[i]) / pool.dt : 0
            drawn[i] /= 1 + dt * burialRate(d, rise)
            lip[i] = drawn[i]
          } else {
            lip[i] = drawn[i] + scale * (nextLip[i] - web) / (1 + dt * (loss + stackLoss))
          }
        }
      }
      if (!film[i] && !delta[i]) continue
      const d = depth[i]
      const cover = Math.min(1, film[i] + delta[i]) * decay
      // A slow current delivers less than one visible byte per tick.
      // Let inflow build up. With no gain, retire at half a byte of
      // surfaceAir (0.18 * 0.5 / 255) to bound the active footprint.
      const cutoff = delta[i] > 0 ? 0.00006 : 0.00035
      film[i] = cover < cutoff || d < 0.0025 || d >= 0.12 || weight[i] <= 0 || solid[i]
        ? 0 : cover / (1 + dt * 110 * Math.max(0, d - 0.085))
    }
  }
  advance(pool) {
    const { time, dt, dx, w, model, roller } = pool
    const { n, depth, u, v } = model
    const half = Math.floor((2 * time) / driftPeriod + 1e-7)
    const old = this.fields,
      next = this.next
    if (half !== this.phase) {
      const first = (half & 1) * 2
      const other = first ^ 2
      const x = old[first], z = old[first + 1]
      const liveX = old[other], liveZ = old[other + 1]
      // A drainage window belongs to a moving sheet. Losing half the
      // bubbles changes coverage, never half the distance already moved.
      // Carry the full origin through thin films and their wet fringe.
      // Only a breaking roller, burial or exhausted air replaces it.
      const attached = next[0] // transport overwrites every scratch cell
      const { c } = model
      const { lip, film } = this
      for (let i = 0; i < n; i++) {
        const wet = depth[i] > 0.0005 && depth[i] < tailDepth &&
          (pool.front?.[i] ?? 0) < 0.54 && !pool.solid?.[i]
        const air = lip[i] > 0 || film[i] > 0 || c?.[i] > 0.001
        attached[i] = wet ? (air ? 1 : 0) : -1
      }
      for (let i = 0; i < n; i++) {
        // Carry one wet cell of padding for bilinear lookups. Only an
        // original air-bearing cell can extend the footprint.
        const fringe = attached[i] === 0 && (attached[i - w] > 0 || attached[i + w] > 0 ||
          (i % w !== 0 && attached[i - 1] > 0) || (i % w !== w - 1 && attached[i + 1] > 0))
        // Renew a concealed path before flow takes it outside the
        // signed two-metre map. A stalled or reversing patch can stay.
        const horizon = driftPeriod / 2
        const keep = (attached[i] > 0 || fringe) &&
          Math.abs(liveX[i] + horizon * u[i]) < 1.99 &&
          Math.abs(liveZ[i] + horizon * v[i]) < 1.99
        x[i] = keep ? liveX[i] : 0
        z[i] = keep ? liveZ[i] : 0
      }
      // A cold start or a sequence without bank solves can still carry
      // sharp jumps. Taper those before exposure. A live sheet already
      // constrained by the bank must never be shortened again on a timer.
      if (time - this.lastSweep > 1 / 30 + 1e-7) relaxPath(x, z, attached, w, 0.4 * dx)
      this.phase = half
    }
    if (this.transport) {
      this.transport()
      this.finishTransport(depth)
      return
    }
    // Upwind transport of p - source(p). Even with surface slip on top of the 2.45 m/s cap,
    // a step travels less than one cell even along a diagonal. Do not
    // import a dry or solid neighbour's coordinates into the wet film.
    const [ax, az, bx, bz] = old
    const [nextAX, nextAZ, nextBX, nextBZ] = next
    const strain = 0.35 * dx
    for (let i = 0; i < n; i++) {
      if (depth[i] <= 0.0005) {
        nextAX[i] = nextAZ[i] = nextBX[i] = nextBZ[i] = 0
        continue
      }
      const travel = dt * (1 + this.slip[i])
      let x = travel * u[i],
        z = travel * v[i]
      // The surface pattern can overtake a draining column. Leave the
      // submerged bubbles and their conservative flux in spread() alone.
      if (roller?.air[i] > 0) {
        const follow = roller.follow(i)
        x += follow * (dt * roller.u[i] - x)
        z += follow * (dt * roller.v[i] - z)
      }
      const a = x > 0 ? i - 1 : i + 1,
        b = z > 0 ? i - w : i + w
      const sx = (x > 0 ? i % w > 0 : i % w < w - 1) && depth[a] > 0.0005 ? a : i
      const sz = depth[b] > 0.0005 ? b : i
      const fx = Math.abs(x) / dx,
        fz = Math.abs(z) / dx
      const limit = strain * (fx + fz)
      nextAX[i] = transport(ax, i, sx, sz, fx, fz, x, limit)
      nextAZ[i] = transport(az, i, sx, sz, fx, fz, z, limit)
      nextBX[i] = transport(bx, i, sx, sz, fx, fz, x, limit)
      nextBZ[i] = transport(bz, i, sx, sz, fx, fz, z, limit)
    }
    this.finishTransport(depth)
  }

  // Slow both visible material paths at wet contacts after the JS or
  // Wasm step. The free end keeps moving. Never rewind a drained cell.
  finishTransport(depth) {
    const { contacts, fields: old, next } = this
    for (let k = 0; k < contacts.length; k += 2) {
      const i = contacts[k], hold = contacts[k + 1]
      if (depth[i] <= 0.0005) continue
      for (let j = 0; j < 4; j++) next[j][i] += hold * (old[j][i] - next[j][i])
    }
    this.fields = next
    this.next = old
  }

  // Two RGBA8 rectangles in the shared pool map. Pair
  // high and low bytes so interpolating the map also interpolates metres.
  write(atlas, left, top, pool, horizontal = false) {
    const { data, width } = atlas
    const { w, h, solid, model } = pool
    const { depth, u, v } = model
    // The next transport overwrites every scratch cell in both kernels.
    const paths = this.next
    for (let k = 0; k < 4; k++) paths[k].set(this.fields[k])
    // Keep the same final constraint on every draw, including those
    // between two bank ticks and immediately after a window move.
    this.shape(paths, depth, w, pool.dx, 4, 0)
    const [ax, az, bx, bz] = paths
    const stride = 4 * (horizontal ? w : h * width)
    if (this.packPaths) return this.packPaths(data, 4 * (left + top * width), 4 * width, stride)
    const steps = [-1, 1, -w, w]
    for (let row = 0; row < h; row++) {
      let j = 4 * (left + (top + row) * width)
      for (let col = 0; col < w; col++, j += 4) {
        const i = row * w + col
        if (depth[i] > 0.0005 || solid[i]) {
          writePair(data, j, ax[i], az[i])
          writePair(data, j + stride, bx[i], bz[i])
          continue
        }
        // Extend material coordinates one texel for bilinear sampling at
        // the wet edge. Interpolating towards zero squeezes the last open
        // cells into streaks. Leave the dry solver state and coverage alone.
        let x0 = 0, z0 = 0, x1 = 0, z1 = 0, sum = 0
        for (let face = 0; face < 4; face++) {
          if ((face === 0 && !col) || (face === 1 && col === w - 1)) continue
          const k = i + steps[face]
          if (k < 0 || k >= depth.length || depth[k] <= 0.0005 || solid[k]) continue
          // Favour the incoming front. Below 8 cm/s or during retreat,
          // let all adjacent wet faces support the last sliver of film.
          const toward = (face < 2 ? u[k] : v[k]) * (face & 1 ? -1 : 1)
          const weight = Math.max(0.08, toward)
          x0 += weight * ax[k]
          z0 += weight * az[k]
          x1 += weight * bx[k]
          z1 += weight * bz[k]
          sum += weight
        }
        const scale = sum ? 1 / sum : 0
        writePair(data, j, x0 * scale, z0 * scale)
        writePair(data, j + stride, x1 * scale, z1 * scale)
      }
    }
  }
}
