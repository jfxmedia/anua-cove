// Offline browser tests use the existing dist build. Keep review evidence out of tracked docs.
import { execFileSync } from 'node:child_process'
function run(file, folder, overrides = {}) {
  const env = { ...process.env }
  for (const key of ['ARCHIVE', 'BASELINE', 'REFERENCE', 'TOUCH', 'VIEWS', 'UI', 'RUNS']) delete env[key]
  execFileSync(process.execPath, ['tools/' + file + '.mjs', ...(folder ? ['captures/' + folder] : [])], {
    stdio: 'inherit',
    env: { ...env, W: '460', H: '280', ...overrides },
  })
}
run('shadow-edge')
run('sampler-check', 'samplers-native', { VIEWS: 'opening,side' })
run('sampler-check', 'samplers', { DRAW_LIMIT: '1', VIEWS: 'inland,night,creek' })
run('turn-check', 'turn', { CHECK: '1', VIEWS: 'inland,east,third' })
