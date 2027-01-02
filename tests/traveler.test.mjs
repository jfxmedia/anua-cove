import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Walker } from '../src/physics.js'
import { stepLength } from '../src/gait.js'
import { rockShape } from '../src/rock-shape.js'
import { cove, land } from '../src/coast.js'
import { footholds, seat } from '../src/footing.js'
import { turnPose } from '../src/turn-pose.js'
import { armCarry } from '../src/arm-carry.js'
import { traveler } from '../src/traveler.js'

const bytes = await readFile('public/assets/traveler.glb')
const model = (await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')).scene
const forward = { side: 0, forward: 1, fast: false }
function fixture(world = new T.Scene()) {
  const p = new Walker(
    [],
    () => {},
    () => {},
    () => -10,
  )
  p.yaw = p.heading = 0
  const soles = new T.Vector4()
  const heels = [new T.Vector3(), new T.Vector3()]
  const rig = traveler(
    world,
    { material: () => new T.MeshBasicMaterial() },
    { traveler: model },
    { soles: { value: soles }, heels: { value: heels } },
  )
  const bone = (name) => rig.actor.getObjectByName(name)
  const point = (name, y = 0, z = 0) => new T.Vector3(0, y, z).applyMatrix4(bone(name).matrixWorld)
  function pose(t) {
    rig.update(p, t, true)
    rig.actor.updateMatrixWorld(true)
  }
  return { p, rig, soles, heels, pose, bone, point }
}

test('portable traveler has one groom, no hat, and a fully weighted articulated skeleton', () => {
  const { rig, bone } = fixture()
  assert.equal(bone('brim'), undefined)
  for (const key of ['Locks', 'Neck', 'Spine', 'ClavicleL', 'FingersR', 'TipsL', 'ToeR'])
    assert(bone(key).isBone)
  assert.equal(bone('hair').skeleton.bones.length, 52)
  const skin = bone('skin')
  const { skinIndex, skinWeight } = skin.geometry.attributes
  const weighted = new Set()
  for (let i = 0; i < skinIndex.count; i++)
    for (let j = 0; j < 4; j++)
      if (skinWeight.getComponent(i, j) > 0)
        weighted.add(skin.skeleton.bones[skinIndex.getComponent(i, j)].name)
  for (const side of ['L','R'])
    for (const digit of ['Thumb','Index','Middle','Ring','Little'])
      for (const joint of [1,2,3]) {
        const name = digit === 'Middle' ? ['Fingers','Tips','Middle3'][joint-1] : digit + joint
        assert(weighted.has(name+side), name+side)
      }
  let meshes = 0
  rig.actor.traverse((o) => {
    if (!o.isSkinnedMesh) return
    meshes++
    const { skinWeight: w, skinIndex: ix, position } = o.geometry.attributes
    const v = new T.Vector4()
    for (let j = 0; j < w.count; j++) {
      v.fromBufferAttribute(w, j)
      assert(Math.abs(v.x + v.y + v.z + v.w - 1) < 1e-5)
      v.fromBufferAttribute(ix, j)
      assert(Math.max(v.x, v.y, v.z, v.w) < 52)
      if (o.name === 'skin' && position.getY(j) < 0.70) {
        const side = position.getX(j) < 0 ? 'L' : 'R'
        for (let k = 0; k < 4; k++) {
          if (!w.getComponent(j, k)) continue
          const joint = o.skeleton.bones[ix.getComponent(j, k)]
          assert(joint.name.endsWith(side), `leg ${side} vertex ${j} follows ${joint.name}`)
        }
      }
    }
  })
  assert.equal(meshes, 6)
})

test('standing hips balance over the feet and the untucked shirt falls smoothly over the waist', () => {
  const { pose, point, bone, rig } = fixture()
  pose(0)
  const ankles = point('FootL').lerp(point('FootR'), 0.5)
  const shirt = bone('shirt')
  const v = new T.Vector3()
  // Sample the back panel at four heights in metres, clear of each sleeve.
  const levels = [0.91, 1.0, 1.11, 1.18]
  const back = levels.map(() => -Infinity)
  for (let i = 0; i < shirt.geometry.attributes.position.count; i++) {
    shirt.getVertexPosition(i, v).applyMatrix4(shirt.matrixWorld).sub(rig.actor.position)
    if (Math.abs(v.x) > 0.13) continue
    for (let j = 0; j < levels.length; j++)
      if (Math.abs(v.y - levels[j]) < 0.035) back[j] = Math.max(back[j], v.z)
  }

  assert(Math.abs(point('Hips').z - ankles.z) < 0.02, 'pelvis stays over the ankle line')
  assert(
    back.every((z) => z > 0.08 && z < 0.15),
    'fabric covers the back at every height',
  )
  assert(Math.max(...back) - Math.min(...back) < 0.035, 'no pinched waist or flared tail')
})

test('inclined, instanced foothold raises one sole and rolls that ankle without moving the other', () => {
  const world = new T.Scene()
  const x = cove.start[0] + 0.123,
    z = cove.start[1] - 0.009,
    y = land(x, z)
  const mat = new T.MeshBasicMaterial({ side: T.DoubleSide })
  mat.defines = { RUNOFF: 1 }
  const batch = new T.InstancedMesh(new T.BoxGeometry(), mat, 2)
  const matrix = new T.Matrix4()
  const q = new T.Quaternion().setFromEuler(new T.Euler(0.18, 0, 0.155))
  batch.setMatrixAt(
    0,
    matrix.compose(new T.Vector3(x, y + 0.065, z), q, new T.Vector3(0.18, 0.16, 0.32)),
  )
  batch.setMatrixAt(1, matrix.makeTranslation(x + 1, y + 0.45, z))
  world.add(batch)
  const ground = footholds(world)
  const target = seat({}, ground, x, z, 0)
  assert(target.pitch > 0.15 && target.roll > 0.12)
  assert.equal(ground(x + 1, z), land(x + 1, z), 'reject high face')
  const { pose, point } = fixture(world)
  // Simulate the compacted draw list of a camera facing away from the rock.
  batch.count = 0
  batch.setMatrixAt(0, matrix.makeTranslation(100, 100, 100))
  pose(0)
  const r = point('FootR', -0.073, -0.062),
    l = point('FootL', -0.073, -0.062)
  assert(Math.abs(r.y - target.y) < 0.002)
  assert(Math.abs(l.y - land(l.x, l.z)) < 0.01)
  assert(r.y - l.y > 0.12)
  assert(point('FootR', 0, -0.15).y > point('FootR').y + 0.019)
  assert(point('KneeR').distanceTo(point('KneeL')) > 0.19)
})

test('contact lighting tracks both animated heels and clears them in first person', () => {
  const { p, rig, pose, point, heels, soles } = fixture()
  let airborneHeel = false
  for (let frame = 0; frame <= 60; frame++) {
    if (frame) p.move(forward, 1 / 60, frame / 60)
    pose(frame / 60)
    for (const [i, name] of ['FootL', 'FootR'].entries()) {
      const anchor = point(name, -0.023, 0.022)
      assert(heels[i].distanceTo(anchor) < 1e-5)
      if (soles.getComponent(2 * i) === 100) airborneHeel = true
      else {
        const offset = Math.hypot(
          heels[i].x - soles.getComponent(2 * i),
          heels[i].z - soles.getComponent(2 * i + 1),
        )
        assert(offset < 0.13)
      }
    }
  }
  assert(airborneHeel)
  rig.update(p, 1.01, false)
  assert(heels.every((h) => h.y < -90))
})

test('planted foot stays over the physics footprint across refresh rates, orbit and pauses', () => {
  for (const hz of [30, 60, 144]) {
    const { p, pose, point, rig, soles } = fixture()
    pose(0)
    let frames = 0
    for (let j = 1; j <= hz; j++) {
      p.move(forward, 1 / hz, j / hz)
      pose(j / hz)
      const f = (p.gaitDistance % 0.75) / 1.5
      if (!p.step || f < 0.14 || f > 0.36) continue
      const i = (p.step + 1) % 2,
        plant = p.plants[i]
      const foot = point(i ? 'FootR' : 'FootL', -0.073, -0.062)
      assert(Math.hypot(foot.x - plant.x, foot.z - plant.z) < 0.002)
      assert.equal(soles.getComponent(2 * i), plant.x)
      frames++
    }
    assert(frames > hz * 0.18)
    for (let j = 1; j <= hz; j++) {
      p.move({ ...forward, forward: 0 }, 1 / hz, 1 + j / hz)
      pose(1 + j / hz)
    }
    const l = point('FootL'),
      r = point('FootR')
    p.yaw += 1.33
    pose(2.04)
    assert(l.distanceTo(point('FootL')) < 1e-5 && r.distanceTo(point('FootR')) < 1e-5)
    rig.update(p, 2.07, false)
    assert(!rig.actor.visible && soles.toArray().every((n) => n === 100))
  }
})

test('jump tucks one leg more, frees the contact mask, compresses on landing and recovers', () => {
  const { p, pose, point, soles, bone } = fixture()
  pose(0)
  const height = bone('Hips').position.y
  p.jump(0)
  let low = Infinity
  for (let j = 1; j <= 84; j++) {
    p.move({ ...forward, forward: 0 }, 1 / 60, j / 60)
    pose(j / 60)
    if (p.airborne) assert(soles.toArray().every((x) => x === 100))
    else low = Math.min(low, bone('Hips').position.y)
    if (j === 20) {
      assert(point('KneeL').y - point('KneeR').y > 0.06)
      assert(point('FootL').y > land(p.x, p.z) + 0.75)
    }
  }
  assert(height - low > 0.085 && Math.abs(height - bone('Hips').position.y) < 0.015)
})

test('walking reversal retains support and front orbit has no neck snap', () => {
  for (const hz of [30, 60, 144]) {
    const { p, pose, soles, bone } = fixture()
    p.x = -1.4
    p.z = 9
    pose(0)
    for (let j = 1; j <= hz * 2; j++) {
      const t = j / hz
      p.move({ ...forward, forward: t > 0.9 ? -1 : 1 }, 1 / hz, t)
      pose(t)
      assert(soles.x !== 100 || soles.z !== 100)
    }
    p.yaw = p.heading + Math.PI - 0.01
    pose(2.02)
    const q = bone('Head').quaternion.clone()
    p.yaw = p.heading + Math.PI + 0.01
    pose(2.02)
    assert(q.angleTo(bone('Head').quaternion) < 0.01)
  }
})

test('stone follows the grip during windup and rejoins its unchanged flight before impact', () => {
  const { rig, p, pose, point } = fixture()
  p.drop()
  const pos = new T.Vector3()
  for (let j = 1; j <= 18; j++) {
    p.move({ ...forward, forward: 0 }, 1 / 60, j / 60)
    pose(j / 60)
    pos.copy(p.pebble)
    rig.followGrip(p, pos)
    if (j < 7) assert(pos.distanceTo(point('FingersR')) < 1e-5)
    if (j >= 16) assert(pos.distanceTo(p.pebble) < 1e-5)
  }
})

test('brisk walking and running have distinct, frame-rate independent whole-body strides', () => {
  for (const hz of [30, 60, 144]) {
    for (const fast of [false, true]) {
      const { p, pose, point } = fixture()
      Object.assign(p, { x: -8.25, z: 5.25, heading: -Math.PI / 2, yaw: -Math.PI / 2 })
      let steps,
        leanSum = 0,
        recovery = 0,
        flexSum = 0
      for (let frame = 1; frame <= 3 * hz; frame++) {
        const time = frame / hz
        p.move({ ...forward, fast }, 1 / hz, time)
        pose(time)
        if (frame === hz) steps = p.gaitDistance / 0.75
        if (frame <= hz) continue
        const hip = point('Hips')
        const spine = point('Neck').sub(hip)
        const elbow = point('ElbowL')
        const upper = elbow.clone().sub(point('ArmL'))
        flexSum += upper.angleTo(point('HandL').sub(elbow))
        leanSum += Math.atan2(spine.x, spine.y)
        recovery = Math.max(recovery, hip.x - point('FootL').x)
      }
      const toMeanDegrees = 180 / (Math.PI * 2 * hz)
      const lean = leanSum * toMeanDegrees,
        bend = flexSum * toMeanDegrees
      const cadence = (p.gaitDistance / 0.75 - steps) * 30
      assert(Math.abs(cadence - (fast ? 184 : 162)) < 2, 'contact cadence ' + cadence)
      assert(fast ? lean > 14 && lean < 23 : lean > 4 && lean < 11, 'forward lean ' + lean)
      assert(fast ? bend > 75 && bend < 105 : bend > 12 && bend < 44, 'elbow flexion ' + bend)
      assert(fast ? recovery > 0.49 : recovery > 0.34, 'rearward ankle recovery ' + recovery)
    }
  }
})

test('uphill loading and downhill braking come from travel over the same hillside', () => {
  function walk(x, z, yaw, hz) {
    const { p, pose, point } = fixture()
    Object.assign(p, { x, z, heading: yaw, yaw, y: land(x, z) + 1.62 })
    let lean = 0, flex = 0, height = 0, length = 0
    pose(0)
    for (let i = 1; i <= 2 * hz; i++) {
      p.move(forward, 1 / hz, i / hz)
      pose(i / hz)
      if (i <= hz) continue
      const hip = point('Hips')
      const spine = point('Neck').sub(hip)
      const ahead = -spine.x * Math.sin(yaw) - spine.z * Math.cos(yaw)
      lean += Math.atan2(ahead, spine.y)
      const knee = point('KneeL')
      flex += point('FootL').sub(knee).angleTo(knee.sub(point('ThighL')))
      height += hip.y - land(p.x, p.z)
      length += stepLength(p)
    }
    return { lean: lean / hz, flex: flex / hz, height: height / hz, length: length / hz }
  }
  for (const hz of [30, 60, 144]) {
    const flat = walk(-8.25, 5.25, -Math.PI / 2, hz)
    const up = walk(27, 34, Math.PI, hz)
    const down = walk(27, 39, 0, hz)
    assert(up.lean > flat.lean + 0.1 && down.lean < flat.lean - 0.025)
    assert(down.flex > flat.flex + 0.2 && down.height < flat.height - 0.045)
    assert(Math.max(up.length, down.length) < flat.length - 0.08)
  }
})

test('walking over a low rise with a taller far drop never lifts the hips twice', () => {
  const x = -8.25, z = 5.25
  const edge = x + 1.61
  const top = land(edge, z) + 0.32
  const shape = rockShape(new T.BoxGeometry(2, 0.75, 1.5), edge + 1, top - 0.375, z, 1, 0)
  for (const hz of [30, 60, 144]) {
    const { p, pose, point } = fixture()
    p.colliders.push({ x: edge + 1, z, rx: 1, rz: 0.75, a: 0, top, shape })
    Object.assign(p, { x, z, yaw: -Math.PI / 2, heading: -Math.PI / 2 })
    pose(0)
    let onTop = false, falling = false
    for (let i = 1; i <= 3 * hz; i++) {
      const hip = point('Hips').y
      p.move(forward, 1 / hz, i / hz)
      pose(i / hz)
      if (p.support) onTop = true
      if (p.airborne) {
        assert((point('Hips').y - hip) * hz < 0.1, 'the airborne arc includes the support change')
        falling = true
      }
    }
    assert(onTop && falling && !p.airborne && !p.jumps)
  }
})

test('both hands curl at rest, close through a jump and soften after impact', () => {
  const { p, pose, bone, point } = fixture()
  const skin = bone('skin')
  const { position, skinIndex } = skin.geometry.attributes
  const v = new T.Vector3()
  // Track a real fingertip on each side, chosen in the straight bind pose.
  skin.parent.updateMatrixWorld(true)
  const hands = ['L', 'R'].map((side) => {
    const wrist = point('Hand' + side)
    const joint = skin.skeleton.bones.indexOf(bone('Middle3' + side))
    let longest = 0
    let tip
    for (let i = 0; i < position.count; i++) {
      if (skinIndex.getX(i) !== joint) continue
      const length = v.fromBufferAttribute(position, i).distanceTo(wrist)
      if (length > longest) {
        longest = length
        tip = i
      }
    }
    return () =>
      skin.getVertexPosition(tip, v).applyMatrix4(skin.matrixWorld).distanceTo(point('Hand' + side)) / longest
  })
  pose(0)
  const relaxed = hands.map((measure) => measure())
  assert(relaxed.every((length) => length > 0.74 && length < 0.86))
  let flight = 0
  p.jump(0)
  for (let frame = 1; frame <= 75; frame++) {
    p.move({ ...forward, forward: 0 }, 1 / 60, frame / 60)
    pose(frame / 60)
    if (p.airborne) {
      flight++
      for (const measure of hands) assert(measure() < 0.5)
    }
  }
  assert(flight > 30)
  hands.forEach((measure, i) => assert(Math.abs(measure() - relaxed[i]) < 0.03))
})

test('moving jump fingers close over several frames and release after impact', () => {
  for (const hz of [30,60,144]) {
    const {p,pose,bone} = fixture()
    const tick = i => { p.move(forward,1/hz,i/hz); pose(i/hz) }
    for (let i=1;i<=hz;i++) tick(i)
    assert(p.jump(1))
    const angles = []
    for (let i=1;i<=hz+Math.floor(hz/4);i++) {
      tick(hz+i)
      angles.push(bone('Index2R').quaternion.angleTo(new T.Quaternion()))
    }
    const pick = t => angles[Math.round(hz*t)-1]
    assert(pick(.07)<pick(.14)-.25)
    assert(pick(.18)>1.3 && pick(.36)>1.2)
    assert(!p.airborne && pick(1.2)<.8)
  }
})

test('approach jump absorbs the landing without a one-frame head snap', () => {
  for (const fast of [false,true]) {
    const { p, pose, point } = fixture()
    let head
    for(let i=1;i<=145;i++) {
      if(i===59) assert(p.jump(58/60))
      p.move({...forward,fast},1/60,i/60)
      pose(i/60)
      const next=point('Head').sub(new T.Vector3(p.x,land(p.x,p.z)+p.lift,p.z))
      if(i>=59) assert(next.distanceTo(head)<.068)
      head=next
    }
    assert(!p.airborne && p.landedAgo>.3)
  }
})

test('rapid cuts, reversals and stop-starts preserve leg order through every stride phase', () => {
  // Reverse on either support, change diagonals and alternate the stick
  // faster than one step. Include a stop just short of the next heel strike.
  const paths = [
    [[1, 0], [-1, 0], [1, 0], [-1, 0]],
    [[1, 0], [0, 1], [-1, 0], [0, -1]],
    [[1, 1], [-1, 1], [1, -1], [-1, -1]],
    [[1, 0], [0, 0], [-1, 0], [0, 0]],
    [[1, 0], [-1, 0], [1, 0], [0, 1], [0, -1], [1, 0], [-1, 0]],
  ]
  for (const hz of [20, 30, 60, 144]) {
    for (const fast of [false, true]) {
      for (const path of paths) {
        const { p, rig, pose, point } = fixture()
        Object.assign(p, { x: -8.25, z: 4, heading: -Math.PI / 2, yaw: -Math.PI / 2 })
        pose(0)
        const interval = path.length > 4 ? 0.128 : 0.41
        const start = fast ? 0.42 : 0.69
        const previous = [point('FootL'), point('FootR')]
        for (let i = 1; i <= 2 * hz; i++) {
          const t = i / hz
          const index = Math.max(0, Math.ceil((t - start) / interval))
          const [forward, side] = path[Math.min(index, path.length - 1)]
          p.move({ forward, side, fast }, 1 / hz, t)
          pose(t)
          const label = JSON.stringify({ hz, fast, path, i })
          const c = Math.cos(p.heading), s = Math.sin(p.heading)
          for (const [name, gap] of [['Knee', 0.135], ['Foot', 0.095], ['Toe', 0.055]]) {
            const l = point(name + 'L'), r = point(name + 'R')
            assert((r.x - l.x) * c - (r.z - l.z) * s > gap, name + ' crossed ' + label)
            if (name === 'Foot') {
              assert(l.distanceTo(previous[0]) * hz < 11, 'left foot snapped ' + label)
              assert(r.distanceTo(previous[1]) * hz < 11, 'right foot snapped ' + label)
              previous[0].copy(l)
              previous[1].copy(r)
            }
          }
        }
        rig.dispose()
      }
    }
  }
})

test('a quick walking reversal bounds the final horizontal shoe correction', () => {
  for (const hz of [20, 30, 60, 144]) {
    const { p, pose, point, rig } = fixture()
    Object.assign(p, { x: -8.25, z: 4, heading: -Math.PI / 2, yaw: -Math.PI / 2 })
    pose(0)
    const shoes = ['FootL', 'FootR']
    const previous = shoes.map((name) => point(name))
    let turning = 0
    for (let frame = 1; frame <= hz * 2; frame++) {
      const t = frame / hz
      p.move({ ...forward, forward: t < 0.6 ? 1 : -1 }, 1 / hz, t)
      pose(t)
      for (const [i, name] of shoes.entries()) {
        const next = point(name)
        if (p.pivot > 0.2) {
          const dx = next.x - previous[i].x, dz = next.z - previous[i].z
          assert(Math.hypot(dx, dz) * hz < 5.1, `${name} skipped at ${hz} Hz, frame ${frame}`)
        }
        previous[i].copy(next)
      }
      if (p.pivot > 0.2) turning++
    }
    assert(turning > 0.2 * hz)
    rig.dispose()
  }
})

test('turn compression follows the outside support and eases out when a ledge gives way', () => {
  const p = { pivot: 1, stride: 1, swimBlend: 0, turnRemaining: Math.PI / 2 }
  const planted = { lift: 0 }, free = { lift: 1 }
  const follow = turnPose()
  const loaded = { ...follow(p, 1 / 30, 0.06, free, planted, 2) }
  const inside = turnPose()(p, 1 / 30, 0.06, planted, free, 2)
  assert(loaded.drop > 2 * inside.drop && inside.drop > 0)
  assert.deepEqual(follow(p, 0, 0, free, planted, 2), loaded)
  const mirror = turnPose()({ ...p, turnRemaining: -Math.PI / 2 }, 1 / 30, 0.06, planted, free, 2)
  assert.equal(mirror.drop, loaded.drop)
  assert.equal(mirror.neck, -loaded.neck)
  p.airborne = true
  const release = follow(p, 1 / 60, 0.03, free, free, 2)
  assert(release.neck > 0 && release.neck < loaded.neck)
  for (let i = 0; i < 25; i++) follow(p, 1 / 60, 0.03, free, free, 2)
  assert.equal(release.weight, 0)
  p.airborne = false
  assert.deepEqual(follow(p, 1 / 30, 0.06, free, planted, 2), loaded)
  assert.equal(follow(p, 1 / 30, 2, free, planted, 2).weight, 0)
})

test('a reversing traveler looks into the cut and rolls off the rear foot without a hip plunge', () => {
  for (const hz of [20, 30, 60, 144]) {
    const directions = new Set()
    for (const [fast, start] of [[false, 0.6], [false, 0.8], [true, 0.5], [true, 0.825], [true, 0.875]]) {
      const { p, pose, point, bone, rig } = fixture()
      const initial = -Math.PI / 2
      Object.assign(p, { x: -8.25, z: 4, heading: initial, yaw: initial })
      pose(0)
      const facing = (name) => {
        const right = new T.Vector3(1, 0, 0).applyQuaternion(bone(name).getWorldQuaternion(new T.Quaternion()))
        return Math.atan2(-right.z, right.x)
      }
      const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
      let before = point('Hips').y
      let midTurn = 0
      for (let frame = 1; frame < hz * (start + 0.85); frame++) {
        const t = frame / hz
        p.move({ forward: t < start ? 1 : -1, side: 0, fast }, 1 / hz, t)
        pose(t)
        const y = point('Hips').y
        if (p.pivot > 0.2) {
          assert(y - rig.actor.position.y > 0.75, 'the rear leg pulled the pelvis too low')
          assert(Math.abs(y - before) * hz < 3, 'abrupt load change at ' + hz)
        }
        before = y
        const angle = wrap(p.heading - initial)
        if (Math.abs(angle) < 1.25 || Math.abs(angle) > 2.08) continue
        const sign = Math.sign(angle)
        directions.add(sign)
        const chest = sign * wrap(facing('Chest') - facing('Hips'))
        const head = sign * wrap(facing('Head') - facing('Hips'))
        assert(chest > 0 && head > chest + 0.3 && head < 0.88, 'gaze turned back to the camera')
        midTurn++
      }
      assert(midTurn && p.pivot < 0.05)
      assert(Math.abs(wrap(facing('Head') - p.heading)) < 0.25)
      rig.dispose()
    }
    assert.equal(directions.size, 2)
  }
})

test('skinned shins and toes stay apart through both directions of a running pivot', () => {
  const { p, rig, pose, bone } = fixture()
  Object.assign(p, { x: -8.25, z: 4, heading: -Math.PI / 2, yaw: -Math.PI / 2 })
  const skin = bone('skin')
  const vertices = []
  const v = new T.Vector3()
  const position = skin.geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i)
    if (v.y < 0.66) vertices.push([i, Math.sign(v.x)])
  }
  assert(vertices.length > 500)
  pose(0)
  for (let i = 1; i <= 90; i++) {
    p.move({ forward: i < 30 || i >= 61 ? 1 : -1, side: 0, fast: true }, 1 / 60, i / 60)
    pose(i / 60)
    const local = rig.actor.matrixWorld.clone().invert().multiply(skin.matrixWorld)
    let left = -Infinity, right = Infinity
    for (const [index, side] of vertices) {
      skin.getVertexPosition(index, v).applyMatrix4(local)
      if (side < 0) left = Math.max(left, v.x)
      else right = Math.min(right, v.x)
    }
    assert(right - left > 0.01, 'lower legs overlap at frame ' + i)
  }
  rig.dispose()
})

