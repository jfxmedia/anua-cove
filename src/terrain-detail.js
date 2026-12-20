// Reuse the survey vertices, pigments and normals. Only the index stream
// changes. Split an outside edge at every original vertex, even where
// a finer adjacent patch meets a coarse one. Odd last strips stay intact.
export function distantGrid(columns, rows, Index) {
  const out = []
  const lastX = columns - 1,
    lastZ = rows - 1
  for (let z = 0; z < lastZ; z += 2) {
    for (let x = 0; x < lastX; x += 2) {
      const a = z * columns + x
      const dx = Math.min(2, lastX - x),
        dz = Math.min(2, lastZ - z)
      const b = a + columns * dz,
        c = b + dx,
        d = a + dx
      // An odd strip shares its long edge with a two-cell quad.
      if (dx === 1 && dz === 2) out.push(a, b, d, d, b, c - columns, c - columns, b, c)
      else if (dz === 1 && dx === 2) out.push(a, b, b + 1, a, b + 1, d, d, b + 1, c)
      else if (dx === 1 || (x && z && x + dx !== lastX && z + dz !== lastZ)) out.push(a, b, d, b, c, d)
      else {
        const middle = a + columns + 1
        if (!x) out.push(a, a + columns, middle, a + columns, b, middle)
        else out.push(a, b, middle)
        if (z + dz === lastZ) out.push(b, b + 1, middle, b + 1, c, middle)
        else out.push(b, c, middle)
        if (x + dx === lastX) out.push(c, c - columns, middle, c - columns, d, middle)
        else out.push(c, d, middle)
        if (!z) out.push(d, d - 1, middle, d - 1, a, middle)
        else out.push(d, a, middle)
      }
    }
  }
  return new Index(out)
}
