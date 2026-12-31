import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { classify, review } from '../tools/history-review.mjs'
import { materialMaps } from '../tools/train-reconstruction.mjs'

test('review distinguishes fit inputs, replay logic and ordinary scene changes', () => {
  const maps = materialMaps.map(([name]) => 'public/assets/' + name)
  const { spatial, history, scene } = classify([
    ...maps, 'gpu/reconstruction-filter.js', 'src/surface-motion.js',
    'src/waterfall.js', 'public/assets/new-tree.webp', 'src/sound-scene.js', 'docs/README.md',
  ])
  assert.deepEqual(spatial, [...maps, 'gpu/reconstruction-filter.js'])
  assert.deepEqual(history, ['gpu/reconstruction-filter.js', 'src/surface-motion.js'])
  assert.deepEqual(scene, ['src/waterfall.js', 'public/assets/new-tree.webp'])
})

test('a batch includes merged work, local edits, renamed inputs and new files without writing state', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'history-review-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' })
  const commit = () => git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    'commit', '-m', 'fixture')
  git('init', '-q')
  mkdirSync(join(cwd, 'public/assets'), { recursive: true })
  mkdirSync(join(cwd, 'src'))
  writeFileSync(join(cwd, 'public/assets/foam.png'), 'fixture')
  writeFileSync(join(cwd, 'src/surface-motion.js'), 'initial')
  git('add', '.')
  commit()
  git('mv', 'public/assets/foam.png', 'public/assets/new foam.png')
  commit()
  writeFileSync(join(cwd, 'src/surface-motion.js'), 'later')
  writeFileSync(join(cwd, 'src/prop.js'), 'new')
  const before = git('status', '--short')
  const { spatial, history, scene } = review('HEAD~1', cwd)
  assert.deepEqual(spatial, ['public/assets/foam.png'])
  assert.deepEqual(history, ['src/surface-motion.js'])
  assert.deepEqual(scene, ['public/assets/new foam.png', 'src/prop.js'])
  assert.deepEqual(review('HEAD', cwd).spatial, [])
  assert.equal(git('status', '--short'), before)
  assert.throws(() => review('missing-base', cwd))
})

test('both capture grids share a replay version and evaluation refuses mismatched checkpoints', async t => {
  const { collectHistory } = await import('../tools/collect-history.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'history-pilot-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // Stub only the browser. Exercise the real collector, files, fit and evaluator.
  const page = {
    url: () => 'http://127.0.0.1/?verify',
    async evaluate(fn, args) {
      if (!args?.pose) return
      return args.reset ? [] : [[.2, .2, .2, .3, .3, .3, .22, .22, .22, .5, .1, 1, .3, .5, 6, 1]]
    },
  }
  const file = join(dir, 'rows.ndjson'), model = join(dir, 'model.json')
  const rows = []
  for (const factor of [2, 4]) {
    const env = { HISTORY_GRID: String(factor), HISTORY_FRAMES: '2' }
    const path = join(dir, factor + '.ndjson')
    await collectHistory(page, path, factor === 4, env)
    rows.push(...readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse))
  }
  const subset = join(dir, 'subset.ndjson')
  await assert.rejects(collectHistory(page, subset, false, { HISTORY_PATHS: 'missing' }), /Choose/)
  await collectHistory(page, subset, false, { HISTORY_FRAMES: '2', HISTORY_PATHS: 'palms' })
  const palms = readFileSync(subset, 'utf8').trim().split('\n').map(JSON.parse)
  assert.deepEqual(palms, rows.filter(row => row.sequence === 'palms'))
  assert.match(rows[0].signature, /^[a-f0-9]{64}$/)
  assert(rows.every(row => row.signature === rows[0].signature))
  const run = (...args) => JSON.parse(execFileSync(process.execPath,
    ['tools/train-history.mjs', file, model, ...args], { encoding: 'utf8', stdio: 'pipe' }))
  const write = records => writeFileSync(file, records.map(row => JSON.stringify(row)).join('\n'))
  write(rows)
  const fit = run()
  assert.equal(fit.heldOut.length, 7)
  assert(fit.heldOut.some(run => run.sequence === 'pool-pan'))
  const stone = rows.filter(row => row.sequence === 'stone-foam')
  assert.equal(stone.length, 2)
  for (const row of stone) {
    assert.equal(row.split, 'validation')
    assert.equal(row.hour, 12)
    assert.equal(row.t, 3.2 + row.frame / 20)
    assert.deepEqual(row.pose, [-4.655, .955, -.425, -.65, -.96])
  }
  assert(fit.heldOut.some(run => run.sequence === 'waterfall'))
  assert(!readFileSync(model, 'utf8').includes('backwash'))
  const held = rows.filter(row => row.split === 'validation')
  write(held)
  assert.deepEqual(run('--evaluate').heldOut, fit.heldOut)
  write(held.map(row => ({ ...row, signature: 'b'.repeat(64) })))
  assert.throws(() => run('--evaluate'), /different replay signatures/)
})
