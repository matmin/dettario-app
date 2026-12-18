// La pagina di chi invita (decisioni 185 e 193): «Persone» dell'app, dal browser e dal telefono.
// Testi e gesti sono quelli di «Persone» nell'app 0.4.5 e di design/regole/inviti.md; le strade quelle di server/README.md.
// Va in rete solo verso il progetto Supabase di Dettario. La chiave publishable è pubblica: nessun altro segreto qui.
// La sessione resta in questa scheda (sessionStorage) e se ne va quando la si chiude.

const PROJECT = 'https://iplkbcvuwdnmvgcoozra.supabase.co'
const KEY = 'sb_publishable_FX9deAdNWR19wd3oPNZpEg_rKOKJkX8'
const API = `${PROJECT}/functions/v1/dettario`
const STORE = 'dettario-persone'
const NO_ANSWER = 'Il server non ha risposto: riprova tra poco.'

const $ = (s, r = document) => r.querySelector(s)
const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}
const button = (cls, text, type = 'button') => {
  const b = el('button', cls, text)
  b.type = type
  return b
}
const cents = (v) => Math.round(v * 100) / 100
const usd = (v) => `${cents(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`
const capSaid = (v) => `${Number.isInteger(v) ? v : v.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`
const PRICE = { free: 'gratis', cost: 'al costo', double: 'al doppio del costo' }
const okMail = (s) => /^\S+@\S+\.\S+$/.test(s)
const readCap = (s) => {
  const t = s.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Number(t)
}
const clock = (d) => d.toLocaleTimeString('it-IT', { hour: 'numeric', minute: '2-digit' })
const sameDay = (a, b) => a.toDateString() === b.toDateString()
const yesterday = () => new Date(Date.now() - 864e5)
const dayMonth = (d) => d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })
const nameOf = (p) => p.name || p.email
const many = (n, one, more) => (n === 1 ? one : `${n.toLocaleString('it-IT')} ${more}`)

/* ---------- Sessione e richieste ---------- */
let session = null
try {
  session = JSON.parse(sessionStorage.getItem(STORE) || 'null')
} catch {
  session = null
}
const keep = (s) => {
  session = s
  if (s) sessionStorage.setItem(STORE, JSON.stringify(s))
  else sessionStorage.removeItem(STORE)
}

/** Un errore con il codice del server o di Supabase Auth: si riconosce dal codice, mai dalla frase. */
class Refusal extends Error {
  constructor(status, code, message) {
    super(message || NO_ANSWER)
    this.status = status
    this.code = code
  }
}

async function call(url, opts = {}) {
  let res
  try {
    res = await fetch(url, { ...opts, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) })
  } catch {
    throw new Refusal(0, 'network', NO_ANSWER)
  }
  const text = await res.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  if (!res.ok) {
    // Il server di Dettario: { error: { code, message } }. Supabase Auth: { error_code, msg }.
    const code = body?.error?.code || body?.error_code || body?.code || 'unknown'
    throw new Refusal(res.status, String(code), body?.error?.message || '')
  }
  return body
}

const auth = (path, body, token) =>
  call(`${PROJECT}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })

function remember(t) {
  keep({ access: t.access_token, refresh: t.refresh_token, until: Date.now() + (t.expires_in || 3600) * 1000, email: t.user?.email || session?.email || '' })
}

async function refresh() {
  if (!session?.refresh) throw new Refusal(401, 'unauthorized')
  try {
    remember(await auth('token?grant_type=refresh_token', { refresh_token: session.refresh }))
  } catch (e) {
    // Solo un no esplicito di Supabase Auth fa uscire; una rete che non risponde no.
    if (e.status >= 400 && e.status < 500) {
      keep(null)
      throw new Refusal(401, 'unauthorized')
    }
    throw e
  }
}

/** Una strada del server, con il gettone; un 401 rinnova una volta e riprova. */
async function api(method, path, body) {
  if (!session) throw new Refusal(401, 'unauthorized')
  if (Date.now() > session.until - 60_000) await refresh()
  const go = () =>
    call(`${API}${path}`, {
      method,
      headers: { apikey: KEY, authorization: `Bearer ${session.access}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  try {
    return await go()
  } catch (e) {
    if (e.status !== 401) throw e
    await refresh()
    return go()
  }
}

