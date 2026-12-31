import { waveClock, waveFrameLength } from './surf.js'
import { applyPoolState, packInlet, poolInput, poolPacketSize, poolResult, poolState } from './pool-state.js'

export function poolWorker(pool, factory, module, coeff, train) {
  let worker, packet, busy, pending, ready = false, sequence = 0
  const { w, h, dx, dt, stride, axes, bounds, weight } = pool
  const frameBytes = waveFrameLength * 8
  const size = poolPacketSize(w * h, Math.ceil(0.205 / dt) * frameBytes)
  function stop() {
    ready = false
    worker?.terminate()
    pending?.finish()
  }
  try {
    worker = factory()
    worker.onerror = worker.onmessageerror = stop
    worker.onmessage = ({ data }) => {
      if (!data) {
        ready = true
        return
      }
      if (data.id !== busy) return
      busy = null
      packet = data.packet
      // A reset or an intervening contact may already have retired this
      // request. In that case reclaim only the transferred storage.
      if (pending?.id === data.id) pending.finish(data.state)
    }
    const mouth = packInlet(pool.mouth)
    const init = {
      module, grid: { w, h, dx, dt, stride, axes, bounds, weight, mouth, solid: pool.solid.slice() },
      bed: pool.model.bed.slice(), coeff: coeff.slice(), train: train.slice(), frameSize: waveFrameLength,
    }
    // Move only the worker's new copies. The main pool still owns weight.
    worker.postMessage(init, [mouth.buffer, init.grid.solid.buffer, init.bed.buffer, init.coeff.buffer, init.train.buffer])
  } catch {
    stop()
    return
  }
  return {
    stop,
    invalidate() {
      pending?.cancel()
    },
    flush() {
      pending?.finish()
    },
    start(target, catchUp) {
      if (!ready || busy || pool.time === null || pool.trails.enabled || pool.churn) return false
      const gap = target - pool.time
      if (gap < 2 * dt - 1e-7 || gap > catchUp + 0.005) return false
      packet ??= new ArrayBuffer(size)
      let offset = poolInput(pool, packet, true)
      // Include the real manual-set and wind phases. Repeat the solver's
      // additions exactly, including its tolerance at substep boundaries.
      for (let t = pool.time + dt; t <= target + 1e-7; t += dt) {
        waveClock(t, new Float64Array(packet, offset, waveFrameLength))
        offset += frameBytes
      }
      try {
        busy = ++sequence
        worker.postMessage({ id: busy, state: poolState(pool), target, packet }, [packet])
        return true
      } catch {
        stop()
        return false
      }
    },
    // Called in the same task as start(), after sand and spring. Bound only
    // the uncovered wait. A slow worker stays ineligible until it replies.
    join(commit) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => pending.finish(), 12)
        pending = {
          id: busy,
          cancel() {
            clearTimeout(timer)
            pending = null
            resolve(false)
          },
          finish(state) {
            clearTimeout(timer)
            pending = null
            try {
              commit(state && (() => {
                poolResult(pool, packet, false)
                applyPoolState(pool, state)
                pool.resolve()
              }))
              resolve(true)
            } catch (error) {
              reject(error)
            }
          },
        }
      })
    },
  }
}
