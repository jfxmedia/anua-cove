import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import catalog from './beach.json' with { type: 'json' }

export function source(id) {
  const item = catalog[id]
  const file = join(process.argv[2] || 'originals/megascans', item.zip)
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== item.sha256)
    throw Error('Unexpected source archive for ' + id)
  const names = execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }).trim().split('\n')
  return suffix => {
    const path = names.find(n => n.endsWith(suffix))
    if (!path) throw Error(id + ' missing ' + suffix)
    return execFileSync('unzip', ['-p', file, path], { maxBuffer: 32 << 20 })
  }
}
