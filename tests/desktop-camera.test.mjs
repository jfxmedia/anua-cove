import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { PerspectiveCamera, Vector3, Vector4 } from 'three'
import { followCamera, freeCamera } from '../src/camera.js'
import { wheelSteps } from '../src/input.js'
import { Walker } from '../src/physics.js'
import { fallsView } from '../src/jungle-creek.js'
import { trailStart } from '../src/mountain.js'
import { lightField } from '../src/light-field.js'
import { desktopInstall } from '../src/desktop-install.js'

function scene() {
  const camera = new PerspectiveCamera(64, 16 / 9, 0.035, 425)
  const follow = followCamera(camera, { focus: { value: new Vector4() } })
  const p = new Walker([], () => {})
  p.yaw = 0
  p.pitch = -0.3
  let t = 0
  const tick = (dt = 1 / 60) => follow.update(p, (t += dt))
  tick()
  return { p, camera, follow, tick }
}

test('mouse and trackpad zoom smoothly with no input captured from browser shortcuts', () => {
  assert.equal(wheelSteps({ deltaMode: 1, deltaY: 3 }), 1)
  assert.equal(wheelSteps({ deltaMode: 2, deltaY: -1 }), -2)
  assert.equal(wheelSteps({ deltaY: -100 }), -1)
  assert.equal(wheelSteps({ deltaY: 2.5 }), 0.025)
  assert.equal(wheelSteps({ deltaY: 1200 }), 3)
  assert.equal(wheelSteps({ deltaX: 12, deltaY: 2 }), 0)
  for (const key of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey'])
    assert.equal(wheelSteps({ [key]: true, deltaY: 100 }), 0)
})
test('first-person zoom stays in place, each camera remembers its zoom and reset restores both', () => {
  const { p, camera, follow, tick } = scene()
  const eye = camera.position.clone()
  const oldFov = camera.getEffectiveFOV()
  follow.zoom(-2, false)
  tick()
  const initial = camera.getEffectiveFOV()
  assert(initial < oldFov)
  tick(1)
  const lens = camera.zoom
  assert(camera.getEffectiveFOV() < initial)
  assert(camera.position.equals(eye))
  p.third = true
  tick()
  assert.equal(camera.zoom, 1)
  const normal = camera.position.clone()
  follow.zoom(-4, true)
  tick(1)
  assert(camera.position.distanceTo(eye) < normal.distanceTo(eye))
  const near = camera.position.clone()
  p.third = false
  tick()
  assert.equal(camera.zoom, lens)
  assert(camera.position.equals(eye))
  follow.zoom(100, false)
  tick(1)
  assert(camera.getEffectiveFOV() > oldFov && camera.getEffectiveFOV() < 81)
  p.third = true
  tick()
  assert(camera.position.equals(near))
  follow.reset()
  tick()
  assert(camera.position.equals(normal))
  p.third = false
  tick()
  assert.equal(camera.zoom, 1)
})
test('third person at maximum zoom out retracts on a new obstruction and eases out again', () => {
  const { p, camera, follow, tick } = scene()
  p.third = true
  follow.zoom(100, true)
  tick(1)
  const far = camera.position.z
  assert(far - p.z > 5 && far - p.z < 6.3)
  p.colliders.push({ kind: 'rock', x: p.x + 0.3, z: p.z + 3.8, rx: 0.48, rz: 0.4, top: p.y + 3, a: 0.5 })
  tick()
  const short = camera.position.z
  assert(short - p.z < 3.3 && short - p.z > 2.6)
  p.colliders.length = 0
  tick()
  assert(camera.position.z > short && camera.position.z < far - 0.5)
  for (let i = 0; i < 120; i++) tick()
  assert(Math.abs(camera.position.z - far) < 0.001)
})
test('a location change snaps the camera to ground, keeping the lens and stones in the world', () => {
  const { p, camera, follow, tick } = scene()
  follow.zoom(-2, false)
  tick(1)
  const lens = camera.zoom
  p.third = true
  tick()
  p.drop()
  const pebble = p.pebble
  assert(pebble)
  Object.assign(p, { vx: 3, vy: -2, airborne: true, support: {}, climb: {}, swimming: true, diving: true })
  p.relocate(trailStart(-1))
  follow.cut()
  tick()
  assert(p.third && p.y === 119.62 && Math.abs(camera.position.y - p.y) < 1)
  assert(!p.support && !p.climb && !p.airborne && !p.swimming && !p.diving)
  assert.equal(Math.hypot(p.vx, p.vy, p.vz), 0)
  assert.equal(p.pebble, pebble)
  p.pebble = null
  p.lodgedStone = pebble
  p.relocate(fallsView)
  follow.cut()
  tick()
  assert(Math.abs(camera.position.y - p.y) < 1)
  assert.equal(p.lodgedStone, pebble)
  p.third = false
  tick()
  assert.equal(camera.zoom, lens)
  p.reset()
  assert.equal(p.lodgedStone, null)
})
test('the lighting pass uses inverse projected extents at every zoom level without resizing', () => {
  const { camera, follow, tick } = scene()
  const light = lightField({ sun: { value: new Vector3(0, 1, 0) } }, {}, false)
  const renderer = {
    setRenderTarget() {},
    render(scene, camera) {
      const tan = scene.children[0].material.uniforms.tanFov.value
      const p = camera.projectionMatrix.elements
      assert.equal(tan.x, 1 / p[0])
      assert.equal(tan.y, 1 / p[5])
    },
  }
  light.resize(640, 360)
  for (const t of [1, 2, 3, 4]) {
    follow.zoom(-1, false)
    tick(0.125)
    light.render(renderer, camera, t / 60)
  }
  light.dispose()
})
test('all gameplay buttons are icon only and named for accessibility', async () => {
  const html = (await readFile('index.html', 'utf8')).split('<section id="panel"')[0]
  const buttons = [...html.matchAll(/<button\b([^>]+)>([\s\S]*?)<\/button>/g)]
  assert.equal(buttons.length, 21)
  assert.match(html, /id="freeLook"[^>]+aria-label="Free Look"[^>]+aria-keyshortcuts="O"[^>]+aria-pressed="false"/)
  assert.match(html, /id="nextView"[^>]+aria-keyshortcuts="N"/)
  assert.match(html, /id="gear"[^>]+aria-controls="quick" aria-expanded="false"/)
  assert.match(html, /id="quick"[^>]+ inert>/)
  assert.match(html, /id="run"[^>]+aria-pressed="false"/)
  assert.match(html, /id="quickGI"[^>]+aria-label="Global illumination"[^>]+aria-pressed="false"/)
  assert.match(html, /id="quickResolution"[^>]+aria-pressed="false"/)
  assert.doesNotMatch(html, /class="wordmark"|id="version"/)
  assert.equal(buttons.filter(([_, attrs]) => attrs.includes('id="bigWave"')).length, 1)
  assert.equal(buttons.filter(([_, attrs]) => attrs.includes('id="gi"')).length, 1)
  for (const [, attributes, body] of buttons) {
    assert.match(attributes, /aria-label="[^"]+"/)
    assert.doesNotMatch(attributes, /\btitle=/)
    assert.match(body, /<svg/)
    assert.equal(body.replace(/<[^>]*>/g, '').trim(), '')
  }
  assert.doesNotMatch(html, /<kbd|id="(?:tip|touchTip|note|hint)"/)
})
test('installed game opens the canonical production root with complete, legible manifest icons', async () => {
  const manifest = JSON.parse(await readFile('public/app.webmanifest', 'utf8'))
  assert.equal(manifest.display, 'standalone')
  for (const key of ['start_url', 'scope', 'id']) assert.equal(manifest[key], '/')
  assert.deepEqual(
    manifest.icons.slice(0, 2).map((i) => i.sizes),
    ['192x192', '512x512'],
  )
  for (const field of manifest.icons) {
    const { info, data } = await sharp('public' + field.src)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.equal(info.width + 'x' + info.height, field.sizes)
    let lightPixels = 0
    for (let i = 0; i < data.length; i += 4) if (data[i] > 220 && data[i + 3] > 240) lightPixels++
    assert(lightPixels > info.width * info.height * 0.05)
  }
})
test('an install button requires a fresh browser offer and prompts only on a click', async () => {
  const host = new EventTarget()
  host.matchMedia = () => ({ matches: false })
  let count = 0
  const button = { hidden: true }
  desktopInstall(host, button)
  const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
    prompt: async () => {
      count++
    },
  })
  host.dispatchEvent(offer)
  assert.equal(count, 0)
  assert.equal(button.hidden, false)
  await button.onclick()
  await button.onclick()
  assert.equal(count, 1)
  assert(button.hidden)
  host.dispatchEvent(offer)
  host.dispatchEvent(new Event('appinstalled'))
  assert(button.hidden)
})

