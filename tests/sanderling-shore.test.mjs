import test from 'node:test'
import assert from 'node:assert/strict'
import { land } from '../src/coast.js'
import { sanderlingShore } from '../src/sanderling-shore.js'
import { Swash } from '../src/swash.js'
import { TidePool } from '../src/tide-pool.js'
import { sandBounds } from '../src/wave-layout.js'
import { swellTest } from './swell-fixture.mjs'

// Prescribe the lip and current independently on the production basin grid.
function beach(compact = false) {
  const sand = new TidePool({ at: () => null }, compact, sandBounds)
  const swash = { sand, sectors: { cove: true }, level: sand.level.bind(sand) }
  const shore = sanderlingShore(swash)
  const { w, h, dx, model } = sand
  const col = Math.floor((-1.6 - sandBounds.left) / dx)
  const x = sandBounds.left + (col + 0.5) * dx
  const tip = (h / 2 - 1) * w + col
  function sheet(rows) {
    model.depth.fill(0)
    model.depth.fill(0.015, 0, (h / 2 + rows) * w)
  }
  function step(t) {
    sand.time = t
    sand.resolve()
    assert(shore.update(t))
  }
  sheet(0)
  return { swash, sand, shore, x, w, dx, tip, sheet, step }
}

test('sanderlings follow water wrapping a stone but ignore a stranded puddle as a wave', () => {
  for (const compact of [false, true]) {
    const { sand, shore, x, w, dx, tip, step } = beach(compact)
    sand.solid[tip - 7 * w] = 1
    sand.model.depth[tip + 5 * w] = 0.021
    for (let j = 1; j <= 3; j++) sand.model.depth[tip + j * w + 1] = 0.012
    step(1)
    const p = shore.sample(x, 4.5 * dx)
    assert(p.edge > 0 && p.edge < dx / 2)
    assert(Math.abs(p.depth - 0.021) < 0.00001)
    assert.equal(p.fresh, 0)
    const right = shore.sample(x + dx, 0)
    assert(right.edge > 3 * dx)
    assert.equal(shore.sample(x + dx / 2, 0).edge, (p.edge + right.edge) / 2)
    for (const end of [shore.left, shore.right]) assert.equal(shore.sample(end, 0).edge, p.edge)
    // Leave only the isolated puddle. Never steer a bird to the grid boundary.
    sand.model.depth.fill(0, 0, tip + 5 * w)
    sand.time = 1.1
    assert.equal(shore.update(1.1), false)
  }
})

test('a shoreward bore behind a stationary tip gives advance warning, backwash does not', () => {
  const { shore, sand, x, w, tip, step } = beach()
  const { v } = sand.model
  v[tip - w] = -0.65
  v[tip - 14 * w] = 0.85
  step(1)
  const back = shore.sample(x, 0)
  assert.equal(back.speed, 0)
  assert.equal(back.hazard, back.edge)
  assert.equal(back.incoming, 0)
  assert(back.retreat > 0.9)
  v[tip - w] = 0.65
  step(1.1)
  const next = shore.sample(x, 0)
  assert.equal(next.edge, back.edge)
  assert(next.hazard > next.edge + 0.2)
  assert(next.incoming > 0.9 && next.retreat < 0.1)
})

test('only sand exposed since the last wash is fresh, with stable paused frames and clean seeks', () => {
  const { swash, shore, x, dx, sheet, step } = beach()
  const z = 1.5 * dx
  assert.equal(shore.update(0), false)
  step(0)
  assert.equal(shore.sample(x, z).fresh, 0)
  sheet(3)
  step(0.1)
  const covered = shore.sample(x, z)
  assert(covered.speed > 0.5 && covered.depth > 0.01)
  assert.equal(covered.fresh, 0)
  sheet(0)
  step(0.2)
  const exposed = shore.sample(x, z)
  assert(exposed.speed < 0 && exposed.retreat > 0.5)
  assert.equal(exposed.fresh, 1)
  assert.equal(shore.sample(x, z + 3 * dx).fresh, 0)
  assert(shore.update(0.2) && shore.update(0.205))
  assert.deepEqual(shore.sample(x, z), exposed)
  for (let i = 3; i <= 22; i++) step(i / 10)
  assert(shore.sample(x, z).fresh > 0 && shore.sample(x, z).fresh < 1)
  for (let i = 23; i <= 43; i++) step(i / 10)
  assert.equal(shore.sample(x, z).fresh, 0)
  sheet(3)
  step(4.4)
  sheet(0)
  step(1)
  const rewound = shore.sample(x, z)
  assert.equal(rewound.speed, 0)
  assert.equal(rewound.fresh, 0)
  swash.sectors.cove = false
  assert.equal(shore.update(1), false)
  assert.equal(shore.sample(x, z, exposed).active, false)
  assert.equal(exposed.fresh, 0)
  swash.sectors.cove = true
  assert.equal(shore.update(2), false)
})

swellTest('the live sand basin warns before run-up and exposes feeding ground on the ebb', () => {
  const swash = new Swash(false)
  swash.flow.bake()
  swash.installPool(false)
  const shore = sanderlingShore(swash)
  const x = -1.6
  let first, high = -Infinity, warning = false, feeding = false
  for (let i = 0; i <= 90; i++) {
    const t = 0.22 + i / 30
    swash.sand.advance(t)
    assert(shore.update(t))
    const p = shore.sample(x, -0.18)
    assert.equal(p.depth, Math.max(0, swash.level(x, -0.18, t) - land(x, -0.18)))
    first ??= p.edge
    high = Math.max(high, p.edge)
    if (p.edge < -0.18 && p.hazard > -0.18 && p.incoming > 0.5) warning = true
    if (p.edge < high - 0.18 && p.retreat > 0.5 && p.fresh > 0.5) feeding = true
  }
  assert(warning && high > first + 0.2)
  assert(feeding)
})
