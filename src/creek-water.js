import { creekAt, falls, flight, jet, edges, landing, pool } from './jungle-creek.js'
import { land, clamp, smooth } from './coast.js'
import { markAtlas } from './shore-atlas.js'

// Between the coast surveys and the return films. The second, half-scale
// chart keeps the steady current distinct from particle and wave velocity.
export const creekTop = 576
const x0 = 3, z0 = 16, ppm = 6.4, top = creekTop, w = 112, h = 80
export const creekRows = top + h
const dx = 1 / ppm
const { max, min, floor, sin, exp, abs } = Math
const pixel = (x, z) => floor((x - x0) * ppm) + w * floor((z - z0) * ppm)
const west = 6, south = 18, width = 10, span = 8
const left = floor((west - x0) * ppm), bottom = floor((south - z0) * ppm)
let chart
function survey() {
  if (chart) return chart
  const rest = new Float32Array(w * h), column = new Float32Array(w * h)
  const flow = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = x0 + (i + .5) * dx, z = z0 + (j + .5) * dx
      const c = creekAt(x, z)
      if (!c || c.bank > 1.25) continue
      const k = i + w * j
      rest[k] = c.level
      column[k] = c.level - land(x, z)
      if (!(i % 2 || j % 2)) {
        const f = 2 * i + w * j
        flow[f] = Math.round(128 + c.vx * 80)
        flow[f + 1] = Math.round(128 + c.vz * 80)
      }
    }
  }
  return chart = { rest, column, flow }
}