/* ---------- Stato della pagina ---------- */
let people = []
let requests = []
let erased = { people: 0, costUsd: 0, calls: 0 }
let total = { costUsd: 0, chargeUsd: 0 }
let month = ''
let open = null // la persona con «Modifica» aperto
let said = { req: [], ppl: [] } // ciò che è appena successo, finché si resta sulla pagina
let fresh = new Set() // le persone aggiunte o ammesse adesso
const thisMonth = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Un rifiuto che riguarda l'accesso alla pagina, non il gesto: si esce o si dice in cima. */
function gateFor(e) {
  if (e.code === 'unauthorized') return show(false, 'L’accesso è scaduto: rientra con la tua mail.')
  if (e.code === 'admin_only') return show(false, 'Da qui entra solo chi gestisce gli accessi a Dettario.')
  if (e.code === 'revoked' || e.code === 'erased' || e.code === 'no_person') return show(false, e.message)
  return false
}

async function load() {
  $('#loading').hidden = false
  $('#desk-error').hidden = true
  try {
    const [p, r] = await Promise.all([api('GET', `/people?month=${thisMonth()}`), api('GET', '/access-requests')])
    people = [...p.people].sort((a, b) => (b.isAdmin ? 1 : 0) - (a.isAdmin ? 1 : 0))
    erased = p.erased || { people: 0, costUsd: 0, calls: 0 }
    total = p.total || { costUsd: 0, chargeUsd: 0 }
    month = p.month || thisMonth()
    requests = r.requests || []
    $('#loading').hidden = true
    for (const id of ['#add', '#ppl', '#billing']) $(id).hidden = false
    render()
  } catch (e) {
    if (gateFor(e) !== false) return
    $('#loading').hidden = true
    $('#desk-error').textContent = e.message || NO_ANSWER
    $('#desk-error').hidden = false
  }
}

/* ---------- Richieste ---------- */
const whenOf = (iso) => {
  const d = new Date(iso)
  if (sameDay(d, new Date())) return `oggi, ${clock(d)}`
  if (sameDay(d, yesterday())) return `ieri, ${clock(d)}`
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }).replace('.', '')
}

