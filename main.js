// La pagina di download: l'ultima versione da GitHub, il telefono che si manda il link, e la capsula che detta da sola.
// Va in rete una richiesta sola, all'API pubblica di GitHub. Niente cookie, niente tracciamento.
'use strict'

const REPO = 'matmin/dettario-app'
const LATEST = `https://github.com/${REPO}/releases/latest`
const $ = (s) => document.querySelector(s)
const $$ = (s) => document.querySelectorAll(s)

/* ---------- Telefono, Mac o Windows ---------- */
{
  const ua = navigator.userAgent
  const touchMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1
  const phone = /Android|iPhone|iPad|iPod|Mobile/.test(ua) || touchMac
  document.documentElement.dataset.device = phone ? 'phone' : /Mac OS X|Macintosh/.test(ua) ? 'mac' : 'pc'

  const url = location.href.split('#')[0]
  $('#mail').href = `mailto:?subject=${encodeURIComponent('Dettario, da aprire sul computer')}&body=${encodeURIComponent(url)}`
  $('#share').addEventListener('click', async () => {
    const said = $('#shared')
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Dettario', text: 'Da aprire sul computer:', url })
        return
      } catch (e) {
        if (e.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      said.textContent = 'Link copiato: incollalo in un messaggio a te stesso.'
    } catch {
      said.textContent = url
    }
  })
}

/* ---------- L'ultima versione ---------- */
{
  const mb = (bytes) => `${Math.round(bytes / 1e6).toLocaleString('it-IT')} MB`
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(8000),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((release) => {
      const exe = release.assets.find((a) => /^Dettario-Setup-.+\.exe$/i.test(a.name))
      if (!exe || !exe.browser_download_url.startsWith(`https://github.com/${REPO}/`)) throw new Error('nessun installer')
      const version = release.tag_name.replace(/^v/, '')
      for (const a of [$('#download'), ...$$('[data-dl]')]) a.href = exe.browser_download_url
      for (const el of $$('[data-file]')) el.textContent = exe.name
      for (const el of $$('[data-size]')) el.textContent = `${mb(exe.size)}, `
      for (const el of $$('[data-ver]')) el.textContent = version
      $('#meta').textContent = `Versione ${version}, ${mb(exe.size)}. Per Windows 10 e 11.`
    })
    .catch(() => {
      // Senza l'API il bottone porta alla pagina dell'ultima versione: il primo passo dice che cosa cliccare lì.
      for (const a of [$('#download'), ...$$('[data-dl]')]) a.href = LATEST
      for (const el of $$('.fallback')) el.hidden = false
    })
}

/* ---------- La capsula che detta ---------- */
const EXAMPLES = [
  {
    app: 'msg',
    title: 'Messaggi',
    said: 'ehm arrivo tra dieci minuti anzi no tra un quarto d’ora intanto ordina pure per tutti e due',
    text: 'Arrivo tra un quarto d’ora, intanto ordina pure per tutti e due',
  },
  {
    app: 'mail',
    title: 'Nuova mail',
    said: 'allora ciao a tutti la riunione di giovedì è spostata a venerdì alle dieci ehm porto io le slide a presto',
    text: 'Ciao a tutti,\n\nla riunione di giovedì è spostata a venerdì alle 10. Porto io le slide.\n\nA presto',
  },
]

const still = matchMedia('(prefers-reduced-motion: reduce)').matches
const win = $('.win')
const out = $('#out')
const float = $('#float')
const capsule = $('#capsule')
const words = $('#words')
const rim = $('#rim')
const key = $('#key')
const count = (text) => text.split(/\s+/).filter(Boolean).length
const parole = (n) => (n === 1 ? 'una parola' : `${n} parole`)

function stage(ex) {
  win.dataset.app = ex.app
  $('#win-title').textContent = ex.title
}

/** Il bordo: da 0 (vuoto) a 1 (il giro intero), come nell’app. */
function fill(v) {
  const [bar, tip] = rim.children
  bar.style.strokeDashoffset = String(1 - v)
  tip.style.strokeDashoffset = String(-(v - 0.03))
}

