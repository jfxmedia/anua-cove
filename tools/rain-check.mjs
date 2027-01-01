import assert from 'node:assert/strict'

// Exercise the same storm in the shipped scene, including a turn, a
// paused draw and a seek. No captures or GPU readback during play.
export async function checkRain(page) {
  const weather = await page.evaluate(async () => {
    const { player, view, renderer } = anua
    view.reset()
    player.reset()
    player.third = false
    const curtain = view.water.waterScene.getObjectByName('Offshore rain')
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
        curtain: curtain.visible, cell: u.rainCell.value.toArray(),
        count: rain.geometry.instanceCount, state: u.rainState.value.toArray(),
        sun: u.direct.value.r, fog: u.forestWeather.value.y,
        released: view.dew.stats.released, visible: view.dew.points.geometry.drawRange.count,
      }
    }
    const forest = [-14, 14.65, -.05, -.86]
    const dawn = await draw(150, 6.4, ...forest)
    const noon = await draw(150, 12, ...forest)
    // Compare the actual sea composite with the curtain toggled at a
    // fixed pose. Sum the absolute change so a bright rim cannot cancel
    // a dark core. Read three numbers, never a frame.
    const device = islandContext.getConfiguration().device, B = GPUBufferUsage
    const sums = device.createBuffer({ size: 12, usage: B.STORAGE | B.COPY_SRC | B.COPY_DST })
    const read = device.createBuffer({ size: 12, usage: B.MAP_READ | B.COPY_DST })
    const baseline = device.createBuffer({ size: 32 * 32 * 4, usage: B.STORAGE | B.COPY_DST })
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto', compute: { module: device.createShaderModule({ code: `
        @group(0) @binding(0) var sea: texture_2d<f32>;
        @group(0) @binding(1) var<storage,read_write> sums: array<atomic<u32>,3>;
        @group(0) @binding(2) var<storage,read_write> prior: array<u32>;
        @compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) i: vec3u) {
          let p = ((2u*i.xy+1u)*textureDimensions(sea))/64u;
          let k = i.x + i.y*32u;
          let rgba = textureLoad(sea,p,0);
          let before = unpack4x8unorm(prior[k]);
          prior[k] = pack4x8unorm(rgba);
          let rgb = vec3u(round(abs(rgba.rgb - before.rgb)*255.));
          atomicAdd(&sums[0],rgb.r);
          atomicAdd(&sums[1],rgb.g);
          atomicAdd(&sums[2],rgb.b);
        }` }) },
    })
    const render = renderer.render
    let target, approach
    async function probe(visible) {
      curtain.material.visible = visible
      renderer.info.reset()
      renderer.setRenderTarget(target)
      render(view.water.waterScene, view.camera)
      await renderer.settle()
      const bind = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: renderer.initTexture(target.texture).view },
          { binding: 1, resource: { buffer: sums } }, { binding: 2, resource: { buffer: baseline } }] })
      const encoder = device.createCommandEncoder()
      encoder.clearBuffer(sums)
      const pass = encoder.beginComputePass()
      pass.setPipeline(pipeline)
      pass.setBindGroup(0, bind)
      pass.dispatchWorkgroups(4, 4)
      pass.end()
      if (visible) encoder.copyBufferToBuffer(sums, 0, read, 0, 12)
      device.queue.submit([encoder.finish()])
      if (!visible) return
      await read.mapAsync(GPUMapMode.READ)
      const channels = Array.from(new Uint32Array(read.getMappedRange()))
      read.unmap()
      return channels
    }
    try {
      renderer.render = (scene, camera, detail) => {
        if (scene === view.water.waterScene) target = renderer.getRenderTarget()
        return render(scene, camera, detail)
      }
      async function difference(yaw) {
        const frame = await draw(241, 8.5, -5.83, 2.27, yaw, .22)
        const previous = renderer.getRenderTarget()
        try {
          await probe(false)
          const delta = await probe(true)
          return { ...frame, change: Math.max(...delta) / 1024 }
        } finally {
          renderer.setRenderTarget(previous)
        }
      }
      approach = await difference(-.21)
      approach.away = (await difference(-.21 + Math.PI)).change
    } finally {
      renderer.render = render
      curtain.material.visible = true
      baseline.destroy()
      sums.destroy()
      read.destroy()
    }
    const near = await draw(265, 8.5, -5.83, 2.27, -.21, .22)
    const fine = await draw(275, 12, ...forest)
    const middle = await draw(288, 12, 17.02, 1.25, 0, -.86)
    const core = await draw(300, 12, -.4, 14.5, -1.22, .07)
    const turn = await draw(300 + 1/30, 12, -.4, 14.5, -.68, .16)
    const still = await draw(300 + 1/30, 12, -.4, 14.5, -.68, .16)
    const shore = await draw(300, 17.8, -11.83, -1.56, -1.093, -.745)
    const after = await draw(340, 17.8, 17.02, 1.25, 0, -.86)
    // Turn toward the taro above the ginger. Step the actual water and
    // brush clocks between draws, including a held pose and a seek away.
    const bank = [-1.909, 19.2, 1.963, -.526]
    await draw(298, 17.5, ...bank)
    for (let k = 1; k <= 6; k++) await draw(298 + k * .25, 17.5, ...bank)
    const drops = { ...view.dew.flow }
    const moving = u.rainSlots.value.w > 0 && view.brush.leafRain.active.size > 0
    await draw(299.5, 17.5, ...bank)
    const paused = { ...view.dew.flow }
    await draw(150, 12, ...forest)
    const clear = view.dew.flow.held === 0 && u.rainSlots.value.w === 0
    return { dawn, noon, approach, near, fine, middle, core, turn, still, shore, after, drops, moving, paused, clear }
  })
  const { dawn, noon, approach, near, fine, middle, core, turn, still, shore, after } = weather
  assert(dawn.fog > noon.fog && core.sun < noon.sun * .1)
  assert(fine.count > 0 && middle.count > fine.count && core.count > middle.count)
  assert(core.visible > 0 && turn.visible > 0)
  assert.deepEqual(turn, still)
  console.log('Offshore shower channel change toward and away', approach.change, approach.away)
  assert(approach.change > 1 && approach.away < .1)
  assert(!noon.curtain && approach.curtain && near.curtain && core.curtain)
  assert(approach.count === 0 && near.count === 0 && approach.sun > 0)
  const distance = ({ cell }) => Math.hypot(cell[0], cell[1])
  assert(Math.abs(distance(approach) - 590) < .01)
  assert(Math.abs(distance(near) - 350) < .01 && distance(core) < .01)
  assert(shore.state[0] > .9 && core.state[0] > .9)
  assert.notDeepEqual(shore.state, core.state)
  assert(after.count === 0 && after.state[2] > after.state[1] && after.state[1] > 0)
  const { drops, moving, paused, clear } = weather
  assert(moving && clear && drops.sliding > 0 && drops.tipDrips > 0 && drops.smaller > 0)
  assert.deepEqual(drops, paused)
  assert(Math.abs(drops.supplied - drops.held - drops.drained - drops.dried) < .00001)
  console.log('Leaf strikes, tip releases and smaller receivers', drops.rainHits, drops.tipDrips, drops.smaller)
  console.log('Rain, canopy, shoreline, wet ground and paused redraw passed', fine.count, middle.count, core.count)
}
