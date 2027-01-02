import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { definesFor } from '../gpu/layout.js'
import { textureRequirements } from '../gpu/texture-limits.js'
import { cascadeFlow, rate, trajectory } from '../src/cascade.js'
import { brinkLift } from '../src/brink.js'
import { flowFraction } from '../src/rain-cycle.js'
import { creekWater, creekRows, creekTop } from '../src/creek-water.js'
import { fallsGeology } from '../src/falls-geology.js'
import { blocks, ledgeFront, ledgeHeight, ledgeWall, poolWallBound, sprayHitsRock } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'
import { tileIndex } from '../src/visibility.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

const colliders = []
const textures = { reef: {}, 'reef-n': {}, 'falls-moss': {} }
let mesh
fallsGeology({
  colliders,
  add(geometry, material, cast, reflect) {
    mesh = { geometry, material, cast, reflect }
    return mesh
  },
  material: (id, flags) => makeSurface({ multisample: { value: false } }, textures, id, flags),
})
const { shape } = colliders[0]

test('broken crowns overlap at different angles, with wet tracks and dry stone between them', () => {
  const { position, shade } = mesh.geometry.attributes
  const surfaces = new Set()
  let wet = 0, dry = 0
  for (let i = 0; i < position.count; i++) {
    surfaces.add(shade.getZ(i))
    if (position.getY(i) < falls.y + .25) continue
    if (shade.getX(i) > .8) wet++
    if (shade.getX(i) < .15) dry++
  }
  assert.equal(surfaces.size, blocks.length + 1) // Include the recessed spring chute.
  assert(wet > 500 && dry > 500)
  for (const stage of [0, 1]) {
    const rocks = blocks.filter(b => b.stage === stage)
    assert(rocks.length >= 4 && rocks.some(b => b.tilt < -.3) && rocks.some(b => b.tilt > .3))
    const front = [], height = []
    for (let j = -32; j <= 32; j++) {
      const z = falls.z + .02 * j
      const x = ledgeFront(stage, z)
      front.push(x)
      height.push(ledgeHeight(stage, x, z))
    }
    assert(Math.max(...front) - Math.min(...front) > .32)
    assert(Math.max(...height) - Math.min(...height) > .32)
  }
})

test('jets cross open slots or strike solid stone, and films stay on the visible crowns', () => {
  const flow = cascadeFlow(), point = {}
  let direct = 0, stepped = 0
  for (let i = 0; i < 2 * rate; i++) {
    flow.advance(i, () => falls.y, () => {})
    for (const parcel of flow.row(i)) {
      if (parcel.arcs[1].skip) direct++
      else stepped++
      for (const arc of parcel.arcs.slice(0, 2)) {
        if (arc.skip) continue
        assert(Math.abs(shape.height(arc.hx, arc.hz) - arc.hy) < .003)
        for (let j = 0; j < arc.count; j++) {
          const x = arc.path[2 * j], z = arc.path[2 * j + 1]
          assert(Math.abs(shape.height(x, z) - ledgeHeight(arc.stage, x, z)) < .005)
        }
      }
      // Include the free flight over the chute and any missed rocks.
      for (let age = 0; age < parcel.end; age += .019) {
        const { x, y, z } = trajectory(point, parcel, age)
        assert(y >= shape.height(x, z) - .003)
      }
    }
  }
  assert(direct > 100 && stepped > direct)
})

test('returning spray finds the projecting toe and can fall into the open water beside it', () => {
  const z = falls.z + 1.18
  const front = ledgeFront(1, z)
  const x = front + .007, y = shape.height(x, z)
  assert(Number.isFinite(y) && x < 13.7)
  assert(sprayHitsRock(x, y - .005, z))
  assert(!sprayHitsRock(x, y + .005, z))
  assert(!sprayHitsRock(front - .01, falls.y, z))
})

