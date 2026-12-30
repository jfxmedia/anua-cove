// Size the final index buffer, without materializing a JS number array.
// Full 2x2 interior cells use two triangles. A boundary cell instead has
// a four-triangle fan plus one extra triangle per split exterior edge.
// The one-cell-wide remainders use three triangles (two at their corner).
function distantCount(width, height) {
  if (width <= 0 || height <= 0) return 0
  const nx = Math.floor(width / 2), nz = Math.floor(height / 2)
  const ox = width % 2, oz = height % 2
  const sidesX = nx > 0 ? 2 - ox : 0, sidesZ = nz > 0 ? 2 - oz : 0
  const full = nx * nz
  const interior = Math.max(0, nx - sidesX) * Math.max(0, nz - sidesZ)
  return 3 * (2 * full + 2 * (full - interior) + sidesX * nz + sidesZ * nx +
    3 * (ox * nz + oz * nx) + 2 * ox * oz)
}

// Reuse the survey vertices, pigments and normals. Only the index stream
// changes. Split an outside edge at every original vertex, even where
// a finer adjacent patch meets a coarse one. Odd last strips stay intact.
export function distantGrid(columns, rows, Index) {
  const lastX = columns - 1, lastZ = rows - 1
  const out = new Index(distantCount(lastX, lastZ))
  let cursor = 0
  function tri(a, b, c) {
    out[cursor++] = a
    out[cursor++] = b
    out[cursor++] = c
  }
  for (let z = 0; z < lastZ; z += 2) {
    for (let x = 0; x < lastX; x += 2) {
      const a = z * columns + x
      const dx = Math.min(2, lastX - x), dz = Math.min(2, lastZ - z)
      const b = a + columns * dz, c = b + dx, d = a + dx
      // An odd strip shares its long edge with a two-cell quad.
      if (dx === 1 && dz === 2) {
        tri(a, b, d); tri(d, b, c - columns); tri(c - columns, b, c)
      } else if (dz === 1 && dx === 2) {
        tri(a, b, b + 1); tri(a, b + 1, d); tri(d, b + 1, c)
      } else if (dx === 1 || (x && z && x + dx !== lastX && z + dz !== lastZ)) {
        tri(a, b, d); tri(b, c, d)
      } else {
        const middle = a + columns + 1
        if (!x) { tri(a, a + columns, middle); tri(a + columns, b, middle) }
        else tri(a, b, middle)
        if (z + dz === lastZ) { tri(b, b + 1, middle); tri(b + 1, c, middle) }
        else tri(b, c, middle)
        if (x + dx === lastX) { tri(c, c - columns, middle); tri(c - columns, d, middle) }
        else tri(c, d, middle)
        if (!z) { tri(d, d - 1, middle); tri(d - 1, a, middle) }
        else tri(d, a, middle)
      }
    }
  }
  return out
}

// Independent survey blocks each retain their complete one-cell perimeter.
// The outer edge of a coarse block is therefore identical to either level
// of its neighbour, including nonuniform survey spacing and odd last rows.
export function blockGrid(columns, rows, Index, step = 32) {
  const width = columns - 1, height = rows - 1, cache = new Map()
  // Count complete and remainder templates first. Don't reserve the whole
  // fine survey and then allocate another array to trim its unused suffix.
  let size = 0
  for (let z = 0; z < height; z += step)
    for (let x = 0; x < width; x += step)
      size += distantCount(Math.min(step, width - x), Math.min(step, height - z))
  const out = new Index(size)
  let count = 0
  for (let z = 0; z < height; z += step)
    for (let x = 0; x < width; x += step) {
      const w = Math.min(step + 1, columns - x), h = Math.min(step + 1, rows - z)
      if (!cache.has(w + ',' + h)) cache.set(w + ',' + h, distantGrid(w, h, Uint32Array))
      for (const k of cache.get(w + ',' + h))
        out[count++] = (z + Math.floor(k / w)) * columns + x + k % w
    }
  return out
}

// Conservative vertical error of a coarse face against the original survey.
// Each covered base triangle is contained in this (at most 3x3) vertex
// rectangle. The difference of its height and the coarse plane is linear;
// consequently no interior point can exceed the largest vertex error.
// This remains true for nonuniform X/Z spacing and opposite diagonals.
export function surveyFaceError(p, columns, a, b, c) {
  const x = p.getX(a), y = p.getY(a), z = p.getZ(a)
  const ux = p.getX(b)-x, uy = p.getY(b)-y, uz = p.getZ(b)-z
  const vx = p.getX(c)-x, vy = p.getY(c)-y, vz = p.getZ(c)-z
  const det = ux*vz-vx*uz
  if (!det) return Infinity
  const sx = (uy*vz-vy*uz)/det, sz = (ux*vy-vx*uy)/det
  const x0 = Math.min(a%columns,b%columns,c%columns), x1 = Math.max(a%columns,b%columns,c%columns)
  const row0 = Math.floor(Math.min(a,b,c)/columns), row1 = Math.floor(Math.max(a,b,c)/columns)
  let error = 0
  for (let row = row0; row <= row1; row++)
    for (let i = row*columns+x0, end = row*columns+x1; i <= end; i++)
      error = Math.max(error, Math.abs(p.getY(i)-y-sx*(p.getX(i)-x)-sz*(p.getZ(i)-z)))
  return error
}

