"""Extract real past papers and fixed mock papers into static JSON.

Row format: [question, options, answer index, section, printed question number].
Option order is the source order (never shuffled) so A-D match the printed paper.
Run through build_site.py, or alone: python3 scripts/build_past_papers.py
"""
from pathlib import Path
import collections, hashlib, html, json, os, random, re
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
SRC = Path(os.environ.get('CSS_PORTAL_SRC', '/workspace/css-portal'))
BACK, OLDER = SRC / 'backyears', SRC / 'older'
OUT, MOCKS = ROOT / 'data/past-papers', ROOT / 'data/mocks'

SUBJECTS = {  # scraped.json hub -> (title, slug, pass %)
    'css-english-precis-past-paper-mcqs': ('English Précis & Composition', 'english-precis', 40),
    'css-pakistan-affairs-mcqs': ('Pakistan Affairs', 'pakistan-affairs', 40),
    'css-current-affairs-mcqs': ('Current Affairs', 'current-affairs', 40),
    'css-islamic-studies-past-papers-mcqs': ('Islamic Studies', 'islamic-studies', 40),
    'css-general-science-ability-past-papers-mcqs': ('General Science & Ability', 'general-science-ability', 40),
    'criminology-mcqs': ('Criminology', 'criminology', 33),
}
OPTIONAL = {
    'accountancy-and-auditing-mcqs': 'Accountancy & Auditing', 'agriculture-forestry-mcqs': 'Agriculture & Forestry',
    'anthropology-mcqs': 'Anthropology', 'balochi-mcqs': 'Balochi', 'botany-mcqs': 'Botany', 'chemistry-mcqs': 'Chemistry',
    'computer-science-mcqs': 'Computer Science', 'constitutional-law-mcqs': 'Constitutional Law', 'economics-mcqs': 'Economics',
    'english-literature-mcqs': 'English Literature', 'environmental-sciences-mcqs': 'Environmental Science',
    'european-history-mcqs': 'European History', 'css-gender-studies-past-papers-mcqs': 'Gender Studies',
    'geography-mcqs': 'Geography', 'geology-mcqs': 'Geology', 'history-of-pakistan-and-india-mcqs': 'History of Pakistan & India',
    'css-history-of-usa-past-paper-mcqs': 'History of USA', 'css-international-law-past-paper-mcqs': 'International Law',
    'css-international-relations-past-paper-mcqs': 'International Relations', 'journalism-mcqs': 'Journalism & Mass Communication',
    'law-mcqs': 'Law', 'mercantile-law-mcqs': 'Mercantile Law', 'muslim-law-mcqs': 'Muslim Law & Jurisprudence',
    'pashto-mcqs': 'Pashto', 'persian-mcqs-2009-paper-2': 'Persian', 'philosophy-mcqs': 'Philosophy', 'physics-mcqs': 'Physics',
    'css-political-science-past-papers-mcqs': 'Political Science', 'psychology-mcqs': 'Psychology',
    'css-public-administration-past-papers-mcqs': 'Public Administration', 'punjabi-mcqs-2010': 'Punjabi', 'sindhi-mcqs': 'Sindhi',
    'css-sociology-past-papers-mcqs': 'Sociology', 'statistics-mcqs': 'Statistics', 'zoology-mcqs': 'Zoology'}
for hub, title in OPTIONAL.items():
    SUBJECTS[hub] = (title, re.sub(r'[^a-z]+', '-', title.lower()).strip('-'), 33)
# The same 20 questions are published under both years; one copy is kept.
SAME_PAPER = {'https://cssprep.com.pk/international-law-mcqs-2016/': 'https://cssprep.com.pk/international-law-mcqs-2009/'}
MIN_QUESTIONS = 10
# (question fragment, correct option): source keys that are plainly wrong.
KEY_FIXES = [('Ottoman Caliph when the Khilafat Movement began', 'Mehmed VI')]  # reigned 1918-1922; movement began 1919

LEAK = re.compile(r'\b(?:answers?|ans|correct option|solution|explanation)\b\s*[:=]|\b(?:correct answer|answer is|view answer|show answer)\b|[✓✔✅☑]', re.I)
log = collections.Counter()
dropped = []


def dump(x): return json.dumps(x, ensure_ascii=False, separators=(',', ':'))
def key(s): return re.sub(r'\W|_', '', s.lower())


