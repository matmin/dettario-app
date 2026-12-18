// La pagina di Dettario: l'ultima versione da GitHub, il telefono che si manda il link, e le scene.
// Va in rete una richiesta sola, all'API pubblica di GitHub. Niente cookie, niente tracciamento.
// Le scene hanno una regia sola: partono quando entrano nello schermo, si fermano quando escono o con «Ferma l'animazione»,
// e con «riduci movimento» restano ferme sul risultato.
'use strict'

const REPO = 'matmin/dettario-app'
const LATEST = `https://github.com/${REPO}/releases/latest`
const $ = (s) => document.querySelector(s)
const $$ = (s) => document.querySelectorAll(s)
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
const el = (tag, cls, text) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (text != null) node.textContent = text
  return node
}
const svgNS = 'http://www.w3.org/2000/svg'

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
  let exeUrl = null
  let failed = false
  const asked = fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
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
      exeUrl = exe.browser_download_url
      for (const a of [$('#download'), ...$$('[data-dl]')]) a.href = exeUrl
      for (const n of $$('[data-file]')) n.textContent = exe.name
      for (const n of $$('[data-size]')) n.textContent = `${mb(exe.size)}, `
      for (const n of $$('[data-ver]')) n.textContent = version
      $('#meta').textContent = `Versione ${version}, ${mb(exe.size)}. Per Windows 10 e 11.`
    })
    .catch(() => {
      // Senza l'API il bottone porta alla pagina dell'ultima versione: il primo passo dice che cosa cliccare lì.
      failed = true
      for (const a of [$('#download'), ...$$('[data-dl]')]) a.href = LATEST
      for (const n of $$('.fallback')) n.hidden = false
    })

  // Dopo il clic il download parte e la pagina porta i tre passi sotto gli occhi.
  // Se il file non si trova, la spiegazione è nostra, in italiano, e non la pagina tecnica di GitHub.
  const toSteps = (ok) => {
    $('#arrived').hidden = !ok
    $('#nofile').hidden = ok
    const target = $('#installa')
    for (const n of target.querySelectorAll('[data-r]')) n.classList.add('in')
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }
  for (const a of [$('#download'), ...$$('[data-dl]')]) {
    a.addEventListener('click', async (e) => {
      e.preventDefault()
      await asked
      if (exeUrl && !failed) {
        toSteps(true)
        location.href = exeUrl
      } else toSteps(false)
    })
  }
}

/* ---------- Le entrate: ogni cosa compare una volta, quando arriva in vista ---------- */
{
  const items = [...$$('[data-r]')]
  for (const n of items) n.style.setProperty('--d', n.dataset.r || '0')
  if (reduce || !('IntersectionObserver' in window)) {
    for (const n of items) n.classList.add('in')
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          e.target.classList.add('in')
          io.unobserve(e.target)
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
    )
    for (const n of items) io.observe(n)
  }
  for (const n of $$('[data-k]')) n.style.setProperty('--k', n.dataset.k)
  const says = $('.says-h span:last-child')
  if (says && !says.querySelector('.mk')) says.innerHTML = 'Esce <span class="mk">scritto bene</span>.'
}

/* ---------- La regia: una pausa per tutte le scene ---------- */
const CANCEL = Symbol('cancel')
let held = false
/** Aspetta `ms` di tempo di scena: il tempo si ferma se la scena è fuori dallo schermo, la scheda è nascosta o c'è la pausa. */
const sleep = (ms, scene, dead) =>
  new Promise((done, fail) => {
    let left = ms
    const tick = () => {
      if (dead && dead()) return fail(CANCEL)
      if (!(held || scene.off || document.hidden)) left -= 40
      if (left <= 0) done()
      else setTimeout(tick, 40)
    }
    setTimeout(tick, 40)
  })
/** Una scena è «in vista» quando se ne vede almeno un quarto. */
const watch = (target, scene, onFirst) => {
  scene.off = true
  new IntersectionObserver(
    ([e]) => {
      scene.off = !e.isIntersecting
      if (e.isIntersecting && onFirst) {
        const first = onFirst
        onFirst = null
        first()
      }
    },
    { threshold: 0.25 },
  ).observe(target)
}

