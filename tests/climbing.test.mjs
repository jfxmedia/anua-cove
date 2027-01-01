import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { followCamera } from '../src/camera.js'
import { land, clamp, placements } from '../src/coast.js'
import { indexObstacles } from '../src/collisions.js'
import { Walker } from '../src/physics.js'
import { standingHeight } from '../src/rock-floor.js'
import { rockShape } from '../src/rock-shape.js'
import { traveler } from '../src/traveler.js'

const bytes = await readFile('public/assets/traveler.glb')
const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
const start = 10
const base = land(0, start)

function rock(rise, width = 2, z = start - 1.33) {
  const g = new T.BoxGeometry(width, rise, 2)
  return {
    x: 0,
    z,
    rx: width / 2,
    rz: 1,
    a: 0,
    top: base + rise,
    kind: 'rock',
    shape: rockShape(g, 0, base + rise / 2, z, 1, 0),
  }
}

function setup(hz, ...rocks) {
  indexObstacles(rocks)
  const steps = []
  const p = new Walker(
    rocks,
    () => {},
    (...a) => steps.push(a),
    () => -10,
  )
  Object.assign(p, { x: 0, z: start, heading: 0, yaw: 0, pitch: 0, y: base + 1.62, third: true })
  const u = { soles: { value: new T.Vector4() }, focus: { value: new T.Vector4() } }
  const rig = traveler(
    new T.Scene(),
    { material: () => new T.MeshBasicMaterial() },
    { traveler: model },
    u,
  )
  const point = (name) =>
    new T.Vector3().setFromMatrixPosition(rig.actor.getObjectByName(name).matrixWorld)
  const camera = new T.PerspectiveCamera(64, 16 / 9, 0.035, 425)
  const follow = followCamera(camera, u)
  let t = 0
  function tick(forward = 0, fast = false) {
    t += 1 / hz
    p.move({ forward, side: 0, fast }, 1 / hz, t)
    rig.update(p, t, p.third)
    follow.update(p, t)
  }
  function until(done, forward = 0) {
    const limit = t + 10
    while (!done() && t < limit) tick(forward)
    assert(done(), 'movement timed out')
  }
  return { p, steps, point, tick, until, camera, u, actor: rig.actor }
}

test('jump at a rock selects a step, mantle or sustained climb and finishes with both feet planted', () => {
  for (const [height, kind] of [
    [0.4, 'step'],
    [1.4, 'mantle'],
    [3.2, 'wall'],
  ]) {
    const ledge = rock(height)
    for (const hz of [30, 60, 144]) {
      const { p, point, tick, u, steps } = setup(hz, ledge)
      assert(p.jump(0))
      const r = p.climb
      assert.equal(r?.kind, kind)
      assert(!p.jump(0.01))
      p.drop()
      assert(!p.pebble)
      let frames = 0,
        held = 0,
        palms
      while (p.climb && frames < 10 * hz) {
        tick()
        frames++
        assert(!p.airborne)
        assert(Number.isFinite(point('Head').y))
        if (kind !== 'step' && r.time >= r.press - 0.12 && r.time < r.press + 0.06) {
          // Orbit while pressing the lip and measure the skinned wrists.
          p.yaw += 0.5 / hz
          const hands = [point('HandL'), point('HandR')]
          palms ??= hands
          for (const [i, hand] of hands.entries()) {
            assert(hand.distanceTo(palms[i]) < 0.005)
            assert(Math.abs(hand.y - ledge.top) < 0.09)
          }
          held++
        }
      }
      if (kind !== 'step') assert(held / hz > 0.12)
      assert(!p.climb && p.support === ledge)
      assert.equal(p.jumps, 0)
      assert.equal(steps.length, 0)
      assert(Math.abs(frames / hz - r.duration) <= 1 / hz)
      assert(Math.abs(standingHeight(p) - ledge.top) < 1e-5)
      for (const name of ['FootL', 'FootR']) {
        const ankle = point(name)
        assert(Math.abs(ankle.y - ledge.shape.height(ankle.x, ankle.z) - 0.073) < 0.012)
      }
      assert(
        u.soles.value.toArray().every((v) => v === 100),
        'rock contacts should not dent the sand',
      )
    }
  }
})

test('a loaded knee drives forward while the opposite leg unfolds, including a reversed wall climb', () => {
  // Measure the posed leg chains, not the planned shoe targets. The
  // previous solver exceeded a metre of separation with both heels close.
  for (const hz of [30, 60, 144]) {
    for (const height of [0.46, 0.8, 1.46, 2.64, 3.2]) {
      const { p, tick, point } = setup(hz, rock(height))
      p.jump(0)
      const r = p.climb
      assert(r)
      const reverse = height === 3.2
      let contacts = 0,
        peakForward = 0
      const loaded = new Set()
      while (p.climb && contacts < 14 * hz) {
        tick(reverse && r.time > r.press - 0.35 ? -1 : 0)
        const gap = point('KneeR').x - point('KneeL').x
        assert(gap > 0.08 && gap < 0.61, 'lateral knee spacing ' + gap)
        for (const id of ['L', 'R']) {
          const hip = point('Thigh' + id),
            knee = point('Knee' + id),
            ankle = point('Foot' + id)
          assert(Math.abs(knee.x - hip.x) < 0.222, 'knee swings wide')
          const drive = (ankle.z + hip.z) * 0.5 - knee.z
          peakForward = Math.max(peakForward, drive)
          assert(drive > -0.04, 'knee folded backwards')
          if (r.kind === 'wall' && r.time > 0.69 && r.time < r.press - 0.42 && drive > 0.24) {
            const other = id === 'L' ? 'R' : 'L'
            if (point('Thigh' + other).distanceTo(point('Foot' + other)) > 0.705) loaded.add(id)
          }
        }
        contacts++
      }
      assert(!p.climb && peakForward > 0.24)
      if (r.kind === 'wall')
        assert.equal(loaded.size, 2, 'both sides drive against a longer support leg')
      assert.equal(!!p.support, !reverse)
    }
  }
})

