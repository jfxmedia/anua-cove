// Opt into the measured wave atlas for one test at a time. The analytic
// wave tests must also work when Node runs all suites in one process.
import { test } from 'node:test'
import sharp from 'sharp'
import { setSwellField } from '../src/surf.js'

export const raw = await sharp('public/assets/swell.png').raw().toBuffer()
export function swellTest(name, run) {
  test(name, (ctx) => {
    setSwellField(raw)
    ctx.after(() => setSwellField(null))
    return run(ctx)
  })
}
