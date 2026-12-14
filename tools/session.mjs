// One worktree per parallel session. No checkout, reset, push or install in the caller's directory.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const run = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
const root = run('rev-parse', '--show-toplevel')
const [task, ...extra] = process.argv.slice(2)
if (task === '--guard' && !extra.length) {
  const hooks = run('config', '--get-regexp', '^core[.]hooks[Pp]ath$|^core[.]repositoryformatversion$')
  const configured = hooks.split('\n').find((x) => /^core\.hookspath /i.test(x))
  const dir = resolve(root, run('rev-parse', '--git-path', 'hooks'))
  if (!existsSync(join(root, '.githooks', 'pre-push'))) throw Error('Missing project hook')
  if (configured && !configured.endsWith(' .githooks'))
    throw Error('Existing hooksPath preserved. Chain .githooks/pre-push in your hook manager.')
  if (!configured && existsSync(dir) && readdirSync(dir).some((x) => !x.endsWith('.sample')))
    throw Error('Existing Git hooks preserved. Chain .githooks/pre-push in your hook manager.')
  run('config', '--local', 'core.hooksPath', '.githooks')
  console.log('Pre-push checks enabled in this clone and its linked worktrees.')
} else {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(task || '') || task.length > 54 || extra.length) {
    console.error('Usage: npm run session -- short-task-name')
    process.exit(2)
  }
  const id = task + '-' + randomBytes(4).toString('hex')
  const branch = 'astra/' + id
  const workspace = join(dirname(root), 'anua-worktrees', id)
  // Request only main. Never overwrite a divergent remote-tracking ref during setup.
  run('fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main')
  const base = run('rev-parse', '--verify', 'refs/remotes/origin/main^{commit}')
  run('worktree', 'add', '--no-track', '-b', branch, workspace, base)
  console.log(JSON.stringify({ branch, workspace, base }, null, 2))
  console.log('Use the new directory for this task. Run npm ci there before testing.')
}
