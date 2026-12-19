import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  chmodSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// A throwaway local remote keeps this test independent of credentials and the live game.
test('two sessions can edit the same path without replacing a dirty checkout or overwriting main', (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'anua-git-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const remote = join(tmp, 'origin.git'),
    home = join(tmp, 'home')
  const invoke = (cwd, program, ...args) =>
    execFileSync(program, args, {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Fixture',
        GIT_AUTHOR_EMAIL: 'tests@example.invalid',
        GIT_COMMITTER_NAME: 'Fixture',
        GIT_COMMITTER_EMAIL: 'tests@example.invalid',
      },
    }).trim()
  const git = (dir, ...args) => invoke(dir, 'git', ...args)
  const session = (...args) => invoke(home, process.execPath, resolve('tools/session.mjs'), ...args)
  git(tmp, 'init', '--bare', '-b', 'main', remote)
  git(tmp, 'init', '-b', 'main', home)
  git(home, 'remote', 'add', 'origin', remote)
  mkdirSync(join(home, '.githooks'))
  const hook = join(home, '.githooks', 'pre-push')
  copyFileSync('.githooks/pre-push', hook)
  chmodSync(hook, 0o755)
  const file = (dir) => join(dir, 'water.txt')
  writeFileSync(file(home), 'initial\n')
  git(home, 'add', '.')
  git(home, 'update-index', '--chmod=+x', '.githooks/pre-push')
  git(home, 'commit', '-m', 'baseline')
  git(home, 'push', '-u', 'origin', 'main')
  session('--guard')
  writeFileSync(file(home), 'local uncommitted work\n')
  const task = () => JSON.parse(session('water').split('\nUse the new')[0])
  const a = task(),
    b = task()
  assert.notEqual(a.branch, b.branch)
  assert.equal(a.base, b.base)
  assert.equal(git(remote, 'rev-parse', 'main'), a.base)
  for (const current of [a, b]) {
    assert.equal(readFileSync(file(current.workspace), 'utf8'), 'initial\n')
    writeFileSync(file(current.workspace), current.branch + '\n')
    git(current.workspace, 'commit', '-am', 'update water')
    git(current.workspace, 'push', '-u', 'origin', 'HEAD')
    assert.equal(git(remote, 'rev-parse', current.branch), git(current.workspace, 'rev-parse', 'HEAD'))
    assert.throws(() => git(current.workspace, 'push', 'origin', 'HEAD:main'), /reviewed pull request/)
  }
  assert.throws(
    () => git(b.workspace, 'push', '--force', 'origin', 'HEAD:' + a.branch),
    /fetch and integrate/,
  )
  assert.throws(() => git(b.workspace, 'merge', '--no-commit', a.branch))
  assert.equal(git(b.workspace, 'diff', '--name-only', '--diff-filter=U'), 'water.txt')
  assert.equal(git(remote, 'rev-parse', 'main'), a.base)
  assert.equal(readFileSync(file(home), 'utf8'), 'local uncommitted work\n')
  assert.equal(readFileSync(file(a.workspace), 'utf8'), a.branch + '\n')
  assert.throws(() => session('../invalid'))

  // Advance only the bare remote before both the first push and a later update.
  const { workspace, branch } = task()
  for (const change of ['first', 'second']) {
    writeFileSync(file(workspace), change + '\n')
    git(workspace, 'commit', '-am', change)
    const base = git(remote, 'rev-parse', 'main')
    const tip = git(remote, 'commit-tree', 'main^{tree}', '-p', base, '-m', 'advance main')
    git(remote, 'update-ref', 'refs/heads/main', tip, base)
    assert.equal(git(workspace, 'rev-parse', 'origin/main'), base)
    const push = () => git(workspace, 'push', '-u', 'origin', 'HEAD')
    assert.throws(push, /git pull --no-rebase origin main/)
    git(workspace, 'pull', '--no-rebase', 'origin', 'main')
    push()
    assert.equal(git(remote, 'rev-parse', branch), git(workspace, 'rev-parse', 'HEAD'))
    git(remote, 'merge-base', '--is-ancestor', tip, branch)
  }
})
