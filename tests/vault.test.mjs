import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { BoxGeometry, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { land, placements } from '../src/coast.js'
import { indexObstacles, trunk } from '../src/collisions.js'
import { Walker } from '../src/physics.js'
import { standingHeight } from '../src/rock-floor.js'
import { rockShape } from '../src/rock-shape.js'

const run = { forward: 1, side: 0, fast: true }

function runner(rock, start, others = []) {
  const list = [rock, ...others]
  indexObstacles(list)
  const prints = []
  const p = new Walker(list, () => {}, (x, z, heading, side, time) => prints.push({ x, z, side, time }), () => -5)
  p.relocate(start)
  return { p, prints }
}

function rail(height = 0.95, depth = 0.8, z = 14) {
  const base = land(0, z)
  const shape = rockShape(new BoxGeometry(1.3, height, depth), 0, base + height / 2, z, 1, 0)
  return { x: 0, z, a: 0, rx: 0.65, rz: depth / 2, top: base + height, kind: 'wood', shape }
}

function cross(rock, start, hz, others) {
  const { p, prints } = runner(rock, start, others)
  let route, hand, end, contacts = 0
  for (let i = 1; i <= 3 * hz; i++) {
    const { x, y, z } = p
    p.move(run, 1 / hz, i / hz)
    if (p.climb && !route) {
      route = p.climb
      assert.equal(route.kind, 'vault')
      assert.equal(route.rock, rock)
      hand = route.hand.clone()
      assert(Math.abs(rock.shape.height(hand.x, hand.z) - hand.y) < 1e-6)
      assert(!p.jump(i / hz))
    }
    if (!route) continue
    const speed = ((p.x - x) * route.dx + (p.z - z) * route.dz) * hz
    assert(speed > 2.7 && speed < 4.2, 'unexpected forward speed ' + speed)
    assert(Math.abs(p.y - y) * hz < 5.2)
    assert(!p.jumps && !p.airborne && !p.launchIn)
    if (p.climb) {
      assert.equal(route, p.climb)
      assert(route.pelvis.distanceTo(new Vector3(p.x, standingHeight(p) + 0.92, p.z)) < 1e-6)
      if (route.contact === 1) {
        contacts++
        assert.deepEqual(route.hand, hand)
        assert(route.pelvis.y > hand.y + 0.19)
      }
    } else {
      end ??= i
      if (i - end >= 0.16 * hz) break
    }
  }
  assert(route && end && contacts >= hz * 0.045)
  assert(!p.climb && !p.support && p.running > 0.8)
  const strike = prints.find(f => (f.x - rock.x) * route.dx + (f.z - rock.z) * route.dz > 0)
  assert(strike && strike.side === -route.side)
  assert(!Number.isFinite(rock.shape.height(strike.x, strike.z)))
  return route.side
}

test('a runner plants one hand, sweeps to either side and lands on the inside foot without breaking stride', () => {
  for (const hz of [30, 60, 144]) {
    const left = cross(rail(), [0, 17.1, 0, 0], hz)
    const right = cross(rail(), [0, 18, 0, 0], hz)
    assert.equal(left, -right)
    cross(rail(0.95, 1.2, 10), [0, 13.1, 0, 0], hz)
  }
})

test('a blocked shoe sweep mirrors the vault, and blocked landings, high walls and long shelves keep normal climbs', () => {
  const post = x => trunk(x, 14, 0, 0, 0.06, 4, 'tree')
  const start = [0, 17.1, 0, 0]
  assert.equal(cross(rail(), start, 60, [post(-0.79)]), 1)
  const roof = trunk(0, 14, 0, 0, 0.2, 4, 'tree', land(0, 14) + 1.95)
  const landing = trunk(0, 12.45, 0, 0, 0.17, 4, 'tree')
  for (const [rock, others, fast] of [
    [rail(), [], false], [rail(1.42), [], true], [rail(0.9, 2.7), [], true],
    [rail(), [landing], true], [rail(), [post(-0.79), post(0.79)], true], [rail(), [roof], true],
  ]) {
    const { p } = runner(rock, start, others)
    for (let i = 1; i <= 100 && !p.climb; i++) p.move({ ...run, fast }, 1 / 60, i / 60)
    if (others.includes(roof)) assert(!p.climb)
    else assert.equal(p.climb?.kind, 'mantle')
  }
})

test('the planted granite near the western cove has a running vault across its narrow axis', async () => {
  const [, x, z, size, a, burial] = placements().rocks.find(([id, x]) => id === 'granite' && x === 1.25)
  const bytes = await readFile('public/assets/granite.glb')
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
  const g = scene.children[0].geometry
  g.computeBoundingBox()
  const center = g.boundingBox.getCenter(new Vector3())
  const box = g.boundingBox.getSize(new Vector3())
  const scale = 1 / Math.max(box.x, box.z)
  g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
  const shape = rockShape(g, x, land(x, z) - burial * size, z, size, a)
  const rx = box.x * scale * size * 0.483, rz = box.z * scale * size * 0.483
  const rock = { x, z, a, rx, rz, top: shape.bounds.max.y, shape, kind: 'rock' }
  cross(rock, [0.75, 26.55, 0, 0], 60)
})