function renderRequests() {
  const box = $('#requests')
  const list = $('#req-list')
  list.replaceChildren()
  // Senza richieste il blocco non c'è; resta solo per dire che cosa è appena successo.
  box.hidden = !requests.length && !said.req.length
  $('#req-n').textContent = requests.length ? String(requests.length) : ''
  for (const r of requests) {
    const row = el('div', 'line req')
    row.append(el('span', 'm', whenOf(r.createdAt)))
    const v = el('div', 'v')
    v.append(el('p', 'name', r.name || r.email))
    if (r.name) v.append(el('p', 'mail', r.email))
    if (r.note) v.append(el('p', 'quote', `«${r.note}»`))
    const acts = el('div', 'fields acts')
    const cap = el('label', 'cap')
    const input = el('input', 'input amount')
    input.value = '15'
    input.inputMode = 'decimal'
    input.setAttribute('aria-label', `Tetto mensile di ${r.name || r.email}, in dollari`)
    cap.append(input, el('span', '', '$ al mese'))
    const admit = button('btn-solid', 'Ammetti')
    const reject = button('link', 'Rifiuta')
    const err = el('p', 'hint bad')
    err.hidden = true
    const fail = (text) => {
      err.textContent = text
      err.hidden = false
    }
    admit.addEventListener('click', async () => {
      const c = readCap(input.value)
      if (c === null) return fail('Il tetto è una cifra in dollari: per esempio 15, oppure 7,50.')
      admit.disabled = reject.disabled = true
      try {
        const res = await api('POST', `/access-requests/${r.id}/admit`, { capUsd: c })
        if (res.person) fresh.add(res.person.id)
        say('req', res.mail === 'failed' ? noMail(res.person) : `Fatto: la mail è partita per ${r.email}.`)
        await load()
      } catch (e) {
        if (gateFor(e) !== false) return
        admit.disabled = reject.disabled = false
        if (e.code === 'not_open') {
          say('req', `La richiesta di ${r.email} era già chiusa.`)
          return load()
        }
        fail(e.code === 'invite_failed' ? 'Il server non ha creato l’account: la richiesta resta qui, riprova tra poco.' : e.message)
      }
    })
    reject.addEventListener('click', async () => {
      admit.disabled = reject.disabled = true
      try {
        await api('POST', `/access-requests/${r.id}/reject`)
        say('req', `Richiesta di ${r.email} rifiutata: a quell’indirizzo non parte nessuna mail.`)
        await load()
      } catch (e) {
        if (gateFor(e) !== false) return
        admit.disabled = reject.disabled = false
        if (e.code === 'not_open') {
          say('req', `La richiesta di ${r.email} era già chiusa.`)
          return load()
        }
        fail(e.message)
      }
    })
    acts.append(cap, admit, reject)
    v.append(acts, err)
    row.append(v)
    list.append(row)
  }
  for (const t of said.req) list.append(saidRow(t))
  if (!requests.length && said.req.length) list.append(saidRow('Nessuna richiesta in attesa.'))
}

const noMail = (p) =>
  `${p ? nameOf(p) : 'La persona'} è nell’elenco, ma la mail non è partita: troppe mail in quest’ora. Si entra lo stesso con un codice: in Dettario, «Persone», «Nuovo codice» sulla sua riga.`
const saidRow = (text) => {
  const row = el('div', 'line said')
  row.append(el('span', 'm'))
  const v = el('div', 'v')
  v.append(el('p', 'note-line', text))
  v.setAttribute('role', 'status')
  row.append(v)
  return row
}
const say = (where, text) => {
  said[where] = [text]
}

/* ---------- Chi usa Dettario ---------- */
function terms(p) {
  if (p.isAdmin) return 'Sei tu: le chiavi sono le tue, e il tuo consumo non si addebita.'
  if (p.keys === 'own') return 'Usa le sue chiavi: le richieste partono dal suo computer e non passano da qui.'
  const cap = p.capUsd === null ? 'senza tetto' : p.capUsd === 0 ? 'tetto a 0 $: finché non lo alzi non detta' : `tetto ${capSaid(p.capUsd)} al mese`
  return `Chiavi di Dettario, ${PRICE[p.pricing] || 'gratis'}, ${cap}.`
}
function used(p) {
  if (p.keys === 'own' && !p.isAdmin) return ''
  if (!p.calls) return p.isAdmin ? '' : 'Non ha ancora usato Dettario.'
  let left = ''
  if (!p.isAdmin && !p.revokedAt && p.capUsd !== null) left = p.costUsd >= p.capUsd ? '. Tetto raggiunto' : `; restano ${usd(Math.max(0, p.capUsd - p.costUsd))}`
  return `Questo mese ${usd(p.costUsd)} di costo vero, in ${many(p.calls, 'una richiesta', 'richieste')}${left}.`
}
function last(p) {
  if (!p.lastAt) return ''
  const d = new Date(p.lastAt)
  if (sameDay(d, new Date())) return `Ultima richiesta oggi alle ${clock(d)}.`
  if (sameDay(d, yesterday())) return `Ultima richiesta ieri alle ${clock(d)}.`
  const day = dayMonth(d)
  return `Ultima richiesta ${/^(1|8|11) /.test(day) ? 'l’' : 'il '}${day}.`
}

