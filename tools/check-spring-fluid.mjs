import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// Exercise the production kernels and staging buffer on the island device.
// The last, short dispatch must see none of the preceding dense sheet.
export async function checkSpringFluid(page) {
  const bundle = await build({
    stdin: {
      contents: `export { createPressure } from './src/particle-pressure.js'
                 export { createSpringFluid } from './gpu/spring-fluid.js'`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    globalName: 'springProbe',
    write: false,
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const stats = await page.evaluate(async () => {
    const { createPressure, createSpringFluid } = window.springProbe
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
      return {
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
  console.log('Waterfall GPU pressure, velocity transfer and isolation passed', stats)
}
