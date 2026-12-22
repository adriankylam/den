import { ANSWERS, GUESSES } from './words.v1.js'

const GAME_NAME = 'Kibble Fetch'
const LEN = 5
const ROWS = 6
// Daily #1 is 1 January 2026. Months are 0-based in JS, so 0 is January.
const EPOCH = new Date(2026, 0, 1)
const STORE = 'fiveletters:'
let FLIP_MS = 300 // delay between tiles flipping (0 with animations off)
let REVEAL_MS = FLIP_MS * (LEN - 1) + 500

const chunk = (s) => s.match(/.{5}/g)
const ANSWER_LIST = chunk(ANSWERS)
const VALID = new Set([...ANSWER_LIST, ...chunk(GUESSES)])

const $ = (sel) => document.querySelector(sel)
const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

/* ---------- Storage ---------- */

const load = (key, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE + key))
    return v ?? fallback
  } catch {
    return fallback
  }
}
const save = (key, value) => {
  try {
    localStorage.setItem(STORE + key, JSON.stringify(value))
  } catch {
    // Storage full or blocked (private mode). The game still works for this visit.
  }
}

const isFirstVisit = localStorage.getItem(STORE + 'settings') === null && localStorage.getItem(STORE + 'games') === null
// The theme lives in shared/mini.*.js (window.MiniTheme); an old saved theme is migrated from here once.
const settings = { hard: false, contrast: false, layout: 'qwerty', swap: false, keyColours: true, anim: true, vibrate: true, ...load('settings', {}) }
delete settings.theme
// Daily games by puzzle number: { guesses: [], hard, result: 'won' | 'lost' | undefined, late: true if played on a later day }
const games = load('games', {})
const stats = {
  played: 0,
  wins: 0,
  dist: [0, 0, 0, 0, 0, 0],
  streak: 0,
  best: 0,
  lastWon: 0, // puzzle number of the last daily win
  lastCounted: 0, // last puzzle number added to stats, so a game is never counted twice
  ...load('stats', {}),
}

/* ---------- Dates and words ---------- */

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
// Math.round absorbs the hour lost or gained when clocks change.
const puzzleNumber = (date) => Math.round((startOfDay(date) - EPOCH) / 864e5) + 1
const puzzleDate = (n) => new Date(EPOCH.getFullYear(), EPOCH.getMonth(), EPOCH.getDate() + n - 1)
const todayNumber = () => puzzleNumber(new Date())
const isoDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const niceDate = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

// Small seeded random generator, so every player gets the same order.
const mulberry32 = (seed) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const cycles = new Map()
// The list is used in order first. After it runs out, each later pass uses a fresh shuffle.
const answerFor = (n) => {
  const i = n - 1
  const cycle = Math.floor(i / ANSWER_LIST.length)
  const pos = i % ANSWER_LIST.length
  if (cycle === 0) return ANSWER_LIST[pos]
  if (!cycles.has(cycle)) {
    const rand = mulberry32(cycle * 7919 + 17)
    const order = [...ANSWER_LIST]
    for (let j = order.length - 1; j > 0; j--) {
      const k = Math.floor(rand() * (j + 1))
      ;[order[j], order[k]] = [order[k], order[j]]
    }
    cycles.set(cycle, order)
  }
  return cycles.get(cycle)[pos]
}
const randomAnswer = (not) => {
  let w
  do w = ANSWER_LIST[Math.floor(Math.random() * ANSWER_LIST.length)]
  while (w === not)
  return w
}

/* ---------- Scoring ---------- */

export const score = (guess, answer) => {
  const res = Array(LEN).fill('absent')
  const left = {}
  for (let i = 0; i < LEN; i++) {
    if (guess[i] === answer[i]) res[i] = 'correct'
    else left[answer[i]] = (left[answer[i]] || 0) + 1
  }
  for (let i = 0; i < LEN; i++) {
    if (res[i] !== 'correct' && left[guess[i]] > 0) {
      res[i] = 'present'
      left[guess[i]]--
    }
  }
  return res
}

