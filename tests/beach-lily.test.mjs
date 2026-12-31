import test from 'node:test'
import assert from 'node:assert/strict'
import { beachLilies } from '../src/beach-lily.js'
import { outerBeds } from '../src/dunes.js'
import { nearestTrail } from '../src/mountain.js'
import { land } from '../src/coast.js'

function plant(beds, heightAt) {
  const roots = [null], vertices = [], indices = []
  const stats = { hymenocallis: 0, lilyFlowers: 0 }
  const brush = {
    register(x, y, z) { return roots.push({ x, y, z, contacts: [], leaves: 0, anthers: 0 }) - 1 },
    sample(id, x, y, z, r) { roots[id].contacts.push([x, y, z, r]) },
  }
  function vertex(point, pivot, tile, u, v, color, tone, wind, id) {
    const root = roots[id]
    assert.equal(pivot.x, root.x)
    assert.equal(pivot.z, root.z)
    if (tile === 0 && wind === 0 && u === .5 && v === .06) root.leaves++
    if (tile === 1 && color[2] < 1) root.anthers++
    return vertices.push({ point, tile, u, v, wind, id }) - 1
  }
  for (const [x, z, yaw, scale = 1] of beds) {
    if (scale === 1)
      beachLilies(x, z, yaw, heightAt, brush, vertex, (k, w) => indices.push(k - w - 1, k - 1, k, k - w), stats)
  }
  return { stats, vertices, indices, roots: roots.slice(1) }
}

test('beach lilies form patchy wind-responsive colonies above the wash, clear of trails', () => {
  const { roots, vertices, indices, stats } = plant(outerBeds, land)
  assert(roots.length >= 12 && roots.length <= 90)
  assert.equal(roots.length, stats.hymenocallis)
  assert(roots.some(r => !r.anthers) && roots.some(r => r.anthers))
  assert.equal(roots.reduce((n, r) => n + r.anthers, 0), stats.lilyFlowers * 6 * 2)
  for (const r of roots) {
    assert.equal(nearestTrail(r.x, r.z), null)
    assert(r.y > 1 && Math.abs(r.y + .024 - land(r.x, r.z)) < 1e-6)
    assert(r.leaves >= 7 && r.leaves <= 11)
    assert.equal(r.contacts.length, 2 * r.leaves + Number(r.anthers > 0))
    assert.equal(r.anthers % 12, 0)
  }
  for (const { point, tile, u, v, wind, id } of vertices) {
    assert(Number.isFinite(point.x + point.y + point.z))
    assert(u > 0 && u < 1 && v > 0 && v < 1)
    assert(id > 0 && wind >= 0 && wind <= .61)
    if (tile === 1) assert.equal(wind, .29)
  }
  for (let i = 0; i < indices.length; i += 4) {
    const ids = indices.slice(i, i + 4).map(k => vertices[k].id)
    assert(ids.every(id => id === ids[0]))
  }
})

test('bulbs follow rendered sand, rejecting inundated, high or sharply sloping sites', () => {
  const bed = [[214, -75, .66]]
  const bank = () => 1.47
  const first = plant(bed, bank)
  assert(first.roots.length > 1)
  assert(first.roots.every(r => Math.abs(r.y - 1.446) < 1e-6))
  assert.deepEqual(first.roots, plant(bed, bank).roots)
  for (const floor of [() => .3, () => 4, x => 1.5 + x - 214]) {
    assert.equal(plant(bed, floor).vertices.length, 0)
  }
})
