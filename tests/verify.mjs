// Full check: data, links, every page on desktop and mobile, and each exam flow.
// Run: npm test (all parts in parallel), or node tests/verify.mjs <part>
//   (Playwright from NODE_PATH or node_modules, Chrome via CHROME_PATH)
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {readFile, readdir, stat, writeFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'
import assert from 'node:assert/strict'

const PARTS = ['data', 'desktop', 'mobile', 'subjects', 'papers-0', 'papers-1', 'papers-2', 'flows', 'subjective']
const part = process.argv[2]
if (!part) {
  const started = Date.now()
  const codes = await Promise.all(PARTS.map(name => new Promise(done => {
    let out = ''
    const child = spawn(process.execPath, [process.argv[1], name])
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { out += d })
    child.on('close', code => { console.log(`[${name}] ${code ? 'FAILED' : 'passed'}\n${out.trim()}`); done(code) })
  })))
  const failed = codes.filter(Boolean).length
  console.log(failed ? `${failed} of ${PARTS.length} parts FAILED` : `ALL ${PARTS.length} PARTS PASSED in ${Math.round((Date.now() - started) / 1000)}s`)
  process.exit(failed ? 1 : 0)
}
assert(PARTS.includes(part), 'Unknown part ' + part)
const {chromium} = createRequire(import.meta.url)('playwright')
const prefix = '/pak-india-mcq-prep/'
const read = async f => JSON.parse(await readFile(f, 'utf8'))
const types = {html: 'text/html', svg: 'image/svg+xml', js: 'text/javascript', css: 'text/css', json: 'application/json', woff2: 'font/woff2'}
const LEAK = /\b(?:ans|answers?|solution|explanation)\s*[:=]|correct answer|answer is|[✓✔✅]/i

// ---- Data ----
if (part === 'data') for (const f of await readdir('.', {recursive: true})) if (!/^(node_modules|\.git)\b/.test(f)) assert((await stat(f)).size < 10_000_000, f)
const catalog = JSON.parse((await readFile('index.html', 'utf8')).match(/id="catalog" type="application\/json">(.*?)<\/script>/)[1])
const papers = await read('data/past-papers/index.json'), mocks = await read('data/mocks/index.json')
const real = papers.filter(p => !p.keyonly)
if (part === 'data') {
let total = 0
for (const [label, count, parts] of Object.values(catalog)) {
  assert(count >= 20, label)
  const bins = [0, 0, 0, 0]
  for (const [file, n] of parts) {
    const data = await read('data/subjects/' + file)
    assert.equal(data.length, n)
    for (const [q, options, key] of data) {
      assert(!LEAK.test(q), q)
      assert.equal(new Set(options).size, 4)
      bins[key]++
    }
  }
  assert.equal(bins.reduce((a, b) => a + b), count, label)
  assert(Math.max(...bins) - Math.min(...bins) <= 1, label)
  total += count
}
assert.equal(total, 110251)
assert.equal(Object.keys(catalog).length, 71)
assert.equal(new Set([...papers, ...mocks].map(p => p.id)).size, papers.length + mocks.length)
let questions = 0
for (const p of [...papers, ...mocks]) {
  const rows = await read('data/' + p.file)
  assert.equal(rows.length, p.n, p.id)
  assert.equal(new Set(rows.map(r => r[4])).size, p.n, p.id + ' numbering')
  if (p.keyonly) { assert(rows.every(r => r[2] >= 0 && r[2] < 4)); continue }
  const seen = new Set()
  for (const [q, options, key, section] of rows) {
    assert(q && section && options.length >= 3 && options.length <= 4 && Number.isInteger(key) && key >= 0 && key < options.length, p.id + ': ' + q)
    assert.equal(new Set(options.map(o => o.toLowerCase())).size, options.length, p.id + ': ' + q)
    assert(![q, ...options].some(t => LEAK.test(t) || /^none of these\W+\w/i.test(t)), p.id + ': ' + q)
    seen.add(q + JSON.stringify([...options].sort()))
  }
  assert.equal(seen.size, rows.length, p.id + ' duplicates')
  if (!mocks.includes(p)) questions += rows.length
}
console.log(`data: ${total} MCQs, ${Object.keys(catalog).length} subjects, ${real.length} past papers, ${questions} past-paper questions, ${real.filter(p => p.n === p.official).length} complete, ${mocks.length} mocks`)
process.exit(0)
}