const ordinal = (n) => ['1st', '2nd', '3rd', '4th', '5th'][n]

// Hard mode: every green stays put, and every letter found so far is used again.
export const hardModeProblem = (guess, guesses, answer) => {
  const need = {}
  for (const g of guesses) {
    const s = score(g, answer)
    const found = {}
    for (let i = 0; i < LEN; i++) {
      if (s[i] === 'correct' && guess[i] !== g[i]) return `${ordinal(i)} letter must be ${g[i].toUpperCase()}`
      if (s[i] !== 'absent') found[g[i]] = (found[g[i]] || 0) + 1
    }
    for (const [ch, c] of Object.entries(found)) need[ch] = Math.max(need[ch] || 0, c)
  }
  for (const [ch, c] of Object.entries(need)) {
    const have = [...guess].filter((x) => x === ch).length
    if (have < c) return c > 1 ? `Guess must contain ${c} ${ch.toUpperCase()}s` : `Guess must contain ${ch.toUpperCase()}`
  }
  return null
}

/* ---------- Game state ---------- */

let today = todayNumber()
let game // { mode, day, answer, guesses, current, hard, result }
let busy = false // true while tiles are flipping

const dailyRecord = (day) => (games[day] ||= { guesses: [], hard: false })

const startDaily = (day) => {
  const rec = dailyRecord(day)
  game = { mode: day === today ? 'daily' : 'archive', day, answer: answerFor(day), guesses: rec.guesses, current: '', hard: rec.hard, result: rec.result }
}
const startPractice = (fresh) => {
  let p = load('practice', null)
  if (fresh || !p || !VALID.has(p.answer)) {
    p = { answer: randomAnswer(p?.answer), guesses: [], hard: false }
    save('practice', p)
  }
  game = { mode: 'practice', day: 0, answer: p.answer, guesses: p.guesses, current: '', hard: p.hard, result: p.result }
}

const persist = () => {
  const rec = { guesses: game.guesses, hard: game.hard, result: game.result }
  if (game.mode === 'practice') {
    save('practice', { answer: game.answer, ...rec })
  } else {
    if (game.mode === 'archive') rec.late = true
    games[game.day] = { ...games[game.day], ...rec }
    save('games', games)
  }
}

// The streak shown counts only if the last win was today or yesterday.
const liveStreak = () => (stats.lastWon >= today - 1 ? stats.streak : 0)

const recordDaily = (won, tries) => {
  if (stats.lastCounted >= game.day) return
  stats.lastCounted = game.day
  stats.played++
  if (won) {
    stats.wins++
    stats.dist[tries - 1]++
    stats.streak = stats.lastWon === game.day - 1 ? stats.streak + 1 : 1
    stats.best = Math.max(stats.best, stats.streak)
    stats.lastWon = game.day
  } else {
    stats.streak = 0
  }
  save('stats', stats)
}

/* ---------- Rendering ---------- */

const board = $('#board')
const keyboard = $('#keyboard')
const actions = $('#board-actions')

const buildBoard = () => {
  board.replaceChildren()
  for (let r = 0; r < ROWS; r++) {
    const row = el('div', 'row')
    row.setAttribute('role', 'row')
    for (let c = 0; c < LEN; c++) {
      const t = el('div', 'tile')
      t.setAttribute('role', 'gridcell')
      row.append(t)
    }
    board.append(row)
  }
}

const LABEL = { correct: 'correct', present: 'in the word', absent: 'not in the word' }

const paintRow = (r, word, statuses, animate) => {
  const tiles = board.children[r].children
  for (let c = 0; c < LEN; c++) {
    const t = tiles[c]
    const ch = word[c] || ''
    t.textContent = ch
    t.className = 'tile' + (ch ? ' filled' : '')
    t.style.animationDelay = ''
    if (statuses) {
      t.classList.remove('filled')
      t.classList.add(statuses[c])
      if (animate) {
        t.classList.add('reveal')
        t.style.animationDelay = `${c * FLIP_MS}ms`
      }
      t.setAttribute('aria-label', `${ch.toUpperCase()}, ${LABEL[statuses[c]]}`)
    } else {
      t.setAttribute('aria-label', ch ? ch.toUpperCase() : 'empty')
    }
  }
}