def clean(s):
    s = ' '.join(re.sub(r'</?(?:b|i|u|p|em|strong|span|br|sup|sub)\b[^<>]*>', ' ', html.unescape(s or '')).split())
    s = re.sub(r'\s*[\[(]?\s*CSS\s*[-–,]?\s*(?:19|20)\d\d\s*[\])]?\s*\]?\s*$', '', s)  # "(CSS-2025)" year tags
    if s.startswith('[') and s.count('[') > s.count(']'): s = s[1:]
    if s.startswith('[') and s.endswith(']'): s = s[1:-1]
    return s.replace(' ?', '?').strip()


def clean_option(s):
    s = clean(s)
    # Sources append the real answer: "None of these (House of Refuge)", "None of these i.e 1,046 km".
    return re.sub(r'^(none of (?:these|the above|them))\b\W.*$', r'\1', s, flags=re.I)


def row(q, options, answer, section, number):
    """Return a valid row, or None. `answer` is the correct letter."""
    q = clean(q)
    opts = dict(options)
    for a, b in zip('ABC', 'BCD'):  # "Middle EastC. Arab World": two options glued together
        m = re.match(rf'(.+?)\s*\(?{b}[.)]\s+(.+)$', opts.get(a, '')) if b not in opts else None
        if m: opts[a], opts[b] = m[1], m[2]
    letters = 'ABCD'[:len(opts)]
    values = [clean_option(opts.get(c, '')) for c in letters]
    why = ('no question text' if not q or q.startswith('Sidebar:') else
           'fewer than 3 usable options' if len(values) < 3 or not all(values) else
           'duplicate options' if len({v.lower() for v in values}) != len(values) else
           'no single key' if not answer or answer not in letters else
           'answer visible in text' if any(LEAK.search(t) for t in [q, *values]) else '')
    if why:
        log['dropped: ' + why] += 1
        return None
    for part, right in KEY_FIXES:
        if part in q: answer = letters[[right in v for v in values].index(True)]
    return [q, values, letters.index(answer), section, number]


papers = []


def add(id, exam, subject, year, rows, official, source, *, label='', mins=None, passmark=33, negative=False, note=''):
    seen, kept = set(), []
    for r in rows:
        if not r: continue
        k = (key(r[0]), tuple(sorted(key(o) for o in r[1])))
        if k in seen:
            log['dropped: repeated inside a paper'] += 1
            continue
        seen.add(k); kept.append(r)
    if len(kept) < MIN_QUESTIONS:
        dropped.append(f'{subject} {year} {label}'.strip() + f': only {len(kept)} usable questions')
        return
    numbers = [r[4] for r in kept]
    if None in numbers or len(set(numbers)) != len(numbers) or numbers != sorted(numbers) or numbers[-1] > official:
        for i, r in enumerate(kept): r[4] = i + 1
        numbered = len(kept) == official
    else: numbered = True
    if len(kept) < official:
        note = (f'{len(kept)} of {official} questions recovered.' + ('' if numbered else ' Question numbers may differ from the printed paper.') + ' ' + note).strip()
    papers.append(dict(id=id, exam=exam, subject=subject, year=str(year), label=label, n=len(kept), official=official,
                       mins=mins or len(kept), pass_=passmark, neg=negative, note=note, source=source, rows=kept))


def raw_numbers(url):
    """Printed question numbers from the saved page, keyed by question text."""
    f = SRC / 'raw' / (hashlib.md5(url.encode()).hexdigest() + '.html')
    if not f.exists(): return {}
    text = re.sub(r'<br\s*/?>|</p>|</li>|</h\d>|</div>', '\n', f.read_text(errors='ignore'))
    text = html.unescape(re.sub(r'<[^>]+>', '', text))
    return {key(clean(m[2])): int(m[1]) for m in re.finditer(r'(?m)^\s*(?:Q\s*\.?\s*)?(\d{1,3})\s*[.):\-]\s*(.+)$', text)}


