import { creekGLSL } from './creek-water.js'
import * as T from 'three'
import { incidentSea } from './incident-sea.js'
import { offshoreWind } from './sea-wind.js'
import { islandWaves, outerWave, islandWaveGLSL, islandOffset, fieldWidth } from './island-waves.js'
import { channelBounds } from './spring-layout.js'
import { longWave, setsGLSL, manualWave, writeSetClock } from './sets.js'
import { train, pathWidth, sandStart, sandBounds, poolBounds, seaGrid, swellBands, shortBands, shoreWindow } from './wave-layout.js'
import { land, smooth, clamp } from './coast.js'
// Reference plane waves for standalone physics, before the cove is loaded.
export const bands = [
  [0.149, 0.09, 1.035, 1.77, 0],
  [0.057, -0.248, 0.82, 1.31, 1.3],
  [0.032, 0.46, 1.62, 2.35, 0.7],
  [0.016, -0.91, 2.44, 3.18, 2.1],
  [0.009, 1.87, 3.34, 4.66, -0.2],
]
const { width: w, height: h, dx } = seaGrid
const trainLength = train.stride * h
let ca = 0,
  sa = 0,
  cb = 0,
  sb = 0
let field = null,
  stamp = NaN
const windClock = new Float64Array(4 * shortBands.length)
const wind = {}
const lateral = shortBands.map(([, x, z]) => x / Math.hypot(x, z))
const cs = new Float64Array(3),
  ss = new Float64Array(3)
// Two unused alpha lanes in the existing wave texture. In the cove,
// measure travel time back to the last flooded sill along each transect.
// A slow crest advancing over flat sand can be well past its supply even
// at modest elevations. Derive this once from the same arrival chart.
const heights = new Uint8Array(w * h)
const delays = new Uint8Array(w * h)
// Hold the incident lip height through each positive pulse. A breaking
// wave must remember its size even as its front flattens. Fill the unused
// alpha lane of the temporal atlas. Keep the CPU train contiguous with
// one wrap sample, so every interpolation can read its next neighbour.
const pulses = new Uint8Array(4 * (trainLength + 1))
function packTrain(bytes, seed) {
  const n = trainLength
  if (bytes.length === w * h * 9) incidentSea(pulses, seed)
  else {
    // Historical wave inputs for repeatable comparisons of the solver.
    for (let j = 0; j < n; j++) {
      const i = 9 * w * h + 3 * (j + Math.floor(j / train.stride))
      pulses[4 * j] = bytes[i]
      pulses[4 * j + 1] = bytes[i + 1]
      pulses[4 * j + 2] = bytes[i + 2]
    }
  }
  const lip = (j) => pulses[4 * ((j + n) % n) + 1] - 128
  // Cross-fade successive incident heights in the trough, across the
  // periodic seam too. The first sample can fall anywhere on a crest.
  const peaks = []
  // The rounded samples can form a short plateau partway up a face.
  // Take one maximum per positive excursion, starting in a trough.
  let origin = 0
  while (origin < n && lip(origin) > 0) origin++
  let peak = -1
  for (let i = origin; i <= origin + n; i++) {
    if (lip(i) > 0) {
      if (peak < 0 || lip(i) > lip(peak)) peak = i
    } else if (peak >= 0) {
      peaks.push(peak)
      peak = -1
    }
  }
  const envelope = new Uint8Array(n)
  for (let i = 0; i < peaks.length; i++) {
    const a = peaks[i],
      b = peaks[i + 1] ?? peaks[0] + n
    const start = lip(a),
      end = lip(b)
    for (let j = a; j < b; j++) {
      envelope[j % n] = Math.round(start + (end - start) * smooth(0.32, 0.64, (j - a) / (b - a)))
    }
  }
  for (let j = 0; j < n; j++) pulses[4 * j + 3] = envelope[j]
  pulses.copyWithin(4 * n, 0, 4)
}
let survey, seaSeed, fieldRevision = 0
export function setSwellField(bytes, seed = train.seed) {
  if (bytes && bytes.length !== w * h * 9 && bytes.length !== w * h * 12) throw Error('Incorrect swell field size')
  if (field !== bytes || seed !== seaSeed) fieldRevision++
  field = bytes
  if (!bytes || (survey === bytes && seed === seaSeed)) return
  packTrain(bytes, seed)
  seaSeed = seed
  if (survey === bytes) return
  survey = bytes
  for (let i = 0; i < w; i++) {
    const x = seaGrid.x + (i + 0.5) * dx
    let supply = 0
    for (let k = i; k < w * h; k += w) {
      const bed = land(x, seaGrid.z + (Math.floor(k / w) + 0.5) * dx)
      const at = 6 * w * h + k * 3
      const time = (256 * bytes[at] + bytes[at + 1]) / 3072
      if (bed < -0.055) supply = time
      heights[k] = Math.round(clamp((bed + 0.08) / 0.51) * 255)
      delays[k] = Math.round(clamp((time - supply) / 4) * 255)
    }
  }
}
export function installWaves(texture, seed) {
  const im = texture.image
  if (im.width !== w || (im.height !== h * 3 && im.height !== h * 4)) throw Error('Wrong wave atlas')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h * 3
  const ctx = canvas.getContext('2d')
  ctx.drawImage(im, 0, 0)
  const data = ctx.getImageData(0, 0, w, h * 3).data
  const b = new Uint8Array(w * h * 9)
  for (let j = 0, i = 0; j < b.length; j += 3, i += 4) {
    b[j] = data[i]
    b[j + 1] = data[i + 1]
    b[j + 2] = data[i + 2]
  }
  canvas.width = canvas.height = 1
  setSwellField(b, seed)
  if (fieldWidth !== w) throw Error('Wrong island wave width')
  const packed = new Uint8Array(w * (4 * h + w) * 4)
  packed.set(data)
  packWaveRows(packed, 12 * w * h)
  for (let i = 0; i < w * h; i++) {
    packed[4 * i + 3] = heights[i]
    packed[4 * (i + w * h) + 3] = delays[i]
  }
  packed.set(islandWaves(), 16 * w * h)
  const map = new T.DataTexture(packed, w, 4 * h + w)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}
