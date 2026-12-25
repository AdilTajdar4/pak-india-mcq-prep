"""Build the whole static site.

python3 scripts/build_site.py          subject banks, past papers, mocks and pages
python3 scripts/build_site.py --pages  pages only, from the JSON already in data/
"""
from pathlib import Path
import re,json,html,os,random,collections,sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
import build_past_papers
os.chdir(Path(__file__).resolve().parents[1])
base='https://adiltajdar4.github.io/pak-india-mcq-prep/'
def dump(x): return json.dumps(x,ensure_ascii=False,separators=(',',':'))
def slug(s): return re.sub('[^a-z0-9]+','-',s.lower().replace('é','e')).strip('-')
def clean(s):
    return ' '.join(re.sub(r'<[^<>]{1,30}>',' ',html.unescape(s)).split())
leak=re.compile(r'\b(?:answers?|ans|correct option|solution|explanation)\b\s*[:=.\-]|\b(?:correct answer|answer is|view answer|show answer|submitted by)\b|[✓✔✅☑]',re.I)
def build_banks():
    names={}
    def read(file):
        for line in file.open():
            m=re.match(r" +id: '([^']+)', track: '.*?', name: '([^']+)'",line)
            if m: names[m[1]]=m[2]; key=m[1]
            if ' ans: ' in line and ' q: ' in line:
                row={k:v.replace("\\'","'") for k,v in re.findall(r"(q|[ABCD]|ans): '((?:\\.|[^'\\])*)'",line)}
                yield key,row
            if re.match(r' +const (?:\w+_MCQS|PAKMCQS_BANK|REAL_PAST_PAPER_SUBJECTS) = [\[{]',line):
                obj=json.JSONDecoder().raw_decode(line.split(' = ',1)[1])[0]
                if isinstance(obj,list):
                    for x in obj:names.setdefault(x['id'],x['name'])
                else:
                    for k,rows in obj.items():
                        for row in rows:yield k,row
    banks=collections.defaultdict(list)
    labels={}
    seen=set()
    rng=random.Random(12)
    stats=collections.Counter()
    for suffix in ['with-PakMCQs','English-Islamic-CA-Criminology-PA-MCQs']:
        for k,r in read(Path('/workspace/css-portal/FPSC-CSS-PMS-Portal-'+suffix+'.html')):
            stats['raw']+=1
            q=clean(r.get('q','')).replace(' ?', '?')
            opts=[clean(r.get(c,'') or '') for c in 'ABCD']
            ans=r.get('ans')
            if re.search(r'\bA[.)].*\bB[.)].*\bC[.)]',q,re.I) or not q or ans not in list('ABCD') or not all(opts) or len(set(opts))!=4 or any(leak.search(x) for x in [q,*opts]):
                stats['invalid']+=1;continue
            norm=re.sub(r'\s+',' ',q.casefold()).strip(' ?.：:')
            sig=(norm,tuple(sorted(x.casefold() for x in opts)) if len(norm)<35 or re.search('following|which statement|pick out',norm) else ())
            if sig in seen:stats['duplicates']+=1;continue
            if any(re.search(r'\b(?:both|only|either|options?)\s*\(?[a-d]\b|\b[a-d]\)?\s*(?:and|or|&)\s*\(?[a-d]\b',x,re.I) for x in opts):
                stats['positional']+=1;continue
            seen.add(sig)
            title=names.get(k,re.sub(' MCQS$','',k.title(),flags=re.I))
            if title.isupper():title=title.title()
            sid=slug(title) or slug(k)
            labels[sid]=title
            opts=[re.sub(r'^(all|none) (?:of )?(?:the )?above[. ]*$',r'\1 of these',x,flags=re.I) for x in opts]
            if len(set(opts))<4:continue
            correct=opts['ABCD'.index(ans)]
            banks[sid].append([q,opts,correct])
    print(stats)
    out=Path('data/subjects')
    for f in out.glob('*.json'):f.unlink()
    catalog={}
    for sid,rows in sorted(banks.items()):
        rng.shuffle(rows)
        chunks=[];part=[];size=2
        for i,(q,opts,correct) in enumerate(rows):
            if i%4==0:
                positions=list(range(4));rng.shuffle(positions)
            a=positions.pop()
            opts.remove(correct);rng.shuffle(opts);opts.insert(a,correct)
            row=dump([q,opts,a])
            n=len(row.encode())+1
            if size+n>3000000:chunks.append(part);part=[];size=2
            part.append(row);size+=n
        chunks.append(part)
        files=[]
        for i,chunk in enumerate(chunks):
            f=out/(sid+(f'-{i+1}' if i else '')+'.json')
            f.write_text('['+','.join(chunk)+']')
            data=json.loads(f.read_text())
            assert f.stat().st_size<3000000 and all(not leak.search(q) and len(o)==4 and a in range(4) for q,o,a in data)
            files.append([f.name,len(data)])
        catalog[sid]=[labels[sid],len(rows),files]
    print(sum(len(x) for x in banks.values()),len(banks),','.join(catalog))
    Path('data/catalog.json').write_text(dump(catalog))