test('a turn away, narrow spire or tree blocking the lip leaves the normal jump available', () => {
  const tree = { kind: 'palm', x: 0, z: 9.32, a: 0, rx: 0.38, rz: 0.38, top: base + 4 }
  for (const [yaw, ...rocks] of [
    [Math.PI, rock(1.4)],
    [0, rock(1.4, 0.25)],
    [0, rock(1.4), tree],
  ]) {
    const { p } = setup(60, ...rocks)
    p.yaw = yaw
    assert(p.jump(0))
    assert(!p.climb && p.launchIn > 0 && p.jumps === 1)
  }
})

test('backing down the wall retraces the climb with independently planted hands', () => {
  const { p, point, tick, until } = setup(60, rock(3.2))
  assert(p.jump(0))
  const r = p.climb
  const anchors = [point('HandL'), point('HandR')]
  const transfers = [0, 0]
  for (let i = 0; i < 600 && r.time < r.press - 0.58; i++) {
    tick()
    for (const [i, hand] of [point('HandL'), point('HandR')].entries()) {
      if (r.time > 0.65 && hand.distanceTo(anchors[i]) < 0.002) transfers[i]++
      anchors[i] = hand
    }
  }
  assert(transfers.every((locked) => locked > 60))
  tick(-1)
  assert(r.reverse)
  until(() => !p.climb)
  assert(!p.airborne && !p.support)
  assert(Math.hypot(p.x, p.z - start) < 0.001)
  assert(Math.abs(p.y - base - 1.62) < 0.01)
})

test('the second wall allows a deliberate mantle or an automatic one from the current support', () => {
  const lower = rock(1.4),
    upper = rock(2.6, 2, 6.88)
  for (const manual of [false, true]) {
    const { p, until, steps } = setup(60, lower, upper)
    assert(p.jump(0))
    until(() => !p.climb)
    until(() => p.blockedRock === upper, 1)
    assert(p.support === lower && p.z >= upper.shape.bounds.max.z)
    assert(steps.length > 0 && steps.every((event) => event.at(-1) === true))
    if (manual) assert(p.jump(3))
    else until(() => p.climb, 1)
    assert.equal(p.climb?.kind, 'mantle')
    assert(Math.abs(p.climb.rise - 1.2) < 1e-5)
    until(() => !p.climb)
    assert(p.support === upper && Math.abs(standingHeight(p) - upper.top) < 1e-5)
  }
})

test('walking and leaping off a high edge preserve world height, gravity and camera continuity', () => {
  for (const hz of [30, 60, 144])
    for (const leap of [false, true]) {
      const ledge = rock(3.2)
      const { p, until, tick, u, camera } = setup(hz, ledge)
      assert(p.jump(0))
      until(() => !p.climb)
      if (leap) {
        until(() => p.z < 8.7, 1)
        assert(p.jump(6) && p.launchIn > 0)
      }
      let peak = 0,
        fall = 0
      for (let i = 0; i < 2 * hz; i++) {
        const eye = p.y,
          pivot = u.focus.value.y
        const before = standingHeight(p) + p.lift,
          boom = camera.position.clone()
        tick(1)
        const now = standingHeight(p) + p.lift
        peak = Math.max(peak, now - ledge.top)
        if (p.airborne && p.vy < 0) fall++
        assert(Math.abs(now - before) * hz < 10)
        assert(Math.abs(p.y - eye) * hz < 10, 'eye jumped as support changed')
        assert(Math.abs(u.focus.value.y - pivot) * hz < 10, 'camera pivot jumped at the lip')
        // The fastest pull-in clears a three-metre lip in a fraction of a second.
        const cameraSpeed = boom.distanceTo(camera.position) * hz
        assert(cameraSpeed < 24, 'boom retracted at ' + cameraSpeed + ' m/s at ' + hz + ' Hz')
      }
      assert(peak > (leap ? 0.47 : -0.01) && peak < (leap ? 0.58 : 0.01))
      assert(fall / hz > 0.65 && p.landingSpeed > 7)
      assert(!p.support && !p.airborne && !p.lift && !p.departed)
      assert.equal(standingHeight(p), land(p.x, p.z))
    }
})

test('descending across overlapping stone shelves transfers support without an ejection', () => {
  const inFront = rock(1.4)
  const far = rock(1.16, 2, 6.97)
  const { p, tick, until } = setup(60, inFront, far)
  assert(p.jump(0))
  until(() => !p.climb)
  assert.equal(p.support, inFront)
  let transfers = 0
  for (let k = 0; k < 150; k++) {
    const last = p.z
    tick(1)
    assert(Math.abs(last - p.z) < 0.06)
    if (p.support === far) transfers++
  }
  assert(transfers > 20)
  assert(!p.support && !p.departed && !p.airborne)
})

test('the next shelf of the same scan can carry a second climb', () => {
  const lower = rock(1.4)
  const upper = rock(2.6, 2, 6.88)
  const stairs = {
    ...lower, top: upper.top, z: (lower.z + upper.z) / 2, rz: 1.9,
    shape: {
      height: (x, z) => Math.max(lower.shape.height(x, z), upper.shape.height(x, z)),
      face: (...args) => Math.min(lower.shape.face(...args), upper.shape.face(...args)),
    },
  }
  for (const manual of [false, true]) {
    const { p, until } = setup(60, stairs)
    if (manual) assert(p.jump(0) && p.climb)
    else until(() => p.climb, 1)
    until(() => !p.climb)
    assert(Math.abs(standingHeight(p) - lower.top) < 1e-5)
    until(() => p.blockedRock === stairs, 1)
    if (manual) assert(p.jump(3) && p.climb)
    else until(() => p.climb, 1)
    assert.equal(p.climb.from, stairs)
    until(() => !p.climb)
    assert(Math.abs(standingHeight(p) - upper.top) < 1e-5)
  }
})

