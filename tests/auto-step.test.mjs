import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, ConeGeometry } from 'three'
import { land } from '../src/coast.js'
import { indexObstacles } from '../src/collisions.js'
import { Walker, RUN_SPEED } from '../src/physics.js'
import { contactOffset, standingHeight, stepHeight, STEP_HEIGHT } from '../src/rock-floor.js'
import { rockShape } from '../src/rock-shape.js'

const z = 10
const base = land(0, z)
function platform(height, width = 1.2, x = 0) {
  const geometry = new BoxGeometry(1.2, height, width)
  return {
    x,
    z,
    rx: 0.6,
    rz: width / 2,
    a: 0,
    top: base + height,
    shape: rockShape(geometry, x, base + height / 2, z, 1, 0),
  }
}

function walker(...colliders) {
  indexObstacles(colliders)
  const prints = []
  const p = new Walker(
    colliders,
    () => {},
    (x, z, yaw, side, t, load, hard) => prints.push({ x, z, hard }),
    () => -10,
  )
  Object.assign(p, { x: -1.9, z, yaw: -Math.PI / 2, heading: -Math.PI / 2, y: base + 1.62 })
  return { p, prints }
}

test('walking and running onto a low solid and off its far edge preserve gait without a jump', () => {
  for (const hz of [30, 60, 144])
    for (const fast of [false, true]) {
      const box = platform(STEP_HEIGHT - 0.05)
      const { p, prints } = walker(box)
      assert(Math.abs(stepHeight(p, -0.22, z) - box.top) < 1e-6)
      let onTop = false
      for (let i = 1; i <= 3 * hz && p.x < 1.6; i++) {
        const prev = p.x
        p.move({ forward: 1, side: 0, fast }, 1 / hz, i / hz)
        assert(p.x > prev && p.x - prev <= RUN_SPEED / hz + 1e-8)
        assert(!p.climb && !p.airborne && !p.launchIn && !p.jumps && !p.lift)
        if (p.support) {
          assert.equal(p.support, box)
          assert(Math.abs(standingHeight(p) - box.top) < 1e-6)
          assert.equal(stepHeight(p, 0.74, z), land(0.74, z))
          onTop = true
        }
      }
      assert(onTop && p.x >= 1.6 && !p.departed && !p.support)
      assert(prints.some(({ hard }) => hard))
      for (const { x, z, hard } of prints) assert.equal(hard, box.shape.height(x, z) > land(x, z))
    }
})

test('a curved height-only surface offers footing without climb holds', () => {
  const log = platform(0.24)
  log.kind = 'wood'
  log.shape = {
    height(x, z) {
      const radius = (x / 0.53) ** 2 + ((z - log.z) / 0.47) ** 2
      return radius >= 1 ? -Infinity : log.top - 0.09 * radius
    },
  }
  const { p } = walker(log)
  let peak = 0
  for (let i = 1; i <= 120; i++) {
    p.move({ forward: 1, side: 0 }, 1 / 60, i / 60)
    if (p.support === log) peak = Math.max(peak, standingHeight(p) - base)
    assert(!p.airborne && !p.climb)
  }
  assert(peak > 0.23 && !p.support && p.x > 1)
  const other = walker(log).p
  other.x = -0.9
  assert(other.jump(0) && !other.climb)
})

test('a slowing approach commits to one tread before contact and a turn releases it', () => {
  const box = platform(0.35)
  for (const turn of [false, true]) {
    const { p, prints } = walker(box)
    p.x = -2.39
    let frame = 0
    const tick = () => p.move({ forward: 1, side: 0 }, 1 / 60, ++frame / 60)
    while (!p.footAim && frame < 48) tick()
    const aim = p.footAim
    assert(aim && aim.rawX < -0.6 && aim.x > -0.6)
    if (turn) p.yaw += Math.PI / 2
    const step = p.step
    while (p.step === step && frame < 60) tick()
    assert(p.step > step)
    const contact = prints.at(-1)
    if (turn) assert(Math.abs(contact.z - aim.z) > 0.12)
    else assert.deepEqual(contact, { x: aim.x, z: aim.z, hard: true })
  }
})

test('toe and heel near a lip shift the plant towards the tread within half a shoe', () => {
  const box = platform(0.29)
  const { p } = walker(box)
  for (const x of [-0.66, 0.66]) {
    const offset = contactOffset(p, x, z, -1, 0)
    assert(Math.abs(offset) <= 0.126)
    assert(box.shape.height(x + offset, z) > base)
  }
  assert.equal(contactOffset(p, 1.5, z, -1, 0), 0)
})

test('overlapping shelves measure the next step from the current support', () => {
  const low = platform(0.25, 1.2, -0.5)
  const high = platform(0.53, 1.2, 0.5)
  const { p } = walker(high, low)
  const supports = new Set()
  for (let i = 1; i <= 120 && p.x < 0.65; i++) {
    p.move({ forward: 1, side: 0 }, 1 / 60, i / 60)
    assert(!p.airborne && !p.climb)
    if (p.support) supports.add(p.support)
  }
  assert.deepEqual([...supports], [low, high])
  assert(Math.abs(standingHeight(p) - high.top) < 1e-6)
})

