import assert from 'node:assert/strict'
import test from 'node:test'
import { Frustum, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { seaHaze } from '../src/sea-haze.js'
import { creekRows, creekWater } from '../src/creek-water.js'
import { waterfall } from '../src/waterfall.js'
import { cascadeFlow, rate, rimLaunch, strands, rows, trajectory } from '../src/cascade.js'
import { discharge, falls, landing } from '../src/jungle-creek.js'
import { compile } from '../tools/gpu-shaders.mjs'

const still = () => falls.y
const ignore = () => {}
// Recover the physical cross-section without assuming a fixed GPU stride.
function rowAt(position, id) {
  const s = falls.x - position.getX(id) + falls.y + falls.drop - position.getY(id)
  return Math.max(0, Math.round(s / .029))
}
test('one open 82 cm lip divides into moving tongues, rock films, splash fans and rounded drops', () => {
  const flow = cascadeFlow()
  const cascade = waterfall(new Scene(), {}, flow)
  const { geometry } = cascade.mesh
  const { position, path, surfaceAxis } = geometry.attributes
  for (let i = 0; i <= rate; i++) flow.advance(i, still, ignore)
  cascade.step(1, falls, ignore, { burst: ignore })
  const lip = new Set(), foot = [], sections = new Map()
  const launches = new Set(flow.crowns.map(c => Math.fround(c.t)))
  let knots = 0, fans = 0, skin = 0, tips = 0
  assert(position.count < 65536)
  for (let i = 0; i < geometry.drawRange.count; i++) {
    const v = geometry.index.getX(i)
    const x = position.getX(v), y = position.getY(v), z = position.getZ(v)
    const progress = path.getY(v)
    assert.ok(Number.isFinite(x + y + z + surfaceAxis.getZ(v)))
    const next = geometry.index.getX(i % 3 === 2 ? i - 2 : i + 1)
    assert(Math.hypot(x - position.getX(next), y - position.getY(next), z - position.getZ(next)) < .09)
    if (progress >= 2) {
      if (progress >= 4) knots++
      else {
        fans++
        if (progress === 3 && path.getX(v) === 0) {
          assert(launches.has(path.getW(v)), 'the fan tip keeps its launch time as it travels')
          tips++
        }
      }
      continue
    }
    skin++
    if (progress < 0) continue
    if (x >= falls.x + .02 && progress === 0) {
      lip.add(v)
      assert(y <= falls.y + falls.drop + .001)
    }
    if (y < falls.y + .05) foot.push(x)
    assert(Math.abs(path.getZ(v) - (z - falls.z)) < 2e-6)
    // Collect indexed cross-edges. Each pair of wet neighbours must
    // actually share the same vertex instead of coincident tube walls.
    const row = rowAt(position, v)
    if (path.getY(next) >= 0 && rowAt(position, next) === row) {
      if (!sections.has(row)) sections.set(row, new Set())
      sections.get(row).add(Math.min(v, next))
    }
  }
  const seam = [...lip].sort((a, b) => a - b)
  assert(seam.length > strands)
  assert(Math.abs(position.getZ(seam.at(-1)) - position.getZ(seam[0]) - falls.width) < 1e-5)
  for (let i = 1; i < seam.length; i++) {
    const v = seam[i]
    assert.equal(v, seam[i - 1] + 1)
    assert(sections.get(0).has(v - 1))
    assert(position.getZ(v) > position.getZ(v - 1))
    if (i < seam.length - 1) assert.equal(path.getX(v), 0)
  }
  const runs = [...sections.values()].map(edges => [...edges].filter(k => !edges.has(k - 1)).length)
  assert.deepEqual(runs.slice(0, 4), [1, 1, 1, 1])
  assert(Math.max(...runs) >= 3)
  assert(Math.min(...foot) < landing && Math.max(...foot) > landing + .03)
  assert(knots > 0 && fans > 0 && tips > 0)
  const before = position.array.slice(0, 3 * (seam.at(-1) + 1))
  cascade.step(1 + .5 / rate, falls, ignore, { burst: ignore })
  assert.notDeepEqual(before, position.array.slice(0, before.length))
  cascade.step(1, falls, null)
  assert.equal(geometry.drawRange.count, skin)
})

test('connected folds stay smooth while the live sheet tears and aerates around a stone', () => {
  const flow = cascadeFlow(413993)
  flow.enableFluid()
  const cascade = waterfall(new Scene(), {}, flow)
  const { geometry } = cascade.mesh
  const { surfaceAxis, flux, path, position } = geometry.attributes
  // Check the continuous sheet separately from the swept jet sections.
  const curtain = v => path.getY(v) >= 0 && path.getY(v) <= 1
  const stride = position.count
  const stone = { id: 'rock', x: 14.405, y: 1.247, z: 21.967, rx: .15, ry: .15, rz: .15 }
  const axis = (v) => {
    const x = surfaceAxis.getX(v), y = surfaceAxis.getY(v)
    const z = (y - x) * surfaceAxis.getZ(v)
    const d = Math.hypot(x, y, z)
    return [x / d, y / d, z / d]
  }
  for (let i = 0; i <= 80; i++) {
    flow.advance(i, still, ignore, i >= 64 ? [stone] : [])
    if (i !== 48 && i !== 80) continue
    cascade.step(i / rate, falls, ignore, { burst: ignore })
    const edges = new Set(), perimeter = new Set(), wet = new Set()
    for (let j = 0; j < geometry.drawRange.count; j += 3) {
      const a = geometry.index.getX(j), b = geometry.index.getX(j + 2)
      if (!curtain(a)) continue
      if (curtain(b) && b === a + 1) edges.add(a)
      if (rowAt(position, a) < 3) continue
      for (let k = 0; k < 3; k++) {
        const u = geometry.index.getX(j + k), v = geometry.index.getX(j + (k + 1) % 3)
        if (!curtain(u) || !curtain(v)) continue
        wet.add(u)
        const edge = Math.min(u, v) * stride + Math.max(u, v)
        if (!perimeter.delete(edge)) perimeter.add(edge)
      }
    }
    // Unlike a side flag, the unpaired triangle edges also find the
    // downstream tip of a torn sheet and the clearings around a stone.
    let thin = 0
    for (const edge of perimeter) {
      const a = Math.floor(edge / stride), b = edge % stride
      wet.delete(a)
      wet.delete(b)
      if ((flux.getX(a) + flux.getX(b)) / 2 < .6) thin++
    }
    let thick = 0
    for (const v of wet) if (flux.getX(v) > .6) thick++
    assert(thin > .6 * perimeter.size && thick > .8 * wet.size)
    let sharp = 0, aerated = 0, clear = 0, gaps = 0
    for (const v of edges) {
      const [x, y, z] = axis(v), [u, w, h] = axis(v + 1)
      if (x * u + y * w + z * h < Math.cos(Math.PI / 9)) sharp++
      if (flux.getZ(v) > .35) aerated++
      if (flux.getZ(v) === 0) clear++
      if (edges.has(v + 2) && !edges.has(v + 1)) gaps++
    }
    assert(edges.size > 2000 && sharp < .05 * edges.size)
    assert(aerated > 100 && clear > 100 && gaps > 0)
  }
})

test('parcels transport the measured discharge through open slots and over rocks and enter a raised pool sooner', () => {
  function run(seed, surface) {
    const flow = cascadeFlow(seed)
    const water = [0, 0, 0], contacts = [], point = {}
    // Balance each receiver over the same time window, including parcels
    // in transit at its boundaries. A clear flight contributes no rock strike.
    const sent = [0, 0, 0]
    function inventory(i, sign) {
      for (let k = 0; k < rows; k++) {
        for (const p of flow.row(i - k)) {
          if (p.stage === 0) sent[0] += sign * p.volume
          if (p.stage !== 3) sent[2] += sign * p.volume
        }
      }
      for (const c of flow.film.channels) {
        sent[2] += sign * c.pending
        for (const p of c.points) sent[2] += sign * p.volume
      }
    }
    let received = 0, expected = 0, first, time
    for (let i = 0; i <= 3 * rate; i++) {
      flow.advance(i, () => surface, (x, z, impulse, rough, air) => {
        contacts.push([i, x, z])
        assert(air > 0 && air < 1)
        if (i > rate) received += impulse
      })
      for (const hit of flow.strikes) {
        if (hit.i !== i || i <= rate) continue
        // Reattachments on the same face can repeat. Count the primary
        // rock contacts and every final arrival in the moving pool.
        if (hit.stage === 2 || !hit.secondary) water[hit.stage] += hit.volume
        if (hit.stage === 2) expected += hit.volume * -hit.vy
      }
      if (i === rate) inventory(i, 1)
      if (i > rate) {
        for (const p of flow.row(i)) {
          if (!p.arcs[0].skip) sent[0] += p.volume
          sent[2] += p.volume
        }
        // The incoming volume on the second crown depends on the
        // amount already pulled around the lip of the first.
        for (let k = 1; k < rows; k++) for (const p of flow.row(i - k)) {
          const a = p.arcs[1]
          if (!a.skip && Math.ceil(a.hit * rate) === k) sent[1] += p.volume
        }
      }
      const volume = flow.row(i).reduce((sum, p) => sum + p.volume, 0)
      assert.ok(Math.abs(volume * rate - discharge) < 1e-8)
      flow.advance(i, still, () => assert.fail('duplicate collision'))
      if (!i) first = flow.row(i)[0]
      if (i === rate * 2) {
        assert.equal(first.stage, 3)
        time = first.end
        assert(first.end < rows / rate)
        for (const a of first.arcs) {
          if (a.skip) continue
          const mid = (a.hit - a.start) * .5
          trajectory(point, first, mid + a.start)
          assert.equal(point.stage, a.stage)
          assert(Math.abs(point.y - (a.y + a.vy * mid - 4.905 * mid ** 2)) < 1e-8)
          if (a.stage < 2) assert(trajectory(point, first, a.hit + a.transit * .5).run)
        }
      }
    }
    inventory(3 * rate, -1)
    for (let j = 0; j < 3; j++) assert(Math.abs(water[j] - sent[j]) < 1e-9)
    assert(water[1] < .98 * water[0] && water[1] > .45 * water[0])
    assert(Math.abs(received - expected) < 1e-9)
    return { contacts, time }
  }
  const a = run(191, falls.y), b = run(191, falls.y + .15)
  assert.notDeepEqual(a.contacts, run(981, falls.y).contacts)
  assert(b.time + .03 < a.time)
})

test('an upstream disturbance arrives at the lip before changing the landing', () => {
  const a = cascadeFlow(17), b = cascadeFlow(17)
  const impactsA = [], impactsB = []
  for (let i = 0; i <= 155; i++) {
    a.advance(i, still, (...p) => impactsA.push(p))
    b.advance(i, still, (...p) => impactsB.push(p))
    if (i === 0) a.disturb(falls.x + .3, falls.z, 1)
    if (i === 7) assert.deepEqual(a.row(i), b.row(i))
    if (i === 24) assert.notDeepEqual(a.row(i), b.row(i))
    if (i === 45) assert.deepEqual(impactsA, impactsB)
  }
  assert.notDeepEqual(impactsA, impactsB)
})

test('irregular spray, air and light mist share impacts across frame rates and resets', () => {
  const flow = cascadeFlow()
  const cascade = waterfall(new Scene(), {}, flow)
  const record = (hz) => {
    const drops = [], mist = [], bubbles = []
    const haze = { burst: (...a) => mist.push(a) }
    const air = { waterfallBurst: (...a) => bubbles.push(a) }
    const emit = drop => drops.push(drop)
    let tick = -1
    for (let i = 0; i <= hz; i++) {
      while (tick < Math.floor(i * rate / hz)) flow.advance(++tick, still, ignore)
      cascade.step(i / hz, falls, emit, haze, air)
    }
    const count = drops.length
    cascade.step(1, falls, emit, haze, air)
    cascade.step(2, { x: 0, z: 0 }, emit, haze, air)
    assert.equal(cascade.mesh.geometry.drawRange.count, 0)
    cascade.step(3, falls, null, haze, air)
    assert.equal(drops.length, count)
    return { drops, mist, bubbles }
  }
  const result = record(30)
  flow.reset()
  cascade.reset()
  assert.deepEqual(record(60), result)
  const { drops, mist, bubbles } = result
  assert(drops.some(d => d.vy < 0 && d.y > falls.y + .2))
  assert(drops.some(d => d.vy > 1 && d.y < falls.y + .06))
  assert(drops.every(d => d.fresh && d.r > 0 && d.r < .006))
  const fraction = drops.filter(d => !d.hidden).length / drops.length
  assert(fraction > .44 && fraction < .56, 'retain about half the visible spray at both frame rates')
  const batches = Array.from({ length: rate }, (_, i) => drops.filter(d => Math.ceil(d.t * rate) === i).length)
  assert(new Set(batches).size > 4)
  assert(mist.length > 0 && bubbles.length > 0 && bubbles.length + mist.length < drops.length)
  assert(bubbles.every(([, y]) => Math.abs(y - falls.y) < .02))
  assert(mist.every(a => a[5].vy > 1.95))
  assert(mist.some(([, y]) => y > 1))
  for (const [x, y, z, t] of [...mist, ...bubbles]) {
    assert(y >= falls.y && y < falls.y + falls.drop)
    assert(drops.some(d => d.x === x && d.z === z && d.t === t && d.vy > 0))
  }
})

test('the direct falls start shows aged spray and accepts wisps above the moving pool', () => {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: {} })
  const scene = new Scene()
  const params = { seaMist: { value: true }, eyeDepth: { value: -.3 } }
  const haze = seaHaze(scene, params, false)
  const sheet = waterfall(scene, params, creek.cascade)
  const drops = []
  const emit = (d) => drops.push(d)
  function step(t) {
    creek.advance(t, falls)
    sheet.step(t, falls, emit, haze)
    haze.step(t)
  }
  step(8.2)
  assert(drops.some(d => 8.2 - d.t > .08 && d.vy > 1))
  const initial = drops.length
  step(8.2)
  assert.equal(drops.length, initial)
  let mist = 0
  const { center, state } = haze.mesh.geometry.attributes
  for (let i = 1; i <= 180; i++) {
    step(8.2 + i / rate)
    if (!haze.mesh.visible) continue
    assert(haze.mesh.geometry.instanceCount <= 15)
    for (let j = 0; j < haze.mesh.geometry.instanceCount; j++) {
      const y = center.getY(j)
      assert(y > falls.y && y < falls.y + falls.drop && state.getX(j) <= .15)
      if (y < falls.y + .6 && state.getX(j) > .035 && center.getW(j) > .17) {
        mist++
        break
      }
    }
  }
  assert(mist > 75 && haze.total > 3)
  params.seaMist.value = false
  step(11.22)
  assert(!haze.mesh.visible && haze.count === 0)
})

