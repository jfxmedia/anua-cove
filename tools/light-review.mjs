// Create a portable comparison directly from matched lossless captures.
import { readFile, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
const root = 'docs/lighting'
const files = {}
for (const pose of ['dawn', 'trail', 'shore', 'sun']) {
  for (const [i, pass] of ['before', 'after'].entries()) {
    const file = pose + '-' + pass + '.png'
    if (process.argv[i + 2]) await copyFile(join(process.argv[i + 2], pose + '.png'), join(root, file))
    files[file] = 'data:image/png;base64,' + (await readFile(join(root, file))).toString('base64')
  }
}
const html = await readFile(join(root, 'compare.html'), 'utf8')
await writeFile(
  'Anua-Light.html',
  html.replace('const files = {}', () => 'const files = ' + JSON.stringify(files)),
)
