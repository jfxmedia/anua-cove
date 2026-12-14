// Exercise the actual colliders and shallow-water grids loaded by the site.
// Advance the CPU at fixed intervals without issuing 1,500 software frames.
import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
import { writeFile, mkdir } from 'node:fs/promises'
const browser = await launch()
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
  page.setDefaultTimeout(180000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 512))
  })
  await page.goto('http://127.0.0.1:3000/?start=trail&verify')
  await page.waitForFunction(() => {
    window.anua?.stop()
    return !!document.body.dataset.ready
  })
  await page.keyboard.down('w')
  const result = await page.evaluate(() => {
    const { player: p, view, read } = window.anua
    const step = 1 / 30
    const t0 = anua.t,
      colliders = {}
    for (const o of p.colliders) colliders[o.kind] = (colliders[o.kind] || 0) + 1
    const turns = [],
      path = []
    const forward = read()
    let entry = null,
      exit = null,
      t = t0
    function point() {
      return {
        elapsed: t - t0,
        x: p.x,
        z: p.z,
        eye: p.y,
        water: p.waterY,
        depth: p.depth,
        swimming: p.swimming,
        diving: p.diving,
        wetSteps: p.wetSteps,
      }
    }
    function run(n, move = forward) {
      for (let j = 0; j < Math.round(n / step); j++) {
        const swim = p.swimming
        t += step
        view.swash.update(t)
        p.move(move, step, t)
        if (!swim && p.swimming) {
          entry ??= point()
          turns.push(point())
        }
        if (swim && !p.swimming) {
          exit = point()
          turns.push(point())
        }
        if (j % 15 === 0) path.push(point())
        if (!Number.isFinite(p.x + p.z + p.y)) throw Error('Invalid body position')
      }
      return point()
    }
    const launch = point(),
      offshore = run(18)
    const still = { side: 0, forward: 0 }
    const floating = run(1, still)
    p.pitch = -0.35
    p.jump(t)
    const dive = run(2)
    p.yaw += Math.PI
    p.pitch = -0.06
    p.jump(t)
    const surface = run(2.8, still)
    const returnToLand = run(17)
    return {
      colliders,
      forward,
      launch,
      entry,
      offshore,
      floating,
      dive,
      surface,
      exit,
      returnToLand,
      turns,
      swam: p.swam,
      strokes: p.strokes,
      dives: p.dives,
      underTime: p.underTime,
      path,
    }
  })
  await page.keyboard.up('w')
  console.log({ ...result, path: undefined, turns: result.turns.length })
  await mkdir('docs/swim', { recursive: true })
  await writeFile('docs/swim/crossing.json', JSON.stringify({ ...result, errors }, null, 2))
  assert.deepEqual(errors, [])
  assert(result.colliders.rock > 10 && result.colliders.palm > 5)
  assert(result.launch.depth < 0.01 && result.offshore.z < -12 && result.floating.swimming)
  assert(result.dive.diving && result.dive.eye < result.dive.water - 0.6)
  assert(!result.surface.diving && result.surface.eye > result.surface.water + 0.06)
  assert(result.exit && !result.returnToLand.swimming && result.returnToLand.z > 2)
  assert.equal(result.turns.length, 2)
  assert(result.strokes > 0 && result.underTime > 1 && result.dives === 1)
} finally {
  await browser.close()
}
