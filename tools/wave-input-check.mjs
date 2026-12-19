import assert from 'node:assert/strict'

// Both launch checks have stopped the render loop. Send two controls in
// the same simulation frame and sample the incoming crest just offshore.
export async function checkWaveInput(page, touch) {
  const button = page.locator('#bigWave')
  assert(await button.isHidden())
  const fire = () => (touch ? button.tap({ timeout: 5000 }) : page.keyboard.press('l'))
  const level = () => page.evaluate(() => anua.view.swash.level(-1.7, -4.6, anua.t + 1.65))
  await page.keyboard.press('r')
  const baseline = await level()
  await page.keyboard.press('p')
  await page.keyboard.press('l')
  assert.equal(await level(), baseline)
  await page.keyboard.press('p')
  if (touch) await page.tap('#gear')
  await fire()
  const single = await level()
  assert(single > baseline + 0.3)
  await fire()
  assert.equal(await level(), single, 'a repeated input changed the advancing crest')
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

// Reuse the warmed app and advance at 60 Hz without drawing the island
// between requested frames. This checks motion, never wall-clock FPS.
export async function replayRock(page, out, ledge = false) {
  await page.keyboard.press('r')
  await page.keyboard.press('l')
  await page.addStyleTag({ content: '#hud {visibility:hidden!important}' })
  let first = 0,
    peak = 0
  for (const frame of ledge ? [114, 124, 134, 144, 162] : [160, 173, 181, 202]) {
    const height = await page.evaluate(
      async ({ first, frame, ledge }) => {
        const { view, renderer, player, t } = anua
        const camera = ledge
          ? { x: -3.74, y: 1.34, z: -1.91, yaw: 1.55, pitch: -0.41 }
          : { x: -0.34, y: 0.68, z: -1.7, yaw: -1.99, pitch: -0.31 }
        Object.assign(player, { x: camera.x, y: camera.y, z: camera.z })
        view.avatar.actor.visible = false
        for (let i = first; i < frame; i++) {
          view.swash.update(t + i / 60, 12, player)
          view.water.step(t + i / 60, player)
        }
        view.render(player, t + frame / 60, 12, null, null, camera)
        await renderer.settle()
        return Math.max(
          0,
          ...view.water.sheets.fans
            .filter(
              (f) =>
                f.wall &&
                (ledge
                  ? f.x < -5 && f.x > -7.5 && f.z < -1.75
                  : f.x > 0.65 && f.x < 1.6 && f.z < 0 && f.z > -1.5),
            )
            .map((f) => f.height),
        )
      },
      { first, frame, ledge },
    )
    peak = Math.max(peak, height)
    console.log('Rock replay', frame, height)
    await page.screenshot({ path: out + '/rock-' + frame + '.png' })
    first = frame + 1
  }
  assert(peak > 0.05, 'No rising film at the selected rock')
}