function clock(t) {
  if (t === stamp) return
  stamp = t
  ca = Math.cos(0.49 * t)
  sa = Math.sin(0.49 * t)
  cb = Math.cos(-0.838 * t)
  sb = Math.sin(-0.838 * t)
  // Bake the envelope into the existing Wasm and JS phase pairs once
  // per step. The rise includes da/dt even at the top of a gusting wave.
  offshoreWind(t, wind)
  for (let i = 0; i < shortBands.length; i++) {
    const omega = shortBands[i][3],
      a = Math.cos(omega * t),
      b = Math.sin(omega * t),
      gain = wind.x + lateral[i] * wind.y,
      rate = wind.z + lateral[i] * wind.w
    windClock[4 * i] = gain * a
    windClock[4 * i + 1] = gain * b
    windClock[4 * i + 2] = rate * a - omega * gain * b
    windClock[4 * i + 3] = -rate * b - omega * gain * a
  }
  for (let k = 0; k < 3; k++) {
    const angle = t * swellBands[k][3]
    cs[k] = Math.cos(angle)
    ss[k] = Math.sin(angle)
  }
}
function interp(i, u, v) {
  const a = i + 3 * w
  return (
    (((field[i] - 128) * (1 - u) + (field[i + 3] - 128) * u) * (1 - v) +
      ((field[a] - 128) * (1 - u) + (field[a + 3] - 128) * u) * v) /
    80
  )
}
// Preserve the coast chart at indices 10–17. The first two wind phase
// pairs occupy 6–9, with the remaining pairs following the chart.
const windIndex = (i) => (i < 2 ? 6 : 14) + 2 * i
export const waveStride = windIndex(shortBands.length)
// Keep the final player impulse at the same offset in worker and native frames.
const setOffset = 21 + windClock.length
export const waveFrameLength = setOffset + 4 * 3
function surveyAt(a, k, u, v) {
  return ((1 - u) * a[k] + u * a[k + 1]) * (1 - v) + ((1 - u) * a[k + w] + u * a[k + w + 1]) * v
}
// Neighbour probes only need the arrival time, plus the three long
// phases inside the cove. Keep their rounding identical to a full cell.
const arrivalScratch = new Float32Array(18)
export function waveArrival(x, z, phases) {
  const out = phases ?? arrivalScratch
  const px = clamp((x - seaGrid.x) / dx - 0.5, 0, w - 1.001),
    pz = clamp((z - seaGrid.z) / dx - 0.5, 0, h - 1.001)
  const i = 3 * ((pz | 0) * w + (px | 0)),
    u = px % 1,
    v = pz % 1
  const edge = Math.min(24 - Math.abs(x), z + 12, 6 - z)
  const blend = smooth(0.3, 1.7, edge)
  const pathBlend = blend * (1 - smooth(14.5, 17.7, Math.abs(x)))
  const j = i + 6 * w * h
  // Only a fully covered sample can skip the island bed. Blending
  // toward the offshore default here puts a second wave on dry sand.
  if (pathBlend === 1) out[10] = out[11] = out[16] = out[17] = 0
  else outerWave(x, z, out)
  const outside = out[10]
  const inner = (256 * interp(j, u, v) * 80 + interp(j + 1, u, v) * 80 + 32896) / 3072 - 4
  out[10] = outside + (inner - outside) * pathBlend
  if (!phases) return out[10]
  for (let k = 0; k < 3; k++) {
    const [a, kx, kz, , phase] = swellBands[k],
      p = kx * x + kz * z + phase
    out[k] = a * (interp(i + k, u, v) * blend + (blend === 1 ? 0 : (1 - blend) * Math.sin(p)))
    out[k + 3] =
      a * (interp(i + 3 * w * h + k, u, v) * blend + (blend === 1 ? 0 : (1 - blend) * Math.cos(p)))
  }
  if (pathBlend > 0) {
    const bed = surveyAt(heights, i / 3, u, v) * 0.002 - 0.08
    const lag = surveyAt(delays, i / 3, u, v) * (4 / 255)
    out[16] += (bed - out[16]) * pathBlend
    out[17] += (lag - out[17]) * pathBlend
  }
  out[11] = out[11] * (1 - pathBlend) + (pathBlend * (128 + 80 * interp(j + 2, u, v))) / 255
  return out[10]
}
export function coefficients(x, z, out = new Float32Array(waveStride)) {
  waveArrival(x, z, out)
  const exposure = 1 - 0.75 * smooth(0.3, 1, out[11])
  for (let i = 0; i < shortBands.length; i++) {
    const b = shortBands[i],
      phase = b[1] * x + b[2] * z + b[4],
      k = windIndex(i)
    out[k] = exposure * b[0] * Math.sin(phase)
    out[k + 1] = exposure * b[0] * Math.cos(phase)
  }
  const tau = train.advance - out[10]
  const along = x + smooth(16, 36, Math.abs(x)) * 12.6 * Math.sin(0.05 * z)
  const m = 0.462 * along + 0.49 * tau,
    n = 1.063 * along - 0.838 * tau
  out[12] = Math.sin(m)
  out[13] = Math.cos(m)
  out[14] = Math.sin(n)
  out[15] = Math.cos(n)
  return out
}
const scratch = new Float32Array(waveStride)
const setInfo = {}
export function cachedSample(x, z, out) {
  return field ? coefficients(x, z, out) : null
}
// Fixed material points reuse the exact Float32 coefficient calculation.
// Never cache the evolving wave height or the selected local water grid.
export function fixedTide(x, z) {
  let revision = -1, wave
  return (t) => {
    if (revision !== fieldRevision) {
      revision = fieldRevision
      wave = cachedSample(x, z)
    }
    return wave ? seaLevel(wave, t) : tide(x, z, t)
  }
}
// A group travels with its own timing and angle. Delay all three
// quantities together so a growing white rim never outruns the ridge.
function pulseIndex(whole) {
  return 4 * (whole - Math.floor(whole / trainLength) * trainLength)
}
export function seaLevel(coeff, t, extra) {
  clock(t)
  let y = 0,
    rate = 0
  for (let i = 0; i < 3; i++) {
    y += coeff[i] * cs[i] - coeff[i + 3] * ss[i]
    rate -= (coeff[i] * ss[i] + coeff[i + 3] * cs[i]) * swellBands[i][3]
  }
  const departure = t - coeff[10] + train.advance
  const m = coeff[12] * ca + coeff[13] * sa,
    n = coeff[14] * cb + coeff[15] * sb
  const shape = coeff[11]
  const gain = (0.95 + 0.22 * m - 0.15 * n) * (0.89 + 0.67 * shape)
  let stamp = (departure + 0.176 * m + 0.058 * n) * train.rate
  let whole = Math.floor(stamp),
    part = stamp - whole,
    k = pulseIndex(whole)
  const incident = (gain * (pulses[k + 3] + part * (pulses[k + 7] - pulses[k + 3]))) / 1024
  // A player swell can still carry water across a higher bank.
  const lag = coeff[16] <= -0.079
    ? 0
    : coeff[17] * (1 - smooth(0.92 * incident, 1.14 * incident + 0.005, coeff[16] - y))
  // The baked path has a minimum propagation speed over dry sand. After
  // the last flooded contour, launch a faster bore and lengthen the time
  // per metre as it climbs. Bound the adjustment beyond the swash zone.
  let held = 0,
    heldRate = 0
  if (lag > 0) {
    held = pulses[k + 1] + part * (pulses[k + 5] - pulses[k + 1])
    heldRate = pulses[k + 2] + part * (pulses[k + 6] - pulses[k + 2])
    const run = Math.min(1.8, lag)
    stamp += run * (0.53 + 0.31 * smooth(0.038, 0.145, incident) - 0.145 * run) * train.rate
    whole = Math.floor(stamp)
    part = stamp - whole
    k = pulseIndex(whole)
  }
  const broad = (pulses[k] + part * (pulses[k + 4] - pulses[k]) - 128) / 1024
  let face = pulses[k + 1] + part * (pulses[k + 5] - pulses[k + 1])
  let slope = pulses[k + 2] + part * (pulses[k + 6] - pulses[k + 2])
  // Keep some of the slower trailing water at the foot of the slope.
  // The tip can outrun its supply, while the base drains later.
  if (held > face) {
    const tail = 0.92 * smooth(0, 0.3, lag) * (1 - smooth(0.002, 0.105, coeff[16])) *
      smooth(0, 12, held - face)
    face += tail * (held - face)
    slope += tail * (heldRate - slope)
  }
  const lip = (face - 128) / 1024
  // Shoaling increases toward the shore. Taller crests pitch in deeper
  // water, while setup delays the fall. Shed the crest into a lower bore.
  const age = 6 * (shape - 0.929 + incident - 0.1) + lag - 2.5 * y
  const steep = smooth(-0.24, 0.04, age)
  // Convert part of the lost head into reach up the slope. The
  // depth correction below compresses that head into a thin film.
  const climb = smooth(-0.029, 0.091, coeff[16])
  const strength = 1 + 0.12 * steep - (0.53 - 0.38 * climb) * smooth(0.08, 0.73, age)
  const roll = strength * gain * (broad + (lip - broad) * shape)
  if (extra) {
    extra.rate = rate
    extra.background = y
    extra.breakAge = age
    extra.incident = incident
  }
  const info = extra || setInfo
  if (!extra) info.rate = 0
  const surge = longWave(departure + 0.067 * m, shape, n, info, coeff[17], manualWave(t))
  const swell = roll * info.trainWeight + surge
  if (extra) {
    extra.rate += (strength * gain * (slope - 128) * info.trainWeight) / 140 + roll * info.trainRate
    extra.swell = swell
  }
  let level = y + swell
  for (let i = 0; i < shortBands.length; i++) {
    const k = windIndex(i),
      s = coeff[k],
      c = coeff[k + 1]
    level += s * windClock[4 * i] - c * windClock[4 * i + 1]
    if (extra) extra.rate += s * windClock[4 * i + 2] + c * windClock[4 * i + 3]
  }
  // Drawdown acts on the whole water column. A trough and backwash
  // together can only remove the water still on the shelf. Ease off near
  // the intertidal contour so the moving wet edge is free to retreat.
  if (level < 0 && shape > 0.42 && coeff[16] < 0) {
    const shelf = smooth(0.42, 0.91, shape) * smooth(0, 0.055, -coeff[16])
    const depth = Math.max(0.025, -coeff[16])
    const response = depth / (depth - shelf * level)
    if (extra) {
      extra.rate *= response * response
      extra.swell *= response
    }
    return level * response
  }
  const d = level - coeff[16]
  if (coeff[16] <= 0) return level
  if (d <= 0) {
    if (extra) extra.swell = Math.min(0, swell)
    return level
  }
  const spent = Math.max(info.spent, 0.96 * smooth(0.05, 0.95, coeff[17]) * (1 - smooth(0, 0.1, surge)))
  const loss = spent * smooth(0, 0.06, coeff[16])
  const thin = 0.016 / (0.016 + d)
  const film = d * (1 - loss * (1 - thin))
  if (extra) {
    extra.rate *= 1 - loss * (1 - thin * thin)
    // On the beach the crest cannot be taller than the remaining
    // water. Counting bed elevation here re-lit a second lip on retreat.
    extra.swell = Math.min(swell, d) * (1 - loss * (1 - thin))
  }
  return coeff[16] + film
}
export function tide(x, z, t) {
  if (field) return seaLevel(coefficients(x, z, scratch), t)
  let y = 0
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i],
      s = Math.sin(b[1] * x + b[2] * z - b[3] * t + b[4])
    y += b[0] * (s + (i === 0 ? 0.24 * (2 * s * s - 1) : 0))
  }
  return y
}
export function breakerStrength(swell, rise, depth, bed) {
  const h = Math.min(0.15, swell) + 0.75 * Math.max(0, swell - 0.27)
  return (
    smooth(0.014, 0.065, swell) *
    smooth(-0.105, 0.14, rise) *
    smooth(0.014, 0.072, depth) *
    (1 - smooth(0.01 + 0.85 * h, 0.034 + 1.46 * h, Math.max(0, -bed)))
  )
}

