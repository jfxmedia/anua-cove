import { height, measure, pair, width } from './measure.js'

const $ = (id) => document.getElementById(id)
const say = (text) => {
  $('status').textContent = text
}
const stage = $('stage')
let session

function stop(reason) {
  session?.abort(new Error(reason))
}
$('stop').onclick = () => stop('Stopped.')
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') stop('Stopped.')
})
window.addEventListener('resize', () => stop('Window resized. Please repeat both walks.'))
window.addEventListener('pagehide', () => stop('Page closed.'))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop('Tab hidden. Keep it visible and try again.')
})

function wait(ms, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

async function walk(job, slot, signal) {
  const label = 'Walk ' + (slot + 1) + ' of 2'
  say(label + ' · Checking the GPU…')
  stage.hidden = false
  const frame = document.createElement('iframe')
  frame.title = label
  frame.inert = true
  frame.width = Math.round(width / devicePixelRatio)
  frame.height = Math.round(height / devicePixelRatio)
  frame.style.transform = 'scale(' + stage.clientWidth / frame.width + ')'
  frame.src = '/g16/' + job.key + '/' + slot + '/?verify&bench&hour=9.7&start=beach'
  stage.append(frame)
  const deadline = performance.now() + 160000
  try {
    while (performance.now() < deadline) {
      await wait(500, signal)
      const doc = frame.contentDocument
      const entry = doc?.getElementById('arc-entry')
      if (!entry) continue
      if (entry.dataset.driver && $('device').textContent !== entry.dataset.driver)
        $('device').textContent = entry.dataset.driver
      if (entry.dataset.error) {
        $('help').open = true
        throw Error(entry.dataset.error)
      }
      const state = doc.getElementById('state')?.textContent
      if (state?.includes('Could not start')) throw Error(state)
      const game = frame.contentWindow.anua
      if (game?.result) return measure(game.result)
      const time = doc.getElementById('timer')?.textContent
      if (doc.body?.dataset.ready && doc.getElementById('running')?.hidden)
        throw Error('Walk interrupted. Please repeat both walks.')
      say(label + ' · ' + (time ? time + ' left' : state || 'Loading…'))
    }
    throw Error('The game took too long to finish. Check your connection and retry.')
  } finally {
    try {
      const game = frame.contentWindow.anua
      game?.stop()
      game?.renderer.forceContextLoss()
    } finally {
      frame.remove()
    }
  }
}

function display({ runs, delta }, same) {
  const table = document.querySelector('tbody')
  table.replaceChildren()
  runs.forEach((run, i) => {
    const stalls = Object.values(run.sections).reduce((n, s) => n + s.over50ms, 0)
    const row = table.insertRow()
    for (const value of [i + 1, run.fps.toFixed(1), run.mean.toFixed(2), run.p95.toFixed(2), stalls])
      row.insertCell().textContent = value
  })
  const percent = (n) => (n > 0 ? '+' : '') + n.toFixed(1) + '%'
  $('change').textContent =
    (same ? 'Same build · ' : 'Second vs first · ') +
    'Mean ' +
    percent(delta.mean) +
    ' · P95 ' +
    percent(delta.p95)
  $('device').textContent = runs[0].driver + ' · ' + runs[0].resolution
  $('results').hidden = false
}

async function compare(job, signal) {
  const same = job.builds[0] === job.builds[1]
  $('title').textContent = same ? 'Repeatability check' : 'Build comparison'
  $('results').hidden = true
  $('device').textContent = ''
  const first = await walk(job, 0, signal)
  const second = await walk(job, 1, signal)
  const result = pair([first, second])
  stage.hidden = true
  display(result, same)
  say('Sending the completed pair…')
  signal.throwIfAborted()
  const response = await fetch('/g16/' + job.key + '/report', {
    signal,
    mode: 'same-origin',
    redirect: 'error',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(result.runs),
  })
  if (response.status !== 204)
    throw Error('The workspace declined the pair. Check the queue before retrying.')
  say('Both walks shared.')
}

$('start').onclick = async (event) => {
  if (!event.isTrusted || session || document.hidden) return
  session = new AbortController()
  const { signal } = session
  const repeat = $('repeat').checked
  const timer = setTimeout(() => stop('Session ended after 30 minutes.'), 30 * 60000)
  $('start').hidden = true
  $('stop').hidden = false
  $('repeat').disabled = true
  $('help').open = false
  say('Checking for a test…')
  try {
    let count = 0
    while (count < (repeat ? 5 : 1)) {
      const response = await fetch('/g16/job', {
        signal,
        mode: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
      })
      if (!response.ok) throw Error('The workspace is unavailable.')
      const job = await response.json()
      if (!/^[0-9a-f]{32}$/.test(job.key)) throw Error('Invalid test ID.')
      signal.throwIfAborted()
      if (job.done) {
        if (!repeat) {
          say('This pair is complete. Ask for a new test in Codex.')
          break
        }
      } else {
        await compare(job, signal)
        count++
        if (!repeat || count === 5) break
      }
      say((count ? count + ' shared. ' : '') + 'Waiting for the next pair. Keep this tab visible.')
      await wait(5000, signal)
    }
  } catch (error) {
    say(signal.aborted ? signal.reason.message : error.message)
  } finally {
    clearTimeout(timer)
    session = undefined
    stage.hidden = true
    $('start').hidden = false
    $('stop').hidden = true
    $('repeat').disabled = false
  }
}
