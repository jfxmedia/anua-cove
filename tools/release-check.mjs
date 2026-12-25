// Read-only, signed-out check of the public Worker against the numbered build.
// Run with node --use-system-ca --use-env-proxy tools/release-check.mjs.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { launchGpu } from './browser.mjs'
import { publishedCount } from './versions.mjs'
import { covePose } from './cove-start.mjs'

const origin = 'https://anua-cove.jesf777.workers.dev'
const root = await readFile('dist/index.html')
const release = publishedCount(root.toString())
const pages = ['/', '/pc/', '/gpu/', '/water/', '/inlet/']
const paths = (await readdir('dist', { recursive: true }))
  .filter((f) => /^(gpu|inlet|assets)[/\\](app-|island-|index-).+\.(js|css|json)$/.test(f))
  .map((f) => '/' + f.replaceAll('\\', '/'))
assert.equal(paths.length, 5)
await Promise.all([...pages, ...paths, '/app.webmanifest'].map(async (path) => {
  const expected = await readFile('dist' + path + (path.endsWith('/') ? 'index.html' : ''))
  const response = await fetch(origin + path, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(45000),
  })
  assert.equal(response.status, 200, path)
  const live = Buffer.from(await response.arrayBuffer())
  assert(live.equals(expected), 'Unexpected public bytes for ' + path)
  if (path.endsWith('/')) assert.equal(publishedCount(live.toString()), release, path)
}))
console.log('Verified all five pages, both game bundles, shaders, CSS and manifest')

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy
const browser = await launchGpu(proxy ? ['--proxy-server=' + new URL(proxy).origin] : [])
try {
  for (const path of ['/', '/pc/', '/water/', '/gpu/']) {
    const touch = path === '/' || path === '/water/'
    const legacy = path === '/water/' || path === '/gpu/'
    const page = await browser.newPage({
      isMobile: touch,
      hasTouch: touch,
      viewport: touch ? { width: 360, height: 640 } : { width: 640, height: 360 },
    })
    const errors = []
    page.setDefaultTimeout(180000)
    assert.deepEqual(await page.context().cookies(), [])
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 250))
    })
    page.on('requestfailed', (r) => errors.push(r.failure()?.errorText))
    page.on('response', (r) => {
      const u = new URL(r.url())
      if (!r.ok() || u.origin !== origin || u.pathname.startsWith('/api/')) errors.push(u.pathname)
    })
    // The inspection API bypasses saved settings. Check the old bookmarks
    // as a returning player with a previously saved evening clock instead.
    if (legacy) {
      await page.addInitScript(() => {
        localStorage.setItem('anua.cove.clock.1', String(Date.now() - 17.75 * 900000))
        const observer = new MutationObserver(() => {
          if (!document.body?.dataset.ready) return
          observer.disconnect()
          window.opening = {
            view: document.getElementById('waterView').value,
            time: document.getElementById('time').textContent,
            first: document.getElementById('firstPerson').getAttribute('aria-pressed'),
          }
        })
        observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
      })
    }
    const url = origin + path + (legacy ? '' : '?verify')
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' })
    assert.equal(response.status(), 200)
    assert.equal(page.url(), url)
    assert((await response.body()).equals(await readFile('dist' + path + 'index.html')))
    await page.waitForFunction(() => {
      window.anua?.stop()
      return document.body.dataset.ready || document.querySelector('#state a')
    })
    assert.equal(await page.getAttribute('body', 'data-ready'), 'true', await page.locator('#state').textContent())
    if (legacy) {
      assert.deepEqual(await page.evaluate(() => window.opening), {
        view: 'cove',
        time: '12:00',
        first: 'true',
      })
      assert.deepEqual(errors, [])
      console.log('Returning player beach launch passed', path)
      await page.close()
      continue
    }
    const game = await page.evaluate(async () => {
      const { renderer, study, player, view } = anua
      await renderer.settle()
      return {
        webgpu: renderer.isAnuaGPU,
        wind: study.waves.dispatches > 0,
        enhanced: study.active,
        touch: document.body.classList.contains('touch'),
        start: [player.x, player.z, player.yaw, player.pitch, player.third],
        time: document.getElementById('time').textContent,
        gi: view.indirect.mode,
      }
    })
    assert.deepEqual(game, {
      webgpu: true,
      wind: true,
      enhanced: true,
      touch,
      start: [...covePose, false],
      time: '12:00',
      gi: 'off',
    })
    assert.deepEqual(errors, [])
    console.log('Signed-out WebGPU beach launch passed', path)
    await page.close()
  }
} finally {
  await browser.close()
}
