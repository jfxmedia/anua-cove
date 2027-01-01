import assert from 'node:assert/strict'
import { covePose } from './cove-start.mjs'

// Hold the real island at noon and look up through a changing bank.
export async function checkClouds(page) {
  const samples = await page.evaluate(async ([x, z]) => {
    const { view, player, renderer } = anua
    view.reset()
    player.reset()
    player.third = false
    const u = view.water.surfaceMaterial.uniforms
    async function draw(t, yaw = 0) {
      anua.frame(x, z, yaw, 1.098, t, 12)
      await renderer.settle()
      if (!u.skyMap.value.isData3DTexture || renderer.info.render.calls < 10)
        throw Error('Missing cloud volume or island draw')
      return {
        body: u.cloudBody.value.toArray(), edge: u.cloudEdge.value.toArray(),
        lift: u.cloudLift.value.toArray(), deck: u.cloudDeck.value.toArray(),
        direct: u.direct.value.r, diffuse: u.ambient.value.g,
      }
    }
    return [await draw(150), await draw(150 + 1 / 30), await draw(300),
      await draw(300, 1.6), await draw(340), await draw(150)]
  }, covePose)
  const [clear, moving, storm, turned, recovered, replay] = samples
  assert.notDeepEqual(clear.body, moving.body)
  assert.notDeepEqual(clear.edge, moving.edge)
  assert.notDeepEqual(clear.deck, moving.deck)
  assert(storm.lift[0] >= clear.lift[0] && storm.lift[2] > .9)
  assert(clear.direct > 2 && storm.direct === 0 && storm.diffuse > 0 && recovered.direct > 2)
  assert.deepEqual(turned, storm)
  assert.deepEqual(replay, clear)
  console.log('Cloud drift, solar occlusion, turn, clearing and replay passed')
}