const v3 = (i) => 'vec3(' + swellBands.map((b) => b[i].toFixed(6)).join(',') + ')'
// Two groups of four share their phase between displacement and rise.
function windGroup(start) {
  const group = shortBands.slice(start, start + 4)
  const v = (i) => 'vec4(' + group.map((b) => b[i].toFixed(10)).join(',') + ')'
  const cross = 'vec4(' + group.map((b, i) => (b[0] * lateral[start + i]).toFixed(10)).join(',') + ')'
  return `{
   vec4 phase=p.x*${v(1)}+p.y*${v(2)}+${v(4)}-tm*${v(3)};
   vec4 s=sin(phase),amp=${v(0)}*seaWind.x+${cross}*seaWind.y;
   ch+=dot(s,amp);
   if(motion)windRate+=dot(s,${v(0)}*seaWind.z+${cross}*seaWind.w)-dot(cos(phase),amp*${v(3)});
 }`
}
const vector = (x, y) => 'vec2(' + x.toFixed(7) + ',' + y.toFixed(7) + ')'
const waveUV = '(p+vec2(24.,12.))/vec2(48.,18.)'
const arrivalTime = '(p.y+12.)/3.15+.037*p.x'
export const gradientStep = 0.122
// Only the sea fragment needs to classify four taps at once. Leave a
// 3 mm rounding margin between the stencil and each blend boundary.
const gradientGuard = gradientStep + 0.003
const waveInputs = (prepared) => {
  const inside = (test) => prepared ? `interior=${test};` : ''
  return `
${setsGLSL}
const vec2 poolOffset=${vector(-poolBounds.left, -poolBounds.south)},poolSize=${vector(poolBounds.width, poolBounds.span)};
const vec2 sandOffset=${vector(-sandBounds.left, -sandBounds.south)},sandSize=${vector(sandBounds.width, sandBounds.span)};

uniform sampler2D waveMap,poolMap;
${creekGLSL}
uniform bool particleEffects;
uniform vec2 surfOrigin;
uniform vec4 seaWind;
const float springWidth=${channelBounds.width / channelBounds.dx}.;
const float springHeight=${channelBounds.span / channelBounds.dx}.;
const float sandStart=${sandStart}.,pathWidth=${pathWidth}.;
float basinScale(vec2 dims){
 return (dims.x-sandStart-pathWidth)/(3.*sandSize.x);
}
const vec2 windowSize=${vector(shoreWindow.width,shoreWindow.span)};
bool inWindow(vec2 p){
 vec2 d=p-surfOrigin;
 return min(min(d.x,d.y),min(windowSize.x-d.x,windowSize.y-d.y))>0.;
}
// A 60-cell square sits immediately above the fixed rock pool.
// The other two thirds of its first rows hold the motion fields.
vec2 windowUV(vec2 xy){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=basinScale(dims);
 return (xy*8.+vec2(0.,4.*poolSize.y*ppm))/dims;
}
${islandWaveGLSL(prepared)}

const vec2 springOrigin=${vector(channelBounds.left, channelBounds.south)};
float channelMix(vec2 p){
 // The complete join lies within the fully weighted lower survey.
 // Above it the channel mask must exclude dry banks and the east coast.
 if(p.y>=17.5){
   if(!inCreekChart(p))return 0.;
   return creekCell(p).r>0.?1.:0.;
 }
 vec2 a=p-springOrigin,b=${vector(channelBounds.width, channelBounds.span)}-a;
 return smoothstep(-4.48,-1.3,p.y+3.*smoothstep(8.15,13.,p.x))*smoothstep(.0,1.18,min(min(a.x,b.x),b.y));
}
vec4 springAt(vec2 p){
 // channelMix already chose the codec. Select one address before sampling.
 vec2 dims=vec2(textureSize(poolMap,0));
 vec2 at=clamp((p-springOrigin)/${channelBounds.dx},vec2(.5),vec2(springWidth-.5,springHeight-.5));
 at=p.y>=17.5?creekTexel(p):at+vec2(dims.x-springWidth,0.);
 vec4 cell=textureLod(poolMap,at/dims,0.);
 if(p.y>=17.5)cell.b=1.;
 return cell;
}
float channelLevel(vec2 p,vec4 cell,float height){
 if(p.y>=17.5)return creekHeight(cell,p);
 if(p.y<=16.4)return height;
 vec4 chart=creekCell(p);
 return chart.r>0.?mix(height,creekHeight(chart,p),smoothstep(16.4,17.5,p.y)):height;
}
vec2 basinUV(vec2 xy,bool sand){
 vec2 dims=vec2(textureSize(poolMap,0));
 float ppm=basinScale(dims);
 return (xy*vec2(3.,4.)*ppm+vec2(sand?sandStart:0.,0.))/dims;
}
bool sandy(vec2 p){return p.x>=-sandOffset.x || inWindow(p);}
float poolMix(vec2 p${prepared ? ',out bool interior' : ''}){
 ${inside('false')}
 vec2 inner=windowSize*.5-abs(p-surfOrigin-windowSize*.5);
 float fade=min(inner.x,inner.y);
 if(fade>0.){
   ${inside(`fade>${shoreWindow.feather}+${gradientGuard}`)}
   return smoothstep(${shoreWindow.outer},${shoreWindow.feather},fade);
 }
 bool s=sandy(p);
 vec2 a=p+(s?sandOffset:poolOffset),b=(s?sandSize:poolSize)-a;
 float margin=min(min(a.x,a.y),min(b.x,b.y));
 if(margin<=0.)return 0.;
 if(s){
   if(p.y<=0.){
     ${inside(`margin>${sandBounds.feather}+${gradientGuard}`)}
     return smoothstep(${sandBounds.outer},${sandBounds.feather},margin);
   }
   vec2 width=vec2(${sandBounds.feather})+vec2(${sandBounds.taper}*p.y*p.y,0.);
   ${inside(`all(greaterThan(min(a,b),width+${gradientGuard}))`)}
   vec2 w=smoothstep(vec2(${sandBounds.outer}),width,min(a,b));
   return w.x*w.y;
 }
 float bend=.8+.14*cos(1.96*p.x+1.53*p.y)+.08*sin(2.53*p.y-.62*p.x);
 vec2 mask=smoothstep(vec2(${poolBounds.outer}),vec2(${poolBounds.feather})+vec2(.45,.31),min(a,b)*bend);
 return mask.x*mask.y;
}
${prepared ? 'float poolMix(vec2 p){bool interior;return poolMix(p,interior);}' : ''}
vec4 basin(vec2 p){
 if(inWindow(p))return textureLod(poolMap,windowUV(p-surfOrigin),0.);
 bool s=sandy(p);
 vec2 xy=(p+(s?sandOffset:poolOffset))/vec2(3.,4.);
 return textureLod(poolMap,basinUV(xy,s),0.);
}
vec2 beachUV(vec2 p,float tile){
 if(inWindow(p))return windowUV(p-surfOrigin+vec2(tile*windowSize.x,0.));
 return basinUV((p+sandOffset+vec2(tile*sandSize.x,0.))/vec2(3.,4.),true);
}
vec3 surfMotion(vec2 p){
 vec4 q=textureLod(poolMap,beachUV(p,1.),0.);
 return vec3(.5*q.r,(dot(q.ga,vec2(65280.,255.))-32768.)/16384.,q.b);
}
// A perturbed lookup belongs to the same physical patch as the base
// point. Clamp within that patch's texels instead of selecting a different
// atlas rectangle when a wave or a wake nudges the sampling coordinates.
vec4 raftFieldAt(vec2 p,vec2 offset){
 if(!particleEffects)return vec4(0.);
 if(inWindow(p)){
   vec2 uv=clamp(3.*(p-surfOrigin+offset),vec2(.0625),3.*windowSize-.0625);
   return textureLod(poolMap,windowUV(uv+vec2(0.,windowSize.y)),0.);
 }
 bool s=sandy(p);
 vec2 span=s?sandSize:poolSize;
 float texel=.5/basinScale(vec2(textureSize(poolMap,0)));
 vec2 uv=clamp(p+(s?sandOffset:poolOffset)+offset,vec2(texel/3.),span-texel/3.);
 vec2 xy=uv*vec2(1.,.75)+vec2(0.,span.y*.25);
 return textureLod(poolMap,basinUV(xy,s),0.);
}
vec4 raftField(vec2 p){return raftFieldAt(p,vec2(0.));}
vec4 trainAt(float frame){
 float row=floor(frame/${train.stride}.);
 vec2 coord=vec2(frame-row*${train.stride}.,mod(row,${h}.)+${3 * h}.);
 return textureLod(waveMap,(coord+.5)/vec2(textureSize(waveMap,0)),0.)*255.-vec4(128.,128.,128.,0.);
}
`
}

