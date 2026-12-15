import * as T from 'three/webgpu'
import { load, source } from './assets.js'
import { Inlet, dt, index, west, south, w, h, cell } from './model.js'
import { waterState, water } from './water.js'
import { landscape } from './landscape.js'
import { life } from './life.js'
import { routePose, routeTicks, summary, views } from './route.js'
import { percentages, readResolution, renderSize } from '../src/resolution.js'
import { clamp } from '../src/coast.js'

const el = (id) => document.getElementById(id)
const params = new URLSearchParams(location.search)
const verify = params.has('verify')
const forced = params.get('backend') === 'webgl'
let failed = false
function address(gl) {
  const url = new URL(location.href)
  if (gl) url.searchParams.set('backend', 'webgl')
  else url.searchParams.delete('backend')
  url.searchParams.set('scale', el('scale').value || '100')
  return url.href
}
function fail(error, allowFallback) {
  if (failed) return
  failed = true
  if (allowFallback && !forced && !verify) {
    location.replace(address(true))
    return
  }
  console.error(error)
  el('loading').hidden = false
  el('progress').textContent = 'Could not start this view. ' + error.message
  el('retry').href = address(true)
  el('retry').hidden = false
  if (verify) window.inletError = String(error)
}

function sound() {
  let tracks = []
  let enabled = false
  const button = el('sound')
  const mute = () => tracks.forEach((a) => a.pause())
  const play = () =>
    Promise.all(tracks.map((a) => a.play())).catch(() => {
      enabled = false
      mute()
      button.setAttribute('aria-pressed', 'false')
      button.querySelector('use').setAttribute('href', '#mute')
    })
  button.onclick = () => {
    if (!tracks.length)
      tracks = ['creek', 'sea', 'leaves'].map((id) => {
        const a = new Audio(source('cove-' + id + '.ogg'))
        a.volume = 0.18
        a.loop = true
        return a
      })
    enabled = !enabled
    button.setAttribute('aria-pressed', enabled)
    button.querySelector('use').setAttribute('href', enabled ? '#unmute' : '#mute')
    if (enabled) play()
    else mute()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) mute()
    else if (enabled) play()
  })
  return (s, under, paused) => {
    if (!enabled) return
    const gain = paused ? 0 : under ? 0.21 : 0.74
    tracks[0].volume = gain * (0.32 + 0.48 * s.rain)
    tracks[1].volume = gain * (0.34 + 0.26 * s.rain)
    tracks[2].volume = gain * (0.28 + 0.65 * s.rain)
  }
}

