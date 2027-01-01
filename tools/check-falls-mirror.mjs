// Inspect the actual submitted mirror transform, not the selector's state.
// At a stationary first-person eye, inverse(VP)*P recovers the reflected
// world camera even when the current frame reused a previous mirror.
export async function checkFallsMirror(page) {
  const results = await page.evaluate(async () => {
    const { view, renderer, player } = anua
    const choose = (id, value) => {
      const el = document.getElementById(id)
      el.value = value
      el.dispatchEvent(new Event('change'))
    }
    choose('effectScale', 'balanced')
    choose('reflections', 'adaptive')
    const results = []
    for (const mode of ['native', 'performance']) {
      choose('superResolution', mode)
      view.reset()
      player.reset()
      player.third = false
      if (!!view.reconstruction?.active !== (mode === 'performance'))
        throw Error('Wrong resolution mode')
      const params = view.water.surfaceMaterial.uniforms
      let previous,
        changes = 0,
        frames = 0
      for (const aimDown of [false, true, false]) {
        const yaw = aimDown ? Math.atan2(3.7, 1) : Math.atan2(-0.1, 1)
        const pitch = aimDown ? -0.755 : -1.05
        const steps = frames ? 19 : 1
        for (let i = 0; i < steps; i++) {
          const before = view.caustics.passes
          anua.frame(16.2, 23, yaw, pitch, 42 + frames++ / 30, 12)
          await renderer.settle()
          const reflected = params.reflectionVP.value
            .clone()
            .invert()
            .multiply(view.camera.projectionMatrix)
          const level = (reflected.elements[13] + view.camera.position.y) / 2
          const alpha = params.mirrorConfidence.value
          if (!Number.isFinite(level) || !(alpha >= 0 && alpha <= 1)) throw Error('Invalid mirror state')
          if (Math.abs(previous - level) > 1) {
            if (alpha !== 0 || view.caustics.passes <= before)
              throw Error('Stale projected light or exposed switch')
            changes++
          }
          previous = level
        }
        if (aimDown ? Math.abs(previous - 0.5) > 0.01 : previous < 2)
          throw Error('Incorrect reflected level: ' + [mode, aimDown, previous])
        if (params.mirrorConfidence.value < 0.999) throw Error('Mirror never settled')
      }
      if (changes !== 2) throw Error('Unstable mirror: ' + changes)
      results.push({ mode, changes, frames })
    }
    return results
  })
  console.log('Upper bank to pool and back passed', results)
}