// Both stencils use the same priority, addresses and packed height.
// Only the centre sample needs the transported velocity and foam.
const localWeight = 'channel>0.?channel:poolMix(p)'
const localCell = 'channel>0.?springAt(p):basin(p)'
const localElevation = 'dot(cell.rg,vec2(65280.,255.))/32768.-1.'
const localSample = `
 float channel=channelMix(p);
 float weight=${localWeight};
 vec3 local=vec3(0.);
 if(weight>0.){
   vec4 cell=${localCell};
   local.x=${localElevation};
   if(channel>0.)local.x=channelLevel(p,cell,local.x);
   if(motion && channel==0. && sandy(p)){
     local.yz=surfMotion(p).xy;
     foam=vec3(cell.ba,1.)*weight;
   }
   if(weight==1.)return local;
 }`

const incidentSample = (prepared) => `
 float edge=min(24.-abs(p.x),min(12.+p.y,6.-p.y));
 float tile=smoothstep(.3,1.7,edge);
 vec3 a,b;
 float pathBlend=tile*(1.-smoothstep(14.5,17.7,abs(p.x)));
 float shoal=0.;
 vec2 supply=vec2(-1.,0.);
 if(pathBlend<1. && abs(p.x)<63. && p.y>-43. && p.y<83.){
   vec4 chart=${prepared ? 'islandPathAt(coords.zw)' : 'islandPath(p)'};
   arrival=dot(chart.rg,vec2(65280.,255.))*(64./65535.)-16.;
   shoal=chart.b;
   float bed=7.*chart.a-6.;
   supply=vec2(bed,max(0.,6.*(bed+.055)));
 }
 if(tile>0.){
   float part=${h}./float(textureSize(waveMap,0).y);
   vec2 uv=st*vec2(1.,part);
   vec4 bandA=textureLod(waveMap,uv,.0),bandB=textureLod(waveMap,uv+vec2(.0,part),.0);
   a=(bandA.rgb*255.-128.)/80.;
   b=(bandB.rgb*255.-128.)/80.;
   supply=mix(supply,vec2(bandA.a*.51-.08,bandB.a*4.),pathBlend);
   vec3 path=textureLod(waveMap,uv+vec2(.0,2.*part),.0).rgb;
   arrival=mix(arrival,dot(path.rg,vec2(65280.,255.))/3072.-4.,pathBlend);
   shoal=mix(shoal,path.b,pathBlend);
 }else{a=vec3(0.);b=vec3(0.);}
 if(tile<1.){
   vec3 phase=p.x*${v3(1)}+p.y*${v3(2)}+${v3(4)};
   a=mix(sin(phase),a,tile);
   b=mix(cos(phase),b,tile);
 }
 vec3 omega=${v3(3)},theta=tm*omega;
 vec3 co=cos(theta)*${v3(0)},si=sin(theta)*${v3(0)};
 float h=dot(a,co)-dot(b,si);
 float r=motion?-dot(a*si+b*co,omega):0.;
 float ch=0.,windRate=0.;
 ${windGroup(0)}
 ${windGroup(4)}
 float exposure=1.-.75*smoothstep(.3,1.,shoal);
 ch*=exposure;
 r+=windRate*exposure;
 float tau=tm-arrival+${train.advance};
 float along=p.x+smoothstep(16.,36.,abs(p.x))*12.6*sin(.05*p.y);
 vec2 meander=sin(vec2(.462,1.063)*along+vec2(.49,-.838)*tau);
 float frame=(tau+dot(meander,vec2(.176,.058)))*${train.rate}.;
 vec4 line=trainAt(frame);
 float gain=(.95+dot(meander,vec2(.22,-.15)))*(.89+.67*shoal);
 float incident=gain*line.a/1024.;
 float lag=supply.x<=-.079?0.:supply.y*(1.-smoothstep(.92*incident,1.14*incident+.005,supply.x-h));
 if(lag>0.){
   vec2 held=line.gb;
   float run=min(1.8,lag);
   line=trainAt(frame+run*(.53+.31*smoothstep(.038,.145,incident)-.145*run)*${train.rate}.);
   float tail=.92*smoothstep(.0,.3,lag)*(1.-smoothstep(.002,.105,supply.x))*smoothstep(.0,12.,held.x-line.g);
   line.gb=mix(line.gb,held,tail);
 }
 float age=6.*(shoal-.929+incident-.1)+lag-2.5*h;
 float climb=smoothstep(-.029,.091,supply.x);
 gain*=1.+.12*smoothstep(-.24,.04,age)-(.53-.38*climb)*smoothstep(.08,.73,age);
 vec2 body=gain*vec2(mix(line.r,line.g,shoal)/1024.,line.b/140.);
 vec3 setWave=longWave(tau+.067*meander.x,shoal,meander.y,supply.y,body);
 float roller=body.x+setWave.x;
 vec3 raw=vec3(h+roller+ch,roller,r+body.y+setWave.y);
 if(raw.x<0. && shoal>.42 && supply.x<0.){
   float shelf=smoothstep(.42,.91,shoal)*smoothstep(.0,.055,-supply.x);
   float depth=max(.025,-supply.x);
   float response=depth/(depth-shelf*raw.x);
   raw*=vec3(response,response,response*response);
 }
 float d=raw.x-supply.x;
 if(supply.x>0.)raw.y=min(raw.y,max(0.,d));
 if(d>0. && supply.x>0.){
   float spent=max(setWave.z,.96*smoothstep(.05,.95,supply.y)*(1.-smoothstep(.0,.1,setWave.x)));
   float loss=spent*smoothstep(.0,.06,supply.x);
   float thin=.016/(.016+d);
   raw.x=supply.x+d*(1.-loss*(1.-thin));
   raw.yz*=1.-loss*(1.-vec2(thin,thin*thin));
 }
 return mix(raw,local,weight);`