const renderBoard = () => {
  for (let r = 0; r < ROWS; r++) {
    const g = game.guesses[r]
    if (g) paintRow(r, g, score(g, game.answer), false)
    else if (r === game.guesses.length && !game.result) paintRow(r, game.current, null)
    else paintRow(r, '', null)
  }
}

const LAYOUTS = {
  qwerty: ['qwertyuiop', 'asdfghjkl', '+zxcvbnm-'],
  azerty: ['azertyuiop', 'qsdfghjklm', '+wxcvbn-'],
  qwertz: ['qwertzuiop', 'asdfghjkl', '+yxcvbnm-'],
  abc: ['abcdefghij', 'klmnopqrs', '+tuvwxyz-'],
}
const ENTER_ICON = 'Enter'
const BACK_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1zM12 9l6 6M18 9l-6 6"/></svg>'

const buildKeyboard = () => {
  keyboard.replaceChildren()
  const layout = LAYOUTS[settings.layout] || LAYOUTS.qwerty
  layout.forEach((letters, i) => {
    const row = el('div', 'krow' + (i === 1 && letters.length < 10 ? ' spacer' : ''))
    // Swapped: Delete on the left, Enter on the right.
    if (settings.swap && i === 2) letters = '-' + letters.slice(1, -1) + '+'
    for (const k of letters) {
      const b = el('button', 'key')
      b.type = 'button'
      if (k === '+') {
        b.classList.add('wide')
        b.textContent = ENTER_ICON
        b.dataset.key = 'enter'
      } else if (k === '-') {
        b.classList.add('wide')
        b.innerHTML = BACK_ICON
        b.setAttribute('aria-label', 'Delete')
        b.dataset.key = 'back'
      } else {
        b.textContent = k
        b.dataset.key = k
      }
      row.append(b)
    }
    keyboard.append(row)
  })
  if (game) renderKeyboard()
}
const wireKeyboard = () => {
  // Keep focus off the on-screen keys, so a later Enter on a real keyboard submits the guess
  // instead of pressing the last key tapped.
  keyboard.addEventListener('pointerdown', (e) => e.target.closest('.key') && e.preventDefault())
  keyboard.addEventListener('click', (e) => {
    const b = e.target.closest('.key')
    if (!b) return
    const k = b.dataset.key
    if (k === 'enter') submit()
    else if (k === 'back') backspace()
    else type(k)
  })
}

const RANK = { absent: 1, present: 2, correct: 3 }
const renderKeyboard = () => {
  const best = {}
  for (const g of game.guesses) {
    score(g, game.answer).forEach((s, i) => {
      if (!best[g[i]] || RANK[s] > RANK[best[g[i]]]) best[g[i]] = s
    })
  }
  for (const b of keyboard.querySelectorAll('.key')) {
    const k = b.dataset.key
    if (k.length !== 1) continue
    b.classList.remove('correct', 'present', 'absent')
    if (best[k] && settings.keyColours) b.classList.add(best[k])
    b.setAttribute('aria-label', best[k] ? `${k.toUpperCase()}, ${LABEL[best[k]]}` : k.toUpperCase())
  }
}

const renderHeader = () => {
  const sub = $('#subtitle')
  if (game.mode === 'daily') sub.textContent = `Daily #${game.day} · ${niceDate(puzzleDate(game.day))}`
  else if (game.mode === 'archive') sub.textContent = `Past day #${game.day} · ${niceDate(puzzleDate(game.day))}`
  else sub.textContent = 'Practice · unlimited words'
  for (const m of ['daily', 'practice', 'archive']) $('#mode-' + m).setAttribute('aria-pressed', String(game.mode === m))
  $('#set-hard').disabled = !settings.hard && game.guesses.length > 0 && !game.result
}