/** L'onda della capsula, con una voce finta: sale in fretta, scende piano, una barra ogni 55 ms. */
const wave = (() => {
  const canvas = $('#wave')
  const W = 84
  const H = 20
  const ctx = canvas.getContext('2d')
  const dpr = devicePixelRatio || 1
  canvas.width = W * dpr
  canvas.height = H * dpr
  ctx.scale(dpr, dpr)
  const bars = new Array(Math.ceil(W / 4) + 2).fill(0)
  let speaking = false
  let target = 0
  let level = 0
  let phase = 0
  let last = performance.now()
  let next = 0
  let frame = 0
  const draw = (now) => {
    const dt = Math.min(50, now - last)
    last = now
    if (now > next) {
      target = speaking ? 0.3 + Math.random() * 0.6 : 0
      next = now + 70 + Math.random() * 90
    }
    level += (target - level) * Math.min(1, dt / (target > level ? 35 : 140))
    phase += dt / 55
    while (phase >= 1) {
      phase -= 1
      bars.shift()
      bars.push(level)
    }
    bars[bars.length - 1] = level
    float.style.setProperty('--level', level.toFixed(3))
    ctx.clearRect(0, 0, W, H)
    bars.forEach((v, i) => {
      const x = W - 2 + 4 - (bars.length - 1 - i + phase) * 4
      const h = Math.max(3, v ** 0.85 * H)
      const hot = Math.min(1, Math.max(0, (v - 0.45) / 0.5))
      ctx.fillStyle = `rgb(255 ${Math.round(232 + 20 * hot)} ${Math.round(79 + 150 * hot)})`
      ctx.globalAlpha = Math.min(1, Math.max(0, (x + 2) / 24))
      ctx.beginPath()
      ctx.roundRect(x, (H - h) / 2, 2, h, 1)
      ctx.fill()
    })
    frame = requestAnimationFrame(draw)
  }
  return {
    speak: (on) => (speaking = on),
    start: () => {
      cancelAnimationFrame(frame)
      last = performance.now()
      frame = requestAnimationFrame(draw)
    },
    stop: () => {
      cancelAnimationFrame(frame)
      float.style.setProperty('--level', '0')
    },
  }
})()

/** Ferma: con «Ferma l’animazione», con la scheda nascosta o con la scena fuori dallo schermo. */
let held = false
let offscreen = false
const paused = () => held || offscreen || document.hidden
const wait = (ms) =>
  new Promise((done) => {
    let left = ms
    const tick = () => {
      if (!paused()) left -= 40
      if (left <= 0) done()
      else setTimeout(tick, 40)
    }
    setTimeout(tick, 40)
  })

async function play(ex) {
  stage(ex)
  out.classList.remove('fading')
  out.textContent = ''
  words.firstElementChild.textContent = ''
  words.classList.remove('long')
  rim.removeAttribute('data-full')
  rim.removeAttribute('data-gone')
  fill(0)
  await wait(700)

  // Tasto giù: la capsula compare e ascolta.
  key.dataset.down = ''
  capsule.dataset.state = 'listening'
  float.dataset.on = ''
  wave.start()
  await wait(450)
  const said = ex.said.split(' ')
  const line = words.firstElementChild
  for (let i = 0; i < said.length; i++) {
    wave.speak(true)
    const w = document.createElement('i')
    w.textContent = `${said[i]} `
    line.append(w)
    while (line.children.length > 9) line.firstElementChild.remove()
    words.classList.toggle('long', line.textContent.length > 24)
    await wait(200 + Math.random() * 140 + (said[i].length > 6 ? 60 : 0))
  }
  wave.speak(false)
  await wait(380)

  // Tasto su: «Scrivo», il bordo si riempie, il testo arriva al cursore.
  delete key.dataset.down
  capsule.dataset.state = 'writing'
  wave.stop()
  fill(0.08)
  await wait(140)
  fill(0.2)
  await wait(320)
  const parts = ex.text.split(/(\s+)/)
  const total = parts.length
  for (let i = 0; i < total; i++) {
    const span = document.createElement('span')
    span.textContent = parts[i]
    out.append(span)
    fill(0.2 + 0.75 * ((i + 1) / total))
    if (parts[i].trim()) await wait(48)
  }
  await wait(160)
  fill(1)
  rim.dataset.full = ''
  capsule.dataset.state = 'done'
  $('#count').textContent = parole(count(ex.text))
  await wait(800)
  rim.dataset.gone = ''
  await wait(2400)

  delete float.dataset.on
  await wait(2600)
  out.classList.add('fading')
  await wait(450)
}

if (still) {
  // Con «riduci movimento» la scena resta ferma sul risultato: il messaggio scritto e la capsula su «Fatto».
  const ex = EXAMPLES[0]
  stage(ex)
  out.textContent = ex.text
  $('#count').textContent = parole(count(ex.text))
  rim.dataset.gone = ''
  $('#pause').hidden = true
  $('#caption').textContent = 'Tieni premuto Ctrl destro, parla, rilascia.'
} else {
  const button = $('#pause')
  button.addEventListener('click', () => {
    held = !held
    button.textContent = held ? 'Fai ripartire' : 'Ferma l’animazione'
  })
  new IntersectionObserver(([e]) => (offscreen = !e.isIntersecting)).observe($('#demo'))
  delete float.dataset.on
  ;(async () => {
    for (;;) for (const ex of EXAMPLES) await play(ex)
  })()
}
