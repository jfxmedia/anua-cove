import { superResolution } from './resolution.js'

const lastKey = 'anua.lastTemporalMode'

// Native and Custom do not request the temporal reconstruction pipeline.
// Remember the last selected, supported temporal mode rather than
// guessing from a manual scene percentage or from the current FPS.
export function quickResolution(button, menu, storage, choose, locked) {
  const supported = (mode) =>
    Object.hasOwn(superResolution, mode) && mode !== 'native' &&
    Array.from(menu.options).some((option) => option.value === mode && !option.disabled)
  let last = 'automatic'
  if (!locked) {
    try {
      const saved = storage?.getItem(lastKey)
      if (supported(saved)) last = saved
    } catch {}
  }
  button.disabled = locked
  function sync() {
    const active = !locked && supported(menu.value)
    button.setAttribute('aria-pressed', String(active))
    button.title = locked
      ? 'Super resolution is locked by this renderer study'
      : active ? 'Super resolution on · Tap for Native' : 'Super resolution off · Tap to restore'
    if (!active || menu.value === last) return
    last = menu.value
    try {
      storage?.setItem(lastKey, last)
    } catch {}
  }
  function toggle() {
    if (button.disabled) return
    if (supported(menu.value)) {
      // sync() may not have run yet when an external Graphics edit occurs.
      sync()
      choose(superResolution.native, 'native')
    } else {
      const restore = supported(last) ? last : 'automatic'
      if (supported(restore)) choose(superResolution[restore], restore)
    }
    sync()
  }
  sync()
  return { sync, toggle }
}
