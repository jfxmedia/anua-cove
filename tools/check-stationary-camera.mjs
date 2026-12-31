// CPU-only eligibility study with the real character controller and camera.
// Uses the default tide and no colliders, so moving pools and obstacle
// contacts in the rendered island still need a real game benchmark.
import { Walker } from '../src/physics.js'
import { followCamera } from '../src/camera.js'
import { tide } from '../src/surf.js'
import { cove } from '../src/coast.js'
import { PerspectiveCamera, Vector4, Matrix4 } from 'three'

const places = [
  ['spawn', [...cove.start, -.027, -.146]],
  ['beach', [-.52, 2.38, -.53, .63]],
  ['shore', [-8.7, -3.6, .83, -.2]],
  ['shallows', [-1.06, -5.6, Math.PI + .24, -.25]],
  ['understory', [.38, 28.13, -1.97, .18]],
  ['waterfall', [10.5, 20.8, -1.862, -.143]],
]

function study(name, pose, fps, third, walk) {
  const player = new Walker([], () => {}, undefined, tide)
  player.relocate(pose)
  player.third = third
  const camera = new PerspectiveCamera(65, 1079 / 1953, .035, 1100)
  const follow = followCamera(camera, { focus: { value: new Vector4() } })
  const dt = 1 / fps, previous = new Matrix4(), nominal = new Matrix4()
  const windows = [0, 2, 5, 10].map(() => ({ frames: 0, matches: 0, wet: 0 }))
  let first = null
  for (let frame = 0; frame < fps * (walk + 20); frame++) {
    const age = (frame + 1) * dt - walk
    const time = 1.3 + (frame + 1) * dt
    player.move({ forward: age <= 0 ? 1 : 0, side: 0 }, dt, time)
    follow.update(player, time)
    camera.updateMatrixWorld()
    nominal.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (age > 0) {
      const row = windows[age <= 2 ? 0 : age <= 5 ? 1 : age <= 10 ? 2 : 3]
      row.frames++
      if (player.depth > .008) row.wet++
      if (previous.equals(nominal)) {
        row.matches++
        first ??= age
      }
    }
    previous.copy(nominal)
  }
  return { name, fps, third, walkingSeconds: walk, firstMatchSeconds: first, windows }
}

console.log('CPU study, idle windows [0–2, 2–5, 5–10, 10–20] seconds; not device timings.')
for (const [name, pose] of places) for (const fps of [30, 60]) for (const third of [false, true]) for (const walk of [0, 2])
  console.log(JSON.stringify(study(name, pose, fps, third, walk)))
