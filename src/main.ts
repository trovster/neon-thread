import './style.css'
import { Game } from './game/Game.ts'

// Full height on the iPhone home screen: see the trovster-games skill.
if ((navigator as Navigator & { standalone?: boolean }).standalone) {
  const root = document.documentElement
  root.classList.add('standalone')
  const fit = () => {
    const short = Math.min(screen.width, screen.height), long = Math.max(screen.width, screen.height), w = root.clientWidth
    root.style.setProperty('--app-h', w === short ? `${long}px` : w === long ? `${short}px` : '100%')
  }
  new ResizeObserver(fit).observe(root)
  addEventListener('load', fit)
}

// ?seed=7 picks the city, ?from=5 starts that many kilometres along, ?bot flies by itself, ?stats shows the numbers and ?touch=1 uses the
// settings for phones.
const params = new URLSearchParams(location.search), app = document.getElementById('app')!
const number = (key: string) => { const v = params.get(key); return v && Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : undefined }
try {
  const game = new Game(app, { seed: number('seed'), from: number('from'), bot: params.has('bot'), stats: params.has('stats'), touch: params.has('touch') })
  if (import.meta.env.DEV) Object.assign(window, { game })
  if (import.meta.hot) import.meta.hot.dispose(() => game.dispose())
} catch (error) {
  app.dataset.state = 'failed'
  document.getElementById('splash')!.innerHTML = '<p>Neon Thread needs WebGL. Turn on graphics acceleration in your browser, then reload.</p>'
  console.error(error)
}

// Offline: sw.js (emitted by the build) stores the whole game. Needs https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