def css_subjects():
    data = json.loads((SRC / 'scraped.json').read_text())
    for hub, (title, slug, passmark) in SUBJECTS.items():
        for url, y in data[hub]['years'].items():
            if url in SAME_PAPER:
                dropped.append(f'{title} {y["year"]}: identical to another listed year'); continue
            part = re.search(r'-(i|ii)-mcqs-', url)
            part = f'Paper {part[1].upper()}' if part else ''
            nums = raw_numbers(url)
            rows = [row(q['q'], q['opts'], q['ans'], title, nums.get(key(clean(q['q'])))) for q in y['qs']]
            if title == 'English Précis & Composition':
                for r in filter(None, rows):
                    r[3] = 'Antonyms' if re.search(r'opposite|antonym', r[0], re.I) else 'Synonyms' if re.search(r'similar|synonym|nearest', r[0], re.I) else 'Grammar & usage'
            official = 20 if len(y['qs']) <= 20 else 40
            note = 'The source publishes this same paper under 2009 and 2016.' if url in SAME_PAPER.values() else ''
            add('-'.join(filter(None, ['css', slug, y['year'], part[6:].lower()])), 'CSS', title, y['year'], rows, official, url,
                label=part, passmark=passmark, note=note)


def criminology_extra():
    """Years that only exist on the saved Najo Wave page. 2016 and 2020 are
    described there as indicative reconstructions, so they are not published."""
    page = BeautifulSoup((OLDER / 'najo-crim.html').read_text(errors='ignore'), 'lxml')
    text = page.get_text('\n')
    source = 'https://najowave.com/css-criminology-past-paper-mcqs-with-answers-2016-2025/'
    parts = re.split(r'(?m)^\s*CSS Criminology MCQs (20\d\d(?: Special Examination)?)\s*$', text)
    for year, body in zip(parts[1::2], parts[2::2]):
        if year in ('2016', '2020'):
            dropped.append(f'Criminology {year}: source calls it a reconstruction'); continue
        if year in ('2024', '2025'): continue  # already taken from the year-wise set, checked against FPSC PDFs
        rows = []
        for m in re.finditer(r'(?s)(?:^|\n)\s*([^\n]+(?:\n(?!\s*\(A\)|\s*Answer)[^\n]+)*)\n\s*\(A\)\s*(.+?)\n\s*\(B\)\s*(.+?)\n\s*\(C\)\s*(.+?)\n\s*\(D\)\s*(.+?)\n\s*Answer:\s*([A-D])', body):
            rows.append(row(m[1], dict(zip('ABCD', m.groups()[1:5])), m[6], 'Criminology', len(rows) + 1))
        special = 'Special' in year
        add('css-criminology-' + year[:4] + ('-special' if special else ''), 'CSS', 'Criminology', year[:4], rows, 20, source,
            label='Special exam' if special else '')


def mpt():
    url = 'https://cssmcqs.com/'
    for file, year, label, src in [
        ('quiz2022', '2022', '20 Feb 2022', 'css-2022-solved-mpt-mcqs-fpsc-css-screening-test-past-paper-mcqs/'),
        ('quiz2023sp', '2023', 'Special, Batch I, 21 May 2023', 'special-css-mpt-2023-solved-past-mcqs-fpsc-css-special-screening-test-original-morning-batch-i-paper/'),
        ('quiz2024', '2024', 'Batch I, 19 Nov 2023', 'css-mpt-2024-past-paper-download-pdf-fpsc-css-screening-test/'),
        ('quiz2025', '2026', 'Batch I, 9 Nov 2025', 'css-mpt-2025-solved-paper/')]:
        s = (BACK / (file + '.html')).read_text()
        items = json.JSONDecoder().raw_decode(s[s.index('var QUESTIONS = ') + 16:])[0]
        rows = [row(x['q'], dict(zip('ABCD', x['options'])), 'ABCD'[x['answer']], x['subject'], i + 1) for i, x in enumerate(items)]
        add('css-mpt-' + year, 'CSS MPT', 'MPT Screening', year, rows, 200, url + src, label=label)
    dropped.append('CSS MPT "2025" page: same paper as MPT 2026 Batch I (167 of 200 questions match word for word)')
    dropped.append('CSS MPT 2024 and Special 2023 morning text pages: partial copies of the full papers above')
    pool = json.loads((BACK / 'pool.json').read_text())
    for want, id, year, label in [('CSS Special MPT 2023 Evening', 'css-mpt-2023-batch-2', '2023', 'Special, Batch II'),
                                  ('CSS MPT Screening 2027', 'css-mpt-2027', '2027', '')]:
        items = [x for x in pool if x['label'] == want]
        rows = [row(x['q'], x['opts'], x['ans'], mpt_section(x, year), x.get('qnum')) for x in items]
        add(id, 'CSS MPT', 'MPT Screening', year, rows, 200, items[0]['src'], label=label)