test('resuming a half-finished stop in shallow water preserves foot height', () => {
  const hz = 144
  for (const pause of [18, 25, 34]) {
    const { p, pose, point, rig } = fixture()
    p.surface = (x, z) => land(x, z) + 0.63
    pose(0)
    let previous = [point('FootL'), point('FootR')]
    for (let frame = 1; frame <= 220; frame++) {
      const dir = frame < 87 ? 1 : frame < 87 + pause ? 0 : -1
      p.move({ forward: dir, side: 0 }, 1 / hz, frame / hz)
      pose(frame / hz)
      const feet = [point('FootL'), point('FootR')]
      for (let i = 0; i < 2; i++)
        assert(Math.abs(feet[i].y - previous[i].y) * hz < 7, 'foot height jumped at ' + frame)
      previous = feet
    }
    rig.dispose()
  }
})

test('hidden contact chains follow the fully posed rig throughout a turn and jump', () => {
  const visible = fixture(), hidden = fixture()
  for (let i = 0; i < 90; i++) {
    for (const f of [visible, hidden]) {
      const t = i / 60
      f.p.yaw = Math.sin(t * 4)
      if (i === 20) f.p.jump(t)
      f.p.move(forward, 1 / 60, t)
      f.rig.update(f.p, t, f === visible)
    }
    for (const [j, part] of visible.rig.body.entries()) {
      assert(part.a.distanceTo(hidden.rig.body[j].a) < 1e-7)
      assert(part.b.distanceTo(hidden.rig.body[j].b) < 1e-7)
    }
  }
})

