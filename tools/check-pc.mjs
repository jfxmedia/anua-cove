// Open an actual isolated Chromium --app window. Only the OS identifier
// is emulated. SwiftShader verifies the render path, not adapter performance.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createServer } from 'node:http'
import { checkWaveInput, replayRock } from './wave-input-check.mjs'
import { checkBreakers } from './breaker-check.mjs'
import { historySlots, portablePatchLimit } from '../gpu/breaker-kernel.js'
import { covePose } from './cove-start.mjs'
import { chromium } from 'playwright-core'

const launcher = await readFile('tools/windows/Anua Cove.cmd', 'utf8')
const routePath = new URL(launcher.match(/--app="([^"]+)"/)[1]).pathname
assert.equal(routePath, '/pc/')
const dir = resolve('dist')
const expected = (await readFile(dir + '/index.html', 'utf8')).match(/id="version">([^<]+)</)[1]
const fallback = process.env.PC_FALLBACK === '1'
const out = fallback ? 'captures/pc-fallback' : 'captures/pc'
const previews = process.env.PREVIEWS === '1'
if (previews) await mkdir(out, { recursive: true })
const bootstrap = createServer((_, res) => res.end('<!doctype html>'))
await new Promise((done) => bootstrap.listen(0, '127.0.0.1', done))
const origin = 'http://127.0.0.1:' + bootstrap.address().port
const app = await chromium
  .launchPersistentContext('', {
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    headless: true,
    chromiumSandbox: process.env.CHROME_SANDBOX === '1',
    viewport: null,
    ignoreDefaultArgs: ['about:blank'],
    args: [
      '--app=' + origin + routePath,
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
  page.setDefaultTimeout(process.env.CLIP_PI === '1' ? 600000 : 300000)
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
  await page.addInitScript((fallback) => {
    Object.defineProperty(navigator, 'platform', { value: 'Win32' })
    if (location.pathname !== '/pc/') return
    if (sessionStorage.getItem('unavailable')) {
      Object.defineProperty(navigator, 'gpu', { value: undefined })
      return
    }
    const original = navigator.gpu.requestAdapter.bind(navigator.gpu)
    navigator.gpu.requestAdapter = (options) => {
      window.preference = options?.powerPreference
      return original(options)
    }
    if (fallback) {
      const request = GPUAdapter.prototype.requestDevice
      GPUAdapter.prototype.requestDevice = function (options) {
        if (options?.requiredLimits?.maxComputeWorkgroupStorageSize) {
          window.declined = true
          return Promise.reject(new Error('Simulated rejection of optional limits'))
        }
        return request.call(this, options)
      }
    }
    // Enable inspection only after the app has reached the launcher route.
    history.replaceState(null, '', '/pc/?verify')
    new MutationObserver(() => {
      if (document.body?.dataset.ready) window.anua.stop()
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ready'] })
  }, fallback)
  assert(await page.evaluate(() => matchMedia('(display-mode: standalone)').matches))
  await page.goto(origin + routePath, { waitUntil: 'commit' })
  await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('#state a'))
  assert.equal(await page.getAttribute('body', 'data-ready'), 'true', await page.locator('#state').textContent())
  assert.deepEqual(visits, ['/pc/'])
  assert.equal(await page.locator('#waterBar').count(), 0)
  assert(await page.locator('#benchmark').isHidden())
  assert.deepEqual(errors, [])
  const game = await page.evaluate(() => ({
    api: document.querySelector('#resolution').textContent,
    version: document.querySelector('#version').textContent,
    preference: window.preference,
    declined: !!window.declined,
    caps: anua.renderer.capabilities,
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
  assert.equal(game.declined, fallback)
  const caps = game.caps
  assert.equal(caps.enabledWorkgroupBytes, fallback ? 16384 : caps.maxWorkgroupBytes)
  assert.equal(caps.maxBreakers, fallback ? portablePatchLimit : historySlots)
  if (!fallback) {
    assert.equal(caps.enabledTextures, caps.maxTextures)
    assert.equal(caps.enabledSamplers, caps.maxSamplers)
  }
  const limits = await page.locator('#textureLimits').textContent()
  assert(limits.includes(`${caps.enabledWorkgroupBytes / 1024} of ${caps.maxWorkgroupBytes / 1024} KiB`))
  assert(limits.includes(`${caps.maxBreakers} visible breakers`))
  assert.equal(game.version, expected)
  assert.equal(game.start, 'cove')
  assert.equal(game.time, '08:30')
  assert.deepEqual(game.pose, covePose)
  assert.equal(game.third, false)
  assert(game.enhanced)
  if (previews) await page.screenshot({ path: out + '/launch.png' })
  await checkBreakers(page)
  await checkWaveInput(page, false)
  if (previews && process.env.ROCK_REPLAY) await replayRock(page, out, process.env.ROCK_REPLAY === 'ledge')
  // The legacy launcher must still redirect once and stay on the PC
  // route even when the high-performance adapter cannot be opened.
  await page.evaluate(() => sessionStorage.setItem('unavailable', '1'))
  await page.goto(origin + '/', { waitUntil: 'commit' })
  await page.waitForURL('**/pc/**')
  await page.waitForSelector('#state a')
  assert.match(await page.locator('#state').textContent(), /needs WebGPU/)
  assert.deepEqual(visits, ['/pc/', '/', '/pc/'])
  assert.deepEqual(errors, [])
  console.log('Unsupported adapter stays on the PC route and offers retry')
} finally {
  await app.close()
}