test('the traveler carries the last walking pose into both automatic and Jump mantles', () => {
  for (const hz of [30, 60, 144]) {
    for (const manual of [false, true]) {
      const { p, tick, point } = setup(hz, rock(1.3))
      p.z += 1.7
      const joints = ['HandL', 'HandR', 'FootL', 'FootR', 'Hips']
      for (let i = 0; !p.climb && i < 2 * hz; i++) {
        const before = joints.map(point)
        if (manual && p.z <= start + 0.1) assert(p.jump(i / hz))
        tick(1)
        if (p.climb) {
          for (const [j, name] of joints.entries()) {
            const movement = point(name).distanceTo(before[j])
            assert(movement * hz < 7, name + ' jumped ' + movement + ' m at ' + hz + ' Hz')
          }
        }
      }
      assert.equal(p.climb?.kind, 'mantle')
    }
  }
})

test('a glancing mantle keeps both shoes on their rock targets while the body turns', () => {
  for (const hz of [30, 60, 144]) {
    for (const yaw of [-0.9, 0.9]) {
      const { p, tick, point } = setup(hz, rock(0.95))
      p.yaw = p.heading = yaw
      tick()
      assert(p.jump(1 / hz))
      const r = p.climb
      assert.equal(r?.kind, 'mantle')
      let braced = false
      for (let frame = 0; frame < 0.16 * hz && p.climb === r; frame++) {
        tick()
        if (r.time < r.walkBlend || Math.abs(p.heading - r.aim) < 0.06) continue
        braced = true
        for (const [i, name] of ['FootL', 'FootR'].entries()) {
          const [d, y, side] = r.points[i + 3]
          const target = new T.Vector3(r.x + r.dx * d - r.dz * side, r.base + y, r.z + r.dz * d + r.dx * side)
          assert(point(name).distanceTo(target) < 0.002, name + ' drifted during the brace at ' + hz + ' Hz')
        }
      }
      assert(braced, 'missed the oblique brace at ' + hz + ' Hz')
      assert(r.time >= 0.16, 'the climb did not reach the end of the brace')
    }
  }
})

test('crossing a deep sloping rim spreads the final transfer across the knee plant and rise', () => {
  const ledge = rock(1.3)
  const height = ledge.shape.height
  // The first half metre pitches across the shoes. The lip offers
  // handholds but the traveler needs to stand farther back.
  ledge.shape.height = (x, z) => height(x, z) + x * clamp((z - 9) * 4)
  for (const hz of [30, 60, 144]) {
    const { p, tick, until } = setup(hz, ledge)
    until(() => p.climb, 1)
    assert(p.climb.end - p.climb.lip > 0.5)
    for (let i = 0; p.climb && i < 4 * hz; i++) {
      const { x, z } = p
      tick()
      assert(Math.hypot(x - p.x, z - p.z) * hz < 3)
    }
    assert.equal(p.support, ledge)
  }
})

test('approach and rise set scramble time; the lead foot takes weight before the last palm lets go', () => {
  for (const hz of [30, 60, 144]) {
    for (const [height, limit] of [[0.8, 1.3], [1.4, 1.6], [3.2, 4]]) {
      const ledge = rock(height)
      let previous = limit
      for (const approach of ['jump', 'walk', 'run']) {
        const { p, tick, point } = setup(hz, ledge)
        const forward = approach === 'jump' ? 0 : 1
        const fast = approach === 'run'
        if (forward) {
          p.z += 1.7
          for (let n = 0; n < 2 * hz && !p.climb; n++) tick(forward, fast)
        } else assert(p.jump(0))
        const r = p.climb
        assert(r && r.kind !== 'vault')
        const id = r.side > 0 ? 'R' : 'L'
        let frames = 0, transfer = false
        while (p.climb && frames < hz * 6) {
          tick(forward, fast)
          frames++
          // Measure the skinned joints, not their planned targets.
          const wrist = point('Hand' + id), ankle = point('Foot' + id)
          if (start - wrist.z > 0.45 && start - ankle.z > 0.43 &&
              Math.abs(wrist.y - ledge.top - 0.067) < 0.015 &&
              Math.abs(ankle.y - ledge.top - 0.073) < 0.012) transfer = true
        }
        assert(transfer, 'unsupported handoff: ' + [hz, height, approach])
        assert.equal(p.support, ledge)
        assert(frames / hz < previous, 'slow climb: ' + [hz, height, approach, frames])
        previous = frames / hz
        if (forward) assert(-p.vz > 0.65 && p.stride > 0.3)
        else assert(Math.hypot(p.vx, p.vz) === 0)
      }
    }
  }
})

test('releasing movement or orbiting away cancels the forward handoff', () => {
  for (const orbit of [false, true]) {
    const ledge = rock(1.4)
    const { p, until } = setup(60, ledge)
    until(() => p.climb, 1)
    const r = p.climb
    until(() => r.time > r.duration - 0.06, 1)
    if (orbit) p.yaw += Math.PI
    until(() => !p.climb, orbit ? 1 : 0)
    assert.equal(p.support, ledge)
    assert(p.vz >= 0, 'continued over the edge')
    if (!orbit) assert.equal(p.stride, 0)
  }
})