const breakerGLSL = `
float breakerStrength(vec3 pulse,float column,float bed){
 float h=min(.15,pulse.y)+.75*max(0.,pulse.y-.27);
 return smoothstep(.014,.065,pulse.y)*smoothstep(-.105,.14,pulse.z)*smoothstep(.014,.072,column)*(1.-smoothstep(.01+.85*h,.034+1.46*h,max(0.,-bed)));
}
`

export const wavesGLSL = waveInputs(false) + `
// The four slope taps need height only. A literal motion flag allows
// the compiler to omit the eight wind cosines and the transported velocity
// read at those taps, while keeping one formula for every height.
vec3 waveSample(vec2 p,float tm,out float arrival,bool motion,out vec3 foam){
 foam=vec3(0.);
 arrival=${arrivalTime};
 ${localSample}
 vec2 st=${waveUV};
 ${incidentSample(false)}
}
vec3 travellingPulse(vec2 p,float tm,out float arrival){
 vec3 foam;
 return waveSample(p,tm,arrival,true,foam);
}
float seaHeight(vec2 p,float tm){
 float arrival;
 vec3 foam;
 return waveSample(p,tm,arrival,false,foam).x;
}
vec3 seaPulse(vec2 p,float tm){
 float arrival;
 return travellingPulse(p,tm,arrival);
}
vec2 surfaceGradient(vec2 p,float tm,float center,float forward){
 const vec2 dx=vec2(${gradientStep},0.);
 vec2 plus=vec2(seaHeight(p+dx,tm),seaHeight(p+dx.yx,tm));
 plus.x=brinkTap(p,p.x+dx.x,plus.x);
 vec2 slope=(plus-center)/${gradientStep};
 if(forward>=1.)return slope;
 vec2 minus=vec2(seaHeight(p-dx,tm),seaHeight(p-dx.yx,tm));
 minus.x=brinkTap(p,p.x-dx.x,minus.x);
 vec2 centered=(plus-minus)/${2 * gradientStep};
 return forward>0.?mix(centered,slope,forward):centered;
}
vec2 seaGradient(vec2 p,float tm){
 return surfaceGradient(p,tm,0.,0.);
}` + breakerGLSL

