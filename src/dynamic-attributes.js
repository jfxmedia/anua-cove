// Three and the native WebGPU path both consume component ranges. A culled
// pass might not bind this attribute, so keep its pending changes until the
// actual upload. One span avoids a driver call per leaf or particle.
export function changedItems(attribute, end, first = 0) {
  if (end <= first) return
  const start = first * attribute.itemSize
  const stop = end * attribute.itemSize
  const range = attribute.updateRanges[0]
  if (range) {
    const limit = Math.max(stop, range.start + range.count)
    range.start = Math.min(start, range.start)
    range.count = limit - range.start
  } else attribute.addUpdateRange(start, stop - start)
  attribute.needsUpdate = true
}
