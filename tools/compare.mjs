import { launch } from './browser.mjs'
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (!/^\/(tools\/compare.html|node_modules\/three\/|public\/assets\/)/.test(path))
    return res.writeHead(404).end()
  try {
    const file = await readFile(resolve('.' + path))
    res.setHeader(
      'Content-Type',
      { '.js': 'text/javascript', '.html': 'text/html', '.webp': 'image/webp' }[extname(path)] ||
        'application/octet-stream',
    )
    res.end(file)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const browser = await launch(process.argv.slice(2))
try {
  const results = []
  for (const target of ['gpu', 'gl', 'compat']) {
    const page = await browser.newPage({ viewport: { width: 660, height: 380 } })
    page.on('pageerror', (e) => console.error(e))
    page.on('console', (m) => {
      if (['warning', 'error'].includes(m.type())) console.log(m.text().slice(0, 500))
    })
    await page.goto('http://127.0.0.1:' + server.address().port + '/tools/compare.html?' + target)
    await page.waitForFunction(() => window.result, null, { timeout: 75000 })
    const data = await page.evaluate(() => window.result)
    console.log(data)
    results.push(data)
    if (!data.error) await page.screenshot({ path: 'docs/probe-' + target + '.png' })
    await page.close()
  }
  await writeFile(
    process.argv.length > 2 ? 'docs/adapter-probe.json' : 'docs/default-probe.json',
    JSON.stringify({ chromium: browser.version(), args: process.argv.slice(2), results }, null, 2),
  )
} finally {
  await browser.close()
  server.close()
}