const renderActions = () => {
  actions.replaceChildren()
  actions.hidden = !game.result
  // When the game is over the keyboard is no use, so the result takes its place.
  keyboard.hidden = !!game.result
  if (!game.result) return
  const p = el('p', 'answer')
  if (game.result === 'lost') p.append('The word was ', el('b', null, game.answer.toUpperCase()))
  else p.append('Solved in ', el('b', null, `${game.guesses.length}/${ROWS}`), game.hard ? ' on hard mode' : '')
  actions.append(p)
  const row = el('div', 'action-row')
  const add = (label, fn, primary) => {
    const b = el('button', 'btn' + (primary ? ' primary' : ''), label)
    b.type = 'button'
    b.addEventListener('click', (e) => {
      if (e.detail) b.blur()
      fn()
    })
    row.append(b)
  }
  add('Share', share, true)
  if (game.mode === 'practice') add('New word', () => go('practice', { fresh: true }))
  if (game.mode === 'archive') add('Pick another day', openArchive)
  if (game.mode !== 'practice') add('Stats', openStats)
  actions.append(row)
}

const render = () => {
  renderBoard()
  renderKeyboard()
  renderHeader()
  renderActions()
}

/* ---------- Messages ---------- */

const toast = (msg, ms = 1600) => {
  const t = el('div', 'toast', msg)
  $('#toasts').prepend(t)
  setTimeout(() => {
    t.classList.add('out')
    setTimeout(() => t.remove(), 300)
  }, ms)
}
const announce = (msg) => {
  const a = $('#announce')
  a.textContent = ''
  setTimeout(() => (a.textContent = msg), 50)
}

/* ---------- Input ---------- */

const canType = () => !busy && !game.result && game.guesses.length < ROWS

const type = (ch) => {
  if (!canType() || game.current.length >= LEN) return
  game.current += ch
  paintRow(game.guesses.length, game.current, null)
}

const backspace = () => {
  if (!canType() || !game.current) return
  game.current = game.current.slice(0, -1)
  paintRow(game.guesses.length, game.current, null)
}

const shake = (msg) => {
  const row = board.children[game.guesses.length]
  row.classList.remove('shake')
  void row.offsetWidth
  row.classList.add('shake')
  if (settings.vibrate && navigator.vibrate) navigator.vibrate(40)
  toast(msg)
  announce(msg)
}

const WIN_WORDS = ['Genius!', 'Brilliant!', 'Great!', 'Nice one!', 'Solid!', 'Phew!']

const submit = () => {
  if (checkNewDay()) return
  if (!canType()) return
  const guess = game.current
  if (guess.length < LEN) return shake('Not enough letters')
  if (!VALID.has(guess)) return shake('Not in word list')
  if (settings.hard) {
    const problem = hardModeProblem(guess, game.guesses, game.answer)
    if (problem) return shake(problem)
  }

  if (game.guesses.length === 0) game.hard = settings.hard
  else if (!settings.hard) game.hard = false
  game.guesses = [...game.guesses, guess]
  game.current = ''
  const r = game.guesses.length - 1
  const statuses = score(guess, game.answer)
  const won = guess === game.answer
  const lost = !won && game.guesses.length === ROWS
  if (won) game.result = 'won'
  else if (lost) game.result = 'lost'
  if (game.result && window.MiniStats) window.MiniStats.event(won ? 'game_won' : 'game_lost', 'fetch/' + game.mode)
  if (game.result && game.mode === 'daily') recordDaily(won, game.guesses.length)
  persist()

  busy = true
  paintRow(r, guess, statuses, true)
  renderHeader()
  setTimeout(() => {
    busy = false
    renderKeyboard()
    announce(guess.toUpperCase().split('').map((c, i) => `${c} ${LABEL[statuses[i]]}`).join(', '))
    if (won) {
      board.children[r].classList.add('win')
      toast(WIN_WORDS[r], 2000)
    } else if (lost) {
      toast(game.answer.toUpperCase(), 3000)
    }
    if (game.result) {
      renderActions()
      if (game.mode === 'daily') setTimeout(openStats, won ? 1400 : 1800)
    }
  }, REVEAL_MS)
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (document.querySelector('dialog[open]')) return
  const t = e.target
  const onControl = t instanceof HTMLElement && t.matches('button, input, select, textarea, a')
  if (e.key === 'Enter' || e.code === 'NumpadEnter') {
    // A focused button keeps its Enter, unless a guess is being typed.
    if (onControl && !game.current) return
    e.preventDefault()
    submit()
  } else if (e.key === 'Backspace') {
    e.preventDefault()
    backspace()
  } else if (/^[a-z]$/i.test(e.key)) {
    type(e.key.toLowerCase())
  }
})