/* ---------- Apertura: la capsula che detta ---------- */
// `p`: ciò che è stato tolto (x), tenuto (k) o scritto al suo posto (m), come le correzioni di bozza dell'app.
const EXAMPLES = [
  {
    app: 'mail',
    title: 'Nuova mail',
    subject: 'Re: Preventivo per il laboratorio',
    note: 'Rispondi a una mail. Parli come ti viene: esce con il saluto, i capoversi e la chiusa.',
    said: 'buongiorno ehm ti mando il preventivo entro venerdì fammi sapere se va bene a presto',
    text: 'Buongiorno,\n\nti mando il preventivo entro venerdì. Fammi sapere se va bene.\n\nA presto',
    p: [['k', 'buongiorno'], ['x', 'ehm'], ['k', 'ti mando il preventivo entro venerdì fammi sapere se va bene a presto']],
  },
  {
    app: 'msg',
    title: 'Messaggi',
    bubble: 'Hai visto il preventivo?',
    note: 'Scrivi un messaggio lungo. Le correzioni a voce le fa lui, e in chat non mette il punto finale.',
    said: 'ehm senti ho guardato il preventivo e mi sembra tutto a posto tranne la voce trasporti che mi pare alta anzi no mi pare doppia puoi controllare ne riparliamo domani mattina',
    text: 'Senti, ho guardato il preventivo e mi sembra tutto a posto, tranne la voce trasporti, che mi pare doppia. Puoi controllare? Ne riparliamo domani mattina',
    p: [['x', 'ehm'], ['k', 'senti ho guardato il preventivo e mi sembra tutto a posto tranne la voce trasporti che mi pare'], ['x', 'alta anzi no mi pare'], ['k', 'doppia puoi controllare ne riparliamo domani mattina']],
  },
  {
    app: 'ai',
    title: 'Assistente',
    bubble: 'Di che cosa hai bisogno?',
    note: 'Detta un prompt. Pensa ad alta voce, anche due minuti: esce in ordine, senza gli «ehm».',
    said: 'allora devo preparare una presentazione di dieci slide per il cliente ehm parti dal problema poi le opzioni e chiudi con i prossimi passi tono sobrio',
    text: 'Prepara una presentazione di 10 slide per il cliente: parti dal problema, poi le opzioni, chiudi con i prossimi passi. Tono sobrio.',
    p: [['x', 'allora devo preparare'], ['m', 'Prepara'], ['k', 'una presentazione di'], ['x', 'dieci'], ['m', '10'], ['k', 'slide per il cliente'], ['x', 'ehm'], ['k', 'parti dal problema poi le opzioni e chiudi con i prossimi passi tono sobrio']],
  },
]

// Il tasto di dettatura: l'unico punto da cambiare quando cambia il tasto (Ctrl + Win dalla versione col tasto nuovo).
const TASTO = {
  keys: ['Ctrl', 'Win'],
  nome: 'Ctrl + Win',
  senza: '',
  faq: 'Tieni premuti insieme Ctrl e Win mentre parli, e lasciali quando hai finito. Il tasto si cambia in «Impostazioni»; se avevi già Dettario prima della 0.4.5, resta quello di prima.',
}
$('#caption').textContent = `Tieni premuto ${TASTO.nome}, parla, rilascia.`
$('#alt').textContent = TASTO.senza
$('#alt').hidden = !TASTO.senza
$('#faq-key').textContent = TASTO.faq

const heroScene = {}
const win = $('.win')
const out = $('#out')
const float = $('#float')
const capsule = $('#capsule')
const words = $('#words')
const rim = $('#rim')
const key = $('#key')
key.replaceChildren(...TASTO.keys.map((k) => el('span', 'key', k)))
const press = (down) => {
  for (const k of key.children) k.toggleAttribute('data-down', down)
}
const desk = $('#desk')
const proof = $('#proof')
const proofText = $('#proof-t')
const chips = [...$$('button.h-chip')]
const caseNote = $('#case')
const count = (text) => text.split(/\s+/).filter(Boolean).length
const parole = (n) => (n === 1 ? 'una parola' : `${n} parole`)

