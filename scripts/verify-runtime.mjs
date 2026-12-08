/** 开发模式 StrictMode 的异步资源生命周期回归。 */
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const temp = await realpath(tmpdir())
const cacheDir = await mkdtemp(join(temp, 'website-runtime-'))
let browser, server
try {
  server = await createServer({
    root,
    cacheDir,
    logLevel: 'error',
    // 模拟首次加载时扫描未提供依赖清单，验证启动和动效依赖使用同一轮预构建。
    optimizeDeps: { entries: [] },
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`
  browser = await chromium.launch()
  for (const failedImport of [false, true]) {
    const context = await browser.newContext()
    try {
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (error) => errors.push(error.stack ?? error.message))
      let documentLoads = 0
      page.on('request', (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentLoads++
      })
      await page.addInitScript(() => {
        const listeners = new Set()
        const add = EventTarget.prototype.addEventListener
        const remove = EventTarget.prototype.removeEventListener
        EventTarget.prototype.addEventListener = function (type, listener, options) {
          // 只计接管滚轮的监听，ScrollTrigger 的被动观察器不接管输入。
          if (this === window && type === 'wheel' && options?.passive === false) listeners.add(listener)
          return add.call(this, type, listener, options)
        }
        EventTarget.prototype.removeEventListener = function (type, listener, options) {
          if (this === window && type === 'wheel') listeners.delete(listener)
          return remove.call(this, type, listener, options)
        }
        window.__windowWheelListeners = listeners
      })
      let blocked = 0
      if (failedImport) await context.route(/gsap_ScrollTrigger\.js/, (route) => { blocked++; return route.abort('failed') })
      await page.goto(url, { waitUntil: 'networkidle' })
      await page.waitForFunction(() => document.documentElement.dataset.booted === '1')
      if (failedImport) {
        assert.ok(blocked > 0, '故障注入必须命中实际的动态依赖')
        assert.equal(await page.evaluate(() => window.__windowWheelListeners.size), 0)
        await page.evaluate(() => window.scrollTo(0, 600))
        await page.waitForFunction(() => scrollY > 100)
      } else {
        await page.waitForFunction(() => window.__windowWheelListeners.size === 1)
        await page.locator('#cases').scrollIntoViewIfNeeded()
        await page.locator('.case__say a').first().click()
        await page.locator('.cpage__back a').click()
        assert.equal(await page.evaluate(() => window.__windowWheelListeners.size), 1, '导航不累积滚轮监听')
      }
      assert.deepEqual(errors, [], '没有未处理的异步异常')
      assert.equal(documentLoads, 1, '冷启动与案例切换过程中没有整页重载')
      console.log(`✓ ${failedImport ? '动态依赖失败后保留原生滚动' : 'StrictMode 和页面切换仅保留一个平滑滚动实例'}`)
    } finally { await context.close() }
  }
} finally {
  if (browser) await browser.close()
  if (server) await server.close()
  const resolvedCache = await realpath(cacheDir)
  assert.equal(dirname(resolvedCache), temp)
  await rm(resolvedCache, { recursive: true, force: true })
}
