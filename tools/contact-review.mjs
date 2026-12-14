// Create a portable comparison directly from matched lossless captures.
import { readFile, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
const root = 'docs/contact'
const files = {}
for (const pose of ['stone', 'roots', 'dawn', 'tide']) {
  for (const pass of ['standard', 'advanced', 'ao']) {
    const file = pose + '-' + pass + '.png'
    if (process.argv[2]) await copyFile(join(process.argv[2], file), join(root, file))
    files[file] = 'data:image/png;base64,' + (await readFile(join(root, file))).toString('base64')
  }
}
const html = await readFile(join(root, 'compare.html'), 'utf8')
await writeFile(
  process.argv[3] || 'Anua-Occlusion.html',
  html.replace('const files = {}', () => 'const files = ' + JSON.stringify(files)),
)
