// Pair adjacent survey rows, removing interior samples only. In the
// parameter plane each column is two cells with vertices arranged as
//
//  a ---- d
//  b ---- e
//  c ---- f
//
// The old diagonals are b-d and c-e. Both layouts interpolate linearly,
// so the largest difference is at a removed sample or an intersection
// of a new diagonal with an old edge. All such crossings are midpoints.

function discrepancy(array, a, b, c, d) {
  const i = a*3, j = b*3, k = c*3, l = d*3
  const x = array[i] + array[j] - array[k] - array[l]
  const y = array[i+1] + array[j+1] - array[k+1] - array[l+1]
  const z = array[i+2] + array[j+2] - array[k+2] - array[l+2]
  return (x*x + y*y + z*z) * .25
}

export function reduceRocks({ position, normal, shade }, indices, clusters, level = "coarse", limit = .002) {
  const out = new Uint16Array(indices.length)
  let used = 0
  function error(a,b,c,d) {
    const e = discrepancy(position.array,a,b,c,d)
    if (e > limit*limit || discrepancy(normal.array,a,b,c,d) > .085**2 ||
        discrepancy(shade.array,a,b,c,d) > .035**2) return Infinity
    return e
  }
  function reduce(indices, start, w, h) {
    const out = new Uint16Array(w*h*6)
    let used = 0
    let maximum = 0
    for (let j = 0; j+1 < h; j += 2) {
      const row = start + j*w*6
      // Two paths end at each column, retaining or removing its middle
      // sample. Keep the most removals, breaking ties by geometric error.
      let kept = 0, dropped = 0, keepCost = 0, dropCost = Infinity
      let keepCount = 0, dropCount = -1
      for (let i = 0; i < w; i++) {
        const k = row + i*6
        const a = indices[k], b = indices[k+1], d = indices[k+2], e = indices[k+4]
        const c = indices[k+6*w+1], f = indices[k+6*w+4]
        const cost = Math.max(dropCost, error(a,e,b,d))
        const change = cost !== Infinity && (dropCount > keepCount || (dropCount === keepCount && cost < keepCost))
        const sample = i+1 === w ? Infinity : error(d,f,e,e)
        const one = Math.max(keepCost, sample, error(b,f,c,e))
        const both = Math.max(dropCost, sample, error(c,d,b,e))
        const pair = both !== Infinity && (one === Infinity || dropCount > keepCount ||
          (dropCount === keepCount && both < one))
        const nextMask = (pair ? dropped : kept) | (1 << (i+1))
        const nextCount = (pair ? dropCount : keepCount) + 1
        if (change) {
          kept = dropped
          keepCount = dropCount
          keepCost = cost
        }
        dropped = nextMask
        dropCount = nextCount
        dropCost = pair ? both : one
      }
      maximum = Math.max(maximum, keepCost)
      for (let i = 0; i < w; i++) {
        const k = row + i*6
        const a = indices[k], b = indices[k+1], d = indices[k+2], e = indices[k+4]
        const c = indices[k+6*w+1], f = indices[k+6*w+4]
        const mask = (kept >> i) & 3
        if (mask === 3) {
          out.set([a,c,d, c,f,d],used)
          used += 6
        } else if (mask) {
          out.set(mask === 1 ? [a,c,e, a,e,d, c,f,e] : [a,b,d, b,f,d, b,c,f], used)
          used += 9
        } else {
          out.set([a,b,d, b,e,d, b,c,e, c,f,e],used)
          used += 12
        }
      }
    }
    if (h%2) {
      const end = start + w*h*6
      out.set(indices.subarray(end - w*6, end),used)
      used += w*6
    }
    return { indices: out.subarray(0,used), error: Math.sqrt(maximum) }
  }
  for (const cluster of clusters) {
    if (!cluster.page || cluster.page.w < 2) continue
    const { w, h } = cluster.page
    const rowPair = reduce(indices, cluster.start, w, h)
    let best = rowPair
    // The survey alternates tight horizontal ribs and long, nearly flat
    // runs. Rotate the parameter plane, choosing a second axis without
    // discarding any edge vertices or increasing the permitted error.
    const transposed = new Uint16Array(w*h*6)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = cluster.start + (j*w+i)*6
      const a = indices[k], b = indices[k+1], d = indices[k+2], e = indices[k+4]
      transposed.set([a,d,b, d,e,b], (i*h+j)*6)
    }
    const colPair = reduce(transposed,0,h,w)
    if (colPair.indices.length < best.indices.length ||
        colPair.indices.length === best.indices.length && colPair.error < best.error) {
      const a = colPair.indices
      for (let i=0;i<a.length;i+=3) [a[i+1],a[i+2]] = [a[i+2],a[i+1]]
      best = colPair
    }
    const count = best.indices.length
    // Do not store a second copy for patches with negligible savings.
    const previous = cluster.coarse?.count ?? cluster.count
    if (count <= .9*previous) {
      out.set(best.indices,used)
      cluster[level] = { start: used, count, error: best.error }
      used += count
    }
  }
  return out.slice(0,used)
}
