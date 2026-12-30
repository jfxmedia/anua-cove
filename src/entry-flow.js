import { clamp, rng, smooth } from './coast.js'

// The impact is much shorter than a wave tick. Advance the rim and shed
// mass on the same clock at 30 and 60 Hz, including the first partial frame.
export const rate = 180
const dt = 1 / rate, g = 9.81
const { hypot, sqrt, min, max, cos, sin, PI } = Math
export const sectors = 56
const sphere = 4 * PI / 3

// Approximate the neck as a cylindrical void one footprint below the
// surface. Hydrostatic pressure reverses its initial expansion. Surface
// tension (sigma/rho in SI units) becomes important near pinch-off.
function closeNeck(neck) {
  neck.velocity -= dt * (g + .000072 / max(.002, neck.width) ** 2)
  neck.width += dt * neck.velocity
  return neck.width <= 0
}

export function entryProfile(vx, vy, vz, depth, body = {}) {
  const { radius = .035, halfHeight = radius, slopeX = 0, slopeZ = 0,
    waterVx = 0, waterVy = 0, waterVz = 0, angle = 0, spin = 0, seed } = body
  const normal = hypot(1, slopeX, slopeZ)
  const down = max(0, -(body.relativeVy ?? (vy - waterVy - slopeX * vx - slopeZ * vz)) / normal)
  // Remove the inwards component before transferring tangential momentum.
  const tx = vx - waterVx - down * slopeX / normal
  const tz = vz - waterVz - down * slopeZ / normal
  const along = hypot(tx, tz)
  const footprint = radius * sqrt(radius / halfHeight)
  const wet = sqrt(clamp(depth / (2 * halfHeight)))
  const speed = wet * hypot(down, .38 * along)
  const energy = min(1.58, speed / 6.1 * sqrt(footprint / .035))
  // Deep-seal time ~2.03 sqrt(R/g) (Rabbi et al., JFM 2021, §3).
  // Use the wetted footprint, and suppress pinch-off when the bed cuts
  // through the neck, the entry skims or little air can be entrained.
  const froude = down / sqrt(g * radius)
  const closure = smooth(2.1, 5.2, froude) * smooth(.18, .65, down / max(.01, down + along))
    * smooth(1.9, 4.8, depth / radius) / (1 + .7 * Math.abs(spin * radius) / max(.1, down))
  // Predict the same collapse for the audio scheduler. The live solve
  // also uses the changing aperture and the final inward speed.
  const expansion = min(.075 * down, .61 * sqrt(g * footprint)) * sqrt(closure)
  const neck = { width: footprint, velocity: expansion }
  let ticks = 0
  if (closure > .08) {
    do { ticks++ } while (!closeNeck(neck))
  }
  return { radius, footprint, wet, angle, spin, seed, depth, waterVx, waterVy, waterVz,
    slopeX, slopeZ, down, tx, tz, speed, energy, delay: ticks / rate, closure, expansion,
    power: 1.3 * energy, stone: body.sunkStone }
}

export function newEntry(x, y, z, t, profile, fallback) {
  const random = rng(profile.seed ?? fallback)
  // Only a shallow layer rides up with a broad stone. Reserve some of
  // this displaced water for the recoil if the neck is going to close.
  const { radius, footprint, speed, wet, closure } = profile
  const volume = min(.00052, sphere * footprint ** 2 * min(radius, .05) * wet ** 2 * min(.76, .14 * speed))
  const e = { ...profile, x, y, z, t, tick: 0, random, cx: x, cz: z, ux: profile.tx, uz: profile.tz, sink: profile.down,
    neck: { width: profile.footprint, velocity: profile.expansion },
    volume, recoil: closure > .08 ? .22 * closure : 0, plunge: 0, closed: false, sheets: [], budget: 0 }
  launch(e, false)
  return e
}

