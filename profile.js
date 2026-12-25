// Student profile: ID, attempt history, backup.
(() => {
  const {el} = Prep
  const $ = id => document.getElementById(id)

  function draw() {
    const me = Prep.profile(), list = Prep.history()
    $('id-slot').replaceChildren(me ? el('div', {class: 'id-card'}, el('span', {text: me.exam + ' candidate'}), el('b', {text: me.name, dir: 'auto'}), el('strong', {text: me.id})) : el('p', {text: 'Create a Student ID to put your name on result cards.'}))
    $('form-slot').replaceChildren(Prep.profileForm(draw, me ? 'Edit profile' : 'Create your Student ID'))
    const scored = list.filter(r => r.mode !== 'practice')
    const stat = (k, v) => el('div', {}, el('dt', {text: k}), el('dd', {text: v}))
    $('totals').replaceChildren(stat('Attempts', String(list.length)),
      stat('Average score', scored.length ? (scored.reduce((a, r) => a + r.pct, 0) / scored.length).toFixed(1).replace('-', '−') + '%' : 'None yet'),
      stat('Best score', scored.length ? Math.max(...scored.map(r => r.pct)).toFixed(1).replace('-', '−') + '%' : 'None yet'),
      stat('Exams passed', scored.filter(r => r.pass).length + ' of ' + scored.length))
    $('attempts').replaceChildren(...list.map(r => el('tr', {}, el('td', {text: Prep.date(r.date)}), el('th', {scope: 'row', text: r.title}), el('td', {text: Prep.MODES[r.mode]}),
      el('td', {text: Prep.num(r.marks) + ' / ' + r.n}), el('td', {text: r.pct.toFixed(1).replace('-', '−') + '%'}), el('td', {class: r.pass ? 'pass' : 'fail', text: r.pass ? 'Pass' : 'Fail'}),
      el('td', {}, el('button', {text: 'Open', type: 'button', 'aria-label': 'Open result for ' + r.title, onclick: () => Prep.report(Prep.enterRoom(), r)})))))
    $('history-table').hidden = !list.length
    $('history-empty').hidden = !!list.length
  }

  $('export').onclick = () => {
    const data = {app: 'pak-india-mcq-prep', version: 1, exported: new Date().toISOString(), profile: Prep.profile(), history: Prep.history(), bookmarks: Prep.load('prep-bookmarks', {})}
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], {type: 'application/json'}))
    el('a', {href: url, download: 'prep-backup-' + (data.profile?.id || 'guest') + '.json'}).click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    $('backup-note').textContent = 'Backup saved to your downloads.'
  }

  const count = v => Number.isInteger(v) && v >= 0
  const goodSections = s => s && typeof s === 'object' && Object.values(s).every(x => x && [x.correct, x.wrong, x.blank].every(count))
  const goodReview = v => v === undefined || Array.isArray(v) && v.every(x => Array.isArray(x) && x.length === 5 && typeof x[1] === 'string' && Array.isArray(x[2]))
  const goodResult = r => r && typeof r.id === 'string' && typeof r.title === 'string' && Object.hasOwn(Prep.MODES, r.mode) && [r.n, r.correct, r.wrong, r.blank].every(count)
    && [r.date, r.marks, r.pct, r.passmark, r.deducted].every(Number.isFinite) && goodSections(r.sections) && goodReview(r.review)
  const goodProfile = p => p === null || p && typeof p.name === 'string' && p.name.trim() && p.name.length <= 60 && Prep.EXAMS.includes(p.exam) && Prep.ID.test(p.id)

  $('import').onchange = async e => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    let data
    try { data = JSON.parse(await file.text()) } catch {}
    if (data?.app !== 'pak-india-mcq-prep' || !goodProfile(data.profile) || !Array.isArray(data.history) || !data.history.every(goodResult)) {
      $('backup-note').textContent = 'That file is not a valid backup from this site. Nothing was changed.'
      return
    }
    const mine = Prep.history(), ids = new Set(mine.map(r => r.id))
    const merged = [...mine, ...data.history.filter(r => !ids.has(r.id))].sort((a, b) => b.date - a.date)
    if (data.profile && Prep.profile() && Prep.profile().id !== data.profile.id && !confirm('Replace ' + Prep.profile().id + ' with ' + data.profile.id + '? Results from both will be kept.')) return
    const bookmarks = data.bookmarks && typeof data.bookmarks === 'object' ? Object.fromEntries(Object.entries(data.bookmarks).filter(([, r]) => Array.isArray(r) && typeof r[0] === 'string' && Array.isArray(r[1]) && count(r[2]))) : {}
    const ok = Prep.save('prep-history', merged) && Prep.save('prep-bookmarks', {...Prep.load('prep-bookmarks', {}), ...bookmarks}) && (!data.profile || Prep.save('prep-profile', data.profile))
    Prep.showProfile()
    draw()
    $('backup-note').textContent = ok ? 'Backup restored. ' + (merged.length - mine.length) + ' results added.' : 'This browser has no storage space left. Some data was not restored.'
  }
  $('erase').onclick = () => {
    if (!confirm('Delete your Student ID, results and bookmarks from this browser? Export a backup first if you may need them.')) return
    for (const key of ['prep-profile', 'prep-history', 'prep-bookmarks', 'prep-active']) localStorage.removeItem(key)
    Prep.showProfile()
    draw()
    $('backup-note').textContent = 'Everything was deleted from this browser.'
  }
  draw()
})()
