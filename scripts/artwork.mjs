// Makes the icons and logo from brand/, and the social card from the running game: node scripts/artwork.mjs [URL]  (npm run artwork).
// See docs/artwork.md. The card needs `npm run dev` running (default http://localhost:5173/). Needs Playwright's headless Chromium or Chrome.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const URL_ = process.argv.slice(2).find(a => !a.startsWith('--')) ?? process.env.ARTWORK_URL ?? 'http://localhost:5173/'
const cache = join(homedir(), 'Library/Caches/ms-playwright')
const BIN = [process.env.CHROME_BIN, ...(existsSync(cache) ? readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).map(d => join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) : []), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!BIN) throw new Error('No Chrome found: set CHROME_BIN')
const profile = mkdtempSync(join(tmpdir(), 'artwork-')), portFile = join(profile, 'DevToolsActivePort')
const chrome = spawn(BIN, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))

try {
  for (let t = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); t++) {
    if (t > 100) throw new Error('Chrome did not start')
    await sleep(100)
  }
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data), call = pending.get(msg.id)
    if (!call) return
    pending.delete(msg.id); msg.error ? call.rej(new Error(msg.error.message)) : call.res(msg.result)
  }
  const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })) })
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const open = async (url, width, height, scale = 1, transparent = false) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
    await send('Emulation.setDefaultBackgroundColorOverride', transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {})
    await send('Page.navigate', { url })
    await sleep(500)
  }
  const shot = async (file, options = {}) => {
    writeFileSync(join(ROOT, file), Buffer.from((await send('Page.captureScreenshot', { format: 'png', ...options })).data, 'base64'))
    console.log(file)
  }
  const waitForGame = async () => {
    for (let t = 0; !(await run(`!!window.game && !!document.querySelector('.ready') && document.fonts.status === 'loaded'`)); t++) {
      if (t > 150) throw new Error(`The game did not load from ${URL_} (it must be the dev server)`)
      await sleep(100)
    }
  }
  await send('Page.enable')

  // The brand files, drawn on nothing. Icons are square and opaque: iOS and Android round the corners themselves.
  const UI = 'public/assets/ui'
  mkdirSync(join(ROOT, UI), { recursive: true }); mkdirSync(join(ROOT, 'public/assets/img'), { recursive: true })
  const draw = async (svg, file, width, height, options) => {
    const page = `<style>*{margin:0}svg{display:block;width:100vw;height:100vh}</style>${readFileSync(join(ROOT, 'brand', svg), 'utf8')}`
    await open('data:text/html;base64,' + Buffer.from(page).toString('base64'), width, height, 1, true)
    await shot(`${UI}/${file}`, options)
  }
  for (const [file, size] of [['favicon-32.png', 32], ['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) await draw('icon.svg', file, size, size)
  await draw('logo.svg', 'logo.webp', 1200, 588, { format: 'webp', quality: 88 })
  if (process.argv.includes('--brand')) process.exitCode = 0
  else {
    // The city from above with the whole logo over it, at a fixed place in a fixed city, so it comes out the same every time.
    await open(URL_ + '?seed=7', 1200, 630, 2)
    await waitForGame()
    await run(`(async () => {
      game.renderer.setAnimationLoop(null); game.stopped = true
      document.head.insertAdjacentHTML('beforeend', '<style>#app > :not(#view, #mark) { display: none !important } #mark { position: absolute; left: 50%; top: 50%; width: 930px; translate: -50% -50% } #mark::before { content: ""; position: absolute; inset: -4% -12%; background: radial-gradient(closest-side, rgb(4 4 20 / 0.94), rgb(4 4 20 / 0.72) 62%, transparent) } #mark img { position: relative; display: block; width: 100% }</style>')
      const mark = document.createElement('div'), logo = new Image(); mark.id = 'mark'; logo.src = 'assets/ui/logo.webp'; await logo.decode(); mark.append(logo); document.getElementById('app').append(mark)
      game.scenery(9500, 1250)
    })()`)
    await sleep(300)
    await shot('public/assets/img/og-image.jpg', { format: 'jpeg', quality: 86, clip: { x: 0, y: 0, width: 1200, height: 630, scale: 0.5 } })

    // The view as you play it, in a hard turn between the towers, for the game's page on games.trovster.com.
    await open(URL_ + '?seed=7&bot', 1200, 600, 2)
    await waitForGame()
    await run(`(async () => {
      game.renderer.setAnimationLoop(null); game.stopped = true
      document.head.insertAdjacentHTML('beforeend', '<style>#app > :not(#view) { display: none !important }</style>')
      for (let i = 0; i < 990; i++) game.tick(1 / 60)
    })()`)
    await sleep(300)
    await shot('brand/artwork.webp', { format: 'webp', quality: 84 })
  }
  ws.close()
} finally {
  chrome.kill('SIGKILL')
  rmSync(profile, { recursive: true, force: true, maxRetries: 4 })
}