function renderPeople() {
  const list = $('#ppl-list')
  list.replaceChildren()
  for (const t of said.ppl) list.append(saidRow(t))
  if (people.length === 1 && people[0].isAdmin) list.append(saidRow('Per ora ci sei solo tu. Aggiungi qualcuno qui sopra: gli arriva una mail con il link per scaricare Dettario.'))
  for (const p of people) {
    const row = el('div', `line person${p.revokedAt ? ' off' : ''}${fresh.has(p.id) ? ' fresh' : ''}`)
    row.id = `persona-${p.id}`
    row.append(el('span', 'm', p.isAdmin ? 'Sei tu' : p.keys === 'own' ? 'Sue chiavi' : usd(p.costUsd)))
    const v = el('div', 'v')
    v.append(el('p', 'name', p.isAdmin ? p.email : nameOf(p)))
    if (!p.isAdmin && p.name) v.append(el('p', 'mail', p.email))
    const lines = [p.revokedAt ? `Accesso tolto il ${dayMonth(new Date(p.revokedAt))}: non entra e non detta. ${terms(p)}` : terms(p), used(p), last(p)].filter(Boolean)
    v.append(el('p', 'sub', lines.join(' ')))
    if (!p.isAdmin) {
      const edit = button('link', open === p.id ? 'Chiudi' : 'Modifica')
      edit.setAttribute('aria-expanded', String(open === p.id))
      edit.addEventListener('click', () => {
        open = open === p.id ? null : p.id
        renderPeople()
        $(`#persona-${p.id} .links .link`).focus()
      })
      const links = el('p', 'links')
      links.append(edit)
      v.append(links)
      if (open === p.id) v.append(panel(p))
    }
    row.append(v)
    list.append(row)
  }
  if (erased.people) {
    const row = el('div', 'line person erased')
    row.append(el('span', 'm', usd(erased.costUsd)))
    const v = el('div', 'v')
    v.append(el('p', 'name', erased.people === 1 ? 'Una persona eliminata' : 'Persone eliminate'), el('p', 'sub', erased.people === 1 ? 'I consumi restano, senza nome.' : `${erased.people} persone. I consumi restano, senza nome.`))
    row.append(v)
    list.append(row)
  }
}