async function graniteApproach(hz, yaw, rockX, distance = 1.6) {
  const [, x, z, size, a, burial, ys = 1] = placements().rocks.find(
    ([id, x, z]) => id === 'granite' && x === rockX && z > 6 && z < 19,
  )
  const file = await readFile('public/assets/granite.glb')
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '')
  const g = scene.children[0].geometry
  g.computeBoundingBox()
  const center = g.boundingBox.getCenter(new T.Vector3())
  const box = g.boundingBox.getSize(new T.Vector3())
  const scale = 1 / Math.max(box.x, box.z)
  g.translate(-center.x, -g.boundingBox.min.y, -center.z).scale(scale, scale, scale)
  const shape = rockShape(g, x, land(x, z) - burial * size, z, size, a, ys)
  const rx = box.x * scale * size * 0.483, rz = box.z * scale * size * 0.483
  const { p, point, tick, until, actor } = setup(hz, { x, z, a, rx, rz, shape, top: shape.bounds.max.y, kind: 'rock' })
  const approach = Math.max(rx, rz) + distance
  p.x = x + Math.sin(yaw) * approach
  p.z = z + Math.cos(yaw) * approach
  p.y = land(p.x, p.z) + 1.62
  p.heading = p.yaw = yaw
  return { p, point, tick, until, shape, actor }
}

async function easternGranite(hz, yaw) {
  const approach = await graniteApproach(hz, yaw, 14.1)
  approach.until(() => approach.p.climb, 1)
  const r = approach.p.climb
  assert.equal(r.kind, 'mantle')
  return { ...approach, r }
}

test('a missing granite foothold gives the lead knee time to fold and withdraw', async () => {
  for (const hz of [30, 60, 144]) {
    for (const retreat of [false, true]) {
      const { p, point, tick, until, r, shape } = await easternGranite(hz, Math.PI)
      const side = r.side > 0 ? 'R' : 'L'
      until(() => r.time >= 0.21, 1)
      assert(Math.abs(point('Foot' + side).y - r.base - 0.073) < 0.002)
      until(() => r.time > r.press - 0.19, 1)
      const palms = ['HandL', 'HandR'].map(point)
      let knee = point('Knee' + side)
      for (let i = 0; i < hz && r.time > r.press - 0.19 && r.time < r.press + 0.14; i++) {
        tick(retreat && (r.reverse || r.time >= r.press - 0.05) ? -1 : 1)
        const next = point('Knee' + side)
        assert(knee.distanceTo(next) * hz < 5, 'knee snapped through the press at ' + hz)
        knee = next
        if (r.time < r.press + 0.06) {
          assert(point('HandL').distanceTo(palms[0]) < 0.005)
          assert(point('HandR').distanceTo(palms[1]) < 0.005)
        }
      }
      until(() => !p.climb, retreat ? -1 : 1)
      assert(!p.airborne && (retreat ? r.time === 0 && !p.support : p.support?.shape === shape))
    }
  }
})

test('both knees fold on their own axes as the traveler clears the granite rim', async () => {
  for (const hz of [30, 60, 144]) {
    // Opposite lead legs on the same scan, with and without the visible rig.
    for (const yaw of [Math.PI / 6, Math.PI / 2]) {
      const { p, point, tick, until, actor } = await graniteApproach(hz, yaw, 14.1)
      p.third = hz !== 60
      until(() => p.climb, 1)
      const r = p.climb
      assert.equal(r.kind, 'mantle')
      const legs = ['L', 'R'].map((id) => {
        const knee = actor.getObjectByName('Knee' + id)
        const foot = actor.getObjectByName('Foot' + id)
        const axis = new T.Vector3().crossVectors(knee.position, foot.position).normalize()
        return { knee, foot, axis, folds: 0 }
      })
      const prior = new Map()
      for (let frame = 0; frame < hz * 3; frame++) {
        if (frame) tick(1)
        // The final supported stance settles before the first free stride.
        const settling = p.climb && r.duration - r.time < 0.14
        for (const [i, leg] of legs.entries()) {
          const { knee, foot, axis } = leg
          for (const joint of [knee.parent, knee, foot]) {
            const last = prior.get(joint)
            if (last) {
              const rate = last.angleTo(joint.quaternion) * hz
              assert(rate < (settling ? 16 : 30), joint.name + ' snapped at ' + hz)
            }
            prior.set(joint, joint.quaternion.clone())
          }
          if (r.time < 0.3 || r.duration - r.time < 0.14) continue
          const shin = foot.position.clone().applyQuaternion(knee.quaternion)
          if (knee.position.dot(shin) >= 0) continue
          // Over 90° of flexion, isolated shortest rotations used to
          // swing the hinge axis by up to 51° under the skinned cuff.
          assert(axis.angleTo(axis.clone().applyQuaternion(knee.quaternion)) < 0.24, 'knee twisted sideways')
          const [d, y, x] = r.points[3 + i]
          const target = new T.Vector3(r.x + r.dx * d - r.dz * x, r.base + y, r.z + r.dz * d + r.dx * x)
          assert(point(foot.name).distanceTo(target) < 0.001, 'tuck moved the ankle off its target')
          leg.folds++
        }
        if (!p.climb) break
      }
      assert(legs.every((leg) => leg.folds > 0.15 * hz))
      assert(!p.climb && p.support === r.rock)
    }
  }
})

test('the eastern granite corner offers a nearer grip to the hand over its recess', async () => {
  const { point, tick, until, r } = await easternGranite(60, Math.PI)
  until(() => r.time >= r.press - 0.1, 1)
  for (let frame = 0; frame < 12 && r.time < r.press + 0.06; frame++) {
    for (const [i, hand] of ['HandL', 'HandR'].entries()) {
      const [d, y, side] = r.points[i + 1]
      const target = new T.Vector3(r.x + r.dx * d - r.dz * side, r.base + y, r.z + r.dz * d + r.dx * side)
      assert(point(hand).distanceTo(target) < 0.005, hand + ' slipped off the lip')
    }
    tick(1)
  }
  assert(r.time >= r.press + 0.06)
})

