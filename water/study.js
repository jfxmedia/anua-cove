import { BranchFlow, snag } from './flow.js'
import { branch } from './branch.js'
import { windWaves } from './waves.js'
import { shade } from './shading.js'
import { crestSpray } from './crests.js'
import { controls } from './controls.js'
import { shoals } from './shoal.js'

export function createStudy() {
  const enabled = { value: new URLSearchParams(location.search).get('mode') !== 'original' }
  let pose,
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
      enabled.value = value
      this.flow.spring.reset()
      this.spray.reset()
      pose(value, 0)
    },
    build(env, renderer, world, u) {
      const { swash } = env
      swash.spring.study = this
      this.flow = new BranchFlow(swash.spring)
      this.waves = windWaves(renderer, enabled)
      this.spray = crestSpray(swash)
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
    step(time, player, impact, emit, wake) {
      this.fish.draw(enabled.value, time, player)
      if (!enabled.value) return
      this.waves.update(time)
      this.spray.step(time, player, emit)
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
