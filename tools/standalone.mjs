// Inlines this build for a file:// launch. No service worker or remote requests.
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { extname } from 'node:path'
const root = process.argv[2] || 'dist'
const load = (path) => readFile(root + '/' + path)
let html = (await load('index.html')).toString()
const mime = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg',
}
const files = {}
for (const name of await readdir(root + '/assets')) {
  const type = mime[extname(name)]
  if (type) files[name] = [type, (await load('assets/' + name)).toString('base64')]
}
const js = (await load(html.match(/src="\/(gpu\/app-.*?\.js)"/)[1])).toString()
const shader = js.match(/\/(gpu\/island-[a-f0-9]{16}\.json)/)[1]
files.island = ['application/json', (await load(shader)).toString('base64')]
const css = (await load(html.match(/href="\/(assets\/index-.*?\.css)"/)[1])).toString()
const icon = 'data:image/svg+xml;base64,' + (await load('mark.svg')).toString('base64')

html = html
  .replace(/<link rel="manifest".*?>/, '')
  .replace(/<script type="module".*?<\/script>/, '')
  .replace(/<link rel="stylesheet".*?>/, '<style>' + css + '</style>')
  .replace(/(?:\.\/|\/)mark\.svg/g, icon)
  .replace(
    '</body>',
    () => `<script>
 globalThis.anuaFiles=Object.fromEntries(Object.entries(${JSON.stringify(files)}).map(([path,[type,data]])=>{
 const str=atob(data),bytes=new Uint8Array(str.length)
 for(let i=0;i<str.length;i++)bytes[i]=str.charCodeAt(i)
 return [path,URL.createObjectURL(new Blob([bytes],{type}))]
 }))
 </script><script type="module">${js.replaceAll('</script', '<\\/script')}</script></body>`,
  )
await writeFile(process.argv[3] || 'Anua-Cove.html', html)
