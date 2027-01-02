import { rng, smooth } from './coast.js'
import { isNight } from './day.js'
import { callGape } from './river-calls.js'

const ready = b => b && b.active !== false && b.state === 'watch' && !b.air && !b.feed

// K. Livezey's Pipeline Road key describes sharp ticks at 1–3/s and
// level or descending trills singly or about once per second. Separation
// favouring ticks, registers, rest lengths and the dawn bias are tuning.
export function todyCalls(birds) {
  let random, next, singer, kind, remaining
  function reset(t = 0) {
    random = rng(92372 + Math.floor(t))
    next = t + 7 + 13 * random()
    singer = null
    for (const b of birds) {
      b.voice = null
      b.gape = 0
    }
  }

  function sing(t, hour) {
    if (!singer) {
      const i = random() < 0.5 ? 0 : 1
      singer = ready(birds[i]) ? birds[i] : birds[1 - i]
      if (!ready(singer)) {
        singer = null
        next = t + 2 + 4 * random()
        return
      }
      const mate = singer === birds[0] ? birds[1] : birds[0]
      const gap = mate ? Math.hypot(singer.x - mate.x, singer.y - mate.y, singer.z - mate.z) : 0
      const ticks = random() < 0.32 + 0.48 * smooth(3, 12, gap)
      kind = ticks ? 'todyTick' : random() < 0.68 ? 'todyTrill' : 'todyRoll'
      remaining = 1 + Math.floor(random() * (ticks ? 4 : 2))
    }
    const { x, y, z } = singer
    const pitch = (singer === birds[0] ? 0.945 : 1.005) + 0.048 * random()
    singer.voice = { at: t, kind, pitch, source: { x, y: y + 0.04, z } }
    if (--remaining) {
      next = t + (kind === 'todyTick' ? 0.36 + 0.31 * random() : 0.92 + 0.16 * random())
    } else {
      singer = null
      next = t + (17 + 29 * random()) * (1 + smooth(7, 11, hour))
    }
  }

  function step(t, player, hour) {
    // A disturbed pair falls quiet together. Neither bird forwards a
    // warning or answers its own calls through the other bird.
    const quiet = isNight(hour) || birds.some(b =>
      t - b.alarmAt < 8 || b.senses?.warning || b.senses?.alarm > 0.24)
    if (quiet || (singer && !ready(singer))) {
      singer = null
      next = Math.max(next, t + 6)
    } else if (t >= next) sing(t, hour)
    for (const b of birds) {
      b.gape = 0
      if (!b.voice) continue
      const { at, source } = b.voice
      if (quiet || !ready(b) || t < at || t - at > 0.4 ||
          (player.x - source.x) ** 2 + (player.z - source.z) ** 2 > 26 ** 2) b.voice = null
      else b.gape = callGape(b, t)
    }
  }
  reset()
  return { reset, step }
}
