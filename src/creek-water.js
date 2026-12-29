import { fallsObstacles } from './cascade-contact.js'
import { creekAt, falls, pool } from './jungle-creek.js'
import { land, clamp, smooth } from './coast.js'
import { cascadeFlow, rate } from './cascade.js'
import { markAtlas } from './shore-atlas.js'

// Between the coast surveys and the return films. The second, half-scale
// chart keeps the steady current distinct from particle and wave velocity.
export const creekTop = 576
const x0 = 3, z0 = 16, ppm = 11.25, top = creekTop, w = 192, h = 132
export const creekRows = top + h
const dx = 1 / ppm
const sectionPad = 1e-6
const { min, floor, abs } = Math
const pixel = (x, z) => floor((x - x0) * ppm) + w * floor((z - z0) * ppm)
function inside(x, z) {
  return x >= x0 + dx && x <= x0 + w * dx - dx && z >= z0 + dx && z <= z0 + h * dx - dx
}
function lip(x, z) {
  return abs(x - falls.x) < .2 && abs(z - falls.z) < 1
}
function interpolate(a, b, c, d, u, v) {
  return ((1 - u) * a + u * b) * (1 - v) + ((1 - u) * c + u * d) * v
}
let chart
function survey() {
  if (chart) return chart
  const rest = new Float32Array(w * h), column = new Float32Array(w * h)
  const flow = new Uint8Array(w * h), flowVelocity = new Float32Array(2 * w * h)
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + .5) * dx, z = z0 + (j + .5) * dx
      const c = creekAt(x, z)
      if (!c || c.bank > 1.25) continue
      const k = i + w * j
      rest[k] = c.level
      column[k] = c.level - land(x, z)
      flowVelocity[k * 2] = c.vx
      flowVelocity[k * 2 + 1] = c.vz
      if (!(i % 2 || j % 2)) {
        const f = 2 * i + w * j
        flow[f] = Math.round(128 + c.vx * 80)
        flow[f + 1] = Math.round(128 + c.vz * 80)
      }
    }
  }
  return chart = { rest, column, flow, flowVelocity }
}

