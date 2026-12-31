import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector3, Matrix4 } from 'three'
import { motionTag } from '../gpu/motion-inputs.js'
import { canopyFlock } from '../src/canopy-flock.js'
import { createCanopyBirds } from '../src/canopy-birds.js'

const observer = { x: -13, y: 1.62, z: 2, vx: 0, vz: 0 }
const dt = 1 / 60
function habitat() {
  function sites(species, start) {
    return Array.from({ length: 18 }, (_, i) => {
      const twig = Math.floor(i / 2)
      return { x: start + 7 * (twig % 3) + 0.24 * (i % 2), z: 9 * Math.floor(twig / 3),
        y: 4 + (twig % 3), yaw: 1, slope: 0.02, cover: (twig % 3) / 2, species,
        twig: twig + 1, tree: species + twig, fig: species === 'tanager' }
    })
  }
  return { tanager: sites('tanager', 0), trogon: sites('trogon', 420),
    clear: () => true, visible: () => true }
}

test('two pairs travel separately, hop, hunt, feed, and leave each other room', () => {
  const flock = canopyFlock(habitat())
  const visited = flock.birds.map(() => new Set())
  const meals = new Map()
  for (let i = 0; i < 280 * 60; i++) {
    const t = i * dt
    flock.step(t, dt, observer, 8)
    for (const b of flock.birds) {
      assert(Number.isFinite(b.x + b.y + b.z + b.yaw + b.air + b.open + b.gape))
      visited[b.id].add(b.site)
      const mate = flock.birds[b.id ^ 1]
      assert.notEqual(b.flight?.to ?? b.site, mate.flight?.to ?? mate.site)
      if (b.carry === 'fig' && b.state === 'feed') {
        assert.equal(flock.crop.ripeness(b.site, t), 0)
        meals.set(b.site, t)
      }
      if (b.state === 'hop') assert(b.small && b.flight.to.twig === b.site.twig)
      if (b.state === 'hunt' && !b.carry) assert(b.insect && !b.small)
    }
  }
  const totals = key => flock.birds.reduce((sum, b) => sum + b.events[key], 0)
  assert(visited.every(sites => sites.size >= 3))
  assert(totals('strikes') && totals('hops') && totals('figs') && totals('swallowed'))
  const [site, t] = [...meals][0]
  assert.equal(flock.crop.ripeness(site, t), 0)
  assert(flock.crop.ripeness(site, t + 360) > 0.75)
})

test('a nearby partner inspects another fruit after seeing a pluck through a gap', () => {
  for (const visible of [false, true]) {
    const h = habitat()
    h.visible = () => visible
    const [a, b, c] = h.tanager
    b.x = 1.5
    c.fig = false
    h.tanager = [a, b, c]
    const flock = canopyFlock(h)
    const [finder, mate] = flock.birds
    Object.assign(finder, a, { site: a, next: 0 })
    Object.assign(mate, c, { site: c, next: 60 })
    let target
    for (let i = 0; i < 2 * 60; i++) {
      flock.step(i / 60, dt, observer, 8)
      if (mate.flight) target = mate.flight.to
    }
    assert.equal(finder.events.figs, 1)
    assert.equal(target, visible ? b : undefined)
  }
})

test('a closing walker starts a staggered escape and a solid obstruction vetoes the flight', () => {
  const h = habitat()
  const flock = canopyFlock(h)
  const [bird, mate] = flock.birds
  const walker = { x: bird.x - 8, y: 1.62, z: bird.z, vx: 3.7, vz: 0 }
  h.visible = () => false
  flock.step(0, dt, walker, 8)
  assert.equal(bird.state, 'watch')
  h.visible = () => true
  h.clear = () => false
  flock.step(0.2, dt, walker, 8)
  assert.equal(bird.events.alarms, 1)
  assert.equal(bird.state, 'watch')
  assert(mate.alertAt > 0.2 && mate.alertAt < 1)
  h.clear = () => true
  for (let i = 13; i <= 70; i++) flock.step(i * dt, dt, walker, 8)
  assert(bird.flight && bird.air > 0 && bird.avoidUntil > 30)
  assert(Math.hypot(bird.flight.to.x - walker.x, bird.flight.to.z - walker.z) > 8)
  assert.notEqual(bird.flight.to, mate.flight?.to)
})

test('fixed steps replay through a pause, distant ranges sleep and night stops calls', () => {
  const world = new Scene()
  const flock = createCanopyBirds(world, {}, habitat())
  const snapshot = () => flock.birds.map(b => [b.x, b.y, b.z, b.state, b.phase, b.events.moves])
  function replay(hz) {
    flock.reset()
    for (let i = 0; i <= 16 * hz; i++) flock.step(i / hz, observer, 8.5)
    return snapshot()
  }
  const prior = replay(30)
  assert.deepEqual(replay(60), prior)
  flock.step(16, observer, 8.5)
  assert.deepEqual(snapshot(), prior)
  assert(world.children.some(m => m.visible))
  for (const m of world.children) {
    assert.equal(motionTag(m), 0)
    assert.equal(m.material.vertexShader, m.material.sunPass.vertexShader)
    if (!m.visible) continue
    assert(m.instanceMatrix.array.every(Number.isFinite))
    assert(m.instanceColor.array.every(Number.isFinite))
    assert(m.boundingSphere.radius < 26)
  }
  flock.step(16.1, { ...observer, x: 182 }, 9)
  assert(world.children.every(m => !m.visible))
  assert(flock.birds.every(b => !b.voice))
  flock.step(25, { ...observer, x: 425 }, 21)
  assert(flock.birds.every(b => b.state === 'sleep' && b.blink === 1 && !b.voice))
  assert(world.children.some(m => m.visible))
  const m = world.getObjectByName('Canopy bird Mantle')
  assert.equal(m.visible, false)
  flock.reset()
  assert(world.children.every(m => !m.visible))
})

test('an attached fig leaves the branch once and stays picked on returning', () => {
  const world = new Scene(), h = habitat()
  const flock = createCanopyBirds(world, {}, h)
  const figs = world.getObjectByName('Ripe figs'), matrix = new Matrix4()
  function nearest(site) {
    const p = new Vector3()
    let d = Infinity
    for (let i = 0; i < figs.count; i++) {
      figs.getMatrixAt(i, matrix)
      d = Math.min(d, p.setFromMatrixPosition(matrix).distanceTo(site))
    }
    return d
  }
  let site, t
  for (let i = 0; i < 1200; i++) {
    t = i * dt
    flock.step(t, observer, 8.5)
    const feeding = flock.birds.find(b => b.carry === 'fig')
    if (!feeding) continue
    site = feeding.site
    assert(nearest(site) < 0.064)
    break
  }
  assert(site)
  for (let i = 1; i <= 60; i++) flock.step(t + i * dt, observer, 8.5)
  assert(nearest(site) > 0.13)
  flock.step(t + 1.1, { ...observer, x: 187 }, 8.5)
  flock.step(t + 2, observer, 8.5)
  assert(nearest(site) > 0.13)
})
