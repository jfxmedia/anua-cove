// Optional whole-island traversal sweep. Run in Node with no network or GPU.
// Use actual scene colliders and GLBs, stub texture loads, and hold the tide
// below the terrain to isolate the support solver from swimming.
import assert from 'node:assert/strict'
import { standingHeight } from '../src/rock-floor.js'
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { assets, geology, scenery } from '../src/geometry.js'
import { placements, land } from '../src/coast.js'
import { indexObstacles } from '../src/collisions.js'
import { Walker, resolve } from '../src/physics.js'
import { plant } from '../src/vegetation.js'
import { groundCover } from '../src/understory.js'
import { BrushField } from '../src/brush.js'
T.TextureLoader.prototype.loadAsync = async () => new T.Texture()
GLTFLoader.prototype.loadAsync = async function (path) {
  const b = await readFile('public/' + path)
  return this.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')
}
const loaded = await assets(() => {}),
  world = new T.Scene(),
  tile = placements(),
  list = [],
  u = { multisample: { value: true }, soles: { value: new T.Vector4() } }
const env = scenery(world, u, loaded, { brush() {}, flow: { cut() {} } }, list, false)
env.brush = new BrushField()
geology(env, tile.rocks)

plant(env, tile.palms)
groundCover(env)
env.flush()
indexObstacles(list)
function fixture(i, yaw, offset) {
  const o = list[i],
    p = new Walker(
      list,
      () => {},
      () => {},
      () => -15,
    )
  const d =
    1 / Math.hypot(Math.sin(yaw - o.a) / (o.rx + 0.255), Math.cos(yaw - o.a) / (o.rz + 0.255)) + offset
  p.x = o.x + Math.sin(yaw) * d
  p.z = o.z + Math.cos(yaw) * d
  p.heading = p.yaw = yaw
  p.pitch = -0.23
  p.third = true
  resolve(p, list)
  p.y = land(p.x, p.z) + 1.62
  return p
}

const dt = 1 / 30,
  kinds = { step: 0, mantle: 0, wall: 0 },
  times = []
let stones = 0,
  adjacent = 0,
  maxStride = 0,
  highest = 0
for (const [i, o] of list.entries()) {
  if (!o.shape) continue
  stones++
  for (let j = 0; j < 12; j++) {
    const p = fixture(i, (j * Math.PI) / 6, 0.025)
    if (land(p.x, p.z) < -0.8) continue
    const start = performance.now()
    p.jump(0)
    times.push(performance.now() - start)
    const c = p.climb
    // Some approaches are blocked or lead to a different rock in the group.
    if (!c || c.rock !== o) continue
    kinds[c.kind]++
    highest = Math.max(highest, c.rise)
    const id = 'stone ' + i + ' at ' + 30 * j + ' degrees'
    let t = 0
    while (t < c.duration + 0.32) {
      const { x, y, z } = p
      t += dt
      p.move({ forward: 0, side: 0 }, dt, t)
      assert(
        c.points.every((a) => a.every(Number.isFinite)),
        id,
      )
      assert(Math.hypot(x - p.x, y - p.y, z - p.z) < 0.27, id)
    }
    // A higher neighbouring scan may carry the soles at an intersection.
    assert(p.support && !p.climb && !p.airborne, id)
    assert(Math.abs(standingHeight(p) - c.base - c.rise) <= 0.09, id)
    if (p.support !== o) adjacent++
    for (let k = 0; k < 93; k++) {
      const { x, z } = p
      t += dt
      p.move({ forward: 1, side: 0 }, dt, t)
      const distance = Math.hypot(x - p.x, z - p.z)
      assert(distance < 0.16, id + ' displaced ' + distance + ' m')
      maxStride = Math.max(maxStride, distance)
    }
  }
}
assert(Object.values(kinds).every((n) => n > 0))
times.sort((a, b) => a - b)
console.log({
  stones,
  kinds,
  adjacent,
  highest,
  maxStride,
  attempts: times.length,
  p95RequestMs: times[Math.floor(times.length * 0.95)],
})
