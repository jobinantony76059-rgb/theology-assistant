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
  storeFields: [] as string[],
  processTerm,
};

export const SEARCH_OPTIONS = {
  boost: { section: 2, work: 1.5, author: 1.5 },
  prefix: (term: string) => term.length > 5,
  fuzzy: (term: string) => (term.length > 6 ? 0.15 : false),
  combineWith: 'OR' as const,
};