test('spray clears the undercut but cannot tunnel through its lip or the projecting toe', () => {
  const z = falls.z - 1, x = ledgeFront(1, z) + .005
  const top = ledgeHeight(1, x, z), before = top + .015, after = top - .075
  assert(ledgeWall(1, falls.y, z) - x > .1)
  assert(!sprayHitsRock(x, falls.y, z))
  assert(!sprayHitsRock(x, after, z))
  assert(sprayHitsRock(x, after, z, x, before, z))
  assert(sprayHitsRock(x, before, z, x, after, z))
  assert(!sprayHitsRock(x, before, z, x, top, z), 'a rising splash can leave its own crown')
  assert(!sprayHitsRock(x, after, z, x - .03, before, z))

  const toe = falls.z - .12, wall = ledgeWall(1, falls.y, toe)
  assert(wall < ledgeFront(1, toe) - .08)
  assert(!sprayHitsRock(wall - .001, falls.y, toe))
  assert(sprayHitsRock(wall + .001, falls.y, toe))

  const flow = cascadeFlow()
  flow.advance(0, (_, __, level) => level, () => {})
  const bead = { x, y: before, z, vx: 0, vy: -5.4, vz: 0 }
  assert(flow.landed(bead, 1 / rate))
  assert(!flow.landed({ ...bead, y: .75 }, 1 / rate))
})

test('the pool broad phase encloses every lower wall vertex, lip and bin edge', () => {
  for (const b of blocks) {
    if (b.stage !== 1) continue
    for (let j = 0; j <= b.count; j++) {
      const a = b.sections[j]
      const z = b.center + b.width * (2 * j / b.count - 1)
      const bound = poolWallBound(z)
      assert(bound <= a.x)
      for (const point of a.wall) assert(bound <= point.x)
    }
  }
  for (let i = -64; i <= 64; i++) {
    for (const d of [-1e-12, 0, 1e-12, 1 / 64]) {
      const z = falls.z + i / 32 + d
      const bound = poolWallBound(z)
      for (let y = -.03; y < 1.8; y += .017) assert(bound <= ledgeWall(1, y, z))
    }
  }
  assert(poolWallBound(falls.z) > 13.7, 'the open boil should not need a triangle query')
})

test('foam and bubble contact follows individual undercuts down to the submerged toe', () => {
  for (const stage of [0, 1]) {
    for (let j = -32; j <= 32; j++) {
      // Between cross sections, clear of shared ends and their float rounding.
      const z = falls.z + .02 * j + .0037
      const lip = ledgeHeight(stage, ledgeFront(stage, z), z)
      for (let y = stage ? falls.y - .18 : 1.26; y < lip - .02; y += .033) {
        // Probe locally because another block can project in front of this one.
        const x = ledgeWall(stage, y, z)
        assert(Math.abs(shape.face(x - .002, z, 1, 0, y) - .002) < .0001)
      }
    }
  }
})