// The caustic projector also needs the spring's salinity at its centre.
// In the upper creek the channel mask and height come from one chart
// texel, and the existing spring codec defines its salinity as one.
// Keep the same local/incident blend outside that chart, including a
// dry chart cell and the 16.4–17.5 m lower join. The other consumers
// retain their existing wave path.
export const projectorWavesGLSL = waveInputs(false) + `
vec3 projectorWave(vec2 p,float tm,bool motion,out vec3 foam,out float channel,out float salinity){
 foam=vec3(0.);
 channel=0.;
 salinity=0.;
 float arrival=${arrivalTime};
 if(p.y>=17.5){
   if(inCreekChart(p)){
     vec4 chart=creekCell(p);
     if(chart.r>0.){
       channel=1.;
       salinity=1.;
       return vec3(creekHeight(chart,p),0.,0.);
     }
   }
 }else channel=channelMix(p);
 float weight=${localWeight};
 vec3 local=vec3(0.);
 if(weight>0.){
   vec4 cell=${localCell};
   local.x=${localElevation};
   if(channel>0.){
     local.x=channelLevel(p,cell,local.x);
     salinity=cell.b;
   }
   // The rock basin has the same two air channels as the beach. Only
   // the extra rise/crest tile is sand-specific. Never read past the pool.
   if(motion && channel==0.){
     if(sandy(p))local.yz=surfMotion(p).xy;
     foam=vec3(cell.ba,1.)*weight;
   }
   if(weight==1.)return local;
 }
 vec2 st=${waveUV};
 ${incidentSample(false)}
}
float projectorHeight(vec2 p,float tm){
 vec3 foam;
 float channel,salinity;
 return projectorWave(p,tm,false,foam,channel,salinity).x;
}
vec2 projectorGradient(vec2 p,float tm){
 const vec2 dx=vec2(${gradientStep},0.);
 vec2 plus=vec2(projectorHeight(p+dx,tm),projectorHeight(p+dx.yx,tm));
 vec2 minus=vec2(projectorHeight(p-dx,tm),projectorHeight(p-dx.yx,tm));
 plus.x=brinkTap(p,p.x+dx.x,plus.x);
 minus.x=brinkTap(p,p.x-dx.x,minus.x);
 return (plus-minus)/${2 * gradientStep};
}` + breakerGLSL