test('the trailing knee clears the high granite rim while one palm takes the load', async () => {
  for (const hz of [30, 60, 144]) {
    const { p, point, tick, until, r, shape } = await easternGranite(hz, Math.PI / 2)
    const lead = r.side < 0 ? 'L' : 'R'
    const trail = r.side < 0 ? 'R' : 'L'
    const clearance = (q) => q.y - shape.height(q.x, q.z)
    until(() => r.poseTime - r.press >= 0.615, 1)
    let overlap = false
    const palm = point('Hand' + lead)
    assert(Math.abs(clearance(palm) - 0.067) < 0.005)
    for (let i = 0; p.climb && i < hz && r.poseTime - r.press < 1.05; i++) {
      for (const joint of ['Knee', 'Foot', 'Toe']) {
        assert(clearance(point(joint + trail)) >= 0, joint + ' sank through the high rim at ' + hz)
      }
      if (r.poseTime - r.press < 0.743) {
        assert(point('Hand' + lead).distanceTo(palm) < 0.005, 'support wrist slipped')
        if (Math.abs(clearance(point('Foot' + lead)) - 0.073) < 0.012) overlap = true
      }
      tick(1)
    }
    assert(overlap, 'palm released before the lead foot planted')
    until(() => !p.climb, 1)
    assert.equal(p.support?.shape, shape)
  }
})

test('the last walking and downhill running plants brake before the granite face', async () => {
  for (const [x, fast, kind] of [[14.1, false, 'mantle'], [-4.96, true, 'step']]) {
    for (const hz of [30, 60, 144]) {
      const { p, tick, point, shape } = await graniteApproach(hz, Math.PI / 6, x)
      let previous
      for (let i = 0; i < hz * 3; i++) {
        tick(1, fast)
        for (const name of ['FootL', 'FootR', 'ToeL', 'ToeR']) {
          const q = point(name)
          assert(q.y >= shape.height(q.x, q.z), name + ' crossed the face at ' + hz)
        }
        const hip = point('Hips').y
        if (previous !== undefined)
          assert(Math.abs(hip - previous) * hz < 3.5, 'losing a tread snapped the pelvis')
        previous = hip
        if (p.climb?.time > 0.1) break
      }
      assert.equal(p.climb?.kind, kind)
      assert(p.climb.time > 0.1)
    }
  }
})

test('the free knee swings around a corner and folds before a broad granite bulge', async () => {
  for (const [x, yaw] of [[14.1, 5 * Math.PI / 3], [-4.96, 3 * Math.PI / 4]]) {
    const s = Math.sin(yaw), c = Math.cos(yaw)
    for (const hz of [30, 60, 144]) {
      const { p, tick, point, shape } = await graniteApproach(hz, yaw, x)
      let closest = Infinity
      for (let i = 0; !p.climb && i < hz * 3; i++) {
        tick(1)
        const q = point('KneeL')
        // Ray from behind the knee, at its current height. A cast from
        // inside the scan would hit the far side and mask penetration.
        const d = shape.face(q.x + s * 0.7, q.z + c * 0.7, -s, -c, q.y)
        closest = Math.min(closest, d - 0.7)
      }
      assert.equal(p.climb?.kind, 'mantle')
      assert(closest > 0.095 && closest < 0.3, 'left knee clearance ' + closest + ' at ' + hz)
    }
  }
})

test('a long running swing approaching granite does not kick up a phantom step', async () => {
  for (const hz of [30, 60, 144]) {
    const { p, tick, point } = await graniteApproach(hz, (1.35 * Math.PI) / 6, 14.1, 1.31)
    let previous
    for (let i = 0; i < hz * 3 && !p.climb; i++) {
      tick(1, true)
      const heights = ['FootL', 'FootR', 'ToeL', 'ToeR'].map((name) => point(name).y)
      if (previous) {
        for (const [j, y] of heights.entries())
          assert(Math.abs(y - previous[j]) * hz < 6, 'vertical foot snap at ' + hz)
      }
      previous = heights
    }
    assert.equal(p.climb?.kind, 'mantle')
  }
})

test('stepping onto a flared boulder braces the low shoe before the knee drives', async () => {
  for (const hz of [30, 60, 144]) {
    for (const angle of [1.35, 2.35]) {
      const yaw = (angle * Math.PI) / 6
      const { p, point, tick, until, shape } = await graniteApproach(hz, yaw, -4.96, 1.31)
      until(() => p.climb, 1)
      const r = p.climb
      assert.equal(r.kind, 'step')
      let plant
      for (let i = 0; i < hz && r.time < 0.21; i++) {
        for (const name of ['KneeL', 'KneeR', 'FootL', 'FootR', 'ToeL', 'ToeR']) {
          const q = point(name)
          const d = shape.face(q.x - r.dx * 0.7, q.z - r.dz * 0.7, r.dx, r.dz, q.y)
          assert(d > 0.71, name + ' crossed the flared face at ' + hz)
        }
        if (r.time > 0.115) {
          const q = point('FootR')
          plant ??= q
          assert(q.distanceTo(plant) < 0.01, 'the pushing ankle slid before the weight transfer')
        }
        tick(1)
      }
      assert(plant && r.time >= 0.21)
    }
  }
})