// Each node carries part of the free edge. Unequal wetting and the
// projected broad face affect several neighbours, not independent pixels.
function launch(e, jet) {
  const { random, tx, tz, footprint, radius, angle, wet, spin, speed, closure } = e
  const phase = random(), n = jet ? sectors / 2 : sectors
  const r = jet ? .42 * footprint * sqrt(closure) : footprint
  const broad = clamp(footprint / radius - .76, 0, .46)
  const side = wet * spin * radius
  const patches = Array.from({ length: 11 }, () => random() - .5)
  const lift = jet ? min(.54 * e.down, -2.34 * e.neck.velocity) * sqrt(closure) : .31 * speed
  const nodes = []
  for (let i = 0; i < n; i++) {
    const a = 2 * PI * (phase + i / n), dx = cos(a), dz = sin(a)
    const axis = cos(a - angle)
    const k = i * patches.length / n, h = Math.floor(k)
    const patch = patches[h] * (1 - k + h) + patches[(h + 1) % patches.length] * (k - h)
    const slip = wet * (tx * dx + tz * dz) + side * axis
    const flux = clamp(.81 + .5 * patch + (jet ? .04 : .18) * slip + .16 * (random() - .5), 0, 1.35)
    const shape = jet ? 1 : 1 + broad * (2 * axis * axis - 1)
    const spread = jet ? -3.8 * r : (.27 * speed + .09 * slip) * sqrt(flux)
    const drift = jet ? .075 : .23 * wet
    const up = lift * (jet ? .97 + .16 * patch : (.52 + .59 * flux) * (1 + .21 * patch))
    const vx = drift * tx + e.waterVx - up * e.slopeX
    const vz = drift * tz + e.waterVz - up * e.slopeZ
    const x = e.cx + dx * r * shape, z = e.cz + dz * r * shape
    const y = e.y + e.waterVy * e.tick / rate + e.slopeX * (x - e.x) + e.slopeZ * (z - e.z)
    nodes.push({
      dx, dz, x, y, z, bx: x, bz: z, base: y, vx: vx + dx * spread, vz: vz + dz * spread,
      vy: up + e.waterVy + spread * (dx * e.slopeX + dz * e.slopeZ),
      ux: vx + dx * (jet ? 0 : .53 * spread), uz: vz + dz * (jet ? 0 : .53 * spread),
      flux, strain: 0, mass: 1, film: 1, live: flux > .14 && up > .12, torn: false, opening: 0,
      strength: (.88 + .58 * random()) * (jet ? .65 : 1) * sqrt(flux),
      loss: random(), beads: sqrt(radius / .035) * (jet ? 1.75 : 3.3) * min(1.6, speed / 5),
    })
  }
  const total = nodes.reduce((s, p) => s + (p.live ? p.flux : 0), 0)
  const water = e.volume * (jet ? e.recoil : 1 - e.recoil)
  for (const p of nodes) p.volume = p.live ? water * p.flux / total : 0
  e.sheets.push({ nodes, r, phase, jet })
}

// Transfer the moving rim's velocity to a bead as it pinches off. Its
// ballistic return, wet rock contact and pressure impulse use the common
// spray receiver. No future launch times are put in the particle pool.
function shed(e, p, amount, open, emit) {
  const { random } = e
  p.loss += amount * p.beads
  p.film = max(0, p.film - amount)
  while (p.loss >= 1) {
    p.loss--
    // Fine ejecta escape first. The rim collects water in its tips as
    // it retracts. Their heavier drops leave nearer the lip velocity.
    const tip = clamp(.68 * (1 - p.film) + .52 * open + .33 * p.strain)
    const scatter = (.09 + .2 * random()) * e.speed * (1 - .73 * tip)
    const peel = random() * scatter
    const cross = (random() - .5) * .5 * scatter
    const size = (.0012 + .0024 * tip + .0022 * random() ** 2) * sqrt(e.radius / .035)
    const r = min(.009, size, Math.cbrt(.53 * p.volume * p.mass / sphere))
    const vy = p.vy + scatter * (.16 + .84 * random())
    const vx = p.vx + .06 * e.wet * e.tx + p.dx * peel - p.dz * cross
    const vz = p.vz + .06 * e.wet * e.tz + p.dz * peel + p.dx * cross
    if (r <= .001 || e.budget >= 310) continue
    const volume = sphere * r ** 3
    p.mass -= volume / p.volume
    e.budget++
    emit?.({ x: p.x, y: p.y, z: p.z, t: e.t + e.tick / rate, vx, vy, vz, r, volume, stone: true })
  }
}