function stage(ex) {
  win.dataset.app = ex.app
  $('#win-title').textContent = ex.title
  if (ex.subject) $('#subject').textContent = ex.subject
  if (ex.bubble) $('#bubble').textContent = ex.bubble
  caseNote.textContent = ex.note
  let i = 0
  const parts = []
  ex.p.forEach(([kind, text], n) => {
    if (n) parts.push(document.createTextNode(' '))
    const s = el('span', kind === 'k' ? '' : kind, text)
    if (kind === 'x') s.style.setProperty('--i', String(i++))
    parts.push(s)
  })
  proofText.replaceChildren(...parts)
}
function mark(i) {
  chips.forEach((c, n) => c.setAttribute('aria-pressed', String(n === i)))
}

/** Il bordo: da 0 (vuoto) a 1 (il giro intero), come nell'app. */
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
    frame = requestAnimationFrame(draw)
    if (held || heroScene.off || document.hidden) {
      last = now
      return
    }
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

let current = 0
let heroRun = 0

async function play(ex, w) {
  stage(ex)
  mark(current)
  out.classList.remove('fading')
  out.textContent = ''
  words.firstElementChild.textContent = ''
  words.classList.remove('long')
  delete proof.dataset.on
  rim.removeAttribute('data-full')
  rim.removeAttribute('data-gone')
  fill(0)
  await w(700)

  // Tasto giù: il margine si fa rosso, la capsula compare e ascolta.
  press(true)
  desk.dataset.live = ''
  capsule.dataset.state = 'listening'
  float.dataset.on = ''
  wave.start()
  await w(450)
  const said = ex.said.split(' ')
  const line = words.firstElementChild
  for (let i = 0; i < said.length; i++) {
    wave.speak(true)
    const n = el('i', '', said[i])
    line.append(n)
    while (line.children.length > 9) line.firstElementChild.remove()
    words.classList.toggle('long', line.textContent.length + line.children.length > 24)
    await w(200 + Math.random() * 140 + (said[i].length > 6 ? 60 : 0))
  }
  wave.speak(false)
  await w(380)

  // Tasto su: «Scrivo», il bordo si riempie, il testo arriva al cursore.
  press(false)
  delete desk.dataset.live
  capsule.dataset.state = 'writing'
  wave.stop()
  fill(0.08)
  await w(140)
  fill(0.2)
  await w(320)
  const parts = ex.text.split(/(\s+)/)
  for (let i = 0; i < parts.length; i++) {
    out.append(el('span', '', parts[i]))
    fill(0.2 + 0.75 * ((i + 1) / parts.length))
    if (parts[i].trim()) await w(48)
  }
  await w(160)
  fill(1)
  rim.dataset.full = ''
  capsule.dataset.state = 'done'
  $('#count').textContent = parole(count(ex.text))
  proof.dataset.on = ''
  await w(800)
  rim.dataset.gone = ''
  await w(3600)

  delete float.dataset.on
  await w(2400)
  out.classList.add('fading')
  delete proof.dataset.on
  await w(450)
}

function showStill(i) {
  const ex = EXAMPLES[i]
  current = i
  stage(ex)
  mark(i)
  out.textContent = ex.text
  $('#count').textContent = parole(count(ex.text))
  rim.dataset.gone = ''
  proof.dataset.on = ''
}

async function loop() {
  const id = ++heroRun
  const w = (ms) => sleep(ms, heroScene, () => id !== heroRun)
  try {
    for (;;) {
      await play(EXAMPLES[current], w)
      current = (current + 1) % EXAMPLES.length
    }
  } catch (e) {
    if (e !== CANCEL) throw e
  }
}