function panel(p) {
  const box = el('div', 'panel')
  const hintOf = (n) => n.querySelector('.hint')
  // Tetto
  if (p.keys === 'shared') {
    const f = el('form', 'pl')
    f.noValidate = true
    f.append(el('span', 'pm', 'Tetto'))
    const pv = el('div', 'pv')
    const fields = el('div', 'fields')
    const cap = el('label', 'cap')
    const input = el('input', 'input amount')
    input.inputMode = 'decimal'
    input.value = p.capUsd === null ? '' : String(p.capUsd).replace('.', ',')
    input.setAttribute('aria-label', `Tetto mensile di ${nameOf(p)}, in dollari`)
    cap.append(input, el('span', '', '$ al mese'))
    const save = button('btn-quiet', 'Salva', 'submit')
    fields.append(cap, save)
    pv.append(fields, el('p', 'hint', 'Il tetto guarda il costo vero del mese, ora di Roma. Vuoto vuol dire nessun tetto, 0 lo ferma.'))
    f.append(pv)
    f.addEventListener('submit', async (e) => {
      e.preventDefault()
      const raw = input.value.trim()
      const c = raw === '' ? null : readCap(raw)
      const h = hintOf(pv)
      if (raw !== '' && c === null) {
        h.textContent = 'Il tetto è una cifra in dollari: per esempio 15, oppure 7,50.'
        h.classList.add('bad')
        return
      }
      save.disabled = true
      try {
        const res = await api('PATCH', `/people/${p.id}`, { capUsd: c })
        Object.assign(p, res.person || { capUsd: c })
        renderPeople()
        renderBill()
        hintOf($(`#persona-${p.id} .panel .pv`)).textContent = c === null ? 'Fatto: nessun tetto.' : `Fatto: tetto a ${capSaid(c)} al mese.`
      } catch (err) {
        if (gateFor(err) !== false) return
        save.disabled = false
        h.textContent = err.message
        h.classList.add('bad')
      }
    })
    box.append(f)
  }
  // Accesso
  const a = el('div', 'pl')
  a.append(el('span', 'pm', 'Accesso'))
  const av = el('div', 'pv')
  const toggle = button('btn-quiet', p.revokedAt ? 'Ridai l’accesso' : 'Togli l’accesso')
  const ah = el('p', 'hint', p.revokedAt ? 'Rientra con le chiavi, il prezzo e il tetto di prima.' : 'Non entra più e non detta più con le chiavi di Dettario; i suoi consumi restano qui.')
  toggle.addEventListener('click', async () => {
    toggle.disabled = true
    try {
      const res = await api('POST', `/people/${p.id}/${p.revokedAt ? 'restore' : 'revoke'}`)
      Object.assign(p, res.person || { revokedAt: p.revokedAt ? null : new Date().toISOString() })
      renderPeople()
      $(`#persona-${p.id} .panel .btn-quiet:not([type=submit])`)?.focus()
    } catch (err) {
      if (gateFor(err) !== false) return
      toggle.disabled = false
      ah.textContent = err.message
      ah.classList.add('bad')
    }
  })
  av.append(toggle, ah)
  a.append(av)
  box.append(a)
  // «Elimina» in fondo, dopo una riga, mai accanto a «Togli l'accesso» (decisione 186)
  const end = el('div', 'erase')
  const ask = el('p', 'ask')
  const go = button('link', `Elimina ${nameOf(p)}…`)
  ask.append(go, el('span', 'hint-inline', 'Toglie tutto dal server. Non si disfa.'))
  end.append(ask)
  go.addEventListener('click', () => {
    end.replaceChildren(
      confirmBox(p, () => {
        end.replaceChildren(ask)
        go.focus()
      }),
    )
    $('input', end).focus()
  })
  box.append(end)
  return box
}

function confirmBox(p, cancel) {
  const c = el('div', 'confirm')
  c.setAttribute('role', 'group')
  c.setAttribute('aria-labelledby', `del-${p.id}`)
  const h = el('p', 'confirm-t', `Eliminare ${nameOf(p)}?`)
  h.id = `del-${p.id}`
  c.append(
    h,
    el('p', 'cl', 'Dal server spariscono l’account, l’indirizzo e il nome, i numeri d’uso, le correzioni e le segnalazioni.'),
    el('p', 'cl', `Restano i consumi, senza nome, perché i conti dei mesi passati tornino.${p.costUsd ? ` Questo mese sono ${usd(p.costUsd)}.` : ''}`),
    el('p', 'cl', 'L’archivio sul suo computer non si tocca: dettature e meeting restano lì. Dettario esce dall’account appena si collega al server.'),
    el('p', 'cl strong', 'Non si disfa. Se un giorno torna, si aggiunge da capo, come un indirizzo nuovo.'),
  )
  const f = el('form', 'pl')
  f.noValidate = true
  f.append(el('span', 'pm', 'Conferma'))
  const pv = el('div', 'pv')
  const fields = el('div', 'fields')
  const input = el('input', 'input')
  input.placeholder = `Scrivi ${p.email}`
  input.setAttribute('aria-label', `Per confermare, scrivi ${p.email}`)
  input.autocomplete = 'off'
  input.spellcheck = false
  const kill = button('btn-solid', 'Elimina per sempre', 'submit')
  kill.disabled = true
  const no = button('link', 'Annulla')
  const err = el('p', 'hint bad')
  err.hidden = true
  fields.append(input, kill, no)
  pv.append(fields, err)
  f.append(pv)
  c.append(f)
  const same = () => input.value.trim().toLowerCase() === p.email.toLowerCase()
  let busy = false
  input.addEventListener('input', () => (kill.disabled = busy || !same()))
  no.addEventListener('click', cancel)
  c.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !busy) cancel()
  })
  f.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (!same() || busy) return
    busy = kill.disabled = true
    try {
      await api('DELETE', `/people/${p.id}`)
      open = null
      fresh.delete(p.id)
      say('ppl', `Eliminato l’account di ${p.email}. I consumi restano, senza nome.`)
      await load()
    } catch (er) {
      if (gateFor(er) !== false) return
      busy = false
      kill.disabled = !same()
      err.textContent =
        er.code === 'network'
          ? 'Il server non ha risposto: non è stato eliminato niente. Riprova tra poco.'
          : er.code === 'bad_request'
            ? 'L’account dell’amministratore non si elimina da qui.'
            : er.code === 'not_found'
              ? 'Questa persona non c’è più sul server.'
              : 'Il server non ha eliminato l’account: riprova tra poco. Se succede ancora, «Segnala» da Dettario.'
      err.hidden = false
    }
  })
  return c
}

