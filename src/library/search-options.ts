// Shared by the index builder (scripts/build-index.mjs) and the app.
// If you change anything here, rebuild the library:  npm run library

const STOP = `a about above after again against all also am an and any are as at be because been before being
below between both but by can could did do does doing down during each either else ever every few for from
further had has have having he her here hers herself him himself his how however i if in into is it its itself
just let may me might more most much must my myself neither no nor not now of off on once only or other ought
our ours ourselves out over own same say said says shall she should so some such than that the their theirs them
themselves then there these they this those through thus to too under until up upon us very was we were what
when where which while who whom whose why will with would yet you your yours yourself yourselves
thee thou thy thine ye hath hast doth dost unto shalt wilt art saith thereof therefore whereby wherefore
one two also obj reply objection article question whether seems further
please rewrite write written email emails letter message text sound formal informal casual concise persuasive
give make explain explained simple simply words word tell help homily homilies summarize summary summarise
describe short long want need know think like really thanks thank hello okay draft minutes min today tomorrow
yesterday boss grammar tone fix`;

export const STOPWORDS = new Set(STOP.split(/\s+/).filter(Boolean));

export function processTerm(term: string): string | null {
  const t = term.toLowerCase().replace(/[’']/g, '');
  if (t.length < 3 || STOPWORDS.has(t) || /^\d+$/.test(t)) return null;
  return t;
}

export const INDEX_OPTIONS = {
  fields: ['text', 'section', 'work', 'author'],
  // g = 1 marks books of other religions (so Christian sources come first unless the question is about them).
  storeFields: ['g'] as string[],
  processTerm,
};

/** Short code stored in the index for a passage (other religions, the encyclopedia, the Catena), or undefined. */
export function sourceCode(tradition: string, work: string): string | undefined {
  if (RELIGION_CODE[tradition]) return RELIGION_CODE[tradition];
  if (tradition === 'Catholic Encyclopedia (1913)') return 'e';
  if (work.startsWith('Catena Aurea')) return 'k';
  return undefined;
}

/** Books of other religions get a short code (stored in the index) so they can be ranked by the question. */
export const RELIGION_CODE: Record<string, string> = { Hinduism: 'h', Buddhism: 'b', Taoism: 't', Confucianism: 'c', Islam: 'i', 'Indian philosophy': 'h' };

const NAMED: [string, RegExp][] = [
  ['i', /\b(islam\w*|muslim\w*|qur'?an\w*|koran\w*|allah|muhammad|mohammed|sura\w*)\b/i],
  ['h', /\b(hindu\w*|vedanta|vedas?|vedic|gita|upanishad\w*|brahman|atman|krishna|arjuna|moksha|indian philosophy|samkhya|sankhya|nyaya|vaisesika|mimamsa|patanjali|yoga sutras?|jain\w*|upanisad\w*|carvaka|charvaka)\b/i],
  ['b', /\b(buddh\w*|dhamma\w*|nirvana)\b/i],
  ['t', /\b(tao\w*|daois\w*|laozi|lao[- ]?tzu)\b/i],
  ['c', /\b(confuci\w*|analects)\b/i],
];
const ANY_RELIGION = /\b(religions|interreligious|inter-religious|interfaith|comparative religion|world religions|non-christian|other faiths?|karma|dharma|yoga)\b/i;

/**
 * Search options for one question. "Mainly Christianity": other religions' books are ranked much lower,
 * unless the question names that religion (then its books come first) or asks about religions in general.
 */
export function searchOptionsFor(query: string) {
  const named = new Set(NAMED.filter(([, re]) => re.test(query)).map(([c]) => c));
  const general = ANY_RELIGION.test(query);
  return {
    ...SEARCH_OPTIONS,
    boostDocument: (_id: unknown, _term: string, stored?: Record<string, unknown>) => {
      const g = stored?.g as string | undefined;
      if (!g) return 1;
      if (g === 'e') return 0.6; // 1913 encyclopedia: background reading, after the primary sources
      if (g === 'k') return 0.85; // Catena Aurea: after the Bible text it comments on
      if (named.has(g)) return 3;
      return general ? 1 : 0.25;
    },
  };
}


export const SEARCH_OPTIONS = {
  boost: { section: 2, work: 1.5, author: 1.5 },
  prefix: (term: string) => term.length > 5,
  fuzzy: (term: string) => (term.length > 6 ? 0.15 : false),
  combineWith: 'OR' as const,
};

// Well-known topics that plain keyword search finds poorly: add the words the classic texts actually use.
const EXPANSIONS: [RegExp, string][] = [
  [/\bfive ways\b|quinque vi|proofs? (of|for) god|god'?s existence|existence of god|does god exist/i,
    'existence God proved five ways motion efficient cause possibility necessity gradation governance'],
  [/\b(divine )?simplicity\b|is god simple/i, 'simplicity God altogether composition'],
  [/\banalog(y|ical)\b/i, 'analogically univocally equivocally names God'],
  [/\bcreat(ion|ed) (out of|from) nothing|ex nihilo/i, 'creation nothing create produced'],
  [/\bimage of god\b|imago dei/i, 'image God man likeness'],
  [/\bbeatitudes?\b|sermon on the mount|poor in spirit|blessed are the (meek|merciful|peacemakers|pure|clean)/i, 'blessed poor spirit meek mourn hunger thirst justice merciful clean heart peacemakers'],
  [/\bour father\b|lord'?s prayer/i, 'father heaven hallowed name kingdom come daily bread trespasses'],
  [/\beucharist|real presence|body and blood/i, 'eucharist body blood bread cup flesh'],
  [/\bpeter\b.*\brock|primacy of peter|keys of the kingdom/i, 'peter rock church keys kingdom heaven'],
];

/** Add classic-text words for famous topics (e.g. "five ways") before searching. */
export function expandQuery(query: string): string {
  const extra = EXPANSIONS.filter(([re]) => re.test(query)).map(([, words]) => words);
  return extra.length ? `${query} ${extra.join(' ')}` : query;
}
