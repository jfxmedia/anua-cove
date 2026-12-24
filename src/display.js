// The browser reports physical CSS pixels even when the game surface is
// turned. Use the same inverse transform for both thumbs and the stick.
export function gamePoint(x, y, turned, screenWidth) {
  return turned ? { x: y, y: screenWidth - x } : { x, y }
}

export function isHandheld() {
  // A narrow window or a touchscreen on a Windows laptop is still a PC.
  if (/Win|CrOS/.test(navigator.platform) || /Windows|CrOS/.test(navigator.userAgent)) return false
  return Boolean(
    navigator.userAgentData?.mobile || matchMedia('(pointer: coarse) and (hover: none)').matches,
  )
}

export function createDisplay({ mobile, landscape, fullscreen, resize, note }) {
  let requested = false
  let turned = false
  let lockRequested = false
  let generation = 0
  const viewport = {
    mobile,
    get width() {
      return turned ? innerHeight : innerWidth
    },
    get height() {
      return turned ? innerWidth : innerHeight
    },
    point(x, y) {
      return gamePoint(x, y, turned, innerWidth)
    },
  }

  function sync() {
    const portrait = innerHeight > innerWidth
    // Apply a quarter turn only while the OS still supplies a tall viewport.
    // A native rotate or resize automatically removes the extra transform.
    turned = requested && portrait
    document.body.classList.toggle('turned', turned)
    landscape.hidden = !mobile || !portrait || requested
    const full = !!document.fullscreenElement
    const label = requested ? 'Exit landscape' : full ? 'Exit fullscreen' : 'Fullscreen'
    fullscreen.setAttribute('aria-label', label)
    fullscreen.querySelector('use').setAttribute('href', full || requested ? '#compress' : '#expand')
  }

  // Android can emit both fullscreenchange and resize for the same view.
  // Do not invalidate GPU targets, reflection history, adaptive timers or
  // touch contacts when neither the physical viewport nor mapping changed.
  const state = () => [innerWidth, innerHeight, globalThis.devicePixelRatio ?? 1, turned]
  let previous
  function resized() {
    sync()
    const next = state()
    if (previous && next.every((value, i) => value === previous[i])) return
    previous = next
    resize()
  }

  function release() {
    generation++
    requested = false
    if (lockRequested) {
      lockRequested = false
      try {
        screen.orientation?.unlock?.()
      } catch {
        /* Browser may have exited already. */
      }
    }
    resized()
  }

  landscape.onclick = async () => {
    if (!mobile || requested) return
    const token = ++generation
    requested = true
    // Request fullscreen inside the user's tap. Render in landscape even
    // when the device keeps portrait coordinates or lacks orientation.lock.
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
    } catch {
      /* An embedded browser can decline fullscreen. */
    }
    if (token !== generation) return
    resized()
    if (screen.orientation?.lock) {
      lockRequested = true
      try {
        await screen.orientation.lock('landscape')
      } catch {
        if (token === generation) lockRequested = false
      }
    }
  }
  fullscreen.onclick = async () => {
    const leave = requested
    if (leave) release()
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (!leave) await document.documentElement.requestFullscreen()
    } catch {
      note('Fullscreen is unavailable in this window')
    }
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && requested) release()
    else resized()
  })
  window.addEventListener('resize', () => {
    resized()
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && requested && !document.fullscreenElement) release()
  })
  sync()
  previous = state()
  return viewport
}
