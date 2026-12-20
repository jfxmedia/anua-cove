// Package merged main using the current production deployment count.
// This command only builds local files. Publishing is a separate operation.
import { execFileSync } from 'node:child_process'
import { bundleWorker } from './bundle-worker.mjs'
import { nextVersion } from './versions.mjs'

const count = process.argv[2]
if (process.argv.length !== 3) throw Error('Usage: npm run release:build -- <current-deployment-count>')
const version = nextVersion(count)
execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, ANUA_DEPLOYMENT_COUNT: count },
})
await bundleWorker()
console.log('Packaged Anua Cove', version, 'in dist/ and .build/worker.mjs')
