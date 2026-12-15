// Prepare a release locally. No upload or increment is recorded here.
// A Cloudflare deployment count also works for the first release or a rollback.
import { execFileSync } from 'node:child_process'
import { nextVersion, publishedCount } from './versions.mjs'

async function liveCount() {
  const response = await fetch('https://anua-cove.jesf777.workers.dev/', {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw Error('Unable to read the live Anua Cove release')
  return publishedCount(await response.text())
}

const count = process.argv[2] ?? (await liveCount())
console.log('Checking Anua Cove', nextVersion(count), 'for all platforms')
execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'check'], {
  stdio: 'inherit',
  env: { ...process.env, ANUA_DEPLOYMENT_COUNT: String(count) },
})
