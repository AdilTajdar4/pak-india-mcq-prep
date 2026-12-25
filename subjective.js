// Subjective paper checker. Examiner is pure text analysis (no DOM, no network); the page code follows it.
// Regex lookbehind is avoided on purpose: older iPhones cannot parse it.
const Examiner = (() => {
  const MODES = {
    'css-essay': {name: 'CSS Essay', total: 100, min: 2500, max: 3000, pass: 40, unit: 'essay',
      rubric: {thesis: 15, structure: 20, evidence: 15, grammar: 25, vocabulary: 15, length: 10}},
    'css-precis': {name: 'CSS Precis', total: 20, min: 90, max: 150, pass: 8, unit: 'precis',
      rubric: {title: 3, length: 5, fidelity: 4, structure: 3, grammar: 5}},
    'pms-subjective': {name: 'PMS / FPSC Subjective', total: 20, min: 400, max: 800, pass: 8, unit: 'answer',
      rubric: {thesis: 3, structure: 4, evidence: 3, grammar: 5, vocabulary: 2, length: 3}}
  }
  const RUBRIC = {thesis: 'Thesis and introduction', structure: 'Paragraphs and coherence', evidence: 'Evidence and examples', grammar: 'Grammar and mechanics',
    vocabulary: 'Vocabulary and style', length: 'Length', title: 'Title', fidelity: 'Own words and objectivity'}

  const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0
  const cv = a => { const m = mean(a); return m ? Math.sqrt(mean(a.map(x => (x - m) ** 2))) / m : 0 }
  const set = s => new Set(s.split(' '))
  const wordsOf = s => s.match(/[A-Za-z\u00C0-\u024F]+(?:['-][A-Za-z\u00C0-\u024F]+)*|\d[\d,.]*/g) || []
  const matches = (text, re) => { const out = []; let m; re.lastIndex = 0; while ((m = re.exec(text))) { out.push(m); if (!m[0]) re.lastIndex++ } return out }
  // One character in, one character out, so positions still match what the student typed.
  const straighten = s => s.replace(/[\u2018\u2019\u201B]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\u00A0/g, ' ')
  const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

  const STOP = set('the and that this with from have has been were was are for not but its their they them which who whom whose will would can could should may might must shall also than then there these those such into over under between among about after before because while when where what how why all any some more most many much other only very own same both each few being does did doing had his her him she our your you out off per via upon within without through during against every one two three however therefore moreover furthermore hence thus')

  // ---- Splitting ----
  const LIST = /^\s*(?:[-•*–]|\(?(?:\d{1,2}|[ivx]{1,4}|[a-zA-Z])[.)])\s+/
  const ENDS = /[.?!]["')\]]*\s*$/
  function split(text) {
    const units = []
    const add = (raw, start) => {
      const lead = raw.length - raw.trimStart().length, body = raw.trim()
      if (!body) return
      const n = wordsOf(body).length
      const kind = LIST.test(body) && n <= 25 ? 'list' : n <= 14 && !/[.?!;,]["')\]]*$/.test(body) ? 'heading' : 'para'
      units.push({text: body, start: start + lead, words: n, kind})
    }
    for (const block of matches(text, /[^\n]+(?:\n(?![ \t]*\n)[^\n]+)*/g)) {
      const lines = matches(block[0], /[^\n]+/g)
      const separate = lines.length > 1 && lines.every(l => ENDS.test(l[0]) || LIST.test(l[0]) || wordsOf(l[0]).length <= 7)
      if (separate) lines.forEach(l => add(l[0], block.index + l.index))
      else add(block[0], block.index)
    }
    return units
  }
  const ABBR = /(?:\b(?:mr|mrs|ms|dr|prof|st|vs|no|gen|lt|col|maj|capt|sr|jr|art|govt|dept|fig|vol|e\.g|i\.e|cf|viz|[a-z])|\b[a-z]\.[a-z])\.$/i
  function sentencesOf(unit, para) {
    const out = [], text = unit.text
    let from = 0
    const push = to => {
      const raw = text.slice(from, to), lead = raw.length - raw.trimStart().length
      if (wordsOf(raw).length) out.push({text: raw.trim(), start: unit.start + from + lead, words: wordsOf(raw).length, para})
      from = to
    }
    for (const m of matches(text, /[.!?]+["')\]]*(?=\s+["'(\[]?[A-Z0-9])/g)) {
      const end = m.index + m[0].length
      if (m[0] === '.' && ABBR.test(text.slice(Math.max(0, end - 9), end)) && !/\bI\.$/.test(text.slice(from, end))) continue
      push(end)
    }
    push(text.length)
    return out
  }

  // ---- Grammar rules ----
  // [pattern, fix, message, category, weight, guard]. fix is text ($1 works) or a function of the match; guard blocks a rule when it matches the text just before.
  const AUX = /\b(?:do|does|did|can|could|will|would|shall|should|may|might|must|let|make|makes|made|help|helps|helped|have|see|if|whether|and|or|nor|to|of|with|for|in|on|by|about|behind|from)\s+(?:not\s+)?$/i
  // Skips "the number of students has" and "solving these problems is", where the plural noun is not the subject.
  const OFGROUP = /\b(?:of|in|for|among|between|by|with|to|from|about|on|and|or|[a-z]+ing)\s+(?:[\w'-]+\s+){0,3}$|\b(?:do|does|did)\s+(?:[\w'-]+\s+){0,2}$/i
  const PLURALS = 'people|children|women|men|masses|politicians|leaders|citizens|students|teachers|farmers|youngsters|countries|nations|institutions|policies|problems|issues|challenges|resources|parties|provinces|governments|reforms|laws|rights|factors|reasons|steps|measures'
  const SINGULAR = {problem: 'problems', reason: 'reasons', issue: 'issues', country: 'countries', nation: 'nations', factor: 'factors', cause: 'causes', challenge: 'challenges', way: 'ways', solution: 'solutions', pillar: 'pillars', part: 'parts', example: 'examples', leader: 'leaders', threat: 'threats', city: 'cities', source: 'sources', province: 'provinces', institution: 'institutions', policy: 'policies'}
  const BE = {are: 'is', have: 'has', were: 'was', do: 'does', is: 'are', has: 'have', was: 'were', does: 'do'}
  const PAST = {went: 'gone', took: 'taken', became: 'become', gave: 'given', began: 'begun', did: 'done', saw: 'seen', grew: 'grown', rose: 'risen', wrote: 'written', fell: 'fallen', chose: 'chosen', broke: 'broken', came: 'come', spoke: 'spoken', drove: 'driven', knew: 'known', forgot: 'forgotten'}
  const BASE = {has: 'have', had: 'have', went: 'go', goes: 'go', made: 'make', took: 'take', gave: 'give', gives: 'give', came: 'come', comes: 'come', saw: 'see', knew: 'know', became: 'become', becomes: 'become', got: 'get', said: 'say', told: 'tell', thought: 'think', brought: 'bring', wanted: 'want', needed: 'need', is: 'be', was: 'be', were: 'be', are: 'be', does: 'do', been: 'be'}
  const low = s => s.toLowerCase()
  const G = 'Agreement', T = 'Tense and verb form', U = 'Usage', M = 'Mechanics', C = 'Sentence construction', Y = 'Formal style'
  const RULES = [
    [/\b(he|she|it) (have|do|are|don't)\b/gi, m => m[1] + ' ' + (low(m[2]) === "don't" ? "doesn't" : BE[low(m[2])]), 'A singular subject (he, she, it) takes a singular verb.', G, 1, AUX],
    [/\b(they|we) (is|was|has|does)\b/gi, m => m[1] + ' ' + BE[low(m[2])], 'They and we take a plural verb.', G, 1],
    [/\bI (is|are|has|does)\b/g, m => 'I ' + {is: 'am', are: 'am', has: 'have', does: 'do'}[m[1]], 'The verb does not agree with I.', G, 1, /(?:\bWar|\band|\bor|\b[A-Z][a-z]+)\s+$/],
    [new RegExp('\\b(' + PLURALS + ') (is|was|has|does)\\b', 'gi'), m => m[1] + ' ' + BE[low(m[2])], 'This plural subject takes a plural verb.', G, 1, OFGROUP],
    [new RegExp('\\bone of (the|my|our|his|her|their|its|these|those) ((?:most |biggest |main |major |greatest |root |key |core )?(?:important |serious |pressing |critical |dangerous |significant )?)(' + Object.keys(SINGULAR).join('|') + ")\\b(?!['-])", 'gi'), m => 'one of ' + m[1] + ' ' + m[2] + SINGULAR[low(m[3])], '"One of the" is followed by a plural noun.', G, 1],
    [/\bone of (the|my|our|his|her|their|its|these|those) ((?:(?!who|that|which|where)[\w-]+ ){0,3}?[\w-]+s) (are|have|were)\b/gi, m => 'one of ' + m[1] + ' ' + m[2] + ' ' + BE[low(m[3])], 'The subject is "one", so the verb is singular.', G, 1],
    [/\b(every|each) (?!(?:other|year|month|week|day)\b)([a-z]+) (are|have|were)\b/gi, m => m[1] + ' ' + m[2] + ' ' + BE[low(m[3])], 'Every and each take a singular verb.', G, 1],
    [/\b(everyone|everybody|someone|somebody|nobody|anyone|no one) (are|have|were)\b/gi, m => m[1] + ' ' + BE[low(m[2])], 'This pronoun is singular.', G, 1, AUX],
    [/\bthere (is|was|has been) (many|several|various|numerous|two|three|four|five|different)\b/gi, m => 'there ' + ({is: 'are', was: 'were'}[low(m[1])] || 'have been') + ' ' + m[2], '"There" agrees with the plural noun that follows.', G, 1],
    [/\b(the number of [a-z]+) (are|have|were)\b/gi, m => m[1] + ' ' + BE[low(m[2])], '"The number of" is singular.', G, 1],
    [/\b(a number of [a-z]+) (is|has|was)\b/gi, m => m[1] + ' ' + BE[low(m[2])], '"A number of" is plural.', G, 1],
    [/\b(news|economics|politics|information|advice|furniture|equipment|knowledge|corruption|education|poverty|unemployment|democracy|terrorism|inflation|pollution|literacy) (are|have|were)\b/gi, m => m[1] + ' ' + BE[low(m[2])], 'This noun is uncountable and takes a singular verb.', G, 1, /(?:\b(?:and|or|of|in|to|for|on|by|do|does|did|with|from|against|about)|,)\s+(?:[\w-]+\s+){0,2}$/i],
    [/\bthis (problems|issues|things|people|countries|factors|reasons|steps|measures|policies|challenges)\b/gi, 'these $1', 'Use "these" with a plural noun.', G, 1],
    [/\b(these|those) (problem|issue|thing|country|factor|reason|step|policy|challenge)\b/gi, m => (low(m[1]) === 'these' ? 'this ' : 'that ') + m[2], 'A singular noun needs "this" or "that".', G, 1],

    [/\b(did not|didn't|does not|doesn't|do not|don't) (has|had|went|goes|made|took|gave|gives|came|comes|saw|knew|became|becomes|got|said|told|thought|brought|wanted|needed)\b/gi, m => m[1] + ' ' + BASE[low(m[2])], 'Use the base verb after do, does or did.', T, 1],
    [/\b(can|could|should|would|must|cannot) (not )?(has|is|was|are|does|goes|went|became|made|took|gave|came|been)\b/gi, m => m[1] + ' ' + (m[2] || '') + ({made: 'make', became: 'become'}[low(m[3])] || BASE[low(m[3])]), 'Use the base verb after a modal.', T, 1],
    [/\b(will|may|might) (not )?(goes|went|became|made|took|gave|came|been)\b/gi, m => m[1] + ' ' + (m[2] || '') + BASE[low(m[3])], 'Use the base verb after a modal.', T, 1],
    [/\b(could|should|would|must|might) of\b(?! course)/gi, '$1 have', 'The correct form is "have", not "of".', T, 1],
    [new RegExp('\\b(has|have|had|having) (' + Object.keys(PAST).join('|') + ')\\b', 'gi'), m => m[1] + ' ' + PAST[low(m[2])], 'Use the past participle after has, have or had.', T, 1],
    [/\b(is|are|was) been\b/gi, m => ({is: 'has', are: 'have', was: 'had'}[low(m[1])]) + ' been', 'Use has, have or had with "been".', T, 1],
    [/\b(is|are|am) ([a-z]+ing) since\b/gi, m => (low(m[1]) === 'is' ? 'has' : 'have') + ' been ' + m[2] + ' since', 'An action that started in the past and continues takes the present perfect continuous.', T, 1],
    [/\b(?:since|from) (?:the )?(last |past )?(\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|many|several|few) (years|months|decades|days|weeks|centuries)\b(?! (?:ago|to|of|old|before|earlier|onwards?))/gi, m => 'for ' + (m[1] ? 'the ' + m[1] : '') + m[2] + ' ' + m[3], 'Use "for" with a length of time and "since" with a starting point.', T, 1],
    [/\bmore (better|easier|stronger|weaker|worse|bigger|larger|smaller|poorer|richer|faster|cheaper|safer)\b/gi, '$1', 'Double comparative.', T, 1],
    [/\bmost (best|easiest|strongest|worst|biggest|largest|highest|lowest|poorest|richest|greatest)\b/gi, '$1', 'Double superlative.', T, 1],
    [/\bforward to (see|meet|hear|work|get|have|receive|join)\b/gi, m => 'forward to ' + {see: 'seeing', meet: 'meeting', hear: 'hearing', work: 'working', get: 'getting', have: 'having', receive: 'receiving', join: 'joining'}[low(m[1])], '"Look forward to" takes an -ing form.', T, 1],

    [/\b(discuss|discusses|discussed|discussing) about\b/gi, '$1', '"Discuss" takes no preposition.', U, 1],
    [/\b(emphasi[sz]e|emphasi[sz]es|emphasi[sz]ed|emphasi[sz]ing) (?:on|upon)\b/gi, '$1', '"Emphasise" takes no preposition. You may also write "put emphasis on".', U, 1],
    [/\bstressed on\b/gi, 'stressed', 'The verb "stress" takes no preposition.', U, 1],
    [/\b(comprise|comprises|comprising) of\b/gi, '$1', 'Use "comprise" or "consist of", not "comprise of".', U, 1],
    [/\b(consist|consists|consisted|consisting) on\b/gi, '$1 of', 'The phrase is "consist of".', U, 1],
    [/\b(reach|reaches|reached|reaching) (?:at|to) (?!least|most)/gi, '$1 ', '"Reach" takes no preposition before a place or result.', U, 0.5],
    [/\bdespite of\b/gi, 'despite', 'Write "despite" or "in spite of".', U, 1],
    [/\bcope up with\b/gi, 'cope with', 'The phrase is "cope with".', U, 1],
    [/\b(return|returned|revert|reverted) back\b/gi, '$1', '"Back" repeats the meaning of the verb.', U, 0.5],
    [/\brepeat(ed)? again\b/gi, 'repeat$1', '"Again" repeats the meaning of the verb.', U, 0.5],
    [/\baccording to (?:me|my (?:opinion|view|point of view))\b/gi, 'in my view', '"According to" is for other sources, not yourself.', U, 1],
    [/\b(superior|inferior|senior|junior|prior|preferable) than\b/gi, '$1 to', 'This word is followed by "to".', U, 1],
    [/\bmarried with\b/gi, 'married to', 'The phrase is "married to".', U, 1],
    [/\b(give|gives|gave|giving) (the |an |my |his |her |their )?(exam|exams|examination|examinations)\b/gi, m => ({give: 'take', gives: 'takes', gave: 'took', giving: 'taking'}[low(m[1])]) + ' ' + (m[2] || '') + m[3], 'Candidates take or sit an exam. The examiner gives it.', U, 1],
    [/\bpass(ed)? out (?:from|of)\b/gi, m => m[1] ? 'graduated from' : 'graduate from', 'In formal English, students graduate.', U, 0.5],
    [/\bdo the needful\b/gi, 'take the necessary action', 'Dated South Asian office phrase.', U, 0.5],
    [/\bprepone(d)?\b/gi, m => m[1] ? 'brought forward' : 'bring forward', 'Not standard in formal British English.', U, 0.5],
    [/\bthe reason (is|was) because\b/gi, 'the reason $1 that', '"Reason" and "because" repeat each other.', U, 1],
    [/\bcousin (?:brother|sister)\b/gi, 'cousin', '"Cousin" is enough.', U, 0.5],
    [/\b(informations|advices|furnitures|equipments|evidences|sceneries|feedbacks|knowledges|luggages|homeworks|poors|corruptions|unemployments)\b/gi, m => ({poors: 'the poor', sceneries: 'scenery'}[low(m[1])] || m[1].slice(0, -1)), 'This noun has no plural form in standard English.', U, 1],
    [/\bless (people|jobs|opportunities|schools|students|resources|women|children|hospitals|teachers|countries|chances)\b/gi, 'fewer $1', 'Use "fewer" with things you can count.', U, 1],
    [/\bmuch (people|problems|opportunities|countries|students|issues|challenges)\b/gi, 'many $1', 'Use "many" with things you can count.', U, 1],
    [/\bamount of (people|students|women|children|jobs|schools|countries|problems)\b/gi, 'number of $1', 'Use "number of" with things you can count.', U, 1],
    [/\b(to|will|may|might|can|could|would|must|not) loose\b/gi, '$1 lose', '"Loose" means not tight. The verb is "lose".', U, 1],
    [/\b(will|may|can|could|would|adversely|badly|negatively|severely|directly) effect(ed)?\b/gi, '$1 affect$2', '"Affect" is the verb and "effect" is usually the noun.', U, 1],
    [/\b(an|the) affects?\b/gi, m => m[1] + ' effect' + (/s$/i.test(m[0]) ? 's' : ''), '"Effect" is the noun.', U, 1],
    [/\bit's (own|impact|effects?|role|economy|people|citizens|policies|policy|institutions|resources|neighbou?rs?)\b/gi, 'its $1', '"It\'s" means "it is". The possessive has no apostrophe.', U, 1],
    [/\bits (a|an|the|not|been)\b/gi, "it's $1", 'Here the meaning is "it is" or "it has". Write it in full in an exam.', U, 1, /\b(?:of|in|for|with|by|to|from|on)\s+$/i],
    [/\bthere (own|lives|families|homes|children|rights|leaders)\b/gi, 'their $1', '"Their" shows possession.', U, 1],
    [/\btheir (is|are|was|were|has been|have been)\b/gi, 'there $1', '"There" introduces the sentence.', U, 1],
    [/\b(more|less|better|worse|rather|greater|higher|lower|fewer|larger|smaller|stronger) then\b/gi, '$1 than', 'Use "than" in a comparison.', U, 1],
    [/\bin spite (?!of\b)([a-z]+)/gi, 'in spite of $1', 'The phrase is "in spite of".', U, 1],

    [/\b(although|though|even though)\b([^.?!;\n]{5,160}), but\b(?! also)/gi, m => m[1] + ' ... , [remove "but"]', 'Use "although" or "but", not both.', C, 1],
    [/(?:^|[.?!]\s+)(because)\b([^.?!;\n]{5,140}), (so|therefore)\b/gi, m => m[1] + ' ... , [remove "' + m[3] + '"]', 'One linking word is enough here.', C, 1],
    [/([a-z]), (however|therefore|moreover|furthermore|consequently|nevertheless) (it|he|she|they|we|the|this|these|there)\b/g, '$1; $2, $3', 'Comma splice. Two full sentences need a semicolon or a full stop.', C, 1],
    [/(^|[.!?]\s+)(However|Moreover|Furthermore|Therefore|Consequently|Nevertheless|In addition|For example|For instance|On the other hand|In conclusion|As a result) (?!to\b|of\b|hard\b|much\b|many\b|difficult\b)(?=[a-z])/g, '$1$2, ', 'Put a comma after an introductory linking word.', M, 0.5],

    [/\b([A-Za-z]+)(?:[ \t]+|[ \t]*\n[ \t]*)\1\b/gi, '$1', 'Repeated word.', M, 1],
    [/(^|[\s(])i(?='(?:m|ve|ll|d)\b|\s+[a-z])/g, '$1I', 'The pronoun "I" is always a capital.', M, 1],
    [/\b(pakistan|pakistani|pakistanis|islam|islamic|quran|muslim|muslims|india|indian|china|chinese|america|american|afghanistan|iran|english|urdu|punjab|sindh|balochistan|kashmir|lahore|karachi|islamabad|peshawar|quetta|allah|europe|asia|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|september|october|november|december)\b/g, m => m[1][0].toUpperCase() + m[1].slice(1), 'Proper nouns start with a capital.', M, 1],
    [/\b(?!(?:etc|vs|govt|no|art|viz|dept|Dr|Mr|Mrs|Prof|Gen|Lt|Col)\.)([A-Za-z]{2,}[.!?]) ([a-z])/g, m => m[1] + ' ' + m[2].toUpperCase(), 'Start a sentence with a capital.', M, 1],
    [/[A-Za-z)]( +)([,.;:?!])(?=\s|$)/g, m => m[0][0] + m[2], 'No space before a punctuation mark.', M, 0.5],
    [/([a-z]),([a-z])/gi, '$1, $2', 'Leave a space after a comma.', M, 0.5],
    [/([a-z]{2})\.([A-Z][a-z]+)/g, '$1. $2', 'Leave a space after a full stop.', M, 0.5],
    [/([,;:])\1+/g, '$1', 'Doubled punctuation.', M, 0.5],
    [/([!?])[!?]+/g, '$1', 'One mark is enough in formal writing.', Y, 0.5],
    [/(^|[.!?]\s+)A ([aeiouAEIOU][a-z]+)/g, m => m[1] + 'An ' + m[2], 'Use "an" before a vowel sound.', M, 1],
    [/\ba ([aeiou][a-z]+)/g, 'an $1', 'Use "an" before a vowel sound.', M, 1],
    [/\b(an|An) (university|universities|universal|unique|united|uniform|union|unit|useful|usual|European|one)\b/g, m => m[1][0] + ' ' + m[2], 'This word starts with a consonant sound, so use "a".', M, 1],
    [/\b(an|An) ([bcdfgjklmnpqrstvwxyz][a-z]+)/g, m => m[1][0] + ' ' + m[2], 'Use "a" before a consonant sound.', M, 1],

    [/\b(u|ur|bcz|bcoz|coz|plz|pls|gonna|wanna|thru|tho|btw)\b/g, m => ({u: 'you', ur: 'your', bcz: 'because', bcoz: 'because', coz: 'because', plz: 'please', pls: 'please', gonna: 'going to', wanna: 'want to', thru: 'through', tho: 'though', btw: '[remove]'}[m[1]]), 'Message shorthand is not accepted in an exam.', Y, 1],
    [/\b(ca|wo|do|does|did|is|are|was|were|has|have|had|could|should|would)n't\b/gi, m => ({ca: 'cannot', wo: 'will not'}[low(m[1])] || low(m[1]) + ' not'), 'Write contractions in full in formal prose.', Y, 0.25],
    [/\ba lot of\b/gi, 'much / many', 'Informal. Choose a more exact word.', Y, 0.25],
    [/\bas per\b/gi, 'according to', 'Office phrase. "According to" reads better in an essay.', Y, 0.25],
    [/\betc\b\.?/gi, 'and others / name the items', 'Avoid "etc." in an exam answer. Name the items.', Y, 0.25],
    [/ & /g, ' and ', 'Write "and" in full.', Y, 0.25]
  ]
  const VOWEL_SOUND_OK = /^a (?:uni(?!n(?!i[ao]n))|use|usu|uti|euro|ewe|one\b|once\b|ubiq|uran|unan)/i   // "a university", "a European"
  const SPELL = Object.fromEntries(`recieve:receive beleive:believe acheive:achieve goverment:government govermant:government enviroment:environment seperate:separate definately:definitely occured:occurred occurence:occurrence neccessary:necessary necessory:necessary existance:existence independance:independence independant:independent developement:development tommorow:tomorrow begining:beginning writting:writing untill:until truely:truly arguement:argument judgement:judgement commitee:committee comittee:committee accomodate:accommodate accross:across agressive:aggressive apparant:apparent becuase:because becouse:because buisness:business calender:calendar catagory:category collegue:colleague concious:conscious corrupton:corruption curruption:corruption critisism:criticism critisize:criticise dissapear:disappear dissapoint:disappoint disasterous:disastrous embarass:embarrass exagerate:exaggerate familar:familiar finaly:finally foriegn:foreign gaurantee:guarantee guidence:guidance harrassment:harassment heros:heroes hinderance:hindrance immediatly:immediately importent:important intrest:interest knowlege:knowledge labled:labelled lisence:licence maintainance:maintenance maintenence:maintenance managment:management millenium:millennium mispell:misspell noticable:noticeable opprotunity:opportunity oppurtunity:opportunity oppertunity:opportunity parliment:parliament parlament:parliament persue:pursue politican:politician posession:possession prefered:preferred priviledge:privilege probaly:probably proffesional:professional pronounciation:pronunciation publically:publicly recomend:recommend refered:referred religous:religious responsibilty:responsibility resourses:resources rythm:rhythm secratary:secretary similiar:similar sincerly:sincerely soverignty:sovereignty sovereignity:sovereignty strenght:strength succesful:successful successfull:successful sucess:success supress:suppress suprise:surprise terroism:terrorism threshhold:threshold tounge:tongue tyrany:tyranny unemployement:unemployment usefull:useful vaccum:vacuum wich:which wether:whether wierd:weird helpfull:helpful peacefull:peaceful powerfull:powerful demoracy:democracy econmic:economic economical-crisis:economic-crisis poeple:people pepole:people socity:society libary:library literacey:literacy educaton:education educatoin:education constituition:constitution constitutionl:constitutional accountibility:accountability transperency:transparency infrastucture:infrastructure nowaday:nowadays now-a-days:nowadays alot:a_lot infact:in_fact inspite:in_spite eventhough:even_though upto:up_to atleast:at_least inorder:in_order aswell:as_well thier:their teh:the adress:address benifit:benefit benificial:beneficial greatful:grateful grammer:grammar humen:human lenght:length prosperty:prosperity stablity:stability tecnology:technology`
    .split(/\s+/).map(p => p.split(':').map(x => x.replace(/_/g, ' '))).filter(([a, b]) => a !== b))
  const US_UK = {color: 'colour', labor: 'labour', honor: 'honour', favor: 'favour', behavior: 'behaviour', neighbor: 'neighbour', center: 'centre', defense: 'defence', traveled: 'travelled', fulfill: 'fulfil', program: 'programme', organize: 'organise', realize: 'realise', recognize: 'recognise', analyze: 'analyse'}
  const NOT_PASSIVE = set('need indeed interested tired excited supposed hundred united concerned pleased worried scared determined educated talented')
  const IRREGULAR = 'given|taken|made|done|seen|known|shown|written|built|held|kept|left|led|lost|met|paid|put|said|sent|set|told|thought|brought|bought|taught|found|driven|chosen|broken|spoken|drawn|grown|fought|caught|won|spent|understood|laid|cut|hit|torn|worn|born|begun|forgotten|hidden|stolen|thrown|undertaken|overcome'
  const PASSIVE = new RegExp('\\b(?:am|is|are|was|were|be|been|being)\\b(?: [a-z]+ly| not| also| often| never)?\\s+([a-z]{2,}ed|' + IRREGULAR + ')\\b', 'i')

  function grammar(text, sentences) {
    let issues = []
    for (const [re, fix, message, category, weight, guard] of RULES) {
      for (const m of matches(text, re)) {
        if (guard && guard.test(text.slice(Math.max(0, m.index - 60), m.index))) continue
        if (message === 'Repeated word.' && /^(?:had|that)$/i.test(m[1])) continue
        if (/"an" before/.test(message) && VOWEL_SOUND_OK.test(m[0].replace(/^[.!?]\s+/, ''))) continue
        const to = typeof fix === 'function' ? fix(m) : fix.replace(/\$(\d)/g, (_, n) => m[n] || '')
        // Rules that need the end of the previous sentence report only their own part.
        const skip = (m[0].match(/^[.!?]\s+/) || m[0].match(/^[\s(]/) || [''])[0].length
        issues.push({index: m.index + skip, length: m[0].length - skip, found: m[0].slice(skip).trim(), fix: to.replace(/^(?:[.!?]\s+|\()/, '').trim(), message, category, weight})
      }
    }
    const us = []
    for (const m of matches(text, /[A-Za-z]+(?:-[A-Za-z]+)*/g)) {
      const word = low(m[0])
      const right = Object.prototype.hasOwnProperty.call(SPELL, word) && SPELL[word]
      if (right) issues.push({index: m.index, length: m[0].length, found: m[0], fix: /^[A-Z]/.test(m[0]) ? right[0].toUpperCase() + right.slice(1) : right, message: 'Check the spelling.', category: 'Spelling', weight: 1})
      if (Object.prototype.hasOwnProperty.call(US_UK, word)) us.push(word)
    }
    sentences.forEach((s, i) => {
      const joins = matches(s.text, /\b(?:and|but|so|because|which)\b/gi).length
      if (s.words > 45 || (s.words > 32 && joins >= 4 && !/[;:]/.test(s.text)))
        issues.push({index: s.start, length: 0, found: '', fix: 'Split it into two sentences, each with one main idea.', message: `Possible run-on: ${s.words} words with ${plural(joins, 'joining word')}.`, category: C, weight: 1})
      if (/^(?:Because|Although|Whereas|Though|Which)\b[^,?]*$/.test(s.text) && s.words < 16)
        issues.push({index: s.start, length: 0, found: '', fix: 'Join it to the sentence before or after.', message: 'Possible sentence fragment.', category: C, weight: 1})
      if (i > 1 && [1, 2].every(k => sentences[i - k].para === s.para && low(wordsOf(sentences[i - k].text)[0]) === low(wordsOf(s.text)[0])))
        issues.push({index: s.start, length: 0, found: '', fix: 'Vary the opening word.', message: `Three sentences in a row start with "${wordsOf(s.text)[0]}".`, category: Y, weight: 0.5})
    })
    for (const [a, b] of ['()', '[]']) {
      const open = text.split(a).length, close = text.split(b).length
      // Outline numbering such as "a)" or "1)" has no opening bracket, so only a missing closing one is reported.
      if (open > close) issues.push({index: text.lastIndexOf(a), length: 1, found: a, fix: 'Add the closing ' + b, message: 'A bracket is not closed.', category: M, weight: 0.5})
    }
    issues.sort((a, b) => a.index - b.index || b.length - a.length)
    let end = -1
    issues = issues.filter(x => { if (x.length && x.index < end) return false; if (x.length) end = x.index + x.length; return true })
    return {issues, us: [...new Set(us)]}
  }

  // ---- Structure ----
  const LINKS = {
    Adding: /\b(?:moreover|furthermore|in addition|additionally|besides|likewise|similarly|equally)\b/gi,
    Contrast: /\b(?:however|nevertheless|nonetheless|on the other hand|on the contrary|in contrast|conversely|whereas|although|despite|in spite of|yet)\b/gi,
    'Cause and result': /\b(?:therefore|consequently|as a result|hence|thus|accordingly|because|owing to|due to)\b/gi,
    Example: /\b(?:for example|for instance|such as|to illustrate|a case in point|in particular)\b/gi,
    Order: /\b(?:first|firstly|second|secondly|third|thirdly|finally|to begin with|meanwhile|subsequently|lastly)\b/gi,
    Conclusion: /\b(?:in conclusion|to conclude|to sum up|in short|in a nutshell|in the final analysis|ultimately|overall)\b/gi
  }
  const THESIS = /\b(?:this (?:essay|paper|answer|discussion) (?:\w+ )?(?:argues?|contends?|examines?|discusses|seeks|explores?|maintains?|attempts?|analyses|will)|it (?:can|will|may) be (?:argued|contended|said) that|the (?:central|main) (?:argument|thesis|contention)|I (?:shall|will|believe|contend|argue)|thesis statement)\b/i
  const STANCE = /\b(?:must|should|needs? to|cannot|only (?:when|if|by)|unless|therefore|hence|thus|rather than|root cause|because|key to|depends? (?:on|upon)|lies in)\b/i
  const CLOSING = /\b(?:in conclusion|to conclude|to sum up|in short|in a nutshell|in the final analysis|ultimately|overall|therefore|thus|hence|in sum|the way forward)\b/i
  const FACT = {
    'dates and figures': /\b(?:1[5-9]|20)\d\d\b|\b\d[\d,.]*\s?(?:%|percent|per cent|million|billion|trillion|crore|lakh)/gi,
    'named sources': /\b(?:according to|reports? (?:by|of|that)|survey|index|world bank|imf|united nations|undp|unicef|amnesty|constitution|articles? \d+|supreme court|quaid|jinnah|iqbal|economic survey|human rights watch|transparency international)\b/gi,
    'worked examples': /\b(?:for example|for instance|such as|case of|a case in point|to illustrate)\b/gi
  }
  const ACADEMIC = set('governance sovereignty accountability institutional institutions transparency legitimacy constitutional democratic economic fiscal judicial legislative geopolitical strategic sustainable equitable implementation mechanism paradigm framework discourse empirical inherent inevitable prevalent unprecedented contemporary consequence substantial significant pragmatic coherent comprehensive autonomy federalism decentralisation devolution polarisation extremism marginalised disparity prosperity stability resilience ideology hegemony multilateral bilateral diplomacy deterrence reform reforms undermine exacerbate mitigate perpetuate facilitate impede bolster curtail advocate consolidate')
  const VAGUE = /\b(?:very|really|things?|stuff|nice|good|bad|big|a lot|lots of|kind of|sort of|basically|actually|obviously|day by day|in today's world|since time immemorial)\b/gi

  function mattr(words, size = 50) {
    if (words.length <= size) return words.length ? new Set(words).size / words.length * (0.75 + 0.25 * words.length / size) : 0
    const out = []
    for (let i = 0; i + size <= words.length; i += 5) out.push(new Set(words.slice(i, i + size)).size / size)
    return mean(out)
  }

  // ---- AI indicator ----
  const AI_PHRASES = [
    [/\bdelv(?:e|es|ed|ing) (?:deeper )?into\b/gi, 3], [/\b(?:stands? as |is |as |serves? as )?a testament to\b/gi, 3],
    [/\bin conclusion,? it is (?:important|worth|crucial|essential|clear)[\w ]*?(?:note|noting|remember|that)\b/gi, 3],
    [/\bit(?: is|'s) (?:important|worth|crucial|essential) (?:to note|noting|to remember|to recogni[sz]e|mentioning)\b/gi, 2],
    [/\b(?:rich|intricate|complex|vibrant) tapestry\b/gi, 3], [/\btapestry of\b/gi, 3], [/\bnavigat(?:e|es|ing) the (?:complex|complexities|challenges|landscape|intricacies)\w*\b/gi, 3],
    [/\b(?:ever-evolving|ever-changing|rapidly evolving|fast-paced)(?: \w+)?\b/gi, 2], [/\bin today's (?:\w+[ -]){0,2}(?:world|era|age|landscape|society)\b/gi, 2],
    [/\bplays? an? (?:crucial|pivotal|vital|key|significant) role\b/gi, 1], [/\bmultifaceted\b/gi, 1.5], [/\bunderscor(?:e|es|ed|ing) the\b/gi, 1.5],
    [/\bfoster(?:s|ing)? (?:a|an) (?:sense|culture|environment)\b/gi, 2], [/\bholistic approach\b/gi, 1.5], [/\bpaving the way\b|\bpaves? the way\b/gi, 1.5],
    [/\bnot only\b[^.?!\n]{3,90}\bbut also\b/gi, 1], [/\b(?:it is|it's|this is) not (?:just|merely|simply)\b[^.?!\n]{3,80}(?:;|,|—|–)/gi, 2],
    [/\b(?:unlock|unleash|harness)(?:es|ing)? the (?:full )?(?:potential|power)\b/gi, 2], [/\bshed(?:s|ding)? light on\b/gi, 1], [/\ba beacon of\b/gi, 2],
    [/\bseamless(?:ly)?\b/gi, 1.5], [/\bmyriad\b/gi, 1], [/\bin the realm of\b/gi, 2], [/\bat its core\b/gi, 1.5], [/\bas an AI(?: language)? model\b/gi, 12], [/\bgame[- ]changer\b/gi, 1.5],
    [/\bgarner(?:s|ed|ing)? (?:significant |widespread )?(?:attention|support)\b/gi, 1], [/\bprofound(?:ly)? (?:impact|implications?|effect)\b/gi, 1], [/\bby (?:embracing|fostering|leveraging|harnessing)\b/gi, 1.5]
  ]
  function authenticity(text, sentences, paras, words) {
    const phrases = {}, spans = []
    let points = 0
    for (const [re, weight] of AI_PHRASES) for (const m of matches(text, re)) {
      const from = m.index, to = from + m[0].length
      if (spans.some(([a, b]) => from < b && to > a)) continue   // part of a phrase already counted
      spans.push([from, to])
      const key = m[0].replace(/\s+/g, ' ')
      phrases[key] = (phrases[key] || 0) + 1
      points += weight
    }
    if (words.length < 100 || sentences.length < 6) return {enough: false, score: null, signals: [], phrases}
    const spread = cv(sentences.map(s => s.words)), rich = mattr(words.map(low))
    const opener = sentences.filter(s => /^(?:Moreover|Furthermore|Additionally|In addition|Consequently|Ultimately|Overall|Firstly|Secondly|Lastly|In conclusion)\b/.test(s.text)).length / sentences.length
    const evenParas = paras.length >= 4 ? cv(paras.map(p => p.words)) : null
    const signals = [
      ['Stock AI phrases', 40, clamp(points * 500 / Math.max(words.length, 300) / 10), plural(Object.values(phrases).reduce((a, b) => a + b, 0), 'phrase') + ' found'],
      ['Sentence-length burstiness', 30, clamp((0.58 - spread) / 0.33), `variation ${spread.toFixed(2)}. Human writing is often above 0.50`],
      ['Paragraphs of equal size', 10, evenParas === null ? 0 : clamp((0.4 - evenParas) / 0.3), evenParas === null ? 'fewer than 4 paragraphs, not counted' : `variation ${evenParas.toFixed(2)}`],
      ['Linking words as openers', 10, clamp((opener - 0.08) / 0.22), Math.round(opener * 100) + '% of sentences'],
      ['Lexical richness', 10, clamp((rich - 0.8) / 0.1), `${Math.round(rich * 100)}% different words per 50. Very even, rich wording adds a little`]
    ].map(([name, max, part, note]) => ({name, max, points: Math.round(max * part), note}))
    const score = signals.reduce((a, s) => a + s.points, 0)
    return {enough: true, score, level: score >= 60 ? 'High' : score >= 35 ? 'Moderate' : 'Low', signals, phrases}
  }

  // ---- Grading ----
  function analyse(input, modeId, {topic = '', passage = ''} = {}) {
    const mode = MODES[modeId], text = straighten(input.replace(/\r\n?/g, '\n'))
    const units = split(text)
    const paras = units.filter(u => u.kind === 'para')
    const sentences = paras.flatMap((p, i) => sentencesOf(p, i))
    const all = wordsOf(text), prose = paras.flatMap(p => wordsOf(p.text)), lower = prose.map(low)
    const {issues, us} = grammar(text, sentences)
    const n = all.length
    const rows = {}, tips = []
    const tip = (priority, title, detail) => tips.push({priority, title, detail})
    const good = t => ({good: true, text: t}), bad = t => ({good: false, text: t})

    // Length
    let {min, max} = mode, lengthNote = `Target ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')} words`
    const counted = modeId === 'css-precis' ? prose.length : n
    const passageWords = wordsOf(passage).length
    if (modeId === 'css-precis') {
      if (passageWords >= 60) { min = Math.round(passageWords / 3 * 0.85); max = Math.round(passageWords / 3 * 1.15); lengthNote = `One third of the ${passageWords}-word passage is about ${Math.round(passageWords / 3)} words` }
      else lengthNote = 'No passage given, so a typical 90 to 150 words was assumed'
    } else if (modeId === 'pms-subjective') lengthNote += ', a common guide for a 20-mark answer'
    const lengthPart = counted < min ? (counted / min) ** 1.3 : counted <= max * 1.1 ? 1 : clamp(1 - (counted / max - 1.1) * 1.5, 0.3)
    rows.length = [lengthPart, [(counted >= min && counted <= max * 1.1 ? good : bad)(`${counted.toLocaleString('en-US')} words. ${lengthNote}.`)]]
    if (counted < min) tip(modeId === 'css-precis' ? 2 : 1, 'Write more', `You are ${(min - counted).toLocaleString('en-US')} words short. ` + (modeId === 'css-precis' ? 'Check that every main idea of the passage is covered.' : 'Add a paragraph per missing argument, each with its own evidence, instead of padding sentences.'))
    if (counted > max * 1.1) tip(2, 'Cut the length', `You are ${(counted - max).toLocaleString('en-US')} words over. ` + (modeId === 'css-precis' ? 'Remove examples, repetition and description first.' : 'Remove repeated points and save time for revision.'))

    // Grammar
    const weight = issues.reduce((a, x) => a + x.weight, 0), rate = weight * 100 / Math.max(n, 1)
    const byCategory = {}
    issues.forEach(x => { byCategory[x.category] = (byCategory[x.category] || 0) + 1 })
    const top = Object.entries(byCategory).sort((a, b) => b[1] - a[1])
    rows.grammar = [0.95 * Math.exp(-rate * 0.3), [issues.length ? bad(`${plural(issues.length, 'point')} flagged: ` + top.map(([k, v]) => `${k.toLowerCase()} ${v}`).join(', ') + '.') : good('No common errors matched. Rules cannot catch everything, so still proofread.')]]
    if (top.length) tip(rate > 2 ? 1 : 2, 'Fix ' + top[0][0].toLowerCase() + ' first', `It is your most frequent problem (${plural(top[0][1], 'time')}). Correct each case in the line-by-line list below, then rewrite those sentences from memory.`)
    const passive = sentences.filter(s => { const m = s.text.match(PASSIVE); return m && !NOT_PASSIVE.has(low(m[1])) })
    const passiveRatio = sentences.length ? passive.length / sentences.length : 0
    if (sentences.length >= 5 && passiveRatio > 0.35) {
      rows.grammar[0] *= 0.93
      rows.grammar[1].push(bad(`${Math.round(passiveRatio * 100)}% of sentences look passive. Aim for under 30%.`))
      tip(3, 'Use more active verbs', `For example, rewrite: "${passive[0].text.slice(0, 140)}${passive[0].text.length > 140 ? '...' : ''}" Name who does the action.`)
    } else rows.grammar[1].push(good(`${Math.round(passiveRatio * 100)}% of sentences look passive.`))
    if (us.length) tip(4, 'Keep British spelling', 'You used ' + us.map(w => `${w} (${US_UK[w]})`).join(', ') + '. Use one system throughout.')

    // Structure
    const links = Object.fromEntries(Object.entries(LINKS).map(([k, re]) => [k, matches(text, re).length]))
    const linkTotal = Object.values(links).reduce((a, b) => a + b, 0), linkKinds = Object.values(links).filter(Boolean).length
    const linkRate = linkTotal * 100 / Math.max(prose.length, 1)
    const last = paras[paras.length - 1], concludes = paras.length > 1 && CLOSING.test(last.text)
    const structureNotes = []
    let structurePart
    if (modeId === 'css-precis') {
      const flow = clamp(linkTotal / 2)
      structurePart = (paras.length === 1 ? 0.55 : paras.length === 2 ? 0.35 : 0.15) + 0.45 * flow
      structureNotes.push(paras.length === 1 ? good('One paragraph, as expected.') : bad(`${paras.length} paragraphs. A precis is normally one.`))
      structureNotes.push(linkTotal ? good(`${plural(linkTotal, 'linking word')}.`) : bad('No linking words, so the ideas read as separate points.'))
      if (paras.length > 1) tip(2, 'Merge into one paragraph', 'Keep the order of the original passage and join the ideas with linking words.')
    } else {
      const wantParas = modeId === 'css-essay' ? 12 : 4
      const long = paras.filter(p => p.words > (modeId === 'css-essay' ? 300 : 220)), thin = paras.filter(p => p.words < 35)
      const balance = paras.length ? 1 - (long.length + thin.length) / paras.length : 0
      const outline = units.some(u => /\boutline\b/i.test(u.text) && u.words <= 6) || units.slice(0, Math.max(6, Math.ceil(units.length / 2))).filter(u => u.kind === 'list').length >= 4
      const ending = modeId === 'css-essay' ? 0.1 * concludes + 0.1 * outline : 0.2 * concludes
      structurePart = 0.35 * clamp(paras.length / wantParas) + 0.2 * balance + 0.15 * clamp(linkRate) + 0.1 * clamp(linkKinds / 4) + ending
      structureNotes.push((paras.length >= wantParas ? good : bad)(`${plural(paras.length, 'paragraph')}. About ${wantParas} or more suits this paper.`))
      if (long.length) structureNotes.push(bad(`${plural(long.length, 'paragraph')} too long.`))
      if (thin.length) structureNotes.push(bad(`${plural(thin.length, 'paragraph')} under 35 words.`))
      structureNotes.push((linkKinds >= 4 ? good : bad)(`${plural(linkTotal, 'linking word')} of ${plural(linkKinds, 'type')} (6 types checked).`))
      structureNotes.push(concludes ? good('The last paragraph reads like a conclusion.') : bad('No clear conclusion found.'))
      if (modeId === 'css-essay') {
        structureNotes.push(outline ? good('Outline found.') : bad('No outline found.'))
        if (!outline) tip(1, 'Start with an outline', 'The CSS essay paper asks for one. List your introduction, main arguments, counter-argument and conclusion in numbered lines before the essay.')
      }
      if (paras.length < wantParas) tip(2, 'Use more paragraphs', 'Give each argument its own paragraph: topic sentence, explanation, evidence, then a line linking back to the question.')
      if (long.length) tip(3, 'Split long paragraphs', `Paragraph ${paras.indexOf(long[0]) + 1} has ${long[0].words} words. Break it where the idea changes.`)
      if (!concludes) tip(2, 'Write a conclusion', 'End with a short paragraph that answers the question again and gives your final judgement. Add no new evidence there.')
      const missing = Object.keys(links).filter(k => !links[k] && k !== 'Conclusion')
      if (missing.length >= 2) tip(3, 'Widen your linking words', 'Missing types: ' + missing.join(', ').toLowerCase() + '. Use each only where the logic needs it.')
    }
    rows.structure = [structurePart, structureNotes]

    // Thesis, evidence, vocabulary
    const rich = mattr(lower)
    const content = lower.filter(w => w.length > 3 && !STOP.has(w) && !/\d/.test(w))
    const freq = {}
    content.forEach(w => { freq['$' + w] = (freq['$' + w] || 0) + 1 })
    const topicWords = [...new Set(wordsOf(topic).map(low).filter(w => w.length > 3 && !STOP.has(w)))]
    const stem = w => w.slice(0, Math.max(4, Math.min(6, w.length - 2)))
    const overused = Object.entries(freq).map(([w, c]) => [w.slice(1), c]).filter(([w, c]) => c >= Math.max(5, content.length * 0.025) && !topicWords.some(t => stem(t) === stem(w))).sort((a, b) => b[1] - a[1]).slice(0, 5)
    if (mode.rubric.thesis) {
      const intro = paras.slice(0, 2).map(p => p.text).join(' '), first = paras[0]
      const explicit = THESIS.test(intro), stance = STANCE.test(intro)
      const introWords = first ? first.words : 0, sized = introWords >= 40 && introWords <= (modeId === 'css-essay' ? 350 : 160)
      const near = topicWords.filter(t => low(intro).includes(stem(t))), anywhere = topicWords.filter(t => low(text).includes(stem(t)))
      const relevance = topicWords.length ? 0.5 * near.length / topicWords.length + 0.5 * anywhere.length / topicWords.length : null
      const base = 0.5 * (explicit ? 1 : stance ? 0.65 : 0.1) + 0.25 * (sized ? 1 : 0.4)
      rows.thesis = [relevance === null ? base / 0.75 * 0.9 : base + 0.25 * relevance, [
        explicit ? good('Clear thesis or statement of purpose near the start.') : stance ? good('The opening takes a position, but the thesis could be more direct.') : bad('No thesis found in the first two paragraphs.'),
        (sized ? good : bad)(`First paragraph: ${introWords} words.`),
        relevance === null ? bad('No question given, so relevance was not checked.') : (relevance >= 0.6 ? good : bad)(`${near.length} of ${topicWords.length} key words from the question appear in the opening.`)]]
      if (!explicit) tip(1, 'State your thesis directly', 'End the introduction with one sentence that answers the question. Pattern: "This essay argues that [position] because [reason 1] and [reason 2]."')
      if (relevance !== null && relevance < 0.6) tip(1, 'Answer the exact question', 'Key words missing from your opening: ' + topicWords.filter(t => !near.includes(t)).join(', ') + '.')
    }
    if (mode.rubric.evidence) {
      const facts = Object.entries(FACT).map(([k, re]) => [k, matches(text, re).length])
      const totalFacts = facts.reduce((a, [, c]) => a + c, 0), want = Math.max(4, n / 130)
      rows.evidence = [0.7 * clamp(totalFacts / want) + 0.3 * facts.filter(([, c]) => c).length / 3, facts.map(([k, c]) => (c ? good : bad)(`${c} ${k}.`))]
      if (totalFacts < want) tip(2, 'Support claims with evidence', 'Add dates, figures, constitutional articles, reports or Pakistani examples. Use only facts you are sure of. This tool counts evidence but cannot confirm that it is true.')
    }
    if (mode.rubric.vocabulary) {
      const academic = new Set(lower.filter(w => ACADEMIC.has(w))).size, vague = matches(text, VAGUE).map(m => low(m[0])), vagueRate = vague.length * 100 / Math.max(n, 1)
      const wantAcademic = modeId === 'css-essay' ? 15 : 5
      rows.vocabulary = [0.45 * clamp((rich - 0.55) / 0.25) + 0.3 * clamp(academic / wantAcademic) + 0.25 * clamp(1 - vagueRate / 2) - 0.03 * overused.length, [
        (rich >= 0.72 ? good : bad)(`Lexical diversity: ${Math.round(rich * 100)}% different words in every 50.`),
        (academic >= wantAcademic / 2 ? good : bad)(`${plural(academic, 'formal or subject term')}.`),
        (vagueRate < 0.8 ? good : bad)(`${plural(vague.length, 'vague or filler word')}.`)]]
      if (overused.length) tip(3, 'Vary repeated words', 'Used often: ' + overused.map(([w, c]) => `${w} (${c})`).join(', ') + '.')
      if (vagueRate >= 0.8) tip(3, 'Replace vague words', 'Look again at: ' + [...new Set(vague)].slice(0, 8).join(', ') + '.')
    }

    // Precis only
    if (mode.rubric.title) {
      const first = units[0], title = first && (first.kind === 'heading' || /^title\s*[:-]/i.test(first.text)) ? first.text.replace(/^title\s*[:-]\s*/i, '') : ''
      const size = wordsOf(title).length
      rows.title = [title ? (size >= 2 && size <= 10 ? 0.9 : 0.55) : 0, [title ? good(`Title found: "${title}". Check that it covers the central idea.`) : bad('No title found on the first line.')]]
      if (!title) tip(1, 'Add a title', 'Write a title of 3 to 8 words on its own first line, with no full stop. It should name the central idea.')
      const personal = matches(lower.join(' '), /\b(?:i|my|me|we|our)\b/g).length
      const examples = matches(text, /\b(?:for example|for instance|such as)\b/gi).length
      let copied = null
      if (passageWords >= 60) {
        const grams = w => w.slice(0, -4).map((_, i) => w.slice(i, i + 5).join(' '))
        const source = new Set(grams(wordsOf(straighten(passage)).map(low))), mine = grams(lower)
        copied = mine.length ? mine.filter(g => source.has(g)).length / mine.length : 0
      }
      rows.fidelity = [0.35 * clamp(1 - personal / 3) + 0.2 * clamp(1 - examples / 2) + 0.45 * (copied === null ? 0.7 : clamp(1 - (copied - 0.05) / 0.4)), [
        personal ? bad(`${plural(personal, 'first-person word')}.`) : good('No first-person words.'),
        examples ? bad(`${plural(examples, 'example')} kept.`) : good('No examples kept.'),
        copied === null ? bad('No passage given, so copying was not checked.') : (copied <= 0.15 ? good : bad)(`${Math.round(copied * 100)}% of five-word runs match the passage.`)]]
      if (copied > 0.15) tip(1, 'Use your own words', 'Several phrases are lifted from the passage. Read a section, look away, then write its point from memory.')
      if (personal) tip(2, 'Stay neutral', 'Report the writer\'s ideas in the third person and leave out your own view.')
    }

    // A fragment cannot earn full marks for quality, however clean it is.
    const scale = modeId === 'css-precis' ? clamp(n / 40) : clamp(n / (mode.min * 0.6))
    const breakdown = Object.entries(mode.rubric).map(([key, points]) => {
      const [part, notes] = rows[key]
      return {key, name: RUBRIC[key], max: points, score: Math.round(clamp(part) * (key === 'length' ? 1 : scale) * points * 2) / 2, notes}
    })
    const score = breakdown.reduce((a, b) => a + b.score, 0)
    tips.sort((a, b) => a.priority - b.priority)

    // Line by line: every sentence or heading that has something to fix.
    const segments = [...sentences.map(s => ({...s, label: `Paragraph ${s.para + 1}`})), ...units.filter(u => u.kind !== 'para').map(u => ({...u, label: u.kind === 'list' ? 'Outline or list' : 'Heading'}))].sort((a, b) => a.start - b.start)
    segments.forEach(s => { s.issues = [] })
    for (const x of issues) {
      let home = segments[0]
      for (const s of segments) { if (s.start > x.index) break; home = s }
      if (home) home.issues.push(x)
    }
    return {
      mode: modeId, modeName: mode.name, total: mode.total, pass: mode.pass, score, breakdown, tips, issues, scale, topic: topic.trim(),
      lines: segments.filter(s => s.issues.length),
      stats: {words: n, sentences: sentences.length, paragraphs: paras.length, average: mean(sentences.map(s => s.words)), passive: passiveRatio, diversity: rich, links: linkTotal},
      ai: authenticity(text, sentences, paras, prose)
    }
  }
  return {MODES, analyse, words: wordsOf}
})()

// ---- Page ----
{
  const {el, load, save, num, date, profile} = Prep
  const $ = id => document.getElementById(id)
  const KEY = 'prep-subjective'
  // Pinned so a new release cannot change the page. Loaded only when a student asks for a photo to be read.
  const OCR_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'
  const box = $('answer'), modeBox = $('exam-mode'), topic = $('topic'), passage = $('passage')
  let result = null, files = []
  // The menu scrolls sideways on small phones and this page is its last link.
  const menu = document.querySelector('header nav')
  menu.scrollLeft = menu.scrollWidth

  // Inputs
  function show(next) {
    for (const kind of ['photo', 'typed']) $('tab-' + kind).setAttribute('aria-pressed', String(kind === next))
    $('photo-panel').hidden = next !== 'photo'
    $('answer-label').textContent = next === 'photo' ? 'Text read from your photo. Correct it before grading' : 'Your answer'
  }
  $('tab-photo').onclick = () => show('photo')
  $('tab-typed').onclick = () => show('typed')
  function count() {
    const mode = Examiner.MODES[modeBox.value], n = Examiner.words(box.value).length
    const source = modeBox.value === 'css-precis' ? Examiner.words(passage.value).length : 0
    const target = source >= 60 ? 'about ' + Math.round(source / 3) : mode.min.toLocaleString('en-US') + ' to ' + mode.max.toLocaleString('en-US')
    $('word-count').textContent = `${n.toLocaleString('en-US')} ${n === 1 ? 'word' : 'words'}. Target ${target}`
    $('passage-row').hidden = modeBox.value !== 'css-precis'
    $('topic-row').hidden = modeBox.value === 'css-precis'
  }
  let timer
  function changed() {
    count()
    clearTimeout(timer)
    timer = setTimeout(() => save(KEY, {mode: modeBox.value, topic: topic.value, passage: passage.value, answer: box.value}), 400)
  }
  for (const node of [box, modeBox, topic, passage]) node.addEventListener('input', changed)
  const draft = load(KEY, null)
  if (draft) {
    if (Examiner.MODES[draft.mode]) modeBox.value = draft.mode
    topic.value = draft.topic || ''; passage.value = draft.passage || ''; box.value = draft.answer || ''
  }
  show('typed')
  count()
  $('clear-answer').onclick = () => {
    if (box.value && !confirm('Clear your answer? This cannot be undone.')) return
    box.value = ''; changed(); box.focus()
  }

  // Photos
  const previews = $('previews'), ocrError = $('ocr-error'), ocrNote = $('ocr-note')
  function choose(list) {
    files = [...list].filter(f => !f.type || f.type.startsWith('image/'))
    previews.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src))
    previews.replaceChildren(...files.map((f, i) => el('img', {src: URL.createObjectURL(f), alt: 'Your page ' + (i + 1)})))
    previews.hidden = !files.length
    ocrError.textContent = list.length && !files.length ? 'Choose an image file such as JPG or PNG.' : ''
    ocrNote.textContent = files.length ? files.length + (files.length === 1 ? ' page' : ' pages') + ' ready to read.' : ''
    $('read').disabled = !files.length
  }
  for (const id of ['camera', 'upload']) $(id).onchange = e => { if (e.target.files.length) choose(e.target.files); e.target.value = '' }

  let library
  function loadOcr() {
    library ||= new Promise((ok, fail) => {
      const script = el('script', {src: OCR_URL})
      script.onload = () => window.Tesseract ? ok(window.Tesseract) : fail(Error('library'))
      script.onerror = () => { script.remove(); fail(Error('library')) }
      document.head.append(script)
    }).catch(e => { library = null; throw e })
    return library
  }
  // Greyscale and stretch contrast: faint ink on a phone photo reads better.
  async function prepare(file) {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(Error('image')); img.src = url })
      const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight))
      const c = el('canvas', {width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k)}), x = c.getContext('2d')
      x.drawImage(img, 0, 0, c.width, c.height)
      const data = x.getImageData(0, 0, c.width, c.height), p = data.data, bins = new Array(256).fill(0)
      for (let i = 0; i < p.length; i += 4) { p[i] = Math.round(0.3 * p[i] + 0.59 * p[i + 1] + 0.11 * p[i + 2]); bins[p[i]]++ }
      const cut = share => { let seen = 0; for (let v = 0; v < 256; v++) { seen += bins[v]; if (seen >= share * p.length / 4) return v } return 255 }
      const lo = cut(0.01), hi = Math.max(lo + 1, cut(0.9))
      for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = Math.max(0, Math.min(255, (p[i] - lo) * 255 / (hi - lo)))
      x.putImageData(data, 0, 0)
      return c
    } finally { URL.revokeObjectURL(url) }
  }
  // OCR ends every written line with a break. Join lines, keep blank lines as paragraphs.
  const tidy = t => t.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/([a-z])-\n(?=[a-z])/g, '$1').replace(/([^\n])\n(?=[^\n])/g, '$1 ').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim()
  const bar = $('ocr-bar')
  function progress(part, text) {
    const pct = Math.round(part * 100)
    bar.setAttribute('aria-valuenow', pct)
    bar.firstElementChild.style.width = pct + '%'
    $('ocr-status').textContent = text + ' ' + pct + '%'
  }
  let stop = null
  $('ocr-cancel').onclick = () => stop && stop()
  $('read').onclick = async () => {
    const pages = files, texts = [], scores = []
    let worker, cancelled = false, page = 0
    const halt = new Promise((_, fail) => { stop = () => { cancelled = true; fail(Error('cancelled')) } })
    halt.catch(() => {})
    const wait = job => Promise.race([job, halt])
    ocrError.textContent = ''; ocrNote.textContent = ''
    $('ocr-progress').hidden = false
    for (const id of ['read', 'camera', 'upload']) $(id).disabled = true
    progress(0, 'Loading the reader')
    try {
      const Tesseract = await wait(loadOcr())
      const starting = Tesseract.createWorker('eng', 1, {logger: m => {
        if (cancelled) return
        if (m.status === 'recognizing text') progress((page + m.progress) / pages.length, `Reading page ${page + 1} of ${pages.length}.`)
        else progress(m.progress || 0, 'Preparing the reader.')
      }})
      starting.then(w => { if (cancelled) w.terminate() }, () => {})
      worker = await wait(starting)
      for (page = 0; page < pages.length; page++) {
        const {data} = await wait(prepare(pages[page]).then(image => worker.recognize(image)))
        if (data.text.trim()) { texts.push(tidy(data.text)); scores.push(data.confidence) }
      }
      if (!texts.length) ocrError.textContent = 'No text was found. Retake the photo in bright, even light with the page filling the frame.'
      else {
        const text = texts.join('\n\n')
        box.value = box.value.trim() && !confirm('Replace the text already in the answer box? Choose Cancel to add the new text below it.') ? box.value.trim() + '\n\n' + text : text
        changed()
        const sure = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        ocrNote.textContent = `The reader is ${sure}% confident. ` + (sure < 70 ? 'Expect many mistakes. Correct the text against your photo, or type the answer instead.' : 'Check every line against your photo before grading.')
        box.focus()
      }
    } catch (e) {
      ocrError.textContent = cancelled ? 'Reading stopped.' : e?.message === 'image' ? 'This image could not be opened. Save it as JPG or PNG and try again.'
        : e?.message === 'library' ? 'The reader could not be downloaded. Check your internet connection and try again, or type your answer.' : 'The page could not be read. Try again, or type your answer.'
    } finally {
      stop = null
      worker?.terminate()
      $('ocr-progress').hidden = true
      $('camera').disabled = $('upload').disabled = false
      $('read').disabled = !files.length
    }
  }

  // Report
  const pct = n => Math.round(n * 100) + '%'
  const meter = (value, max) => { const i = el('i'); i.style.width = 100 * value / max + '%'; return el('div', {class: 'bar'}, i) }
  function marked(line) {
    const p = el('p', {class: 'sc-sentence', dir: 'auto'})
    let at = 0
    for (const x of line.issues) {
      const from = x.index - line.start
      if (!x.length || from < at || from >= line.text.length) continue
      p.append(line.text.slice(at, from), el('mark', {text: line.text.slice(from, from + x.length)}))
      at = from + x.length
    }
    p.append(line.text.slice(at))
    return p
  }
  function report(r) {
    const me = profile(), pass = r.score >= r.pass
    const row = (k, v) => el('div', {}, el('dt', {text: k}), el('dd', {text: v, dir: 'auto'}))
    const part = (title, ...nodes) => el('section', {class: 'sc-part'}, el('h3', {text: title}), ...nodes)
    const ai = r.ai, phrases = Object.entries(ai.phrases)
    return el('article', {class: 'result-card sc-report'},
      el('header', {}, el('b', {text: 'Adil Tajdar'}), el('span', {text: 'Graded report'})),
      el('dl', {class: 'who'}, row('Student name', me?.name || 'Guest'), row('Paper', r.modeName), row('Date', date(r.date)), r.topic && row('Question', r.topic)),
      el('div', {class: 'verdict ' + (pass ? 'pass' : 'fail')},
        el('p', {class: 'marks'}, el('b', {text: num(r.score)}), ' / ' + r.total),
        el('p', {class: 'status'}, el('b', {text: pass ? 'Above 40%' : 'Below 40%'}), el('span', {text: 'Estimated score'}))),
      el('dl', {class: 'counts'}, row('Words', r.stats.words.toLocaleString('en-US')), row('Sentences', r.stats.sentences), row('Words per sentence', r.stats.average.toFixed(1)), row('Passive', pct(r.stats.passive)), row('Points flagged', r.issues.length)),
      el('p', {class: 'sc-pad hint', text: 'Automatic estimate from fixed rules. It cannot judge how true or original your arguments are, and a real examiner may mark lower.'}),
      part('Marks breakdown',
        r.scale < 1 && el('p', {class: 'notice', text: `This is a short attempt, so marks for quality were scaled to ${pct(r.scale)}.`}),
        ...r.breakdown.map(b => el('div', {class: 'sc-row'}, el('div', {class: 'row'}, el('b', {text: b.name}), el('b', {text: num(b.score) + ' / ' + b.max})), meter(b.score, b.max),
          el('ul', {class: 'sc-notes'}, ...b.notes.map(n => el('li', {class: n.good ? 'sc-good' : 'sc-bad', text: n.text})))))),
      part('What to do next', r.tips.length ? el('ol', {class: 'sc-tips'}, ...r.tips.map(t => el('li', {}, el('b', {text: t.title + '. '}), t.detail))) : el('p', {text: 'No major changes suggested. Ask a teacher to check your argument.'})),
      part('Line by line', r.lines.length ? el('p', {class: 'hint', text: 'Suggestions come from patterns and can be wrong. Read each one before you accept it.'}) : el('p', {text: 'No common errors matched.'}),
        ...r.lines.map(line => el('div', {class: 'sc-line'}, el('span', {class: 'hint', text: line.label}), marked(line),
          el('ul', {}, ...line.issues.map(x => el('li', {}, el('b', {text: x.category + ': '}), x.message + ' ', x.length ? el('span', {class: 'sc-fix'}, el('del', {text: x.found}), ' → ', el('ins', {text: x.fix})) : el('span', {class: 'sc-fix', text: x.fix}))))))),
      part('AI-writing indicator',
        ai.enough ? el('p', {class: 'sc-ai'}, el('b', {text: ai.score + '%'}), ' ' + ai.level + ' similarity to common AI writing patterns') : el('p', {text: 'Not enough text for a fair reading. At least 100 words and 6 sentences are needed.'}),
        el('p', {class: 'hint', text: 'This is an indicator, not proof. The percentage shows how many patterns matched, not the true probability that AI wrote it. Careful human writing can score high and edited AI text can score low. It does not change your marks.'}),
        ...ai.signals.map(s => el('div', {class: 'sc-row'}, el('div', {class: 'row'}, el('span', {text: s.name}), el('span', {text: s.points + ' / ' + s.max})), meter(s.points, s.max), el('p', {class: 'hint', text: s.note + '.'}))),
        phrases.length ? el('p', {}, el('b', {text: 'Exact phrases flagged: '}), phrases.map(([t, c]) => '“' + t + '”' + (c > 1 ? ' ×' + c : '')).join(', ')) : el('p', {text: 'No stock AI phrases found.'})),
      el('p', {class: 'fine', text: 'Practice report from adiltajdar4.github.io/pak-india-mcq-prep. Not issued by FPSC, PPSC or any exam authority.'}))
  }
  // A single file that opens anywhere, with no links to site assets.
  const FILE_CSS = 'body{font:16px/1.55 system-ui,sans-serif;color:#16232a;max-width:820px;margin:24px auto;padding:0 16px}header{display:flex;justify-content:space-between;background:#047857;color:#fff;padding:14px 20px;border-bottom:3px solid #fbbf24}dl{display:flex;flex-wrap:wrap;gap:10px 32px}dt,.hint,.fine{color:#51636b;font-size:14px}dd{margin:0;font-weight:700}.verdict{display:flex;justify-content:space-between;border:2px solid #047857;border-radius:10px;padding:10px 18px}.verdict.fail{border-color:#b4322f}.verdict p{margin:0}.marks b{font-size:40px}.status{display:grid;text-align:right}h3{color:#047857;border-bottom:2px solid #fbbf24;padding-bottom:4px;margin-top:28px}.row{display:flex;justify-content:space-between}.bar{height:8px;background:#dce7e3;border-radius:4px;overflow:hidden}.bar i{display:block;height:100%;background:#047857}.sc-row{margin:14px 0}.sc-line{border-top:1px solid #dce7e3;padding:10px 0}.sc-line p{margin:4px 0}mark{background:#fcd675}del{color:#b4322f}ins{color:#047857;text-decoration:none;font-weight:700}ul{margin:4px 0}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}'
  function download(r) {
    const page = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Graded report</title><style>' + FILE_CSS + '</style></head><body>' + report(r).outerHTML + '</body></html>'
    const url = URL.createObjectURL(new Blob([page], {type: 'text/html'}))
    el('a', {href: url, download: `graded-report-${r.mode}-${new Date(r.date).toISOString().slice(0, 10)}.html`}).click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  $('grade-answer').onclick = () => {
    const problem = $('grade-error'), n = Examiner.words(box.value).length
    problem.textContent = ''
    if (n < 30) {
      problem.textContent = !box.value.trim() ? 'Write or paste your answer first.' : n ? 'Write at least 30 words. There is too little here to grade.' : 'This checker reads English only.'
      box.focus()
      return
    }
    result = {...Examiner.analyse(box.value, modeBox.value, {topic: modeBox.value === 'css-precis' ? '' : topic.value, passage: passage.value}), date: Date.now()}
    const heading = el('h2', {text: 'Your graded report', tabindex: '-1'})
    $('report').replaceChildren(heading,
      el('div', {class: 'actions'},
        el('button', {class: 'primary', type: 'button', id: 'print-report', text: 'Print or save as PDF', onclick: () => Prep.print(report(result))}),
        el('button', {type: 'button', id: 'download-report', text: 'Download report', onclick: () => download(result)}),
        el('button', {type: 'button', text: 'Edit my answer', onclick: () => { box.focus(); box.scrollIntoView({block: 'center'}) }})),
      report(result))
    $('report').hidden = false
    heading.focus({preventScroll: true})
    heading.scrollIntoView()
  }
}