if '--pages' not in sys.argv:
    build_banks()
    build_past_papers.main()
catalog={sid:item for sid,item in json.loads(Path('data/catalog.json').read_text()).items() if item[1]>=20}
papers=json.loads(Path('data/past-papers/index.json').read_text())
mocks=json.loads(Path('data/mocks/index.json').read_text())
real=[p for p in papers if not p.get('keyonly')]
paper_questions=sum(p['n'] for p in real)
total=sum(v[1] for v in catalog.values())
esc=html.escape
template=lambda name:Path('scripts/templates/'+name+'.html').read_text()

tracks={
'css':('FPSC CSS','Start with English Précis & Composition for vocabulary and grammar. Review Pakistan Affairs and General Science & Ability, then try an optional subject such as Criminology.','english-precis-composition pakistan-affairs current-affairs islamic-studies-english general-science-ability criminology international-relations political-science geography public-administration'),
'pms':('Provincial PMS','Try a 100-question General Knowledge mock for one-paper practice. Review Pak Study and Islamic Studies separately, then choose an optional subject that matches your province’s syllabus.','general-knowledge pak-study public-administration political-science islamic-studies-english pms-social-work-sociology english'),
'ppsc-fpsc-nts':('PPSC, FPSC & NTS','For PPSC and FPSC recruitment tests, pair Pakistan Current Affairs with Everyday Science. For NTS aptitude practice, alternate 20-minute English and Mathematics tests. Check the topic mix for your post.','english computer everyday-science mathematics general-knowledge pak-study pakistan-current-affairs islamic-studies'),
'upsc-ssc':('UPSC & SSC','For UPSC Prelims revision, focus on geography, ecology and basic science. For SSC CGL, try timed Mathematics and English sets. These shared banks include examples from outside India.','geography environmental-science everyday-science english mathematics physics biology chemistry')}
pages=[]

def page(path,active,title,desc,body,script,catalog_data=None,schema=()):
    root='../' if '/' in path else './'
    url=base+('' if path=='index.html' else path)
    nav=''.join(f'<a href="{root}{href}"'+(' aria-current="page"' if key==active else '')+f'>{label}</a>' for key,href,label in
        [('practice','','Practice'),('papers','exams/past-papers.html','Past papers'),('mocks','exams/mock-exams.html','Mock exams'),('omr','exams/omr-grader.html','OMR grader'),('subjective','subjective.html','Paper checker')])
    links=''.join(f'<a href="{root}exams/{k}.html">{esc(t)}</a>' for k,(t,*_) in tracks.items())
    data=f'<script id="catalog" type="application/json">{dump(catalog_data)}</script>' if catalog_data else ''
    graph=[{'@context':'https://schema.org','@type':'WebPage','name':title,'url':url,'description':desc},*schema]
    Path(path).write_text(template('layout').format(title=esc(title),desc=esc(desc),url=url,root=root,schema=dump(graph).replace('</','<\\/'),catalog=data,script=script,nav=nav,body=body,tracks=links))
    pages.append(url)

