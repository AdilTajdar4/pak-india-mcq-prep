// OMR grader: bubble, type or paste answers for a past or mock paper, then grade them.
(() => {
  const {el, LETTERS} = Prep
  const $ = id => document.getElementById(id)
  const pick = $('omr-paper'), sheet = $('sheet'), problem = $('omr-problem')
  let papers = [], paper = null, rows = [], marks = {}, request = 0

  // "1A 2C", "1. a, 2-c", "1) B" or a plain run "ACDB-A" where - _ or . is a blank.
  function parse(text, numbers) {
    const found = {}, bad = []
    let rest = text.trim()
    if (!/\d/.test(rest)) {
      const letters = rest.replace(/[\s,;|]+/g, '').toUpperCase()
      ;[...letters].forEach((c, i) => {
        if ('-_.'.includes(c)) return
        if (!LETTERS.includes(c) || i >= numbers.length) bad.push(c)
        else found[numbers[i]] = LETTERS.indexOf(c)
      })
      return {found, bad}
    }
    rest = rest.replace(/(\d+)\s*[.):=\-]*\s*\(?([A-Za-z])\)?(?![A-Za-z])/g, (whole, n, c) => {
      const choice = LETTERS.indexOf(c.toUpperCase())
      if (choice < 0 || !numbers.includes(Number(n))) bad.push(whole.trim())
      else found[n] = choice
      return ' '
    })
    bad.push(...rest.split(/[\s,;|]+/).filter(t => /[A-Za-z0-9]/.test(t)))
    return {found, bad}
  }

  function status() {
    const done = Object.keys(marks).length
    $('omr-count').textContent = done + ' of ' + rows.length + ' marked'
    $('grade').disabled = $('clear').disabled = !done
  }
  function paint(i) {
    const line = sheet.children[i]
    line.querySelectorAll('input').forEach((input, j) => { input.checked = marks[i] === j })
  }
  function mark(i, choice) {
    if (choice === null || marks[i] === choice) delete marks[i]
    else marks[i] = choice
    paint(i)
    status()
  }
  function focusRow(i) {
    const line = sheet.children[Math.max(0, Math.min(i, rows.length - 1))]
    ;(line.querySelector('input:checked') || line.querySelector('input')).focus()
  }

  function draw() {
    sheet.replaceChildren(...rows.map((row, i) => {
      const n = row[4] || i + 1
      const choices = row[1].length || 4
      return el('div', {class: 'line', role: 'radiogroup', 'aria-label': 'Question ' + n, 'data-row': i}, el('b', {text: n}),
        ...Array.from({length: choices}, (_, j) => el('label', {class: 'bubble'},
          el('input', {type: 'radio', name: 'q' + i, value: j, 'aria-label': 'Question ' + n + ', ' + LETTERS[j]}), el('span', {text: LETTERS[j]}))))
    }))
    status()
  }
  sheet.addEventListener('click', e => {
    if (e.target.tagName !== 'INPUT') return
    const i = Number(e.target.closest('.line').dataset.row), choice = Number(e.target.value)
    // e.detail is 0 for arrow keys, which move the choice and must not erase it.
    if (e.detail === 0 && marks[i] === choice) return
    mark(i, choice)
  })
  sheet.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const line = e.target.closest('.line')
    if (!line) return
    const i = Number(line.dataset.row)
    let choice = LETTERS.indexOf(e.key.toUpperCase())
    if (e.key.length !== 1) choice = -1
    if (choice < 0 && '1234'.includes(e.key)) choice = Number(e.key) - 1
    if (choice >= 0) {
      if (choice < line.querySelectorAll('input').length) { marks[i] = choice; paint(i); status(); focusRow(i + 1) }
    } else if (e.key === 'Backspace') { mark(i, null); focusRow(i - 1) }
    else if (e.key === ' ' || e.key === '0') { mark(i, null); focusRow(i + 1) }
    else return
    e.preventDefault()
  })

  async function choose(id) {
    const turn = ++request
    paper = papers.find(p => p.id === id) || null
    $('omr-work').hidden = $('omr-print').hidden = $('omr-note').hidden = true
    problem.textContent = ''
    if (!paper) return
    try {
      const data = await Prep.json(paper.file)
      if (turn !== request) return
      rows = data
    } catch {
      problem.textContent = 'Could not load this paper. Check your connection, then choose it again.'
      return
    }
    marks = {}
    $('paste').value = ''
    $('paste-note').textContent = ''
    $('omr-note').textContent = paper.note || ''
    $('omr-note').hidden = !paper.note
    $('negative').checked = !!paper.neg
    $('omr-print').hidden = !!paper.keyonly
    $('omr-work').hidden = false
    draw()
  }

  $('apply').onclick = () => {
    const numbers = rows.map((r, i) => r[4] || i + 1)
    const {found, bad} = parse($('paste').value, numbers)
    let n = 0
    numbers.forEach((number, i) => {
      if (found[number] === undefined) return
      if (found[number] >= (rows[i][1].length || 4)) return bad.push(number + LETTERS[found[number]])
      marks[i] = found[number]; paint(i); n++
    })
    status()
    $('paste-note').textContent = n + (n === 1 ? ' answer' : ' answers') + ' filled in.' + (bad.length ? ' Not used: ' + bad.slice(0, 12).join(', ') + (bad.length > 12 ? ' and ' + (bad.length - 12) + ' more' : '') + '.' : '')
  }
  $('clear').onclick = () => { marks = {}; rows.forEach((_, i) => paint(i)); status() }
  $('omr-print').onclick = () => Prep.printPaper({...paper, neg: $('negative').checked}, rows)
  $('grade').onclick = () => {
    const result = Prep.grade({...paper, neg: $('negative').checked}, rows, marks, 'omr')
    Prep.record(result)
    Prep.report(Prep.enterRoom(), result, () => {
      $('room').hidden = true
      $('lobby').hidden = false
      scrollTo(0, 0)
    })
  }

  // The photo is only shown on this page. It is never uploaded.
  let url, turn = 0
  const photo = $('photo'), image = $('photo-image')
  const view = () => { image.style.width = $('zoom').value + '%'; image.style.rotate = turn * 90 + 'deg' }
  photo.onchange = () => {
    if (url) URL.revokeObjectURL(url)
    const file = photo.files[0]
    $('photo-view').hidden = !file
    $('photo-note').textContent = ''
    $('omr-work').classList.toggle('with-photo', !!file)
    if (!file) return
    image.src = url = URL.createObjectURL(file)
    turn = 0
    $('zoom').value = 100
    view()
  }
  image.onerror = () => {
    $('photo-view').hidden = true
    $('omr-work').classList.remove('with-photo')
    $('photo-note').textContent = 'This file cannot be shown. Choose a JPG, PNG or WebP photo.'
  }
  $('zoom').oninput = view
  $('rotate').onclick = () => { turn = (turn + 1) % 4; view() }

  pick.onchange = () => choose(pick.value)
  Promise.all([Prep.json('past-papers/index.json'), Prep.json('mocks/index.json')]).then(([past, mocks]) => {
    papers = [...mocks, ...past]
    const groups = [['Mock papers', mocks], ...['CSS MPT', 'PMS', 'CSS'].map(x => [x + ' past papers', past.filter(p => p.exam === x)])]
    for (const [label, list] of groups) pick.append(el('optgroup', {label}, ...list.map(p => el('option', {value: p.id, text: p.title + ' (' + p.n + ')'}))))
    const id = new URLSearchParams(location.search).get('paper')
    if (id && papers.some(p => p.id === id)) { pick.value = id; choose(id) }
  }).catch(() => { problem.textContent = 'Could not load the paper list. Check your connection, then reload the page.' })
})()