// ---- Browser ----
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.slice(prefix.length).split('?')[0]) || 'index.html'
  try {
    assert(req.url.startsWith(prefix) && !path.includes('..'))
    const data = await readFile(path)
    res.setHeader('Content-Type', types[path.split('.').pop()] + '; charset=utf-8')
    res.end(data)
  } catch { res.writeHead(404).end() }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const origin = 'http://127.0.0.1:' + server.address().port, base = origin + prefix
const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || (existsSync('/opt/google/chrome/chrome') ? '/opt/google/chrome/chrome' : undefined), args: ['--no-sandbox']})
const PAGES = ['', 'subjective.html', ...(await readdir('exams')).map(f => 'exams/' + f)]
const PRACTICE = ['', 'exams/css.html', 'exams/pms.html', 'exams/ppsc-fpsc-nts.html', 'exams/upsc-ssc.html']
const errors = [], links = new Set()
const sitemap = await readFile('sitemap.xml', 'utf8')
assert.equal(sitemap.match(/<loc>/g).length, PAGES.length)
for (const p of PAGES) assert(sitemap.includes(`<loc>https://adiltajdar4.github.io${prefix}${p}</loc>`), p)

async function open(viewport, options = {}) {
  const context = await browser.newContext({viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...options})
  const page = await context.newPage()
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()) })
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => { if (!r.ok()) errors.push(r.status() + ' ' + r.url()) })
  page.on('request', r => { if (!r.url().startsWith(origin) && !/^(blob|data):/.test(r.url())) errors.push('external request ' + r.url()) })
  return page
}
const fits = async (page, where) => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where + ' scrolls sideways')
const hidden = async (page, where) => {
  assert.equal(await page.locator('.right, .wrong').count(), 0, where)
  assert.equal(await page.locator('.feedback').allTextContents().then(t => t.join('')), '', where)
  assert.doesNotMatch(await page.innerText('main'), /Answer: [A-D]|Correct answer:/, where)
}
async function submit(page) { await page.click('#submit-exam'); await page.click('#confirm-submit'); await page.waitForSelector('.result-card') }
const count = async (page, label) => page.locator('.counts div', {has: page.locator('dt', {hasText: new RegExp('^' + label + '$')})}).locator('dd').textContent()

async function checkPractice() {
  const page = await open({width: 1200, height: 900})
  // Subject practice lists misses in run order, including both ways to skip.
  const options = ['One', 'Two', 'Three', 'Four']
  const practice = ['Wrong', 'Right', 'Passed', 'Revealed'].map((q, i) => [q, options, i])
  const route = '**/data/subjects/general-knowledge.json'
  await page.route(route, r => r.fulfill({json: practice}))
  await page.goto(base)
  await page.click('#options button:nth-child(3)')
  await page.click('#next')
  await page.click('#options button:nth-child(2)')
  await page.click('#next')
  await page.click('#next')
  await hidden(page, 'subject practice before reveal')
  const misses = page.locator('#results .review .item')
  assert.equal(await misses.count(), 0)
  await page.click('#show')
  await page.click('#next')
  assert.deepEqual(await misses.locator('.q').allTextContents(), ['Wrong', 'Passed', 'Revealed'])
  assert.deepEqual(await misses.locator('.yours').allTextContents(), ['Your answer: C. Three', 'Your answer: Skipped', 'Your answer: Skipped'])
  assert.deepEqual(await misses.locator('.key').allTextContents(), ['Correct answer: A. One', 'Correct answer: C. Three', 'Correct answer: D. Four'])
  await page.click('#results button')
  await page.waitForSelector('#options button')
  assert.equal(await misses.count(), 0)
  for (let i = 0; i < practice.length; i++) await page.click('#next')
  assert.equal(await misses.count(), practice.length)
  await page.context().close()
}

