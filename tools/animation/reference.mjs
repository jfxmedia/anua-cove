// Capture the analytic solution without loading the baked clips. Both systems
// use the physics stroke clock (normal speed 40 samples/sec for 1.6 seconds).
import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Walker } from '../../src/physics.js'
import { traveler } from '../../src/traveler.js'

const buffer = await readFile('public/assets/traveler.glb')
const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(buffer).buffer, '')
const fromGame = process.argv.includes('--from-game')
const strokes = fromGame
  ? (await new GLTFLoader().parseAsync(
      Uint8Array.from(await readFile('public/assets/strokes.glb')).buffer,
      '',
    )).animations
  : undefined
const reference = {}
for (const deep of [0, 1]) {
  const p = new Walker(
    [],
    () => {},
    () => {},
    () => 0,
  )
  Object.assign(p, {
    x: 0,
    z: -18,
    heading: 0,
    yaw: 0,
    pitch: 0,
    waterY: 0,
    swimming: true,
    effort: 1,
    swimBlend: 1,
    depth: 3,
    submersion: deep,
    diving: !!deep,
    y: deep ? -1.36 : 0.18,
    swimTilt: deep ? -1.51 : -1.38,
  })
  const { actor, update } = traveler(
    new T.Scene(),
    { material: () => new T.MeshBasicMaterial() },
    { traveler: scene, strokes },
    { soles: { value: new T.Vector4() } },
  )
  const bones = []
  actor.traverse((o) => {
    if (o.isBone) bones.push(o)
  })
  const poses = (reference[deep ? 'Dive' : 'Surface'] = [])
  for (let i = 0; i <= 64; i++) {
    p.stroke = i / 64
    update(p, p.stroke * 1.6, true)
    const rotation = {},
      check = {}
    for (const b of bones) {
      rotation[b.name] = b.quaternion.toArray()
      check[b.name] = b
        .getWorldPosition(new T.Vector3())
        .sub(new T.Vector3(0, 0, p.z))
        .toArray()
    }
    poses.push({
      position: actor.position
        .clone()
        .sub(new T.Vector3(0, 0, p.z))
        .toArray(),
      orientation: actor.quaternion.toArray(),
      rotation,
      check,
    })
  }
}
process.stdout.write(JSON.stringify({ fromGame, reference }))