# The home page "answer sheet": one row per exam, one bubble per way to practise.
SHEET=[('CSS','exams/css.html','exams/past-papers.html?exam=CSS+compulsory','exams/mock-exams.html#css'),
('CSS MPT',None,'exams/past-papers.html?exam=CSS+MPT','exams/mock-exams.html#mpt'),
('PMS','exams/pms.html','exams/past-papers.html?exam=PMS','exams/mock-exams.html#one-paper'),
('PPSC','exams/ppsc-fpsc-nts.html',None,'exams/mock-exams.html#one-paper'),
('FPSC','exams/ppsc-fpsc-nts.html',None,'exams/mock-exams.html#one-paper'),
('NTS','exams/ppsc-fpsc-nts.html',None,None),
('UPSC, SSC','exams/upsc-ssc.html',None,None)]
def home_hero():
    rows=''
    for name,*links in SHEET:
        cells=''.join(f'<td><a class="bubble" href="./{href}" aria-label="{name}: {label}"></a></td>' if href else '<td></td>' for href,label in zip(links,('MCQs by subject','past papers','mock exam')))
        rows+=f'<tr><th scope="row">{name}</th>{cells}</tr>'
    icons = {
        'css':'M2 9 12 3l10 6H2ZM3 19h18M2 22h20M6 12v5m4-5v5m4-5v5m4-5v5',
        'pms':'M3 21h18M5 18V11h14v7M9 18v-4h6v4M7 11V8l5-4 5 4v3M12 4V1h4',
        'ppsc-fpsc-nts':'M3 7h18v14H3zM8 7V4h8v3M3 12q9 4 18 0M12 13v3',
        'past-papers':'M7 2h10l4 4v13H7zM16 2v5h5M11 11h6m-6 4h5M3 6v16h14',
        'mock-exams':'M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0M10 2h4m-2 0v3m7 2 2-2m-9 9 4-4',
        'omr-grader':'M4 2h16v20H4zM8 7h.2M12 7h4M8 12h.2M12 12h4M8 17h.2M12 17h4',
        'book':'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
        'cap':'M1 9l11-5 11 5-11 5zM6 12v5q6 5 12 0v-5M22 10v7',
        'shield':'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6',
        'play':'M6 4v16l13-8z',
        'pen':'M4 20l1-5L16 4l4 4L9 19zM13 7l4 4M12 21h9',
        'arrow':'M5 12h14m-6-6 6 6-6 6'}
    def icon(key):
        return f'<svg aria-hidden="true" viewBox="0 0 24 24" stroke-linecap="round"><path d="{icons[key]}"/></svg>'
    cards=''
    for key,title,detail in zip(icons,('CSS','PMS','PPSC / FPSC / NTS','Past Papers','Mock Exams','OMR Grader'),
                                ('','','',f'{len(real)} past papers',f'{len(mocks)} timed mocks','Check your answer sheet')):
        if key in tracks:
            detail=f'{sum(catalog[s][1] for s in tracks[key][2].split()):,} MCQs'
        cards+=f'<a href="./exams/{key}.html"><i>{icon(key)}</i><span>{title}<small>{detail}</small></span>{icon("arrow")}</a>'
    cards+=f'<a href="./subjective.html"><i>{icon("pen")}</i><span>Subjective Paper Checker<small>Essay, precis and written answers</small></span>{icon("arrow")}</a>'
    stats=''.join(f'<div>{icon(k)}<span><b>{value}</b>{label}</span></div>' for k,value,label in
                  [('book',f'{total:,}','MCQs'),('cap',len(catalog),'Subjects'),('past-papers',len(real),'Past Papers'),('shield','100%','Free')])
    actions=''.join(f'<a href="./exams/{key}.html">{icon(key)}{label}</a>' for key,label in
                    [('past-papers',f'{len(real)} Past Papers'),('mock-exams','Timed Mock Exam'),('omr-grader','OMR Grader')])
    actions+=f'<a href="./subjective.html">{icon("pen")}Check Essay or Precis</a>'
    return f'''<section class="hero">
    <span class="flag"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="white" stroke="none" d="M13 2A10 10 0 1 0 22 15 9 9 0 0 1 13 2M18 3l1.2 3.4H23l-3 2.2 1.2 3.5-3.2-2.2-3 2.2 1-3.5-3-2.2h3.8z"/></svg>Pakistan Exam Prep</span>
    <h1>Master Pakistan’s<br><em>competitive exams.</em></h1>
    <p>Practice MCQs, solve past papers and take timed mocks<br> for CSS, PMS, PPSC, FPSC and NTS.</p>
    <div class="quick"><a href="#practice">{icon('play')}Start Practice</a>{actions}</div>
    <div class="metrics">{stats}</div></section>
    <div class="row explore"><h2>Explore exam tracks</h2><a href="#practice">All subjects {icon("arrow")}</a></div>
    <div class="tracks">{cards}</div><details class="shortcuts"><summary>Exam shortcuts</summary><table class="exam-sheet"><caption>Mark your exam</caption><thead><tr><td></td><th scope="col">MCQs</th><th scope="col">Past papers</th><th scope="col">Mock exam</th></tr></thead><tbody>{rows}</tbody></table></details>'''