test('water samples this step’s limb positions before the camera chooses a view', () => {
  const early = fixture(), ordinary = fixture()
  for (let i = 1; i < 36; i++) {
    const t = i / 30, show = i % 4 < 2
    for (const { p } of [early, ordinary]) p.move(forward, 1 / 30, t)
    const pose = early.rig.contactPose(early.p, t)
    ordinary.rig.update(ordinary.p, t, show)
    assert.equal(pose.length, 15)
    for (let j = 0; j < pose.length; j++) {
      assert(pose[j].a.distanceTo(ordinary.rig.body[j].a) < 1e-6)
      assert(pose[j].b.distanceTo(ordinary.rig.body[j].b) < 1e-6)
    }
    early.rig.update(early.p, t, show)
    assert.equal(early.rig.actor.visible, show)
    assert.deepEqual(early.soles, ordinary.soles)
    assert.deepEqual(early.heels, ordinary.heels)
  }
})

test('a sprint reversal builds rotation over the outside support and recovers speed', () => {
  for (const hz of [30, 60, 144]) {
    const sides = new Set()
    let loaded = 0, turning = 0
    for (const start of [0.5, 0.6, 0.74, 0.825, 0.875, 1, 1.115, 1.18, 1.32]) {
      const { p, rig, pose, bone, soles } = fixture()
      const heading = -Math.PI / 2
      Object.assign(p, { x: -8.25, z: 4, heading, yaw: heading })
      pose(0)
      let previous = heading, rate = 0, peak = 0
      for (let frame = 1; frame <= hz * (start + 0.76); frame++) {
        const t = frame / hz
        p.move({ forward: t < start ? 1 : -1, side: 0, fast: true }, 1 / hz, t)
        pose(t)
        const right = new T.Vector3(1, 0, 0).applyQuaternion(bone('Hips').getWorldQuaternion(new T.Quaternion()))
        const yaw = Math.atan2(-right.z, right.x)
        const speed = hz * Math.atan2(Math.sin(yaw - previous), Math.cos(yaw - previous))
        if (t >= start) peak = Math.max(peak, Math.abs(speed - rate) * hz)
        previous = yaw
        rate = speed
        if (p.pivot > 0.2 && Math.abs(p.heading - heading) < 2.98) {
          const side = Math.sign(p.heading - heading)
          sides.add(side)
          turning++
          if ((side > 0 ? soles.z : soles.x) !== 100) loaded++
        }
      }
      assert(peak < 260, 'pelvis snapped at ' + hz + ' Hz: ' + peak)
      assert(p.vx < -3.4 && Math.abs(p.heading - heading) > 3)
      rig.dispose()
    }
    assert.equal(sides.size, 2)
    assert(loaded > 0.74 * turning, 'outside sole rarely close to ground: ' + loaded / turning)
  }
})