if (reduce) {
  // Con «riduci movimento» la scena resta ferma sul risultato: il testo scritto e la capsula su «Fatto».
  showStill(0)
  $('#pause').hidden = true
  for (const c of chips) c.addEventListener('click', () => showStill(Number(c.dataset.ex)))
} else {
  stage(EXAMPLES[0])
  delete float.dataset.on
  watch($('#demo'), heroScene, () => loop())
  for (const c of chips) {
    c.addEventListener('click', () => {
      current = Number(c.dataset.ex)
      mark(current)
      loop()
    })
  }
}

/* «Ferma l'animazione» vale per tutte le scene della pagina. */
{
  const button = $('#pause')
  button.addEventListener('click', () => {
    held = !held
    button.textContent = held ? 'Fai ripartire' : 'Ferma l’animazione'
  })
}

/* ---------- Le call: il foglio di appunti e le note ---------- */
{
  const nb = $('#nb')
  const body = $('#pad-body')
  const time = $('#pad-time')
  const tabs = [...nb.querySelectorAll('.nb-tab')]
  const panes = [...nb.querySelectorAll('.nb-pane')]
  const acts = [...nb.querySelectorAll('[data-tick]')]
  const bar = nb.querySelector('.talk .bar i')
  const scene = {}
  let run = 0
  const LINES = [
    { m: '0:48', t: '# Decisioni', h: true },
    { m: '3:05', t: 'cena di fine anno sabato 20, ore 20:30' },
    { m: '6:40', t: 'ognuno porta un dolce' },
    { m: '9:12', t: '# Da fare', h: true },
    { m: '9:40', t: 'sala da prenotare entro venerdì?' },
  ]

  const row = (l) => {
    const r = el('div', l.h ? 'pl h' : 'pl')
    const m = el('span', 'm now', l.m)
    const t = el('span', 'tx', '')
    r.append(m, t)
    return { r, m, t }
  }
  const lines = () => {
    body.replaceChildren()
    for (const l of LINES) {
      const x = row(l)
      x.t.textContent = l.t
      x.m.className = 'm'
      body.append(x.r)
    }
    time.textContent = LINES.at(-1).m
  }

  async function type() {
    const id = ++run
    const w = (ms) => sleep(ms, scene, () => id !== run)
    try {
      body.replaceChildren()
      time.textContent = LINES[0].m
      await w(700)
      let prev
      for (const l of LINES) {
        const x = row(l)
        const caret = el('span', 'caret')
        body.append(x.r)
        prev?.m.classList.remove('now')
        prev = x
        time.textContent = l.m
        x.t.append(caret)
        for (const ch of l.t) {
          caret.before(ch)
          await w(ch === ' ' ? 30 : 34)
        }
        await w(l.h ? 420 : 650)
        caret.remove()
      }
      const last = prev.t
      last.append(el('span', 'caret'))
      await w(2800)
      show('after')
    } catch (e) {
      if (e !== CANCEL) throw e
    }
  }

  function show(phase) {
    for (const t of tabs) t.setAttribute('aria-pressed', String(t.dataset.phase === phase))
    for (const p of panes) {
      const on = p.dataset.pane === phase
      p.toggleAttribute('data-on', on)
      p.toggleAttribute('inert', !on)
    }
    if (phase === 'live') {
      for (const a of acts) a.removeAttribute('data-done')
      bar.style.setProperty('--fill', '0')
      if (reduce) lines()
      else type()
      return
    }
    run++
    for (const a of acts) a.removeAttribute('data-done')
    bar.style.setProperty('--fill', '0')
    const ticks = () => {
      acts.forEach((a, i) => setTimeout(() => a.toggleAttribute('data-done', true), reduce ? 0 : 1500 + i * 450))
      setTimeout(() => bar.style.setProperty('--fill', '1'), reduce ? 0 : 900)
    }
    ticks()
  }

  for (const t of tabs) t.addEventListener('click', () => show(t.dataset.phase))
  panes[1].setAttribute('inert', '')
  if (reduce) lines()
  else watch(nb, scene, () => show('live'))
}

