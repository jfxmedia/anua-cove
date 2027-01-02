import { rainStart, replayWeather, visitWeather } from './rain-cycle.js'
import { autoTrace } from './auto-trace.js'
import { settingsTabs } from './settings-tabs.js'
import { stopsFor, stopSeconds, settle, islandRun, islandStep, finishStop, compareIsland, plotFrames } from './island-test.js'
import { fallsView } from './jungle-creek.js'
import { trailStart } from './mountain.js'
import { cliffStart, pocketStart } from './headland.js'
import { islandClock, formatTime, isNight, referenceHour, hourMs, maxFrameSeconds } from './day.js'
import {
  autoResolution,
  phoneGraphics,
  superResolution,
  readSuperResolution,
  readReconstructionProfile,
  saveReconstructionProfile,
  readReconstruction,
  saveReconstruction,
  startPercent,
  percentages,
  readEffects,
  saveEffects,
  readResolution,
  saveResolution,
  renderSize,
  readReflections,
  saveReflections,
} from './resolution.js'
import { waterSettings } from './quality.js'
import { readSeaProfile } from './sea-profile.js'
import { bindWaterLayers } from './water-layers.js'
import { shoreSchedule } from './shore-worker.js'
import FallsWorker from './cascade-thread.js?worker&inline'
import PoolWorker from './pool-thread.js?worker&inline'
import { clearWave, sendWave } from './sets.js'
import { assets } from './geometry.js'
import { createView, reconstructionMode } from './renderer.js'
import { freeCamera } from './camera.js'
import { Walker } from './physics.js'
import { coveSound } from './sound.js'
import { bindAction, controls } from './input.js'
import { quickGI, quickResolution } from './mobile-quick.js'
import { createDisplay, isHandheld } from './display.js'
import { desktopInstall, windowsLaunch } from './desktop-install.js'
import { duration, runStep, beachStart, beachStep } from './route.js'
import { compressedScenery, compressionLabel } from '../gpu/scenery-textures.js'
import { prepareGpuRenderer } from '../gpu/renderer.js'
import {
  openingFrames,
  coveProfile,
  beachPacing,
  sparseCove,
  coveSeconds,
  coveWarmup,
  coveRepeats,
  summarize,
  metricString,
  walkProfile,
  walkTotals,
  sectionNames,
  walkSummary,
} from './telemetry.js'
import { createStudy } from '../water/study.js'
import { takeInvitation, submitWalk } from './private-walk.js'
import { land } from './coast.js'
const $ = (id) => document.getElementById(id),
  body = document.body,
  canvas = $('scene')