// Join two parallel surveyed edge polylines without resampling either.
// Advance the next longitudinal vertex (a zipper triangulation). The
// cross-strip cuts are monotone at every interior X, so the same
// triangles can provide exact floor height for any later decoration.
export function terrainStrip(left, right) {
  if (left.length < 2 || right.length < 2 || left[0][2] !== right[0][2] ||
      left.at(-1)[2] !== right.at(-1)[2] || left[0][0] >= right[0][0])
    throw new Error('Terrain strip needs parallel, coextensive edges')
  const positions = new Float32Array([...left, ...right].flat())
  const offset = left.length, end = right.length - 1, indices = [], cuts = [[0, offset]]
  let a = 0, b = 0
  const z = i => positions[3 * i + 2]
  while (a + 1 < offset || b < end) {
    if (b === end || (a + 1 < offset && z(a + 1) <= z(offset + b + 1))) {
      indices.push(a, ++a, offset + b)
    } else {
      indices.push(a, offset + b + 1, offset + b)
      b++
    }
    cuts.push([a, offset + b])
  }
  const first = positions[0], last = positions[3 * offset]
  function sample(x, v) {
    if (x < first || x > last || v < z(0) || v > z(offset - 1)) return null
    const u = (x - first) / (last - first)
    const cut = i => z(cuts[i][0]) * (1 - u) + z(cuts[i][1]) * u
    let lo = 0, hi = cuts.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (cut(mid) <= v) lo = mid
      else hi = mid
    }
    const i = 3 * indices[3 * lo], j = 3 * indices[3 * lo + 1], k = 3 * indices[3 * lo + 2]
    const dx = positions[j] - positions[i], dz = positions[j + 2] - positions[i + 2],
      ex = positions[k] - positions[i], ez = positions[k + 2] - positions[i + 2],
      dy = positions[j + 1] - positions[i + 1], ey = positions[k + 1] - positions[i + 1]
    const det = dx * ez - ex * dz
    const slopeX = (dy * ez - ey * dz) / det, slopeZ = (dx * ey - ex * dy) / det
    return { y: positions[i + 1] + (x - positions[i]) * slopeX + (v - positions[i + 2]) * slopeZ, slopeX, slopeZ }
  }
  return { positions, indices, sample }
}


// Each terrain patch computes one-sided border normals before GPU
// culling and distant index selection. At coincident survey vertices,
// average the real adjacent normals once at load; don't change heights,
// pigments, interior normals, or any indices. The same result is then
// available to the full terrain, its distant LOD and reflected scene.
export function weldTerrainNormals(patches) {
  const groups = new Map()
  for (const { geometry, columns, rows } of patches) {
    const { position, normal } = geometry.attributes
    function visit(i) {
      const key = position.getX(i)+','+position.getY(i)+','+position.getZ(i)
      const entry = [normal, i]
      const group = groups.get(key)
      if (group) group.push(entry)
      else groups.set(key, [entry])
    }
    if (columns && rows) {
      for (let i=0; i<columns; i++) {
        visit(i)
        visit(i+(rows-1)*columns)
      }
      for (let j=1; j<rows-1; j++) {
        visit(j*columns)
        visit((j+1)*columns-1)
      }
    } else {
      // The irregular eastern strip has only its two boundary chains.
      for (let i=0; i<position.count; i++) visit(i)
    }
  }
  let shared = 0
  for (const group of groups.values()) {
    if (group.length<2) continue
    const [first, index] = group[0]
    const a=first.getX(index), b=first.getY(index), c=first.getZ(index)
    let x=a, y=b, z=c, differs=false
    for (let j=1; j<group.length; j++) {
      const [normal,i]=group[j]
      const u=normal.getX(i), v=normal.getY(i), w=normal.getZ(i)
      differs ||= u!==a || v!==b || w!==c
      x+=u
      y+=v
      z+=w
    }
    if (!differs) continue
    const length=Math.hypot(x,y,z)
    if (!length) continue
    x/=length
    y/=length
    z/=length
    for (const [normal,i] of group) normal.setXYZ(i,x,y,z)
    shared++
  }
  return shared
}
