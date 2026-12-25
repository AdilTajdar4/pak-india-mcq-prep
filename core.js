// Shared by every page: theme, local student profile, exam runner, grading and result card.
const Prep = (() => {
  const root = document.body.dataset.root
  const PENALTY = 0.25
  const LETTERS = 'ABCD'

  // ---- DOM and storage helpers ----
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue
      if (key.startsWith('on')) node[key] = value
      else if (key === 'text') node.textContent = value
      else node.setAttribute(key, value === true ? '' : value)
    }
    node.append(...children.filter(c => c !== null && c !== undefined && c !== false))
    return node
  }
  function load(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true } catch { return false }
  }
  async function json(path) {
    const res = await fetch(root + 'data/' + path)
    if (!res.ok) throw Error(path + ' ' + res.status)
    return res.json()
  }
  function shuffle(list) {
    const rows = [...list]
    for (let i = rows.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[rows[i], rows[j]] = [rows[j], rows[i]]
    }
    return rows
  }
  const clock = s => (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0')
  const num = n => String(Math.round(n * 100) / 100).replace('-', '−')
  const date = t => new Date(t).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'})

  // ---- Theme ----
  const themeButton = document.getElementById('theme')
  function theme(name) {
    document.documentElement.dataset.theme = name
    themeButton.setAttribute('aria-pressed', String(name === 'dark'))
  }
  theme(document.documentElement.dataset.theme || 'light')
  themeButton.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    theme(next)
    try { localStorage.setItem('prep-theme', next) } catch {}
  }

  // ---- Student profile and history ----
  const EXAMS = ['CSS', 'PMS', 'PPSC', 'FPSC', 'NTS']
  const ID = /^PK-(CSS|PMS|PPSC|FPSC|NTS)-[A-Z2-9]{4}$/
  const profile = () => load('prep-profile', null)
  const history = () => load('prep-history', [])
  function newId(exam) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    return 'PK-' + exam + '-' + Array.from(crypto.getRandomValues(new Uint8Array(4)), n => chars[n % 32]).join('')
  }
  function saveProfile(name, exam) {
    const old = profile()
    const id = old && old.exam === exam ? old.id : newId(exam)
    const next = {name: name.trim().slice(0, 60), exam, id, created: old?.created || Date.now()}
    if (!save('prep-profile', next)) return null
    showProfile()
    return next
  }
  function record(result) {
    const list = [result, ...history().filter(r => r.id !== result.id)]
    // Question-level review is kept for the 20 newest attempts so storage stays small.
    list.forEach((r, i) => { if (i >= 20) delete r.review })
    if (save('prep-history', list)) return true
    list.forEach((r, i) => { if (i) delete r.review })
    return save('prep-history', list)
  }
  function showProfile() {
    const me = profile()
    const link = document.getElementById('me')
    link.textContent = me ? me.id : 'Student ID'
    link.title = me ? me.name : 'Create your Student ID'
  }
  showProfile()

  // ---- Grading ----
  // rows: [question, options, answer, section, printed number]; answers: {row index: choice}
  function grade(paper, rows, answers, mode) {
    const total = {correct: 0, wrong: 0, blank: 0}
    const sections = {}
    const review = []
    rows.forEach((row, i) => {
      const choice = answers[i]
      const kind = choice === undefined ? 'blank' : choice === row[2] ? 'correct' : 'wrong'
      const name = row[3] || paper.subject || paper.title
      total[kind]++
      sections[name] ||= {correct: 0, wrong: 0, blank: 0}
      sections[name][kind]++
      if (kind !== 'correct') review.push([row[4] || i + 1, row[0], row[1], row[2], choice ?? null])
    })
    const deducted = paper.neg ? total.wrong * PENALTY : 0
    const marks = total.correct - deducted
    const pct = rows.length ? marks * 100 / rows.length : 0
    return {
      id: 'R' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 36).toString(36).toUpperCase(),
      date: Date.now(), title: paper.title, mode, n: rows.length, ...total,
      neg: !!paper.neg, deducted, marks, pct, passmark: paper.pass, pass: pct >= paper.pass, sections, review
    }
  }

  // ---- Result report ----
  const MODES = {exam: 'Timed exam', practice: 'Practice', omr: 'OMR graded'}
  function card(result) {
    const me = profile()
    const row = (label, value) => el('div', {}, el('dt', {text: label}), el('dd', {text: value, dir: 'auto'}))
    const table = el('table', {}, el('thead', {}, el('tr', {}, ...['Section', 'Questions', 'Correct', 'Wrong', 'Blank', 'Marks'].map(t => el('th', {text: t, scope: 'col'})))))
    const body = el('tbody')
    for (const [name, s] of Object.entries(result.sections)) {
      const marks = s.correct - (result.neg ? s.wrong * PENALTY : 0)
      body.append(el('tr', {}, el('th', {text: name, scope: 'row'}), ...[s.correct + s.wrong + s.blank, s.correct, s.wrong, s.blank, num(marks)].map(v => el('td', {text: v}))))
    }
    table.append(body)
    return el('article', {class: 'result-card', 'data-result': result.id},
      el('header', {}, el('b', {text: 'Adil Tajdar'}), el('span', {text: 'Result card'})),
      el('dl', {class: 'who'}, row('Student name', me?.name || 'Guest'), row('Student ID', me?.id || 'Not created'), row('Date', date(result.date)), row('Exam', result.title), row('Mode', MODES[result.mode]), row('Result no.', result.id)),
      el('div', {class: 'verdict ' + (result.pass ? 'pass' : 'fail')},
        el('p', {class: 'marks'}, el('b', {text: num(result.marks)}), ' / ' + result.n),
        el('p', {class: 'status'}, el('b', {text: result.pass ? 'Pass' : 'Fail'}), el('span', {text: result.pct.toFixed(2).replace('-', '−') + '%, pass mark ' + result.passmark + '%'}))),
      el('dl', {class: 'counts'}, row('Correct', '+' + result.correct), row('Wrong', String(result.wrong)), row('Blank', String(result.blank)),
        row('Negative marks', result.neg ? '−' + num(result.deducted) : 'Off'), row('Total marks', num(result.marks))),
      el('div', {class: 'scroll'}, table),
      el('p', {class: 'fine', text: 'Practice result from adiltajdar4.github.io/pak-india-mcq-prep. Not issued by FPSC, PPSC or any exam authority.'}))
  }

  function reviewList(result) {
    if (!result.review) return el('p', {text: 'Question review is kept for your 20 newest attempts only.'})
    if (!result.review.length) return el('p', {text: 'Every question correct. Nothing to review.'})
    const list = el('div', {class: 'review'})
    const draw = kind => {
      list.replaceChildren()
      for (const [n, q, options, key, choice] of result.review) {
        if (kind === 'wrong' ? choice === null : choice !== null) continue
        const text = i => LETTERS[i] + (options[i] ? '. ' + options[i] : '')
        list.append(el('div', {class: 'item'}, el('b', {text: n}),
          el('div', {}, q && el('p', {class: 'q', text: q, dir: 'auto'}),
            choice !== null && el('p', {class: 'yours'}, 'Your answer: ', el('bdi', {text: text(choice)})),
            el('p', {class: 'key'}, 'Correct answer: ', el('bdi', {text: text(key)})))))
      }
      if (!list.childElementCount) list.append(el('p', {text: kind === 'wrong' ? 'No wrong answers.' : 'No blank answers.'}))
    }
    const tabs = [['wrong', 'Wrong (' + result.wrong + ')'], ['blank', 'Blank (' + result.blank + ')']].map(([kind, label]) =>
      el('button', {text: label, type: 'button', 'aria-pressed': 'false', onclick: e => { tabs.forEach(t => t.setAttribute('aria-pressed', String(t === e.currentTarget))); draw(kind) }}))
    tabs[result.wrong || !result.blank ? 0 : 1].click()
    return el('div', {}, el('div', {class: 'switch'}, ...tabs), list)
  }

  function report(room, result, again) {
    const slot = el('div', {}, card(result))
    const actions = el('div', {class: 'actions'},
      el('button', {class: 'primary', text: 'Print result card', type: 'button', id: 'print-card', onclick: () => print(card(result))}),
      el('button', {text: 'Download as image', type: 'button', id: 'download-card', onclick: () => cardImage(result)}),
      again && el('button', {text: 'Try again', type: 'button', onclick: again}),
      el('a', {class: 'button', href: root + 'exams/profile.html', text: 'My results'}))
    const name = !profile() && profileForm(() => { slot.replaceChildren(card(result)); name.remove() }, 'Put your name on this card')
    room.replaceChildren(el('h1', {text: 'Your result', tabindex: '-1'}), slot, actions, name || '', el('h2', {text: 'Review your answers'}), reviewList(result))
    room.querySelector('h1').focus({preventScroll: true})
    scrollTo(0, 0)
  }

  function profileForm(done, heading) {
    const me = profile()
    const name = el('input', {id: 'student-name', required: true, maxlength: '60', autocomplete: 'name', value: me?.name || ''})
    const exam = el('select', {id: 'student-exam'}, ...EXAMS.map(x => el('option', {value: x, text: x, selected: me?.exam === x})))
    const problem = el('p', {class: 'error', role: 'alert'})
    return el('form', {class: 'panel profile-form', onsubmit: e => {
      e.preventDefault()
      if (!name.value.trim()) { problem.textContent = 'Enter your name.'; name.focus(); return }
      const made = saveProfile(name.value, exam.value)
      if (made) done(made)
      else problem.textContent = 'This browser is blocking storage. Allow site data, then try again.'
    }}, el('h2', {text: heading}),
      el('div', {class: 'fields'}, el('div', {}, el('label', {for: 'student-name', text: 'Your name'}), name), el('div', {}, el('label', {for: 'student-exam', text: 'Target exam'}), exam),
        el('button', {class: 'primary', text: me ? 'Save profile' : 'Create Student ID'})), problem)
  }

  function print(node) {
    document.getElementById('print')?.remove()
    const sheet = el('div', {id: 'print'}, node)
    document.body.append(sheet)
    addEventListener('afterprint', () => sheet.remove(), {once: true})
    window.print()
  }

  function printPaper(paper, rows) {
    const list = el('div', {class: 'paper-questions'})
    let section = null
    rows.forEach((row, i) => {
      if (row[3] && row[3] !== section) list.append(el('h2', {text: section = row[3]}))
      list.append(el('div', {class: 'item'}, el('b', {text: (row[4] || i + 1) + '.'}), el('div', {}, el('p', {text: row[0], dir: 'auto'}),
        el('ol', {}, ...row[1].map((o, j) => el('li', {}, LETTERS[j] + '. ', el('bdi', {text: o})))))))
    })
    print(el('article', {class: 'paper'}, el('h1', {text: paper.title}),
      el('p', {text: rows.length + ' questions, ' + paper.mins + ' minutes' + (paper.neg ? ', 0.25 deducted for each wrong answer' : '') + '. Mark your answers on a separate sheet, then grade them at adiltajdar4.github.io/pak-india-mcq-prep.'}), list))
  }

  async function cardImage(result) {
    await document.fonts.ready
    const me = profile()
    const sections = Object.entries(result.sections)
    const W = 1200, H = 760 + sections.length * 44
    const c = el('canvas', {width: W, height: H}), x = c.getContext('2d')
    const font = (size, weight = 400) => { x.font = weight + ' ' + size + 'px Archivo, sans-serif' }
    const text = (t, px, py, size, weight, color = '#16232a', align = 'left', max) => { font(size, weight); x.fillStyle = color; x.textAlign = align; x.fillText(t, px, py, max) }
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H)
    x.fillStyle = '#0b6b4f'; x.fillRect(0, 0, W, 96)
    text('Adil Tajdar', 60, 60, 34, 700, '#fff'); text('Result card', W - 60, 60, 28, 500, '#fff', 'right')
    ;[['Student name', me?.name || 'Guest'], ['Student ID', me?.id || 'Not created'], ['Date', date(result.date)], ['Exam', result.title], ['Mode', MODES[result.mode]], ['Result no.', result.id]].forEach(([k, v], i) => {
      const px = i % 2 ? 640 : 60, py = 150 + Math.floor(i / 2) * 76
      text(k, px, py, 20, 400, '#55666e'); text(v, px, py + 32, 27, 600, '#16232a', 'left', 500)
    })
    const tone = result.pass ? '#0b6b4f' : '#b4322f'
    x.strokeStyle = tone; x.lineWidth = 3; x.strokeRect(60, 380, W - 120, 130)
    text(num(result.marks) + ' / ' + result.n, 90, 465, 58, 700, tone)
    text(result.pass ? 'Pass' : 'Fail', W - 90, 440, 42, 700, tone, 'right')
    text(result.pct.toFixed(2) + '%, pass mark ' + result.passmark + '%', W - 90, 482, 23, 400, '#16232a', 'right')
    text('Correct ' + result.correct + '     Wrong ' + result.wrong + '     Blank ' + result.blank + '     Negative marks ' + (result.neg ? '−' + num(result.deducted) : 'off'), 60, 565, 25, 500)
    ;['Section', 'Correct', 'Wrong', 'Blank', 'Marks'].forEach((t, i) => text(t, i ? 640 + i * 125 : 60, 625, 20, 600, '#55666e', i ? 'right' : 'left'))
    sections.forEach(([name, s], i) => {
      const y = 668 + i * 44
      x.fillStyle = '#cfdbd6'; x.fillRect(60, y - 30, W - 120, 1)
      ;[name, s.correct, s.wrong, s.blank, num(s.correct - (result.neg ? s.wrong * PENALTY : 0))].forEach((t, j) => text(String(t), j ? 640 + j * 125 : 60, y, 24, j ? 500 : 400, '#16232a', j ? 'right' : 'left', j ? undefined : 560))
    })
    text('Practice result from adiltajdar4.github.io/pak-india-mcq-prep. Not issued by any exam authority.', 60, H - 34, 19, 400, '#55666e')
    c.toBlob(blob => {
      const url = URL.createObjectURL(blob)
      el('a', {href: url, download: 'result-' + result.id + '.png'}).click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    })
  }

  // ---- Exam runner ----
  // paper: {title, mins, neg, pass}; mode 'exam' hides keys until submit, 'practice' reveals per question.
  let ticker
  function enterRoom() {
    document.getElementById('lobby').hidden = true
    const room = document.getElementById('room')
    room.hidden = false
    return room
  }
  function run(paper, rows, mode, state) {
    clearInterval(ticker)
    const room = enterRoom()
    room.dataset.live = 'yes'
    document.getElementById('resume')?.remove()
    const exam = mode === 'exam'
    const s = state || {answers: {}, flags: {}, index: 0, end: Date.now() + paper.mins * 60000}
    const shown = {}   // practice: questions whose key is visible
    const keep = () => exam && save('prep-active', {paper, rows, ...s})

    const timer = el('b', {id: 'exam-timer', role: 'timer'})
    const progress = el('div', {class: 'bar'}, el('i'))
    const count = el('span', {id: 'exam-count'})
    const palette = el('div', {class: 'palette', role: 'group', 'aria-label': 'Jump to question'})
    const body = el('div', {id: 'exam-body'})
    const box = el('details', {class: 'panel'}, el('summary', {text: 'All questions'}), palette)
    box.open = matchMedia('(min-width:900px)').matches
    rows.forEach((row, i) => palette.append(el('button', {type: 'button', class: 'bubble', text: row[4] || i + 1, onclick: () => go(i)})))

    function finish() {
      clearInterval(ticker)
      if (exam) try { localStorage.removeItem('prep-active') } catch {}
      const result = grade(paper, rows, s.answers, mode)
      record(result)
      report(room, result, () => run(paper, rows, mode))
    }
    function confirmFinish() {
      const blank = rows.length - Object.keys(s.answers).length
      const dialog = el('dialog', {class: 'confirm'}, el('h2', {text: exam ? 'Submit this exam?' : 'Finish practice?'}),
        el('p', {text: blank ? blank + (blank === 1 ? ' question is' : ' questions are') + ' still blank.' : 'You answered every question.'}),
        el('div', {class: 'actions'}, el('button', {class: 'primary', id: 'confirm-submit', text: exam ? 'Submit exam' : 'See result', onclick: () => { dialog.close(); finish() }}), el('button', {text: 'Keep going', onclick: () => dialog.close()})))
      dialog.onclose = () => dialog.remove()
      room.append(dialog)
      dialog.showModal()
    }
    function status() {
      const done = Object.keys(s.answers).length
      count.textContent = done + ' of ' + rows.length + ' answered'
      progress.firstChild.style.width = 100 * done / rows.length + '%'
      palette.childNodes.forEach((b, i) => {
        const flagged = s.flags[i], filled = s.answers[i] !== undefined
        b.className = 'bubble' + (filled ? ' filled' : '') + (flagged ? ' flagged' : '')
        b.setAttribute('aria-current', String(i === s.index))
        b.setAttribute('aria-label', 'Question ' + (rows[i][4] || i + 1) + (filled ? ', answered' : ', blank') + (flagged ? ', marked for review' : ''))
      })
    }
    function choose(choice) {
      const i = s.index
      if (!exam) {
        if (shown[i]) return
        shown[i] = true
        if (choice >= 0) s.answers[i] = choice
      } else if (s.answers[i] === choice) delete s.answers[i]   // tap again to erase
      else s.answers[i] = choice
      keep()
      const focused = document.activeElement?.dataset?.choice
      draw()
      if (focused !== undefined) body.querySelector('[data-choice="' + focused + '"]')?.focus()
    }
    function go(i) { s.index = i; keep(); draw(); body.querySelector('h2').focus({preventScroll: true}) }
    function draw() {
      const i = s.index, [q, options, key, section, n] = rows[i]
      const last = i === rows.length - 1
      const picked = s.answers[i]
      body.replaceChildren(
        el('p', {class: 'meta', text: 'Question ' + (n || i + 1) + ' of ' + rows.length + (section ? ', ' + section : '')}),
        el('h2', {class: 'question', text: q, dir: 'auto', tabindex: '-1'}),
        el('div', {class: 'options'}, ...options.map((text, j) => {
          const state = shown[i] ? (j === key ? 'right' : j === picked ? 'wrong' : '') : ''
          return el('button', {type: 'button', class: (state || (picked === j ? 'picked' : '')) || undefined, 'data-choice': j, 'aria-pressed': String(picked === j), disabled: !!shown[i], onclick: () => choose(j)},
            el('span', {class: 'bubble', text: LETTERS[j]}), el('bdi', {text}))
        })),
        el('p', {class: 'feedback', role: 'status', text: shown[i] ? (picked === undefined ? '' : picked === key ? 'Correct. ' : 'Incorrect. ') + 'Answer: ' + LETTERS[key] : ''}),
        el('div', {class: 'row'},
          el('button', {type: 'button', text: 'Previous', disabled: i === 0, onclick: () => go(i - 1)}),
          exam ? el('button', {type: 'button', id: 'flag', 'aria-pressed': String(!!s.flags[i]), text: s.flags[i] ? 'Marked' : 'Mark for review', onclick: () => { s.flags[i] ? delete s.flags[i] : s.flags[i] = true; keep(); draw() }})
            : el('button', {type: 'button', id: 'reveal', text: 'Show answer', disabled: !!shown[i], onclick: () => choose(-1)}),
          el('button', {type: 'button', class: last ? undefined : 'primary', id: 'forward', text: 'Next', disabled: last, onclick: () => go(i + 1)})))
      status()
    }
    room.replaceChildren(
      el('div', {class: 'exam-head'}, el('h1', {text: paper.title}), exam && timer, el('button', {type: 'button', class: 'primary', id: 'submit-exam', text: exam ? 'Submit exam' : 'Finish', onclick: confirmFinish})),
      el('div', {class: 'exam-progress'}, progress, count),
      el('div', {class: 'exam-grid'}, el('section', {class: 'panel'}, body), box))
    keep()
    draw()
    if (exam) {
      const tick = () => {
        const left = Math.ceil((s.end - Date.now()) / 1000)
        if (left <= 0) { document.querySelector('dialog.confirm')?.close(); return finish() }
        timer.textContent = clock(left)
        timer.classList.toggle('low', left <= 300)
      }
      ticker = setInterval(tick, 500)
      tick()
    }
    scrollTo(0, 0)
  }

  // An unfinished timed exam survives a refresh or a closed tab.
  const active = load('prep-active', null)
  if (active?.rows?.length && document.getElementById('lobby')) {
    const left = Math.ceil((active.end - Date.now()) / 1000)
    const bar = el('div', {id: 'resume', class: 'panel', role: 'status'},
      el('p', {}, el('b', {text: active.paper.title}), left > 0 ? ' is unfinished. ' + clock(left) + ' left.' : ' ran out of time.'),
      el('button', {class: 'primary', text: left > 0 ? 'Resume exam' : 'See result', onclick: () => run(active.paper, active.rows, 'exam', {answers: active.answers, flags: active.flags, index: active.index, end: active.end})}),
      el('button', {text: 'Discard', onclick: () => { localStorage.removeItem('prep-active'); bar.remove() }}))
    document.querySelector('main').prepend(bar)
  }

  return {root, LETTERS, EXAMS, ID, el, load, save, json, shuffle, num, date, profile, history, saveProfile, showProfile, record, grade, report, card, profileForm, print, printPaper, run, enterRoom, MODES}
})()
