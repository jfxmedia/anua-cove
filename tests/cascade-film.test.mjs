import assert from 'node:assert/strict'
import test from 'node:test'
import { cascadeFlow, rate, rows } from '../src/cascade.js'
import { cascadeFilm } from '../src/cascade-film.js'
import { cascadeFluid } from '../src/cascade-fluid.js'
import { cascadeSkin } from '../src/cascade-skin.js'
import { fallsGeology } from '../src/falls-geology.js'
import { ledgeFront, ledgeHeight, ledgeWall } from '../src/falls-rock.js'
import { discharge, falls, landing } from '../src/jungle-creek.js'

const flat = () => falls.y, ignore = () => {}

function storage(flow) {
  let sum = 0
  for (let j = 0; j < rows; j++) for (const p of flow.row(flow.tick - j))
    if (p.stage < 3) sum += p.volume
  for (const c of flow.film.channels) {
    sum += c.pending
    for (const p of c.points) sum += p.volume
  }
  return sum
}

test('airborne runoff lands on the current pool slope at the crossing speed and time', () => {
  const flow = cascadeFlow()
  flow.advance(0, flat, ignore)
  const live = { stage: 1, x: landing, y: .51, z: falls.z, vx: -1, vy: -2, vz: .6, air: 0, froth: 0 }
  const volume = .001
  flow.film.retain({ live, volume, rough: 1 }, 0)
  const level = (x, z) => falls.y + .003 + .12 * (x - landing) - .05 * (z - falls.z)
  const impacts = []
  flow.advance(1, level, (x, z, impulse, rough, air, mx, mz, v) => {
    if (v === volume) impacts.push({ x, z, impulse })
  })
  const hits = flow.strikes.filter(e => e.volume === volume)
  assert.equal(hits.length, 1)
  const { x, y, z, t, speed, secondary, stage } = hits[0]
  assert(secondary && stage === 2 && t > 0 && t < 1 / rate)
  assert(Math.abs(x - live.x - t * live.vx) < 1e-10)
  assert(Math.abs(z - live.z - t * live.vz) < 1e-10)
  assert(Math.abs(y - live.y - t * (live.vy - 4.905 * t)) < 1e-10)
  assert.equal(y, level(x, z))
  assert(Math.abs(speed + live.vy - 9.81 * t) < 1e-10)
  assert.deepEqual(impacts, [{ x, z, impulse: volume * speed }])
  assert(flow.events.some(e => e.t === t && e.x === x && e.z === z && e.y === y + .014))
})

test('a runoff drop reaches the first of a stone and the pool in one tick', () => {
  for (const [y, height] of [[.484, .51], [.496, .51], [.484, .499]]) {
    const film = cascadeFilm(rate)
    const live = { stage: 1, x: landing, y: height, z: falls.z, vx: 0, vy: -2, vz: 0, air: 0, froth: 0 }
    film.retain({ live, volume: .00001, rough: .25 }, 0)
    const stone = { id: 1, x: landing, y, z: falls.z, rx: .004, ry: .004, rz: .004, dx: 0, dy: 0, dz: 0 }
    const hits = []
    film.step(1, flat, [stone], (p, speed, body, fraction) => {
      if (height < falls.y) assert.equal(fraction, 0)
      hits.push(body ? 'stone' : p.stage)
    })
    // The bead centre meets the stone 6 mm outside its surface.
    assert.deepEqual(hits, [y + stone.ry + .006 > falls.y ? 'stone' : 2])
  }
})

test('slower water wraps around the same edge and a starved groove drains to the last drop', () => {
  const film = cascadeFilm(rate)
  const z = falls.z, x = ledgeFront(1, z)
  function feed(speed) {
    const p = { volume: .00001, rough: .25, load: .64 }
    film.feed(p, 1, x, z, speed, .12)
    return .00001 - p.volume
  }
  const slow = feed(.64), fast = feed(1.5)
  assert(slow > fast * 1.5 && fast > 0)
  film.step(0, flat, [], ignore)
  assert(film.channels.some(c => c.pending > 0 && !c.points.length))
  let out = 0
  for (let i = 1; i <= rate; i++) film.step(i, flat, [], p => {
    if (p.stage === 2) out += p.volume
  })
  assert(Math.abs(slow + fast - out) < 1e-12)
  assert(film.channels.every(c => !c.points.length && !c.pending))
})

test('only connected runoff primes the next sheet at a wet corner', () => {
  const film = cascadeFilm(rate)
  const z = falls.z, x = ledgeFront(1, z)
  function feed() {
    const p = { volume: .00015, rough: .38, load: .65 }
    film.feed(p, 1, x, z, 1, .2)
    return .00015 - p.volume
  }
  const dry = feed()
  assert.equal(feed(), dry, 'simultaneous arrivals do not prime one another')
  film.step(0, flat, [], ignore)
  const [p] = film.channels.flatMap(c => c.points)
  assert(Math.abs(p.volume - 2 * dry) < 1e-16)
  p.wall = false
  assert.equal(feed(), dry, 'a detached thread cannot wet the lip')
  p.wall = true
  const wet = feed()
  assert(wet > 1.2 * dry && wet < .31 * .00015)
  let out = 0
  for (let i = 1; i <= rate; i++) film.step(i, flat, [], q => {
    if (q.stage === 2) out += q.volume
  })
  assert(Math.abs(out - (3 * dry + wet)) < 1e-12)
  assert.equal(feed(), dry, 'the outlet recovers as the last water leaves')
})

