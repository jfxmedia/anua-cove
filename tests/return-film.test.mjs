import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FoamTrails } from '../src/foam-trails.js'
import { ReturnFilm } from '../src/return-film.js'

function beach() {
  const field = (v) => new Float32Array(23 * 23).fill(v)
  const model = { n: 529, depth: field(0.01), u: field(-0.26), v: field(0), c: field(0.08) }
  const trails = new FoamTrails(23, 23, 0.1, true)
  const pool = {
    model, porous: true, solid: field(0), permeability: field(0.25), weight: field(1),
    bounds: { left: -1.15, south: -1.15 },
  }
  const atlas = {
    image: { data: new Uint8Array(4 * 80 * 80), width: 80 },
    userData: { updateRects: new Map() },
  }
  trails.film = new ReturnFilm(atlas, 3, 5, 23, 23)
  const bytes = new Uint8Array(4 * 69 * 92)
  const cell = { x: 0.025, z: 0, poolIndex: 264 }
  function lift(step = 0.1) {
    return trails.pickup(pool, cell, { x: cell.x + step, z: 0 }, step, 0.04, 0.5)
  }
  return { pool, trails, atlas, bytes, lift }
}

test('bubble coordinates follow the lifted edge across a full drift period and a texture repeat', () => {
  const { pool, trails, atlas, bytes, lift } = beach()
  assert(lift() > 0)
  const p = trails.live[0]
  assert(Math.abs(p.x - 11.25) < 1e-6)
  const source = 0.075
  const sx = source + 0.008 * Math.sin(11 * source)
  const sz = 0.008 * Math.sin(-7 * source)
  const { data, width } = atlas.image
  for (let tick = 1; tick <= 66; tick++) {
    trails.advance(pool, 1 / 60)
    if (tick < 6) continue
    trails.paint(bytes)
    const x = (p.x - 11) * 0.1
    const i = 4 * (3 + Math.round(3 * p.x + 1) + (5 + Math.round(3 * p.z + 1)) * width)
    const phase = (j) => Math.atan2(data[j + 1] - 128, data[j] - 128) / (2 * Math.PI)
    const u = 5 * (0.91 * (x - sx) + 0.41 * sz) + phase(i)
    const v = 5 * (0.41 * (x - sx) - 0.91 * sz) + phase(i + 2)
    // Less than a millimetre of drift in the packed 20 cm patch.
    assert(Math.hypot(u - Math.round(u), v - Math.round(v)) * 0.2 < 0.001)
  }
  assert(p.x < 8.5)
  atlas.userData.updateRects.clear()
  trails.reset()
  assert(atlas.userData.updateRects.size > 0)
  assert(data.every((b, j) => {
    const x = (j >> 2) % width, z = Math.floor(j / (4 * width))
    return b === (x >= 3 && x < 72 && z >= 5 && z < 74 ? 128 : 0)
  }))
})

test('wide crossings split their area between wet knots and tear at a dry gap', () => {
  const { pool, trails, lift } = beach()
  const share = lift(0.26)
  assert.equal(trails.live.length, 3)
  const area = trails.live.reduce((sum, p) => sum + Math.PI * p.radius ** 2 * p.wash / 3, 0)
  assert(Math.abs(area * (trails.dx / 3) ** 2 - 0.26 * 0.04 * share) < 1e-8)
  const [a, b, c] = trails.live
  pool.model.c.fill(0.01)
  trails.advance(pool, 1 / 60)
  assert.equal(b.prev, a)
  assert.equal(c.prev, b)
  assert(a.cap > 0 && b.cap > 0 && c.cap > 0)
  assert.equal(new Set([a.cap, b.cap, c.cap]).size, 3)
  pool.model.depth[264] = 0
  trails.advance(pool, 1 / 60)
  assert.deepEqual(trails.live, [a, c])
  assert.equal(c.prev, null)
  pool.model.depth[264] = 0.01
  trails.advance(pool, 1 / 60)
  assert.equal(c.prev, null)
})

test('a strand crossing the bubble tile seam follows the short arc', () => {
  const { trails, atlas } = beach()
  const film = trails.film
  const prev = { offsetX: -0.11, offsetZ: 0 }
  const p = { offsetX: 0.11, offsetZ: 0, prev }
  film.orient(prev)
  film.orient(p)
  film.deposit(1, 1, 255, p, 0.5)
  const i = 4 * (4 + 6 * atlas.image.width)
  assert(atlas.image.data[i] < 6)
  assert.equal(atlas.image.data[i + 1], 128)
})

test('a short strand across two cell boundaries tears only when the intervening film fails', () => {
  const { pool, trails, lift } = beach()
  lift(0.19)
  const [a, b] = trails.live
  a.z = 10.47
  b.z = 11.53
  trails.advance(pool, 1 / 60)
  assert.equal(b.prev, a)
  pool.solid[264] = 1
  trails.advance(pool, 1 / 60)
  assert.equal(b.prev, null)
  assert(a.strength > 0 && b.strength > 0)
})
