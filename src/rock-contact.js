import {
  pages, layered, pageIndex, surveyDistance, surveyLayerIndex, uploadPage, markRows, shoreLookupGLSL,
} from './shore-pages.js'
// Temporary current and long-lived pore water are separate. Height bands
// keep a wet ledge above a receding wave without coloring the entire mesh.
import * as T from 'three'
import { clamp, smooth } from './coast.js'

// The packed shore rate is signed metres per second. A steady current
// can wet a face and carry foam without throwing new water into the air.
export const minRise = 0.035,
  fullRise = 0.11
export function surfaceRise(signal, i) {
  return (signal[4 * i + 3] - 128) / 252
}
export function impactLoad(rise) {
  return smooth(minRise, fullRise, rise)
}

const layers = 6
export class ContactHistory {
  constructor(w, h, count = 1) {
    this.pages = count
    this.w = w
    this.h = h
    this.signal = new Uint8Array(w * h * 4)
    this.forcing = layered(this.signal, w, h, count)
    this.active = new Uint8Array(w * h)
    this.dose = new Float32Array(w * h * layers * 2)
    this.bytes = new Uint8Array(this.dose.length)
    // Two [left, top, right, bottom) rectangles per wetness layer.
    // The native solver writes the same layout in place.
    this.changed = new Int32Array(8 * count * layers)
    this.wet = layered(this.bytes, w, h * layers, count * layers, T.RGFormat)
    for (const tex of [this.forcing, this.wet]) {
      tex.minFilter = tex.magFilter = T.LinearFilter
      tex.needsUpdate = true
    }
    this.reset()
  }
  // Expand each scanned column by a filtering margin. Only those cells
  // contribute to the stone material, so avoid integrating all six layers
  // over empty water, while retaining both sides of small sloping scans.
  survey(profile) {
    this.active.fill(0)
    const { w, h, ppm, bytes } = profile
    const rows = this.h / this.pages
    for (let layer = 0; layer < this.pages; layer++) {
      const { left, south, span } = pages[layer]
      const base = layer * rows * this.w
      for (let j = 0; j < h; j++) {
        const z = Math.floor(((profile.south + (j + 0.5) / ppm - south) * this.w) / span)
        if (z < 0 || z >= rows) continue
        for (let i = 0; i < w; i++) {
          if (!bytes[(j * w + i) * 2]) continue
          const x = Math.floor(((profile.left + (i + 0.5) / ppm - left) * this.w) / span)
          if (x < 0 || x >= this.w || this.active[base + z * this.w + x] === 2) continue
          for (let b = Math.max(0, z - 2); b <= Math.min(rows - 1, z + 2); b++)
            for (let a = Math.max(0, x - 2); a <= Math.min(this.w - 1, x + 2); a++)
              this.active[base + b * this.w + a] ||= 1
          this.active[base + z * this.w + x] = 2
        }
      }
    }
  }
  reset() {
    // Preserve the static seabed in B.
    for (let i = 0; i < this.signal.length; i += 4) {
      this.signal[i] = this.signal[i + 3] = 128
      this.signal[i + 1] = 0
    }
    this.bytes.fill(0)
    this.dose.fill(0)
    this.signalsDirty()
  }
  signalsDirty() {
    this.wet.clearLayerUpdates()
    this.forcing.clearLayerUpdates()
    this.wet.userData.resident = this.forcing.userData.resident = false
    this.wet.needsUpdate = this.forcing.needsUpdate = true
  }
  dispose() {
    this.wet.dispose()
    this.forcing.dispose()
  }
  // Time constants are in seconds. Water drains off the face into lower
  // bands within a second. The pores take many wave periods to dry out.
  coefficients(dt, rate) {
    this.step = Math.min(0.115, dt)
    this.retention = Math.exp((-dt * rate) / 33)
    this.film = Math.exp(-dt * 1.79)
    this.runoff = Math.min(0.48, 1 - this.film) * 0.76
  }
  begin(dt, rate, active) {
    this.coefficients(dt, rate)
    this.changed.fill(0)
    if (active) uploadPage(this.forcing, active)
    else this.signalsDirty()
  }
  // Upload only changes visible at RG8 precision. Pending bounds live
  // on the texture until a draw consumes them, even across missed frames.
  finish() {
    const { wet, changed } = this
    if (!wet.userData.resident) return
    let dirty = false
    for (let j = 0; j < changed.length; j += 4) {
      if (!changed[j + 2]) continue
      const x = changed[j]
      const y = changed[j + 1]
      markRows(wet, j >> 3, y, changed[j + 3] - y, x, changed[j + 2] - x, (j >> 2) & 1)
      dirty = true
    }
    if (dirty) wet.needsUpdate = true
  }
  filmIndex(x, y, z, page = this.pages === 1 ? 0 : pageIndex(x, z)) {
    const i = surveyLayerIndex(x, z, this.w, page)
    const band = Math.max(0, Math.round(y / 0.125))
    if (i < 0 || band >= layers) return -1
    return 2 * (i + band * this.h * this.w) + 1
  }
  splash(x, y, z, radius) {
    // One impact, viewed by both surveys only where stoneWater blends
    // them. A drainage outlet still reads one film via filmIndex.
    const d = this.pages === 1 ? -1 : surveyDistance(x, z)
    const ratio = clamp(radius * 26)
    for (let page = d >= .5 ? 1 : 0; page <= (d > -.5 ? 1 : 0); page++) {
      const j = this.filmIndex(x, y, z, page) - 1
      if (j < 0) continue
      // Impacts arriving after the worker snapshot belong to the next step.
      if (this.pendingSplashes) this.pendingSplashes.push(j, ratio)
      else this.deposit(j, ratio)
    }
  }
  deposit(j, ratio) {
    this.changedDoses?.add(j)
    this.dose[j] += ratio * 0.23 * (1 - this.dose[j])
    this.dose[j + 1] += ratio * (1 - this.dose[j + 1])
  }
  soak(i, level, drive, rise, water) {
    const stride = this.w * this.h * 2
    const rows = this.h / this.pages
    const x = i % this.w
    const row = Math.floor(i / this.w) % rows
    // The wide beach narrows to the creek at z = 3 m. Match swash().
    const page = Math.floor(i / (this.w * rows))
    const split = page ? rows / 2 : (5 * rows) / 12
    const box = 8 * page + (row >= split ? 4 : 0)
    let drain = 0
    const reach = level + drive * (0.225 + 0.14 * smooth(0, 0.42, rise))
    const load = Math.min(1, this.step * 10)
    for (let band = layers - 1; band >= 0; --band) {
      const k = 2 * i + stride * band
      const y = band * 0.125
      const immersed = smooth(-0.046, 0.04, level - y) * water
      const spray = smooth(-0.14, 0.085, reach - y) * drive
      const touch = Math.max(immersed, spray)
      const run = this.dose[k + 1] * this.film + drain
      const skin = Math.min(1, run + (1 - run) * touch * load)
      const retained = this.dose[k] * this.retention
      const kdt = this.step * (1.59 * touch + 0.38 * skin)
      const dose = retained + ((1 - retained) * kdt) / (1 + 0.52 * kdt)
      drain = this.dose[k + 1] * this.runoff
      this.dose[k] = dose
      this.dose[k + 1] = skin
      const a = Math.round(255 * dose)
      const b = Math.round(255 * skin)
      if (this.bytes[k] === a && this.bytes[k + 1] === b) continue
      this.bytes[k] = a
      this.bytes[k + 1] = b
      const j = box + 8 * band * this.pages
      const r = this.changed
      if (!r[j + 2] || x < r[j]) r[j] = x
      if (!r[j + 3] || row < r[j + 1]) r[j + 1] = row
      if (x >= r[j + 2]) r[j + 2] = x + 1
      if (row >= r[j + 3]) r[j + 3] = row + 1
    }
  }
}
// Height profile through the scan triangles at the wavelet resolution.
// These are metre-space vertical spans, independent of camera visibility.
// At high water the smaller cobbles become submerged and stop reflecting.
export class StoneProfile {
  constructor(ppm, island = false) {
    this.outlets = []
    this.impacts = []
    this.ppm = ppm
    this.left = island ? -48 : -16
    this.south = island ? -30 : -11
    this.w = (island ? 96 : 32) * ppm
    this.h = (island ? 102 : 30) * ppm
    this.bytes = new Uint8Array(this.w * this.h * 2)
    this.texture = new T.DataTexture(this.bytes, this.w, this.h, T.RGFormat)
    this.texture.needsUpdate = true
  }
  register(paths, matrix, shade, ground, asset, scan) {
    const v = new T.Vector3(),
      n = new T.Vector3(),
      normal = new T.Matrix3().getNormalMatrix(matrix)
    const m = matrix.elements
    const width = Math.hypot(m[0], m[2])
    const limit = scan ? Math.min(8, Math.ceil(width * 2)) : 0
    const mouths = []
    for (const [x, y, z, angle, flow, distance] of paths) {
      if (m[13] >= .55 && mouths.length >= limit) break
      v.set(x, y, z).applyMatrix4(matrix)
      const rainOnly = v.y > .56 || m[13] >= .55
      if (!rainOnly && (
        v.y < .015 ||
        Math.abs(v.x) > -this.left - 0.1 ||
        v.z > this.south + this.h / this.ppm - 0.1 ||
        v.z < this.south + 0.1
      )) continue
      // The byte-height shore survey stops below the high shoulders.
      // Pick a few separated, convergent channels in bake order and
      // check clearance on the upright scan at the actual drop offset.
      const dx = Math.cos(angle), dz = Math.sin(angle)
      const catchesRain = mouths.length < limit && flow > .68 &&
        !mouths.some(a => (a.x - v.x) ** 2 + (a.z - v.z) ** 2 < .18 ** 2) &&
        scan.height(x + .026 * dx / width, z + .026 * dz / width) < y - .06 / m[5]
      if (rainOnly && !catchesRain) continue
      if (v.y < ground(v.x, v.z) + .025) continue
      n.set(dx, 0, dz).applyNormalMatrix(normal)
      const lip = {
        asset,
        rainOnly,
        catchesRain,
        x: v.x,
        y: v.y,
        z: v.z,
        dx: n.x,
        dz: n.z,
        flow,
        shade,
        phase: (2 * Math.PI * distance) / 0.164,
      }
      if (catchesRain) mouths.push(lip)
      this.outlets.push(lip)
    }
  }
  // Keep distant rock columns in small CPU tiles, independent of the
  // western runoff texture. Four metres divides evenly into the moving
  // surf grid, so no bed cell straddles the edge of a tile.
  captureCoast(geometry, matrix) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox.clone().applyMatrix4(matrix)
    if (min.y > .38 || max.y < -.5) return
    this.coast ??= new Map()
    const ppm = 16, w = 4 * ppm
    for (let j = Math.floor(min.z / 4); j <= Math.floor(max.z / 4); j++)
      for (let i = Math.floor(min.x / 4); i <= Math.floor(max.x / 4); i++) {
        const key = i + 1024 * j
        let tile = this.coast.get(key)
        if (!tile) {
          tile = { left: 4 * i, south: 4 * j, ppm, w, h: w, bytes: new Uint8Array(2 * w * w) }
          this.coast.set(key, tile)
        }
        this.raster(geometry, matrix, tile)
      }
  }
  capture(geometry, matrix) {
    const { w, h, ppm } = this
    const m = matrix.elements
    if (
      m[13] > 0.61 ||
      m[14] > this.south + h / ppm + 3 ||
      m[14] < this.south - 3 ||
      Math.abs(m[12]) > -this.left + 3
    )
      return
    this.raster(geometry, matrix, this)
  }
  raster(geometry, matrix, tile) {
    const { left, south, ppm, w, h, bytes } = tile
    const vertices = geometry.attributes.position,
      ix = geometry.index.array
    const v = new T.Vector3(),
      p = new Float32Array(3 * vertices.count)
    for (let i = 0; i < vertices.count; i++) {
      v.fromBufferAttribute(vertices, i).applyMatrix4(matrix)
      p[3 * i] = (v.x - left) * ppm - 0.5
      p[3 * i + 1] = v.y
      p[3 * i + 2] = (v.z - south) * ppm - 0.5
    }
    for (let i = 0; i < ix.length; i += 3) {
      const ia = ix[i] * 3,
        ib = ix[i + 1] * 3,
        ic = ix[i + 2] * 3
      const x = p[ia],
        z = p[ia + 2]
      const u = p[ib] - x,
        v = p[ib + 2] - z,
        r = p[ic] - x,
        s = p[ic + 2] - z
      const det = u * s - v * r
      if (Math.abs(det) < 1e-7) continue
      const left = Math.max(0, Math.ceil(x + Math.min(0, u, r)))
      const right = Math.min(w - 1, Math.floor(x + Math.max(0, u, r)))
      const top = Math.max(0, Math.ceil(z + Math.min(0, v, s)))
      const bottom = Math.min(h - 1, Math.floor(z + Math.max(0, v, s)))
      for (let row = top; row <= bottom; row++)
        for (let col = left; col <= right; col++) {
          const b = ((col - x) * s - (row - z) * r) / det
          const c = ((row - z) * u - (col - x) * v) / det
          if (b < 0 || c < 0 || b + c > 1) continue
          const y = p[ia + 1] * (1 - b - c) + p[ib + 1] * b + p[ic + 1] * c
          const height = Math.min(255, Math.max(1, 128 + Math.round(y * 254)))
          const k = 2 * (row * w + col)
          bytes[k] = bytes[k] ? Math.min(bytes[k], height) : height
          bytes[k + 1] = Math.max(bytes[k + 1], height)
        }
    }
  }
  surveyAt(x, z) {
    if (x < this.left + this.w / this.ppm) return this
    return this.coast?.get(Math.floor(x / 4) + 1024 * Math.floor(z / 4))
  }
  // The moving bed uses the mean displaced column. Both beach grids
  // also need the highest tip for the surface film between cell centres.
  bedAt(x, z, width, ground, peaks, index) {
    const tile = this.surveyAt(x, z)
    if (!tile) {
      if (peaks) peaks[index] = 0
      return ground
    }
    const { left, south, ppm, w, h, bytes } = tile
    const size = Math.round(width * ppm)
    const col = Math.round((x - left) * ppm - size / 2)
    const row = Math.round((z - south) * ppm - size / 2)
    let displaced = 0, peak = 0
    for (let j = Math.max(0, row); j < Math.min(h, row + size); j++) {
      for (let i = Math.max(0, col); i < Math.min(w, col + size); i++) {
        const k = 2 * (j * w + i)
        if (!bytes[k] || (bytes[k] - 128) / 254 >= 0.38) continue
        const height = Math.max(0, (bytes[k + 1] - 128) / 254 - ground)
        displaced += height
        peak = Math.max(peak, height)
      }
    }
    const average = displaced / (size * size)
    // A narrow tip can catch a skin of bubbles above the displaced
    // column. Ignore grazes and keep this maximum out of the water bed.
    if (peaks) peaks[index] = average > 0.006 && peak > 0.018 ? peak : 0
    return ground + average
  }
  at(x, z) {
    const tile = this.surveyAt(x, z)
    if (!tile) return null
    const { left, south, ppm, w, h, bytes } = tile
    const a = Math.floor((x - left) * ppm), b = Math.floor((z - south) * ppm)
    if (a < 0 || a >= w || b < 0 || b >= h) return null
    const j = 2 * (b * w + a)
    return bytes[j] ? [(bytes[j] - 128) / 254, (bytes[j + 1] - 128) / 254] : null
  }
}

