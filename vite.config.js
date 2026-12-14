import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// Include license notices in both the served page and the single-file export.
const license = readFileSync(new URL('./public/credits.txt', import.meta.url), 'utf8')
export default defineConfig({
  plugins: [
    {
      name: 'cove-credits',
      transformIndexHtml(html) {
        return html.replace('</head>', '<!--\n' + license + '\n-->\n</head>')
      },
    },
  ],
})
