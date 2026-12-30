import { summarize } from './telemetry.js'

// Auto changes are intentionally disabled during walks. Keep a small, local
// foreground sample across live changes, including the controller's warmup.
// GPU stamps complete asynchronously and may cover only a few of the frames.
export function autoTrace() {
  const intervals = [], stamps = []
  let elapsed = 0, changes = 0, last = '', label = '', active = false
  function clear() {
    intervals.length = stamps.length = elapsed = changes = 0
    last = ''
  }
  return {
    reset() {
      clear()
      label = ''
      active = false
    },
    frame(ms) {
      // Ignore the interval straddling a pause, a study or a manual resize.
      if (active && ms > 0 && Number.isFinite(ms)) {
        intervals.push(ms)
        elapsed += ms
      }
      active = true
      if (elapsed < 4000 && intervals.length < 1024) return
      const { mean, p95 } = summarize(intervals)
      const parts = [
        'Auto ' + (elapsed / 1000).toFixed(1) + ' s',
        mean.toFixed(1) + ' ms mean',
        p95.toFixed(1) + ' ms P95',
        changes + (changes === 1 ? ' change' : ' changes') + (last ? ' (last ' + last + ')' : ''),
      ]
      const complete = stamps.filter(s => Number.isFinite(s.totalMs) && s.totalMs > 0)
      if (complete.length) {
        const gpu = summarize(complete.map(s => s.totalMs))
        const resolve = summarize(complete.map(s => s.values?.reconstruction).filter(Number.isFinite))
        parts.push('GPU mean ' + gpu.mean.toFixed(1) + ' ms (' + gpu.frames + ' samples)')
        if (resolve) parts.push('Reconstruction mean ' + resolve.mean.toFixed(2) + ' ms')
      }
      label = parts.join(' · ')
      clear()
    },
    change(percent, next, effects, after) {
      changes++
      last = percent !== next ? percent + '% → ' + next + '%' : effects + ' → ' + after
    },
    gpu(stamp) {
      stamps.push(stamp)
    },
    get label() {
      return label || 'Measuring Automatic changes…'
    },
  }
}
