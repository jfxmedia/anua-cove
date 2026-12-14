// Optional. The game already contains processed assets and never runs this.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
const manifest = JSON.parse(await readFile(new URL('./originals.json', import.meta.url)))
const root = resolve(process.argv[2] || 'originals')
const hash = (data) => createHash('sha256').update(data).digest('hex')
for (const [name, { url, sha256 }] of Object.entries(manifest)) {
  const file = resolve(root, name)
  if (!file.startsWith(root + sep) || new URL(url).origin !== 'https://dl.polyhaven.org')
    throw Error(name)
  const existing = await readFile(file).catch((error) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (existing) {
    if (hash(existing) !== sha256)
      throw Error('Existing file differs. Choose a new directory for ' + name)
    continue
  }
  console.log('Downloading', name)
  const response = await fetch(url, { headers: { 'User-Agent': 'AnuaCove/0.1 (local art build)' } })
  if (!response.ok) throw Error(name + ' HTTP ' + response.status)
  const data = new Uint8Array(await response.arrayBuffer())
  if (hash(data) !== sha256) throw Error('Source changed upstream for ' + name)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, data, { flag: 'wx' })
}
console.log('Verified all original assets')
