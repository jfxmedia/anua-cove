// Only Chrome can decide whether the native install prompt is available.
// Keep the browser menu available and leave standalone windows alone.
export function desktopInstall(host, button) {
  if (host.matchMedia('(display-mode: standalone)').matches) return
  let offer
  function clear() {
    offer = null
    button.hidden = true
  }
  host.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    offer = event
    button.hidden = false
  })
  host.addEventListener('appinstalled', clear)
  button.onclick = async () => {
    if (!offer) return
    const prompt = offer
    clear()
    // A prompt is single use, even if the user dismisses it. A later
    // beforeinstallprompt event re-enables the button for a new offer.
    try {
      await prompt.prompt()
    } catch {
      // Chrome can withdraw its offer when the app is installed in another tab.
    }
  }
}
