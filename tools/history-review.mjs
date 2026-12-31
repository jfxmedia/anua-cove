// Read-only triage. Git accumulates changes across feature branches without
// a shared queue, per-feature notes or an offline dataset in the checkout.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { materialMaps } from './train-reconstruction.mjs'

// Last reviewed scene batch, including waterfall and bird changes through #310.
// Remaining motion gaps are recorded in MOTION-INPUTS.md.
const reviewed = '429858bfd643e750a2f9fd8e075adee065772c6d'

const spatial = new Set([
  ...materialMaps.map(([name]) => 'public/assets/' + name),
  'tools/train-reconstruction.mjs', 'gpu/reconstruction-filter.js',
  'tools/train-spatial.py', 'gpu/spatial.js', 'gpu/spatial-weights.js', 'tools/check-spatial-kernel.mjs',
])
const history = new Set([
  'gpu/reconstruction.js', 'gpu/reconstruction-filter.js', 'gpu/reconstruction-weights.js',
  'gpu/motion-inputs.js', 'src/surface-motion.js', 'src/resolution.js',
  'tools/history-shader.mjs', 'tools/collect-history.mjs', 'tools/train-history.mjs',
  'tools/neural-history.mjs', 'tools/history-scores.mjs', 'tools/check-neural-history.mjs', 'tools/serve-neural.mjs',
])

export function classify(files) {
  const result = { spatial: [], history: [], scene: [] }
  for (const file of files) {
    if (spatial.has(file)) result.spatial.push(file)
    if (history.has(file)) result.history.push(file)
    if (!spatial.has(file) && !history.has(file) &&
        /^(src|gpu|public\/assets)\//.test(file) &&
        !/^src\/(sound[.-]|style\.css$)/.test(file)) result.scene.push(file)
  }
  return result
}

export function review(base = reviewed, cwd = '.') {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' })
  const commit = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim()
  const paths = ['src', 'gpu', 'public/assets', 'tools']
  const tracked = git('diff', '--name-only', '-z', '--no-renames', commit, '--', ...paths)
  const added = git('ls-files', '-z', '--others', '--exclude-standard', '--', ...paths)
  return { since: commit, ...classify(new Set((tracked + added).split('\0'))) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length > 3) throw Error('Usage: node tools/history-review.mjs [base]')
  const { since, spatial, history, scene } = review(process.argv[2])
  console.log('Changes since', since, 'including local edits')
  for (const [label, files] of [
    ['Check spatial fit inputs', spatial],
    ['Check replay and motion compatibility', history],
    ['Review scene coverage', scene],
  ]) console.log(label, '(' + files.length + ')', files.join(' '))
  const state = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state')
  const archive = join(state, 'anua-cove', 'captures', 'history')
  if (existsSync(archive)) console.log('Private batches on this machine in', archive)
  console.log('Advisory only. See docs/performance/MOTION-INPUTS.md before collecting or fitting.')
}