test('wet stone projects the reef scan, samples the pool and casts shadows in the mobile layout', () => {
  assert(mesh.cast && mesh.reflect)
  assert.equal(mesh.material.uniforms.albedo.value, textures.reef)
  assert.equal(mesh.material.uniforms.normalTex.value, textures['reef-n'])
  assert.equal(mesh.material.uniforms.fallsMoss.value, textures['falls-moss'])
  function program(material) {
    return compile({
      defines: definesFor({ material }),
      vert: material.vertexShader,
      frag: material.fragmentShader,
    })
  }
  const lit = program(mesh.material)
  assert(lit.attributes.includes('shade'))
  const bindings = lit.textures.map((t) => t.name)
  assert(!bindings.includes('waveMap'), 'this outcrop uses only the freshwater chart')
  assert.doesNotMatch(lit.vertex, /seaHeight_/)
  assert.match(lit.vertex, /creekHeight_/)
  for (const key of ['poolMap', 'albedo', 'normalTex', 'intertidal', 'fallsMoss']) assert(bindings.includes(key))
  // Wet grooves see the sky even in a leaf shadow. The solar disc is
  // represented by the shadowed direct lobe, never by a second sky glint.
  const desktop = makeSurface({ multisample: { value: true } }, textures, 'strata',
    ['DOUBLE', 'LIMESTONE', 'TUFA', 'LOCAL_COLOR'])
  for (const shader of [lit, program(desktop)]) {
    assert.deepEqual(shader.textures.map(t => t.name), bindings)
    assert(shader.uniforms.some(u => u.name === 'fallSpray' && u.count === 3))
    assert.match(shader.fragment, /mossCover_/)
    assert.match(shader.fragment, /mossColor_/)
    assert.match(shader.fragment, /wallGrain_/)
    assert.match(shader.fragment, /wallSpray_/)
    assert.match(shader.fragment, /reflectedFall_/)
    assert.match(shader.fragment, /waterFresnel_/)
    assert.match(shader.fragment,
      /let (\w+) = stoneGap;\s*if \(\1 > 0f\) \{[^{}]*?(\w+) = 0f;\s*let \w+ = skyColor_\w+\(\(&\w+\), \(&\2\)\)/)
  }
  const cliff = makeSurface({ multisample: { value: false } }, textures, 'strata',
    ['LIMESTONE', 'TUFA', 'CLIFF', 'LOCAL_COLOR', 'RANGE_FADE'])
  const coastal = program(cliff)
  assert.doesNotMatch(coastal.fragment, /stoneGap|mossCover_/)
  assert(!coastal.textures.some(t => t.name === 'fallsMoss'))
  assert.doesNotMatch(coastal.fragment, /wallGrain_|wallSpray_|reflectedFall_/)
  assert(!coastal.uniforms.some(u => u.name === 'fallSpray'))
  assert(coastal.textures.some(t => t.name === 'waveMap'), 'shore limestone retains its original optics')
  const limits = textureRequirements([lit])
  assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
  assert.deepEqual(program(mesh.material.sunPass).attributes, ['position'])
})

test('every spring boulder vertex can sample the creek directly, including the changing lower toe', () => {
  // Same packed height source as the live water, including the bilinear
  // footprint on both sides of the lip. No ocean fallback on this mesh.
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  const creek = creekWater({ image, userData: { updateRects: new Map() } })
  const { position, shade } = mesh.geometry.attributes
  const ramp = (a, b, c) => {
    const u = Math.min(1, Math.max(0, (c - a) / (b - a)))
    return u * u * (3 - 2 * u)
  }
  const blend = (a, b, c, d, u, v) => (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
  function verifyChart(initial) {
    let clear = 0, response = 0, changing = 0
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
      const a = (x - 3) * 11.25 - .5, b = (z - 16) * 11.25 - .5
      const j = Math.floor(a), k = Math.floor(b)
      assert(j >= 0 && j + 1 < 192 && k >= 0 && k + 1 < creekRows - creekTop)
      const offsets = [0, 1, image.width, image.width + 1].map(d => 4 * (j + (k + creekTop) * image.width + d))
      assert(offsets.every(index => image.data[index] > 0), 'missing boulder chart neighbour')
      const heights = offsets.map(index => (image.data[index] * 256 + image.data[index + 1]) / 8192)
      let surface = blend(...heights, a - j, b - k)
      const run = x - falls.x
      if (run > -.2 && run < .64 && Math.abs(z - falls.z) < 1) {
        surface = falls.y
        if (run >= 0) {
          surface += falls.drop + .058 * run
          const dry = surface + brinkLift(run, flowFraction(150))
          assert(Math.abs(dry - creek.level(x, z, 0, 150)) < 1e-6, 'exposed stone should follow drawdown')
          surface += brinkLift(run, flowFraction(0))
        }
      }
      assert(Math.abs(surface - creek.level(x, z, 0)) <= .5 / 8192 + 1e-6, 'wet edge should follow water height')
      // The baked tracks must leave a genuine clean strip in which the
      // moving film can recede. Estimate the continuous coat response
      // on actual lower wall vertices with a representative clean grain.
      if (x >= 14.7 || Math.abs(y - falls.y) > .1 || shade.getX(i) >= .15) continue
      clear++
      const film = level => {
        const depth = level - y
        const wash = Math.max(ramp(.13, .86, shade.getX(i)), ramp(-.072, .012, depth + .017 * .3))
        return (1 - ramp(.003, .066, depth)) * ramp(.25, 1, wash + .11 * .5)
      }
      if (Math.abs(film(falls.y + .02) - film(falls.y - .02)) > .10) response++
      if (!initial && Math.abs(surface - falls.y) > .001) changing++
    }
    assert(clear > 1000 && response > 400)
    if (!initial) assert(changing > 0, 'the packed chart must contain the actual moving level')
  }
  verifyChart(true)
  creek.advance(.1, { x: 10.5, z: 20.8 })
  verifyChart(false)
  const source = mesh.material.fragmentShader
  // By construction biomass depends on stable rock, retained moisture
  // and surveyed tracks, not the instantaneous wash or shining coat.
  assert.match(source, /float moss=mossCover\(local,geometric.y,path,cleft,restDepth,sat\(roomLight.r\),\s*clump\+\.25\*fleck,shoot.r\);/)
  assert.match(source, /float soakedMat=smoothstep\(\.17,\.97,wet\);/)
  assert.match(source, /float algae=\.72\*smoothstep\(\.02,\.32,fleck\+\.36\*retained\)\*retained\*refuge;/)
  assert.match(source, /wet=sat\(\.09\+\.14\*humidity\+\.23\*fissure\+\.21\*path\+\.36\*retained\+\.56\*wash\);/)
  assert.match(source, /film=\(1\.-subsurface\)\*coat;/)
  assert.match(mesh.material.vertexShader,
    /vec4 chart=creekCell\(pos.xz\);\s*seaLine=creekHeight\(chart,pos.xz\);\s*creekColumn=chart.b;/)
  assert.match(source, /float floorY=poolBed\(creekColumn\);/)
  assert.match(source, /focusPoint.xz\+=poolWeight\*poolRayOffset\(toward,pos.y-floorY\);/)
  assert.match(source, /solarFocus\(focusPoint,lightDepth,nl\*sh\)/)
})

test('turning away from the outcrop cannot move the stone contacts under a thrown rock', () => {
  const colliders = []
  let g
  fallsGeology({
    colliders,
    add(geometry) { g = geometry; return {} },
    material: () => ({}),
  })
  const { shape } = colliders[0]
  const contact = () => [shape.height(14.3, 21.94), shape.height(15, 22.1), shape.face(13, 22, 1, 0, .48)]
  const before = contact()
  assert(before.every(Number.isFinite))
  const tiles = tileIndex(g, 1.85)
  for (const limit of [Infinity, 14, 0, Infinity]) {
    tiles.select({ intersectsBox: box => box.min.x < limit })
    assert.deepEqual(contact(), before)
  }
  tiles.dispose(g)
})

test('waterfall moss retains open rock, raised blades and clumps across texture repeats', async () => {
  const { data, info } = await sharp('public/assets/falls-moss.webp').raw().toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  assert.deepEqual([width, height, channels], [1024, 1024, 3])
  for (let c = 0; c < channels; c++) {
    let low = 0, high = 0, seam = 0, variation = 0
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = channels * (y * width + x) + c
      if (data[i] < 60) low++
      if (data[i] > 180) high++
      const dx = Math.abs(data[i] - data[x ? i - channels : i + channels * (width - 1)])
      const dy = Math.abs(data[i] - data[y ? i - channels * width : i + channels * width * (height - 1)])
      variation += dx + dy
      if (!x) seam += dx
      if (!y) seam += dy
    }
    assert(low > .06 * width * height && high > .06 * width * height)
    assert(seam / (width + height) < 1.6 * variation / (2 * width * height))
  }
})
