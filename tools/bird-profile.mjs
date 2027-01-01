// Offline, unrecorded WebGPU scene. Measure the JS work separately from
// drawing, sound, the shore solver, and the sight-line probes below.
import { resolve, sep } from 'node:path'
import { launchGpu } from './browser.mjs'
import { trailStart } from '../src/mountain.js'

const stations = [
  ['cove', -5.83, 2.27, -0.888, -0.292],
  ['sand', -2.3, 5.95, 0, -0.53],
  ['creek', 5.12, 6.67, 3.055, -0.296],
  ['fig', ...trailStart(243, -1.58, 0.18)],
  ['upper', ...trailStart(622, -0.993, 0.406)],
  ['posts', -2.54, 0.68, -0.368, -0.068],
]
const browser = await launchGpu()
try {
  const root = resolve('dist')
  const url = 'http://127.0.0.1:45872'
  const page = await browser.newPage({ viewport: { width: 480, height: 288 } })
  page.setDefaultTimeout(180000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', r => {
    const { origin, pathname } = new URL(r.request().url())
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (origin !== url || !file.startsWith(root + sep)) return r.abort()
    return r.fulfill({ path: file })
  })
  await page.addInitScript(() => {
    new MutationObserver((_, watcher) => {
      if (!document.body?.dataset.ready) return
      watcher.disconnect()
      window.anua.stop()
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
  })
  await page.goto(url + '/?verify&stats=0')
  await page.waitForFunction(() => document.body.dataset.ready)
  for (const station of stations) {
    const result = await page.evaluate(profile, station)
    if (errors.length) throw Error(errors.join('\n'))
    console.log('Birds', JSON.stringify(result))
  }
} finally {
  await browser.close()
}

async function profile([place, x, z, yaw, pitch]) {
  const { view, player, renderer } = window.anua
  const { grackle, sanderlings, riverBirds, canopyBirds, seabirds, swash, camera } = view
  const groups = [grackle, sanderlings, riverBirds, canopyBirds, seabirds]
  const hour = 8.5, start = 2.22, hz = 30
  view.senses.reset()
  for (const g of groups) g.reset()
  window.anua.frame(x, z, yaw, pitch, start, hour)
  await renderer.settle()
  const eye = camera.position.clone(), p = eye.clone(), ndc = eye.clone()
  const h = grackle.habitat
  const dist = eye.distanceTo.bind(eye)
  const sand = place === 'cove' || place === 'sand' || place === 'posts'
  let perception = 0
  const costs = [], sums = groups.map(() => 0), sightings = {}
  const world = grackle.rig.root.parent
  const batches = world.children.filter(m => m.isInstancedMesh &&
    /^(Sanderling|Creek bird|Canopy bird|Seabird) /.test(m.name))
  const sandParts = batches.filter(m => m.name.startsWith('Sanderling '))
  const versions = batches.map(m => m.instanceMatrix.version)
  const colours = batches.map(m => m.instanceColor.version)
  let transforms = 0, tints = 0, samples = 0
  // Approximate apparent body length in degrees. Include only planted
  // obstacles that have a gameplay proxy. No pixel or texture readback.
  const sizes = { grackle: 0.25, sanderling: 0.18, tanager: 0.16, trogon: 0.25,
    kingfisher: 0.2, kiskadee: 0.22, pelican: 1.15, frigatebird: 1.05 }
  function scan(t) {
    const seen = new Set(), near = new Set(), screened = new Set()
    const onSand = sandParts.some(m => m.visible)
    for (const g of groups) for (const b of g.birds) {
      // An inactive shore sensor has no birds on the wet strip.
      if (g === sanderlings && !onSand) continue
      const s = g === grackle ? 'grackle' : g === sanderlings ? 'sanderling' : b.species
      const row = sightings[s] ??= { nearby: 0, inView: 0, below: 0, above: 0 }
      const source = g === grackle ? b.position : b
      p.set(source.x, source.y + (s === 'frigatebird' ? 0 : sizes[s] * 0.39), source.z)
      const d = dist(p)
      if (!(d > 0 && sizes[s] / d >= 0.006)) continue
      near.add(s)
      ndc.copy(p).project(camera)
      if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1 || ndc.z < -1 || ndc.z > 1) continue
      let clear = true
      for (let a = 0.18; a < d - 0.14; a += 0.18) {
        ndc.lerpVectors(eye, p, a / d)
        if (h.surface(ndc.x, ndc.z) > ndc.y || h.blocked(ndc.x, ndc.y, ndc.z)) {
          clear = false
          break
        }
      }
      if (!clear || h.canopy?.occluded(eye, p, t)) continue
      row[p.y > eye.y ? 'above' : 'below']++
      seen.add(s)
      if (g === canopyBirds && canopyBirds.visible?.(eye, p)) screened.add(s)
    }
    for (const key of seen) sightings[key].inView++
    for (const key of screened) {
      const row = sightings[key]
      row.throughCrowns = (row.throughCrowns ?? 0) + 1
    }
    for (const key of near) sightings[key].nearby++
    samples++
  }
  for (let i = 1; i <= hz * 60; i++) {
    const t = start + i / hz
    if (sand) swash.sand.advance(t)
    view.updateAtmosphere(t, hour)
    const first = performance.now()
    view.senses.step(t)
    let then = performance.now()
    if (i > hz * 5) perception += then - first
    for (let k = 0; k < groups.length; k++) {
      groups[k].step(t, player, hour)
      const end = performance.now()
      if (i > hz * 5) sums[k] += end - then
      then = end
    }
    if (i > hz * 5) {
      costs.push(then - first)
      for (let j = 0; j < batches.length; j++) {
        const v = batches[j].instanceMatrix.version
        if (v !== versions[j]) transforms++
        versions[j] = v
        const c = batches[j].instanceColor.version
        if (c !== colours[j]) tints++
        colours[j] = c
      }
    }
    if (i % (hz / 2) === 0) scan(t)
  }
  costs.sort((a, b) => a - b)
  const average = total => +(total / costs.length).toFixed(3)
  return { place, mean: average(sums.reduce((a, b) => a + b, perception)), perception: average(perception),
    p95: +costs[Math.floor(0.95 * costs.length)].toFixed(2), groups: sums.map(average),
    writes: average(transforms), tints: average(tints), samples, sightings }
}
