import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Scene } from 'three'
import { creekWater, creekRows, creekPlungeGLSL } from '../src/creek-water.js'
import { falls, landing, pool } from '../src/jungle-creek.js'
import { cascadeFoam } from '../src/cascade-foam.js'

function water() {
  const image = { width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4) }
  return creekWater({ image, userData: { updateRects: new Map() } }, 413993)
}

test('side momentum turns foam on opposite sides of the same jet, then dissipates', () => {
  const creek = water()
  const dx = 1 / 11.25, x = 3 + 120.5 * dx, z = 16 + 67.5 * dx
  creek.cascade.advance = (tick, level, strike) => {
    if (!tick) strike(x, z, .002, .55, .55, 0, .001)
  }
  creek.advance(0, pool)
  function read(a, b) {
    const out = {}
    assert(creek.jetDrift(a, b, out))
    return out
  }
  const left = read(x - dx / 2, z), right = read(x + dx / 2, z)
  assert(left.spin > 0 && right.spin < 0)
  assert(left.z > 0 && right.z > 0 && left.x === 0)
  assert(Math.abs(read(x - .00001, z).z - read(x + .00001, z).z) < .0001)
  assert(!creek.jetDrift(falls.x + .1, falls.z, {}))
  for (let i = 1; i <= 60; i++) creek.advance(i / 60, pool)
  assert(read(x - dx / 2, z).z < left.z * .003)
  creek.reset()
  assert.deepEqual(read(x, z), { x: 0, z: 0, spin: 0 })
})

test('pool current moves and rotates real surface bubbles, not paused or historical impacts', () => {
  function run(sign, frozen = false) {
    const hit = { i: 0, stage: 2, x: landing, y: falls.y, z: falls.z,
      vx: -1, vy: -3, vz: 0, volume: .002, rough: 1 }
    const flow = { tick: 0, strikes: [hit] }
    let reads = 0
    const creek = { cascade: frozen ? {} : flow, level: () => falls.y,
      jetDrift(x, z, drift) {
        reads++
        Object.assign(drift, { x: 0, z: sign * .4, spin: sign * 2 })
        return true
      } }
    const foam = cascadeFoam(new Scene(), new Scene(), {}, creek)
    for (; flow.tick <= 12; flow.tick++) foam.step(flow.tick / 60, pool, true, flow)
    const patch = foam.surface.geometry.attributes.parcel
    const cap = foam.suds.geometry.attributes.parcel
    assert(foam.suds.geometry.instanceCount >= 2)
    return { z: patch.getZ(0), xOffset: cap.getX(1) - patch.getX(0), reads }
  }
  const a = run(1), b = run(-1)
  assert(a.z > b.z + .01)
  assert.notEqual(a.xOffset, b.xOffset)
  assert.equal(a.reads, 13)
  assert.deepEqual(run(1, true), run(-1, true))
  assert.equal(run(1, true).reads, 0)
})

test('distant cap highlights spread without adding light or changing their geometry', () => {
  const { bubbles, suds } = cascadeFoam(new Scene(), new Scene(), {}, {})
  for (const [mesh, power] of [[bubbles, 55], [suds, 74]]) {
    const { vertexShader, fragmentShader } = mesh.material
    assert.match(vertexShader, /capPixel.y=max\(3\.,power\*area\/\(area\+power\)\)/)
    assert.match(fragmentShader, /pow\(sat\(alignment\),lobe\)\*\(\(lobe\+1\.\)\/\(power\+1\.\)\)/)
    let previous = 0
    for (const r of [.1, .5, 1, 2, 4, 16, 64]) {
      const area = 3 * r * r, lobe = Math.max(3, power * area / (area + power))
      const peak = (lobe + 1) / (power + 1)
      assert(peak >= previous && peak < 1)
      if (r <= 1) assert(peak < .08)
      if (r >= 64) assert(peak > .99)
      let sum = 0
      for (let j = 0; j < 2048; j++) sum += peak * ((j + .5) / 2048) ** lobe
      assert(Math.abs(sum / 2048 - 1 / (power + 1)) < .000001)
      previous = peak
    }
  }
})