for key,(name,desc,ids) in {'':('MCQ Practice','Free CSS, PMS, PPSC and FPSC preparation by Adil Tajdar: real past papers, timed mock exams, MCQs by subject and an OMR answer-sheet grader.',None),**tracks}.items():
    path='exams/'+key+'.html' if key else 'index.html'
    subjects={s:catalog[s] for s in ids.split()} if ids else {'general-knowledge':catalog['general-knowledge'],**catalog}
    heading=name+' MCQs' if key else 'this site'
    count=sum(v[1] for v in subjects.values())
    faq=[('What can I practice here?',desc),('How does the timed test work?','Choose 20, 50 or 100 questions from a subject with enough questions. You get one minute per question, and answers stay hidden until you submit.'),('Where are my results and bookmarks stored?','In this browser on this device. You can export a backup from the Student ID page.')]
    schema=[{'@context':'https://schema.org','@type':'FAQPage','mainEntity':[{'@type':'Question','name':q,'acceptedAnswer':{'@type':'Answer','text':a}} for q,a in faq]},
            {'@context':'https://schema.org','@type':'Quiz','name':name+' MCQs','url':base+(path if key else ''),'description':desc,'about':[v[0] for v in subjects.values()]}]
    guide=''
    hero=home_hero()
    if key:
        hero=f'<h1>{esc(heading)}</h1><p class="lead">{count:,} questions in {len(subjects)} subjects. {esc(desc)}</p>'
        choices=''.join(f'<a href="?subject={sid}#practice">{esc(v[0])} ({v[1]:,})</a>' for sid,v in subjects.items())
        guide=f'<div class="guide">{choices}</div>'
    body=template('practice').format(hero=hero,guide=guide,root='../' if key else './',heading=esc(heading),faq=''.join(f'<details><summary>{q}</summary><p>{esc(a)}</p></details>' for q,a in faq))
    title=f'{heading} | Adil Tajdar, free mock tests' if key else 'CSS & PMS Past Papers, PPSC & FPSC Mock Exams, MCQs | Adil Tajdar'
    page(path,'practice',title,desc,body,'app.js',subjects,schema)

COMPULSORY=['English Précis & Composition','Pakistan Affairs','Current Affairs','Islamic Studies','General Science & Ability']
def group(p): return p['exam'] if p['exam']!='CSS' else 'CSS compulsory' if p['subject'] in COMPULSORY else 'CSS optional'
archive=''
GROUPS=['CSS MPT','PMS','CSS compulsory','CSS optional']
for g in GROUPS:
    rows=collections.defaultdict(list)
    for p in papers:
        if group(p)==g: rows[p['subject']].append(p)
    order=sorted(rows,key=lambda s:(COMPULSORY.index(s) if s in COMPULSORY else 9,s))
    block=''
    for s in order:
        chips=''
        for p in sorted(rows[s],key=lambda p:(-int(p['year']),p['label'])):
            short='' if g=='CSS MPT' and 'Batch I,' in p['label'] and p['year']!='2023' else p['label'].split(',')[0].replace('Paper ','').replace(' exam','').replace('20 Feb 2022','')
            if g=='CSS MPT' and p['year']=='2023': short='special II' if 'Batch II' in p['label'] else 'special I'
            chips+=f'<a class="chip{" partial" if p["n"]<p["official"] else ""}" data-year="{p["year"]}"{" data-key" if p.get("keyonly") else ""} href="?paper={p["id"]}" title="{esc(p["title"])}, {p["n"]} {"answers" if p.get("keyonly") else "questions"}">{p["year"]}{" "+esc(short.replace("Special","special")) if short else ""}</a>'
        block+=f'<div class="archive-row" data-group="{g}" data-subject="{esc(s.lower())}"><h3>{esc(s)}</h3><div class="chips">{chips}</div></div>'
    archive+=f'<section class="archive-group"><h2>{g}</h2>{block}</section>'
