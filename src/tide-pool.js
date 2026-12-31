// World-aligned shallow-water grids for the inlet and open beaches.
// The open sea is a boundary condition. There is no tide forcing inside
// the basin, so water must enter and leave through the actual geometry.
import * as T from 'three'
import { clamp, land, smooth } from './coast.js'
import { cachedSample, seaLevel, tide, breakerStrength } from './surf.js'
import { FoamBank } from './foam-bank.js'
import { FoamDrift } from './foam-drift.js'
import { impactLoad, minRise } from './rock-contact.js'
import { coveImpact } from './cove-impact.js'
import { sillLoad } from './sill-impact.js'
import { FoamTrails } from './foam-trails.js'
import { faceScale, pileUp, SurfaceRoller } from './swash-roller.js'
import { ShallowWater } from './shallow-water.js'
import { WindowSand } from './window-sand.js'
import { SandVents } from './sand-vents.js'

import {
  driveSea,
  measureSurf,
  meetingDrift,
  opposedSpeed,
  pocketSpacing2,
  seaInlet,
  shallowBreak,
  startSea,
} from './beach-flow.js'
import { poolBounds } from './wave-layout.js'

const { min, max, abs, sqrt } = Math
const airDecay = dt => Math.exp(-dt * 0.81)
// Nearest water samples for extending the surface under solid stone.
// Sort offsets once so scrolling the grid never sorts per rock cell.
const stencil = []
for (let z = -3; z <= 3; z++)
  for (let x = -3; x <= 3; x++) {
    const d = x * x + z * z
    if (d <= 10) stencil.push({ x, z, d })
  }
stencil.sort((a, b) => a.d - b.d)

export function poolWeight(x, z, bounds = poolBounds) {
  const { left, south, width, span, outer, feather } = bounds
  const dx = x - left,
    dz = z - south
  if (dx <= 0 || dz <= 0 || dx >= width || dz >= span) return 0
  const mx = min(dx, width - dx),
    mz = min(dz, span - dz)
  // Round off the run-up on the sand fan. Keep the submerged inlets
  // and the moving shoreline window on their original boundary strips.
  if (bounds.taper && z > 0)
    return smooth(outer, feather + bounds.taper * z * z, mx) * smooth(outer, feather, mz)
  if (bounds !== poolBounds) return smooth(outer, feather, min(mx, mz))
  const bend = 0.8 + 0.14 * Math.cos(1.96 * x + 1.53 * z) + 0.08 * Math.sin(2.53 * z - 0.62 * x)
  return smooth(outer, feather + 0.45, mx * bend) * smooth(outer, feather + 0.31, mz * bend)
}

