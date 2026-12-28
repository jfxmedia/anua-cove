// Several clocks share one RGBA map. Keep skipped draws pending and
// combine the contact and bioluminescence channels at their shared origin.
export function markAtlas(texture, x, y, width, height, source) {
  const pending = texture.userData?.updateRects
  if (pending && !texture.userData.full) {
    const key = y * texture.image.width + x
    const r = pending.get(key)
    if (r) {
      // A wider or shared update must read the combined atlas.
      if (r.source !== source || r.width !== width) r.source = undefined
      r.width = Math.max(r.width, width)
      r.height = Math.max(r.height, height)
    } else pending.set(key, { x, y, width, height, source })
  }
  texture.needsUpdate = true
}

// The packed arrays stay in place through resets and window moves.
// Allocate the source views once after the kernel has bound its storage.
export function atlasWriter(texture, bytes, x, y, width, height, packed = false) {
  const stride = 4 * width
  const rows = Array.from({ length: height }, (_, j) => bytes.subarray(j * stride, (j + 1) * stride))
  const target = texture.image
  let previous = 0
  let previousFirst = height
  return (used = height, first = 0) => {
    // Clear the old footprint once when foam retreats. markAtlas also
    // keeps the largest pending copy if the renderer misses a step.
    const start = Math.min(previousFirst, used ? first : height)
    const end = Math.max(previous, used)
    previous = used
    previousFirst = used ? first : height
    if (end <= start) return
    for (let j = start; j < end; j++) target.data.set(rows[j], 4 * (target.width * (y + j) + x))
    // Only fixed, single-owner strips can lend their rows until the
    // next draw. Keep the full image current for startup and resets.
    markAtlas(texture, x, y + start, width, end - start, packed && start === 0 ? bytes : undefined)
  }
}