test('a passing jet and the attached lip exchange equal impulses before the wall reaction', () => {
  const z = falls.z, edge = ledgeFront(1, z), lip = ledgeHeight(1, edge, z)
  function pair(drop, separation) {
    const y = lip - drop, x = ledgeWall(1, y, z) - .004
    const film = { x, y, z, vx: 0, vy: -.7, vz: 0, stage: 1, wall: true, volume: .000012 }
    const jet = { x: x - separation, y, z, vx: 0, vy: -.7, vz: .5 }
    const volume = .00016
    const row = () => [{ stage: 2, live: jet, volume }]
    const fluid = cascadeFluid(rate, 2, row, { channels: [{ points: [film] }] })
    fluid.solve(0)
    assert(Math.abs(film.volume * film.vx + volume * jet.vx) < 1e-12)
    assert(Math.abs(film.volume * film.vz + volume * (jet.vz - .5)) < 1e-12)
    return film.vz
  }
  assert(pair(.02, .045) > .001)
  assert.equal(pair(.02, .16), 0)
  assert.equal(pair(.15, .045), 0, 'the wall below the lip keeps its own thin-film solve')
})

test('film follows both rock meshes, splits into free drops and reaches new receivers without creating water', () => {
  const colliders = []
  fallsGeology({ colliders, add: () => ({}), material: () => ({}) })
  const { shape } = colliders[0]
  const flow = cascadeFlow()
  const body = { id: 'test', x: 14.3, y: 1.32, z: 21.94, rx: .15, ry: .15, rz: .15 }
  let last, free = 0, lower = 0, pool = 0, diverted = 0, caught = 0
  const face = [0, 0], spray = [0, 0, 0]
  for (let i = 0; i < 2 * rate; i++) {
    const blocked = i >= 18 && i < 90
    flow.advance(i, flat, ignore, blocked ? [body] : [])
    let out = 0
    for (const hit of flow.strikes) {
      if (hit.i !== i) continue
      if (hit.stage === 2 && !hit.obstacle) out += hit.volume
      if (!hit.secondary) continue
      if (hit.obstacle) diverted++
      else if (hit.wall) caught++
      else if (hit.stage === 1) lower++
      else if (hit.stage === 2) pool += hit.volume
    }
    for (const d of flow.events) if (d.i === i && d.vy > .15) spray[d.stage]++
    const stored = storage(flow)
    if (i) assert(Math.abs(stored - last + out - discharge / rate) < 1e-10)
    last = stored
    for (const c of flow.film.channels) for (const p of c.points) {
      assert(i - p.born < rows && p.y > falls.y)
      if (blocked) assert(Math.hypot(p.x - body.x, p.y - body.y, p.z - body.z) > .14999)
      if (p.airborne > .06) free++
      if (!p.wall || i % 11 || i === p.born) continue
      // Test the real triangle within the thin water layer, including
      // faces that bend back underneath their own overhang.
      const edge = ledgeFront(p.stage, p.z)
      const lip = ledgeHeight(p.stage, edge, p.z)
      if (p.y > lip - .002 && p.y <= lip + .014) {
        assert(Math.abs(p.x - edge) < .012)
        continue
      }
      const d = shape.face(p.x, p.z, 1, 0, p.y)
      assert(Math.abs(d - .004) < .001)
      face[p.stage]++
    }
  }
  assert(face.every(n => n > 50) && spray.every(n => n > 100))
  assert(free > 100 && lower > 100 && caught > 10 && diverted > 10)
  assert(pool > .06 * discharge && pool < .56 * discharge)
  flow.reset()
  assert(flow.film.channels.every(c => !c.points.length && !c.pending))
})

test('subframe film stays on its facet, separate from free threads and beneath the curtain', () => {
  const flow = cascadeFlow(), skin = cascadeSkin()
  const { index, drawRange, attributes: { position, path, surfaceAxis } } = skin.geometry
  assert(index.array instanceof Uint16Array && position.count <= 65536)
  let joined = 0
  for (let i = 0; i < 36; i++) {
    flow.advance(i, flat, ignore)
    if (i % 5) continue
    skin.update((i + .82) / rate, flow, true)
    assert(drawRange.count <= index.count)
    let film = 0, beads = 0, attached = 0, curtain = false
    for (let j = 0; j < drawRange.count; j += 3) {
      const a = index.getX(j)
      if (path.getY(a) >= 4) beads++
      if (path.getY(a) >= 2) continue
      const triangle = [a, index.getX(j + 1), index.getX(j + 2)]
      const main = triangle.filter(v => path.getY(v) >= 0).length
      if (main) curtain = true
      if (main === 3) {
        assert.equal(new Set(triangle.map(v => v % 3)).size, 3)
        continue
      }
      if (main) joined++
      film++
      if (path.getY(a) < -2.5) {
        assert(!curtain)
        attached++
      }
      const labels = new Set()
      for (const b of triangle) {
        const tag = path.getY(b)
        assert.equal(tag < -2.5, path.getY(a) < -2.5)
        if (tag >= 0) {
          assert(tag >= 0 && tag <= 1 && path.getX(b) === 0, 'a weld has no rolled rim')
          labels.add(b % 3)
        } else {
          const label = tag < -2.5 ? -tag - 3 : -2 * tag - 2
          assert(Number.isInteger(label) && label >= 0 && label <= 2)
          labels.add(label)
        }
        assert(Math.hypot(surfaceAxis.getX(b), surfaceAxis.getY(b), surfaceAxis.getZ(b)) > .9)
        const span = Math.hypot(position.getX(a) - position.getX(b),
          position.getY(a) - position.getY(b), position.getZ(a) - position.getZ(b))
        assert(span < .09)
      }
      assert.equal(labels.size, 3, 'each sparse triangle has three distinct wireframe corners')
    }
    assert(curtain && attached > 1000 && film > attached && beads > 1000)
  }
  assert(joined > 0, 'runoff shares indices with the passing curtain at a confluence')
})