export class TidePool {
  constructor(profile, compact, bounds = poolBounds) {
    this.bounds = bounds.roaming ? { ...bounds } : bounds
    this.profile = profile
    this.porous = bounds !== poolBounds
    const { width, span } = bounds
    const ppm = compact || bounds.roaming ? 8 : 32 / 3
    const w = (this.w = Math.round(width * ppm)),
      h = (this.h = Math.round(span * ppm))
    const dx = (this.dx = width / w)
    this.stride = compact && !bounds.roaming ? 3 : 4
    this.dt = 1 / (30 * this.stride)
    const model = (this.model = new ShallowWater(w, h, dx)),
      n = model.n
    if (this.porous) {
      model.surf = true
      this.drift = new FoamDrift(n)
      this.roller = new SurfaceRoller(n)
      this.sandVents = new SandVents()
      this.contacts = new Int32Array(2 * n)
      this.mean = new Float32Array(n)
      this.rise = new Float32Array(n)
      this.crest = new Float32Array(n)
      this.breaking = new Float32Array(n)
    }
    this.bank = new FoamBank(this)
    this.trails = new FoamTrails(w, h, dx, compact)
    this.bytes = new Uint8Array(3 * w * 4 * h * 4)
    this.texture = new T.DataTexture(this.bytes, 3 * w, 4 * h)
    this.texture.minFilter = this.texture.magFilter = T.LinearFilter
    this.waterline = new Float32Array(n)
    this.base = new Float32Array(n)
    this.weight = new Float32Array(n)
    this.permeability = this.porous ? new Float32Array(n) : null
    this.curl = new Float32Array(n)
    this.shear = new Float32Array(n)
    this.front = new Float32Array(n)
    this.breaker = { time: -Infinity, x: 0, z: 0, power: 0, nx: 0, nz: 1 }
    this.strikes = []
    this.strikeHistory = []
    this.axes = [
      [w, 0, 1],
      [1, 1, 0],
      [w + 1, Math.SQRT1_2, Math.SQRT1_2],
      [w - 1, -Math.SQRT1_2, Math.SQRT1_2],
    ]
    this.previousDepth = new Float32Array(n)
    this.mouth = []
    this.rock = []
    this.solid = new Uint8Array(n)
    if (bounds.roaming) {
      this.inlets = new Array(n)
      this.sandHistory = new WindowSand(n)
    }
    this.survey()
    this.stats = { steps: 0, exchange: 0, skipped: 0, addedFoam: 0, impacts: 0, infiltrated: 0 }
    this.reset()
  }
  // Each new strip is surveyed once. Overlapping cells retain the terrain,
  // permeability and sampled wave coefficients at their world coordinates.
  survey(ax = 0, az = 0, entering = null) {
    const { bounds, model, w, h, dx, inlets } = this
    const { left, south } = bounds
    const { n, bed } = model
    const peaks = this.drift?.peaks
    this.mouth.length = this.rock.length = 0
    for (let i = 0; i < n; i++) {
      const a = i % w,
        b = Math.floor(i / w)
      const x = left + (a + 0.5) * dx,
        z = south + (b + 0.5) * dx
      const kept = entering && a + ax >= 0 && a + ax < w && b + az >= 0 && b + az < h
      if (!kept) {
        const y = (this.base[i] = land(x, z))
        // Narrow tracks of compacted wet sand drain more slowly.
        if (this.porous) {
          const track = x + 0.16 * z + 0.057 * Math.sin(4.3 * z + 2.7 * x)
          const slit = Math.sin(11.7 * track) + 0.51 * Math.sin(18.3 * track - 1.7 * z)
          this.permeability[i] = smooth(-0.77, 0.9, slit)
        }
        // Exposed ledges can be overtopped. High scan columns are walls.
        let top = y
        // Keep the fixed bed at its centre sample. The peak above
        // either bed affects only the passing surface film.
        if (peaks) peaks[i] = 0
        const average = peaks && this.profile.bedAt?.(x, z, dx, y, peaks, i)
        if (bounds.roaming && average != null) top = average
        else {
          const stone = this.profile.at(x, z)
          if (stone && stone[0] < 0.38) top = max(y, stone[1])
        }
        this.solid[i] = +(top > y + 0.012)
        if (peaks) peaks[i] = this.solid[i] ? 0 : max(0, peaks[i] - (top - y))
        bed[i] = top > 0.36 && this.solid[i] ? 1 : top
      }
      if (this.solid[i]) this.rock.push(i)
      const top = bed[i]
      const weight = entering ? this.weight[i] : (this.weight[i] = poolWeight(x, z, bounds))
      const prior = kept && inlets[i]
      if (inlets) inlets[i] = null
      if (this.porous) {
        if (weight < 1 && top < -0.04 && !this.solid[i]) {
          const coeff = prior?.coeff || cachedSample(x, z)
          const inlet = seaInlet(i, x, z, coeff, bounds, dx, this.dt, top, prior)
          if (inlet) {
            this.mouth.push(inlet)
            if (inlets) inlets[i] = inlet
          }
        }
      } else if (weight < 1 && top < 0.36)
        this.mouth.push({
          i,
          x,
          z,
          coeff: cachedSample(x, z),
          angle: 0.12,
          relax: 1 - Math.exp(-this.dt * 19 * (1 - weight) ** 2),
          factor: sqrt(9.81 / max(0.13, -top)),
        })
      if (entering && !kept) {
        for (const field of entering) field[i] = 0
        startSea(this, this.time, i)
        this.waterline[i] = model.head[i] = bed[i] + model.depth[i]
      }
    }
    if (this.porous) this.indexDrains()
    // Extend the wet edge under stone only for mesh interpolation. This
    // prevents a wall above the waterline from becoming a spike in the sea.
    this.neighbors ??= new Int32Array(3 * (inlets ? n : this.rock.length))
    this.distance ??= new Float64Array(this.neighbors.length)
    this.neighbors.fill(-1, 0, 3 * this.rock.length)
    for (let k = 0; k < this.rock.length; k++) {
      const i = this.rock[k]
      let at = 3 * k
      for (const { x, z, d } of stencil) {
        const j = i + x + z * w
        if (j < 0 || j >= n || abs((j % w) - (i % w)) > 3 || bed[j] > this.base[j] + 0.012) continue
        this.neighbors[at] = j
        this.distance[at++] = 0.55 + d
        if (at === 3 * k + 3) break
      }
    }
  }
  // The bed and permeability move with the beach, but the blend weight
  // stays at the window edge. Rebuild from the stored survey after each move.
  indexDrains() {
    const { n } = this.model
    const cells = (this.drainCells ??= new Uint32Array(n))
    const limits = (this.drainLimits ??= new Float64Array(n))
    let count = 0
    for (let i = 0; i < n; i++) {
      if (this.solid[i] || this.base[i] <= 0 || !this.weight[i]) continue
      const rate = 0.002 + 0.006 * this.permeability[i]
      cells[count++] = i
      limits[i] = this.dt * rate * smooth(0, 0.07, this.base[i]) * this.weight[i]
    }
    this.drainCount = count
    this.sandVents.index(this)
  }
  move(left, south, time, keepRecent = false) {
    const { bounds, dx, w, h, model } = this
    if (!bounds.roaming) throw Error('Cannot move a fixed basin')
    if (this.time !== null && time < this.time - 1e-6) this.reset()
    const ax = Math.round((left - bounds.left) / dx)
    const az = Math.round((south - bounds.south) / dx)
    if (!ax && !az) return false
    const restart = this.time === null || abs(ax) >= w || abs(az) >= h
    if (!restart) this.sandHistory.scroll(this, ax, az)
    bounds.left += ax * dx
    bounds.south += az * dx
    if (restart) {
      this.survey()
      this.reset(keepRecent)
      return true
    }

    // Copy in place, including views owned by Wasm. The new strips
    // overwrite any values that wrapped across rows in the flat copy.
    const fields = [
      model.depth,
      model.u,
      model.v,
      model.c,
      model.head,
      this.previousDepth,
      ...this.drift.fields,
      this.drift.slip,
      this.drift.film,
      this.drift.lip,
      this.drift.drawn,
      this.roller.air,
      this.roller.ridge,
      this.roller.u,
      this.roller.v,
      this.waterline,
      this.mean,
      this.crest,
      this.rise,
      this.breaking,
      this.curl,
      this.shear,
      this.front,
    ]
    const offset = az * w + ax
    fields.push(this.bank.credit, this.trails.peeling, ...this.sandHistory.fields)
    const balance = this.stats.exchange - model.volume()
    const survey = [model.bed, this.base, this.solid, this.permeability, this.inlets, this.drift.peaks]
    for (const field of [...fields, ...survey])
      field.copyWithin(max(0, -offset), max(0, offset))
    this.survey(ax, az, fields)
    this.sandHistory.scroll(this, ax, az, true)
    // The bank refreshes at 30 Hz, but up to four transports use its
    // wet-rock grip. Moving the window must not unpin the surviving film.
    const { contacts } = this.drift
    let end = 0
    for (let k = 0; k < contacts.length; k += 2) {
      const x = contacts[k] % w - ax, i = contacts[k] - offset
      if (x < 0 || x >= w || i < 0 || i >= model.n) continue
      contacts[end++] = i
      contacts[end++] = contacts[k + 1]
    }
    contacts.length = end
    // Count the net volume entering and leaving the moving window once.
    this.stats.exchange = balance + model.volume()
    const live = this.trails.live
    const inside = (p) => p.x >= 1 && p.z >= 1 && p.x < w - 2 && p.z < h - 2
    let kept = 0
    for (const raft of live) {
      raft.x -= ax
      raft.z -= az
      if (!inside(raft)) continue
      // A window shift may redraw before the next advection step.
      // Its earlier endpoint has already moved, possibly out of bounds.
      if (raft.prev && !inside(raft.prev)) raft.prev = null
      live[kept++] = raft
    }
    live.length = kept
    this.moved = true
    return true
  }
  reset(keepRecent = false) {
    this.time = null
    this.sleepUntil = this.airThrough = -Infinity
    this.sandHistory?.reset(keepRecent)
    this.moved = false
    this.model.reset(0)
    this.churn?.reset()
    this.bank.reset()
    this.trails.reset()
    this.curl.fill(0)
    this.shear.fill(0)
    this.front.fill(0)
    if (this.porous) {
      this.drift.reset()
      this.roller.reset()
      this.sandVents.reset()
      this.mean.fill(0)
      this.rise.fill(0)
      this.crest.fill(0)
      this.breaking.fill(0)
    }
    this.strikes.length = this.strikeHistory.length = 0
    this.breaker.time = -Infinity
    this.breaker.power = 0
    this.previousDepth.set(this.model.depth)
    this.waterline.fill(0)
    for (const key of Object.keys(this.stats)) this.stats[key] = 0
  }
  setParticles(enabled) {
    this.trails.enabled = enabled
    if (enabled) return
    // Empty the old atlas footprint once, keeping the packed surface rows.
    this.bank.reset()
    this.trails.reset()
    this.trails.paint(this.bytes)
    this.sandVents?.reset()
  }
  dispose() {
    this.texture.dispose()
  }
  index(x, z) {
    const { left, south } = this.bounds
    const a = Math.floor((x - left) / this.dx),
      b = Math.floor((z - south) / this.dx)
    return a >= 0 && a < this.w && b >= 0 && b < this.h ? b * this.w + a : -1
  }
  sample(field, x, z, stride = 1) {
    const { left, south } = this.bounds
    const a = clamp((x - left) / this.dx - 0.5, 0, this.w - 1.00001),
      b = clamp((z - south) / this.dx - 0.5, 0, this.h - 1.00001)
    const i = ((a | 0) + (b | 0) * this.w) * stride,
      u = a - (a | 0),
      v = b - (b | 0),
      j = i + this.w * stride
    return (
      (1 - v) * (field[i] * (1 - u) + field[i + stride] * u) +
      v * (field[j] * (1 - u) + field[j + stride] * u)
    )
  }
  level(x, z, t, offshore) {
    const a = poolWeight(x, z, this.bounds)
    if (!a || this.time === null) return offshore ? offshore(t) : tide(x, z, t)
    const h = this.sample(this.waterline, x, z)
    return a === 1 ? h : h * a + (1 - a) * (offshore ? offshore(t) : tide(x, z, t))
  }
  // This is the air carried by the water column. Use whitewater's
  // decay for missed time only, leaving the replay to the actual waves.
  drainAir(until) {
    const from = max(this.time, this.airThrough)
    if (until <= from) return
    const decay = airDecay(until - from)
    const { c } = this.model
    for (let i = 0; i < c.length; i++) c[i] *= decay
    this.airThrough = until
  }
  wakeAir(time, catchUp) {
    if (this.time !== null && time - this.time > catchUp + 0.005) this.drainAir(time - catchUp)
    this.sleepUntil = this.airThrough = -Infinity
  }
  // Add a radial momentum impulse and bubbles only to occupied cells.
  splash(x, z, strength, spray = false) {
    const { left, south } = this.bounds
    const i = this.index(x, z)
    if (i < 0) return
    if (this.sleepUntil > this.airThrough) this.drainAir(this.sleepUntil)
    const { depth, u, v, c } = this.model
    if (spray) {
      if (depth[i] > 0.002) c[i] += min(0.4, strength * 0.39) * (1 - c[i])
      return
    }
    const r = Math.ceil(0.32 / this.dx)
    for (let b = -r; b <= r; b++)
      for (let a = -r; a <= r; a++) {
        const j = i + a + b * this.w
        if (j < 0 || j >= c.length || abs((j % this.w) - (i % this.w)) > r || depth[j] < 0.005) continue
        const xx = left + ((j % this.w) + 0.5) * this.dx - x,
          zz = south + (Math.floor(j / this.w) + 0.5) * this.dx - z
        const power = strength * Math.exp(-(xx * xx + zz * zz) / 0.022)
        u[j] += 3.25 * power * xx
        v[j] += 3.25 * power * zz
        c[j] += min(0.8, 0.69 * power) * (1 - c[j])
      }
    this.stats.impacts++
  }
  boundary(time) {
    if (this.porous) return driveSea(this, time)
    const { bed, depth, u, v, c } = this.model
    const info = { swell: 0, rate: 0 }
    let exchange = 0
    const batch = this.bulkWaves?.(time)
    let k = 0
    for (const a of this.mouth) {
      const { i, coeff, relax, factor } = a
      const eta = batch ? batch[k++] : coeff ? seaLevel(coeff, time, info) : tide(a.x, a.z, time)
      if (batch) {
        info.rate = batch[k++]
        info.swell = batch[k++]
      }
      const target = max(0, eta - bed[i]),
        old = depth[i]
      const dh = (target - old) * relax
      const d = (depth[i] = old + dh)
      exchange += dh
      if (d < 1e-6) {
        u[i] = v[i] = c[i] = 0
        continue
      }
      // Transfer some of the falling face's head to forward motion at
      // the wet mouth. The interior solver handles the climb and reversal.
      const air = breakerStrength(info.swell, info.rate, target, bed[i])
      const incoming = clamp(eta * factor + 0.22 * info.rate, -1.28, 1.55)
      const blend = (relax * target) / d
      const angle = a.angle
      u[i] += (angle * incoming - u[i]) * blend
      v[i] += (incoming - v[i]) * blend
      c[i] += (0.9 * air - c[i]) * blend
    }
    this.stats.exchange += exchange * this.dx * this.dx
  }
  // Only the strongest nearby strikes need individual spray and rafts.
  recordStrike(i, power, nx, nz, rise, drift, incoming, returning) {
    const { strikes, w, dx, bounds, time } = this
    const x = bounds.left + ((i % w) + 0.5) * dx
    const z = bounds.south + (Math.floor(i / w) + 0.5) * dx
    // Suppress neighbours along a single seam before retaining the four
    // strongest independent impacts. A spent seam must not emit again.
    let slot = -1
    for (let j = 0; j < strikes.length; j++) {
      const hit = strikes[j]
      if ((x - hit.x) ** 2 + (z - hit.z) ** 2 < pocketSpacing2) {
        if (power <= hit.power) return
        slot = j
        break
      }
    }
    if (slot < 0 && strikes.length === 4) {
      slot = 0
      for (let j = 1; j < 4; j++) if (strikes[j].power < strikes[slot].power) slot = j
      if (power <= strikes[slot].power) return
    }
    strikes[slot < 0 ? strikes.length : slot] = {
      x,
      z,
      nx,
      nz,
      power,
      time,
      rise,
      drift,
      incoming,
      returning,
    }
  }
  // Detect compression across the undisturbed grid. Load water on the
  // next pass so a rise cannot trigger its neighbours in the same tick.
  whitewater(dt) {
    const { u, v, depth, c, n, w } = this.model
    const k = 0.5 / this.dx,
      decay = airDecay(dt),
      drain = Math.exp(-dt / 0.1),
      spread = Math.exp(-dt / 0.14)
    const { front, previousDepth, weight, breaker, porous, mean, solid, axes, roller } = this
    const { bed } = this.model
    const retainShear = max(0, 1 - dt * 3.85), meanWeight = dt / 1.6
    roller?.advance(this, dt)
    const ridge = roller?.ridge
    this.strikes.length = 0
    let count = 0
    // Visit the same interior cells in row-major order, without modulo
    // checks in the hot stencil loop.
    for (let row = w; row < n - w; row += w) {
      for (let i = row + 1; i < row + w - 1; i++) {
        const d = depth[i]
        if (porous) mean[i] += (bed[i] + d - mean[i]) * meanWeight
        if (d < 0.002) {
          if (ridge) ridge[i] = 0
          c[i] = this.shear[i] = this.curl[i] = front[i] = 0
          continue
        }
        // A returning sheet can meet the next wave at nearly zero centre
        // speed. Only opposing components of two wet flows count.
        let fold = 0, opposition = 0,
          contactAxis = -1
        const rise = (d - previousDepth[i]) / dt
        if (this.churn && rise > minRise && previousDepth[i] > 0.008)
          coveImpact(this.churn, i, impactLoad(rise))
        const sand = porous && !solid[i]
        const shallow = !sand ? 1 : rise > 0.015 ? shallowBreak(d, rise) : 0
        if (shallow && rise > 0.015 && d > 0.01 && previousDepth[i] > 0.01 && weight[i] > 0) {
          let squeeze = 0.085,
            drift = 0,
            pair = 0,
            incoming = 0,
            returning = 0,
            nx = 0,
            nz = 0
          // Catch-up can repeat this stencil several times per frame.
          // Read the three entries directly to avoid an iterator per axis.
          for (let axis = 0; axis < 4; axis++) {
            const direction = axes[axis]
            const step = direction[0], ax = direction[1], az = direction[2]
            const l = i - step,
              r = i + step
            const closing = opposedSpeed(u[l] * ax + v[l] * az, -u[r] * ax - v[r] * az)
            if (closing <= squeeze || min(depth[l], depth[r]) <= 0.01 || min(weight[l], weight[r]) <= 0)
              continue
            // Do not mistake tangential shear or solid corners for head-on flow.
            if (abs((u[l] - u[r]) * az - (v[l] - v[r]) * ax) > 3 * closing) continue
            if (axis > 1 && min(depth[i - 1], depth[i + 1], depth[i - w], depth[i + w]) <= 0.01) continue
            if (sand && (this.solid[l] || this.solid[r])) continue
            if (
              sand &&
              axis > 1 &&
              (this.solid[i - 1] || this.solid[i + 1] || this.solid[i - w] || this.solid[i + w])
            )
              continue
            pair = axis
            squeeze = closing
            // The stencil picks a pair of cells. Their actual relative
            // velocity gives a continuous spray direction between axes.
            const vx = u[l] - u[r],
              vz = v[l] - v[r],
              norm = 1 / sqrt(vx * vx + vz * vz)
            nx = vx * norm
            nz = vz * norm
            incoming = u[l] * nx + v[l] * nz
            returning = -(u[r] * nx + v[r] * nz)
            drift = meetingDrift(incoming, -returning, depth[l], depth[r])
          }
          fold =
            shallow * smooth(0.085, 0.315, squeeze) * smooth(0.015, 0.16, rise) * smooth(0.01, 0.035, d)
          opposition = max(0, incoming) * max(0, returning)
          if (!sand) fold *= 0.65
          const loading = fold - front[i] > 0.13
          if (sand && loading && front[i] < 0.44 && fold >= 0.44) contactAxis = pair
          if (sand ? fold > 0.19 && loading : fold > 0.18) {
            const step = axes[pair][0]
            const authority = min(weight[i], weight[i - step], weight[i + step])
            this.recordStrike(i, (sand ? fold : fold / 0.65) * authority, nx, nz, rise, drift, incoming, returning)
          }
        }
        const curl = (v[i + 1] - v[i - 1] - u[i + w] + u[i - w]) * k
        const closing = (u[i - 1] - u[i + 1] + v[i - w] - v[i + w]) * k
        if (ridge) {
          const wet = sand && d >= 0.0025 && d < 0.14 && weight[i] > 0
          const held = wet ? ridge[i] * spread : 0
          const load = wet && closing > 0.12 ? roller.gather(this, i, closing, dt, held) : 0
          // Stop once the residual rounds to a single height unit.
          ridge[i] = held > 1.5 * faceScale ? max(held, load) : load
        }
        this.curl[i] = curl
        const speed = sqrt(u[i] * u[i] + v[i] * v[i])
        const turbulence =
          smooth(0.12, 0.82, speed) *
          smooth(0.002, 0.045, d) *
          clamp(0.29 * max(0, closing) + 0.106 * abs(curl) + (0.46 * speed) / sqrt(9.81 * d) - 0.17)
        const shear = (this.shear[i] = max(turbulence, this.shear[i] * retainShear))
        // Currents wrap flooded ledges and break at their feet on any
        // coast. On an open bed require a rising compression or a tight
        // turn in a wet channel. A sliding sheet carries old foam away.
        let rate = 2.23 * turbulence + 0.57 * shear
        if (rate > 0) {
          const ledge = solid[i] || solid[i - 1] || solid[i + 1] || solid[i - w] || solid[i + w]
          if (ledge) rate *= smooth(0.01, 0.25, max(0, closing) + abs(curl))
          else {
            const squeeze = smooth(0.01, 0.09, rise) * smooth(0.65, 3.5, closing)
            const turn = smooth(0.045, 0.095, d) * smooth(0.08, 0.78, abs(curl))
            rate *= max(squeeze, turn)
          }
        }
        if (sand) {
          // A compression can climb the bed or spill over a low ledge.
          // Drainage alone cannot renew air.
          let bore = 0
          if (rise > 0.045 && closing > 0.76 && (shallow || speed > 0.49)) {
            const bed = this.base
            const climb = k * (u[i] * (bed[i + 1] - bed[i - 1]) + v[i] * (bed[i + w] - bed[i - w]))
            bore =
              shallow *
              smooth(0.004, 0.039, climb) *
              smooth(0.76, 3.3, closing) *
              smooth(0.045, 0.32, rise) *
              smooth(0.006, 0.027, d)
            if (climb < 0 && speed > 0.49 && weight[i] > 0 && previousDepth[i] > 0.008)
              bore = impactLoad(rise) * sillLoad(this, i, u[i] / speed, v[i] / speed)
          }
          fold = max(fold, bore)
          if (fold > 0.01 && weight[i] > 0) {
            const rolling = roller.feed(this, i, fold, dt)
            if (contactAxis >= 0) {
              this.contacts[count++] = i
              // A negative axis marks a cell already fed by a travelling lip.
              this.contacts[count++] = rolling ? ~contactAxis : contactAxis
            }
          }
          // A collapsing lip may carry more air than the local churn.
          // Count their common supply just once.
          rate = max(rate, 13 * fold)
          if (rise > 0.004 && d > 0.003 && d < 0.055 && weight[i] > 0 &&
              (c[i] > 0.024 || this.drift.film[i] > 0.024)) {
            this.drift.packLip(this, i, rise, dt, closing)
          }
          // As aerated water drains, some bubbles stay at the surface
          // instead of leaving with the bulk tracer. Keep the strongest
          // exposed layer, never accumulate a new deposit each tick.
          // It travels and clears with the same film that peels off rocks.
          if (rise < 0 && d >= 0.0025 && d < 0.075 && c[i] > 0.008 && weight[i] > 0) {
            const reveal = smooth(0, 0.038, -rise) * (1 - smooth(0.03, 0.075, d))
            const retained = min(0.14, 0.42 * c[i]) * reveal
            this.drift.film[i] = max(this.drift.film[i], retained)
          }
          if (closing < 0 && c[i] > 0 && d < 0.12)
            c[i] /= 1 - 0.45 * dt * closing * (1 - d / 0.12)
        }
        front[i] = d > (sand ? 0.006 : 0.01) ? max(fold, front[i] * drain) : 0
        const amount = (1 - c[i]) * min(1, dt * rate)
        c[i] = c[i] * decay + amount
        if (this.trails.enabled && rise > 0.008)
          this.bank.feed(this, i, rise, closing, fold, amount, dt, opposition)
        this.stats.addedFoam += amount * d * this.dx * this.dx
      }
    }
    // Spray consumes a half-open time interval per display frame. Retain
    // all four possible 30 Hz samples in its 125 ms catch-up window.
    const history = this.strikeHistory
    while (history.length && history[0].time <= this.time - 0.125) history.shift()
    if (this.strikes.length) {
      this.strikes.sort((a, b) => b.power - a.power)
      // Keep the collision line at its momentum balance. Only the upper
      // spray and the overturning particle rows ride over that line.
      if (roller) {
        const { air, u, v } = roller
        for (const hit of this.strikes) {
          const i = this.index(hit.x, hit.z)
          const speed = hit.nx * u[i] + hit.nz * v[i]
          hit.roll = smooth(0.02, 0.55, air[i]) * clamp(speed - hit.drift, -1.35, 1.35)
        }
      }
      Object.assign(breaker, this.strikes[0])
      history.push(...this.strikes)
      if (this.trails.enabled) {
        for (const hit of this.strikes) this.trails.strike(this, hit)
      }
      if (history.length > 16) history.splice(0, history.length - 16)
    }
    previousDepth.set(depth)
    return count
  }
  // Apply every physical contact after sampling the whole field. Neither
  // the spray budget nor the camera can select the water that moves.
  compress(dt, count) {
    const { model, contacts, front } = this
    for (let k = 0; k < count; k += 2) {
      const i = contacts[k]
      // A gravity wave crosses one cell in dx / sqrt(g*h).
      const transit = min((3 * dt) / this.dx, 1 / sqrt(9.81 * model.depth[i]))
      const code = contacts[k + 1]
      const axis = this.axes[code < 0 ? ~code : code]
      const left = model.depth[i - axis[0]],
        right = model.depth[i + axis[0]]
      // At the relaxed boundary the incident sea owns part of the
      // momentum. Taper the extra hydraulic impulse, not the foam film.
      const authority = min(this.weight[i], this.weight[i - axis[0]], this.weight[i + axis[0]])
      const rise = pileUp(model, i, axis, authority * transit * smooth(0.24, 0.64, front[i]))
      if (code >= 0 && rise > 0) this.roller.pinch(this, i, axis, rise, left, right, dt)
    }
    if (count) this.previousDepth.set(model.depth)
  }
  // The retained bubbles occupy a thin surface layer. Convert that
  // concentration to visible coverage with a saturating response, then
  // use the stronger layer to avoid counting the same air twice.
  surfaceAir(i) {
    const c = this.model.c[i]
    const film = this.porous ? this.drift.film[i] : 0
    return film ? max(c, film / (0.18 + 0.82 * film)) : c
  }
  resolve() {
    const { depth, bed, n } = this.model
    const { waterline: h, bytes } = this
    const sink = this.porous ? 0.012 : 0.025
    for (let i = 0; i < n; i++) {
      // A dry cell places the water mesh a little below the sand.
      const d = depth[i], y = bed[i] + d
      if (d >= 0.004) h[i] = y
      else h[i] = y - (1 - smooth(0.0004, 0.004, d)) * (sink + max(0, bed[i] - this.base[i]))
    }
    for (let j = 0; j < this.rock.length; j++) {
      const i = this.rock[j]
      if (depth[i] > 0.004) continue
      let sum = 0,
        weight = 0
      for (let at = 3 * j; at < 3 * j + 3; at++) {
        const k = this.neighbors[at]
        if (k === -1) break
        const q = smooth(0.0003, 0.01, depth[k]) / this.distance[at]
        sum += q * h[k]
        weight += q
      }
      // Never join a wet neighbor to the buried base of a steep ledge.
      // Virtual heights inside stone cannot cross its top.
      h[i] = min(bed[i] - 0.001, weight > 0 ? sum / weight : Math.min(bed[i] - 0.014, 0.032))
    }
    if (this.porous) {
      measureSurf(this)
      this.roller.shape(this)
    }
    this.packSurface()
    if (this.trails.enabled) this.trails.paint(bytes)
    this.texture.needsUpdate = true
  }
  packSurface() {
    const { depth, n } = this.model
    const { waterline: h, bytes } = this
    for (let i = 0, row = 0; i < n; i += this.w, row += 12 * this.w) {
      for (let x = 0; x < this.w; x++) {
        const at = i + x
        const q = clamp(Math.round(32768 + 32768 * h[at]), 0, 65535)
        const j = row + 4 * x
        bytes[j] = q >> 8
        bytes[j + 1] = q & 255
        bytes[j + 2] = Math.round(255 * this.surfaceAir(at))
        const air =
          this.porous && !this.solid[at]
            ? max(this.front[at], this.roller.air[at] * smooth(0.0025, 0.012, depth[at]))
            : max(this.shear[at], this.front[at])
        bytes[j + 3] = Math.round(255 * air)
        if (this.porous) {
          // Beside the surface, below the advected foam rafts.
          const k = j + 4 * this.w
          bytes[k] = Math.round(255 * clamp(2 * this.crest[at]))
          // Resolve sub-centimetre changes in rise at the wet edge.
          const rise = Math.round(clamp(32768 + 16384 * this.rise[at], 0, 65535))
          bytes[k + 1] = rise >> 8
          bytes[k + 3] = rise & 255
          bytes[k + 2] = Math.round(255 * this.breaking[at])
          // The last strip travels with the height, independent of the
          // slower coastal history map. Taper velocity on nearly dry sand.
          const atFlow = k + 4 * this.w
          const scale = 12800 * smooth(0.0005, 0.006, depth[at])
          const u = Math.round(32768 + scale * this.model.u[at])
          const v = Math.round(32768 + scale * this.model.v[at])
          bytes[atFlow] = u >> 8
          bytes[atFlow + 1] = u & 255
          bytes[atFlow + 2] = v >> 8
          bytes[atFlow + 3] = v & 255
        }
      }
    }
  }
  // Removing water at its local velocity leaves the remainder's velocity unchanged.
  infiltrate() {
    const { depth } = this.model
    const { drainCells, drainLimits, drainCount } = this
    let infiltrated = 0
    for (let j = 0; j < drainCount; j++) {
      const k = drainCells[j]
      const d = depth[k]
      if (d <= 0) continue
      const seep = min(d, drainLimits[k])
      depth[k] -= seep
      infiltrated += seep
    }
    this.stats.infiltrated += infiltrated * this.dx * this.dx
    if (this.trails.enabled) this.sandVents.advance(this)
  }
  advance(t, catchUp = 0.2) {
    if (!this.stepTo(t, catchUp)) return false
    this.resolve()
    return true
  }
  // Surface packing stays with the renderer's Wasm heap and texture.
  stepTo(t, catchUp) {
    if (this.time !== null && t < this.time - 1e-6) this.reset()
    if (this.time === null) {
      this.time = t - this.dt
      if (this.porous) startSea(this, this.time)
    }
    const { dt, model } = this
    if (t - this.time > catchUp + 0.005) {
      const skipped = t - this.time - catchUp
      this.stats.skipped += skipped
      if (this.trails.enabled) this.trails.skip(skipped)
      this.time = t - catchUp
      this.bank.reset()
      this.drift?.reset()
      this.roller?.reset()
      this.sandVents?.reset()
      this.churn?.reset()
    }
    let count = 0
    while (this.time + dt <= t + 1e-7) {
      this.time += dt
      this.boundary(this.time)
      model.advance(dt)
      if (this.porous) {
        this.infiltrate()
        this.drift.advance(this)
      }
      if (model.stats.steps % this.stride === 0) {
        const contacts = this.whitewater(1 / 30)
        if (contacts) this.compress(1 / 30, contacts)
        this.drift?.spread(this, 1 / 30)
        this.drift?.bank(this, 1 / 30)
        if (this.trails.enabled) this.bank.advance(this, 1 / 30)
      }
      if (this.trails.enabled && model.stats.steps % 2 === 0) this.trails.advance(this, 2 * dt)
      count++
    }
    if (count || this.moved) {
      this.stats.steps += count
      this.moved = false
      return true
    }
    return false
  }
}