def mpt_section(x, year):
    names = {'ISL_EN': 'Islamic Studies', 'ENG_PRECIS': 'English', 'GSA': 'General Science & Ability', 'PA': 'Pakistan Affairs', 'CA': 'Current Affairs'}
    if year == '2027':  # numbered in the official section order
        n = x['qnum']
        return 'Islamic Studies' if n <= 20 else 'Urdu' if n <= 40 else 'English' if n <= 90 else 'General Abilities' if n <= 150 else 'General Knowledge'
    return names.get(x.get('subj'), 'General Knowledge')


def pms():
    items = json.loads((BACK / 'pms2025.json').read_text())
    add('pms-kpk-2025', 'PMS', 'KPK Screening', '2025', [row(x['q'], x['opts'], x['ans'], 'Screening', x['qnum']) for x in items],
        100, items[0]['src'], mins=90, passmark=40)
    soup = BeautifulSoup((BACK / 'pms2016.html').read_text(errors='ignore'), 'lxml').select_one('.entry-content')
    rows = []
    for ol in soup.select('ol'):
        lis = [li for li in ol.find_all('li') if not li.find('li')]
        if ol.find('ol') is None and ol.find_parent('ol') is not None or len(lis) != 4: continue
        head = ol.find_previous('p')
        while head and not re.match(r'\s*\d+\s*[.,)]?\s*\S', head.get_text()): head = head.find_previous('p')
        if not head: continue
        m = re.match(r'\s*(\d+)\s*[.,)]?\s*(.+)', head.get_text(' ', strip=True), re.S)
        bold = [c for c, li in zip('ABCD', lis) if any(b.get_text(strip=True) for b in li.find_all(['strong', 'b']))]
        rows.append(row(m[2], {c: li.get_text(' ', strip=True) for c, li in zip('ABCD', lis)}, bold[0] if len(bold) == 1 else '', 'Islamic Studies', int(m[1])))
    add('pms-kpk-2016', 'PMS', 'KPK Screening', '2016', rows, 100, 'https://cssmcqs.com/kppsc-pms-2016-solved-past-papers-of-screening-test/',
        passmark=40, note='Only the Islamic Studies part is in the source.')
    pms2026()
    dropped.append('PMS KPK 2021: source lists recalled facts and word lists only, with no answer options')
    dropped.append('PMS Punjab Islamic Studies 2016, 2019, 2021-2023 and Pakistan Studies 2023: the source has no answer key')


def pms2026():
    """The page shows some questions plus a 100-line letter key."""
    text = BeautifulSoup((BACK / 'pms2026.html').read_text(errors='ignore'), 'lxml').get_text('\n')
    body, keys = text.split('Correct Option / Answer')
    answers = {int(n): a for n, a in re.findall(r'(?m)^\s*(\d{1,3})\s*\n\s*([A-D])\.\s', keys)}
    body = body[body.index('KP PMS Screening Test 2026 Solved MCQs'):]
    rows = []
    for m in re.finditer(r'(?m)^\s*(\d{1,3})\.\s*(.+(?:\n(?!\s*A\.).+)*)\n\s*A\.\s*(.+)\n\s*B\.\s*(.+)\n\s*C\.\s*(.+)\n\s*D\.\s*(.+)', body):
        n = int(m[1])
        rows.append(row(m[2], dict(zip('ABCD', m.groups()[2:6])), answers.get(n, ''), 'Screening', n))
    src = 'https://cssmcqs.com/kppsc-pms-kpk-screening-test-2026-past-paper-solved-mcqs-pdf-download/'
    warn = 'Unofficial key. The source says some questions were rebuilt from that key.'
    add('pms-kpk-2026', 'PMS', 'KPK Screening', '2026', rows, 100, src, passmark=40, note=warn)
    # Letters only: for grading your own printed copy in the OMR grader.
    papers.append(dict(id='pms-kpk-2026-key', exam='PMS', subject='KPK Screening', year='2026', label='answer key only', n=len(answers), official=100,
                       mins=90, pass_=40, neg=False, keyonly=True, note=f'Unofficial key for {len(answers)} of 100 questions. Use it with your own printed paper.',
                       source=src, rows=[['', [], 'ABCD'.index(a), 'Screening', n] for n, a in sorted(answers.items())]))


