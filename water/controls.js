import { land } from '../src/coast.js'
import { springView, duration, shot, measurement } from './route.js'

export function controls(study, game) {
  const { player, starts } = game
  starts.set(null, springView)
  starts.set('spring', springView)
  const $ = (id) => document.getElementById(id)
  const body = document.body
  $('hud').insertAdjacentHTML(
    'beforeend',
    `
    <div id="waterPass" hidden>
      <button id="stopWater" class="glass" aria-label="Stop comparison"><span></span>
        <svg aria-hidden="true"><use href="#close"/></svg></button>
    </div>
    <div id="waterScore" class="glass" role="status" hidden>
      <button id="dismissWater" aria-label="Close comparison">×</button>
      <strong>Water comparison</strong>
      <div id="waterDetails"></div>
      <table>
        <thead><tr><th>Water</th><th>FPS</th><th>Mean</th><th>P95</th><th>&gt;50 ms</th></tr></thead>
        <tbody></tbody>
      </table>
      <small>Frame times in ms · Saved only on this screen</small>
    </div>`,
  )
  $('benchmark').insertAdjacentHTML(
    'beforebegin',
    `
    <button class="action" id="waveBackend">Wind waves <small></small></button>
    <small id="waveInfo" role="status">The island uses WebGL 2. Try WebGPU for short wind waves in Enhanced.</small>
    <details id="waterTools">
      <summary>Water tests</summary>
      <div class="row pixels">
        <label for="waterView">Jump to</label>
        <select id="waterView">
          <option value="spring">Spring</option><option value="rollers">Breakers</option>
          <option value="dive">Dive</option><option value="outlet">Estuary</option>
          <option value="beach">Beach</option><option value="palms">Jungle</option>
        </select>
      </div>
      <div class="row">
        <span>Water mode</span>
        <button id="waterMode" title="Switch water (K)" aria-keyshortcuts="K"></button>
      </div>
      <button class="action" id="branch" title="Drop or lift the branch (J)" aria-keyshortcuts="J"></button>
      <button class="action" id="waterCompare">Compare <small>2 × 12 s</small></button>
    </details>`,
  )

  const selector = $('waterView'),
    score = $('waterScore')
  const mode = $('waterMode'),
    branch = $('branch'),
    gpu = $('waveBackend'),
    info = $('waveInfo')
  let run = null,
    results = null,
    switching = false
  const viewNames = Array.from(selector.options, (o) => o.value)
  selector.value = viewNames.includes(game.start) ? game.start : 'spring'
  function updateBranch() {
    const label = study.flow.down ? 'Lift branch' : 'Drop branch'
    if (branch.textContent !== label) branch.textContent = label
  }
  function labels() {
    mode.textContent = study.active ? 'Enhanced' : 'Original'
    mode.setAttribute('aria-pressed', study.active)
    branch.hidden = !study.active || selector.value !== 'spring'
    gpu.querySelector('small').textContent = study.waves.backend + ' · Switch'
    updateBranch()
  }
  function go(key) {
    game.reset()
    game.setPerspective(false)
    selector.value = key
    const [x, z, yaw, pitch, t] = starts.get(key === 'dive' ? 'swim' : key)
    Object.assign(player, { x, z, y: land(x, z) + 1.62, yaw, pitch, heading: yaw })
    if (key === 'dive') {
      Object.assign(player, {
        y: -0.86,
        yaw: 2.83,
        heading: 2.83,
        pitch: 0.08,
        diving: true,
        swimming: true,
        swimBlend: 1,
        diveDepth: 1,
        depth: -land(x, z),
      })
    }
    game.seek(t)
    labels()
  }
  selector.onchange = () => {
    game.closeSettings()
    go(selector.value)
  }
  mode.onclick = () => {
    if (!$('panel').hidden) game.closeSettings()
    if (game.busy() || run) return
    study.active = !study.active
    labels()
  }
  branch.onclick = () => {
    if (!$('panel').hidden) game.closeSettings()
    if (game.busy() || run || !study.active) return
    if (selector.value !== 'spring' || Math.hypot(player.x - 6.7, player.z - 11.6) > 6) go('spring')
    study.flow.down = !study.flow.down
    updateBranch()
  }
  gpu.onclick = async () => {
    switching = true
    gpu.disabled = true
    info.textContent = 'Checking wind wave support…'
    try {
      await study.waves.useGPU(() => {
        stop()
        labels()
        info.textContent = 'WebGPU connection lost. Wind waves are back on WebGL 2.'
        game.note('Wind waves switched to WebGL 2')
      })
      info.textContent = 'Enhanced wind waves use ' + study.waves.backend + '. The island uses WebGL 2.'
    } catch {
      info.textContent = 'WebGPU is unavailable here. Wind waves will continue on WebGL 2.'
    } finally {
      switching = false
      gpu.disabled = false
      labels()
    }
  }
  if (study.waves.native) {
    gpu.hidden = true
    info.textContent = 'WebGPU renders the full island and computes the Enhanced wind waves.'
  } else if (!navigator.gpu) {
    gpu.disabled = true
    info.textContent = 'WebGPU is unavailable in this browser. Wind waves use WebGL 2.'
  }

  function beginPass(enhanced) {
    game.reset()
    game.setPerspective(false)
    study.active = enhanced
    study.spray.reset()
    run.start = null
    run.previous = null
    run.samples = []
    run.enhanced = enhanced
    run.label = ''
    labels()
  }
  function compare() {
    game.closeSettings()
    if (game.busy() || run) return
    if (switching) {
      game.note('Finish switching wave modes first')
      return
    }
    game.lockOff()
    score.hidden = true
    run = {
      original: study.active,
      view: selector.value,
      size: game.resolution(),
      passes: [],
      backend: study.waves.backend,
    }
    beginPass(false)
    body.classList.add('comparing')
    $('waterPass').hidden = false
  }
  function stop(completed = false) {
    if (!run) return
    const finished = run
    run = null
    body.classList.remove('comparing')
    $('waterPass').hidden = true
    study.active = finished.original
    go(finished.view)
    if (!completed) return
    results = {
      size: finished.size,
      driver: game.driver,
      backend: finished.backend,
      passes: finished.passes,
    }
    const rows = score.querySelector('tbody')
    rows.replaceChildren()
    for (const [index, pass] of results.passes.entries()) {
      const row = rows.insertRow()
      for (const value of [
        index ? 'Enhanced' : 'Original',
        pass.fps.toFixed(1),
        pass.mean.toFixed(1),
        pass.p95.toFixed(1),
        pass.stalls,
      ])
        row.insertCell().textContent = value
    }
    $('waterDetails').textContent =
      results.size + ' · ' + results.backend + ' wind waves · 12 s per pass'
    score.hidden = false
  }
  function frame(now) {
    if (game.resolution() !== run.size || document.hidden) {
      stop()
      return
    }
    if (run.start === null) run.start = now
    let elapsed = (now - run.start) / 1000 - 1
    if (elapsed >= 0) {
      if (run.previous !== null && now > run.previous) run.samples.push(now - run.previous)
      run.previous = now
    }
    if (elapsed >= duration) {
      const stats = measurement(run.samples)
      if (!stats) {
        stop()
        game.note('Too few frames for comparison')
        return
      }
      run.passes.push(stats)
      if (run.enhanced) {
        stop(true)
        return
      }
      beginPass(true)
      run.start = now
      elapsed = -1
    }
    const { name, t, x, y, z, yaw, pitch } = shot(elapsed)
    game.clock(9.7)
    game.seek(t)
    Object.assign(player, { x, y, z, yaw, heading: yaw, pitch })
    if (run.enhanced && elapsed >= 0.55) study.flow.down = true
    const label =
      (run.enhanced ? '2/2  Enhanced' : '1/2  Original') +
      ' · ' +
      name +
      ' · ' +
      (elapsed < 0 ? 'Warming up' : Math.ceil(duration - elapsed) + ' s')
    if (run.label !== label) {
      $('stopWater').querySelector('span').textContent = label
      run.label = label
    }
  }
  $('waterCompare').onclick = compare
  $('stopWater').onclick = () => stop()
  $('dismissWater').onclick = () => {
    score.hidden = true
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  window.addEventListener('resize', () => stop())
  window.addEventListener(
    'keydown',
    (e) => {
      if (run) {
        if (e.code === 'Escape') stop()
        e.stopImmediatePropagation()
        return
      }
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat ||
        game.busy() ||
        e.target.matches('input,select')
      )
        return
      if (e.code === 'KeyK') mode.click()
      if (e.code === 'KeyJ') branch.click()
      if (e.code === 'Escape') score.hidden = true
    },
    true,
  )
  labels()
  return {
    branch: updateBranch,
    frame,
    get running() {
      return !!run
    },
    get results() {
      return results
    },
  }
}