/* ---------- Share ---------- */

const share = async () => {
  const dark = window.MiniTheme ? MiniTheme.resolved() === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  const emoji = {
    correct: settings.contrast ? '🟧' : '🟩',
    present: settings.contrast ? '🟦' : '🟨',
    absent: dark ? '⬛' : '⬜',
  }
  const tries = game.result === 'won' ? game.guesses.length : 'X'
  const label = game.mode === 'practice' ? 'practice' : `#${game.day}`
  const text =
    `${GAME_NAME} ${label} ${tries}/${ROWS}${game.hard ? '*' : ''}\n\n` +
    game.guesses.map((g) => score(g, game.answer).map((s) => emoji[s]).join('')).join('\n')

  const touch = matchMedia('(pointer: coarse)').matches
  if (touch && navigator.share) {
    try {
      await navigator.share({ text })
      return
    } catch (err) {
      if (err.name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    toast('Copied to clipboard')
  } catch {
    const ta = el('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    toast(ok ? 'Copied to clipboard' : "Couldn't copy. Your browser blocked it.", 2500)
  }
}

/* ---------- Dialogs ---------- */

const openDialog = (id) => {
  for (const d of document.querySelectorAll('dialog[open]')) d.close()
  const d = $(id)
  d.showModal()
  // Focus the dialog itself rather than its close button, so no focus ring shows on open.
  d.focus()
}
// Close a dialog by clicking the dimmed area around it.
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close()
  })
  // Leave focus nowhere in particular, so typing and Enter go to the game.
  d.addEventListener('close', () => document.activeElement?.blur())
}

let countdownTimer
const openStats = () => {
  const pct = stats.played ? Math.round((stats.wins / stats.played) * 100) : 0
  const row = $('#stat-row')
  row.replaceChildren()
  for (const [n, label] of [[stats.played, 'Played'], [pct, 'Win %'], [liveStreak(), 'Streak'], [stats.best, 'Best streak']]) {
    const s = el('div', 'stat')
    s.append(el('b', null, n), el('span', null, label))
    row.append(s)
  }
  const dist = $('#dist')
  dist.replaceChildren()
  const max = Math.max(1, ...stats.dist)
  const todayGame = games[today]
  const nowRow = todayGame?.result === 'won' && game.mode === 'daily' ? todayGame.guesses.length - 1 : -1
  stats.dist.forEach((n, i) => {
    const b = el('div', 'bar' + (i === nowRow ? ' now' : ''))
    const bar = el('i', null, n)
    bar.style.setProperty('--w', `${Math.max(7, (n / max) * 100)}%`)
    b.append(el('span', null, i + 1), bar)
    dist.append(b)
  })

  const foot = $('#stats-foot')
  foot.replaceChildren()
  if (todayGame?.result) {
    const next = el('div', 'next')
    const clock = el('b')
    next.append(el('small', null, 'Next word in'), clock)
    const shareBtn = el('button', 'btn primary', 'Share today')
    shareBtn.type = 'button'
    shareBtn.addEventListener('click', () => {
      if (game.mode !== 'daily') go('daily')
      share()
    })
    foot.append(next, shareBtn)
    const tick = () => {
      const ms = puzzleDate(today + 1) - new Date()
      if (ms <= 0) return checkNewDay()
      const s = Math.floor(ms / 1000)
      clock.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, '0')).join(':')
    }
    tick()
    clearInterval(countdownTimer)
    countdownTimer = setInterval(tick, 1000)
  } else if (stats.played === 0) {
    foot.append(el('p', 'muted', 'Play the daily word to start your stats.'))
  }
  openDialog('#dlg-stats')
}
$('#dlg-stats').addEventListener('close', () => clearInterval(countdownTimer))