/* ---------- Il conto ---------- */
function renderBill() {
  const bill = $('#bill')
  bill.replaceChildren()
  let ask = 0
  for (const p of people) {
    if (!p.calls || (p.keys === 'own' && !p.isAdmin)) continue
    if (!p.isAdmin) ask += p.billUsd || 0
    const d = el('div')
    d.append(el('dt', '', p.isAdmin ? 'Tu' : nameOf(p)), el('dd', '', p.isAdmin ? `costo vero ${usd(p.costUsd)}, tuo` : `costo vero ${usd(p.costUsd)}, ${PRICE[p.pricing] || 'gratis'}`))
    bill.append(d)
  }
  const t = el('div', 'total')
  t.append(el('dt', '', 'Da chiedere'), el('dd', '', usd(ask)))
  bill.append(t)
  $('#bill-foot').textContent = `Costo vero del mese, tutti insieme: ${usd(total.costUsd || 0)}${erased.costUsd ? `, di cui ${usd(erased.costUsd).replace(' ', ' ')} di persone eliminate` : ''}.`
  const [y, m] = month.split('-').map(Number)
  const now = new Date()
  const name = new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long' })
  $('#bill-t').textContent = `Il conto di ${name}`
  $('#bill-when').textContent = y === now.getFullYear() && m === now.getMonth() + 1 ? `dal 1° al ${now.getDate()}` : 'mese chiuso'
}

/* ---------- Aggiungi ---------- */
{
  const mail = $('#add-mail')
  const go = $('#add-go')
  const help = $('#add-help')
  mail.addEventListener('input', () => (go.disabled = !mail.value.trim()))
  $('#add-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    const m = mail.value.trim()
    const c = readCap($('#add-cap').value)
    const name = $('#add-name').value.trim()
    help.classList.add('bad')
    if (!okMail(m)) return (help.textContent = 'Scrivi l’indirizzo intero: per esempio nome@esempio.it.')
    if (c === null) return (help.textContent = 'Il tetto è una cifra in dollari: per esempio 15, oppure 7,50.')
    const known = people.find((p) => p.email.toLowerCase() === m.toLowerCase())
    if (known) return (help.textContent = `Questo indirizzo c’è già: è la riga di ${known.isAdmin ? 'te' : nameOf(known)}, qui sotto.`)
    go.disabled = true
    try {
      const res = await api('POST', '/people', { email: m, ...(name ? { name } : {}), capUsd: c, sendEmail: true })
      help.classList.remove('bad')
      if (res.person) fresh.add(res.person.id)
      help.textContent = !res.invited
        ? `Questo indirizzo c’è già: è la riga di ${nameOf(res.person)}, qui sotto.`
        : res.mail === 'failed'
          ? noMail(res.person)
          : `Fatto: la mail è partita per ${m}. La persona entra scrivendo questo indirizzo in Dettario.`
      mail.value = ''
      $('#add-name').value = ''
      $('#add-cap').value = '15'
      await load()
    } catch (er) {
      if (gateFor(er) !== false) return
      go.disabled = !mail.value.trim()
      help.textContent = er.message
    }
  })
}

