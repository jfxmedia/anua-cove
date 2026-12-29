import { changedItems } from './dynamic-attributes.js'
import { packCascade } from './cascade-packet.js'

// One job, one owner for each transferable. Never send the live geometry
// or hold a result for a later frame. A cold, busy or failed thread leaves
// the regular synchronous reconstruction in charge of that frame.
export function cascadeWorker(factory) {
  let worker, ready = false, disabled = false, job, buffer, output
  let misses = 0, retryAt = -Infinity
  function stop() {
    disabled = true
    worker?.terminate()
    job?.finish()
    job = null
  }
  function launch() {
    worker = factory()
    worker.onerror = worker.onmessageerror = stop
    worker.onmessage = ({ data }) => {
      if (!data) {
        ready = true
        return
      }
      buffer = data.buffer
      output = data.output
      job?.finish(data)
      job = null
    }
  }

  function start(t, flow, spray) {
    if (disabled || job || performance.now() < retryAt) return
    try {
      if (!worker) launch()
      if (!ready) return
      const packet = packCascade(t, flow, spray, buffer)
      worker.postMessage({ packet, output }, output ? [packet.buffer, output] : [packet.buffer])
      buffer = output = undefined
    } catch {
      stop()
      return
    }
    let complete, timer, done = false
    job = {
      t, spray, result: null,
      finish(result) {
        if (done) return
        done = true
        clearTimeout(timer)
        if (result) misses = 0
        this.result = result
        complete?.(true)
      },
      // Bound only the wait left after the other work. An overdue job
      // still owns the buffers until its reply arrives. An over-subscribed
      // device periodically retries instead of doing duplicate work.
      join() {
        return new Promise(resolve => {
          if (done) return resolve(true)
          complete = resolve
          timer = setTimeout(() => {
            if (++misses >= 3) {
              retryAt = performance.now() + 2000
              misses = 0
            }
            this.finish()
          }, 4)
        })
      },
    }
    return job
  }
  return { start, stop }
}

export function copyCascade(geometry, { vertices, count, output }) {
  const data = new Float32Array(output)
  let offset = 0
  for (const a of Object.values(geometry.attributes)) {
    const end = offset + vertices * a.itemSize
    a.array.set(data.subarray(offset, end))
    offset = end
    changedItems(a, vertices)
  }
  geometry.index.array.set(new Uint16Array(output, offset * 4, count))
  changedItems(geometry.index, count)
  geometry.setDrawRange(0, count)
}