function adapter(renderer) {
  if (renderer.backend.isWebGPUBackend) {
    const info = renderer.backend.device.adapterInfo
    return info?.description || [info?.vendor, info?.architecture].filter(Boolean).join(' ') || 'WebGPU'
  }
  const gl = renderer.getContext()
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
}
async function start() {
  let storage
  try {
    storage = window.localStorage
  } catch {}
  const requested = Number(params.get('scale'))
  const scale = el('scale')
  for (const n of percentages) scale.add(new Option(n + '%', n))
  scale.value = percentages.includes(requested) ? requested : readResolution(storage)
  el('backend').value = forced ? 'webgl' : 'auto'
  el('backend').onchange = () => location.assign(address(el('backend').value === 'webgl'))

  const renderer = new T.WebGPURenderer({ forceWebGL: forced || !navigator.gpu, antialias: false })
  renderer.onDeviceLost = (info) =>
    fail(new Error(info.message || 'Graphics device lost'), renderer.backend.isWebGPUBackend)
  await renderer.init()
  const gpu = !!renderer.backend.isWebGPUBackend
  const api = gpu ? 'WebGPU' : 'WebGL 2'
  const device = adapter(renderer)
  el('api').textContent = api
  const canvas = renderer.domElement
  el('stage').appendChild(canvas)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(56, 1, 0.022, 245)
  const assets = await load()
  el('progress').textContent = 'Preparing ' + api + ' water'
  const state = waterState()
  const light = landscape(scene, assets, state)
  const wash = water(scene, renderer, assets, state)
  const animate = life(scene, assets)
  const mix = sound()
  let model = new Inlet(),
    view = 0,
    paused = false,
    dirty = true,
    last = 0,
    carry = 0
  let yaw = 0,
    pitch = 0,
    zoom = 1
  let comparing = false,
    frames = [],
    missed = 0,
    intervals = [],
    lastPanel = 0
  const panel = el('panel')
  const clock = () => performance.now()
  let hintUntil = 0,
    lastHud = 0
  function resize() {
    const display = { width: canvas.clientWidth, height: canvas.clientHeight }
    const limits =
      display.width > display.height ? { width: 1920, height: 1200 } : { width: 1200, height: 1920 }
    const size = renderSize(display, devicePixelRatio, limits, Number(scale.value))
    renderer.setSize(size.width, size.height, false)
    camera.aspect = display.width / display.height
    el('hardware').textContent = api + ' · ' + size.width + ' × ' + size.height + ' · ' + device
    dirty = true
    intervals = []
    last = 0
  }
  function openPanel(open) {
    panel.hidden = !open
    if (open) panel.scrollTop = 0
    el('settings').setAttribute('aria-expanded', open)
  }
  el('settings').onclick = () => openPanel(panel.hidden)
  el('close').onclick = () => openPanel(false)

  function stopRoute(complete = false) {
    if (!comparing) return
    comparing = false
    el('run').textContent = 'Run 20 s comparison'
    el('results').hidden = false
    el('results').textContent = complete
      ? api +
        ' · ' +
        canvas.width +
        ' × ' +
        canvas.height +
        ' · ' +
        summary(frames) +
        ' · ' +
        missed +
        ' skipped steps'
      : 'Comparison stopped'
    if (complete) openPanel(true)
  }
  function pause(value) {
    paused = value
    last = 0
    el('pause').setAttribute('aria-label', paused ? 'Resume' : 'Pause')
    el('pause')
      .querySelector('use')
      .setAttribute('href', paused ? '#playIcon' : '#pauseIcon')
    dirty = true
  }
  function select(i) {
    view = (i + views.length) % views.length
    yaw = pitch = 0
    zoom = 1
    dirty = true
    el('count').textContent = 'View 0' + (view + 1) + ' / 0' + views.length
    el('angle').textContent = views[view][0]
  }
  function restart() {
    stopRoute()
    model = new Inlet()
    select(0)
    carry = 0
    pause(false)
  }
  function compare() {
    if (comparing) {
      stopRoute()
      return
    }
    restart()
    comparing = true
    frames = []
    missed = 0
    model.storm()
    el('run').textContent = 'Stop comparison'
    el('results').hidden = true
    openPanel(false)
  }
  function changeSize() {
    stopRoute()
    resize()
  }
  scale.onchange = changeSize
  window.addEventListener('resize', changeSize)
  document.addEventListener('visibilitychange', () => {
    stopRoute()
    last = 0
    carry = 0
    dirty = true
  })
  el('prev').onclick = () => {
    stopRoute()
    select(view - 1)
  }
  el('next').onclick = () => {
    stopRoute()
    select(view + 1)
  }
  el('pause').onclick = () => {
    stopRoute()
    pause(!paused)
  }
  el('storm').onclick = () => {
    stopRoute()
    model.storm()
    pause(false)
  }
  el('branch').onclick = () => {
    stopRoute()
    model.changeBranch()
    pause(false)
  }
  el('reset').onclick = restart
  el('run').onclick = compare
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      openPanel(false)
      stopRoute()
      return
    }
    if (
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLButtonElement ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return
    const action = {
      arrowright: 'next',
      arrowleft: 'prev',
      ' ': 'pause',
      b: 'run',
      r: 'reset',
      s: 'storm',
    }[e.key.toLowerCase()]
    if (action && !e.repeat) {
      e.preventDefault()
      el(action).click()
    }
  })

  // Project a tap onto the visible channel. Refine against the local free
  // surface, including when looking up from below. Reject dry grid cells.
  const ray = new T.Raycaster(),
    point = new T.Vector3()
  function contact(x, y) {
    ray.setFromCamera(
      { x: (2 * x) / canvas.clientWidth - 1, y: 1 - (2 * y) / canvas.clientHeight },
      camera,
    )
    const { direction, origin } = ray.ray
    if (Math.abs(direction.y) < 0.02) return
    let level = model.level(origin.x, origin.z)
    for (let i = 0; i < 3; i++) {
      const distance = (level - origin.y) / direction.y
      if (distance < 0 || distance > 15) return
      ray.ray.at(distance, point)
      level = model.level(point.x, point.z)
    }
    if (
      point.x < west ||
      point.x > west + w * cell ||
      point.z < south ||
      point.z > south + cell * h ||
      model.flow.depth[index(point.x, point.z)] < 0.035
    )
      return
    model.disturb(point.x, point.z)
    if (paused) pause(false)
    dirty = true
  }
  let drag
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary) return
    if (!panel.hidden) {
      openPanel(false)
      return
    }
    stopRoute()
    canvas.setPointerCapture(e.pointerId)
    drag = { x: e.clientX, y: e.clientY, yaw, pitch, moved: false }
  }
  canvas.onpointermove = (e) => {
    if (!e.isPrimary || !drag) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 5) return
    drag.moved = true
    yaw = drag.yaw - (dx * 0.005) / zoom
    pitch = drag.pitch - (dy * 0.004) / zoom
    dirty = true
  }
  canvas.onpointerup = (e) => {
    if (!e.isPrimary || !drag) return
    if (!drag.moved) contact(e.clientX, e.clientY)
    drag = null
  }
  canvas.onpointercancel = () => {
    drag = null
  }
  canvas.onwheel = (e) => {
    stopRoute()
    zoom = clamp(zoom * Math.exp(-0.001 * e.deltaY), 0.8, 1.94)
    dirty = true
  }
  function pose() {
    const p = comparing ? routePose(model.time) : views[view].slice(1)
    camera.position.set(...p)
    camera.rotation.order = 'YXZ'
    camera.lookAt(...p.slice(3))
    camera.rotation.y += yaw
    camera.rotation.x = clamp(camera.rotation.x + pitch, -1.56, 1.56)
    camera.fov = camera.aspect < 1 ? 69 : 56
    camera.zoom = zoom
    camera.updateProjectionMatrix()
  }
  function hud(now) {
    if (!dirty && now - lastHud < 92) return
    lastHud = now
    const age = model.age
    const ongoing = age < 18
    const count = model.leaves.filter((l) => l.stuck).length
    const catches = count === 1 ? '1 leaf caught' : count + ' leaves caught'
    const hint = el('hint')
    hint.style.opacity = comparing || paused || ongoing || now < hintUntil ? '1' : '0'
    hint.textContent = comparing
      ? 'Comparison  ·  ' + model.time.toFixed(1) + ' / 20 s'
      : paused
        ? 'Paused'
        : ongoing
          ? (age < 3.5
              ? 'Rain building'
              : age < 4.45
                ? 'Storm surge'
                : age < 11
                  ? 'High water'
                  : 'Water receding') +
            '  ·  ' +
            (innerWidth <= 1040 ? catches : Math.ceil(18 - age) + ' s left')
          : 'Drag to look  ·  Tap the water'
    el('storm').querySelector('span').textContent = ongoing ? 'Restart storm' : 'Start storm'
    el('branch').querySelector('span').textContent = model.down ? 'Lift branch' : 'Drop branch'
    el('depth').textContent = model.flow.depth[index(0, 1.5)].toFixed(2) + ' m'
    el('caught').textContent = catches
    if (!panel.hidden && now - lastPanel > 500) {
      el('pacing').textContent = paused ? 'Paused' : summary(intervals)
      lastPanel = now
    }
  }
  function draw() {
    pose()
    const { x, y, z } = camera.position
    const under = y < model.level(x, z)
    state.update(model)
    light(model, under)
    animate(model, under)
    wash(model, under)
    renderer.render(scene, camera)
    mix(model, under, paused)
    hud(clock())
    dirty = false
  }
  function advance(ticks) {
    for (let i = 0; i < ticks; i++) {
      model.step()
      if (comparing && model.tick === routeTicks) break
    }
    draw()
    if (comparing && model.tick === routeTicks) {
      select(1)
      stopRoute(true)
      pause(true)
    }
  }
  function loop(now) {
    if (failed) return
    try {
      if (!document.hidden) {
        if (!paused) {
          const elapsed = last ? Math.max(now - last, 0) : 0
          last = now
          if (elapsed) {
            intervals.push(elapsed)
            if (intervals.length > 180) intervals.shift()
            if (comparing) frames.push(elapsed)
          }
          carry += elapsed / 1000
          const steps = Math.floor(carry / dt)
          carry -= steps * dt
          if (comparing) missed += Math.max(0, steps - 8)
          advance(Math.min(steps, 8))
        } else if (dirty) draw()
        else hud(now)
      }
      requestAnimationFrame(loop)
    } catch (e) {
      fail(e, gpu)
    }
  }
  resize()
  try {
    draw()
    if (gpu) await renderer.backend.device.queue.onSubmittedWorkDone()
  } catch (e) {
    fail(e, gpu)
    return
  }
  if (failed) return
  el('loading').hidden = true
  hintUntil = clock() + 8500
  if (verify) {
    window.inlet = {
      api,
      advance,
      get model() {
        return model
      },
      get comparing() {
        return comparing
      },
      get paused() {
        return paused
      },
      get view() {
        return view
      },
      get yaw() {
        return yaw
      },
      renderer,
    }
  } else requestAnimationFrame(loop)
}
start().catch((error) => fail(error, false))