function render() {
  renderRequests()
  renderPeople()
  renderBill()
}

/* ---------- L'accesso: mail e codice, come in Dettario ---------- */
const gate = $('#gate')
const desk = $('#desk')
function show(inside, why) {
  gate.hidden = inside
  desk.hidden = !inside
  $('#who').hidden = !inside
  if (inside) {
    $('#who-mail').textContent = session?.email || ''
    load()
    return true
  }
  keep(null)
  people = []
  requests = []
  said = { req: [], ppl: [] }
  open = null
  $('#mail-form').hidden = false
  $('#code-form').hidden = true
  const h = $('#mail-help')
  h.textContent = why || 'Il codice arriva per mail e vale un’ora.'
  h.classList.toggle('bad', !!why)
  return true
}

let address = ''
async function sendCode(again) {
  const help = again ? $('#code-help') : $('#mail-help')
  try {
    await auth('otp', { email: address, create_user: false })
    $('#code-help').textContent = `${again ? 'Codice nuovo mandato' : 'Codice mandato'} a ${address}: vale un’ora. Se non lo trovi, guarda nella posta indesiderata.`
    $('#code-help').classList.remove('bad')
    if (!again) {
      $('#mail-form').hidden = true
      $('#code-form').hidden = false
      $('#code').value = ''
      $('#enter').disabled = true
      $('#code').focus()
    }
  } catch (e) {
    help.classList.add('bad')
    help.textContent =
      e.code === 'otp_disabled' || e.code === 'signup_disabled' || e.code === 'user_not_found'
        ? 'Questo indirizzo non può entrare in Dettario: da qui entra solo chi gestisce gli accessi.'
        : e.code === 'over_email_send_rate_limit'
          ? 'Aspetta un minuto e riprova: è appena partito un codice per questo indirizzo.'
          : e.code === 'over_request_rate_limit'
            ? 'Troppe richieste da qui: riprova tra qualche minuto.'
            : NO_ANSWER
  }
}

$('#mail-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  address = $('#mail').value.trim()
  const h = $('#mail-help')
  if (!okMail(address)) {
    h.textContent = 'Scrivi l’indirizzo intero: per esempio nome@esempio.it.'
    h.classList.add('bad')
    return
  }
  const b = $('#mail-form button[type=submit]')
  b.disabled = true
  await sendCode(false)
  b.disabled = false
})
$('#code').addEventListener('input', (e) => {
  e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6)
  $('#enter').disabled = e.target.value.length < 6
})
$('#code-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const token = $('#code').value
  if (token.length !== 6) return
  const h = $('#code-help')
  $('#enter').disabled = true
  try {
    remember(await auth('verify', { type: 'email', email: address, token }))
    if (!session.email) session.email = address
    show(true)
  } catch (er) {
    $('#enter').disabled = false
    h.classList.add('bad')
    h.textContent =
      er.code === 'otp_expired'
        ? 'Il codice è scaduto, oppure non è l’ultimo: vale solo l’ultimo arrivato. Chiedine uno nuovo.'
        : er.code === 'over_request_rate_limit'
          ? 'Troppi tentativi da qui: riprova tra qualche minuto.'
          : er.status >= 400 && er.status < 500
            ? 'Il codice non è giusto: ha sei cifre, le trovi nella mail di Dettario.'
            : NO_ANSWER
  }
})
$('#again').addEventListener('click', () => sendCode(true))
$('#change').addEventListener('click', () => show(false))
$('#out').addEventListener('click', async () => {
  const token = session?.access
  show(false)
  if (token) auth('logout', {}, token).catch(() => {})
})

show(!!session)