test('the pool can brighten only where the film, fresh air and upward relief coincide', () => {
  const sea = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(sea, /aerated<\.055 && cloud<\.055 && submergedOpacity<\.055;/)
  assert.match(sea, /submergedOpacity=opacity;/)
  assert.doesNotMatch(sea, /cloud=max\(cloud,opacity\)/)
  assert.match(sea, /float liftedAir=rise\*smoothstep\(\.045,\.44,cloud\);/)
  assert.match(sea, /float vented=liftedAir\*plunge\*\(\.60\+\.40\*fold\);/)
  assert.match(sea, /film\+=\(1\.-film\)\*\.64\*vented;/)
  for (const old of [0, .25, .9, 1]) for (const air of [0, .5, 1])
    for (const lift of [0, .5, 1]) for (const film of [0, .5, 1]) {
      const next = old + (1 - old) * .64 * air * lift * film * .8
      if (!air || !lift || !film) assert.equal(next, old)
      else if (old < 1) assert(next > old && next < 1)
    }
})

test('sparse returning air leaves the bed visible while a packed entry scatters strongly', () => {
  const sea = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  const [, linear, quadratic] = creekPlungeGLSL.match(/vec4 extinction=a\*\(([.\d]+)\+([.\d]+)\*a\)/)
  const [, clear, extra] = sea.match(/float extinction=\(([.\d]+)\+([.\d]+)\*entry\)\*perMetre/)
  // Compare equal total atlas values at normal incidence. A compact
  // source has more optical depth than eight dilute layers after packing.
  function opacity(a, layers, entry) {
    const depth = layers * a * (+linear + quadratic * a)
    return 1 - Math.exp(-depth * (+clear + extra * entry))
  }
  assert.equal(opacity(0, 8, 1), 0)
  assert(opacity(.05, 8, 0) < .25)
  assert(opacity(.4, 1, 0) > opacity(.05, 8, 0))
  assert(opacity(.85, 1, 1) > .8)
})

test('moving facets reflect the canopy and reject history before the clear-water shortcut', () => {
  const sea = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  assert.match(sea, /rippleFront=upstream\*smoothstep\([^;]*cap[^;]*length\(rebound\)/)
  assert.match(sea, /float flash=openWater\*crestLight\*glint[^;]*rippleFront/)
  assert.match(sea, /vec3 silver=[^;]*min\(refl,/)
  assert.match(sea, /movingGlint=shade>[^;]+flash>/)
  assert.match(sea, /bool trackWater=[^;]*!movingGlint/)
  assert(sea.indexOf('bool trackWater=') < sea.indexOf('waterByte(trackBed,'))
})

test('fresh air scatters locally and the last upwelling caps cannot brighten dry stone', () => {
  const sea = readFileSync(new URL('../src/water.js', import.meta.url), 'utf8')
  const core = sea.slice(sea.indexOf('if(cloud>0.)'), sea.indexOf('water=mix(water,froth,aerated'))
  const caps = sea.slice(sea.indexOf('float capsHere='), sea.indexOf('float share=max(0.,film-foam)'))
  assert.match(core, /mix\(froth,milk,packedCloud\),cloud\*\(\.43\+\.30\*packedCloud\)/)
  assert.match(caps, /film\+=\(1\.-film\)\*vented\*\(\.16\+\.46\*capsHere\)/)
  assert.doesNotMatch(core + caps, /texture|particleEffects/)
  for (const old of [0, .25, .9, 1]) for (const vents of [0, .2, 1]) {
    const filled = old + (1 - old) * .64 * vents
    const cap = x => filled + (1 - filled) * vents * (.16 + .46 * x)
    assert(cap(0) >= old && cap(1) <= 1)
    if (!vents || old === 1) assert.equal(cap(1), old)
    else assert(cap(1) > cap(0))
  }
})
