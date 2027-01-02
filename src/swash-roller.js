import { smooth } from './coast.js'
import { tailDepth } from './foam-drift.js'
import { meetingDrift, opposedSpeed } from './beach-flow.js'

// Restore part of a short jump smeared over several cells by the hydrostatic
// solver. Only the first compression of two wet, inward-moving sheets loads
// the middle column. The normal pressure flux then releases it under gravity.
const { min, max } = Math
const gravity = 9.81

// Only the water running back into a front contributes velocity head.
// Limit it by the available sheet. This supports the visible roll and
// its foam, never the water depth used for transport or contact speed.
function backwashHead(depth, ahead) {
  const back = max(0, -ahead)
  return min(2 * depth, back * back / (2 * gravity))
}

// One byte per sign, in tenths of a millimetre. Each of four adjacent
// faces may contribute at most 63 units to the same cell.
export const faceScale = 0.0001

export function pileUp(model, i, [step, ax, az], fraction) {
  const { bed, depth: h, u, v, c } = model
  const l = i - step,
    r = i + step
  const a = u[l] * ax + v[l] * az
  const b = -u[r] * ax - v[r] * az
  if (a <= 0 || b <= 0 || min(h[i], h[l], h[r]) <= 0.01) return 0
  // Bound each donor by its arriving discharge and leave a continuous
  // sheet over the bed. A diagonal crosses a longer cell.
  const across = ax && az ? fraction * Math.SQRT1_2 : fraction
  const dl = h[l] * min(0.32, a * across) * min(1, h[l] / h[i])
  const dr = h[r] * min(0.32, b * across) * min(1, h[r] / h[i])
  const supply = dl + dr
  if (!supply) return 0
  const f = dl / supply,
    g = 1 - f
  const vx = f * u[l] + g * u[r],
    vz = f * v[l] + g * v[r]
  // Potential cost per unit depth transferred, divided by gravity, is
  // q*(1-f*g) minus the drop in surface elevation. Inelastic mixing
  // releases at least the kinetic head below for any q <= supply.
  const drop = f * (bed[l] + h[l]) + g * (bed[r] + h[r]) - (bed[i] + h[i])
  const opposing = f * g * ((u[l] - u[r]) ** 2 + (v[l] - v[r]) ** 2)
  const mixing = (h[i] / (h[i] + supply)) * ((u[i] - vx) ** 2 + (v[i] - vz) ** 2)
  const head = drop + (opposing + mixing) / (2 * gravity)
  const q = min(supply, 0.032, (0.9 * max(0, head)) / (1 - f * g))
  if (!q) return 0
  const ratio = q / (h[i] + q)
  u[i] += ratio * (vx - u[i])
  v[i] += ratio * (vz - v[i])
  c[i] += ratio * (f * c[l] + g * c[r] - c[i])
  h[i] += q
  h[l] -= f * q
  h[r] -= g * q
  return q
}