function advanceRim(e, sheet, emit, pool) {
  const { nodes, jet, r } = sheet
  const n = nodes.length
  // Couple neighbouring parcels until the stretching film breaks.
  // Apply equal and opposite impulses before advecting either endpoint.
  for (let i = 0; i < n; i++) {
    const p = nodes[i], q = nodes[(i + 1) % n]
    if (!p.live || !q.live) continue
    const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z
    const span = hypot(dx, dy, dz)
    const strain = max(0, span / (2 * PI * r / n) - 1)
    // A thinning bridge fails before a well-fed one. Once cut, its
    // edges retract at the capillary speed sqrt(2 sigma / rho h).
    const height = max(.006, .5 * (p.y - p.base + q.y - q.base))
    const thickness = (p.mass * p.volume + q.mass * q.volume) / max(.00001, 2 * height * span)
    p.strain = clamp(strain / ((2.2 + 3.6 * smooth(.00012, .001, thickness)) * p.strength))
    if (p.torn || p.strain >= 1) {
      p.torn = true
      const speed = sqrt(.000144 / max(.000035, thickness * (.23 + .77 * p.film)))
      p.opening = min(1, p.opening + dt * speed / max(.025, height))
      continue
    }
    const tension = dt * 175 * strain / (1 + strain)
    p.vx += tension * dx
    p.vy += tension * dy
    p.vz += tension * dz
    q.vx -= tension * dx
    q.vy -= tension * dy
    q.vz -= tension * dz
  }
  let live = false
  for (let i = 0; i < n; i++) {
    const p = nodes[i]
    if (!p.live) continue
    const prev = nodes[(i + n - 1) % n], next = nodes[(i + 1) % n]
    const open = !next.live || !prev.live ? 1 : max(p.opening, prev.opening)
    // The foot runs out along the surface. A taut film pulls the lip
    // back toward its foot while gravity turns the sheet over.
    p.ux += dt * 23 * (e.waterVx - p.ux)
    p.uz += dt * 23 * (e.waterVz - p.uz)
    p.bx += p.ux * dt
    p.bz += p.uz * dt
    const pull = jet ? 5 : 116
    p.vx += dt * (pull * (p.bx - p.x) + 3 * (e.waterVx - p.vx))
    p.vz += dt * (pull * (p.bz - p.z) + 3 * (e.waterVz - p.vz))
    p.vy -= dt * g
    const before = p.y - p.base
    p.x += dt * p.vx
    p.z += dt * p.vz
    p.y += dt * p.vy
    p.base += dt * (e.waterVy + p.ux * e.slopeX + p.uz * e.slopeZ)
    if (pool && p.vy < 0) p.base = pool.level(p.x, p.z, p.base)
    if (p.y <= p.base) {
      // Only the water still carried by this tongue comes back here.
      // Separated beads have their own landing sites and times.
      const lag = dt * clamp((p.base - p.y) / max(.000001, before + p.base - p.y))
      pool?.land(p.x - p.vx * lag, p.z - p.vz * lag, p.vx, p.vy, p.vz, p.volume * p.mass, true)
      p.live = false
      continue
    }
    const stretch = hypot(p.y - p.base, p.x - p.bx, p.z - p.bz) / r
    const drain = .81 + 4.8 * open + 3 * p.strain + (jet ? .26 : .59) * stretch
    if (p.film > 0) shed(e, p, min(p.film, dt * drain / p.strength), open, emit)
    live = true
  }
  return live
}

// Drag on the immersed stone shifts the cavity and shortens the wake.
// The pressure rebound is fired once and only for a closed air pocket.
export function advanceEntry(e, time, wake, emit, pool) {
  const target = Math.floor((time - e.t) * rate + 1e-7)
  if (target < e.tick || target > 2 * rate) return false
  while (e.tick < target) {
    e.tick++
    for (let j = e.sheets.length - 1; j >= 0; j--)
      if (!advanceRim(e, e.sheets[j], emit, pool)) e.sheets.splice(j, 1)
    if (e.closed) continue
    const drag = 1 / (1 + dt * .105 * hypot(e.ux, e.uz, e.sink) / e.radius)
    e.ux *= drag
    e.uz *= drag
    e.sink *= drag
    // The pressure pocket follows only a fraction of the projectile's
    // travel. Stop feeding it when the stone reaches the bottom.
    if (e.plunge < e.depth) {
      e.cx += dt * (.49 * e.ux + e.waterVx)
      e.cz += dt * (.49 * e.uz + e.waterVz)
      e.plunge += dt * e.sink
    }
    if (closeNeck(e.neck)) {
      e.closed = true
      if (e.closure > .08) {
        wake.hit(e.cx, e.cz, -e.energy * e.closure)
        launch(e, true)
      }
    }
  }
  const b = e.stone
  if (!e.closed && !b?.resting && e.plunge < e.depth) {
    const vx = b ? b.vx - e.waterVx : e.ux, vz = b ? b.vz - e.waterVz : e.uz
    wake.moving('stone', b?.x ?? e.cx, b?.z ?? e.cz, vx, vz, e.neck.width, min(e.depth, 2 * e.radius), time)
  }
  return !e.closed || e.sheets.length > 0
}