export const saturationGLSL = `
#if defined(RUNOFF) || defined(LIMESTONE)
// Direct rain strikes upward faces first. Even a shaded rock receives
// throughfall. A wall can drain water collected higher on the same scan.
// Return wetting, mobile supply and the slower loss from sheltered pits.
vec3 stoneRain(float sky,float up,vec3 rainState){
 float caught=.42+.58*sat(sky);
 float exposed=smoothstep(-.38,.06,up)*caught;
 float directRain=rainState.x*exposed*(.24+.76*max(0.,up));
 float retained=rainState.z*exposed;
 // Match the delayed feed to the falling drops in spray.js.
 float flow=max(rainState.x,.24*smoothstep(.32,1.,rainState.y))
           *smoothstep(.04,.42,rainState.z+.28*rainState.x);
 return vec3(sat(.86*directRain+.67*retained),flow*exposed,retained);
}
#endif
#ifdef RUNOFF
${shoreLookupGLSL}
uniform highp sampler2DArray rockWet;
uniform sampler2D drainageMap;
// R stores local storage, GB is the travel phase weighted by the amount
// arriving from upslope. Its length goes to zero outside the runnels.
vec3 riverProfile(vec2 uv,float lod,vec2 clock){
 vec3 raw=textureLod(drainageMap,uv,lod).rgb;
 vec2 z=(raw.gb*255.-128.)/126.;
 float flow=min(1.,length(z));
 float pulse=max(0.,.34*flow+.66*dot(z,clock));
 // Only the cores of the drainage paths carry a raised stream. Thin
 // branch catchments retain their damp colour under the clear film.
 float core=smoothstep(.26,.97,flow);
 return vec3(raw.r,core,core*pulse*pulse);
}
// Differentiate only the continuous, band-limited film in the scan chart.
// Screen derivatives of a moving, thresholded foam texture produce 2x2
// blocks in the sun reflection. Keep the wave mask out of this derivative.
vec2 filmSlope(vec2 uv,vec2 stepUV,float lod,vec2 clock,vec3 weight){
 vec3 dx=riverProfile(uv+vec2(stepUV.x,0.),lod,clock)-riverProfile(uv-vec2(stepUV.x,0.),lod,clock);
 vec3 dy=riverProfile(uv+vec2(0.,stepUV.y),lod,clock)-riverProfile(uv-vec2(0.,stepUV.y),lod,clock);
 return vec2(dot(dx,weight),dot(dy,weight))/(2.*stepUV);
}

// Cubic B-spline reconstruction expressed as four weighted bilinear samples.
// The dose and draining front remain differentiable across the cell joins.
vec4 smoothFilm(highp sampler2DArray grid, vec3 uv){
 vec2 dims=vec2(textureSize(grid,0).xy),cell=uv.xy*dims-.5;
 vec2 f=fract(cell),a=1.-f;
 vec2 w0=a*a*a/6.,w3=f*f*f/6.;
 vec2 pair=w0+(4.-6.*f*f+3.*f*f*f)/6.;
 vec2 base=floor(cell)+.5;
 vec2 lo=(base-w0/pair)/dims,hi=(base+1.+w3/(1.-pair))/dims;
 vec4 low=mix(textureLod(grid,vec3(vec2(hi.x,lo.y),uv.z),0.),textureLod(grid,vec3(lo,uv.z),0.),pair.x);
 vec4 high=mix(textureLod(grid,vec3(hi,uv.z),0.),textureLod(grid,vec3(vec2(lo.x,hi.y),uv.z),0.),pair.x);
 return mix(high,low,pair.y);
}
// Reconstruct each survey at its own texel scale, then blend in world
// space. Both offsets on the stone inherit the water's one-metre overlap.
vec4 runoffFront(vec2 p){
 ShoreLookup q=shoreLookup(p);
 vec4 f=smoothFilm(shoreMap,q.primary+vec3(0.,0.,2.));
 if(q.overlap)f=mix(smoothFilm(shoreMap,vec3(q.home,2.)),f,q.weight);
 f*=shoreMask(q.primary);
 f.gb-=.34;
 return f;
}
vec2 stoneFilm(vec3 uv,float z){
 vec3 at=uv+vec3(0.,0.,floor(z)*2.);
 vec2 film=smoothFilm(rockWet,at).rg;
 if(z>0.)film=mix(film,smoothFilm(rockWet,at+vec3(0.,0.,2.)).rg,fract(z));
 return film;
}
vec2 stoneWater(vec2 p,float y){
 // Skip dry cliffs before either survey, and the upper band below water.
 if(y>=.7)return vec2(0.);
 ShoreLookup q=shoreLookup(p);
 float z=clamp(8.*y,0.,4.9999);
 vec2 film=stoneFilm(q.primary,z);
 if(q.overlap)film=mix(stoneFilm(vec3(q.home,0.),z),film,q.weight);
 return film*shoreMask(q.primary)*(1.-smoothstep(.54,.7,y));
}
#endif
`