test('a raised or sliding outside foot cannot supply a braking dip by itself', () => {
  const p = { pivot: 1, stride: 1, swimBlend: 0, turnRemaining: Math.PI / 2 }
  const left = { lift: 1 }, right = { lift: 0, kick: 0.08 }
  assert.equal(turnPose()(p, 1 / 30, 0, left, right, 3).drop, 0)
  right.kick = 0
  right.catchUp = true
  assert.equal(turnPose()(p, 1 / 30, 0, left, right, 3).drop, 0)
  right.catchUp = false
  assert(turnPose()(p, 1 / 30, 0, left, right, 3).drop > 0.02)
})

test('arm carry follows a moving target across frame rates and yields to contact poses', () => {
  for (const hz of [20, 30, 60, 144]) {
    const chain = ['clavicle', 'arm', 'elbow', 'hand'].map(() => new T.Object3D())
    const [clavicle, arm, elbow, hand] = chain
    const carry = armCarry([{ clavicle, arm, elbow, hand }])
    const p = { throwTime: 1, landedAgo: 1 }
    for (let i = 0; i <= hz; i++) {
      for (const bone of chain) bone.rotation.x = i / hz
      carry(p, 1 / hz, 0)
    }
    assert(clavicle.rotation.x > arm.rotation.x && arm.rotation.x > elbow.rotation.x)
    assert(Math.abs(hand.rotation.x - 0.958) < 0.0001)
    hand.rotation.x = 1
    carry(p, 0, 0)
    assert(Math.abs(hand.rotation.x - 0.958) < 0.0001)
    hand.rotation.x = -0.5
    carry({ ...p, throwTime: 0.05 }, 1 / hz, 0)
    assert(Math.abs(hand.rotation.x + 0.5) < 1e-6)
    hand.rotation.x = 0.4
    carry(p, 1 / hz, 0)
    assert(Math.abs(hand.rotation.x - 0.4) < 1e-6)
    hand.rotation.x = -1
    carry(p, 1 / hz, 2)
    assert(Math.abs(hand.rotation.x + 1) < 1e-6)
  }
})

