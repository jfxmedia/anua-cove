import { clamp } from './coast.js'
// Normalise mouse notches, precise trackpads and line/page based wheels.
export function wheelSteps(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return 0
  const units = e.deltaMode === 1 ? 1 / 3 : e.deltaMode === 2 ? 2 : 0.01
  if (!Number.isFinite(e.deltaY) || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return 0
  return clamp(e.deltaY * units, -3, 3)
}

// Chrome may suppress a click after a drag or a second finger. Use the
// initial touch contact and ignore its subsequent synthetic click.
export function bindAction(button, action) {
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') {
      event.preventDefault()
      if (!button.disabled) action()
    }
  })
  button.onclick = (event) => {
    if (event.pointerType !== 'touch' && !event.sourceCapabilities?.firesTouchEvents) action()
  }
}

export function controls(canvas, player, actions, display) {
  const keys = new Set(),
    stick = document.querySelector('#joystick'),
    knob = stick.firstElementChild
  let left = null,
    right = null,
    dx = 0,
    dy = 0,
    baseX = 0,
    baseY = 0,
    prevX,
    prevY,
    drag = 0
  const moveKeys = [
    'KeyW',
    'KeyS',
    'KeyA',
    'KeyD',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'ShiftLeft',
    'ShiftRight',
  ]
  function look(x, y, touch) {
    const rate =
      (touch ? 2.24 / Math.min(display.width, display.height) : 0.0026) / actions.magnification()
    const flight = actions.flight()
    if (flight) {
      flight.yaw -= x * rate
      flight.pitch = clamp(flight.pitch - y * rate, -Math.PI / 2, Math.PI / 2)
      flight.dirty = true
    } else {
      player.yaw -= x * rate
      player.pitch = clamp(player.pitch - y * rate, -1.45, 1.4)
    }
  }
  function center() {
    dx = dy = 0
    left = null
    knob.style.transform = ''
    stick.classList.remove('pressed')
  }
  // Run is a latched speed modifier, not a movement command. A new
  // movement mode clears the selection; swimming can opt in to a fast stroke.
  const run = document.getElementById('run')
  let running = false,
    runner = null,
    previousMode
  // A speed vault is part of the running stride. Keep the touch toggle.
  const runMode = () => player.climb && player.climb.kind !== 'vault'
    ? 'climb' : player.diving ? 'dive' : player.swimming ? 'swim' : 'land'
  function stopRun() {
    running = false
    runner = null
    run.setAttribute('aria-pressed', 'false')
  }
  function syncRunMode() {
    const mode = runMode()
    if (mode !== previousMode) {
      stopRun()
      previousMode = mode
      run.disabled = mode === 'climb'
      run.setAttribute('aria-label', mode === 'swim' || mode === 'dive' ? 'Fast swim' : 'Run')
    }
  }
  function toggleRun() {
    syncRunMode()
    if (!display.mobile || !actions.active() || actions.flight() || run.disabled) return
    running = !running
    run.setAttribute('aria-pressed', String(running))
  }
  run.addEventListener('pointerdown', (e) => {
    if (runner !== null || e.button !== 0 || !actions.active() || actions.flight()) return
    toggleRun()
    e.preventDefault()
    runner = e.pointerId
    run.setPointerCapture(e.pointerId)
  })
  run.addEventListener('pointerup', (e) => {
    if (e.pointerId === runner) runner = null
  })
  for (const name of ['pointercancel', 'lostpointercapture'])
    run.addEventListener(name, (e) => {
      if (e.pointerId === runner) stopRun()
    })
  // Keyboard / assistive activation; the pointer path already toggled it.
  run.addEventListener('click', (e) => {
    if (e.detail === 0) toggleRun()
  })
  run.addEventListener('contextmenu', (e) => e.preventDefault())
  syncRunMode()

  const vertical = new Map()
  for (const [id, direction] of [['ascend', 1], ['descend', -1]]) {
    const button = document.getElementById(id)
    button.addEventListener('pointerdown', (e) => {
      if (!actions.flight()) return
      e.preventDefault()
      button.setPointerCapture(e.pointerId)
      vertical.set(e.pointerId, direction)
    })
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      button.addEventListener(name, (e) => vertical.delete(e.pointerId))
  }
  function clear() {
    stopRun()
    vertical.clear()
    keys.clear()
    right = null
    center()
  }
  window.addEventListener('blur', clear)
  document.addEventListener('visibilitychange', clear)
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.altKey || e.ctrlKey) return
    if (e.code === 'Escape') {
      actions.escape()
      clear()
      return
    }
    if ((e.target.matches('input,select') && e.code !== 'KeyH') || e.repeat) return
    if (e.code === 'KeyO' && actions.active()) {
      e.preventDefault()
      actions.freeLook()
      return
    }
    if (e.code === 'KeyP' && actions.active()) {
      e.preventDefault()
      actions.pause()
      return
    }
    if (actions.flight()) {
      if (moveKeys.includes(e.code) || ['KeyE', 'KeyQ', 'Space', 'KeyC'].includes(e.code)) {
        e.preventDefault()
        keys.add(e.code)
      }
      return
    }
    if (e.code === 'Space' && actions.active()) {
      e.preventDefault()
      actions.jump()
      return
    }
    if (moveKeys.includes(e.code)) {
      e.preventDefault()
      if (!actions.active()) return
      keys.add(e.code)
    } else if (e.code === 'KeyF' && actions.active()) actions.drop()
    else if (e.code === 'KeyL' && actions.active()) actions.bigWave()
    else if (e.code === 'KeyG' && actions.active()) actions.toggleGI()
    else if (e.code === 'KeyV' && actions.active()) actions.toggleView()
    else if (e.code === 'KeyN' && actions.active()) actions.nextView()
    else if (e.code === 'KeyR') actions.reset()
    else if (e.code === 'KeyH') actions.toggleUI()
    else if (e.code === 'KeyI') actions.metrics()
    else if (e.code === 'KeyB') actions.test()
    else if (e.code === 'KeyM') actions.settings()
  })
  window.addEventListener('keyup', (e) => keys.delete(e.code))
  function joystick(point) {
    const x = point.x - baseX,
      y = point.y - baseY,
      r = Math.max(42, Math.hypot(x, y))
    dx = x / r
    dy = y / r
    knob.style.transform = 'translate(' + dx * 32 + 'px,' + dy * 32 + 'px)'
  }
  // Only a press near the visible pad starts movement. Once captured,
  // dragging past its rim keeps the same thumb in control until release.
  function startStick(id, point) {
    const r = stick.getBoundingClientRect()
    const center = display.point(r.left + r.width / 2, r.top + r.height / 2)
    const radius = Math.min(r.width, r.height) / 2
    if (!radius || Math.hypot(center.x - point.x, center.y - point.y) > radius + 12) return false
    left = id
    baseX = center.x
    baseY = center.y
    stick.classList.add('pressed')
    joystick(point)
    return true
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!actions.active()) {
      actions.escape()
      return
    }
    if (e.button !== 0 || document.pointerLockElement) return
    const touch = e.pointerType !== 'mouse'
    const point = display.point(e.clientX, e.clientY)
    const moving = touch && display.mobile && left === null && startStick(e.pointerId, point)
    if (!moving) {
      if (right !== null) return
      right = e.pointerId
      prevX = point.x
      prevY = point.y
      drag = 0
    }
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    const point = display.point(e.clientX, e.clientY)
    if (e.pointerId === left) joystick(point)
    if (e.pointerId === right) {
      const x = point.x - prevX,
        y = point.y - prevY
      drag += Math.abs(x) + Math.abs(y)
      prevX = point.x
      prevY = point.y
      look(x, y, e.pointerType !== 'mouse')
    }
  })
  function up(e) {
    if (e.pointerId === left) center()
    if (e.pointerId !== right) return
    right = null
    if (e.type === 'pointerup' && e.pointerType === 'mouse' && drag < 5 && canvas.requestPointerLock) {
      try {
        // Drag-look remains available if the browser refuses pointer lock.
        canvas.requestPointerLock()?.catch(() => {})
      } catch {}
    }
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(name, up)
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas && actions.active()) look(e.movementX, e.movementY, false)
  })
  document.addEventListener('pointerlockchange', () => {
    document.body.classList.toggle('locked', !!document.pointerLockElement)
    clear()
  })
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (!actions.active()) return
      const steps = wheelSteps(event)
      if (!steps) return
      event.preventDefault()
      const flight = actions.flight()
      if (flight) flight.dolly -= steps * 0.7
      else actions.zoom(steps)
    },
    { passive: false },
  )
  const down = (a, b) => Number(keys.has(a) || keys.has(b))
  return {
    clear,
    syncRunMode,
    altitude() {
      let lift = down('KeyE', 'Space') - down('KeyQ', 'KeyC')
      for (const direction of vertical.values()) lift += direction
      return clamp(lift, -1, 1)
    },
    read(dt = 0) {
      const side = clamp(dx + down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'), -1, 1)
      const forward = clamp(-dy + down('KeyW', 'ArrowUp') - down('KeyS', 'ArrowDown'), -1, 1)
      syncRunMode()
      if (running && (!actions.active() || actions.flight())) stopRun()
      return {
        side,
        forward,
        fast: (running && !!(dx || dy)) || !!down('ShiftLeft', 'ShiftRight'),
      }
    },
  }
}
