import { creekWater, creekRows, creekTop } from './creek-water.js'
import { atlasWriter, markAtlas } from './shore-atlas.js'
import { ReturnFilm } from './return-film.js'
import {
  pages, surveyDistance, surveyLayerIndex, layered, sectors, foamDecay, uploadPage, markRows,
} from './shore-pages.js'
import { holdRunup, indexRunup } from './runup-edge.js'
import { shoreKernel } from './shore-kernel.js'
import { Spring } from './spring.js'
import { channelWeight } from './spring-layout.js'
import * as T from 'three'
import { land, clamp, smooth } from './coast.js'
import { ContactHistory, StoneProfile } from './rock-contact.js'
import { shoreWindowMotion } from './shore-window.js'
import { pathWidth, sandBounds, sandStart, shoreWindow } from './wave-layout.js'
import { TidePool, poolWeight } from './tide-pool.js'
import { RockFlow } from './rock-flow.js'
import { tide, fixedTide, coefficients, seaLevel, breakerStrength, waveStride, waveArrival, waveTrain } from './surf.js'
// Lower half of the texture stores pore water, foam, baked contact and rock mask.
// Upper half stores free surface film, wet rock high-water line, draining front
// and either rock surge or the furthest foamy lip on open sand.
export function dryingRate(hour) {
  const solar = Math.max(0, Math.sin(((hour - 6) * Math.PI) / 12))
  return 0.41 + 0.86 * solar * solar
}
const encodeLevel = (h) => Math.round(clamp(h + 0.34) * 255)
const replayLimit = 0.2, wakeInterval = 1 / 30
export class Swash {
  constructor(compact = false, island = false) {
    this.surfOrigin = new T.Vector2(10000, 10000)
    this.w = compact ? 384 : 512
    this.pages = island ? 2 : 1
    const rows = this.w * 0.75
    this.h = rows * this.pages
    this.pageSize = rows * this.w
    const n = this.w * this.h
    this.contact = new ContactHistory(this.w, this.h, this.pages)
    this.rocks = new StoneProfile(compact ? 16 : 24, island)
    this.flow = new RockFlow(this.w, this.h, this.pages, this.rocks)
    this.data = new Uint8Array(n * 8)
    this.front = this.data.subarray(n * 4)
    this.film = new Float32Array(n)
    this.runup = new Float32Array(n)
    this.drain = new Float32Array(n)
    this.surge = new Float32Array(n)
    this.wet = new Float32Array(n)
    this.foam = new Float32Array(n)
    this.nextFoam = new Float32Array(n)
    this.previousHeight = new Float32Array(n)
    this.cells = []
    // Re-entry follows the same world-space index on both shores.
    this.advected = new Uint8Array(n)
    this.offshoreFoam = new Map()
    // Physics reads the leading layers. Keep the preceding optical sample
    // in the same array texture so spray and waves never wait for a blend.
    this.currentFrames = new Uint8Array(n * 8)
    this.current = this.currentFrames.subarray(0, n * 4)
    this.velocityX = new Float32Array(n)
    this.velocityZ = new Float32Array(n)
    this.currentMap = layered(this.currentFrames, this.w, this.h * 2, this.pages * 2)
    this.currentMap.minFilter = this.currentMap.magFilter = T.LinearFilter
    this.map = layered(this.data, this.w, this.h * 2, this.pages * 2)
    this.map.minFilter = this.map.magFilter = T.LinearFilter
    this.map.needsUpdate = true
    this.last = -100
    const auxX = new Float32Array(waveStride),
      auxZ = new Float32Array(waveStride)
    // Batch adjacent survey samples instead of allocating a buffer per
    // cell. Only fully coupled spray probes keep these views after Wasm
    // starts; short batches bound how many unused neighbours they retain.
    const waves = waveTrain(), batchSize = 8
    let batch
    for (let i = 0; i < n; i++) {
      const outer = i >= this.pageSize
      const { left, south, span } = pages[+outer]
      const x = (((i % this.w) + 0.5) * span) / this.w + left
      const z = ((Math.floor((i % this.pageSize) / this.w) + 0.5) * span) / this.w + south
      const y = land(x, z)
      this.contact.signal[4 * i + 2] = Math.round(255 * clamp((y + 0.66) / 1.12))
      if (y < -0.61) {
        this.data[i * 4] = this.front[i * 4] = 255
        continue
      }
      if (
        y > 0.395 ||
        (outer
          ? Math.abs(x) < 18 && z > -8 && z < 20
          : Math.abs(x) > 21.6 || (z > 6 && !channelWeight(x, z)))
      )
        continue
      let wave = null
      if (waves) {
        const start = (this.cells.length % batchSize) * waveStride
        if (!start) batch = new Float32Array(batchSize * waveStride)
        wave = coefficients(x, z, batch.subarray(start, start + waveStride))
      }
      // The gradient of arrival time points in the roller's direction,
      // even in a trough. The weaker reflected trains perturb that path.
      let fx = 0.012,
        fz = 0.067
      if (wave) {
        // Outside the cove only the arrival gradient directs the crest.
        // Inside, the three long waves also steer it around the rocks.
        fx = waveArrival(x + 0.16, z, outer ? undefined : auxX) - wave[10]
        fz = waveArrival(x, z + 0.16, outer ? undefined : auxZ) - wave[10]
        if (!outer) {
          fx *= 0.009
          fz *= 0.009
          for (let j = 0; j < 3; j++) {
            fx += wave[j + 3] * auxX[j] - wave[j] * auxX[j + 3]
            fz += wave[j + 3] * auxZ[j] - wave[j] * auxZ[j + 3]
          }
        }
      }
      const speed = Math.max(0.00018, Math.hypot(fx, fz))
      this.cells.push({ x, z, y, i, poolIndex: -1, wave, fx: fx / speed, fz: fz / speed })
    }
    this.sectors = sectors(this.cells, this.pageSize, this.advected)
    this.sectors.select()
    this.reset()
  }
  installPool(compact, accelerate = true, seed) {
    this.sectors.indexRows(this.w)
    const pool = (this.pool = new TidePool(this.rocks, compact))
    // Exact cell alignment on both presets makes the current, wetness and
    // foam passes sample the same geometry as the finite-volume grid.
    const sand = (this.sand = new TidePool(this.rocks, compact, sandBounds))
    const spring = (this.spring = new Spring(this.rocks))
    for (const cell of this.cells) {
      if (cell.i >= this.pageSize) continue
      const local = this.local(cell.x)
      cell.poolIndex = local.index(cell.x, cell.z)
      if (cell.poolIndex >= 0) {
        cell.basin = local
        cell.blend = local === spring ? channelWeight(cell.x, cell.z) : local.weight[cell.poolIndex]
      }
    }
    if (this.pages > 1) {
      this.roaming = new TidePool(this.rocks, compact, { ...shoreWindow, left: 0, south: 0 })
      this.window = shoreWindowMotion(this)
    }
    // One shared map. The spring owns two full rectangles (water and
    // suspended material). Stack the fixed drift paths after both. The
    // moving paths fit side by side beyond the sand contact and glow.
    const w = sandStart + 3 * sand.w + pathWidth
    const windowRows = this.roaming?.h ?? 0
    const rows = Math.max(
      4 * (pool.h + windowRows),
      4 * sand.h + 4 + (15 * this.w) / 96 + windowRows,
      2 * spring.h + 2 * sand.h,
    )
    // Leave the last row of window tiles for the two drift paths.
    if (rows > creekTop) throw Error('Coast overlaps creek')
    const h = creekRows + Math.max(3 * sand.h, 4 * windowRows)
    const moving = this.roaming?.w ?? 0
    if (
      3 * Math.max(pool.w, moving) > sandStart ||
      2 * moving > 3 * sand.w ||
      Math.max(spring.w, sand.w, moving) > pathWidth
    )
      throw Error('Foam paths exceed the available map width')
    this.atlas = new T.DataTexture(new Uint8Array(w * h * 4), w, h)
    this.atlas.minFilter = this.atlas.magFilter = T.LinearFilter
    indexRunup(this)
    this.kernel = accelerate ? shoreKernel(this) : null
    const atlas = this.atlas
    atlas.userData.updateRects = new Map()
    this.creek = creekWater(atlas, seed)
    this.packPool = atlasWriter(atlas, pool.bytes, 0, 0, 3 * pool.w, 4 * pool.h, true)
    this.packSand = atlasWriter(atlas, sand.bytes, sandStart, 0, 3 * sand.w, 4 * sand.h, true)
    this.packSpring = atlasWriter(atlas, spring.bytes, w - spring.w, 0, spring.w, spring.h, true)
    const b = this.roaming
    // The strip below the spring and its drift tiles is clear of both
    // return films. Stack the two signed face corrections at its foot.
    const faceX = w - pathWidth
    this.packFace = atlasWriter(atlas, sand.roller.relief, faceX, h - sand.h, sand.w, sand.h)
    if (b) {
      this.packWindowFace = atlasWriter(atlas, b.roller.relief, faceX, h - sand.h - b.h, b.w, b.h)
      const historyY = h - sand.h - 2 * b.h
      if (historyY < 2 * (spring.h + sand.h)) throw Error('Window sand overlaps drift paths')
      this.packWindowSand = atlasWriter(atlas, b.sandHistory.bytes, faceX, historyY, b.w, b.h, true)
    }
    sand.trails.film = new ReturnFilm(atlas, 0, h - 3 * sand.h, sand.w, sand.h)
    if (b) b.trails.film = new ReturnFilm(atlas, 3 * sand.w, h - 4 * b.h, b.w, b.h)
    if (b) this.packWindow = atlasWriter(atlas, b.bytes, 0, 4 * pool.h, 3 * b.w, 4 * b.h, true)
    return atlas
  }
  setParticles(enabled) {
    this.basins?.flush()
    this.pool.setParticles(enabled)
    this.sand.setParticles(enabled)
    this.roaming?.setParticles(enabled)
    if (!enabled) {
      // Include sleeping basins. Their last foam could otherwise reappear
      // on a camera turn before another solve has repacked the atlas.
      this.packPool(this.pool.h)
      this.packSand(this.sand.h)
      if (this.roaming) this.packWindow(this.roaming.h)
    }
  }
  writeBasins(pool = true, sand = true, stream = true) {
    if (pool) this.packPool(this.pool.trails.paintedRows)
    if (stream) this.packSpring()
    if (sand) {
      const b = this.sand
      this.packSand(b.trails.paintedRows)
      this.packFace(b.roller.endRow, b.roller.firstRow)
      const x = this.atlas.image.width - pathWidth
      const y = 2 * this.spring.h
      const paths = b.drift.write(this.atlas.image, x, y, b)
      markAtlas(this.atlas, x, y, b.w, 2 * b.h, paths)
    }
  }
  writeWindow(hour = 9.7) {
    const b = this.roaming
    b.sandHistory.update(b, dryingRate(hour))
    this.packWindowSand()
    this.packWindow(b.trails.paintedRows)
    this.packWindowFace(b.roller.endRow, b.roller.firstRow)
    const x = sandStart
    const y = this.atlas.image.height - b.h
    b.drift.write(this.atlas.image, x, y, b, true)
    markAtlas(this.atlas, x, y, 2 * b.w, b.h)
  }
  local(x, z) {
    if (this.windowActive && this.roaming.index(x, z) >= 0) return this.roaming
    return x < sandBounds.left
      ? this.pool
      : x < sandBounds.left + sandBounds.width
        ? this.sand
        : this.spring
  }
  level(x, z, t, offshore) {
    const base = this.pool ? this.local(x, z).level(x, z, t, offshore) : offshore ? offshore(t) : tide(x, z, t)
    return this.creek && z > 16.4 ? this.creek.level(x, z, base, t) : base
  }
  fixedLevel(x, z) {
    const offshore = fixedTide(x, z)
    return (t) => this.level(x, z, t, offshore)
  }
  reset() {
    this.basins?.invalidate()
    this.parallel?.invalidate?.()
    this.survey = null
    this.contact.pendingSplashes = null
    this.pending = null
    if (this.atlas) {
      this.atlas.userData.full = true
      this.atlas.needsUpdate = true
    }
    this.inland = false
    this.atFalls = false
    this.window?.reset()
    this.pool?.reset()
    this.sand?.reset()
    this.spring?.reset()
    this.creek?.reset()
    this.contact.reset()
    this.sectors.resetFoam()
    this.foam.fill(0)
    this.nextFoam.fill(0)
    for (const i of this.offshoreFoam.keys()) this.data[4 * i + 1] = 0
    this.offshoreFoam.clear()
    this.previousHeight.fill(0)
    this.last = -100
    this.surge.fill(0)
    this.velocityX.fill(0)
    this.velocityZ.fill(0)
    this.current.fill(0)
    for (let j = 0; j < this.current.length; j += 4) {
      this.current[j] = this.current[j + 1] = 128
    }
    this.currentFrames.set(this.current, this.current.length)
    this.currentInterval = 0
    this.currentMap.clearLayerUpdates()
    this.map.clearLayerUpdates()
    this.currentMap.userData.resident = this.map.userData.resident = false
    this.currentMap.needsUpdate = true
    for (const { y, i } of this.cells) {
      this.wet[i] = 1 - smooth(0.09, 0.28, y)
      this.film[i] = 0.38 * (1 - smooth(-0.08, 0.16, y))
      this.runup[i] = 0.08
      this.drain[i] = -0.16
      this.data[i * 4] = Math.round(this.wet[i] * 255)
      this.data[i * 4 + 1] = 0
      this.writeFront(i)
    }
    this.map.needsUpdate = true
  }
  writeFront(i, edge = this.surge[i]) {
    this.front[4 * i] = Math.round(255 * clamp(this.film[i]))
    this.front[4 * i + 1] = encodeLevel(this.runup[i])
    this.front[4 * i + 2] = encodeLevel(this.drain[i])
    this.front[4 * i + 3] = Math.round(255 * clamp(edge))
  }
  // Footfalls are sparse. Read four CPU texels per page just at contact,
  // matching the filtered sand the player sees without a GPU readback.
  poreAt(x, z, layer) {
    const { left, south, span } = pages[layer]
    const w = this.w, rows = .75 * w
    const a = clamp((x - left) * w / span - .5, 0, w - 1)
    const b = clamp((z - south) * w / span - .5, 0, rows - 1)
    const ix = Math.min(Math.floor(a), w - 2), iy = Math.min(Math.floor(b), rows - 2)
    const u = a - ix, v = b - iy, data = this.data
    const i = 4 * (layer * this.pageSize + iy * w + ix), j = i + 4 * w
    const near = data[i] * (1 - u) + data[i + 4] * u
    const far = data[j] * (1 - u) + data[j + 4] * u
    return (near * (1 - v) + far * v) / 255
  }
  sample(x, z) {
    if (this.pages === 2) {
      const d = surveyDistance(x, z)
      if (d <= -.5) return this.poreAt(x, z, 0)
      if (d < .5) {
        const blend = smooth(-.5, .5, d)
        return this.poreAt(x, z, 0) * (1 - blend) + this.poreAt(x, z, 1) * blend
      }
    }
    // At the chart edge the roaming bed fills only the masked fraction.
    const layer = this.pages - 1
    const { left, south, span } = pages[layer]
    const u = (x - left) / span, v = (z - south) / (0.75 * span)
    const mask = smooth(0, layer ? .012 : .043, Math.min(u, 1 - u, v, 1 - v))
    const fixed = mask ? this.poreAt(x, z, layer) * mask : 0
    if (mask === 1 || !this.windowActive) return fixed
    const pool = this.roaming
    const weight = poolWeight(x, z, pool.bounds)
    if (!weight) return fixed
    const moving = pool.sample(pool.sandHistory.bytes, x, z, 4) / 255
    return fixed + moving * weight * (1 - mask)
  }
  brush(x, z, rx, rz, angle, strength, stone = false) {
    const c = Math.cos(angle),
      s = Math.sin(angle),
      w = this.w,
      r = Math.max(rx, rz) * 1.7
    for (let layer = 0; layer < this.pages; layer++) {
      const { left, south, span } = pages[layer],
        k = w / span
      if (layer && !stone) continue
      for (
        let v = Math.max(0, Math.floor((z - r - south) * k));
        v < Math.min(0.75 * w, (z + r - south) * k);
        v++
      )
        for (
          let u = Math.max(0, Math.floor((x - r - left) * k));
          u < Math.min(w, (x + r - left) * k);
          u++
        ) {
          const dx = (u + 0.5) / k + left - x,
            dz = (v + 0.5) / k + south - z
          const d = Math.hypot((c * dx - s * dz) / rx, (s * dx + c * dz) / rz),
            j = (layer * this.pageSize + v * w + u) * 4
          this.data[j + 2] = Math.max(this.data[j + 2], 255 * strength * (1 - smooth(0.49, 1.48, d)))
          if (stone) this.data[j + 3] = Math.max(this.data[j + 3], 255 * (1 - smooth(0.62, 1.48, d)))
        }
    }
  }
  writeFoam(i, byte) {
    if (this.data[4 * i + 1] === byte) return
    this.data[4 * i + 1] = byte
    if (this.pages === 2 && this.map.userData.resident)
      markRows(
        this.map,
        +(i >= this.pageSize),
        Math.floor((i % this.pageSize) / this.w),
        1,
        i % this.w,
        1,
      )
  }
  bubbles(x, z, power) {
    this.basins?.flush()
    this.local(x, z)?.splash(x, z, power, true)
    // One physical splash above. Where the shader blends two surveys,
    // both must see the full drop or the blend attenuates it a second time.
    const d = this.pages === 1 ? -1 : surveyDistance(x, z)
    for (let layer = d >= .5 ? 1 : 0; layer <= (d > -.5 ? 1 : 0); layer++) {
      const i = surveyLayerIndex(x, z, this.w, layer)
      if (i < 0) continue
      if (this.survey?.pipeline) this.survey.bubbles.push(i, power)
      else this.depositFoam(i, power)
    }
  }
  depositFoam(i, power) {
    const moving = this.advected[i]
    if (moving) this.sectors.resumeFoam(this, moving)
    const old = moving ? this.foam[i] : (this.offshoreFoam.get(i) ?? 0)
    const next = old + (1 - old) * Math.min(0.42, power * 0.39)
    if (moving) this.foam[i] = this.nextFoam[i] = next
    else this.offshoreFoam.set(i, next)
    this.writeFoam(i, Math.round(255 * next))
  }
  // Reconstruct the slower survey between ticks. Keep first frames,
  // seeks and long gaps live instead of interpolating stale currents.
  currentBlend(time) {
    return this.currentInterval ? clamp((time - this.last) / this.currentInterval) : 1
  }
  saveCurrent(afterSolve) {
    const { currentFrames, current, sectors, w, pageSize } = this
    if (!sectors.indexed) {
      currentFrames.set(current, current.length)
      return
    }
    // Copy each span once. Continuous sectors keep the previous tick.
    // A returning sector seeds both slots with its first live solution.
    let deferred = false
    for (const { layer, water, resumed } of sectors.ranges) {
      if (resumed !== afterSolve) {
        deferred = true
        continue
      }
      for (const span of water) {
        let at = 4 * (layer * pageSize + span.start * w + span.x)
        for (let j = 0; j < span.count; j++, at += 4 * w)
          currentFrames.copyWithin(current.length + at, at, at + 4 * span.width)
      }
    }
    return deferred
  }
  // Start only after the draw has deposited this frame's spray. The worker
  // owns a snapshot, never the live basin or the textures being displayed.
  submitSurvey() {
    const survey = this.survey
    if (!survey || survey.sent) return
    survey.sent = true
    const job = this.parallel.start(survey.time, survey.args)
    if (job) {
      survey.started = true
      job.then((packet) => {
        if (this.survey === survey) survey.packet = packet
      })
    }
  }
  replayImpacts({ bubbles, splashes }) {
    this.contact.pendingSplashes = null
    for (let i = 0; i < bubbles.length; i += 2) this.depositFoam(bubbles[i], bubbles[i + 1])
    for (let i = 0; i < splashes.length; i += 2) this.contact.deposit(splashes[i], splashes[i + 1])
  }
  // Publish a completed survey before movement. Leave failed asynchronous
  // jobs for update(), where the new simulation time is known.
  flushSurvey(profile, keepPending = false) {
    this.basins?.flush()
    const survey = this.survey
    if (!survey || (keepPending && survey.pipeline && !survey.packet)) return
    this.survey = null
    const start = profile ? performance.now() : 0
    this.finishUpdate(survey.time, survey.previous, survey.args, survey.packet)
    if (survey.pipeline) this.replayImpacts(survey)
    if (profile) {
      if (survey.sentAt != null) profile.ageMs = start - survey.sentAt
      profile.commitMs = performance.now() - start
      if (survey.started) profile.worker = survey.packet ? 'completed' : 'fallback'
    }
  }
  update(time, hour = 9.7, player = null, background = false, profile = null, frame = null) {
    // Also cover manual stepping and switching out of the interactive loop.
    // A slow worker may span several fast display frames. Keep advancing
    // the local water. Never queue a second survey or wait to draw.
    const pipeline = background && this.parallel?.pipeline
    if (this.survey?.pipeline && time < this.survey.time) this.reset()
    this.flushSurvey(profile, pipeline)
    // The transport times out from actual dispatch. A slow frame can be
    // mostly over before dispatch, so simulation age is a poor deadline.
    // After a timeout do one local solve through the current time instead
    // of solving both the missed tick and the new tick in the same frame.
    const failed = this.survey?.pipeline && this.survey.packet === null
    if (failed) {
      const survey = this.survey
      this.survey = null
      this.replayImpacts(survey)
      if (profile) {
        profile.worker = 'fallback'
        if (survey.sentAt != null) profile.ageMs = performance.now() - survey.sentAt
      }
    }
    const begin = profile ? performance.now() : 0
    this.pending = null
    if (time < this.last) this.reset()
    // The plunge pool has its own clock above the fixed coastal grids.
    const finishing = this.creek?.advance(time, player, !!frame)
    const asleep = this.inland
    const wasAtFalls = this.atFalls
    const fixedSleeping = !this.sectors.cove
    this.inland = this.pages > 1 && !!player && player.z >= (asleep ? 26 : 28)
    // The plunge pool has its own 60 Hz solve. At the bend even the
    // nearest corner of the fixed sand grid is over 16 m away. Keep the
    // lower stream moving, but park the western beach and its survey as
    // on the ridge. Wake before reaching the creek/stream overlap.
    if (!this.survey) {
      const margin = wasAtFalls ? .75 : 0
      this.atFalls = this.pages > 1 && !!player && !!this.creek &&
        player.x >= 9.5 - margin && player.x <= 19 + margin &&
        player.z >= 20.5 - margin && player.z <= 27 + margin
      this.sectors.select(player, this.inland || this.atFalls)
    }
    // Without the beach work there is little to overlap. A late mesh
    // reply otherwise costs a timer plus a second build on the same
    // frame. Let the current frustum request the exact mesh locally.
    const overlap = pipeline && !this.atFalls
    // Reconstruct the visible waterfall from the completed creek tick
    // while advancing the independent coastal grids on this thread.
    if (finishing) {
      frame.creek = finishing.then(valid => {
        if (!valid || !overlap) return valid
        frame.falls = this.startFalls?.(time, player)
        return frame.falls?.join() ?? true
      })
    } else if (overlap && frame) frame.falls = this.startFalls?.(time, player)
    const moved = this.window?.advance(player, time)
    const windowEnd = profile ? performance.now() : 0
    if (moved) this.writeWindow(hour)
    const windowPacked = profile ? performance.now() : 0
    if (profile) {
      profile.basinsMs = windowEnd - begin
      profile.basinWork = { window: windowEnd - begin, pool: 0, sand: 0, spring: 0 }
      profile.atlasMs = windowPacked - windowEnd
    }
    const previous = this.last
    const first = previous < 0
    const dt = first ? 0.07 : time - previous
    // Only the legacy worker starts before the basin solves. Moving survey
    // windows and seeks use the original path with their live links.
    let job, args, dispatch
    if (!this.survey && dt >= 0.045) {
      this.sectors.resumeFoam(this)
      const rate = dryingRate(hour)
      // Exposed water drains rapidly into sand. Pore water persists much longer.
      const decay = Math.exp((-dt * rate) / 16.5),
        drainFilm = Math.exp(-dt * (0.91 + 0.33 * rate)),
        surgeDecay = Math.exp(-dt * 2.1),
        fDecay = foamDecay(dt),
        momentum = first ? 1 : 1 - Math.exp(-dt * 7.6)
      args = [dt, rate, +first, decay, drainFilm, surgeDecay, fDecay, momentum]
      if (background && !first && !failed && this.sectors.cove && !this.windowActive && this.parallel) {
        if (pipeline) dispatch = true
        else if (background === 'deferred') this.survey = { time, previous, args }
        else job = this.parallel.start(time, args)
      }
    }
    // The ridge commits to a short replay immediately. Keep that budget
    // through a move to another sleeping region until the basins wake.
    const gap = this.pool?.time == null ? 0 : time - this.pool.time
    const shortReplay = gap > replayLimit + 0.005 || (fixedSleeping && this.pool?.sleepUntil > -Infinity)
    if (this.pool && !this.sectors.cove) {
      // Only record the missed interval here. A fresh splash may need
      // the old air drained before the player returns.
      if ((this.inland || this.atFalls || shortReplay) && gap > wakeInterval + 0.005) {
        this.pool.sleepUntil = this.sand.sleepUntil = time - wakeInterval
      }
      // A direct falls start can have a live stream but no beach clock.
      if (!this.atFalls && this.spring.time != null && time - this.spring.time > wakeInterval + 0.005 &&
          (this.inland || shortReplay || time - this.spring.time > replayLimit + 0.005))
        this.spring.sleepUntil = time - wakeInterval
    }
    if (this.pool && (this.sectors.cove || this.atFalls)) {
      // Advance each fixed clock independently. Faster displays can present
      // multiple frames before any of the packed water surfaces change.
      // The headlands and offshore boundary put the same basins to sleep
      // as the ridge. Once the gap exceeds stepTo's replay window, use
      // the ridge wake budget there too. Keep short crossings continuous.
      const catchUp = asleep || (fixedSleeping && shortReplay) ? wakeInterval : replayLimit
      const start = profile ? performance.now() : 0
      if (fixedSleeping && !this.atFalls) this.pool.wakeAir(time, catchUp)
      const split = !this.atFalls && pipeline && this.basins?.start(time, catchUp)
      const pool = !this.atFalls && !split && this.pool.advance(time, catchUp)
      const poolEnd = profile ? performance.now() : 0
      if (fixedSleeping && !this.atFalls) this.sand.wakeAir(time, catchUp)
      const sand = !this.atFalls && this.sand.advance(time, catchUp)
      const sandEnd = profile ? performance.now() : 0
      const streamBudget = wasAtFalls ? replayLimit : this.spring.sleepUntil > -Infinity ? wakeInterval : catchUp
      if (fixedSleeping && !wasAtFalls) this.spring.wakeFoam(time, streamBudget)
      const stream = this.spring.advance(time, streamBudget)
      const solved = profile ? performance.now() : 0
      if (profile) {
        profile.basinsMs += solved - start
        profile.basinWork.pool = poolEnd - start
        profile.basinWork.sand = sandEnd - poolEnd
        profile.basinWork.spring = solved - sandEnd
      }
      if (split) {
        return this.basins.join((apply) => {
          const resume = profile ? performance.now() : 0
          if (apply) apply()
          else this.pool.advance(time, catchUp)
          const packed = profile ? performance.now() : 0
          this.writeBasins(true, sand, stream)
          if (profile) {
            profile.poolWorker = apply ? 'completed' : 'fallback'
            profile.poolWaitMs = resume - solved
            profile.basinsMs += packed - resume
            profile.basinWork.pool += packed - resume
            profile.atlasMs += performance.now() - packed
          }
          this.updateSurvey(time, previous, args, dispatch, job, profile)
        })
      }
      if (pool || sand || stream) this.writeBasins(pool, sand, stream)
      if (profile) profile.atlasMs += performance.now() - solved
    }
    return this.updateSurvey(time, previous, args, dispatch, job, profile)
  }
  updateSurvey(time, previous, args, dispatch, job, profile) {
    if (!args || this.survey) return
    if (dispatch) {
      // Snapshot the freshly advanced boundary before drawing. The worker
      // runs concurrently with the rest of the frame, including GPU work.
      this.contact.coefficients(args[0], args[1])
      const { retention, film, runoff } = this.contact
      const sentAt = profile ? performance.now() : undefined
      const result = this.parallel.start(time, [...args, retention, film, runoff])
      if (result) {
        if (profile) profile.dispatchMs = performance.now() - sentAt
        const survey = { time, previous, args, sentAt, pipeline: true, sent: true, started: true,
          bubbles: [], splashes: [] }
        this.survey = survey
        this.contact.pendingSplashes = survey.splashes
        result.then((packet) => {
          if (this.survey === survey) survey.packet = packet
        })
        return
      }
    }
    if (job) {
      this.pending = job
      const waiting = profile ? performance.now() : 0
      return job.then((packet) => {
        if (this.pending !== job) return false
        this.pending = null
        if (profile) {
          profile.waitMs = performance.now() - waiting
          profile.worker = packet ? 'completed' : 'fallback'
        }
        this.finishUpdate(time, previous, args, packet)
        return true
      })
    }
    this.finishUpdate(time, previous, args)
  }
  finishUpdate(time, previous, args, packet) {
    const [dt, rate, first] = args
    this.currentInterval = first || dt > 0.1 ? 0 : dt
    this.last = time
    // A drop can land beyond the active flow cells. Fade those short
    // bubble patches independently so the texture never holds a stale ring.
    if (this.offshoreFoam.size) {
      const collapse = Math.exp(-dt / 0.34)
      for (const [i, amount] of this.offshoreFoam) {
        const next = amount * collapse
        const byte = Math.round(255 * next)
        this.writeFoam(i, byte)
        if (byte) this.offshoreFoam.set(i, next)
        else this.offshoreFoam.delete(i)
      }
    }
    this.sectors.preserveFoam(this.foam, this.nextFoam, time, first)
    const resumed = this.currentInterval && this.saveCurrent(false)
    this.contact.begin(dt, rate, this.sectors)
    if (this.kernel) this.kernel(time, ...args, packet)
    else this.reference(time, ...args)
    if (resumed) this.saveCurrent(true)
    this.contact.finish()
    const temp = this.foam
    this.foam = this.nextFoam
    this.nextFoam = temp
    if (this.pool) holdRunup(this, time, previous)
    uploadPage(this.currentMap, this.sectors, 2)
    uploadPage(this.map, this.sectors, 2)
  }
  reference(time, dt, rate, first, decay, drainFilm, surgeDecay, fDecay, momentum) {
    const signal = this.contact.signal
    const sample = { swell: 0, rate: 0 }
    const step = Math.min(0.18, dt) * this.w
    const q = this.flow.map?.image.data
    for (const { start, count } of this.sectors.ranges)
      for (let id = start, end = Math.min(start + count, this.cells.length); id < end; id++) {
        const { x, z, y, i, wave, fx, fz, basin: pool, poolIndex: at } = this.cells[id]
        const stream = at >= 0 && pool === this.spring
        const weight = this.cells[id].blend || 0
        const raw = weight === 1 ? 0 : wave ? seaLevel(wave, time, sample) : tide(x, z, time)
        // Reuse the cached offshore coefficients at the coupling boundary.
        const localHeight = weight
          ? stream || pool === this.roaming
            ? pool.sample(pool.waterline, x, z)
            : pool.waterline[at]
          : 0
        const level = raw + (localHeight - raw) * weight,
          d = level - y
        const contact = smooth(-0.003, 0.005, d)
        const shelter = this.data[4 * i + 2] / 255
        this.film[i] = Math.max(contact, this.film[i] * drainFilm)
        this.wet[i] = Math.max(
          smooth(-0.011, 0.003, d),
          this.wet[i] * (decay + (1 - decay) * 0.37 * shelter),
        )
        // Backtrace along the local surge. Suppress the velocity component
        // into stone and let part of the foam cling to each contour.
        const proximity = q ? 1 - smooth(0.0, 1.15, q[4 * i + 2] / 127.5) : 0
        const nx = proximity ? (q[4 * i] - 128) / 127 : 0,
          nz = proximity ? (q[4 * i + 1] - 128) / 127 : 0
        const rateAtCell = first ? 0 : (level - this.previousHeight[i]) / dt
        const rise = wave ? sample.rate * (1 - weight) + weight * rateAtCell : rateAtCell
        const swell = stream
          ? (wave ? sample.swell : raw) * (1 - weight)
          : wave
            ? sample.swell * (1 - weight) + level * weight
            : level
        const turbulence = weight ? pool.shear[at] * weight : 0
        const breaking = (1 - weight) * breakerStrength(swell, rise, d, y) + turbulence * 0.85
        const surge = clamp(0.98 * rise + 4.9 * swell + 0.34 * breaking, -0.77, 1.42)
        // Remove inward velocity at rock. Some momentum returns seaward
        // and some is diverted along the tangent, meeting the backwash.
        const projected = surge * (fx * nx + fz * nz)
        const incoming = weight
          ? projected * (1 - weight) + weight * (pool.model.u[at] * nx + pool.model.v[at] * nz)
          : projected
        const push = proximity * (Math.min(0, incoming) * 1.36 + Math.max(0, incoming) * 0.46)
        const wetFlow = smooth(-0.031, 0.081, d)
        const outflow = (1 - smooth(-0.07, 0.095, rise)) * (1 - smooth(0.0, 0.25, d)) * 0.29
        const outer = i >= this.pageSize
        const k = step / (outer ? 136 : 48)
        const tx =
          wetFlow * (surge * fx - push * nx - (outer ? outflow * fx : 0)) * (1 - weight) +
          (weight ? weight * pool.model.u[at] : 0)
        const tz =
          wetFlow * (surge * fz - push * nz - (outer ? outflow * fz : outflow)) * (1 - weight) +
          (weight ? weight * pool.model.v[at] : 0)
        const vx = this.velocityX[i],
          vz = this.velocityZ[i]
        const meeting = clamp(-2.4 * (vx * tx + vz * tz) + 0.34 * turbulence)
        this.velocityX[i] = vx + (tx - vx) * (momentum + (1 - momentum) * weight)
        this.velocityZ[i] = vz + (tz - vz) * (momentum + (1 - momentum) * weight)
        const j = 4 * i
        if (j < this.current.length) {
          this.current[j] = clamp(Math.round(128 + 80 * this.velocityX[i]), 0, 255)
          this.current[j + 1] = clamp(Math.round(128 + 80 * this.velocityZ[i]), 0, 255)
          this.current[j + 2] = Math.round(255 * breaking)
          this.current[j + 3] = Math.round(
            255 * clamp(meeting + 0.83 * proximity * Math.max(0, -incoming)),
          )
        }
        // The wave runs higher on the incoming face. Record the maximum
        // separately for the draining sheet and the stain in the stone.
        const attack =
          clamp(0.44 * surge + 0.86 * Math.max(0, -incoming)) *
          proximity *
          smooth(-0.105, 0.139, level) *
          (0.63 + 0.37 * wetFlow)
        if (j < signal.length) {
          // The small wave solver intersects this time-dependent level with
          // the whole elevation range of the rock, including smaller cobbles.
          const power = clamp(
            0.94 * Math.abs(rise) +
              0.35 * Math.abs(surge) * (1 - weight) +
              0.33 * turbulence +
              0.29 * breaking +
              0.28 * meeting,
          )
          signal[j] = clamp(Math.round(128 + level * 312), 0, 255)
          signal[j + 1] = Math.round(255 * power)
          signal[j + 3] = Math.round(128 + 126 * clamp(rise * 2, -1, 1))
          if (this.contact.active[i]) {
            const drive = clamp(
              (1.12 * attack + 0.24 * power * wetFlow) * (0.72 + 0.28 * smooth(-0.12, 0.14, rise)),
            )
            this.contact.soak(i, level, drive, rise, contact)
          }
        }
        const reach = level + 0.21 * attack
        this.runup[i] = Math.max(reach, this.runup[i] - dt * 0.015 * rate * (1 - 0.29 * shelter))
        this.drain[i] = Math.max(reach, this.drain[i] - dt * 0.18)
        this.surge[i] = Math.max(attack, this.surge[i] * surgeDecay)
        this.writeFront(i, !stream && y >= 0 && !this.data[j + 3] ? 0 : this.surge[i])
        this.previousHeight[i] = level
        const du = -k * this.velocityX[i],
          dv = -k * this.velocityZ[i]
        const a = Math.floor(du),
          b = Math.floor(dv),
          index = i + a + b * this.w
        const u = du - a,
          v = dv - b,
          h = this.foam
        const advected =
          index < (outer ? this.pageSize : 0) || index + this.w + 1 >= (outer ? h.length : this.pageSize)
            ? 0
            : (h[index] * (1 - u) + h[index + 1] * u) * (1 - v) +
              (h[index + this.w] * (1 - u) + h[index + this.w + 1] * u) * v
        const lead = (1 - smooth(0.004, 0.064, Math.abs(d))) * (0.16 + 0.73 * smooth(-0.13, 0.57, surge))
        const ejected =
          proximity * smooth(-0.035, 0.105, d) * clamp(attack * 1.85 + Math.max(0, -incoming) * 0.58)
        const source = Math.max(
          lead,
          ejected,
          0.8 * breaking,
          meeting * 0.9,
          0.63 * proximity * wetFlow * smooth(0.0, 0.12, level),
        )
        const aged = Math.max(advected, this.foam[i] * (0.48 + 0.32 * proximity)) * fDecay
        const background = clamp(Math.max(source, aged) + 0.17 * source * aged * (1 - aged))
        this.nextFoam[i] = weight
          ? background * (1 - weight) + weight * (stream ? pool.foam[at] : pool.model.c[at])
          : background
        this.data[4 * i] = Math.round(clamp(this.wet[i]) * 255)
        this.data[4 * i + 1] = Math.round(clamp(this.nextFoam[i]) * 255)
      }
  }
}
