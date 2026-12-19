// Open an actual isolated Chromium --app window. Only the OS identifier
// is emulated. SwiftShader verifies the render path, not adapter performance.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer } from 'node:http'
import { checkWaveInput, replayRock } from './wave-input-check.mjs'
import { covePose } from './cove-start.mjs'
import { chromium } from 'playwright-core'

const dir = resolve('dist')
const expected = (await readFile(dir + '/index.html', 'utf8')).match(/id="version">([^<]+)</)[1]
const out = 'captures/pc'
await mkdir(out, { recursive: true })
const bootstrap = createServer((_, res) => res.end('<!doctype html>'))
await new Promise((done) => bootstrap.listen(0, '127.0.0.1', done))
const origin = 'http://127.0.0.1:' + bootstrap.address().port
const app = await chromium
  .launchPersistentContext('', {
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    headless: true,
    viewport: null,
    ignoreDefaultArgs: ['about:blank'],
    args: [
      '--app=' + origin + '/',
      '--window-size=720,432',
      '--force-high-performance-gpu',
      '--enable-unsafe-webgpu',
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      '--enable-features=Vulkan',
      '--use-vulkan=swiftshader',
      '--disable-dev-shm-usage',
    ],
  })
  .finally(() => bootstrap.close())
try {
  const [page] = app.pages()
  page.setDefaultTimeout(200000)
  const errors = [],
    visits = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 250))
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    const path = resolve(dir, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''))
    if (url.origin !== origin || !path.startsWith(dir + '/') || url.pathname.startsWith('/api/')) {
      errors.push(url.pathname)
      return route.abort()
    }
    if (route.request().isNavigationRequest()) visits.push(url.pathname)
    return route.fulfill({ path })
  })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { value: 'Win32' })
    if (location.pathname !== '/pc/') return
    if (location.search.includes('unavailable')) {
      Object.defineProperty(navigator, 'gpu', { value: undefined })
      return
    }
    const original = navigator.gpu.requestAdapter.bind(navigator.gpu)
    navigator.gpu.requestAdapter = (options) => {
      window.preference = options?.powerPreference
      return original(options)
    }
    // Enable the inspection API only after the unmodified legacy launch.
    history.replaceState(null, '', '/pc/?verify')
    new MutationObserver(() => {
      if (document.body?.dataset.ready) window.anua.stop()
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
  })
  assert(await page.evaluate(() => matchMedia('(display-mode: standalone)').matches))
  await page.goto(origin + '/', { waitUntil: 'commit' })
  await page.waitForURL('**/pc/**')
  await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'))
  assert.equal(await page.getAttribute('body', 'data-ready'), 'true', await page.locator('#state').textContent())
  assert.deepEqual(visits, ['/', '/pc/'])
  assert.equal(await page.locator('#waterBar').count(), 0)
  assert(await page.locator('#waterCompare').isHidden())
  assert.deepEqual(errors, [])
  const game = await page.evaluate(() => ({
    api: document.querySelector('#resolution').textContent,
    version: document.querySelector('#version').textContent,
    preference: window.preference,
    enhanced: anua.study.active,
    driver: anua.driver,
    start: document.querySelector('#waterView').value,
    pose: [anua.player.x, anua.player.z, anua.player.yaw, anua.player.pitch],
    time: document.querySelector('#time').textContent,
    third: anua.player.third,
  }))
  console.log('Windows app launch', game)
  assert.match(game.api, /WebGPU/)
  assert.equal(game.preference, 'high-performance')
  assert.equal(game.version, expected)
  assert.equal(game.start, 'cove')
  assert.equal(game.time, '12:00')
  assert.deepEqual(game.pose, covePose)
  assert.equal(game.third, false)
  assert(game.enhanced)
  await page.screenshot({ path: out + '/launch.png' })
  await checkWaveInput(page, false)
  if (process.env.ROCK_REPLAY) await replayRock(page, out, process.env.ROCK_REPLAY === 'ledge')
  await page.goto(origin + '/pc/?unavailable', { waitUntil: 'commit' })
  await page.waitForSelector('#state a')
  assert.match(await page.locator('#state').textContent(), /needs WebGPU/)
  assert.deepEqual(visits, ['/', '/pc/', '/pc/'])
  assert.deepEqual(errors, [])
  console.log('Unsupported adapter stays on the PC route and offers retry')
} finally {
  await app.close()
}
