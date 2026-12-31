// Compare both histories over the entire output, weighted by samples,
// including classes with zero reuse. Screen-space deltas omit camera cuts.
export function summarizeScores(frames, [width, height], spatial = false) {
  const totals = {}
  const area = width * height
  for (const [i, groups] of frames.entries()) {
    let pixels = 0
    for (const [group, row] of Object.entries(groups)) {
      const union = (row.reused + row.neuralReused + row.decisionsChanged) / 2
      if (row.pairs !== (i ? row.pixels : 0) || row.changed > (spatial ? row.pixels : union) || union > row.pixels ||
          !Number.isInteger(union) || union < Math.max(row.reused, row.neuralReused, row.decisionsChanged) ||
          (!i && union) || (!spatial && i < 2 && row.decisionsChanged)) throw Error('Inconsistent history coverage')
      pixels += row.pixels
      for (const key of ['all', group]) {
        const sum = totals[key] ??= {
          pixels: 0, reused: 0, neuralReused: 0, decisionsChanged: 0, changed: 0, pairs: 0,
          abs: [0, 0], square: [0, 0], temporal: [0, 0],
        }
        for (const field of ['pixels', 'reused', 'neuralReused', 'decisionsChanged', 'changed', 'pairs'])
          sum[field] += row[field]
        for (const field of ['abs', 'square', 'temporal']) for (const lane of [0, 1]) {
          const value = row[field][lane]
          if (!Number.isFinite(value) || value < 0) throw Error('Invalid history score')
          sum[field][lane] += value
        }
      }
    }
    if (pixels !== area) throw Error('Missing output pixels')
  }
  if (!totals.all?.reused) throw Error('No eligible history on this path')
  return Object.fromEntries(Object.entries(totals).map(([key, row]) => {
    const { pixels, reused, neuralReused, decisionsChanged, changed, pairs } = row
    const metrics = i => ({
      mae: row.abs[i] / (pixels * 3),
      mse: row.square[i] / (pixels * 3),
      temporalMae: pairs ? row.temporal[i] / (pairs * 3) : null,
    })
    return [key, { pixels, reused, neuralReused, decisionsChanged, changed, pairs,
      baseline: metrics(0), neural: metrics(1) }]
  }))
}
