// Past papers page: filter the archive, or open one paper from ?paper=<id>.
(() => {
  const {el} = Prep
  const query = new URLSearchParams(location.search)
  const $ = id => document.getElementById(id)

  function filter() {
    const group = $('f-exam').value, year = $('f-year').value, text = $('f-subject').value.trim().toLowerCase()
    let papers = 0
    for (const row of document.querySelectorAll('.archive-row')) {
      let visible = 0
      const match = (!group || row.dataset.group === group) && row.dataset.subject.includes(text)
      for (const chip of row.querySelectorAll('a')) {
        chip.hidden = !match || !!year && chip.dataset.year !== year
        if (!chip.hidden) { visible++; if (!('key' in chip.dataset)) papers++ }
      }
      row.hidden = !visible
    }
    for (const block of document.querySelectorAll('.archive-group')) block.hidden = !block.querySelector('.archive-row:not([hidden])')
    $('f-count').textContent = papers ? papers + (papers === 1 ? ' paper' : ' papers') : 'No paper matches. Choose another year or clear the subject.'
  }

  async function open(id) {
    const room = Prep.enterRoom()
    const back = el('a', {href: 'past-papers.html', class: 'back', text: 'All past papers'})
    room.replaceChildren(el('p', {text: 'Loading paper…', role: 'status'}))
    let paper, rows
    try {
      paper = (await Prep.json('past-papers/index.json')).find(p => p.id === id)
      if (paper) rows = await Prep.json(paper.file)
    } catch {
      if (room.dataset.live) return
      return room.replaceChildren(back, el('h1', {text: 'Could not load this paper'}), el('p', {text: 'Check your connection, then reload the page.'}))
    }
    if (room.dataset.live) return   // an unfinished exam was resumed while this loaded
    if (!paper) return room.replaceChildren(back, el('h1', {text: 'Paper not found'}), el('p', {text: 'This link does not match a paper in the archive.'}))
    document.title = paper.title + ' past paper | Adil Tajdar'
    const negative = el('input', {type: 'checkbox', id: 'negative'})
    const setup = () => ({...paper, neg: negative.checked})
    const fact = (k, v) => el('div', {}, el('dt', {text: k}), el('dd', {}, v))
    room.replaceChildren(back, el('h1', {text: paper.title}),
      paper.note && el('p', {class: 'notice', text: paper.note}) || '',
      el('dl', {class: 'facts'}, fact('Questions', String(paper.n)), fact('Time', paper.mins + ' minutes'), fact('Pass mark', paper.pass + '%'),
        fact('Source', el('a', {href: paper.source, rel: 'nofollow noopener', target: '_blank', text: new URL(paper.source).hostname}))),
      paper.keyonly ? '' : el('label', {class: 'check'}, negative, 'Deduct 0.25 for each wrong answer'),
      el('div', {class: 'actions'},
        ...paper.keyonly ? [] : [
          el('button', {class: 'primary', id: 'start-exam', text: 'Start timed exam', onclick: () => Prep.run(setup(), rows, 'exam')}),
          el('button', {id: 'start-practice', text: 'Practise untimed', onclick: () => Prep.run(setup(), rows, 'practice')}),
          el('button', {id: 'print-paper', text: 'Print question paper', onclick: () => Prep.printPaper(setup(), rows)})],
        el('a', {class: 'button', href: 'omr-grader.html?paper=' + id, text: 'Grade my answer sheet'})))
  }

  for (const id of ['f-exam', 'f-year']) $(id).onchange = filter
  $('f-subject').oninput = filter
  const want = query.get('exam')
  if (want && [...$('f-exam').options].some(o => o.value === want)) $('f-exam').value = want
  filter()
  if (query.get('paper')) open(query.get('paper'))
})()
