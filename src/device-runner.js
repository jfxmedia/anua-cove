import { checkDevice, checkpoint, takeProgress, trialPlan, trialQuery } from './device-trials.js'

// Explicit verification links only. No remote reporting, invitation or change
// to saved graphics settings. One tab retains compact results across reloads.
export function deviceRunner({ get, begin, driver, kernel, display }) {
  // The trials own the camera until Return to game. A canvas tap would
  // otherwise dismiss the panel and expose movement controls between runs.
  display.inert = true
  document.body.classList.add('menu')
  const route = location.pathname
  const key = 'anua.trials.' + route
  const version = get('version').textContent
  const identity = {
    route,
    version,
    driver,
    browser: navigator.userAgent,
    outputResolution: display.width + ' × ' + display.height,
    effectScale: get('effectScale').value,
    reflections: get('reflections').value,
  }
  const panel = document.createElement('section')
  panel.setAttribute('aria-label', 'Device comparison')
  get('hud').append(panel)
  const label = document.createElement('span')
  get('running').prepend(label)
  let report,
    plan,
    active = false,
    pending,
    wakeLock
  // Keep keyboard shortcuts from starting a second benchmark or changing
  // the camera between routes. Escape still stops the current comparison.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.metaKey || event.altKey || event.ctrlKey) return
      if (event.code === 'Escape' && active) {
        if (get('running').hidden) finish('Test interrupted')
        else get('stopWalk').click()
      }
      event.stopPropagation()
    },
    true,
  )
  const index = () => report.rows.length + report.skipped.length
  function add(tag, text, click) {
    const child = document.createElement(tag)
    child.textContent = text
    if (click) {
      child.className = 'action'
      child.onclick = click
    }
    panel.append(child)
  }
  function page(title) {
    panel.replaceChildren()
    panel.hidden = false
    panel.scrollTop = 0
    document.body.classList.add('menu')
    add('h1', title)
  }
  function exit() {
    add('button', 'Return to game', () => location.replace(route))
  }
  function save() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = 'anua-local-' + version + '-' + Date.now() + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  function finish(reason) {
    active = false
    clearTimeout(pending)
    wakeLock?.release().catch(() => {})
    page(reason || 'Comparison complete')
    if (report) {
      const rows = report.rows
      add('p', rows.length + ' recorded · ' + report.skipped.length + ' unavailable')
      if (rows.length) {
        add('button', 'Save local comparison', save)
        add('p', 'Coast walk · mean / P95 in milliseconds, in run order')
        for (const r of rows.filter((r) => r.mode === 'walk'))
          add(
            'p',
            r.pass + ' · ' + r.profile + ' · ' + r.mean.toFixed(1) + ' / ' + r.p95.toFixed(1),
          )
      }
    }
    add('button', 'New comparison', () => location.replace(route + '?verify&trials=1'))
    exit()
  }
  function transfer() {
    try {
      const i = index()
      sessionStorage.setItem(key, JSON.stringify(report))
      location.replace(route + trialQuery(i, plan[i]))
    } catch {
      finish('Tab storage unavailable')
    }
  }
  function start(quick) {
    report = { ...identity, quick, rows: [], skipped: [], elapsed: 0 }
    plan = trialPlan(quick)
    panel.hidden = true
    transfer()
  }
  function run() {
    if (!active) return
    if (document.hidden) return finish('Test interrupted')
    const i = index()
    const step = plan[i]
    label.textContent = i + 1 + '/' + plan.length + ' · ' + step.profile.id + ' · '
    begin(step.mode)
  }
  function completed(result) {
    if (!active) return false
    if (!result) {
      finish('Test interrupted')
      return true
    }
    const previous = plan[index()]
    try {
      checkpoint(report, previous, result, kernel?.foamTransfer)
    } catch (error) {
      finish(error.message)
      return true
    }
    document.body.classList.add('menu')
    const next = plan[index()]
    if (!next) finish()
    else if (previous.profile !== next.profile) transfer()
    else pending = setTimeout(run, 350)
    return true
  }
  if (!new URLSearchParams(location.search).has('step')) {
    page('Device comparison')
    add('p', driver + ' · ' + identity.outputResolution + ' · ' + version)
    add(
      'p',
      'Eleven settings, including the full reference. The game reloads between settings. Keep this tab visible and the screen in the same orientation.',
    )
    add(
      'p',
      'The full test repeats the coast walk, shallow crossings and beach view after sustained play. Times exclude loading. Stop anytime to save partial results.',
    )
    add(
      'p',
      'The screen may stay awake. Results stay in this tab. Save the JSON before leaving. Your graphics preferences stay unchanged.',
    )
    add('button', 'Full test · 41 min', () => start(false))
    add('button', 'Coast walks only · 7 min', () => start(true))
    exit()
  } else {
    try {
      report = takeProgress(sessionStorage, key, location.search)
      checkDevice(report, identity)
      plan = trialPlan(report.quick)
      const { percent } = plan[index()].profile
      const selector = get('renderScale')
      if (selector.value !== String(percent)) {
        selector.value = String(percent)
        selector.dispatchEvent(new Event('change'))
      }
      if (get('waterMesh').checked) get('waterMesh').click()
      panel.hidden = true
      active = true
      navigator.wakeLock
        ?.request('screen')
        .then((lock) => {
          if (active) wakeLock = lock
          else lock.release()
        })
        .catch(() => {})
      pending = setTimeout(run, 500)
    } catch (error) {
      finish(error.message)
    }
  }
  return { completed }
}