try {
  for (const [size, viewport] of [['desktop', {width: 1360, height: 900}], ['mobile', {width: 360, height: 760}]].filter(x => x[0] === part)) {
    const page = await open(viewport)
    for (const path of PAGES) {
      const where = size + ' ' + (path || 'home')
      await page.goto(base + path)
      if (PRACTICE.includes(path)) await page.waitForSelector('#options button')
      else await page.waitForLoadState('networkidle')
      await fits(page, where)
      await hidden(page, where)
      assert.equal(await page.locator('.ad[hidden]:empty').count(), 2, where + ' ad slots')
      assert.equal(await page.locator('script[src*="adsbygoogle"]').count(), 0)
      for (const href of ['https://github.com/AdilTajdar4', 'https://adiltajdar4.github.io/']) assert(await page.locator(`a[href="${href}"]`).count(), where + ' branding')
      assert.equal(await page.locator('h1:visible').count(), 1, where)
      for (const href of await page.locator('a').evaluateAll(a => a.map(x => x.href))) links.add(href)
      // Theme: both modes render, the choice survives a reload.
      const paper = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--paper').trim())
      const before = await paper()
      await page.click('#theme')
      const after = await paper()
      assert.notEqual(before, after)
      await page.reload()
      assert.equal(await paper(), after)
      await page.click('#theme')
    }
    for (const path of PRACTICE) {
      const where = size + ' practice ' + (path || 'home')
      await page.goto(base + path)
      await page.waitForSelector('#options button')
      await hidden(page, where)
      await page.click('#show')
      await page.waitForSelector('#options .right')
      await page.click('#next')
      await hidden(page, where)
      await page.click('#options button')
      await page.waitForSelector('#options .right')
      await page.click('#share')
      await page.click('#content button')
      await page.waitForSelector('text=Copied!')
      await page.click('#close')
      if (path) {
        const guide = await page.locator('.guide a').evaluateAll(a => a.map(x => x.getAttribute('href')))
        assert.deepEqual(guide, await page.locator('#subject option').evaluateAll(o => o.map(x => '?subject=' + x.value + '#practice')))
      } else {
        await page.click('#save')
        await page.reload()
        await page.click('#saved')
        await page.click('#content button')
        assert.equal(await page.getAttribute('#save', 'aria-pressed'), 'true')
      }
      for (const n of path ? [20] : [20, 50, 100]) {
        await page.goto(base + path)
        await page.click('#mock')
        await page.selectOption('#length', String(n))
        await page.click('#start')
        await page.waitForSelector('#exam-timer')
        assert.equal(await page.locator('.palette button').count(), n)
        await page.click('[data-choice="0"]')
        await hidden(page, where + ' timed')
        await submit(page)
        assert.equal(await count(page, 'Blank'), String(n - 1))
      }
    }
    console.log(size, 'pages passed')
    await page.context().close()
  }

  // Every subject opens; every past paper and mock opens and starts with its key hidden.
  const page = await open({width: 1200, height: 900})
  if (part === 'subjects') await page.goto(base)
  if (part === 'subjects') for (const id of Object.keys(catalog)) {
    await page.selectOption('#subject', id)
    await page.waitForFunction(n => document.querySelector('#number').textContent.endsWith(' of ' + n) && !document.querySelector('#quiz').hidden, catalog[id][1].toLocaleString('en-US'))
    await hidden(page, id)
  }
  const shard = part.startsWith('papers-') ? papers.filter((_, i) => i % 3 === Number(part.at(-1))) : []
  for (const p of shard) {
    await page.goto(base + 'exams/past-papers.html?paper=' + p.id)
    await page.waitForSelector('#room h1')
    await page.waitForSelector('.facts')
    assert.equal(await page.textContent('#room h1'), p.title)
    if (p.keyonly) { assert.equal(await page.locator('#start-exam').count(), 0); continue }
    await page.click('#start-exam')
    await page.waitForSelector('#exam-body .options button')
    assert.equal(await page.locator('.palette button').count(), p.n)
    await hidden(page, p.id)
    await page.evaluate(() => localStorage.clear())
  }
  if (shard.length) console.log(shard.length, 'archive entries opened')

  if (part === 'flows') {
  await checkPractice()

  // Exact marks: answer from the key and compare with hand-computed totals.
  const mpt = papers.find(p => p.id === 'css-mpt-2024'), rows = await read('data/' + mpt.file)
  await page.goto(base + 'exams/past-papers.html?paper=' + mpt.id)
  await page.check('#negative')
  await page.click('#start-exam')
  for (let i = 0; i < 100; i++) {   // 70 right, 25 wrong, 5 skipped
    const key = rows[i][2]
    if (i < 70) await page.click(`[data-choice="${key}"]`)
    else if (i < 95) await page.click(`[data-choice="${(key + 1) % 4}"]`)
    await page.click('#forward')
  }
  await hidden(page, 'timed exam in progress')
  await page.reload()   // an interrupted exam resumes with its answers
  await page.click('text=Resume exam')
  assert.equal(await page.textContent('#exam-count'), '95 of 200 answered')
  await submit(page)
  assert.equal(await count(page, 'Correct'), '+70')
  assert.equal(await count(page, 'Wrong'), '25')
  assert.equal(await count(page, 'Blank'), '105')
  assert.equal(await count(page, 'Negative marks'), '−6.25')
  assert.equal(await count(page, 'Total marks'), '63.75')
  assert.match(await page.innerText('.verdict'), /63\.75 \/ 200[\s\S]*Fail[\s\S]*31\.88%/)
  const sections = await page.locator('.result-card tbody tr').evaluateAll(r => r.map(x => [...x.cells].map(c => c.textContent)))
  assert.equal(sections.length, new Set(rows.map(r => r[3])).size)
  assert.equal(sections.reduce((a, r) => a + Number(r[1]), 0), 200)
  assert.equal(sections.reduce((a, r) => a + Number(r[5].replace('−', '-')), 0), 63.75)
  assert.equal(await page.locator('.review .item').count(), 25)
  // The card takes a name, prints, and downloads.
  await page.fill('#student-name', 'Test <b>Student</b>')
  await page.selectOption('#student-exam', 'PMS')
  await page.click('text=Create Student ID')
  const id = await page.textContent('#me')
  assert.match(id, /^PK-PMS-[A-Z2-9]{4}$/)
  const card = await page.innerText('.result-card')
  for (const text of ['Test <b>Student</b>', id, 'CSS MPT 2024', '63.75']) assert(card.includes(text), text)
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('#print')?.innerText } })
  await page.click('#print-card')
  assert((await page.evaluate(() => window.printed)).includes(id))
  await page.emulateMedia({media: 'print'})
  assert.equal(await page.locator('header.site').isVisible(), false)
  assert.equal(await page.locator('#print .result-card').isVisible(), true)
  await page.pdf({path: tmpdir() + '/result-card.pdf', printBackground: true})
  await page.emulateMedia({media: 'screen'})
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
  assert.equal(await page.locator('#print').count(), 0)
  let [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-card')])
  assert.match(download.suggestedFilename(), /^result-R\w+\.png$/)
  await download.saveAs(tmpdir() + '/result-card.png')
  console.log('exact marks, resume, result card passed')

  // Practice mode reveals only on request.
  await page.goto(base + 'exams/past-papers.html?paper=css-criminology-2025')
  await page.click('#start-practice')
  await hidden(page, 'practice')
  await page.click('#reveal')
  assert.equal(await page.locator('.right').count(), 1)
  await page.click('#forward')
  await hidden(page, 'practice next')
  await page.click('[data-choice="0"]')
  assert.equal(await page.locator('.right').count(), 1)
  await submit(page)
  // The printed question paper carries no key.
  await page.goto(base + 'exams/past-papers.html?paper=css-criminology-2025')
  await page.evaluate(() => { window.print = () => {} })
  await page.click('#print-paper')
  assert.equal(await page.locator('#print .item').count(), 20)
  assert.doesNotMatch(await page.locator('#print').textContent(), /correct|answer:/i)
  assert.equal(await page.locator('#print .right').count(), 0)
  // Filters
  await page.goto(base + 'exams/past-papers.html?exam=PMS')
  assert.equal(await page.textContent('#f-count'), real.filter(p => p.exam === 'PMS').length + ' papers')
  await page.selectOption('#f-exam', '')
  await page.fill('#f-subject', 'criminology')
  await page.selectOption('#f-year', '2025')
  assert.equal(await page.locator('.archive-row a:visible').count(), 1)
  assert.equal(await page.textContent('#f-count'), '1 paper')

  // Official mock patterns, including time running out.
  await page.goto(base + 'exams/mock-exams.html')
  for (const [start, n, minutes, neg] of [['#one-paper-start', 100, 90, true], ['#mpt-start', 100, 100, false], ['#css-start', 20, 20, false]]) {
    await page.goto(base + 'exams/mock-exams.html')
    await page.click(start)
    await page.waitForSelector('#exam-timer')
    assert.equal(await page.locator('.palette button').count(), n)
    const active = await page.evaluate(() => JSON.parse(localStorage.getItem('prep-active')))
    assert.equal(active.paper.mins, minutes)
    assert.equal(active.paper.neg, neg)
    assert(Math.abs(active.end - Date.now() - minutes * 60000) < 5000)
    const wrong = await page.evaluate(() => { const r = JSON.parse(localStorage.getItem('prep-active')).rows[0]; return (r[2] + 1) % 4 })
    await page.click(`[data-choice="${wrong}"]`)
    await page.evaluate(() => { const a = JSON.parse(localStorage.getItem('prep-active')); a.end = Date.now() - 1; localStorage.setItem('prep-active', JSON.stringify(a)) })
    await page.reload()
    await page.click('text=See result')
    await page.waitForSelector('.result-card')
    assert.equal(await count(page, 'Total marks'), neg ? '−0.25' : '0')
    assert.equal(await count(page, 'Negative marks'), neg ? '−0.25' : 'Off')
  }
  console.log('official mock patterns passed')

  // OMR grader: tap, keyboard, numbered paste, plain paste, photo, grade.
  const omrRows = await read('data/mocks/one-paper-3.json')
  await page.goto(base + 'exams/omr-grader.html?paper=one-paper-3')
  await page.waitForSelector('.line')
  assert.equal(await page.locator('.line').count(), 100)
  const marked = () => page.textContent('#omr-count')
  const bubble = (row, j) => page.locator('.line').nth(row).locator('input').nth(j)
  await bubble(0, 1).click()
  assert.equal(await marked(), '1 of 100 marked')
  await bubble(0, 1).click()
  assert.equal(await marked(), '0 of 100 marked')
  await bubble(0, 0).focus()
  for (const k of ['a', 'B', '3', ' ', 'd']) await page.keyboard.press(k === ' ' ? 'Space' : k)
  assert.equal(await marked(), '4 of 100 marked')
  assert.deepEqual(await page.locator('.line input:checked').evaluateAll(x => x.map(i => i.name + i.value)), ['q00', 'q11', 'q22', 'q43'])
  await page.click('#clear')
  await page.fill('#paste', '1A 2-c, 3. D 4) b (5)A 101A 7E junk')
  await page.click('#apply')
  assert.equal(await marked(), '5 of 100 marked')
  assert.match(await page.textContent('#paste-note'), /5 answers filled in\. Not used: .*101A.*7E.*junk/)
  await page.click('#clear')
  await page.fill('#paste', 'AB-D C')
  await page.click('#apply')
  assert.deepEqual(await page.locator('.line input:checked').evaluateAll(x => x.map(i => i.name + i.value)), ['q00', 'q11', 'q33', 'q42'])
  await page.click('#clear')
  // 60 right, 30 wrong, 10 blank with -0.25 = 52.5
  await page.fill('#paste', omrRows.slice(0, 90).map((r, i) => r[4] + 'ABCD'[(r[2] + (i < 60 ? 0 : 1)) % 4]).join(' '))
  await page.click('#apply')
  await page.setInputFiles('#photo', {name: 'sheet.png', mimeType: 'image/png', buffer: await page.screenshot()})
  await page.waitForFunction(() => document.querySelector('#photo-image').naturalWidth > 0)
  assert(await page.isVisible('#photo-view'))
  await page.click('#rotate')
  assert(await page.isChecked('#negative'))
  await page.click('#grade')
  assert.equal(await count(page, 'Total marks'), '52.5')
  assert.match(await page.innerText('.verdict'), /Pass[\s\S]*52\.50%/)
  assert((await page.innerText('.result-card')).includes(id))
  // Letter-only key for a printed paper
  await page.goto(base + 'exams/omr-grader.html?paper=pms-kpk-2026-key')
  await page.waitForSelector('.line')
  assert.equal(await page.locator('.line').count(), 97)
  await page.fill('#paste', '1B 2B 3A')
  await page.click('#apply')
  await page.click('#grade')
  assert.equal(await count(page, 'Total marks'), '2')
  console.log('OMR grader passed')

  // Profile: history, average, export, wipe, bad import, import.
  await page.goto(base + 'exams/profile.html')
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('prep-history')))
  assert.equal(await page.locator('#attempts tr').count(), stored.length)
  const scored = stored.filter(r => r.mode !== 'practice')
  const average = (scored.reduce((a, r) => a + r.pct, 0) / scored.length).toFixed(1) + '%'
  assert((await page.innerText('#totals')).includes(average))
  await page.click('#attempts button')
  await page.waitForSelector('.result-card')
  await page.goto(base + 'exams/profile.html')
  ;[download] = await Promise.all([page.waitForEvent('download'), page.click('#export')])
  assert.equal(download.suggestedFilename(), `prep-backup-${id}.json`)
  const backup = tmpdir() + '/prep-backup.json'
  await download.saveAs(backup)
  page.on('dialog', d => d.accept())
  await page.click('#erase')
  assert.equal(await page.textContent('#me'), 'Student ID')
  assert.equal(await page.locator('#attempts tr').count(), 0)
  await writeFile(tmpdir() + '/bad.json', '{"app":"pak-india-mcq-prep","profile":{"name":"x"},"history":[]}')
  await page.setInputFiles('#import', tmpdir() + '/bad.json')
  await page.waitForSelector('text=not a valid backup')
  await page.setInputFiles('#import', backup)
  await page.waitForSelector('text=Backup restored')
  assert.equal(await page.textContent('#me'), id)
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('prep-history'))), stored)
  console.log('profile and backup passed')

  // Mobile layouts of the interactive screens
  const phone = await open({width: 360, height: 760}, {hasTouch: true, isMobile: true})
  await phone.goto(base + 'exams/past-papers.html?paper=css-mpt-2026')
  await phone.click('#start-exam')
  await fits(phone, 'mobile exam')
  await phone.tap('[data-choice="2"]')
  await submit(phone)
  await fits(phone, 'mobile result')
  await phone.goto(base + 'exams/omr-grader.html?paper=mpt-1')
  await phone.waitForSelector('.line')
  await fits(phone, 'mobile OMR')
  await phone.locator('.line').nth(5).locator('input').nth(2).tap()
  assert.equal(await phone.textContent('#omr-count'), '1 of 100 marked')
  await phone.goto(base + 'exams/profile.html')
  await fits(phone, 'mobile profile')
  }

  // Subjective checker: rules, false positives, all three modes, report, and the photo flow with a stubbed reader.
  if (part === 'subjective') {
    await page.goto(base)
    assert.equal(await page.locator('a[href="./subjective.html"]:visible').count(), 4)
    await page.click('.quick a[href="./subjective.html"]')
    await page.waitForURL('**/subjective.html')
    const analyse = (text, mode = 'pms-subjective', extra = {}) => page.evaluate(([t, m, x]) => Examiner.analyse(t, m, x), [text, mode, extra])
    const flagged = [['He have a plan.', 'He has'], ['The people is angry.', 'people are'], ['One of the main problem is debt.', 'one of the main problems'], ['We must discuss about reforms.', 'discuss'],
      ['It did not went well.', 'did not go'], ['He is working since 2010.', 'has been working since'], ['She saw a eagle.', 'an eagle'], ['The the state failed.', 'The'], ['The goverment failed.', 'government'], ['We live in pakistan now.', 'Pakistan']]
    for (const [text, fix] of flagged) assert((await analyse(text)).issues.some(x => x.fix === fix), text + ' ' + JSON.stringify((await analyse(text)).issues))
    for (const text of ['In Pakistan, however, the situation differs.', 'Solving these problems is essential.', 'The number of students has risen.', 'Does he have a plan?', 'He studied at a university in Lahore.', 'One of the reasons is debt.', 'World War I is over.', 'Dr. Khan spoke in 1990.'])
      assert.deepEqual((await analyse(text)).issues.map(x => x.message), [], text)
    const para = 'Weak institutions remain the root cause of poor governance in Pakistan. According to the Constitution, Article 140A requires local government. However, provinces delay elections, and citizens lose trust. For example, service delivery fell after 2010.'
    const essay = ['This essay argues that governance must be reformed because weak institutions harm citizens and slow the economy.', ...Array(5).fill(para), 'In conclusion, reform must begin at the local level.'].join('\n\n')
    for (const mode of ['css-essay', 'css-precis', 'pms-subjective']) {
      const r = await analyse(essay, mode)
      assert(r.score >= 0 && r.score <= r.total, mode)
      assert.equal(r.breakdown.reduce((a, b) => a + b.max, 0), r.total, mode)
      assert.equal(r.breakdown.reduce((a, b) => a + b.score, 0), r.score, mode)
    }
    const plain = (await analyse(essay)).ai, stock = (await analyse(essay + '\n\nWe must delve into this. It is a testament to progress. In conclusion, it is important to note that change matters.')).ai
    assert(stock.score > plain.score)
    for (const phrase of ['delve into', 'a testament to']) assert(Object.keys(stock.phrases).some(p => p.includes(phrase)), phrase)
    // Typed flow
    await page.click('#grade-answer')
    assert.match(await page.textContent('#grade-error'), /Write or paste/)
    await page.selectOption('#exam-mode', 'pms-subjective')
    await page.fill('#topic', 'Governance reform in Pakistan')
    await page.fill('#answer', essay + '\n\nHe have <b>no</b> plan.')
    await page.click('#grade-answer')
    await page.waitForSelector('.sc-report')
    assert.match(await page.innerText('.sc-report'), /He have[\s\S]*He has/)
    assert.equal(await page.locator('.sc-report .sc-sentence b').count(), 0)
    await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('#print')?.innerText } })
    await page.click('#print-report')
    assert.match(await page.evaluate(() => window.printed), /Marks breakdown/)
    await page.evaluate(() => dispatchEvent(new Event('afterprint')))
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download-report')])
    assert.match(file.suggestedFilename(), /^graded-report-pms-subjective-.*\.html$/)
    await page.waitForTimeout(600)
    await page.reload()
    assert((await page.inputValue('#answer')).includes('root cause'))
    // Photo flow. The real reader needs the internet, so this checks everything except its accuracy.
    page.on('dialog', d => d.accept())
    await page.evaluate(() => { window.Tesseract = {createWorker: async (_, __, {logger}) => ({recognize: async () => { logger({status: 'recognizing text', progress: 0.5}); return {data: {text: 'The state must\nact now.\n\nReform is slow.', confidence: 55}} }, terminate: async () => {}})} })
    await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({contentType: 'text/javascript', body: ''}))
    page.removeAllListeners('request')
    await page.click('#tab-photo')
    await page.setInputFiles('#upload', {name: 'page.png', mimeType: 'image/png', buffer: await page.screenshot()})
    await page.click('#read')
    await page.waitForFunction(() => document.querySelector('#answer').value === 'The state must act now.\n\nReform is slow.')
    assert.match(await page.textContent('#ocr-note'), /55% confident/)
    const phone = await open({width: 360, height: 760}, {hasTouch: true, isMobile: true})
    await phone.goto(base + 'subjective.html')
    await phone.fill('#answer', essay)
    await phone.click('#grade-answer')
    await phone.waitForSelector('.sc-report')
    await fits(phone, 'mobile subjective report')
    console.log('subjective checker passed')
  }

  // Links: every internal target resolves, including ?paper=, ?subject=, ?exam= and #anchors.
  const ids = new Set([...papers, ...mocks].map(p => p.id))
  let checked = 0
  for (const link of links) {
    const url = new URL(link)
    if (url.origin !== origin) { assert(/^https:\/\/(github\.com\/AdilTajdar4|adiltajdar4\.github\.io\/)$/.test(link), link); continue }
    const file = url.pathname.slice(prefix.length) || 'index.html'
    assert(existsSync(file), link)
    if (url.searchParams.has('paper')) assert(ids.has(url.searchParams.get('paper')), link)
    if (url.searchParams.has('subject')) assert(catalog[url.searchParams.get('subject')], link)
    if (url.searchParams.has('exam')) assert((await readFile(file, 'utf8')).includes(`<option>${url.searchParams.get('exam')}</option>`), link)
    if (url.hash) assert((await readFile(file, 'utf8')).includes(`id="${url.hash.slice(1)}"`), link)
    checked++
  }
  if (links.size) console.log(checked, 'internal links resolved')
  assert.deepEqual(errors, [])
  console.log('0 console errors, 0 failed or external requests')
} finally { await browser.close(); server.close() }
