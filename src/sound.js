import { banks, loadBank, soundMixer } from './sound-mixer.js'
import { soundScene } from './sound-scene.js'

const key = 'anua.cove.sound.1'
export function soundSettings(storage) {
  try {
    const state = JSON.parse(storage?.getItem(key) ?? 'null')
    if (
      Number.isInteger(state?.volume) &&
      state.volume > 0 &&
      state.volume <= 100 &&
      typeof state.muted === 'boolean'
    )
      return state
  } catch {}
  return { volume: 78, muted: false }
}

// Audio is optional. No context, decoding, simulation scans or audio requests
// until the first player gesture. A silent client keeps all gameplay.
export function coveSound(view, player, storage) {
  const button = document.getElementById('mute')
  const slider = document.getElementById('volume')
  const output = document.getElementById('volumeValue')
  const state = soundSettings(storage)
  const sounds = {},
    failed = []
  let ctx,
    bus,
    scene,
    pause,
    frozen = false,
    activated = false,
    disabled = false,
    loading = false
  const active = () => !frozen && !disabled && !document.hidden && !state.muted && ctx?.state === 'running'

  function reflect() {
    button.setAttribute('aria-label', state.muted ? 'Unmute sound' : 'Mute sound')
    button.querySelector('use').setAttribute('href', state.muted ? '#quietIcon' : '#soundIcon')
    slider.value = state.muted ? 0 : state.volume
    output.textContent = disabled ? 'Unavailable' : state.muted ? 'Off' : state.volume + '%'
    slider.setAttribute('aria-valuetext', output.textContent)
    button.disabled = slider.disabled = disabled
  }

  function reset() {
    bus?.clear()
    bus?.immerse(false)
    scene = null
  }

  function unavailable() {
    disabled = true
    ctx?.close().catch(() => {})
    reflect()
  }

  async function decode() {
    // Decode mono at the native recording rate. The live context resamples
    // on playback. This halves buffer memory on a 48 kHz output device.
    const decoder = new OfflineAudioContext(1, 1, 24000)
    for (const name of banks) {
      if (disabled || state.muted || document.hidden) break
      if (sounds[name] || failed.includes(name)) continue
      try {
        sounds[name] = await loadBank(decoder, name)
      } catch {
        failed.push(name)
      }
    }
    loading = false
    if (failed.length === banks.length) unavailable()
  }

  function start() {
    if (frozen || disabled || state.muted || document.hidden) return
    clearTimeout(pause)
    try {
      if (!ctx) ctx = new AudioContext({ latencyHint: 'interactive' })
      if (ctx.state !== 'running') ctx.resume().catch(() => {})
      if (!bus) bus = soundMixer(ctx, sounds)
      bus.volume(state.volume)
      activated = true
      if (!loading && Object.keys(sounds).length + failed.length < banks.length) {
        loading = true
        decode().catch(unavailable)
      }
    } catch {
      unavailable()
    }
  }

  function sync() {
    if (!activated || disabled) return
    if (frozen) {
      clearTimeout(pause)
      ctx.suspend().catch(() => {})
      return
    }
    if (!state.muted && !document.hidden) return start()
    bus.volume(0)
    reset()
    clearTimeout(pause)
    const suspend = () => ctx.suspend().catch(() => {})
    if (document.hidden) suspend()
    else pause = setTimeout(suspend, 70)
  }

  function change(volume) {
    state.muted = !volume
    if (volume) state.volume = volume
    try {
      storage?.setItem(key, JSON.stringify(state))
    } catch {}
    reflect()
    if (!activated && volume) start()
    else sync()
  }

  function gesture(e) {
    if (!e.isTrusted || active() || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target === slider || button.contains(e.target)) return
    // Touch activation is granted on release. A mouse or key can start sooner.
    if (e.type === 'pointerdown' && e.pointerType !== 'mouse') return
    start()
  }

  reflect()
  return {
    listen() {
      button.onclick = () => change(state.muted ? state.volume : 0)
      slider.oninput = () => change(+slider.value)
      for (const event of ['pointerdown', 'pointerup', 'keydown', 'click'])
        document.addEventListener(event, gesture, { capture: true, passive: true })
      document.addEventListener('visibilitychange', sync)
      if (!window.AudioContext || !window.OfflineAudioContext) unavailable()
    },
    reset,
    freeze(on) {
      frozen = on
      sync()
    },
    update(time, hour, listener) {
      if (!active()) return
      try {
        scene ??= soundScene(view, player, bus, Math.random() * 4294967296)
        scene.update(time, hour, listener)
      } catch {
        unavailable()
      }
    },
    footfall(...args) {
      if (scene && active()) {
        try {
          scene.footfall(...args)
        } catch {
          unavailable()
        }
      }
    },
    impact(...args) {
      if (scene && active()) {
        try {
          scene.impact(...args)
        } catch {
          unavailable()
        }
      }
    },
    get stats() {
      return {
        ...state,
        context: ctx?.state || 'idle',
        loaded: Object.keys(sounds),
        failed: [...failed],
        ...scene?.stats,
        ...bus?.stats,
        voices: bus?.active || 0,
      }
    },
  }
}