$('#btn-help').addEventListener('click', () => openDialog('#dlg-help'))
$('#btn-stats').addEventListener('click', openStats)
$('#btn-settings').addEventListener('click', () => {
  renderHeader()
  openDialog('#dlg-settings')
})

/* ---------- Settings ---------- */

const applyContrast = () => {
  const root = document.documentElement
  if (settings.contrast) root.dataset.contrast = 'high'
  else delete root.dataset.contrast
}
const showTheme = () => {
  const mode = window.MiniTheme ? MiniTheme.get() : 'system'
  document.querySelector(`input[name="theme"][value="${mode}"]`).checked = true
}
const saveSettings = () => save('settings', settings)

$('#set-hard').checked = settings.hard
$('#set-contrast').checked = settings.contrast

// More options: keyboard layout, swap Enter and Delete, keyboard colours,
// animations and vibration.
const applyMotion = () => {
  FLIP_MS = settings.anim ? 300 : 0
  REVEAL_MS = settings.anim ? FLIP_MS * (LEN - 1) + 500 : 0
  document.documentElement.classList.toggle('no-anim', !settings.anim)
}
applyMotion()
$('#set-layout').value = settings.layout
$('#set-layout').addEventListener('change', (e) => { settings.layout = e.target.value; saveSettings(); buildKeyboard() })
for (const [id, key, after] of [['set-swap', 'swap', buildKeyboard], ['set-keycolours', 'keyColours', renderKeyboard], ['set-anim', 'anim', applyMotion], ['set-vibrate', 'vibrate', null]]) {
  $('#' + id).checked = settings[key]
  $('#' + id).addEventListener('change', (e) => { settings[key] = e.target.checked; saveSettings(); if (after) after() })
}
showTheme()
document.addEventListener('mini:theme', showTheme)

$('#set-hard').addEventListener('change', (e) => {
  if (e.target.checked && game.guesses.length > 0 && !game.result) {
    e.target.checked = false
    toast('Hard mode can only be turned on at the start of a game', 2500)
    return
  }
  settings.hard = e.target.checked
  saveSettings()
})
$('#set-contrast').addEventListener('change', (e) => {
  settings.contrast = e.target.checked
  saveSettings()
  applyContrast()
})
for (const r of document.querySelectorAll('input[name="theme"]')) {
  r.addEventListener('change', () => { if (window.MiniTheme) MiniTheme.set(r.value) })
}

/* ---------- Past days calendar ---------- */

let calMonth // first day of the month shown
const renderCalendar = () => {
  const cal = $('#cal')
  cal.replaceChildren()
  const first = new Date(calMonth)
  $('#cal-title').textContent = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  for (const d of ['M', 'T', 'W', 'T', 'F', 'S', 'S']) cal.append(el('div', 'dow', d))
  const lead = (first.getDay() + 6) % 7 // Monday first
  for (let i = 0; i < lead; i++) cal.append(el('div'))
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  for (let d = 1; d <= days; d++) {
    const date = new Date(first.getFullYear(), first.getMonth(), d)
    const n = puzzleNumber(date)
    const b = el('button', null, d)
    b.type = 'button'
    if (n < 1 || n > today) b.disabled = true
    else {
      const g = games[n]
      if (g?.result === 'won') b.classList.add('won')
      else if (g?.result === 'lost') b.classList.add('lost')
      else if (g?.guesses?.length) b.classList.add('started')
      if (n === today) b.classList.add('today')
      b.setAttribute('aria-label', `${niceDate(date)}, #${n}${g?.result ? ', ' + (g.result === 'won' ? 'solved' : 'missed') : ''}`)
      b.addEventListener('click', () => {
        $('#dlg-archive').close()
        go(n === today ? 'daily' : 'archive', { day: n })
      })
    }
    cal.append(b)
  }
  const prevMonth = new Date(first.getFullYear(), first.getMonth() - 1, 1)
  const nextMonth = new Date(first.getFullYear(), first.getMonth() + 1, 1)
  $('#cal-prev').disabled = puzzleNumber(new Date(first.getFullYear(), first.getMonth(), 0)) < 1
  $('#cal-next').disabled = nextMonth > new Date()
  $('#cal-prev').onclick = () => {
    calMonth = prevMonth
    renderCalendar()
  }
  $('#cal-next').onclick = () => {
    calMonth = nextMonth
    renderCalendar()
  }
}
const openArchive = () => {
  const base = game.mode === 'archive' ? puzzleDate(game.day) : puzzleDate(Math.max(1, today - 1))
  calMonth = new Date(base.getFullYear(), base.getMonth(), 1)
  renderCalendar()
  openDialog('#dlg-archive')
}