// The bends carry the prescribed spring discharge. Only the plunge pool
// needs a second, time-dependent solve. Advance deviations from its rest
// head, so injecting a pressure pulse never adds a steady rise in level.
export function creekWater(atlas) {
  const { rest, column, flow } = survey()
  const { width: stride, data } = atlas.image
  if (stride < w * 1.5 || atlas.image.height < creekRows) throw Error('Creek exceeds water atlas')
  const cells = [], sources = []
  const speed = new Float32Array(w * h), height = new Float32Array(w * h)
  const foam = new Float32Array(w * h)
  const dt = 1 / 40
  const columns = Math.ceil(width * ppm), rows = Math.ceil(span * ppm)
  const patch = new Uint8Array(columns * rows * 4)
  const lines = Array.from({ length: rows }, (_, j) => {
    const start = 4 * ((top + bottom + j) * stride + left)
    return data.subarray(start, start + 4 * columns)
  })
  let last
  function pack(i) {
    const a = 4 * ((top + floor(i / w)) * stride + i % w)
    const word = Math.round((rest[i] + height[i]) * 8192)
    data[a] = word >> 8
    data[a + 1] = word & 255
    data[a + 2] = Math.round(clamp((column[i] + .52) / 3.2) * 255)
    data[a + 3] = Math.round(foam[i] * 255)
  }
  for (let j = 0; j < h; j++) {
    if (j < h / 2) data.set(flow.subarray(j * 2 * w, (j + 1) * 2 * w), 4 * ((top + j) * stride + w))
    for (let k = j * w; k < (j + 1) * w; k++) {
      if (!rest[k]) continue
      pack(k)
      if (rest[k] !== falls.y || column[k] <= .008) continue
      const x = x0 + (k % w + .5) * dx, z = z0 + (j + .5) * dx
      // Finite-depth dispersion at a dominant wavelength of ~0.9 m.
      // Courant <= 0.19. Reflect on dry edges, dissipate over gravel.
      const c2 = 9.81 / 7 * Math.tanh(7 * column[k])
      const link = (n) => column[n] > .008 && rest[n] === falls.y ? n : k
      cells.push({ k, l: link(k-1), r: link(k+1), b: link(k-w), t: link(k+w),
        gain: c2 * (dt * ppm) ** 2, drag: .987 - .15 * (1 - smooth(.015, .24, column[k])) })
      const u = landing - x, v = z - falls.z
      if (abs(u) < .6 && abs(v) < 1.03) {
        // Follow the four contracting jets into the pool. The impact
        // footprint is narrower on the two slow, thin outer strands.
        const fraction = clamp(v / falls.width, -.5, .5)
        let lane = 0
        while (fraction > edges[lane + 1]) lane++
        const side = 2 * (fraction - edges[lane]) / (edges[lane + 1] - edges[lane]) - 1
        const hit = jet(lane, side, flight)
        const distance = (hit.x - x) ** 2 + (hit.z - z) ** 2
        const load = hit.speed / falls.speed
        const weight = load * exp(-distance / (.045 * load)) * smooth(1, .52, abs(v))
        sources.push({ k, v: hit.across, weight })
      }
    }
  }
  function update(time) {
    for (const { k, l, r, b, t, gain, drag } of cells) {
      const laplace = height[l] + height[r] + height[b] + height[t] - 4 * height[k]
      speed[k] = speed[k] * drag + laplace * gain
      // Sweep from the outlet toward the falls. The neighbouring air
      // sample to the right still belongs to the previous time step.
      foam[k] = (.87 * foam[k] + .13 * foam[r]) * .943
    }
    const launch = time - flight
    for (const { k, v, weight } of sources) {
      const pulse = sin(8.7 * launch + 8 * v) + .73 * sin(13.4 * launch - 4 * v) +
        .5 * sin(11.1 * launch + 2 * v) + .24 * sin(14.7 * launch + 23 * v)
      speed[k] += .0014 * pulse * weight
      foam[k] = min(1, foam[k] + weight * (.13 + .049 * pulse))
    }
    for (const { k } of cells) height[k] += speed[k]
  }
  function publish() {
    for (const { k } of cells) pack(k)
    // Upload contiguous rows without the unused atlas columns between them.
    for (let j = 0; j < rows; j++) patch.set(lines[j], 4 * columns * j)
    markAtlas(atlas, left, top + bottom, columns, rows, patch)
  }
  function reset() {
    if (last === undefined) return
    for (const { k } of cells) height[k] = speed[k] = foam[k] = 0
    last = undefined
    publish()
  }
  function advance(t, player) {
    if (!player || (player.x - pool.x) ** 2 + (player.z - pool.z) ** 2 > 16 ** 2) return
    const tick = floor(t / dt + 1e-6)
    if (tick < last || tick - last > 8) reset()
    if (tick === last) return
    last ??= tick - 8
    while (last < tick) update(++last * dt)
    publish()
  }
  function level(x, z, base) {
    if (x < x0 + dx || x > x0 + w * dx - dx || z < z0 + dx || z > z0 + h * dx - dx) return base
    const a = (x - x0) * ppm - .5, b = (z - z0) * ppm - .5
    const i = floor(a) + w * floor(b), u = a - floor(a), v = b - floor(b)
    const y = k => rest[k] + height[k]
    let surface = ((1 - u) * y(i) + u * y(i + 1)) * (1 - v) +
      ((1 - u) * y(i + w) + u * y(i + w + 1)) * v
    if (!surface) return base
    // Keep the two water levels separate even within one filter footprint.
    if (abs(x - falls.x) < .2 && abs(z - falls.z) < 1)
      surface = falls.y + (x < falls.x ? 0 : falls.drop + .058 * (x - falls.x))
    return base + (surface - base) * smooth(16.4, 17.5, z)
  }
  function splash(x, z, power) {
    if (x < west || x >= falls.x || z < south || z >= south + span) return
    const i = pixel(x, z)
    if (rest[i] !== falls.y || column[i] < .02) return
    const impulse = min(1, power) * .003
    for (const j of [i - 1, i + 1, i - w, i + w])
      if (column[j] > .008 && rest[j] === falls.y) {
        speed[j] += impulse
        speed[i] -= impulse
      }
  }
  return { advance, reset, level, splash }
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