// The bends carry the prescribed spring discharge. Only the plunge pool
// needs a second, time-dependent solve. Advance deviations from its rest
// head, so injecting a pressure pulse never adds a steady rise in level.
export function creekWater(atlas, seed) {
  const { rest, column, flow, flowVelocity } = survey()
  const { width: stride, data } = atlas.image
  if (stride < w * 1.5 || atlas.image.height < creekRows) throw Error('Creek exceeds water atlas')
  const cells = [], wet = new Array(w * h)
  const speed = new Float32Array(w * h), height = new Float32Array(w * h)
  const foam = new Float32Array(w * h)
  const sectionRange = { min: -sectionPad, max: sectionPad }
  const dt = 1 / rate
  const survival = Math.exp(-dt / .92)  // Air clears within a few seconds of the last strike.
  let left = w, bottom = h, right = 0, north = 0
  let last
  function pack(i, a) {
    const word = Math.round((rest[i] + height[i]) * 8192)
    data[a] = word >> 8
    data[a + 1] = word & 255
    data[a + 3] = Math.round(foam[i] * 255)
  }
  for (let j = 0; j < h; j++) {
    if (j < h / 2) data.set(flow.subarray(j * 2 * w, (j + 1) * 2 * w), 4 * ((top + j) * stride + w))
    for (let k = j * w; k < (j + 1) * w; k++) {
      if (!rest[k]) continue
      // Surveyed bed depth and the atlas address stay fixed across ticks.
      const offset = 4 * ((top + j) * stride + k % w)
      data[offset + 2] = Math.round(clamp((column[k] + .52) / 3.2) * 255)
      pack(k, offset)
      if (rest[k] !== falls.y || column[k] <= .008) continue
      left = Math.min(left, k % w)
      right = Math.max(right, k % w)
      bottom = min(bottom, j)
      north = Math.max(north, j)
      // Use the intrinsic speed for ~1.25 m gravity waves. The wake
      // field resolves the faster-decaying capillary detail nearby.
      const c2 = 9.81 / 5 * Math.tanh(5 * column[k])
      const link = n => column[n] > .008 && rest[n] === falls.y ? n : k
      const l = link(k - 1), r = link(k + 1), b = link(k - w), t = link(k + w)
      const diag = (a, d) => a === k || d === k ? k : link(a + d - k)
      const vx = flowVelocity[k * 2]
      const vz = flowVelocity[k * 2 + 1]
      const cell = { k, offset, l, r, b, t, bl: diag(b,l), br: diag(b,r), tl: diag(t,l), tr: diag(t,r),
        gain: c2 * (dt * ppm) ** 2 / 6, drag: .996 - .19 * (1 - smooth(.01, .14, column[k])),
        fromX: vx < 0 ? r : l, fromZ: vz < 0 ? t : b, ax: abs(vx) * dt * ppm, az: abs(vz) * dt * ppm }
      cells.push(cell)
      wet[k] = cell
    }
  }
  // Bound a single upload to the exact wet footprint. This keeps the
  // denser solution under 7200 RGBA texels without trimming any shoals.
  const columns = right - left + 1, rows = north - bottom + 1
  const patch = new Uint8Array(columns * rows * 4)
  const lines = Array.from({ length: rows }, (_, j) => {
    const start = 4 * ((top + bottom + j) * stride + left)
    return data.subarray(start, start + 4 * columns)
  })
  const next = new Float32Array(w * h), air = new Float32Array(w * h)
  const cascade = cascadeFlow(seed)

  function strike(x, z, momentum, rough, trapped) {
    const k = pixel(x, z)
    const c = wet[k]
    if (!c) return
    // The mean inflow is already in the discharge survey. Displace
    // the surface down at contact and up around it, biased downstream.
    // An aerated, corrugated tongue lands in clumps. Concentrate its
    // displacement at the strike while preserving the balancing ring.
    const impulse = momentum * (1.72 + 2.26 * rough + 1.32 * trapped)
    speed[k] -= impulse
    // A link into the bank reflects its share back into this cell.
    speed[c.l] += .36 * impulse
    speed[c.r] += .14 * impulse
    speed[c.b] += .25 * impulse
    speed[c.t] += .25 * impulse
    // Air rises around the moving jet, strongest on its downstream
    // side. Spread the source over one cell of the turbulent mixing
    // layer so the dense core can still feed a broken fringe.
    const dose = momentum * (78 + 226 * rough + 216 * trapped)
    foam[k] = min(1, foam[k] + dose)
    foam[c.l] = min(1, foam[c.l] + .56 * dose)
    foam[c.r] = min(1, foam[c.r] + .14 * dose)
    foam[c.b] = min(1, foam[c.b] + .32 * dose)
    foam[c.t] = min(1, foam[c.t] + .32 * dose)
  }

  function update(tick, bodies, steps) {
    cascade.advance(tick, level, strike, bodies, steps)
    let net = 0
    for (const c of cells) {
      const { k, l, r, b, t } = c
      // Nine-point pressure stencil suppresses square wavefronts.
      // Viscosity is proportional to velocity curvature, so short
      // creases die away first while longer rings can reach the bank.
      const plus = height[l] + height[r] + height[b] + height[t] - 4 * height[k]
      const cross = height[c.bl] + height[c.br] + height[c.tl] + height[c.tr] - 4 * height[k]
      const viscous = speed[l] + speed[r] + speed[b] + speed[t] - 4 * speed[k]
      next[k] = speed[k] * c.drag + (4 * plus + cross) * c.gain + .016 * viscous
      net += next[k]
      // Transport entrained air along the surveyed current. Bubble loss
      // continues between impacts, including in the lee of each strand.
      const mix = foam[l] + foam[r] + foam[b] + foam[t] - 4 * foam[k]
      air[k] = survival * (foam[k] + c.ax * (foam[c.fromX] - foam[k]) +
        c.az * (foam[c.fromZ] - foam[k]) + .024 * mix)
    }
    // Remove the mean velocity introduced by spatially varying drag
    // and phase speed. Ripples redistribute the surveyed volume.
    const bias = net / cells.length
    // Include the zero deviation of non-moving neighbours. Bound the
    // actual Float32 solve on the final tick, before atlas quantization.
    let low = 0, high = 0
    for (const { k, offset } of cells) {
      speed[k] = next[k] - bias
      height[k] += speed[k]
      foam[k] = air[k]
      if (steps === 1) {
        low = min(low, height[k])
        high = Math.max(high, height[k])
        pack(k, offset)
      }
    }
    if (steps === 1) {
      // A zero surface would defer to the outside tide. Fail open for
      // that case or a non-finite/out-of-range solution.
      const valid = low > -falls.y && high < 1
      sectionRange.min = valid ? low - sectionPad : -Infinity
      sectionRange.max = valid ? high + sectionPad : Infinity
    }
  }
  function publish() {
    // Upload contiguous rows without the unused atlas columns between them.
    for (let j = 0; j < rows; j++) patch.set(lines[j], 4 * columns * j)
    markAtlas(atlas, left, top + bottom, columns, rows, patch)
  }
  function reset() {
    if (last === undefined) return
    for (const { k, offset } of cells) {
      height[k] = speed[k] = foam[k] = 0
      pack(k, offset)
    }
    sectionRange.min = -sectionPad
    sectionRange.max = sectionPad
    cascade.reset()
    last = undefined
    publish()
  }
  function advance(t, player) {
    if (!player || (player.x - pool.x) ** 2 + (player.z - pool.z) ** 2 > 16 ** 2) return
    const tick = floor(t / dt + 1e-6)
    if (tick < last || tick - last > 8) reset()
    if (tick === last) return
    last ??= tick - 8
    const near = player.x > 12 && player.x < falls.x + 1.2 && abs(player.z - falls.z) < 2.4
    const bodies = fallsObstacles(player, near ? creek.contactPose?.(player, t) : null)
    while (last < tick) {
      update(last + 1, bodies, tick - last)
      last++
    }
    publish()
  }
  // A fully surveyed, unblended stencil is a convex combination of
  // resting heights plus deviations within sectionRange. Exclude holes,
  // the lip override and upper shelf. Leave a micron for interpolation
  // and the final base + (surface - base) rounding at island scales.
  function sectionRest(x, z) {
    if (z < 17.5 || !inside(x, z) || lip(x, z)) return NaN
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b)
    const l = rest[i], r = rest[i + 1], s = rest[i + w], t = rest[i + w + 1]
    if (!(min(l, r, s, t) > 0 && Math.max(l, r, s, t) <= falls.y)) return NaN
    return interpolate(l, r, s, t, a - floor(a), b - floor(b))
  }
  function level(x, z, base) {
    if (!inside(x, z)) return base
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b), u = a - floor(a), v = b - floor(b)
    let surface = interpolate(rest[i] + height[i], rest[i + 1] + height[i + 1],
      rest[i + w] + height[i + w], rest[i + w + 1] + height[i + w + 1], u, v)
    if (!surface) return base
    // Keep the two water levels separate even within one filter footprint.
    if (lip(x, z))
      surface = falls.y + (x < falls.x ? 0 : falls.drop + .058 * (x - falls.x))
    return base + (surface - base) * smooth(16.4, 17.5, z)
  }
  function splash(x, z, power) {
    if (x >= falls.x) return cascade.disturb(x, z, power)
    if (x < x0 || z < z0 || z >= z0 + h * dx) return
    const i = pixel(x, z)
    if (rest[i] !== falls.y || column[i] < .02) return
    const impulse = min(1, power) * .003
    for (const j of [i - 1, i + 1, i - w, i + w])
      if (column[j] > .008 && rest[j] === falls.y) {
        speed[j] += impulse
        speed[i] -= impulse
      }
  }
  const creek = { advance, reset, level, sectionRest, sectionRange, splash, cascade, contactPose: null }
  return creek
}