/* ---------- Modes and routing ---------- */

// URLs: #practice for practice, #2026-03-04 for a past day, nothing for today's word.
const go = (mode, { day, fresh } = {}) => {
  let hash = ''
  if (mode === 'practice') hash = '#practice'
  if (mode === 'archive') hash = '#' + isoDate(puzzleDate(day))
  if (location.hash !== hash) history.pushState(null, '', hash || location.pathname + location.search)
  load_(mode, day, fresh)
}
const load_ = (mode, day, fresh) => {
  if (mode === 'practice') startPractice(fresh)
  else if (mode === 'archive' && day >= 1 && day < today) startDaily(day)
  else startDaily(today)
  busy = false
  buildBoard()
  render()
}
const fromHash = () => {
  const h = decodeURIComponent(location.hash.slice(1))
  if (h === 'practice') return load_('practice')
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(h)
  if (m) {
    const n = puzzleNumber(new Date(+m[1], +m[2] - 1, +m[3]))
    if (n >= 1 && n < today) return load_('archive', n)
  }
  if (h) history.replaceState(null, '', location.pathname + location.search)
  load_('daily')
}
addEventListener('popstate', fromHash)

$('#mode-daily').addEventListener('click', () => go('daily'))
$('#mode-practice').addEventListener('click', () => go('practice'))
$('#mode-archive').addEventListener('click', openArchive)
for (const b of document.querySelectorAll('.mode')) b.addEventListener('click', (e) => e.detail && b.blur())

// A new word arrives at local midnight, even if the page stays open.
const checkNewDay = () => {
  const n = todayNumber()
  if (n === today) return false
  today = n
  if (game.mode === 'daily') {
    load_('daily')
    toast("It's a new day. Here's today's word.", 2500)
  } else if (game.mode === 'archive' && game.day >= today) {
    load_('daily')
  }
  if ($('#dlg-stats').open) openStats()
  return true
}
setInterval(checkNewDay, 15000)
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkNewDay())
addEventListener('focus', checkNewDay)

/* ---------- Install and offline ---------- */

let installPrompt
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installPrompt = e
  $('#install-row').hidden = false
})
$('#btn-install').addEventListener('click', async () => {
  if (!installPrompt) return
  installPrompt.prompt()
  await installPrompt.userChoice
  installPrompt = null
  $('#install-row').hidden = true
})
if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js').catch(() => {})
}

/* ---------- Start ---------- */

applyContrast()
buildKeyboard()
wireKeyboard()
fromHash()
if (isFirstVisit) {
  saveSettings()
  setTimeout(() => openDialog('#dlg-help'), 300)
}

// For tests in the browser console.
window.__game = { score, hardModeProblem, answerFor, puzzleNumber, get state() { return game } }

// The shared Options panel: a popover on desktop, a bottom sheet on phones,
// plus backup and reset rows (common/options.*.js).
if (window.KibbleOptions) window.KibbleOptions.enhance($('#dlg-settings'), {
  game: 'fetch', name: 'Fetch',
  data: { prefixes: ['fiveletters'], stats: ['fiveletters:stats'], statsHint: 'Clear your wins, streaks and guess counts. Past games stay.' },
})
