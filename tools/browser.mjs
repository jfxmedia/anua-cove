import { chromium } from 'playwright-core'
export async function launch(extra = []) {
  return chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage', ...extra],
  })
}
