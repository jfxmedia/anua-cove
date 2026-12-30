import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// Exercise the production kernels and staging buffer on the island device.
// The last, short dispatch must see none of the preceding dense sheet.
export async function checkSpringFluid(page) {
  const bundle = await build({
    stdin: {
      contents: `export { createPressure } from './src/particle-pressure.js'
                 export { slide } from './src/cascade-fluid.js'
                 export { creekWater, creekRows } from './src/creek-water.js'
                 export { createSpringFluid } from './gpu/spring-fluid.js'`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    globalName: 'springProbe',
    write: false,
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const stats = await page.evaluate(async () => {
    const { createPressure, createSpringFluid, slide, creekWater, creekRows } = window.springProbe
    const pressure = createPressure()
    const gpu = createSpringFluid(window.islandContext.getConfiguration().device)
    let error = 0
    async function solve(count) {
      pressure.prepare(count)
      const pending = gpu.submit(pressure)
      if (!pending || gpu.submit(pressure) !== null) throw Error('Expected one pressure solve in flight')
      const cpu = pressure.solve()
      const result = await pending
      if (result.length !== count * 4) throw Error('Wrong pressure readback size')
      for (let i = 0; i < result.length; i++)
        error = Math.max(error, Math.abs(cpu[i] - result[i]))
      return result
    }
    try {
      // Sixteen samples per row. Compress ten rows as the jet reaches a shelf.
      for (let i = 0; i < 160; i++)
        pressure.input.set([0, 1 - .023 * (i >> 4), .051 * (i % 16 - 7.5), .00025, 0, -1.38, 0, 0], i * 8)
      const dense = await solve(160)
      pressure.input.set([0, 0, 0, .000125, 0, -4.5, 0, 0, 0, 0, .06, .000125, 0, -3, 0, 0])
      const pair = await solve(2)
      const one = await solve(1)
      let rockError = 0
      for (const [stage, x, z] of [[0, 15.04, 21.89], [1, 14.31, 22.04]]) {
        const s = { stage, x, z, vx: -1.1, vy: -1.2, vz: .3 }
        pressure.input.set([x - 15.5 + s.vx / 60, 1, z - 22 + s.vz / 60, .000125, s.vx, s.vy, s.vz, stage + 1])
        pressure.prepare(1)
        const dv = await gpu.submit(pressure)
        slide(s, .977)
        for (const [i, key] of ['vx', 'vy', 'vz'].entries())
          rockError = Math.max(rockError, Math.abs(pressure.input[4 + i] + dv[i] - s[key]))
      }
      // Hold input jets identical to isolate the GPU pool step. Include
      // a footfall after upload and a moving stone's entry at the next tick.
      const make = () => creekWater({ image: {
        width: 516, height: creekRows, data: new Uint8Array(516 * creekRows * 4),
      } }, 12345)
      const reference = make(), test = make()
      reference.cascade.enableFluid()
      test.cascade.enableFluid({ async submit(p, water) {
        const packet = await gpu.submit(p, water)
        const cpu = p.solve().slice()
        cpu.pool = packet.pool
        return cpu
      } })
      let poolError = 0
      for (let i = 0; i < 12; i++) {
        for (const c of [reference, test]) {
          if (i === 2) c.splash(11.5, 22, .75)
          if (i === 4) c.splash(11.4, 22, 1, { speed: 3, closure: .4, tx: .6, tz: .3 })
          c.advance(i / 60, { x: 11.4, z: 22 })
        }
        await test.cascade.fluid.pending
        for (let x = 10; x < 14.4; x += .08) for (let z = 21; z < 23; z += .08) {
          poolError = Math.max(poolError, Math.abs(test.level(x, z, .5) - reference.level(x, z, .5)),
            Math.abs(test.boil(x, z) - reference.boil(x, z)))
        }
      }
      return {
        rockError, poolError, ...test.poolStats,
        error, compression: dense[4 * 88 + 3], spread: dense[4 * 80 + 2],
        shear: [pair[1], pair[5]], isolated: Math.hypot(...one.subarray(0, 3)),
      }
    } finally {
      gpu.dispose()
    }
  })
  assert(stats.error < .0001 && stats.isolated === 0, JSON.stringify(stats))
  assert(stats.compression > 1 && stats.spread < 0, JSON.stringify(stats))
  assert(stats.shear[0] > 0 && stats.shear[1] < 0, JSON.stringify(stats))
  assert(stats.rockError < .0001 && stats.poolError < .0001, JSON.stringify(stats))
  assert(stats.applied === 11 && stats.corrected > 0 && stats.corrected < stats.cells / 4, JSON.stringify(stats))
  console.log('Waterfall GPU pressure, velocity transfer and isolation passed', stats)
}
