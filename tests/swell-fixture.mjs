// Opt into the measured wave atlas for one test at a time. The analytic
// wave tests must also work when Node runs all suites in one process.
import { test } from 'node:test'
import sharp from 'sharp'
import { rollers } from '../tools/rollers.mjs'
import { setSwellField } from '../src/surf.js'

export const raw = await sharp('public/assets/swell.png').raw().toBuffer()
export function swellTest(name, run, source = raw) {
  test(name, (ctx) => {
    setSwellField(source)
    ctx.after(() => setSwellField(null))
    return run(ctx)
  })
}

// Fixed-time probes follow specific historical crests down to individual
// cells. Reconstruct their forcing here, outside the shipped game.
let recorded
export function recordedSwell(name, run) {
  if (!recorded) {
    recorded = Buffer.alloc(raw.length * 4 / 3)
    raw.copy(recorded)
    rollers(recorded)
  }
  swellTest(name, run, recorded)
}