// Height is unsigned in eighths of a millimetre. Blue holds the signed
// resting column for refracted light and wake propagation, alpha holds air.
export const creekGLSL = `
bool inCreekChart(vec2 p){
 return p.y>16.4 && p.y<${z0 + h * dx - dx} && p.x>${x0 + dx} && p.x<${x0 + w * dx - dx};
}
vec2 creekTexel(vec2 p){
 return (p-vec2(${x0}.,${z0}.))*${ppm}+vec2(0.,${top}.);
}
vec4 creekCell(vec2 p){
 return textureLod(poolMap,creekTexel(p)/vec2(textureSize(poolMap,0)),0.);
}
float creekHeight(vec4 cell,vec2 p){
 float h=dot(cell.rg,vec2(65280.,255.))/8192.;
 float run=p.x-${falls.x};
 if(abs(run)<.2 && abs(p.y-${falls.z}.)<1.)h=${falls.y}+(run<0.?0.:${falls.drop}+.058*run);
 return h;
}
vec2 creekFlow(vec2 p){
 vec2 at=(p-vec2(${x0}.,${z0}.))*${ppm / 2}+.25;
 return (textureLod(poolMap,(at+vec2(${w}.,${top}.))/vec2(textureSize(poolMap,0)),0.).rg*255.-128.)/80.;
}
`
