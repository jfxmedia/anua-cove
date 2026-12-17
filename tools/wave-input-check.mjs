import assert from 'node:assert/strict'

// Both launch checks have stopped the render loop. Send two controls in
// the same simulation frame and sample the incoming crest just offshore.
export async function checkWaveInput(page, touch) {
  const button = page.locator('#bigWave')
  assert.equal(await button.isVisible(), touch)
  const fire = () => (touch ? button.tap({ timeout: 5000 }) : page.keyboard.press('l'))
  const level = () => page.evaluate(() => anua.view.swash.level(-1.7, -4.6, anua.t + 1.65))
  await page.keyboard.press('r')
  const baseline = await level()
  await page.keyboard.press('p')
  await page.keyboard.press('l')
  assert.equal(await level(), baseline)
  await page.keyboard.press('p')
  await fire()
  const single = await level()
  assert(single > baseline + 0.3)
  await fire()
  assert((await level()) > single + 0.05)
  if (touch) {
    assert(await button.isEnabled())
    assert.equal(await button.getAttribute('aria-label'), 'Send a big wave')
    assert.equal((await button.textContent()).trim(), '')
  }
  await page.evaluate(async () => {
    const { x, z, yaw, pitch } = anua.player
    anua.frame(x, z, yaw, pitch, anua.t + 1.65)
    await anua.renderer.settle()
  })
  await page.keyboard.press('r')
  assert.equal(await level(), baseline)
  console.log('Repeat wave input, pause and reset passed', touch ? 'touch' : 'keyboard')
}
