import { build } from 'esbuild'

// Keep the private endpoint outside the static assets on every build.
export function bundleWorker() {
  return build({
    entryPoints: ['worker/walks.js'],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    target: 'es2022',
    outfile: '.build/worker.mjs',
  })
}