// The aerated top of a breaking wave can run over the returning sheet.
// Transport its coverage and horizontal motion separately from the water
// volume, submerged air and the pressure impulse above. Inspired by the
// moving roller in Zicore/Swash. All distances here are in island metres.
export class SurfaceRoller {
  constructor(n) {
    this.air = new Float32Array(n)
    this.u = new Float32Array(n)
    this.v = new Float32Array(n)
    this.cover = new Float32Array(n)
    this.mx = new Float32Array(n)
    this.mz = new Float32Array(n)
    this.ridge = new Float32Array(n)
    this.relief = new Uint8Array(4 * n)
    this.firstRow = this.endRow = 0
  }
  reset() {
    this.relief.fill(0)
    this.firstRow = this.endRow = 0
    this.air.fill(0)
    this.ridge.fill(0)
    this.front?.reset()
    this.u.fill(0)
    this.v.fill(0)
  }
  // Even on the freshest patch, leave some shear against the sheet.
  follow(i) {
    return min(0.9, 1.6 * this.air[i])
  }
  // At a meeting the centre can be almost motionless. Measure the
  // two entering streams along the same four cuts as the hydraulic
  // jump. Thin foam can bunch even on a falling water level. Reject
  // tangential slip, single fronts and corners blocked by dry sand.
  gather(pool, i, closing, dt, retained = 0) {
    const { axes, dx, w, solid, weight, model } = pool
    const { depth, u, v } = model
    const supply = this.cover
    let height = 0
    for (let axis = 0; axis < 4; axis++) {
      const direction = axes[axis], step = direction[0]
      const l = i - step, r = i + step
      if (supply[l] <= 0.012 || supply[r] <= 0.012) continue
      const x = direction[1], z = direction[2]
      const a = u[l] * x + v[l] * z, b = -(u[r] * x + v[r] * z)
      if (a <= 0 || b <= 0 || solid[l] || solid[r] || min(weight[l], weight[r]) <= 0) continue
      const foam = min(supply[l], supply[r])
      const h = min(depth[l], depth[r])
      if (h < 0.0025) continue
      const speed = opposedSpeed(a, b)
      if (speed <= 0.04 || Math.abs((u[l] - u[r]) * z - (v[l] - v[r]) * x) > 1.5 * speed) continue
      if (axis > 1 && (solid[i - 1] || solid[i + 1] || solid[i - w] || solid[i + w] ||
          min(depth[i - 1], depth[i + 1], depth[i - w], depth[i + w]) < 0.0025)) continue
      // Dynamic head plus the thickness swept in from each side over
      // one step. Limit the stack by the shallower donor and let the
      // strongest cut own it so diagonal flow is counted only once.
      const flux = min(depth[l] * a, depth[r] * b) * (axis > 1 ? Math.SQRT1_2 : 1)
      const head = speed * speed / (2 * gravity)
      // Only the converging fraction of the film is trapped. As the
      // pinch narrows, the same inflow stacks over less than a cell.
      const width = dx / (1 + min(0.9, closing * dt * 3))
      const packed = smooth(0.012, 0.11, foam)
      const delivered = packed * 2 * flux * dt / width
      height = max(height, min(0.025, 2 * h, max(retained, packed * head) + delivered))
    }
    return height * smooth(0.12, 1.8, closing) * (1 - smooth(0.085, 0.14, depth[i]))
  }
  // Redistribute the visible surface across a wet jump. Work from one
  // completed solution, never feed this reconstruction back into the
  // pressure, contact, air or spray solvers. A lone receding step stays flat.
  shape(pool) {
    const { w, solid, weight, base, waterline, rise, breaking, front, model, drift } = pool
    const { depth, bed, n, u, v } = model
    const { relief, air } = this
    const { lip, film, drawn } = drift
    relief.fill(0, 4 * this.firstRow * w, 4 * this.endRow * w)
    let start = n
    let end = -1
    for (let i = w + 1; i < n - w - 1; i++) {
      // Blue shares the signed face atlas. It survives reversal even
      // when the red and green pressure corrections have both stopped.
      const ridge = this.ridge[i]
      if ((lip[i] > 0 || ridge) && depth[i] >= 0.0025 && depth[i] < tailDepth && weight[i] > 0) {
        // A dense film supports more overlapping walls in the deeper
        // return flow. Resolve once per wet cell for the mesh, caps and
        // shadow. Keep transported packing and air budgets unchanged.
        const bank = smooth(0.02, 0.095, film[i]) * smooth(0.02, 0.055, depth[i])
        // Additional height belongs to bubbles only. Share the positive
        // displacement channel with the toe and close holes at the pinch.
        const stack = max(lip[i] * (1 + 3.25 * bank), 0.94 * smooth(0, 0.010, ridge))
        relief[4 * i + 2] = Math.round(255 * min(1, stack))
        if (ridge) {
          const j = 4 * i + 1
          relief[j] = min(255, relief[j] + Math.round(ridge / faceScale))
        }
        // Alpha is the drawn fraction of the wet stack. Taper the
        // signal in the last traces of foam to keep ripple water clear.
        relief[4 * i + 3] = Math.round(255 * drawn[i] / max(0.015, lip[i]))
        start = min(start, i)
        end = max(end, i)
      }
      const active = max(breaking[i], min(air[i], front[i]))
      if (active < 0.01 || rise[i] <= 0 || depth[i] <= 0.006 || weight[i] <= 0 ||
          solid[i] || bed[i] > base[i] + 0.012 || i % w === 0 || i % w === w - 1) continue
      const drive = smooth(0.01, 0.6, active) * smooth(0, 0.12, rise[i])
      for (let axis = 0; axis < 2; axis++) {
        const speed = axis ? v : u
        const incoming = Math.abs(speed[i])
        if (incoming < 0.05) continue
        const dir = Math.sign(speed[i])
        const j = i + dir * (axis ? w : 1)
        if (weight[j] <= 0 || depth[j] <= 0.006 || solid[j] || bed[j] > base[j] + 0.012) continue
        const drop = waterline[i] - waterline[j]
        const ahead = dir * speed[j]
        if (drop <= 0 || ahead >= incoming) continue
        // Fast backwash can turn more of the lip forward, but a film
        // that runs out of water cannot sustain a second wall.
        const supply = depth[j] + backwashHead(depth[j], ahead)
        const turn = drive * smooth(0.006, 0.036, supply) * smooth(0.03, 0.42, incoming - ahead)
        const q = Math.round(turn * min(63, 0.16 * drop / faceScale, 0.1 * (depth[i] - 0.006) / faceScale))
        if (!q) continue
        relief[4 * i] += q
        relief[4 * j + 1] = min(255, relief[4 * j + 1] + q)
        start = min(start, i, j)
        end = max(end, i, j)
      }
    }
    // Extend packing one face under the mesh so filtering against an
    // empty texel doesn't leave a clear gap. Never relay a copy across
    // a stone or carry it back into the simulation.
    const first = start - w, last = end + w
    for (let r = 0; r < pool.rock.length; r++) {
      const i = pool.rock[r]
      if (i < first || i > last || depth[i] >= 0.03 || weight[i] <= 0) continue
      const a = 4 * i + 2
      const bank = max(
        solid[i - 1] ? 0 : relief[a - 4], solid[i + 1] ? 0 : relief[a + 4],
        solid[i - w] ? 0 : relief[a - 4 * w], solid[i + w] ? 0 : relief[a + 4 * w],
      )
      if (bank > 0) {
        relief[a] = Math.round(bank * (1 - smooth(0.004, 0.03, depth[i])))
        start = min(start, i)
        end = max(end, i)
      }
    }
    this.firstRow = Math.floor(start / w)
    this.endRow = Math.floor(end / w) + 1
    this.front?.liquid?.shape(pool)
  }
  // Called only on a rising compression. Read the water on either side
  // before pileUp alters it. A bed step with a flat surface has no drive.
  feed(pool, i, fold, dt = 1 / 30) {
    const { model, w, solid, dx } = pool
    const { bed, depth: h, u, v } = model
    const x =
      !solid[i - 1] && !solid[i + 1] && min(h[i - 1], h[i + 1]) > 0.004
        ? h[i - 1] + bed[i - 1] - h[i + 1] - bed[i + 1]
        : 0
    const z =
      !solid[i - w] && !solid[i + w] && min(h[i - w], h[i + w]) > 0.004
        ? h[i - w] + bed[i - w] - h[i + w] - bed[i + w]
        : 0
    const jump = Math.sqrt(x * x + z * z)
    if (jump < 0.006) return
    const nx = x / jump,
      nz = z / jump
    // Blend both face pairs so a turning front can pass through 45°
    // without changing its velocity sample in a single tick.
    const a = Math.sign(x),
      b = w * Math.sign(z)
    const wx = nx * nx,
      wz = nz * nz
    const incoming = wx * (u[i - a] * nx + v[i - a] * nz) + wz * (u[i - b] * nx + v[i - b] * nz)
    const ahead = wx * (u[i + a] * nx + v[i + a] * nz) + wz * (u[i + b] * nx + v[i + b] * nz)
    if (incoming <= 0 || ahead >= incoming) return
    // Shallow-water jump speed relative to the high side, with the bed
    // held at the upstream elevation. Opposing flow supplies air without
    // choosing the direction of travel. A film running dry ends the roll.
    const d = wx * h[i - a] + wz * h[i - b]
    const feed = wx * h[i + a] + wz * h[i + b]
    const toe = max(0, d - jump)
    const speed = min(1.65, incoming + Math.sqrt(0.5 * gravity * toe * (1 + toe / d)))
    const drive = smooth(0.006, 0.032, jump) * smooth(0.025, 0.13, jump / (2 * dx))
    // The last few millimetres cannot trap the full head. Ease it in
    // from the wet cutoff so a fast receding tip can't flash white.
    const support = feed + smooth(0.004, 0.012, feed) * backwashHead(feed, ahead)
    const source = fold * drive * smooth(0.004, 0.018, support) * smooth(0.06, 0.32, incoming - ahead)
    if (source < 0.005) return
    const side = nx * v[i] - nz * u[i]
    // The roller can still overrun the slower contact. Only the air
    // caught at the toe turns up against the opposing momentum flux.
    const drift = ahead < 0 ? meetingDrift(incoming, ahead, d, feed) : speed
    // Geometry and ballistic spray have no atlas crossfade. Scale only
    // their emission; transport the surface air throughout the wet strip.
    this.front?.launch(i, nx, nz, jump, incoming, ahead, speed, side, source * pool.weight[i], undefined, drift)
    const release = min(opposedSpeed(incoming, -ahead), Math.sqrt(2 * gravity * jump))
    this.entrain(pool, i, source, nx, nz, speed, side, release, dt)
    return true
  }
  // Two sheets of equal elevation can still trap air. Use only the
  // height actually transferred by pileUp. Donor velocities are unchanged
  // by the transfer. Balance the contact using their pre-transfer depths.
  pinch(pool, i, [step], rise, left, right, dt = 1 / 30) {
    const { u, v } = pool.model
    // Follow relative velocity between the stencil axes, as in the spray.
    const x = u[i - step] - u[i + step],
      z = v[i - step] - v[i + step]
    const length = Math.sqrt(x * x + z * z)
    const nx = x / length,
      nz = z / length
    const incoming = nx * u[i - step] + nz * v[i - step]
    const ahead = nx * u[i + step] + nz * v[i + step]
    if (incoming <= 0 || ahead >= 0) return
    const drift = meetingDrift(incoming, ahead, left, right)
    const side = nx * v[i] - nz * u[i]
    const source = pool.front[i] * smooth(0.002, 0.024, rise)
    if (source < 0.005) return
    const lift = Math.sqrt(2 * gravity * rise)
    this.front?.launch(i, nx, nz, 0, incoming, ahead, drift, side, source * pool.weight[i], lift)
    this.entrain(pool, i, source, nx, nz, drift, side, min(opposedSpeed(incoming, -ahead), lift), dt)
  }
  // At a balanced collision the contact speed vanishes, but both sheets
  // still feed the seam. Split the newly trapped air along its tangent.
  // Limit the release by both the opposing flow and the local head.
  entrain(pool, i, source, nx, nz, speed, side, release, dt) {
    const vx = speed * nx - side * nz
    const vz = speed * nz + side * nx
    let remaining = source
    if (release > 0 && dt > 0) {
      const { w, dx, solid, weight, model } = pool
      // Air arrives throughout the step. Deposit the mean half-step of
      // travel across wet faces, keeping blocked shares at the origin.
      const fraction = min((0.5 * release * dt) / dx, 0.94 / (Math.abs(nx) + Math.abs(nz)))
      for (let axis = 0; axis < 2; axis++) {
        const tangent = axis ? nx : -nz
        if (!tangent) continue
        const step = (axis ? w : 1) * Math.sign(tangent)
        const share = 0.5 * source * fraction * Math.abs(tangent)
        for (let sign = -1; sign <= 1; sign += 2) {
          const j = i + sign * step
          if (solid[j] || weight[j] <= 0 || model.depth[j] < 0.004) continue
          this.mixAir(j, share, vx - sign * release * nz, vz + sign * release * nx)
          remaining -= share
        }
      }
    }
    this.mixAir(i, remaining, vx, vz)
  }
  mixAir(i, source, vx, vz) {
    const old = this.air[i]
    const share = source / (source + old)
    this.u[i] += share * (vx - this.u[i])
    this.v[i] += share * (vz - this.v[i])
    this.air[i] = old + (1 - old) * source
  }
  // A short-lived surface layer. Advect in both axes on the same wet
  // faces as the basin. Crossing crests combine by coverage, so opposing
  // motion cancels while the air stays at the pinch. Fan out laterally
  // under the pressure of the froth, with no diagonal path through rocks.
  advance(pool, dt) {
    const { model, solid, weight, dx, w } = pool
    const { depth, n, u: waterX, v: waterZ, c } = model
    const drift = pool.drift
    const { air, u, v, cover, mx, mz } = this
    cover.fill(0)
    mx.fill(0)
    mz.fill(0)
    const k = dt / dx
    const decay = Math.exp(-dt / 0.17)
    for (let i = w + 1; i < n - w - 1; i++) {
      if (!air[i] || depth[i] < 0.004 || solid[i] || weight[i] <= 0) continue
      const a = u[i],
        b = v[i]
      // Water running into the lip turns some of its motion along the
      // crest. Following water supplies no extra lateral impulse.
      const back = max(0, -a * waterX[i] - b * waterZ[i])
      const spread = Math.sqrt((0.1 * gravity * min(0.035, depth[i]) + 0.16 * back) * air[i])
      const across = spread / max(0.1, Math.abs(a) + Math.abs(b))
      const sx = across * Math.abs(b),
        sz = across * Math.abs(a)
      const scale = min(k, 0.94 / max(0.01, Math.abs(a) + Math.abs(b) + 2 * (sx + sz)))
      let left = air[i] * decay
      for (let face = 0; face < 4; face++) {
        const j = i + (face < 2 ? 1 : w) * (face & 1 ? -1 : 1)
        const speed = face < 2 ? a : b
        const toward = max(0, face & 1 ? -speed : speed)
        if (solid[j]) {
          // Turn only the blocked normal flux. The pressure spread
          // already has its own share of this cell's travel budget.
          if (!toward || depth[j] >= 0.012) continue
          const height = model.bed[j] - model.bed[i] - depth[i]
          const block = smooth(-0.018, 0.022, height) * (1 - smooth(0.0025, 0.012, depth[j]))
          if (!block) continue
          const side = face < 2 ? w : 1
          const tangent = face < 2 ? waterZ : waterX
          const l = i - side, r = i + side
          const negative = !solid[l] && weight[l] > 0 ? max(0, -tangent[l]) * smooth(0.004, 0.012, depth[l]) : 0
          const positive = !solid[r] && weight[r] > 0 ? max(0, tangent[r]) * smooth(0.004, 0.012, depth[r]) : 0
          const total = negative + positive
          if (!total) continue
          const moved = air[i] * decay * scale * block * min(toward, total)
          const share = moved * negative / total
          cover[l] += share
          cover[r] += moved - share
          const momentum = face < 2 ? mz : mx
          momentum[l] -= share * min(toward, negative)
          momentum[r] += (moved - share) * min(toward, positive)
          left -= moved
          continue
        }
        if (depth[j] < 0.004 || weight[j] <= 0) continue
        const fraction = (toward + (face < 2 ? sx : sz)) * scale
        const share = air[i] * decay * fraction
        cover[j] += share
        mx[j] += share * a
        mz[j] += share * b
        left -= share
      }
      cover[i] += left
      mx[i] += left * a
      mz[i] += left * b
    }
    for (let i = 0; i < n; i++) {
      if (cover[i] < 0.005) {
        air[i] = u[i] = v[i] = 0
      } else {
        air[i] = min(1, cover[i])
        // Quadratic drag on the moving foam relative to the local sheet.
        // Integrate the slip exactly over dt with the water held fixed.
        // A fast roller brakes hardest as the water below it drains.
        const x = mx[i] / cover[i] - waterX[i]
        const z = mz[i] / cover[i] - waterZ[i]
        const retain = 1 / (1 + (0.38 * dt * Math.sqrt(x * x + z * z)) / max(0.012, depth[i]))
        u[i] = waterX[i] + retain * x
        v[i] = waterZ[i] + retain * z
      }
      // Reuse transport scratch to snapshot both donors before the
      // whitewater sweep changes any air. A new crest must not depend
      // on which side of a collision the sweep visits first.
      if (drift) cover[i] = max(air[i], c[i], drift.lip[i], drift.film[i])
    }
  }
}