test('the lead shoe takes weight on a steep granite tread without sinking or hovering', async () => {
  for (const [x, angle] of [[-4.96, 7], [-2.5, 2], [14.1, 22]]) {
    for (const hz of [30, 60, 144]) {
      const { p, point, tick, until, shape } = await graniteApproach(hz, (angle * Math.PI) / 12, x)
      until(() => p.climb, 1)
      const r = p.climb
      assert.equal(r.kind, 'mantle')
      until(() => r.poseTime - r.press > 0.72, 1)
      const side = r.side < 0 ? 'L' : 'R'
      const ankle = point('Foot' + side)
      let samples = 0
      while (p.climb && r.time < r.duration - 0.14 && samples < hz) {
        const toe = point('Toe' + side)
        const clearance = toe.y - shape.height(toe.x, toe.z)
        // The toe joint sits about 34 mm above the sole on level ground.
        assert(clearance > 0.02 && clearance < 0.05, 'toe height ' + clearance)
        assert(point('Foot' + side).distanceTo(ankle) < 0.005, 'support ankle slipped')
        samples++
        tick(1)
      }
      assert(samples > hz * 0.2)
    }
  }
})

test('a loaded knee turns away from a projecting shoulder on the eastern granite', async () => {
  for (const [angle, distance, kind] of [[19, 1.6, 'mantle'], [12.7, 1.31, 'wall']]) {
    const yaw = (angle * Math.PI) / 12
    for (const hz of [30, 60, 144]) {
      const { p, tick, point, until, shape } = await graniteApproach(hz, yaw, 14.1, distance)
      until(() => p.climb, 1)
      const r = p.climb
      assert.equal(r.kind, kind)
      const knee = r.side > 0 ? 'KneeL' : 'KneeR'
      until(() => r.time > 0.08, 1)
      let samples = 0
      while (p.climb && r.poseTime < r.press + 0.2 && samples < hz * 2) {
        const q = point(knee)
        const gap = shape.face(q.x - r.dx * 0.75, q.z - r.dz * 0.75, r.dx, r.dz, q.y) - 0.75
        assert(gap > 0.015, 'knee struck the projecting face at ' + hz)
        assert(point('KneeL').distanceTo(point('KneeR')) > 0.16, 'the knees crowded together')
        tick(1)
        samples++
      }
      assert(r.poseTime >= r.press + 0.2 && samples > hz * 0.24)
    }
  }
})

test('the swinging knee clears a changing granite contour without a one-frame kick', async () => {
  for (const hz of [30, 60, 144]) {
    const { p, tick, point, until } = await graniteApproach(hz, (22 * Math.PI) / 12, 14.1)
    until(() => p.climb, 1)
    const r = p.climb
    assert.equal(r.kind, 'mantle')
    const lead = r.side > 0 ? 'KneeR' : 'KneeL'
    until(() => r.poseTime - r.press >= 0.04, 1)
    let prior = point(lead), velocity
    let samples = 0
    while (p.climb && r.poseTime - r.press < 0.31 && samples < hz) {
      tick(1)
      const knee = point(lead)
      const v = knee.clone().sub(prior).multiplyScalar(hz)
      if (velocity && r.poseTime - r.press < 0.31)
        assert(v.distanceTo(velocity) < 3.2, 'sudden lead knee reversal at ' + hz)
      velocity = v
      prior = knee
      samples++
    }
    assert(samples >= 4 && r.poseTime - r.press >= 0.31)
  }
})

test('rock exits keep the ball of the lead foot above a sloped tread until the gait takes over', async () => {
  for (const [x, angle] of [[-4.96, 7], [14.1, 22]]) {
    for (const hz of [30, 60, 144]) {
      const { p, tick, point, until, shape } = await graniteApproach(hz, (angle * Math.PI) / 12, x)
      until(() => p.climb, 1)
      const r = p.climb
      assert.equal(r.kind, 'mantle')
      const lead = r.side > 0 ? 'ToeR' : 'ToeL'
      until(() => r.time >= r.duration - 0.14)
      let prior = point(lead)
      let frames = 0
      while (p.climb && frames++ < hz) {
        tick()
        const q = point(lead)
        assert(q.y - shape.height(q.x, q.z) > 0.015, 'lead toe sank before handoff at ' + hz)
        assert(q.distanceTo(prior) * hz < 1.8, 'planted toe slid at ' + hz)
        prior = q
      }
      assert(!p.climb && p.support === r.rock)
    }
  }
})

test('the first running stride after a step loads a single tread even at high refresh', async () => {
  const hz = 144
  const { p, tick, point } = await graniteApproach(hz, (10 * Math.PI) / 6, -2.5)
  for (let i = 0; !p.climb && i < hz * 2; i++) tick(1, true)
  const r = p.climb
  assert.equal(r.kind, 'step')
  assert(r.runout)
  let prior = point('KneeR')
  const trail = r.side > 0 ? 'ToeL' : 'ToeR'
  let toe = point(trail)
  for (let i = 0; p.climb && i < hz; i++) {
    tick(1, true)
    const q = point('KneeR')
    const next = point(trail)
    if (r.time > r.duration * 0.4)
      assert(next.distanceTo(toe) * hz < 7, 'trailing shoe whipped across the ledge')
    toe = next
    if (r.time >= r.duration - 0.065)
      assert(q.distanceTo(prior) * hz < 4, 'support knee flicked across the rim')
    prior = q
  }
  assert(!p.climb && p.support === r.rock)
})