const params = new URLSearchParams(location.search)
const pc = document.documentElement.hasAttribute('data-pc')
const studyPage = document.documentElement.hasAttribute('data-study')
const openPC = windowsLaunch(window)
const api = 'WebGPU'
const invitation = pc || location.pathname === '/gpu/' ? null : takeInvitation(location, window.history)
const touch = isHandheld()
const schedule = shoreSchedule(touch, navigator.hardwareConcurrency, params.get('shoreWorker'))
body.classList.toggle('touch', touch)
if (!touch && location.protocol === 'https:') desktopInstall(window, $('install'))
async function main() {
  const progress = $('loading').querySelector('progress')
  const stage = (label, value) => {
    $('state').textContent = label
    progress.value = value
  }
  // Check for an adapter before starting the large asset downloads.
  const seaProfile = globalThis.anuaFiles ? null : readSeaProfile(params, touch, pc)
  const startRenderer = await prepareGpuRenderer(canvas, showFailure, pc, seaProfile, touch && !pc)
  let storage
  try {
    if (!params.has('verify')) storage = window.localStorage
  } catch {}
  // The verification control changes only the ASTC foliage maps.
  const foliage = touch && !pc && !(params.has('verify') && params.get('foliageCompression') === '0')
  const compressed = compressedScenery(startRenderer.features, readEffects(storage, touch) === 'full', foliage)
  const [{ renderer, driver }, loaded] = await Promise.all([
    startRenderer(),
    assets((p) => {
      progress.value = p * 60
    }, compressed).finally(() => compressed?.dispose()),
  ])
  const compressedMaps = Object.entries(loaded.tex)
    .filter(([, texture]) => texture.isCompressedTexture)
    .map(([id, texture]) => [id, compressionLabel(texture.format)]).sort(([a], [b]) => a.localeCompare(b))
  $('driver').textContent = driver
  const caps = renderer.capabilities
  const slots = `Per stage · ${caps.enabledTextures} of ${caps.maxTextures} textures, ${caps.enabledSamplers} of ${caps.maxSamplers} samplers enabled`
  const gpuLimits =
    slots +
    ' · ' +
    (caps.separateSea ? 'Separate foam and ripple maps' : 'Foam and ripples in one array') +
    ` · Workgroup memory ${caps.enabledWorkgroupBytes / 1024} of ${caps.maxWorkgroupBytes / 1024} KiB`
  stage('Preparing light and water', 62)
  await new Promise(requestAnimationFrame)
  // One shared sea per visit. Keep it through resets and profile changes.
  // Verification uses the same reproducible seed as the offline sampler.
  if (!params.has('verify')) loaded.seaSeed = crypto.getRandomValues(new Uint32Array(1))[0]
  loaded.study = createStudy()
  const experiment = reconstructionMode(params, storage)
  const spatial = !pc && touch && params.get('upscale') === 'spatial'
  const singleSample = !pc && params.get('msaa') === '1'
  const motionStudy = touch && singleSample && params.has('verify') && params.get('motionInputs') === '1'
  const upscale = $('superResolution')
  // An explicit renderer study owns the sampling policy for that visit.
  const studySampling = !!(experiment || singleSample || spatial || params.get('temporal') === '1' || seaProfile)
  let resolutionMode = experiment?.initialScale ?? readResolution(storage, touch, !studySampling)
  upscale.parentElement.hidden = studySampling
  upscale.value = readSuperResolution(studySampling ? null : storage, resolutionMode)
  const quickUpscale = quickResolution(
    $('quickResolution'), upscale, touch ? storage : null, chooseResolution, studySampling,
  )
  function sampling() {
    if (experiment) return experiment.name
    if (upscale.value === 'aa') return 'aa'
    return upscale.value === 'native' || upscale.value === 'custom' ? null : 'reconstruct'
  }
  const view = createView(renderer, loaded, params.get('temporal') === '1', touch,
    singleSample, spatial, seaProfile, motionStudy, sampling())
  stage('Preparing the coast', 70)
  await new Promise(requestAnimationFrame)
  // Every full-island entry uses the same launch defaults, including old study bookmarks.
  const opened = Date.now()
  const timeline = islandClock(opened, params.get('hour'))
  let hour = timeline.read(opened)
  await view.prepare(hour, stage)
  const player = new Walker(
    view.colliders,
    (...a) => {
      view.water.impact(...a)
      view.riverBirds.disturb(a[0], a[1], a[3])
      view.seabirds.disturb(a[0], a[1], a[3])
      sound.impact(...a)
    },
    (...a) => {
      if (!a[6]) view.memory.stepAt(...a)
      sound.footfall(...a)
    },
    (x, z, t) => view.swash.level(x, z, t),
    (x, z) => view.swash.local(x, z),
    loaded.seaSeed,
  )
  const sound = coveSound(view, player, storage)
  let time = 1.3,
    percent = startPercent(upscale.value, resolutionMode, touch),
    pixels,
    last = 0,
    sampled = 0,
    foregroundMs = 0,
    completedWalks = 0,
    benchmark = null,
    lastRun = null,
    ready = false,
    manual = false,
    flight = null
  const display = createDisplay({
    mobile: touch,
    landscape: $('landscape'),
    fullscreen: $('fullscreen'),
    resize() {
      input.clear()
      if (benchmark) endTest(false)
      resize()
    },
  })
  const frames = [],
    opening = openingFrames()
  const scale = autoResolution(), trace = autoTrace()
  const autoDetails = document.createElement('small')
  autoDetails.id = 'autoStats'
  $('rates').after(autoDetails)
  let autoTimer
  function pauseAuto() {
    scale.pause()
    trace.reset()
  }
  function prepareBasins() {
    const { swash } = view
    if (swash.parallel?.pipeline && !swash.pool.trails.enabled && params.get('basinWorker') !== '0')
      swash.enableBasins(() => new PoolWorker())
  }
  bindWaterLayers($, storage, (layers) => {
    if (benchmark) endTest(false)
    view.water.setLayers(layers)
    view.resetHistory()
    prepareBasins()
  })
  const selector = $('renderScale')
  const auto = new Option('Auto', 'auto')
  const targetFps = touch ? 30 : 60
  const sharpness = $('sharpness')
  const tracking = $('surfaceTracking')
  const profile = $('reconstructionProfile')
  const profileInfo = $('profileInfo')
  profile.value = studySampling ? 'classic' : readReconstructionProfile(storage)
  const tuning = readReconstruction(storage)
  $('sharpening').hidden = studySampling
  $('scaleInfo').hidden = studySampling
  sharpness.value = String(tuning.sharpness)
  tracking.checked = tuning.tracking

  function applySharpness() {
    if (flight) flight.dirty = true
    $('sharpnessValue').value = sharpness.value + '%'
    view.setSharpness(studySampling ? 0 : sharpness.valueAsNumber / 100)
  }
  function applyTracking() {
    const active = !studySampling && !!sampling()
    tracking.parentElement.hidden = tracking.disabled = !active
    view.setSurfaceTracking(active && tracking.checked)
  }
  function applyProfile() {
    const effect = view.reconstruction
    const active = !studySampling && !!effect?.active
    profile.parentElement.hidden = profile.disabled = profileInfo.hidden = !active
    if (effect?.active) effect.setProfile(profile.value)
    if (!active) return
    const detail = {
      advanced: 'Protects fine edges',
      neural: sampling() === 'aa' ? 'Advanced at native size' : 'Rebuilds fine detail',
      linear: 'Experimental highlight blending',
      classic: 'Original smoothing',
    }
    profileInfo.textContent = effect.phases + '-frame cycle · ' + detail[profile.value]
      + (effect.tiled ? ' · Shared samples' : '')
  }
  profile.onchange = () => {
    if (profile.disabled) return
    if (benchmark) endTest(false)
    if (flight) flight.dirty = true
    applyProfile()
    pauseAuto()
    if (!saveReconstructionProfile(storage, profile.value) && !params.has('verify'))
      console.warn('Reconstruction set for this visit')
  }
  sharpness.oninput = () => {
    if (benchmark) endTest(false)
    applySharpness()
  }
  sharpness.onchange = tracking.onchange = () => {
    if (benchmark) endTest(false)
    applySharpness()
    applyTracking()
    pauseAuto()
    if (!saveReconstruction(storage, sharpness.valueAsNumber, tracking.checked) && !params.has('verify'))
      console.warn('Image settings set for this visit')
  }
  const effects = $('effectScale')
  const autoEffects = effects.querySelector('option[value="auto"]')
  let explicitEffects = false
  try {
    explicitEffects = !!storage?.getItem('anua.effectScale')
  } catch {}
  function defaultEffects() {
    if (explicitEffects) return
    effects.value = resolutionMode === 'auto' ? 'auto' : readEffects(null, touch)
  }
  effects.value = readEffects(storage, touch)
  defaultEffects()
  effects.onchange = () => {
    explicitEffects = true
    if (benchmark) endTest(false)
    resize()
    if (!saveEffects(storage, effects.value) && !params.has('verify'))
      console.warn('Effect resolution set for this visit')
  }
  const reflections = $('reflections')
  reflections.value = readReflections(storage, touch)
  view.setAdaptiveReflections(reflections.value === 'adaptive')
  reflections.onchange = () => {
    if (benchmark) endTest(false)
    pauseAuto()
    view.setAdaptiveReflections(reflections.value === 'adaptive')
    showPreset()
    if (!saveReflections(storage, reflections.value) && !params.has('verify'))
      console.warn('Reflections set for this visit')
  }
  for (const value of percentages) {
    const label = value === 100 ? '100% · Native' : value + '%'
    selector.add(new Option(label, String(value)))
  }
  function chooseResolution(value, mode) {
    if (benchmark) endTest(false)
    resolutionMode = value
    upscale.value = mode
    defaultEffects()
    percent = startPercent(mode, value, touch)
    resize()
    if (!saveResolution(storage, value, mode) && !params.has('verify'))
      console.warn('Resolution set for this visit')
  }
  selector.onchange = () => {
    const value = selector.value === 'auto' ? 'auto' : Number(selector.value)
    chooseResolution(value, value === 100 ? 'native' : 'custom')
  }
  upscale.onchange = () => {
    const mode = upscale.value
    // Custom keeps the current input size, including Automatic's last step.
    chooseResolution(mode === 'custom' ? percent : superResolution[mode], mode)
  }
  function showPreset() {
    if (!touch) return
    for (const [name, preset] of Object.entries(phoneGraphics)) {
      const active =
        upscale.value === 'custom' &&
        resolutionMode === preset.resolution &&
        effects.value === preset.effects &&
        reflections.value === preset.reflections
      const button = $(name + 'Graphics')
      button.classList.toggle('selected', active)
      button.setAttribute('aria-pressed', active)
    }
  }
  if (touch) {
    $('mobileGraphics').hidden = false
    for (const [name, preset] of Object.entries(phoneGraphics)) {
      $(name + 'Graphics').onclick = () => {
        if (benchmark) endTest(false)
        explicitEffects = true
        upscale.value = 'custom'
        resolutionMode = preset.resolution
        percent = startPercent(upscale.value, resolutionMode, touch)
        effects.value = preset.effects
        reflections.value = preset.reflections
        view.setAdaptiveReflections(reflections.value === 'adaptive')
        resize()
        const saved = [
          saveResolution(storage, resolutionMode),
          saveEffects(storage, effects.value),
          saveReflections(storage, reflections.value),
        ]
        if (!saved.every(Boolean) && !params.has('verify')) console.warn('Graphics set for this visit')
      }
    }
  }
  const resolution = () => pixels.width + ' × ' + pixels.height
  // The canvas keeps its native size up to the device limits.
  const limits = { width: caps.maxTextureSize, height: caps.maxTextureSize }
  function resize(automatic = false) {
    if (flight) flight.dirty = true
    if (!automatic) {
      showPreset()
      applySharpness()
      applyTracking()
      // Only phone profiles offer a separate non-temporal Auto setting.
      if (touch || resolutionMode === 'auto') {
        if (!auto.parentElement) selector.add(auto, 0)
      } else auto.remove()
      selector.value = String(resolutionMode)
      // Legacy Max Auto starts at Full. Automatic starts at the device
      // default unless the player explicitly picked Auto effects.
      const fullAuto = resolutionMode === 'auto' && (explicitEffects || upscale.value !== 'automatic')
      const ceiling = fullAuto ? 'full' : readEffects(null, touch)
      const preset = effects.value === 'auto' ? ceiling : null
      scale.reset(preset, resolutionMode === 'auto', 1000 / targetFps, upscale.value === 'automatic')
      trace.reset()
      autoDetails.hidden = !preset && resolutionMode !== 'auto'
      autoDetails.textContent = trace.label
      autoTimer?.dispose()
      autoTimer = preset || resolutionMode === 'auto' ? renderer.timing() : null
    }
    autoEffects.text = scale.effects ? 'Auto · ' + scale.effects : 'Auto'
    auto.text = resolutionMode === 'auto' ? 'Auto · ' + percent + '%' : 'Auto'
    pixels = renderSize(display, devicePixelRatio, limits, percent)
    const { width, height, outputWidth, outputHeight } = pixels
    const detail = scale.effects ?? effects.value
    const breakers = view.water.breakers.setFullDetail(!touch || detail === 'full')
    $('textureLimits').textContent = gpuLimits + ` · Up to ${breakers} visible breakers`
    view.resize(
      width,
      height,
      display.width / display.height,
      outputWidth,
      outputHeight,
      detail,
      sampling(),
    )
    // The first temporal selection creates the reconstruction pass inside resize.
    applyProfile()
    $('manualScale').hidden = !studySampling && upscale.value !== 'custom'
    const temporal = view.reconstruction?.active
    const nativeAA = upscale.value === 'aa'
    quickUpscale.sync()
    if (!studySampling) {
      $('activeScale').textContent = percent + '%'
      $('outputSize').textContent = resolution() + ' → ' + outputWidth + ' × ' + outputHeight
      let description = temporal ? 'Temporal upscaling' : 'Manual · Temporal off'
      if (upscale.value === 'native') description = 'Full size · Temporal off'
      if (nativeAA) description = 'Full size · Temporal AA'
      if (upscale.value === 'automatic') description = 'Temporal · ' + targetFps + ' FPS target'
      $('superInfo').textContent = description
    }
    $('internal').textContent = detail + ' · ' + percent + '% · ' + resolution() +
      (view.spatialActive ? ' · Upscale spatial' : '') +
      (temporal ? ' · Temporal reconstruction' : experiment ? ' · 1× control' : '') +
      (nativeAA ? ' · Native AA' : '') +
      (view.seaProfile ? ' · Sea diagnostic ' + view.seaProfile : '')
    $('resolution').textContent = 'Three.js · ' + api + ' · ' + resolution()
    frames.length = 0
  }
  function setPerspective(third) {
    if (benchmark) return
    if (player.third !== third) view.resetHistory()
    player.third = third
    for (const id of ['swapView', 'quickView']) {
      const swap = $(id)
      swap.setAttribute('aria-label', third ? 'Switch to first person' : 'Switch to third person')
      swap.querySelector('use').setAttribute('href', third ? '#eyeView' : '#personView')
    }
    for (const [id, active] of [
      ['firstPerson', !third],
      ['thirdPerson', third],
    ]) {
      $(id).classList.toggle('selected', active)
      $(id).setAttribute('aria-pressed', active)
    }
  }
  function toggleView() {
    setPerspective(!player.third)
  }
  const gi = quickGI([$('gi'), $('quickGI')], view, () => !ready || !!benchmark || loaded.study.running)
  const toggleGI = gi.toggle
  let lastMinute = -1
  function clock(h, seek = false) {
    hour = h
    const minute = Math.floor(h * 60 + 1e-7)
    if (!seek && minute === lastMinute) return
    lastMinute = minute
    const stamp = formatTime(h)
    if (!seek) $('hour').value = Math.min(23.95, h)
    $('hour').setAttribute('aria-valuetext', stamp)
    $('time').textContent = stamp
    $('clock')
      .querySelector('use')
      .setAttribute('href', isNight(h) ? '#moon' : '#sun')
    $('clock').setAttribute('aria-label', 'Island time ' + stamp + ', change time of day')
  }
  const gear = $('gear'),
    quick = $('quick')
  function showQuick(open) {
    quick.inert = !open
    gear.setAttribute('aria-expanded', String(open))
  }
  gear.onclick = () => showQuick(quick.inert)
  document.addEventListener('pointerdown', (event) => {
    if (!quick.inert && !gear.contains(event.target) && !quick.contains(event.target)) showQuick(false)
  })
  function close() {
    showQuick(false)
    $('invitation').hidden = $('panel').hidden = $('result').hidden = true
    body.classList.remove('menu')
    $('settings').setAttribute('aria-expanded', 'false')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  function lockOff() {
    if (document.pointerLockElement) document.exitPointerLock()
    body.classList.remove('clean')
    input.clear()
  }
  const selectSettings = settingsTabs($)
  function settings() {
    if (!$('panel').hidden) {
      close()
      return
    }
    if (benchmark) endTest(false)
    lockOff()
    close()
    body.classList.add('menu')
    autoDetails.textContent = trace.label
    $('panel').hidden = false
    $('playPage').scrollTop = 0
    $('settings').setAttribute('aria-expanded', 'true')
  }
  function showMetrics(on = !$('pin').checked) {
    $('pin').checked = on
    $('telemetry').hidden = !on
  }
  function bigWave() {
    if (!ready || benchmark || flight || loaded.study.running || body.classList.contains('menu')) return
    sendWave(time)
  }
  const viewpoints = [
    { key: 'cove', label: 'Cove' },
    { key: 'falls', label: 'Falls' },
    { key: 'mid-trail', label: 'Mid-trail' },
    { key: 'summit', label: 'Summit' },
  ]
  let destination
  function syncView(current) {
    const index = viewpoints.findIndex(view => view.key === current)
    destination = viewpoints[(index + 1) % viewpoints.length]
    const button = $('nextView')
    button.setAttribute('aria-label', 'Next view, ' + destination.label)
  }
  function nextView() {
    if (!ready || benchmark || flight || loaded.study.running || body.classList.contains('menu')) return
    const { key } = destination
    // A pending water update may finish after the move. Skip that draw
    // and let the next frame sample the new spot on the same island clock.
    manualEpoch++
    showQuick(false)
    input.clear()
    player.relocate(starts.get(key))
    view.cameraCut()
    swimControls()
    syncView(key)
  }
  function reset(location = 'trail') {
    if (benchmark) endTest(false)
    close()
    player.reset()
    syncView(location)
    gi.sync() // Water comparisons reset the view on entry and exit.
    time = 1.3
    weather(time, hour, true)
    view.reset()
    sound.reset()
    input.clear()
  }
  function beginTest(mode) {
    if (!ready) return
    if (benchmark) {
      endTest(false)
      return
    }
    lockOff()
    reset()
    const island = ['island', 'endurance', 'water-detail'].includes(mode) ? islandRun(mode) : null
    const motion = mode === 'motion'
    const cove = motion || mode === 'cove'
    if (cove || island) setPerspective(false)
    clock(cove ? 12 : referenceHour)
    if (!cove && !island) $('telemetry').hidden = false
    $('running').hidden = false
    $('swapView').disabled = true
    body.classList.add('testing')
    benchmark = {
      cove,
      motion,
      island,
      repeat: cove || island ? -1 : undefined,
      foregroundSeconds: foregroundMs / 1000,
      start: null,
      elapsed: 0,
      frames: [],
      workload: [],
      gpu: renderer.timing(),
      previous: null,
    }
    gi.sync()
    benchmark.bar = $('running').querySelector('div')
    Object.assign(benchmark.bar.style, { width: '100%', transformOrigin: 'left', transform: 'scaleX(0)' })
  }
  function sceneCounters() {
    return {
      waterContacts: view.water.wash.contacts, ledgeDrips: view.water.wash.drips,
      diveBubbles: view.water.air.total, waveletSteps: view.water.wavelets.stats.steps,
      sprayReturns: view.water.wavelets.stats.drops, rippleImpacts: view.water.wavelets.stats.impacts,
      seaMist: view.water.haze.total, swimTime: player.swimTime, swam: player.swam,
      underTime: player.underTime, dives: player.dives, strokes: player.strokes,
      distance: player.distance, wetSteps: player.wetSteps, splashes: player.splashes, jumps: player.jumps,
    }
  }
  function endTest(success) {
    const run = benchmark
    benchmark = null
    if (!run) return
    if (run.island) clearWave()
    run.gpu?.dispose()
    body.classList.remove('testing')
    showMetrics($('pin').checked)
    $('running').hidden = true
    $('swapView').disabled = false
    gi.sync()
    if (!success) return
    const { island } = run
    if (island) {
      run.frames = island.intervals
      run.elapsed = run.frames.reduce((a, b) => a + b, 0) / 1000
    }
    const beach = run.cove && coveProfile(run.frames, run.workload)
    if (run.cove && !beach) {
      console.warn('Incomplete beach test. Try again.')
      return
    }
    if (beach) {
      run.frames = beach.frames
      run.workload = beach.work
      run.elapsed = beach.seconds
    }
    const data = summarize(run.frames)
    if (!data) {
      console.warn('No frame samples')
      return
    }
    const counts = island?.counters ?? sceneCounters()
    lastRun = {
      timestamp: new Date().toISOString(),
      version: $('version').textContent,
      route: pc ? '/pc/' : studyPage ? (location.pathname === '/water/' ? '/water/' : '/gpu/') : '/',
      renderPercent: percent,
      effectScale: scale.effects ?? effects.value,
      effectSizes: view.effects,
      outputResolution: pixels.outputWidth + ' × ' + pixels.outputHeight,
      samples: view.samples,
      ...(view.spatialActive && { upscale: 'spatial' }),
      ...(view.reconstruction?.active
        ? { upscale: 'reconstruct', reconstructionBytes: view.reconstruction.bytes }
        : experiment && { upscale: 'control' }),
      ...(view.seaProfile && { seaProfile: view.seaProfile }),
      walkNumber: ++completedWalks,
      foregroundSeconds: run.foregroundSeconds,
      browser: navigator.userAgent,
      renderer: 'Three.js r187 · ' + api,
      driver,
      renderPath: {
        sea: caps.separateSea ? 'separate' : 'array',
        textures: caps.enabledTextures,
        samplers: caps.enabledSamplers,
        astc: startRenderer.features.has('texture-compression-astc'),
        compressedMaps,
        ...(view.water.adaptive && { adaptiveWater: true }),
        ...(view.gpuFoliage && { gpuFoliage: true }),
        ...(view.clusterLod && { clusterLod: true }),
        ...(view.reconstruction?.active && view.reconstruction.tiled && { resolveTiles: true }),
        resolutionMode,
        ...(!studySampling && sharpness.valueAsNumber > 0 && { sharpness: sharpness.valueAsNumber }),
        ...(!studySampling && view.reconstruction?.active && {
          superResolution: upscale.value, surfaceTracking: tracking.checked,
          reconstructionProfile: profile.value,
        }),
        temporal: !!(view.temporal || view.reconstruction?.active),
      },
      view: player.third ? 'Third person' : 'First person',
      fixedShadowFrames: counts.fixed ?? run.workload.filter((s) => s.fixed).length,
      movingShadowFrames: counts.moving ?? run.workload.filter((s) => s.moving).length,
      quality: 'High',
      reflections: reflections.value,
      lighting: 'Advanced',
      gi: view.indirect.mode === 'on' ? 'On' : 'Off',
      water: { ...waterSettings },
      waterLayers: {
        surface: $('waterSurface').checked,
        mesh: $('waterMesh').checked,
        particleEffects: $('waterParticleEffects').checked,
        particles: $('waterParticles').checked,
      },
      causticFrames: counts.caustic ?? run.workload.filter((s) => s.caustic).length,
      waterContacts: counts.waterContacts,
      ledgeDrips: counts.ledgeDrips,
      diveBubbles: counts.diveBubbles,
      shoreImplementation: view.swash.kernel ? 'WebAssembly' : 'JavaScript',
      cove: beach
        ? {
            motion: run.motion,
            schedule: view.swash.parallel ? schedule : 'local',
            pacing: beachPacing(beach.frames, beach.work, beach.sections),
            medianMeanMs: beach.medianMeanMs,
            spreadMs: beach.spreadMs,
            // The local JSON keeps work aligned with the measured intervals.
            workload: beach.work,
          }
        : undefined,
      island: island ? {
        mode: island.mode, laps: island.laps, schedule: view.swash.parallel ? schedule : 'local',
        segments: island.segments, workload: island.trace, temporal: !!(view.temporal || view.reconstruction?.active),
      } : undefined,
      sections: island ? island.sections : beach ? beach.sections : walkProfile(run.frames, run.workload),
      totals: walkTotals(run.frames, island?.trace ?? run.workload),
      gpuTimerAvailable: !!run.gpu,
      creek: { ...view.swash.spring.stats },
      shallowWater: { ...view.swash.pool.stats },
      sandPools: { ...view.swash.sand.stats },
      swimming: {
        seconds: counts.swimTime,
        metres: counts.swam,
        submergedSeconds: counts.underTime,
        dives: counts.dives,
        strokes: counts.strokes,
      },
      waveletSteps: counts.waveletSteps,
      sprayReturns: counts.sprayReturns,
      rippleImpacts: counts.rippleImpacts,
      seaMist: counts.seaMist,
      probeBytes: view.indirect.bytes,
      localProbeFrames: 0,
      resolution: resolution(),
      scale: pixels.scale,
      hour,
      seconds: run.elapsed,
      ...data,
      metres: counts.distance,
      wetSteps: counts.wetSteps,
      stoneSplashes: counts.splashes,
      frameIntervalsMs: run.frames,
    }
    $('islandReport').hidden = !island
    const islandTitle = island?.mode === 'water-detail' ? 'Cove water detail' : island?.laps === 1 ? 'Whole island' : 'Island endurance'
    if (island) {
      const budget = 1000 / (touch ? 30 : 60)
      const lines = lastRun.island.summary = compareIsland(lastRun, storage)
      plotFrames($('frameGraph'), run.frames, budget)
      $('islandNote').textContent = ['Peaks · white line ' + budget.toFixed(1) + ' ms', ...lines,
        island.laps > 1 ? 'Table shows the final lap. Save for all laps.' : ''].join('\n')
    }
    $('testTitle').textContent = island ? islandTitle : run.motion ? 'Beach movement' : beach ? 'Beach test' : 'Coast walk'
    $('again').textContent = island ? 'Repeat ' + islandTitle.toLowerCase() : run.motion ? 'Repeat movement' : beach ? 'Test beach again' : 'Walk again'
    $('report').innerHTML =
      '<b>' +
      metricString(data) +
      '</b>95th percentile &nbsp; ' +
      data.p95.toFixed(1) +
      ' ms<br>' +
      lastRun.quality +
      ' · ' +
      lastRun.lighting +
      ' · GI ' +
      lastRun.gi +
      ' · ' +
      resolution() +
      (lastRun.upscale === 'spatial' ? ' · Upscale spatial' : '') +
      (lastRun.upscale === 'reconstruct' ? ' · Temporal reconstruction' : lastRun.upscale === 'control' ? ' · 1× control' : '') +
      (lastRun.renderPath.superResolution === 'aa' ? ' · Native AA' : '') +
      (lastRun.renderPath.resolveTiles ? ' · Shared samples' : '') +
      (lastRun.seaProfile ? ' · Sea diagnostic ' + lastRun.seaProfile : '') +
      ' · ' +
      api +
      '<br>' +
      data.frames +
      ' frames · ' +
      run.elapsed.toFixed(1) +
      ' seconds'
    if (beach) {
      const { totals, cove } = lastRun
      const { jumpP95Ms, episodes } = cove.pacing
      if (Number.isFinite(jumpP95Ms))
        $('report').innerHTML +=
          '<br>Frame change P95 ' + jumpP95Ms.toFixed(1) + ' ms · ' + episodes + ' slow runs'
      if (sparseCove(lastRun.sections))
        $('report').innerHTML += '<br><strong>Too few samples. Repeat before comparing.</strong>'
      $('report').innerHTML +=
        '<br>Median run ' +
        beach.medianMeanMs.toFixed(1) +
        ' ms · spread ' +
        beach.spreadMs.toFixed(1) +
        ' ms<br>' +
        totals.over50ms +
        ' over 50 ms · longest ' +
        totals.longestMs.toFixed(1) +
        ' ms<br>' +
        (totals.workerJobs
          ? 'Worker wait ' +
            totals.waitMs.toFixed(1) +
            ' ms per job · ' +
            totals.workerFallbacks +
            ' fallbacks'
          : 'No worker jobs')
    }
    $('previous').hidden = false
    $('previous').textContent =
      (island ? islandTitle + ' · ' : run.motion ? 'Last beach movement · ' : beach ? 'Last beach test · ' : 'Last walk · ') +
      metricString(data) +
      ' · ' +
      resolution() +
      ' · GI ' +
      lastRun.gi
    $('walkDriver').textContent = driver
    const table = $('splits').tBodies[0]
    table.replaceChildren()
    for (const [key, stats] of Object.entries(lastRun.sections)) {
      const row = table.insertRow()
      row.insertCell().textContent = sectionNames[key] ?? key
      for (const n of [stats.fps, stats.p95, stats.shoreCpuMs]) {
        row.insertCell().textContent = n.toFixed(1)
      }
    }
    $('copyReport').textContent = 'Copy summary'
    $('delivery').hidden = !run.ticket
    if (run.ticket) deliver(run.ticket, lastRun)
    $('result').hidden = false
    $('result').scrollTop = 0
    body.classList.add('menu')
  }
  async function deliver(ticket, result) {
    $('delivery').textContent = 'Sending private report…'
    const sent = await submitWalk(ticket, result).catch(() => false)
    if (lastRun === result) {
      $('delivery').textContent = sent
        ? 'Report sent privately. Expires within one hour.'
        : 'Delivery unconfirmed. Copy the summary or save your measurements.'
    }
  }
  async function copyReport() {
    if (!lastRun) return
    try {
      await navigator.clipboard.writeText(walkSummary(lastRun))
      $('copyReport').textContent = 'Summary copied'
    } catch {
      $('copyReport').textContent = 'Copy blocked. Use Save measurements'
    }
  }
  function download() {
    if (!lastRun) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(lastRun, null, 2)], { type: 'application/json' }),
    )
    a.download = 'anua-' + Date.now() + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  function drop() {
    if (player.climb) {
      if (player.drop()) swimControls()
      return
    }
    player.drop()
  }
  let lastAction = 'Jump'
  function swimControls() {
    input.syncRunMode()
    let action = 'Jump'
    if (player.climb?.stem && !player.climb.push) action = player.climb.hang ? 'Let go' : 'Hang'
    else if (player.climb) action = 'Climb'
    else if (player.swimming) action = player.diving ? 'Surface' : 'Dive'
    if (action !== lastAction) {
      const button = $('jump')
      button.hidden = action === 'Climb'
      button.setAttribute('aria-label', action)
      const icon = action === 'Dive' ? '#diveIcon' : action === 'Let go' ? '#releaseIcon' : '#jumpIcon'
      button.querySelector('use').setAttribute('href', icon)
      const rock = $('drop'), push = action === 'Hang'
      rock.hidden = player.diving || (!!player.climb && !push)
      rock.setAttribute('aria-label', push ? 'Push off' : 'Throw a rock')
      rock.querySelector('use').setAttribute('href', push ? '#pushIcon' : '#stone')
      lastAction = action
    }
  }
  function jump() {
    view.swash.creek.flush()
    view.swash.basins?.flush()
    if (player.jump(time)) swimControls()
  }
  // A pause entered from Free Look borrows the same lens. Resume
  // that lens in place; only the eye button returns to the traveler.
  function changeCamera(look) {
    if (!ready || benchmark || body.classList.contains('menu') || loaded.study.running) return
    if (look && flight?.paused) return
    input.clear()
    showQuick(false)
    const wasPaused = !!flight?.paused
    const cut = !flight || look || !flight.freeLook
    if (!flight) {
      flight = freeCamera(view.camera, player.third, look)
      flight.colliders = player.colliders
    } else if (cut) {
      flight = null
    } else {
      flight.paused = !wasPaused
      flight.dirty = true
    }
    const paused = !!flight?.paused
    const live = !!flight && !paused
    if (paused) {
      view.swash.creek.flush()
      view.swash.flushSurvey()
    }
    if (wasPaused) timeline.resume(hour, Date.now())
    if (paused !== wasPaused) {
      sound.freeze(paused)
      last = 0
      frames.length = 0
    }
    manualEpoch++
    if (cut) view.cameraCut()
    else view.resetHistory()
    body.classList.toggle('paused', paused)
    body.classList.toggle('free-look', live)
    $('freeLook').setAttribute('aria-pressed', String(live))
    $('resume').setAttribute('aria-label', live ? 'Pause' : 'Resume')
  }
  const pause = () => changeCamera(false)
  const freeLook = () => changeCamera(true)
  $('resume').onclick = $('pause').onclick = pause
  const input = controls(
    canvas,
    player,
    {
      jump,
      pause,
      freeLook,
      flight: () => flight,
      active: () => ready && !benchmark && !body.classList.contains('menu'),
      magnification: () => view.camera.zoom,
      zoom: (steps) => view.zoom(steps, player.third),
      escape: () => {
        if (benchmark) endTest(false)
        close()
        body.classList.remove('clean')
      },
      settings,
      drop,
      bigWave,
      reset,
      toggleView,
      nextView,
      toggleGI,
      metrics: showMetrics,
      test: beginTest,
      toggleUI: () => {
        close()
        input.clear()
        body.classList.toggle('clean')
      },
    },
    display,
  )
  for (const [id, fn] of Object.entries({
    settings,
    dismiss: close,
    clock: () => {
      settings()
      if (!$('panel').hidden) {
        selectSettings($('islandTab'))
        $('hour').focus({ preventScroll: true })
      }
    },
    reset: () => reset(),
    benchmark: () => {
      const mode = $('testMode').value
      if (mode === 'water') loaded.study.compare()
      else beginTest(mode)
    },
    decline: close,
    localWalk: beginTest,
    shareWalk: (event) => {
      if (!event.isTrusted || !invitation || $('invitation').hidden || benchmark || document.hidden)
        return
      beginTest()
      benchmark.ticket = invitation
    },
    copyReport,
    save: download,
    again: () => beginTest(lastRun?.island?.mode ?? (lastRun?.cove?.motion ? 'motion' : lastRun?.cove ? 'cove' : 'walk')),
    closeResult: close,
    stopWalk: () => endTest(false),
    firstPerson: () => setPerspective(false),
    thirdPerson: () => setPerspective(true),
  }))
    $(id).onclick = fn
  // Chrome may suppress the synthetic click after a drag or a second
  // finger. Act at touch-down, including while the stick is held.
  for (const [id, action] of Object.entries({
    jump,
    drop,
    bigWave,
    swapView: toggleView,
    quickView: toggleView,
    nextView,
    freeLook,
    quickResolution: () => {
      if (!ready || benchmark || flight || loaded.study.running || body.classList.contains('menu')) return
      quickUpscale.toggle()
    },
    gi: toggleGI,
    quickGI: toggleGI,
  }))
    bindAction($(id), action)
  $('hour').oninput = (e) => {
    const now = Date.now()
    view.resetHistory()
    timeline.set(+e.target.value, now)
    clock(timeline.read(now), true)
  }
  $('pin').onchange = (e) => showMetrics(e.target.checked)
  document.addEventListener('visibilitychange', () => {
    view.resetHistory()
    pauseAuto()
    last = 0
    frames.length = 0
    if (document.hidden && benchmark) endTest(false)
  })
  function draw(run, autoSample, prepared) {
    if (run && prepared) prepared.end = performance.now()
    view.render(player, time, hour, player.pebble, run, flight, autoSample, prepared)
    sound.update(time, hour, flight)
    if (run) {
      const work = run.workload.at(-1)
      work.hud = !!prepared.hud
      work.ageMs = prepared.ageMs
      work.dispatchMs = prepared.dispatchMs
      work.callbackMs = performance.now() - run.tickStart
      if (run.island) {
        work.swimming = player.swimming
        work.diving = player.diving
        work.climbing = !!player.climb
        work.movementMs = prepared.movementMs
      }
      if (run.motion || run.island) {
        work.x = player.x
        work.z = player.z
        work.depth = player.depth
      }
    }
    if (view.swash.survey && !view.swash.survey.sent) {
      const start = run ? performance.now() : 0
      view.swash.submitSurvey()
      if (run) {
        const work = run.workload.at(-1)
        work.dispatchMs = performance.now() - start
        work.shoreMs += work.dispatchMs
        work.callbackMs = performance.now() - run.tickStart
      }
    }
  }
  let queued = false, manualEpoch = 0
  function nextFrame() {
    if (!queued) requestAnimationFrame(tick)
    queued = true
  }
  const idle = { forward: 0, side: 0, fast: false }
  function movePlayer(dt) {
    // The lens consumes the sticks, not the body. Finish jumps,
    // current drift and in-flight throws with the usual physics.
    if (flight) flight.move(input.read(), input.altitude(), Math.min(dt, 0.1))
    player.move(flight ? idle : input.read(dt), dt, time)
  }
  function tick(raf) {
    queued = false
    if (manual) return
    const now = performance.now(),
      ms = last ? now - last : 0
    last = now
    let autoSample
    if (resolutionMode === 'auto' || effects.value === 'auto') {
      // Walk measurements and study captures keep their starting resolution.
      if (!ready || benchmark || flight?.paused || loaded.study.running || document.hidden) pauseAuto()
      else {
        trace.frame(ms)
        const before = scale.effects
        const next = scale.sample(ms, percent)
        if (next !== percent || before !== scale.effects) {
          trace.change(percent, next, before, scale.effects)
          percent = next
          resize(true)
        }
        autoSample = scale.profile(autoTimer, now / 1000)
        if (autoSample) trace.gpu(autoSample)
      }
    }
    if (flight?.paused) {
      if (flight.move(input.read(), input.altitude(), Math.min(ms / 1000, 0.1)))
        view.render(player, time, hour, player.pebble, null, flight)
      nextFrame()
      return
    }
    const prepared = ready && !loaded.study.running
      ? { previous: view.swash.last, start: 0 }
      : null
    view.swash.flushSurvey(benchmark ? prepared : null, true)
    if (ms > 0) frames.push(ms)
    if (ready && !document.hidden) foregroundMs += ms
    if (ready && !opening.complete && !document.hidden) {
      opening.add(ms)
      if (opening.complete || now - sampled >= 550) $('opening').textContent = opening.label()
    }
    if (now - sampled >= 550 && frames.length) {
      const visible = !$('telemetry').hidden
      if (visible || !$('panel').hidden) {
        const rate = metricString(summarize(frames))
        if (visible) {
          if (prepared) prepared.hud = true
          $('numbers').textContent = rate + ' · peak ' + Math.round(Math.max(...frames)) + ' ms'
        }
        if (!$('panel').hidden) {
          $('rates').textContent = rate
          if (!autoDetails.hidden && autoDetails.textContent !== trace.label) autoDetails.textContent = trace.label
        }
      }
      frames.length = 0
      sampled = now
    }
    if (benchmark || loaded.study.running) replayWeather()
    if (loaded.study.running) {
      loaded.study.frame(now)
    } else if (benchmark) {
      const b = benchmark
      b.tickStart = now
      if (b.start === null) {
        b.start = now
        b.previous = now
      } else {
        // The browser animation clock and actual callback start can drift
        // apart when a task blocks the main thread. Keep both in local JSON.
        if (b.cove || b.island) b.workload.at(-1).rafMs = raf - b.raf
        b.frames.push(now - b.previous)
        b.previous = now
      }
      b.raf = raf
      const length = b.island ? b.island.length : b.cove ? coveSeconds * coveRepeats : duration
      let progress = Math.min(length, (now - b.start) / 1000)
      if (b.cove && b.repeat >= 0 && b.repeat < coveRepeats - 1) {
        // Charge any overrun to the preceding interval. Begin the next
        // wave sequence at its exact starting phase even after a hitch.
        const boundary = (b.repeat + 1) * coveSeconds
        if (progress >= boundary) {
          b.start = now - boundary * 1000
          progress = boundary
        }
      }
      if (b.island) {
        // Attribute the last interval to the outgoing scene. Reset before
        // measuring the next one so cuts never contaminate pacing.
        if (b.repeat < 0 || progress >= (b.repeat + 1) * stopSeconds) {
          if (b.repeat >= 0 && !finishStop(b, performance.memory?.usedJSHeapSize, sceneCounters())) {
            endTest(false)
            console.warn('Incomplete island test. Try again.')
            nextFrame()
            return
          }
          progress = ++b.repeat * stopSeconds
          b.start = now - progress * 1000
          if (progress < length && b.repeat) {
            player.reset()
            view.reset()
            sound.reset()
          }
        }
        if (progress < length) {
          const phase = progress - b.repeat * stopSeconds
          b.warmup = phase < settle
          const action = performance.now()
          time = islandStep(player, b.repeat, phase, progress - b.elapsed, b.island.mode)
          prepared.movementMs = performance.now() - action
          clock((stopsFor(b.island.mode)[b.repeat % stopsFor(b.island.mode).length][2] ?? 12) + (phase * 1000) / hourMs)
        }
      } else if (b.cove) {
        const repeat = Math.min(coveRepeats - 1, Math.floor(progress / coveSeconds))
        const phase = progress - repeat * coveSeconds
        const [x, z, yaw, pitch, openingTime] = b.motion ? beachStart : starts.get('cove')
        if (repeat !== b.repeat) {
          if (repeat) {
            player.reset()
            view.reset()
            sound.reset()
          }
          Object.assign(player, { x, z, y: land(x, z) + 1.62, yaw, heading: yaw, pitch })
          b.repeat = repeat
        }
        b.warmup = phase < coveWarmup
        clock(12 + (phase * 1000) / hourMs)
        time = openingTime - coveWarmup + phase
        const dt = Math.min(phase, progress - b.elapsed, maxFrameSeconds)
        if (b.motion) beachStep(player, phase - coveWarmup, dt, time)
        else player.move({ forward: 0, side: 0 }, dt, time)
      } else {
        clock(referenceHour + (progress * 1000) / hourMs)
        time += progress - b.elapsed
        runStep(player, b.elapsed, progress, time)
      }
      b.elapsed = progress
      const label = (b.island ? stopsFor(b.island.mode)[b.repeat % stopsFor(b.island.mode).length][0] + ' · ' : '') + Math.ceil(length - progress) + ' s'
      if ($('timer').textContent !== label) $('timer').textContent = label
      b.bar.style.transform = 'scaleX(' + progress / length + ')'
      if (progress >= length) {
        b.elapsed = (now - b.start) / 1000
        endTest(true)
      }
    } else {
      if (ready) clock(timeline.read(Date.now()))
      const dt = Math.min(maxFrameSeconds, ms * 0.001)
      time += dt
      weather(time, hour)
      movePlayer(dt)
    }
    swimControls()
    if (prepared && (view.swash.parallel || benchmark || view.swash.creek.cascade.fluid?.onGPU)) {
      prepared.start = benchmark ? performance.now() : 0
      let pending = view.swash.update(
        time, hour, player, view.swash.parallel ? schedule : false, benchmark ? prepared : null, prepared, flight || player,
      )
      if (prepared.creek || prepared.falls) {
        const mesh = prepared.creek ?? prepared.falls.join()
        pending = pending ? Promise.all([pending, mesh]).then(([valid, complete]) => valid && complete) : mesh
      }
      if (pending) {
        const run = benchmark, epoch = manualEpoch
        pending
          .then((valid) => {
            if (manual) return
            if (valid && !flight?.paused && run === benchmark && epoch === manualEpoch) draw(run, autoSample, prepared)
            nextFrame()
          })
          .catch(showFailure)
        return
      }
      draw(benchmark, autoSample, prepared)
    } else draw(benchmark, autoSample)
    if (ready) nextFrame()
  }
  // Fresh games look along the shore toward the palms. Reset and the
  // measured walk still use the jungle trail. Entries store x, z, yaw, pitch,
  // wave time and the number of steps used to warm up the shore.
  const defaultStart = 'cove'
  const start = params.get('start') || defaultStart
  const starts = new Map([
    ['ascent', trailStart(12)],
    ['mid-trail', trailStart(437)],
    ['fig-young', trailStart(205, 2.768, 0.092)],
    ['fig', trailStart(243, -1.58, 0.18)],
    ['fig-roots', trailStart(622, -0.993, 0.406)],
    ['fig-upper', trailStart(645, 2.8, 0.37)],
    ['palmeral', trailStart(588)],
    ['selva', trailStart(641)],
    ['dunes', [255.3, -95.8, 2.66, -0.27, 2.22, 0]],
    ['ridge', trailStart(786)],
    ['cliff', cliffStart],
    ['pocket', pocketStart],
    ['summit', trailStart(-1)],
    ['cove', [-5.83, 2.27, -0.888, -0.292, 2.22, 30]],
    ['pilings', [-2.54, 0.68, -0.368, -0.068, 2.22, 30]],
    ['east', [11.58, -0.52, 0.16, -0.82, 16.4, 32]],
    ['beach', [-5.1, 1.51, 0.245, -0.43, 1.3, 18]],
    ['palms', [-0.4, 14.5, -1.22, 0.07, 1.3, 0]],
    ['set', [-8.28, -0.27, 0.19, -0.449, 16.4, 32]],
    ['cenote', [6.94, 14.38, -3.05, -0.25, 11.9, 22]],
    ['falls', [...fallsView, 8.2, 0]],
    ['chute', [57.168, 38.012, -1.96, -.31, 8.2, 0]],
    ['glide', [92.064, 38.976, -1.23, -.49, 8.2, 0]],
    ['deadfall', [186.80, 44.68, 2.29, -.78, 8.2, 0]],
    ['rapids', [165.486, 44.8, -1.14, -.44, 8.2, 0]],
    ['headwaters', [240.19, 55.12, -1.35, -.34, 8.2, 0]],
    ['rockfoam', [12.7, 22.0, -Math.PI / 2, -.73, 8.2, 0]],
    ['ribbons', [...fallsView, 150, 0]],
    ['approach', [-5.83, 2.27, -.21, .22, 241, 0]],
    ['shower', [...fallsView, 296, 0]],
    ['leafdrip', [-1.909, 19.2, 1.963, -.526, 298, 0]],
    ['rainforest', [-14, 14.65, -.05, -.86, 288, 0]],
    ['rainpool', [17.02, 1.25, 0, -.86, 288, 0]],
    ['creek', [7.77, 10.4, 0.39, -0.42, 12.1, 22]],
    ['grackles', [-3, 11, -1.695, -0.26, 2.22, 30]],
    ['crabs', [-3.36, 2.28, 1.263, -0.51, 2.22, 30]],
    ['sanderlings', [-2.3, 5.95, 0, -0.53, 2.22, 30]],
    ['kingfisher', [5.12, 6.67, 3.055, -0.296, 2.22, 30]],
    ['outlet', [4.86, 1.82, -0.53, -0.46, 17.25, 28]],
    ['runoff', [-11.83, -1.56, -1.093, -0.745, 18.85, 42]],
    ['pools', [-2.65, 2.27, -0.46, -0.7, 21.04, 38]],
    ['swim', [-2.27, -15.65, -0.39, -0.26, 7.5, 12]],
    ['rollers', [-2.68, 0.85, -0.53, -0.35, 2.22, 30]],
    ['marisol', [-11.4, -5.34, 0.34, -0.32, 2.22, 30]],
    ['surf', [-1.4, -0.69, -0.38, -0.39, 8.42, 12]],
    ['shallows', [-2.3, -6, -0.25, -1.02, 5.54, 12]],
    ['rocks', [5.85, -7.84, -2.33, -0.5, 8.44, 25]],
    ['pool', [-8.28, -0.27, -0.32, -0.78, 2.13, 31]],
    ['inlet', [-6.9, -4.05, 2.71, -0.63, 2.26, 33]],
    ['wash', [-4.85, -5.4, 2.55, -0.48, 10.91, 25]],
  ])
  loaded.study.attach({
    start,
    starts,
    player,
    driver,
    reset,
    setPerspective,
    closeSettings: close,
    lockOff,
    busy: () => !ready || flight || benchmark || body.classList.contains('menu'),
    resolution,
    clock,
    seek: (t) => {
      time = t
    },
  })
  const initial = start === 'trail' || starts.has(start) ? start : defaultStart
  syncView(initial)
  // Normal visits share the sea seed. Verification can explicitly try
  // a seeded forecast, otherwise keep the seekable reference weather.
  const verify = params.has('verify')
  const rain = params.get('rain')
  const weather = verify && !params.has('weatherSeed') ? replayWeather :
    visitWeather(verify ? +params.get('weatherSeed') : loaded.seaSeed, initial, rain)
  const pose = starts.get(initial)
  time = rainStart(rain, pose?.[4] ?? time)
  weather(time, hour)
  if (pose) {
    const steps = pose[5]
    player.relocate(pose)
    // Start with some swash history even when a link opens at the beach.
    for (let j = steps; j > 0; j--) {
      view.swash.update(time - j / 15, hour)
      view.water.step(time - j / 15, player)
    }
  }
  if (start === 'swim' || start === 'cliff') {
    player.y = player.surface(player.x, player.z, time) + 0.22
    player.move({ forward: 0, side: 0 }, 0.8, time)
  }
  setPerspective(player.third)
  clock(hour)
  resize()
  showMetrics(params.get('stats') !== '0')
  // An opt-in inspection API for the automated browser checks. No external I/O.
  if (params.has('verify')) {
    window.anua = {
      player,
      driver,
      get audio() {
        return sound.stats
      },
      get graphics() {
        return { ...waterSettings }
      },
      renderer,
      read: input.read,
      get view() {
        return view
      },
      get result() {
        return lastRun
      },
      get hour() {
        return hour
      },
      get t() {
        return time
      },
      stop() {
        manualEpoch++
        view.swash.creek.flush()
        view.swash.flushSurvey()
        manual = true
      },
      resume() {
        if (manual) {
          manual = false
          last = 0
          nextFrame()
        }
      },
      frame(x, z, yaw, pitch, t = time, h = hour) {
        manualEpoch++
        view.swash.creek.flush()
        view.swash.basins?.flush()
        manual = true
        clock(h)
        Object.assign(player, { x, z, y: land(x, z) + 1.62, yaw, pitch })
        time = t
        weather(time, hour)
        swimControls()
        draw()
      },
      advance(dt) {
        manualEpoch++
        view.swash.creek.flush()
        view.swash.basins?.flush()
        time += dt
        weather(time, hour)
        movePlayer(dt)
        swimControls()
        draw()
      },
      route(from, to) {
        manualEpoch++
        view.swash.creek.flush()
        view.swash.basins?.flush()
        weather(time + to - from, hour)
        runStep(player, from, to, time + to - from)
        time += to - from
        swimControls()
        draw()
      },
    }
    window.anua.study = loaded.study
  }
  // Run the actual opening frame behind the cover too. This includes the
  // full-size post passes, caustics and water targets. Don't count the
  // startup queue or advance gameplay physics while waiting on the GPU.
  tick()
  progress.value = 99
  await renderer.settle()
  // Even a slow first frame should leave the full opening minute to play.
  timeline.resume(hour, Date.now())
  if (schedule !== 'local') view.swash.enableWorker?.(schedule)
  if (view.swash.parallel?.pipeline && navigator.hardwareConcurrency >= 6) {
    view.water.enableFallsWorker(() => new FallsWorker())
  }
  prepareBasins()
  ready = true
  gi.sync()
  sound.listen()
  last = sampled = performance.now()
  frames.length = 0
  progress.value = 100
  $('loading').hidden = true
  body.dataset.ready = 'true'
  if (invitation) {
    body.classList.add('menu')
    $('invitation').hidden = false
  } else if (params.has('bench')) beginTest()
  nextFrame()
}
function showFailure(error) {
  const state = $('state')
  $('loading').hidden = false
  const message = String(error?.message ?? error).slice(0, 160)
  state.textContent = message.includes('WebGPU adapter')
    ? 'Anua Cove needs WebGPU. Try an updated Chrome browser with hardware acceleration enabled.'
    : 'Could not run Anua Cove. ' + message
  const retry = document.createElement('a')
  retry.href = location.href
  retry.textContent = 'Retry'
  retry.style.color = 'inherit'
  state.append(document.createElement('br'), retry)
}
if (openPC) location.replace('/pc/')
else main().catch(showFailure)
