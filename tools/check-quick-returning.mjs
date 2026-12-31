// Exercise ordinary persisted mobile settings, not ?verify (which deliberately
// ignores localStorage). No screenshots or external requests.
import assert from 'node:assert/strict'
import { launchGpu } from './browser.mjs'

const browser = await launchGpu()
const origin = 'http://127.0.0.1:' + (process.env.PORT || 3000)
assert.equal(new URL(origin).hostname, '127.0.0.1')
const route = origin + '/gpu/'
const errors = []
try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 480 }, deviceScaleFactor: .6,
    isMobile: true, hasTouch: true,
  })
  page.setDefaultTimeout(240000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.route('**/*', request => {
    const url = new URL(request.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return request.continue()
    errors.push('Unexpected request ' + url.pathname)
    return request.abort()
  })
  await page.goto(origin + '/credits.txt')
  await page.evaluate(() => {
    // This isolated browser context has no player's persisted data.
    for (const [key,value] of Object.entries({
      renderScale: 'auto', superResolution: 'automatic', lastTemporalMode: 'quality',
      reconstructionProfile: 'neural', surfaceTracking: 'true', sharpness: '42',
    })) localStorage.setItem('anua.' + key, value)
  })
  async function read(expected) {
    const current = await page.evaluate(() => {
      const $ = id => document.getElementById(id)
      const value = id => $(id).value
      return {
        mode: value('superResolution'), scale: value('renderScale'), effects: value('effectScale'),
        profile: value('reconstructionProfile'), tracking: $('surfaceTracking').checked,
        sharpness: value('sharpness'), profileDisabled: $('reconstructionProfile').disabled,
        trackingDisabled: $('surfaceTracking').disabled, active: $('quickResolution').getAttribute('aria-pressed'),
        internal: $('internal').textContent, superInfo: $('superInfo').textContent,
        profileInfo: $('profileInfo').textContent, activeScale: $('activeScale').textContent,
        stored: ['renderScale','superResolution','lastTemporalMode','reconstructionProfile','surfaceTracking','sharpness','effectScale']
          .map(key => localStorage.getItem('anua.' + key)),
      }
    })
    const active = expected === 'automatic'
    assert.equal(current.mode, expected)
    assert.equal(current.scale, active ? 'auto' : '100')
    assert.equal(current.effects, active ? 'auto' : 'balanced')
    assert.equal(current.profile, 'neural')
    assert(current.tracking)
    assert.equal(current.sharpness, '42')
    assert.equal(current.profileDisabled, !active)
    assert.equal(current.trackingDisabled, !active)
    assert.equal(current.active, String(active))
    assert.equal(current.internal.includes('Temporal reconstruction'), active)
    assert.deepEqual(current.stored, [active ? 'auto' : '100', expected, 'automatic', 'neural', 'true', '42', null])
    if (active) {
      assert.match(current.superInfo, /30 FPS target/)
      assert.match(current.profileInfo, /Rebuilds fine detail/)
      assert.match(current.activeScale, /^(50|60|67|75|85)%$/)
    } else assert.match(current.superInfo, /Temporal off/)
    assert.deepEqual(errors, [])
    console.log(JSON.stringify(current))
  }
  async function load(expected) {
    await page.goto(route)
    await page.waitForFunction(
      () => document.body.dataset.ready === 'true' || document.querySelector('#state a'),
      null, { polling: 100 },
    )
    assert.equal(await page.getAttribute('body', 'data-ready'), 'true', JSON.stringify(errors))
    await read(expected)
  }
  async function tap(expected) {
    await page.locator('#quickResolution').evaluate(button => {
      // Use the actual mobile pointerdown handler, then the ignored
      // touch-generated click. The shortcut must toggle exactly once.
      for (const type of ['pointerdown','click'])
        button.dispatchEvent(new PointerEvent(type, { pointerType:'touch', bubbles:true, cancelable:true }))
    })
    await read(expected)
  }
  await load('automatic')
  await tap('native')
  await load('native')
  await tap('automatic')
  await load('automatic')
  console.log('Ordinary mobile Automatic + Neural spatial + surface tracking restored across both reload states.')
} finally {
  await browser.close()
}