test('a long stride lands at the foot of the wall without cutting through the sand', () => {
  for (const hz of [30, 60, 144]) {
    for (const fast of [false, true]) {
      const { p, tick, point } = setup(hz, rock(0.95))
      p.z += fast ? 1.7 : 1.55
      let previous
      for (let i = 0; i < hz * 2; i++) {
        tick(1, fast)
        const feet = ['FootL', 'FootR', 'ToeL', 'ToeR'].map(point)
        if (p.climb) {
          for (const [j, q] of feet.entries()) {
            assert(q.y > land(q.x, q.z), 'shoe under the approach at ' + hz)
            assert(q.distanceTo(previous[j]) * hz < 9, 'foot snapped onto the brace at ' + hz)
          }
          if (p.climb.time > 0.2) break
        }
        previous = feet
      }
      assert.equal(p.climb?.kind, 'mantle')
      assert(p.climb.time > 0.2)
    }
  }
})

test('the last stride stays behind the overhanging edge as the hips load', async () => {
  for (const hz of [30, 60, 144]) {
    for (const fast of [false, true]) {
      const yaw = (13 * Math.PI) / 8
      const { p, tick, point, shape } = await graniteApproach(hz, yaw, 14.1, 1.31)
      const s = Math.sin(yaw), c = Math.cos(yaw)
      let prior
      for (let i = 0; i < hz * 3; i++) {
        tick(1, fast)
        const foot = point('FootR')
        if (prior && (p.autoGrip || p.climb)) {
          assert(foot.distanceTo(prior) * hz < 8, 'heel jumped through the projecting stone')
          const q = point('KneeR')
          const gap = shape.face(q.x + 0.7 * s, q.z + 0.7 * c, -s, -c, q.y) - 0.7
          assert(gap > 0.035, 'outside knee hit the overhang at ' + hz)
        }
        prior = foot
        if (p.climb?.time > 0.32) break
      }
      assert.equal(p.climb?.kind, 'mantle')
      assert(p.climb.time > 0.32)
    }
  }
})

test('releasing forward just before a grip puts the raised shoe down without snapping', async () => {
  for (const hz of [30, 60, 144]) {
    for (const [x, angle, fast] of [[-4.96, 5, false], [-2.5, 19, true], [-2.5, 20, true]]) {
      const { p, point, tick } = await graniteApproach(hz, (angle * Math.PI) / 12, x)
      const joints = ['KneeL', 'KneeR', 'FootL', 'FootR', 'ToeL', 'ToeR']
      let previous, release
      for (let i = 0; i < 3 * hz; i++) {
        if (p.autoGrip?.hold > 0.044) release ??= i
        tick(release === undefined ? 1 : 0, fast)
        const row = joints.map(point)
        if (previous && release !== undefined) {
          for (const [j, q] of row.entries())
            assert(q.distanceTo(previous[j]) * hz < 10, joints[j] + ' snapped on release at ' + hz)
        }
        previous = row
        if (i - release > 0.38 * hz) break
      }
      assert(release !== undefined && !p.climb && !p.airborne)
    }
  }
})

test('quickly retreating from a blocked granite step does not snap a shoe across the lip', async () => {
  for (const hz of [30, 60, 144]) {
    for (const [x, angle, fast, distance] of [
      [-4.96, 2, true, 1.6],
      [-4.96, 4, true, 1.6],
      [-2.5, 22, false, 1.6],
      [-2.5, 0, false, 1.31],
      [-2.5, 1, false, 1.6],
    ]) {
      const yaw = (angle * Math.PI) / 12
      const { p, point, tick } = await graniteApproach(hz, yaw, x, distance)
      const joints = ['KneeL', 'KneeR', 'FootL', 'FootR', 'ToeL', 'ToeR']
      let previous, release
      for (let i = 0; i < 4 * hz; i++) {
        if (p.autoGrip?.hold > 0.044) release ??= i
        tick(release === undefined ? 1 : -1, fast)
        const row = joints.map(point)
        if (previous && release !== undefined) {
          for (const [j, q] of row.entries()) {
            assert(q.distanceTo(previous[j]) * hz < (hz === 144 ? 15 : 11), joints[j] + ' snapped on reversal at ' + hz)
          }
        }
        previous = row
        if (i - release > 1.2 * hz) break
      }
      assert(release !== undefined && !p.climb && !p.airborne)
      assert(Math.cos(p.heading - yaw) < -0.9)
    }
  }
})

test('loaded rock mantles place the palm, not its little-finger edge, on the scanned tread', async () => {
  for (const hz of [30, 60, 144]) {
    for (const fast of [false, true]) {
      const { p, point, tick } = await graniteApproach(hz, Math.PI / 6, 14.1, 1.6)
      for (let i = 0; i < hz * 3 && !p.climb; i++) tick(1, fast)
      const r = p.climb
      assert.equal(r?.kind, 'mantle')
      let held = 0, aligned = 0, prev, palms
      for (let frame = 0; p.climb === r && frame < hz * 3; frame++) {
        tick(1, fast)
        const hands = ['L', 'R'].map(side => point('Hand' + side))
        const contacts = r.points.slice(1, 3).map(v => v.slice(0, 5))
        if (r.time > 0.18 && r.duration - r.time > 0.114) {
          for (const [i, side] of ['L', 'R'].entries()) {
            const [d, , x, pitch, weight] = contacts[i]
            if (weight < 0.995 || pitch > 0.66 || !prev ||
              !contacts[i].every((v, j) => Math.abs(v - prev[i][j]) < 1e-7)) continue
            const nx = (r.height(d + 0.055, x + 0.04) - r.height(d + 0.055, x - 0.04)) / 0.08
            const nz = (r.height(d + 0.105, x) - r.height(d + 0.005, x)) / 0.1
            if (!Number.isFinite(nx) || !Number.isFinite(nz) || Math.max(Math.abs(nx), Math.abs(nz)) > 2) continue
            const normal = new T.Vector3(r.dx * nz - r.dz * nx, -1, r.dz * nz + r.dx * nx).normalize()
            const facing = point('Fingers' + side).sub(hands[i])
              .cross(point('Thumb1' + side).sub(hands[i])).normalize().multiplyScalar(i ? -1 : 1)
            if (facing.dot(normal) > Math.cos(32 * Math.PI / 180)) aligned++
            assert(hands[i].distanceTo(palms[i]) < 0.014, 'rotating palm displaced planted wrist')
            held++
          }
        }
        prev=contacts
        palms=hands
      }
      assert(held > hz * 0.18 && aligned / held > 0.9, 'little-finger edge took the mantle load')
      assert(!p.climb && !p.airborne && p.support)
    }
  }
})