// Only the ocean fragment needs four centred heights every time. Keep
// the original four local taps and a single call site for the incident
// wave train. A partial weight still evaluates both models at that tap.
export const seaFragmentWavesGLSL = waveInputs(true) + `
float shoreWeight(vec2 p,out float channel){
 channel=channelMix(p);
 return ${localWeight};
}
float localHeight(vec2 p,float channel,float weight){
 if(weight<=0.)return 0.;
 vec4 cell=${localCell};
 float height=${localElevation};
 return channel>0.?channelLevel(p,cell,height):height;
}
vec3 mixWave(vec2 p,float tm,float height,float weight,vec4 coords){
 const bool motion=false;
 vec3 local=vec3(height,0.,0.);
 float arrival=${arrivalTime};
 vec2 st=coords.xy;
 ${incidentSample(true)}
}
vec4 coordsAt(vec2 p){
 return vec4(${waveUV},${islandOffset});
}
vec2 surfaceGradient(vec2 p,float tm,bool interior){
 const vec2 dx=vec2(${gradientStep},0.);
 vec4 weight=vec4(1.),channels=vec4(0.);
 // The moving window cannot overlap a fixed basin or the spring. On
 // sand a z step changes the tapered width by less than one step, so
 // the centre clearance covers all four axial neighbours.
 if(!interior){
   vec2 taps[4]=vec2[4](p+dx,p+dx.yx,p-dx,p-dx.yx);
   for(int j=0;j<4;j++){
     float c;
     float w=shoreWeight(taps[j],c);
     weight=vec4(weight.yzw,w);
     channels=vec4(channels.yzw,c);
   }
 }
 // Keep the original height expressions outside the loop. Changing
 // address arithmetic can change f32 rounding at transitions.
 vec4 heights;
 heights.x=localHeight(p+dx,channels.x,weight.x);
 heights.y=localHeight(p+dx.yx,channels.y,weight.y);
 heights.z=localHeight(p-dx,channels.z,weight.z);
 heights.w=localHeight(p-dx.yx,channels.w,weight.w);
 if(any(notEqual(weight,vec4(1.)))){
   // Prepare both map addresses at the original positions. Computing
   // them inside the loop changed f32 rounding at the inlet and offshore.
   vec4 coords[4]=vec4[4](coordsAt(p+dx),coordsAt(p+dx.yx),coordsAt(p-dx),coordsAt(p-dx.yx));
   vec2 offset=dx;
   for(int i=0;i<4;i++){
     float h=heights.x;
     if(weight.x!=1.)h=mixWave(p+offset,tm,h,weight.x,coords[i]).x;
     // Rotate in +x, +z, -x, -z order. Four turns restore the original lanes.
     heights=vec4(heights.yzw,h);
     weight=weight.yzwx;
     offset=vec2(-offset.y,offset.x);
   }
 }
 heights.x=brinkTap(p,p.x+dx.x,heights.x);
 heights.z=brinkTap(p,p.x-dx.x,heights.z);
 return (heights.xy-heights.zw)/${2 * gradientStep};
}` + breakerGLSL

export function waveTrain() {
  return field && pulses
}
// GPU interpolation needs a duplicate at each row seam, including the
// last-to-first wrap. Expand once when building the shared wave atlas.
export function packWaveRows(target, offset) {
  for (let row = 0; row < h; row++) {
    const start = 4 * row * train.stride
    target.set(pulses.subarray(start, start + 4 * w), offset + row * 4 * w)
  }
}
export function waveClock(t, f) {
  clock(t)
  f[0] = t
  f[1] = ca
  f[2] = sa
  f[3] = cb
  f[4] = sb
  f.set(windClock, 21)
  f.set(cs, 9)
  f.set(ss, 12)
  for (let i = 0; i < 3; i++) f[15 + i] = swellBands[i][3]
  f[18] = train.advance
  f[19] = train.rate
  f[20] = trainLength
  writeSetClock(t, f, setOffset)
}
