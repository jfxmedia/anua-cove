import assert from 'node:assert/strict'
import test from 'node:test'
import { definesFor } from '../gpu/layout.js'
import { textureRequirements } from '../gpu/texture-limits.js'
import { cascadeFlow, rate, trajectory } from '../src/cascade.js'
import { fallsGeology } from '../src/falls-geology.js'
import { blocks, ledgeFront, ledgeHeight, ledgeWall, poolWallBound, sprayHitsRock } from '../src/falls-rock.js'
import { falls } from '../src/jungle-creek.js'
import { tileIndex } from '../src/visibility.js'
import { makeSurface } from '../src/surfaces.js'
import { compile } from '../tools/gpu-shaders.mjs'

const colliders = []
const textures = { reef: {}, 'reef-n': {} }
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
  for (const key of ['poolMap', 'albedo', 'normalTex', 'intertidal']) assert(bindings.includes(key))
  // Wet grooves see the sky even in a leaf shadow. The solar disc is
  // represented by the shadowed direct lobe, never by a second sky glint.
  const desktop = makeSurface({ multisample: { value: true } }, textures, 'strata',
    ['DOUBLE', 'LIMESTONE', 'TUFA', 'LOCAL_COLOR'])
  for (const shader of [lit, program(desktop)]) {
    assert.deepEqual(shader.textures.map(t => t.name), bindings)
    assert.match(shader.fragment, /waterFresnel_/)
    assert.match(shader.fragment,
      /let (\w+) = stoneGap;\s*if \(\1 > 0f\) \{[^{}]*?(\w+) = 0f;\s*let \w+ = skyColor_\w+\(\(&\w+\), \(&\2\)\)/)
  }
  const cliff = makeSurface({ multisample: { value: false } }, textures, 'strata',
    ['LIMESTONE', 'TUFA', 'CLIFF', 'LOCAL_COLOR', 'RANGE_FADE'])
  assert.doesNotMatch(program(cliff).fragment, /stoneGap/)
  const limits = textureRequirements([lit])
  assert(limits.maxSampledTexturesPerShaderStage <= 16 && limits.maxSamplersPerShaderStage <= 16)
  assert.deepEqual(program(mesh.material.sunPass).attributes, ['position'])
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
