// Subject practice: instant feedback, bookmarks, and the start of a timed subject test.
const $ = id => document.getElementById(id)
const subjects = JSON.parse($('catalog').textContent)
const subject = $('subject'), modal = $('dialog')
let saved = Prep.load('prep-bookmarks', {})
const missed=[]
let rows=[], index=0, correct=0, wrong=0, skipped=0, locked=false, version=0, reviewing=false
for(const [id,[name,count]] of Object.entries(subjects))
  subject.add(new Option(name+' ('+count.toLocaleString('en-US')+')',id))

function stats(){
  const total=correct+wrong, pct=total?Math.round(100*correct/total):0
  $('percent').textContent=pct+'%'
  $('ring').style.setProperty('--score',pct+'%')
  $('scores').innerHTML='<div>Answered <b>'+total+'</b></div><div>Correct <b>'+correct+'</b></div><div>Incorrect <b>'+wrong+'</b></div>'
  $('share').disabled=!total && !skipped
}
function bookmarkKey(row){
  return JSON.stringify(row?.slice(0,2))
}
function bookmark(){
  $('num').textContent=Object.keys(saved).length
  $('save').setAttribute('aria-pressed',String(!!saved[bookmarkKey(rows[index])]))
}
function render(){
  const [q,options]=rows[index]
  locked=false
  $('quiz').hidden=false
  $('number').textContent='Question '+(index+1)+' of '+rows.length.toLocaleString('en-US')
  $('quiz').style.setProperty('--progress', (index+1)/rows.length*100+'%')
  $('question').textContent=q
  $('feedback').textContent=''
  $('options').replaceChildren()
  options.forEach((text,i)=>{
    const button=document.createElement('button')
    const label=document.createElement('span')
    label.className='bubble'
    label.textContent='ABCD'[i]
    const option=document.createElement('bdi')
    option.textContent=text
    button.append(label,option)
    button.onclick=()=>answer(i)
    $('options').append(button)
  })
  $('show').disabled=false
  $('show').textContent='Show answer'
  $('next').textContent=index===rows.length-1?'See results':'Next question'
  bookmark()
}
function miss(choice){
  if(choice<0)skipped++
  else wrong++
  if(missed.length<100)missed.push([index,choice])
}
function answer(choice){
  if(locked)return
  locked=true
  const key=rows[index][2]
  if(choice===key)correct++
  else miss(choice)
  Array.from($('options').children).forEach((btn,i)=>{
    btn.disabled=true
    if(i===key)btn.className='right'
    else if(i===choice)btn.className='wrong'
  })
  $('feedback').textContent=(choice===key?'Correct! ':choice<0?'':'Incorrect. ')+'Answer '+ 'ABCD'[key]
  $('show').disabled=true
  stats()
}
function score(){
  const total=correct+wrong+skipped
  return (reviewing?'Bookmarks':subjects[subject.value][0])+', practice\n'+correct+' / '+total+' correct ('+Math.round(100*correct/(total||1))+'%)\n'+wrong+' incorrect, '+skipped+' skipped'
}
function reviewMisses(){
  const {el,LETTERS}=Prep
  const list=el('div',{class:'review'})
  for(const [i,choice] of missed){
    const [q,options,key]=rows[i]
    const option=n=>el('bdi',{text:n<0?'Skipped':LETTERS[n]+'. '+options[n]})
    list.append(el('div',{class:'item'},el('b',{text:i+1}),
      el('div',{},
        el('p',{class:'q',dir:'auto',text:q}),
        el('p',{class:'yours'},'Your answer: ',option(choice)),
        el('p',{class:'key'},'Correct answer: ',option(key)))))
  }
  const more=wrong+skipped-missed.length
  if(more)list.append(el('p',{text:more+' more missed '+(more===1?'question':'questions')+' not shown.'}))
  $('results').append(el('h2',{text:'Missed questions'}),list)
}
function finish(){
  $('quiz').hidden=true
  $('results').hidden=false
  $('results').textContent=score()
  const btn=document.createElement('button')
  btn.className='primary'
  btn.textContent='Start again'
  btn.onclick=()=>init()
  $('results').append(btn)
  if(missed.length)reviewMisses()
  $('results').tabIndex=-1
  $('results').focus()
  stats()
}
async function questions(){
  const parts=await Promise.all(subjects[subject.value][2].map(([name])=>Prep.json('subjects/'+name)))
  return parts.flat()
}
async function init(book=null){
  const token=++version
  missed.length=0
  $('results').replaceChildren()
  reviewing=!!book
  index=correct=wrong=skipped=0
  stats()
  $('instant').classList.add('on')
  $('mock').classList.remove('on')
  $('setup').hidden=$('results').hidden=$('quiz').hidden=true
  try{
    const data=book||await questions()
    if(token!==version)return
    rows=book||token===1?data:Prep.shuffle(data)
    render()
  }catch(err){
    if(token!==version)return
    $('results').hidden=false
    $('results').textContent='Could not load questions. Check your connection, then select Practice to retry.'
  }
}
function setup(){
  version++
  $('instant').classList.remove('on')
  $('mock').classList.add('on')
  $('results').hidden=$('quiz').hidden=true
  $('setup').hidden=false
  const kept=$('length').value
  $('length').replaceChildren()
  for(const n of [20,50,100])if(n<=subjects[subject.value][1])$('length').add(new Option(n+' questions, '+n+' minutes',n))
  if([...$('length').options].some(o=>o.value===kept))$('length').value=kept
}
async function startTest(){
  $('start').disabled=true
  try{
    const name=subjects[subject.value][0], n=Number($('length').value)
    const test=Prep.shuffle(await questions()).slice(0,n)
    Prep.run({title:name+' test, '+n+' MCQs',subject:name,mins:n,neg:$('negative').checked,pass:40},test,'exam')
  }catch{
    $('results').hidden=false
    $('results').textContent='Could not load questions. Check your connection, then start again.'
  }
  $('start').disabled=false
}
$('show').onclick=()=>answer(-1)
$('next').onclick=()=>{
  if(!locked)miss(-1)
  if(index+1===rows.length)return finish()
  index++
  render()
}
$('instant').onclick=()=>init()
$('mock').onclick=setup
$('reset').onclick=()=>init()
$('start').onclick=startTest
subject.onchange=()=>$('setup').hidden?init():setup()
$('save').onclick=()=>{
  const row=rows[index]
  if(saved[bookmarkKey(row)])delete saved[bookmarkKey(row)]
  else saved[bookmarkKey(row)]=row
  Prep.save('prep-bookmarks',saved)
  bookmark()
}
function dialog(title){
  $('dialogTitle').textContent=title
  $('content').replaceChildren()
  modal.showModal()
}
$('close').onclick=()=>modal.close()
$('saved').onclick=()=>{
  dialog('Bookmarks')
  const list=Object.values(saved)
  if(!list.length)$('content').textContent='Use the bookmark icon on a question to save it here.'
  list.forEach(([q],i)=>{
    const btn=document.createElement('button')
    btn.textContent=q
    btn.onclick=()=>{
      modal.close()
      init([...list.slice(i),...list.slice(0,i)])
    }
    $('content').append(btn)
  })
}
$('share').onclick=()=>{
  dialog('Share your score')
  const card=document.createElement('div')
  card.className='card'
  card.textContent=score()
  const btn=document.createElement('button')
  btn.textContent='Copy score and link'
  btn.onclick=async()=>{
    try{
      await navigator.clipboard.writeText('Adil Tajdar, '+card.textContent+'\n'+document.querySelector('[rel=canonical]').href)
      btn.textContent='Copied!'
    }catch{btn.textContent='Select the score above to copy it manually'}
  }
  $('content').append(card,btn)
}
const requestedSubject = new URLSearchParams(location.search).get("subject")
if(requestedSubject && Object.hasOwn(subjects,requestedSubject)) subject.value=requestedSubject
bookmark()
init()
