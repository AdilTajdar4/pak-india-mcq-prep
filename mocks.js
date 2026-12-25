// Official-pattern mock exams.
(() => {
  const $ = id => document.getElementById(id)
  const subjects = JSON.parse($('catalog').textContent)
  const problem = $('mock-problem')
  let index = []
  async function guard(button, work) {
    button.disabled = true
    problem.textContent = ''
    try { await work() } catch { problem.textContent = 'Could not load the exam. Check your connection, then try again.' }
    button.disabled = false
  }

  $('css-start').onclick = e => guard(e.currentTarget, async () => {
    const id = $('css-subject').value, [name, , files, pass] = subjects[id]
    const rows = (await Promise.all(files.map(([f]) => Prep.json('subjects/' + f)))).flat()
    Prep.run({title: 'CSS ' + name + ' mock', subject: name, mins: 20, neg: false, pass}, Prep.shuffle(rows).slice(0, 20), 'exam')
  })

  for (const kind of ['one-paper', 'mpt']) {
    const set = $(kind + '-set')
    const link = () => { $(kind + '-omr').href = 'omr-grader.html?paper=' + kind + '-' + set.value }
    set.onchange = link
    link()
    const fetchSet = async () => {
      if (!index.length) index = await Prep.json('mocks/index.json')
      const paper = index.find(p => p.id === kind + '-' + set.value)
      const negative = $(kind + '-negative')
      return [{...paper, neg: negative ? negative.checked : false}, await Prep.json(paper.file)]
    }
    $(kind + '-start').onclick = e => guard(e.currentTarget, async () => Prep.run(...await fetchSet(), 'exam'))
    $(kind + '-print').onclick = e => guard(e.currentTarget, async () => Prep.printPaper(...await fetchSet()))
  }
})()