/* ---------- Libreria: progetti e cartelle ---------- */
{
  const FOLDERS = [
    { key: 'sito', name: 'Sito', subs: [['sito/kickoff', 'Kickoff'], ['sito/contenuti', 'Contenuti'], ['sito/preventivo', 'Preventivo']] },
    { key: 'casa', name: 'Casa', subs: [] },
    { key: 'corso', name: 'Corso', subs: [] },
  ]
  const NAME = { 'sito/kickoff': 'Sito › Kickoff', 'sito/contenuti': 'Sito › Contenuti', 'sito/preventivo': 'Sito › Preventivo', casa: 'Casa', corso: 'Corso' }
  const FRESH = [
    { id: 3, when: 'Oggi 14:10', t: 'Foto per la home', s: 'Note pronte, 2 azioni', min: 24, f: null, to: 'sito/kickoff' },
    { id: 1, when: 'Oggi 11:00', t: 'Kickoff del sito', s: 'Note pronte, 3 azioni', min: 48, f: 'sito/kickoff' },
    { id: 4, when: 'Ieri 09:15', t: 'Allineamento settimanale', s: 'Note pronte, 4 azioni', min: 32, f: null, to: 'sito/contenuti' },
    { id: 5, when: '14 dic 18:40', t: 'Riunione di condominio', s: 'Note pronte, 1 azione', min: 72, f: null, to: 'casa' },
    { id: 2, when: '9 dic 15:30', t: 'Pagine prodotto, prima bozza', s: 'Note pronte, 2 azioni', min: 41, f: 'sito/contenuti' },
    { id: 6, when: '5 dic 10:00', t: 'Sopralluogo, cucina nuova', s: 'Note pronte', min: 27, f: 'casa' },
    { id: 7, when: '3 dic 17:00', t: 'Lezione 3: macroeconomia', s: 'Note pronte, 5 azioni', min: 65, f: 'corso' },
    { id: 8, when: '2 dic 12:20', t: 'Preventivo, secondo giro', s: 'Note pronte, 2 azioni', min: 36, f: 'sito/preventivo' },
  ]
  let data = FRESH.map((m) => ({ ...m }))
  let view = 'all'
  let bump = ''
  const side = $('#lib-side')
  const list = $('#lib-list')
  const inView = (m, v) => v === 'all' || (v === 'inbox' ? !m.f : m.f && (m.f === v || m.f.startsWith(`${v}/`)))
  const total = (v) => data.filter((m) => inView(m, v))
  const dur = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`)
  const regs = (n) => (n === 1 ? 'una registrazione' : `${n} registrazioni`)

  const icon = (id) => {
    const s = document.createElementNS(svgNS, 'svg')
    s.setAttribute('class', 'ico')
    s.setAttribute('aria-hidden', 'true')
    const u = document.createElementNS(svgNS, 'use')
    u.setAttribute('href', `#${id}`)
    s.append(u)
    return s
  }
  const wave = (seed) => {
    const s = document.createElementNS(svgNS, 'svg')
    s.setAttribute('class', 'wave')
    s.setAttribute('viewBox', '0 0 74 22')
    s.setAttribute('aria-hidden', 'true')
    let x = seed * 9301 + 49297
    const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280)
    for (let i = 0; i < 16; i++) {
      for (const [cls, mid] of [['me', 6], ['', 16]]) {
        const h = 1.5 + rnd() * 7 * (cls ? 1 : 0.9)
        const r = document.createElementNS(svgNS, 'rect')
        r.setAttribute('class', cls)
        r.setAttribute('x', String(i * 4.6 + 1))
        r.setAttribute('y', String(mid - h / 2))
        r.setAttribute('width', '2.4')
        r.setAttribute('height', String(h))
        r.setAttribute('rx', '1.2')
        s.append(r)
      }
    }
    return s
  }

  function item(key, label, n, opts = {}) {
    const b = el('button', `lib-item${opts.sub ? ' sub' : ''}`)
    b.type = 'button'
    b.dataset.key = key
    if (view === key) b.setAttribute('aria-current', 'true')
    if (opts.icon) b.append(icon(opts.icon))
    b.append(el('span', '', label))
    const c = el('span', `n${bump === key ? ' bump' : ''}`, String(n))
    b.append(c)
    b.addEventListener('click', () => go(key))
    return b
  }

  function renderSide() {
    side.replaceChildren()
    const brand = el('div', 'brand')
    const mk = document.createElementNS(svgNS, 'svg')
    mk.setAttribute('viewBox', '0 0 96 96')
    mk.setAttribute('aria-hidden', 'true')
    const u = document.createElementNS(svgNS, 'use')
    u.setAttribute('href', '#mark')
    mk.append(u)
    brand.append(mk, el('span', '', 'Libreria'))
    side.append(brand, item('all', 'Tutte', data.length, { icon: 'i-note' }), item('inbox', 'Da archiviare', total('inbox').length, { icon: 'i-inbox' }))
    side.append(el('hr'), el('p', 'grp', 'Progetti'))
    for (const f of FOLDERS) {
      side.append(item(f.key, f.name, total(f.key).length, { icon: 'i-folder' }))
      for (const [k, n] of f.subs) side.append(item(k, n, total(k).length, { sub: true }))
    }
  }

  function renderMain(animate) {
    const rows = total(view)
    const ttl = view === 'all' ? 'Tutte' : view === 'inbox' ? 'Da archiviare' : (NAME[view] || FOLDERS.find((f) => f.key === view).name).replace(' › ', ' / ')
    $('#lib-when').textContent = view === 'inbox' ? 'Libreria' : view === 'all' ? 'Libreria' : 'Progetto'
    $('#lib-h').textContent = ttl
    $('#lib-p').textContent =
      view === 'inbox' ? 'Le registrazioni ancora fuori posto, con la cartella che Dettario propone.' : `${regs(rows.length)}, ${dur(rows.reduce((a, m) => a + m.min, 0))}.`
    list.replaceChildren()
    if (!rows.length) {
      const e = el('div', 'lib-empty', 'Tutto in ordine: niente da archiviare. ')
      const again = el('button', 'move', 'Rifai l’esempio')
      again.type = 'button'
      again.addEventListener('click', () => {
        data = FRESH.map((m) => ({ ...m }))
        bump = 'inbox'
        refresh(true)
      })
      e.append(again)
      list.append(e)
      return
    }
    for (const m of rows) {
      const r = el('div', `lib-row${animate ? ' new' : ''}`)
      r.dataset.id = String(m.id)
      const when = el('span', 'm', m.when)
      when.append(document.createElement('br'), document.createTextNode(dur(m.min)))
      r.append(when)
      const mid = el('div')
      mid.append(el('h4', '', m.t), el('p', '', m.s))
      r.append(mid)
      if (!m.f) {
        const b = el('button', 'move')
        b.type = 'button'
        b.append(icon('i-folder'), document.createTextNode(`Sposta in ${NAME[m.to]}`))
        b.addEventListener('click', () => move(m, r))
        r.append(b)
      } else {
        r.append(wave(m.id))
      }
      list.append(r)
    }
  }

  function refresh(animate) {
    const focused = document.activeElement?.closest?.('.lib-item')?.dataset.key
    renderSide()
    renderMain(animate)
    if (focused) side.querySelector(`[data-key="${focused}"]`)?.focus({ preventScroll: true })
    bump = ''
  }
  function go(key) {
    view = key
    refresh(true)
  }
  function move(m, row) {
    row.classList.add('gone')
    for (const b of row.querySelectorAll('button')) b.disabled = true
    setTimeout(
      () => {
        m.f = m.to
        bump = m.to.split('/')[0]
        refresh(false)
        list.querySelector('.move')?.focus({ preventScroll: true })
      },
      reduce ? 0 : 520,
    )
  }
  refresh(false)
}