years=''.join(f'<option>{y}</option>' for y in sorted({p['year'] for p in papers},reverse=True))
desc=f'Take {len(real)} real past papers online: CSS written MCQs, CSS MPT screening and PMS KPK, sorted by subject and year, as timed exams or practice.'
page('exams/past-papers.html','papers','CSS, MPT & PMS Past Papers with MCQs by Year | Adil Tajdar',desc,
    template('past-papers').format(papers=len(real),questions=f'{paper_questions:,}',groups=''.join(f'<option>{g}</option>' for g in GROUPS),years=years,archive=archive),'papers.js')

CSS_MOCKS='english-precis-composition pakistan-affairs current-affairs islamic-studies-english general-science-ability'.split()
OPTIONAL_MOCKS='accountancy-auditing agriculture-forestry anthropology botany chemistry computer-science constitutional-law criminology economics english-literature environmental-science european-history gender-studies geography geology history-of-pakistan-india history-of-usa international-law international-relations journalism-mass-communication law mercantile-law muslim-law-jurisprudence pashto philosophy physics political-science psychology public-administration punjabi sindhi sociology statistics zoology'.split()
css={s:[*catalog[s],40 if s in CSS_MOCKS else 33] for s in CSS_MOCKS+OPTIONAL_MOCKS}
options=''.join(f'<optgroup label="{label}">'+''.join(f'<option value="{s}">{esc(css[s][0])}</option>' for s in ids)+'</optgroup>' for label,ids in [('Compulsory',CSS_MOCKS),('Optional',OPTIONAL_MOCKS)])
page('exams/mock-exams.html','mocks','CSS MPT, PPSC & FPSC One-Paper Mock Exams | Adil Tajdar','Free timed mock exams in the official pattern: PPSC, FPSC and PMS one-paper (100 MCQs, 90 minutes), CSS MPT and CSS subject MCQs, with a printable result card.',
    template('mock-exams').format(sets=''.join(f'<option value="{i}">Mock {i}</option>' for i in range(1,len(mocks)//2+1)),subjects=options),'mocks.js',css)
page('exams/omr-grader.html','omr','OMR Answer Sheet Checker for CSS, PMS & PPSC | Adil Tajdar','Grade your solved CSS, MPT, PMS or mock paper: fill the A, B, C, D bubbles or paste your answers, then get exact marks, negative marking and a result card.',template('omr-grader'),'omr.js')
page('subjective.html','subjective','CSS Essay, Precis & PMS Subjective Paper Checker | Adil Tajdar','Free subjective paper checker for CSS Essay, CSS Precis and PMS or FPSC answers: type or photograph your paper, then get an estimated score, grammar corrections and a printable report.',template('subjective'),'subjective.js')
page('exams/profile.html','me','Student ID and Results | Adil Tajdar','Create a free Student ID for CSS, PMS, PPSC, FPSC or NTS preparation. Track attempts and average score, and export or import a backup.',template('profile'),'profile.js')

Path('robots.txt').write_text('User-agent: *\nAllow: /\nSitemap: '+base+'sitemap.xml\n')
Path('sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join('<url><loc>'+u+'</loc></url>' for u in pages)+'</urlset>\n')
print(f'{total:,} MCQs in {len(catalog)} subjects, {len(real)} past papers, {len(mocks)} mock papers, {len(pages)} pages')
