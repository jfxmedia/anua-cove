// Verify a fresh launch and a genuine browser reload after moving and changing cameras.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { launchGpu } from './browser.mjs'
import { land } from '../src/coast.js'
import { covePose } from './cove-start.mjs'
const remote = process.env.COVE_URL
const base = remote || 'http://127.0.0.1:3000/'
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const browser = await launchGpu(remote && proxy ? ['--proxy-server=' + new URL(proxy).origin] : [])
const root = 'captures/start'
const label = remote ? 'public' : 'local'
const errors = []
const report = { base, browser: browser.version(), errors }
try {
  await mkdir(root, { recursive: true })
  const touch = !!remote
  const page = await browser.newPage({
    viewport: touch ? { width: 394, height: 713 } : { width: 864, height: 486 },
    isMobile: touch,
    hasTouch: touch,
  })
  page.setDefaultTimeout(190000)
  assert.equal((await page.context().cookies()).length, 0)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 320))
  })
  // A reload may revalidate assets using the browser's HTTP cache.
  report.revalidatedAssets = 0
  page.on('requestfailed', (r) => errors.push([r.url(), r.failure()?.errorText]))
  page.on('response', (r) => {
    if (r.status() === 304) report.revalidatedAssets++
    else if (!r.ok()) errors.push([r.status(), r.url()])
  })
  const url = base + '?verify'
  const state = () =>
    page.evaluate(() => {
      const { player: p, view, renderer } = anua
      const canvas = renderer.domElement
      return {
        pos: [p.x, p.y, p.z],
        angles: [p.yaw, p.pitch],
        time: document.getElementById('time').textContent,
        eye: view.camera.position.toArray(),
        third: p.third,
        firstSelected: document.getElementById('firstPerson').getAttribute('aria-pressed'),
        size: [canvas.width, canvas.height],
        webgpu: renderer.isAnuaGPU,
      }
    })
  for (const step of ['launch', 'reload']) {
    const response = step === 'launch' ? await page.goto(url) : await page.reload()
    assert.equal(response.status(), 200)
    assert.equal(page.url(), url)
    assert((await response.body()).equals(await readFile('dist/index.html')))
    await page.waitForFunction(() => {
      window.anua?.stop()
      return document.body.dataset.ready === 'true'
    })
    const data = (report[step] = await state())
    console.log(step, data)
    const [x, z, yaw, pitch] = covePose
    assert.deepEqual(data.pos, [x, land(x, z) + 1.62, z])
    assert.deepEqual(data.angles, [yaw, pitch])
    assert.equal(data.time, '08:30')
    assert.deepEqual(data.eye, data.pos)
    assert.equal(data.webgpu, true)
    assert.equal(data.third, false)
    assert.equal(data.firstSelected, 'true')
    if (step === 'reload') break
    await page.screenshot({ path: root + '/' + label + '.png' })
    if (touch) {
      await page.locator('#gear').tap()
      await page.locator('#settings').tap()
      await page.tap('#islandTab')
      await page.locator('#thirdPerson').tap()
      await page.locator('#dismiss').tap()
    } else await page.keyboard.press('v')
    await page.keyboard.down('w')
    await page.evaluate(() => anua.advance(0.42))
    await page.keyboard.up('w')
    const changed = (report.changed = await state())
    console.log('changed', changed)
    const forward = (x - changed.pos[0]) * Math.sin(yaw) + (z - changed.pos[2]) * Math.cos(yaw)
    assert(changed.third && forward > 0.5)
    assert.notDeepEqual(changed.eye, changed.pos)
    assert.equal(changed.firstSelected, 'false')
    assert.equal(changed.webgpu, true)
  }
  assert.deepEqual(errors, [])
  await writeFile(root + '/' + label + '.json', JSON.stringify(report, null, 2))
} finally {
  await browser.close()
}