# ---- Fixed mock papers (numbered sets, so they can be printed and OMR graded) ----
MPT_PLAN = [('Islamic Studies', 10, ['islamic-studies-english']), ('Urdu', 10, ['urdu-general-knowledge']),
            ('English', 25, ['english-precis-composition']), ('General Abilities', 30, ['mathematics']),
            ('General Knowledge', 25, ['pakistan-affairs', 'current-affairs', 'general-science-ability'])]
ONE_PLAN = [('General Knowledge', 20, ['general-knowledge']), ('Pakistan Studies', 20, ['pak-study']), ('Islamic Studies', 10, ['islamic-studies']),
            ('Current Affairs', 10, ['pakistan-current-affairs']), ('Everyday Science', 10, ['everyday-science']), ('Mathematics', 10, ['mathematics']),
            ('English', 10, ['english']), ('Computer', 5, ['computer']), ('Urdu', 5, ['urdu-general-knowledge'])]
STALE = re.compile(r'\b(current(?:ly)?|recent(?:ly)?|now|at present|latest|incumbent|today)\b', re.I)
SETS = 10


def mocks():
    rng = random.Random(2026)
    used = set()
    pools = {}
    def pool(name):
        if name not in pools:
            rows = json.loads((ROOT / f'data/subjects/{name}.json').read_text())
            rng.shuffle(rows)
            pools[name] = [r for r in rows if len(r[0]) > 12 and not STALE.search(r[0]) and len(r[0]) < 320]
        return pools[name]
    index = []
    for id, title, plan, mins, passmark in [('mpt', 'CSS MPT Mock', MPT_PLAN, 100, 33), ('one-paper', 'One-Paper Mock', ONE_PLAN, 90, 40)]:
        for number in range(1, SETS + 1):
            rows = []
            for section, count, sources in plan:
                for i in range(count):
                    source = pool(sources[i % len(sources)])
                    while True:
                        q, o, a = source.pop()
                        if key(q) not in used: break
                    used.add(key(q)); rows.append([q, o, a, section, len(rows) + 1])
            assert len(rows) == 100
            meta = dict(id=f'{id}-{number}', title=f'{title} {number}', exam=title, n=100, mins=mins, neg=id == 'one-paper', **{'pass': passmark}, file=f'mocks/{id}-{number}.json')
            (MOCKS / f'{id}-{number}.json').write_text(dump(rows))
            index.append(meta)
    (MOCKS / 'index.json').write_text(dump(index))
    return index


def main():
    for d in (OUT, MOCKS):
        d.mkdir(parents=True, exist_ok=True)
        for f in d.glob('*.json'): f.unlink()
    css_subjects(); criminology_extra(); mpt(); pms()
    assert len({p['id'] for p in papers}) == len(papers)
    index, copies = [], {}
    for p in sorted(papers, key=lambda p: (p['exam'], p['subject'], -int(p['year']), p['label'])):
        rows = p.pop('rows')
        if not p.get('keyonly'):
            same = frozenset(key(r[0]) for r in rows)
            for other, qs in copies.items():
                if len(same & qs) >= .9 * min(len(same), len(qs)): log[f'near-identical: {p["id"]} / {other}'] += 1
            copies[p['id']] = same
        (OUT / (p['id'] + '.json')).write_text(dump(rows))
        exam = {'CSS': f'CSS {p["subject"]}', 'CSS MPT': 'CSS MPT', 'PMS': f'PMS {p["subject"]}'}[p['exam']]
        p['title'] = f'{exam} {p["year"]}' + (f' ({p["label"]})' if p['label'] else '')
        p['pass'] = p.pop('pass_')
        p['file'] = f'past-papers/{p["id"]}.json'
        index.append(p)
    (OUT / 'index.json').write_text(dump(index))
    mock_index = mocks()
    real = [p for p in index if not p.get('keyonly')]
    print(f'{len(real)} past papers, {sum(p["n"] for p in real):,} questions, {sum(p["n"] == p["official"] for p in real)} complete; {len(mock_index)} mock papers')
    for k, v in sorted(log.items()): print('  ', v, k)
    for d in dropped: print('   left out -', d)
    return index, mock_index


if __name__ == '__main__': main()
