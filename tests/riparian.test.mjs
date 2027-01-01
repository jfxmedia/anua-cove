import assert from 'node:assert/strict'
import test from 'node:test'
import { land } from '../src/coast.js'
import { creekPlants } from '../src/creek-banks.js'
import { crownCover, ridge } from '../src/crown-cover.js'
import { moistureAt } from '../src/forest-climate.js'
import { rootBeds } from '../src/garden.js'
import { creekAt } from '../src/jungle-creek.js'
import { head, section } from '../src/spring-layout.js'

test('both banks retain moisture through the spring seam and dry out at the salt mouth', () => {
  for (const side of [-1, 1]) {
    const bank = z => section(z) + side * (section(z, side < 0 ? 2 : 3) + .35)
    const wet = z => moistureAt(bank(z), z)
    assert.equal(wet(1), 0)
    assert(wet(3) < wet(4) && wet(4) < wet(5) && wet(5) < wet(6))
    for (let i = 30; i < 140; i++) {
      const z = i / 10
      assert(land(bank(z), z) > head(z))
      assert(wet(z) > (z < 6 ? .18 : .8), 'dry bank at ' + [bank(z), z])
    }
    assert(moistureAt(bank(9), 9, head(9) + .85) < .1)
  }
  // Previously a 2 cm step at x=5.35 took moisture from 0 to .978.
  for (const z of [14, 16.25]) for (let i = 0; i <= 300; i++) {
    const x = i / 20
    assert(Math.abs(moistureAt(x, z - .01) - moistureAt(x, z + .01)) < .02)
  }
  assert.equal(moistureAt(0, 3), 0)
  assert.equal(moistureAt(7, 18), 1)
})

test('the foliage and mist atlas receives the wet lower bank under crowns only', () => {
  const { stamp, finish, texture } = crownCover()
  stamp(5, 13, 8, 1.6)
  finish()
  const { width, data } = texture.image
  const offset = 4 * ((5 - ridge.x) / ridge.pitch - .5 + width * ((13 - ridge.z) / ridge.pitch - .5))
  assert(data[offset + 3] > 200)
  assert.equal(data[offset + 7], 0)
  texture.dispose()
})

test('fine bank vegetation stays above water, in short-range drifts and off the open sand', () => {
  function build(compact) {
    const colliders = []
    let mesh
    creekPlants({
      compact, colliders, meshes: {}, batch() {}, material() {},
      add(geometry, material, cast, reflect) {
        return (mesh = { geometry, cast, reflect, userData: {} })
      },
    })
    assert.equal(mesh.name, 'Creek bank pockets')
    assert.equal(colliders.length, 0)
    assert(!mesh.cast && !mesh.reflect)
    assert(mesh.userData.foliageRange <= 11)
    assert(mesh.geometry.index.count / 3 < 2100)
    return mesh.geometry.attributes
  }
  const { position, hinge, uv } = build(false)
  assert.deepEqual(build(true).position.array, position.array)
  const fans = new Set(), litter = new Set()
  for (let i = 0; i < hinge.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    assert(y > (creekAt(x, z)?.level ?? head(z)))
    assert(y - land(x, z) < .4)
    const X = hinge.getX(i), Z = hinge.getZ(i)
    if (i && X === hinge.getX(i - 1) && Z === hinge.getZ(i - 1)) continue
    assert(Z > 5.5 && moistureAt(X, Z) > .68)
    const region = Z >= 17 ? 'pool' : X < section(Z) ? 'west' : 'east'
    const fern = uv.getY(i) < .5
    if (fern) assert(Z > 10)
    const lift = hinge.getY(i) - land(X, Z)
    assert(Math.abs(lift - (fern ? -.013 : .008)) < .00001)
    ;(fern ? fans : litter).add(region)
  }
  assert.equal(fans.size, 3)
  assert.equal(litter.size, 3)
})

test('exposed flares by the falls stand on dry banks, not in the flow', () => {
  const sites = rootBeds.filter(([, x, z]) => x > 4 && x < 13 && z > 16 && z < 21)
  assert(sites.length >= 2)
  for (const [, x, z] of sites) {
    const site = creekAt(x, z)
    assert(site.bank > .2 && land(x, z) > site.level + .07)
  }
})
