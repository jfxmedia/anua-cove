import { BranchFlow, snag } from './flow.js'
import { branch } from './branch.js'
import { windWaves } from './waves.js'
import { shade } from './shading.js'
import { controls } from './controls.js'
import { shoals } from './shoal.js'

export function createStudy() {
  const enabled = { value: new URLSearchParams(location.search).get('mode') !== 'original' }
  let pose, swash,
    atlas,
    ui,
    packed = false,
    previous
  return {
    get active() {
      return enabled.value
    },
    set active(value) {
      if (enabled.value === value) return
      swash.basins?.flush()
      enabled.value = value
      this.flow.spring.reset()
      pose(value, 0)
    },
    build(env, renderer, world, u) {
      swash = env.swash
      swash.spring.study = this
      this.flow = new BranchFlow(swash.spring)
      this.waves = windWaves(renderer, enabled)
      this.fish = shoals(world, u, swash)
      pose = branch(env)
      pose(enabled.value, 0)
      atlas = swash.atlas
    },
    shade(plane, copy) {
      shade(plane, copy, enabled)
    },
    reset() {
      this.flow.reset()
      this.fish.reset()
    },
    after() {
      this.flow.after()
      if (enabled.value) this.fish.advance()
    },
    step(time, player, impact, wake) {
      this.fish.draw(enabled.value, time, player, wake)
      if (!enabled.value) return
      this.waves.update(time)
      const flow = this.flow
      pose(true, flow.fall)
      flow.displace(wake, time)
      if (flow.hit) {
        flow.hit = false
        for (const d of [1.24, 1.73, 2.17])
          impact(snag.x + d * Math.cos(snag.yaw), snag.z - d * Math.sin(snag.yaw), time, 0.36 + 0.18 * d)
      }
      if ((packed || flow.dirty) && (previous !== flow.spring.time || !flow.dirty)) {
        flow.pack(atlas)
        packed = flow.dirty
        previous = flow.spring.time
      }
      ui?.branch()
    },
    attach(game) {
      ui = controls(this, game)
    },
    compare() {
      ui.compare()
    },
    get running() {
      return ui?.running
    },
    get results() {
      return ui?.results
    },
    frame(now) {
      ui.frame(now)
    },
    dispose() {
      this.waves.dispose()
    },
  }
}