test('live and paused flight share the lens, dolly, tilt and movement without sharing clocks', () => {
  const { p, camera, tick } = scene()
  for (const third of [false, true]) {
    p.third = third
    tick()
    const live = freeCamera(camera, third, true)
    const still = freeCamera(camera, third)
    assert.equal(live.paused, false)
    assert.equal(still.paused, true)
    for (const lens of [live, still]) {
      lens.dolly = -0.7
      lens.move({ forward: 1, side: -0.4, fast: true }, 0.3, 0.04)
    }
    for (const key of ['x', 'y', 'z', 'pitch', 'yaw']) assert.equal(live[key], still[key])
  }
})

test('paused flight moves independently in 3D and leaves both follow views intact', () => {
  const { p, camera, follow, tick } = scene()
  for (const third of [false, true]) {
    p.third = third
    tick()
    const eye = camera.position.clone()
    const flight = freeCamera(camera, third)
    assert.equal(flight.z > p.z, true)
    const idle = { forward: 0, side: 0 }
    assert(flight.move(idle, 0, 0))
    assert(!flight.move(idle, 0, 1))
    const { x, y, z } = flight
    flight.pitch = 0
    flight.move({ forward: 1, side: 1 }, 1, 1)
    assert.deepEqual([flight.x, flight.y, flight.z], [x + 4, y + 4, z - 4])
    flight.move({ ...idle, fast: true }, -1, 1)
    assert(flight.y < y - 10)
    flight.pitch = Math.PI / 2
    flight.dolly = 3
    const before = flight.y
    flight.move(idle, 0, 0)
    assert.equal(flight.y, before + 3)
    assert(!flight.move(idle, 0, 1))
    camera.position.copy(flight)
    follow.update(p, 2 / 60)
    assert(camera.position.equals(eye))
  }
})