test('taking off in mid-recovery does not let the free shoe drag the hips down', () => {
  for (const hz of [20, 30, 60, 144]) {
    for (const start of [0.6, 0.77, 0.825, 0.925, 1.08, 1.102, 1.23]) {
      const { p, rig, pose, point } = fixture()
      p.relocate([-8.25, 4, -Math.PI / 2, -0.1])
      pose(0)
      let previous = point('Hips').y
      const launch = Math.ceil(start * hz)
      for (let i = 1; i <= launch + hz * 0.12; i++) {
        if (i === launch) assert(p.jump((i - 1) / hz))
        p.move({ ...forward, fast: true }, 1 / hz, i / hz)
        pose(i / hz)
        const height = point('Hips').y
        if (p.airborne) assert((height - previous) * hz > -1.9, 'false drop at ' + hz + ' Hz, ' + start)
        previous = height
      }
      assert(p.airborne && p.vy > 0)
      rig.dispose()
    }
  }
})

test('a sudden look leads with the head, settles, and never steers the walker', () => {
  for (const hz of [30, 60, 144]) {
    const { rig, p, bone, pose } = fixture()
    pose(0)
    const neck = bone('Neck').rotation.y, chest = bone('Chest').rotation.y
    p.yaw = 1
    pose(1 / hz)
    const headLead = (bone('Neck').rotation.y - neck) / 0.21
    const bodyLead = (bone('Chest').rotation.y - chest) / 0.062
    assert(headLead > bodyLead && bodyLead > 0 && headLead < 0.4)
    const before = bone('Head').quaternion.clone()
    pose(1 / hz)
    assert(before.angleTo(bone('Head').quaternion) < 1e-6)
    for (let i = 2; i <= hz; i++) pose(i / hz)
    assert(Math.abs(bone('Neck').rotation.y - neck - 0.21) < 1e-5)
    assert(Math.abs(bone('Chest').rotation.y - chest - 0.062) < 1e-5)
    assert.equal(p.heading, 0)
    rig.dispose()
  }
})

test('arms enter a grip, throw or swim without losing the outgoing sprint in a single frame', () => {
  const hz = 144
  for (const mode of ['grip', 'swim', 'throw']) {
    const { rig, p, pose, point } = fixture()
    p.relocate([-8.25, 4, -Math.PI / 2, -0.1])
    pose(0)
    for (let i = 1; i < 120; i++) {
      p.move({ ...forward, fast: true }, 1 / hz, i / hz)
      pose(i / hz)
    }
    const hands = ['HandR', 'HandL']
    const read = name => rig.actor.worldToLocal(point(name))
    const before = hands.map(read)
    if (mode === 'swim') p.surface = (x, z) => land(x, z) + 1.45
    if (mode === 'throw') p.drop()
    p.move({ ...forward, fast: true }, 1 / hz, 120 / hz)
    if (mode === 'grip') p.autoGrip = { hold: 0 }
    if (mode === 'swim') assert(p.swimming)
    pose(120 / hz)
    for (const [i, name] of hands.entries()) {
      const position = read(name)
      assert(position.distanceTo(before[i]) * hz < 5, mode + ' ' + name)
      pose(120 / hz)
      assert(position.distanceTo(read(name)) < 1e-6)
    }
    rig.dispose()
  }
})
