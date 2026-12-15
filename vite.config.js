import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { stampVersion } from './tools/versions.mjs'

// Include license notices in both the served page and the single-file export.
const license = readFileSync(new URL('./public/credits.txt', import.meta.url), 'utf8')
export default defineConfig({
  plugins: [
    {
      name: 'cove-credits',
      transformIndexHtml(html) {
        return stampVersion(html).replace('</head>', '<!--\n' + license + '\n-->\n</head>')
      },
    },
  ],
})
