import { chromium } from 'playwright-core'
export async function launch(extra = []) {
  return chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/chromium',
    headless: true,
    chromiumSandbox: process.env.CHROME_SANDBOX === '1',
    args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage', ...extra],
  })
}

export function launchGpu(extra = []) {
  return launch([
    '--enable-unsafe-webgpu',
    '--use-angle=swiftshader',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    ...extra,
  ])
}