test('both waterfall layouts compile with sky, moving canopy shadows and opaque scene depth', () => {
  for (const params of [{}, { foamMap: {} }]) {
    const { material } = waterfall(new Scene(), params, cascadeFlow()).mesh
    const { defines, vertexShader: vert, fragmentShader: frag } = material
    // The curved inlet overlaps the creek. Bias only projected z for
    // the creek depth buffer. A foreground rock still uses true depth.
    assert.match(vert, /gl_Position\.z\+=projectionMatrix\[3\]\[2\]\*bias\/\(w-bias\)/)
    assert.match(frag, /visible=visible && 1\.\/gl_FragCoord\.w<=fallDepth\(opaqueDepth\)/)
    const { attributes, textures, fragment } = compile({ defines, vert, frag })
    assert(!attributes.includes('uv'))
    // The sky lookup is in a per-fragment branch. The waterfall must
    // not accidentally inherit the derivative-based celestial dome.
    const sky = fragment.match(/fn skyColor[^\n]*\{([\s\S]*?)\n\}/)?.[1]
    assert(sky && sky.includes('textureSampleLevel'))
    assert.doesNotMatch(sky, /\b(?:dpdx|dpdy|fwidth|textureSample)\(/)
    assert.match(fragment, /let (\w+) = window;\s*if \(\1 > 0f\) \{[\s\S]*?skyColor_/)
    assert.match(fragment, /let (\w+) = lit;\s*if \(\1 > 0f\) \{[\s\S]*?glint_1 = [^;]+pow\(/)
    const maps = params.foamMap ? ['foamMap', 'chopMap'] : ['seaMaps']
    assert.deepEqual(textures.map(t => t.name),
      ['islandSky', 'twilightMap', 'shadowTex', 'movingTex', 'skyMap', 'grit', ...maps, 'depth', 'under', 'lightField', 'extraLight'])
  }
})

test('a paused flight from a dormant creek sees a frozen fall without touching the live solver', () => {
  const flow = cascadeFlow()
  const cascade = waterfall(new Scene(), {}, flow)
  const { geometry } = cascade.mesh
  let frozen = 0
  const foam = { step(t, lens, enabled, sample) {
    assert(enabled && sample.tick === 10 * rate && sample.strikes.length > 0)
    frozen++
  } }
  cascade.inspect(10, { x: 0, z: 0 }, true, foam)
  assert.equal(geometry.drawRange.count, 0)
  cascade.inspect(10, falls, true, foam)
  assert(geometry.drawRange.count > 0)
  const version = geometry.index.version
  cascade.inspect(10, falls, true, foam)
  assert.equal(geometry.index.version, version)
  assert.equal(frozen, 1)
  assert.equal(flow.tick, undefined)
  assert.equal(flow.strikes.length, 0)
  cascade.step(10, { x: 0, z: 0 }, null)
  assert.equal(geometry.drawRange.count, 0)
})

test('turning away skips only the mesh and a paused turn sees the live fall immediately', () => {
  const flow = cascadeFlow()
  const a = waterfall(new Scene(), {}, flow), b = waterfall(new Scene(), {}, flow)
  const geometry = b.mesh.geometry
  const active = [], culled = [], haze = { burst: ignore }
  for (let i = 12; i <= 18; i++) {
    flow.advance(i, still, ignore)
    a.step(i / rate, falls, e => active.push(e), haze)
    b.step(i / rate, falls, e => culled.push(e), haze, null, true)
    b.prepare({ intersectsSphere: () => false })
    assert.equal(geometry.drawRange.count, 0)
  }
  assert(active.length > 0)
  assert.deepEqual(active, culled)
  b.inspect(18 / rate, falls, true, { step: () => assert.fail('live sample was replaced') })
  b.prepare({ intersectsSphere: () => true })
  const count = geometry.drawRange.count, ref = a.mesh.geometry
  assert.equal(count, ref.drawRange.count)
  assert(count > 0)
  assert.deepEqual(geometry.index.array.subarray(0, count), ref.index.array.subarray(0, count))
  for (const name in ref.attributes) {
    const array = geometry.attributes[name].array, baseline = ref.attributes[name]
    for (let i = 0; i < count; i++) {
      const k = geometry.index.array[i] * baseline.itemSize
      for (let j = k; j < k + baseline.itemSize; j++) assert.equal(array[j], baseline.array[j])
    }
  }
  const version = geometry.index.version
  b.prepare({ intersectsSphere: () => true })
  assert.equal(geometry.index.version, version)
})

test('a flying rim knot remains visible past the falls without waking the opposite view', () => {
  const flow = cascadeFlow(), cascade = waterfall(new Scene(), {}, flow)
  const { geometry } = cascade.mesh
  const base = geometry.boundingSphere.clone()
  flow.advance(rate, still, ignore)
  // A glancing impact near the far bank. Only the outermost knot
  // crosses the player's side of the camera plane.
  const c = { stage: 2, x: 13.5, y: .51, z: 23.53, t: .69, vx: -1.81, vz: 4.65,
    lift: 1.92, width: .536, bias: .317, knots: 4 }
  flow.crowns.splice(0, flow.crowns.length, c)
  const d = {}, age = 1 - c.t
  rimLaunch(c, 4, d)
  const knot = new Vector3(d.x + age * d.vx, d.y + age * (d.vy - 4.905 * age), d.z + age * d.vz)
  function outward(point) {
    const camera = new PerspectiveCamera(48, .56, .015, 50)
    camera.position.copy(point).lerp(base.center, .15)
    camera.lookAt(point)
    camera.updateMatrixWorld()
    return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(
      camera.projectionMatrix, camera.matrixWorldInverse))
  }
  const view = outward(knot)
  assert(view.containsPoint(knot) && !view.intersectsSphere(base))
  const step = enabled => cascade.step(1, falls, enabled ? ignore : null, { burst: ignore }, null, true)
  step(true)
  cascade.prepare(outward(base.center.clone().multiplyScalar(2).sub(knot)))
  assert.equal(geometry.drawRange.count, 0)
  cascade.prepare(view)
  assert(geometry.drawRange.count > 0 && view.intersectsObject(cascade.mesh))
  let found = false
  const vertex = new Vector3()
  for (let j = 0; j < geometry.drawRange.count; j++) {
    vertex.fromBufferAttribute(geometry.attributes.position, geometry.index.getX(j))
    if (knot.distanceTo(vertex) < .025) {
      assert(geometry.boundingSphere.containsPoint(vertex))
      found = true
    }
  }
  assert(found)
  step(false)
  cascade.prepare(view)
  assert.equal(geometry.drawRange.count, 0)
  assert.equal(geometry.boundingSphere.radius, base.radius)
  flow.crowns.length = 0
  step(true)
  cascade.prepare(view)
  assert.equal(geometry.drawRange.count, 0)
  assert.equal(geometry.boundingSphere.radius, base.radius)
})
