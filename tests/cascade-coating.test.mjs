import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeFlow, rate } from '../src/cascade.js'
import { cascadeCoating } from '../src/cascade-coating.js'
import { cascadeSheet, sheetVertices } from '../src/cascade-sheet.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { ledgeWall } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'

const ignore = () => {}
function sampleWall() {
  const { position, surfaceAxis, path, flux } = cascadeSkin().geometry.attributes
  const ids = new Set()
  const quad = (...corners) => corners.forEach(i => ids.add(i))
  const coat = cascadeCoating(position, surfaceAxis, path, flux, quad, ignore)
  return function sample(offsets, visibility = 1, obstacles = []) {
    const channels = offsets.map(offset => {
      const z = falls.z + offset
      const points = Array.from({ length: 9 }, (_, born) => {
        const y = 1.37 + .015 * born
        return { x: ledgeWall(0, y, z) - .004, y, z, vx: 0, vy: -.9, vz: 0,
          volume: .00001, wall: true, stage: 0, born, rough: .3, froth: .2 }
      })
      return { points }
    })
    const flow = { tick: 9, obstacles, film: { channels } }
    ids.clear()
    coat(flow, 0, sheetVertices, () => visibility)
    const result = new Map()
    for (const i of ids) {
      const y = position.getY(i), z = position.getZ(i)
      assert(Math.abs(path.getW(i) - (falls.y + falls.drop + .06 - y)) < 2e-6)
      const key = [y.toFixed(3), z.toFixed(3)].join('/')
      assert(!result.has(key), 'one shared vertex per wet site')
      result.set(key, { x: position.getX(i), edge: path.getX(i), mass: flux.getX(i) })
    }
    return result
  }
}

test('coincident runoff adds depth to a single surface, and submersion removes its second interface', () => {
  const sample = sampleWall()
  const center = '1.430/22.000'
  const single = sample([0]).get(center)
  const double = sample([0, 0]).get(center)
  assert(single.mass > 0 && double.mass > single.mass)
  assert(double.x < single.x && double.x > ledgeWall(0, 1.43, falls.z) - .015)
  assert.equal(sample([-.011, .011]).get(center).edge, 0)
  assert.equal(sample([0], 0).get(center).mass, 0)
  assert.deepEqual(sample([0]).get(center), single)
})

test('dry gaps, a flush fracture and body contact interrupt the coating', () => {
  const sample = sampleWall()
  assert(!sample([-.044, .044]).has('1.430/22.000'))
  const body = { x: ledgeWall(0, 1.43, falls.z), y: 1.43, z: falls.z, rx: .04, ry: .03, rz: .02 }
  const split = sample([0], 1, [body])
  assert(split.size && !split.has('1.430/22.000'))
  const a = {}, b = {}
  const x = ledgeWall(0, 1.43, 22.044, a), next = ledgeWall(0, 1.43, 22.055, b)
  assert(a.block && b.block && a.block !== b.block && Math.abs(x - next) < .02)
  const patch = sample([.044])
  assert(patch.has('1.430/22.044') && !patch.has('1.430/22.055'))
  assert.equal(sample([]).size, 0)
})

test('a rejected curtain cell leaves the rock fully exposed', () => {
  const { position, surfaceAxis, path, flux } = cascadeSkin().geometry.attributes
  const flow = cascadeFlow()
  flow.advance(rate, () => falls.y, ignore)
  const sheet = cascadeSheet(position, surfaceAxis, path, flux, () => false, ignore)
  sheet.reconstruct(1, flow, null)
  const probe = () => sheet.exposure(falls.x - .032, falls.y + falls.drop, falls.z)
  assert(probe() < .8)
  sheet.connect(0, [])
  assert.equal(probe(), 1)
})
