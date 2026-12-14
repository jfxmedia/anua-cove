// Capture a dated frequency sample. The NDBC links are rolling feeds.
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const stations = { 51212: 'Kalaeloa Barbers Point', 51202: 'Mōkapu Point' }
const dest = 'docs/rollers/oahu.json'
const result = []
for (const [station, name] of Object.entries(stations)) {
  const url = 'https://www.ndbc.noaa.gov/data/realtime2/' + station + '.data_spec'
  const source = process.argv[station === '51212' ? 2 : 3]
  const lines = source
    ? (await readFile(source, 'utf8')).trim().split('\n').slice(1)
    : JSON.parse(await readFile(dest, 'utf8')).find((r) => r.station === station).lines
  const rows = lines
    .map((line) => {
      const bins = Array.from(line.matchAll(/([0-9.]+)\s+\(([0-9.]+)\)/g), (m) => [
        Number(m[2]),
        Number(m[1]),
      ]).filter(([f, p]) => f > 0 && p >= 0 && p < 99)
      const peak = (start, end) => {
        const valid = bins.filter(([f]) => f >= start && f < end)
        const [freq, power] = valid.reduce((a, b) => (a[1] > b[1] ? a : b))
        return power ? 1 / freq : 0
      }
      const sum = (start, end) =>
        bins.reduce(
          (acc, [f, p], i) =>
            acc +
            (f >= start && f < end ? p * ((bins[i + 1]?.[0] ?? f) - (bins[i - 1]?.[0] ?? f)) * 0.5 : 0),
          0,
        )
      return {
        slow: peak(0.045, 0.14),
        main: peak(0.03, 0.5),
        fast: peak(0.185, 0.47),
        shortFraction: sum(0.24, 0.47) / sum(0.03, 0.47),
      }
    })
    .filter((row) => row.main > 0 && row.slow > 0 && row.fast > 0 && Number.isFinite(row.shortFraction))
  assert(rows.length > 90)
  const summary = {}
  for (const key of Object.keys(rows[0])) {
    const a = rows.map((r) => r[key]).sort((x, y) => x - y)
    summary[key] = [0.1, 0.5, 0.9].map((v) => +a[Math.floor(v * a.length)].toFixed(4))
  }
  const info = {
    station,
    name,
    url,
    first: lines.at(-1).slice(0, 16),
    last: lines[0].slice(0, 16),
    valid: rows.length,
    total: lines.length,
    summary,
  }
  console.log(info)
  result.push({ ...info, lines })
}
if (process.argv[2]) await writeFile(dest, JSON.stringify(result, null, 2) + '\n')