test('clear waist-high mantles spend the press on upward drive instead of pausing before a jerk', async () => {
  for (const hz of [30, 60, 144]) {
    for (const fast of [false, true]) {
      for (const [x, yaw, duration] of [
        [14.1, Math.PI / 6, fast ? 1.097 : 1.148],
        [-4.96, Math.PI, fast ? 1.226 : 1.288],
      ]) {
        const { p, point, tick } = await graniteApproach(hz, yaw, x)
        for (let i = 0; i < hz * 3 && !p.climb; i++) tick(1, fast)
        const r = p.climb
        assert.equal(r?.kind, 'mantle')
        assert(Math.abs(r.duration - duration) < 0.01)
        let prior, palms, keys, slow = 0
        for (let i = 0; p.climb === r && i < hz * 3; i++) {
          tick(1, fast)
          const pelvis = point('Hips')
          const hands = ['HandL', 'HandR'].map(point)
          const grips = r.points.slice(1, 3).map(v => [...v])
          if (p.climb === r && prior && r.time > 0.1 && r.time < r.duration - 0.12) {
            const speed = pelvis.distanceTo(prior) * hz
            assert(speed < 3.6, 'pelvis lurched out of the press')
            if (speed < 0.35) slow++
            for (const [j, hand] of hands.entries()) {
              if (grips[j][4] > 0.995 && grips[j].every((v, k) => Math.abs(v - keys[j][k]) < 1e-7))
                assert(hand.distanceTo(palms[j]) < 0.006, 'retiming moved a planted wrist')
            }
          }
          prior = pelvis
          palms = hands
          keys = grips
        }
        assert(slow / hz < 0.13, 'spent the loaded press almost stationary')
        assert(!p.climb && !p.airborne && p.support)
      }
    }
  }
})

test('the last fraction of a running mantle is a real supported stride, not a stopped frame', async () => {
  for (const hz of [30, 60, 144]) {
    for (const mode of ['run', 'stop', 'reverse']) {
      // This real granite runout ends almost immediately into a 144 Hz
      // tick. Discarding the rest used to drop horizontal speed from
      // about 0.73 to 0.03 m/s, followed by an abrupt acceleration.
      const { p, tick, point } = await graniteApproach(hz, (16 * Math.PI) / 12, -2.5, 1.6)
      for (let i = 0; i < hz * 3 && !p.climb; i++) tick(1, true)
      const r = p.climb
      assert(r?.kind === 'mantle' && r.runout)
      const dt = 1 / hz
      const projected = (dx, dz) => dx * r.dx + dz * r.dz
      let x = p.x, z = p.z, hip = point('Hips'), before = 0, speed = 0, hipBefore = 0, hipSpeed = 0
      let elapsed = 0, times = [], split = false
      const projectile = p.projectile.bind(p)
      p.projectile = (step, time) => {
        assert(step >= 0)
        elapsed += step
        times.push(time)
        projectile(step, time)
      }
      const frame = forward => {
        const clock = p.throwTime
        elapsed = 0
        times = []
        tick(forward, true)
        assert(Math.abs(elapsed - dt) < 1e-8, 'projectile time duplicated or lost')
        assert(Math.abs(p.throwTime - clock - dt) < 1e-8, 'event time duplicated or lost')
        for (let j = 1; j < times.length; j++) assert(times[j] > times[j - 1])
        if (times.length > Math.ceil(dt * 90)) split = true
        const next = point('Hips')
        before = speed
        speed = projected(p.x - x, p.z - z) * hz
        hipBefore = hipSpeed
        hipSpeed = projected(next.x - hip.x, next.z - hip.z) * hz
        x = p.x
        z = p.z
        hip = next
      }
      let n = 0
      while (p.climb === r && n++ < hz * 4) {
        const late = r.duration - r.time < 0.07
        frame(!late || mode === 'run' ? 1 : mode === 'stop' ? 0 : -1)
      }
      assert(!p.climb && !p.airborne && p.support === r.rock)
      if (mode === 'run') {
        assert(split, 'the last supported step did not consume its spare fraction')
        assert(speed > 0.5, 'dead frame on a clear running exit at ' + hz)
        assert(Math.abs(speed - before) < 0.19 + 35 / hz, 'root speed jumped at the mantle handoff')
        assert(Math.abs(hipSpeed - hipBefore) < 0.25 + 38 / hz, 'pelvis speed jumped at the mantle handoff')
        frame(1)
        assert(Math.abs(speed - before) < 0.19 + 35 / hz, 'first running stride surged after the mantle')
        assert(!p.climb && p.support === r.rock)
      } else if (mode === 'stop') {
        assert(!split && Math.hypot(p.vx, p.vz) === 0)
        const X = p.x, Z = p.z
        for (let i = 0; i < hz * 0.2; i++) frame(0)
        assert(Math.hypot(p.x - X, p.z - Z) < 1e-8 && !p.climb && !p.airborne)
      } else {
        assert(!split)
        frame(-1)
        frame(-1)
        assert(projected(p.vx, p.vz) < 0 && !p.climb)
      }
    }
  }
})
