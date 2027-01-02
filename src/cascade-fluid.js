import { createPressure, supportRadius } from './particle-pressure.js'
import { ledgeFront, ledgeHeight } from './falls-rock.js'
import { falls } from './jungle-creek.js'

const gravity = 9.81
const { min, max } = Math

// Project the incident velocity onto the local crown. Resolve slopes over
// a parcel width so a fracture between blocks isn't an almost vertical ramp.
export function slide(s, loss) {
  const { x, z, stage } = s
  const gx = min(.85, max(-.85, (ledgeHeight(stage, x + .024, z) - ledgeHeight(stage, x - .024, z)) / .048))
  const gz = min(.85, max(-.85, (ledgeHeight(stage, x, z + .024) - ledgeHeight(stage, x, z - .024)) / .048))
  const inward = max(0, gx * s.vx + gz * s.vz - s.vy) / (1 + gx * gx + gz * gz)
  s.vx = loss * (s.vx - gx * inward)
  // Cross-flow traverses the ridges between drainage grooves. Dissipate
  // more of that component on rough impacts, without steering a free jet.
  s.vz = loss * (s.vz - gz * inward) / (1 + .16 * inward + .05)
  s.vy = loss * (s.vy + inward)
}

// The next prediction depends on the just-finished tick, never on the
// camera or a future body pose. Only the fixed-step owner may integrate it.
// A late readback can complete but can never advance water or fire a hit.
export function cascadeFluid(rate, rows, row, film, gpu) {
  const dt = 1 / rate
  const pressure = createPressure()
  const { input } = pressure
  const parcels = new Array(pressure.capacity)
  const stats = { submitted: 0, applied: 0, cpu: 0, late: 0, errors: 0 }
  let pending, poolResult, projected, solveMs

  function prepare(i) {
    let count = 0
    function add(s, volume) {
      const offset = 8 * count
      parcels[count++] = s
      input[offset] = s.x - falls.x + dt * s.vx
      input[offset + 1] = s.y - falls.y + dt * (s.vy - .5 * gravity * dt)
      input[offset + 2] = s.z - falls.z + dt * s.vz
      input[offset + 3] = volume
      input[offset + 4] = s.vx
      input[offset + 5] = s.vy - gravity * dt
      input[offset + 6] = s.vz
      input[offset + 7] = gpu?.projectsRock && s.run ? s.stage + 1 : 0
    }
    for (let k = 1; k < rows; k++) {
      for (const p of row(i - k)) if (p.stage !== 3) add(p.live, p.volume)
    }
    // Free drops retain priority when a blocked shelf fills the graph.
    for (const c of film.channels) for (const p of c.points) {
      if (!p.run && !p.wall && count < pressure.capacity) add(p, p.volume)
    }
    // At each lip the departing sheet can shear the slower film off
    // the wall, and the film pulls back on the sheet. Include its real
    // volume once in the same 3D solve. The rock supplies the remaining
    // normal reaction in cling() after the equal-and-opposite impulses.
    for (const c of film.channels) for (const p of c.points) {
      if (!p.wall || count >= pressure.capacity) continue
      const edge = ledgeFront(p.stage, p.z)
      const drop = ledgeHeight(p.stage, edge, p.z) - p.y
      if ((edge - p.x) ** 2 + drop * drop < supportRadius ** 2) add(p, p.volume)
    }
    pressure.prepare(count)
  }

  function predict(i, pool, intermediate = false) {
    if (!gpu) return
    prepare(i)
    const job = pending = { i }
    const result = job.result = gpu.submit(pressure, pool, intermediate, () => pending === job)
    if (!result) return
    stats.submitted++
    result.then(data => {
      if (pending === job) job.data = data
    }, () => { stats.errors++ })
  }

  function solve(i) {
    const job = pending
    pending = null
    if (job?.i !== i) prepare(i)
    const ready = job?.i === i && job.data
    projected = ready && gpu.projectsRock
    poolResult = ready?.pool
    if (ready) stats.applied++
    else {
      stats.cpu++
      if (job?.result) stats.late++
    }
    let correction = ready
    if (!ready) {
      const start = gpu && performance.now()
      correction = pressure.solve()
      if (gpu) {
        // Estimate what the intermediate prediction can save on this
        // device. Ignore long pauses in a cold or interrupted solve.
        const cost = min(4, performance.now() - start)
        solveMs = solveMs === undefined ? cost : .75 * solveMs + .25 * cost
      }
    }
    for (let j = 0; j < pressure.count; j++) {
      const s = parcels[j]
      s.vx += correction[4 * j]
      s.vy += correction[4 * j + 1]
      s.vz += correction[4 * j + 2]
    }
  }

  function move(s) {
    s.vy -= gravity * dt
    if (s.run) {
      if (!projected) slide(s, .977)
      s.air *= 1 - dt
    }
    s.x += dt * s.vx
    s.y += dt * (s.vy + .5 * gravity * dt)
    s.z += dt * s.vz
  }

  function reset() {
    pending = null
    poolResult = null
  }
  function dispose() {
    reset()
    gpu?.dispose()
  }
  return {
    predict, solve, move, reset, dispose, stats, onGPU: !!gpu,
    canPredict(intermediate) { return !!gpu && (gpu.available?.(intermediate) ?? true) },
    get pending() { return pending?.result },
    get poolResult() { return poolResult },
    // Keep at least half the expected saving (to timer precision).
    // A late result also costs a full CPU solve after the wait.
    get waitMs() { return max(1, Math.ceil(.5 * (solveMs ?? 4))) },
  }
}
