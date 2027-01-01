import assert from 'node:assert/strict'

// Exercise the same storm in the shipped scene, including a turn, a
// paused draw and a seek. No captures or GPU readback during play.
export async function checkRain(page) {
  const weather = await page.evaluate(async () => {
    const { player, view, renderer } = anua
    view.reset()
    player.reset()
    player.third = false
    const rain = view.water.waterScene.getObjectByName('Passing shower')
    const u = view.water.surfaceMaterial.uniforms
    if (!rain.material.transparent || rain.material.depthWrite || !rain.material.depthTest ||
        !view.dew.points.material.transparent || u.rainState !== view.dew.points.material.uniforms.rainState)
      throw Error('Rain, depth rejection or leaf weather binding is missing')
    async function draw(t, h, x, z, yaw, pitch) {
      anua.frame(x, z, yaw, pitch, t, h)
      await renderer.settle()
      if (renderer.info.render.calls < 10 || rain.visible !== (rain.geometry.instanceCount > 0))
        throw Error('Missing scenery or rain draw')
      return {
        count: rain.geometry.instanceCount, state: u.rainState.value.toArray(),
        sun: u.direct.value.r, fog: u.forestWeather.value.y,
        released: view.dew.stats.released, visible: view.dew.points.geometry.drawRange.count,
      }
    }
    const forest = [-14, 14.65, -.05, -.86]
    const dawn = await draw(150, 6.4, ...forest)
    const noon = await draw(150, 12, ...forest)
    const fine = await draw(275, 12, ...forest)
    const middle = await draw(288, 12, 17.02, 1.25, 0, -.86)
    const core = await draw(300, 12, -.4, 14.5, -1.22, .07)
    const turn = await draw(300 + 1/30, 12, -.4, 14.5, -.68, .16)
    const still = await draw(300 + 1/30, 12, -.4, 14.5, -.68, .16)
    const shore = await draw(300, 17.8, -11.83, -1.56, -1.093, -.745)
    const after = await draw(340, 17.8, 17.02, 1.25, 0, -.86)
    return { dawn, noon, fine, middle, core, turn, still, shore, after }
  })
  const { dawn, noon, fine, middle, core, turn, still, shore, after } = weather
  assert(dawn.fog > noon.fog && core.sun < noon.sun * .1)
  assert(fine.count > 0 && middle.count > fine.count && core.count > middle.count)
  assert(core.visible > 0 && turn.visible > 0)
  assert.deepEqual(turn, still)
  assert.deepEqual(shore.state, core.state)
  assert(after.count === 0 && after.state[2] > after.state[1] && after.state[1] > 0)
  console.log('Rain, canopy, shoreline, wet ground and paused redraw passed', fine.count, middle.count, core.count)
}