test('a low canopy blocks a step that would press the head into a branch', () => {
  const roof = { x: -0.6, z, a: 0, rx: 0.2, rz: 0.2, bottom: base + 1.94, top: base + 2.1 }
  const { p } = walker(platform(0.32), roof)
  p.move({ forward: 1, side: 0 }, 1.5, 1.5)
  assert(p.x <= -0.6 && p.x > -0.68 && !p.support)
})

test('headroom remains solid when a branch begins partway across a level tread', () => {
  const roof = { x: -0.15, z, a: 0, rx: 0.1, rz: 0.4, bottom: base + 2.02, top: base + 2.3 }
  const { p } = walker(platform(0.35), roof)
  p.move({ forward: 1, side: 0 }, 2, 2)
  assert(p.support && p.x < -0.5)
  p.move({ forward: -1, side: 0 }, 0.8, 2.8)
  assert(!p.support && p.x < -1.5)
})

test('unreachable faces and steep scans block even at tiny substeps and permit retreat', () => {
  const cone = platform(1.8)
  cone.shape = rockShape(new ConeGeometry(0.6, 1.8, 32), 0, base + 0.9, z, 1, 0)
  for (const obstacle of [platform(7), cone]) {
    const { p } = walker(obstacle)
    for (let i = 1; i <= 300; i++) {
      p.move({ forward: 1, side: 0 }, 1 / 144, i / 144)
      assert(!p.support && !p.climb && !p.airborne)
    }
    assert(p.x <= -0.6 && p.x > -1)
    p.move({ forward: -1, side: 0 }, 0.7, 3)
    assert(p.x < -1.5 && !p.departed)
  }
})

test('a sustained forward push mounts the blocking tread, timber or wall without jump', () => {
  for (const hz of [30, 60, 144]) {
    for (const [height, kind] of [[STEP_HEIGHT + 0.05, 'step'], [1.3, 'mantle'], [3.2, 'wall']]) {
      const obstacle = platform(height)
      obstacle.kind = kind === 'mantle' ? 'wood' : 'rock'
      const { p } = walker(obstacle)
      let grip
      for (let i = 1; i <= hz * 10 && !p.support; i++) {
        const { x, y, z } = p
        p.move({ forward: grip ? 0 : hz === 30 ? 0.47 : 1, side: 0, fast: hz === 144 }, 1 / hz, i / hz)
        assert(Math.hypot(p.x - x, p.z - z) * hz < 6 && Math.abs(p.y - y) * hz < 7)
        assert(!p.airborne && !p.jumps && !p.launchIn)
        grip ??= p.climb
      }
      assert.equal(grip?.kind, kind)
      assert.equal(grip.rock, obstacle)
      assert(p.support === obstacle && !p.climb)
      assert(Math.abs(standingHeight(p) - obstacle.top) < 1e-5)
    }
  }
})

test('a brush, strafe or turn away never commits a climb, and backing out releases the grip', () => {
  const obstacle = platform(1.3)
  const { p } = walker(obstacle)
  p.x = -obstacle.rx - 0.255
  let elapsed = 0
  const tick = (forward, side, dt) => p.move({ forward, side }, dt, (elapsed += dt))
  tick(1, 0, 0.05)
  tick(0, 0, 0.3)
  assert(!p.climb)
  p.yaw = 0
  tick(0, 1, 0.6)
  assert(!p.climb)
  p.yaw = Math.PI / 2
  tick(-1, 0, 0.6)
  assert(!p.climb)
  p.yaw = -Math.PI / 2
  const x = p.x
  tick(1, 0, 0.3)
  assert.equal(p.climb?.kind, 'mantle')
  tick(-1, 0, 0.5)
  assert(!p.climb && !p.airborne && !p.support && p.x < x)
})

test('automatic and Jump climbs require holds and clearance for both the pull and the landing', () => {
  const tree = { x: -0.33, z, rx: 0.19, rz: 0.5, a: 0, top: base + 5 }
  const branch = { ...tree, x: -0.97, rx: 0.08, bottom: base + 1.9 }
  const smooth = platform(1.3)
  delete smooth.shape.face
  for (const colliders of [[platform(1.3), tree], [platform(1.3), branch], [smooth]]) {
    const { p } = walker(...colliders)
    p.move({ forward: 1, side: 0 }, 2, 2)
    assert(!p.climb && !p.support && p.x < -0.6)
    assert(p.jump(2))
    assert(!p.climb && !p.support && p.x < -0.6 && p.launchIn > 0)
  }
})

test('a shoe-width tip triggers a step across instead of a false plant or a permanent stop', () => {
  for (const hz of [30, 60, 144]) {
    const rock = platform(0.29, 0.09)
    const { p } = walker(rock)
    let route
    for (let i = 1; i <= 3 * hz && p.x < 1.35; i++) {
      p.move({ forward: 1, side: 0 }, 1 / hz, i / hz)
      route ??= p.climb
      assert(!p.support && !p.jumps && !p.airborne)
    }
    assert(route?.over && route.rock === rock && !route.plant)
    assert(p.x >= 1.35 && !p.climb && !p.departed)
  }
})
