// The instructions sent to the AI for each tool (templates from the project's skill file).

/** Big online models get the full text; small offline models get a short piece. */
export const FULL_MAX = 40_000;
export const COMPACT_MAX = 5_000;

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) + '\n[…the rest is left out…]' : text);

export const MINUTES = [5, 8, 10] as const;
const WORDS: Record<number, number> = { 5: 650, 8: 1000, 10: 1300 };

export const AUDIENCES = [
  'Parish Sunday Mass',
  'Weekday Mass',
  'Young people',
  'Children',
  'Seminary community',
  'Funeral',
  'Wedding',
];

export function homilyPrompt(o: { reading: string; minutes: number; audience: string; notes: string; haveText: boolean }) {
  const words = WORDS[o.minutes] ?? 1000;
  return (
    `Write a Catholic homily.\n` +
    `Reading: ${o.reading}\nLength: about ${words} words (${o.minutes} minutes spoken)\nAudience: ${o.audience}\n` +
    (o.notes ? `Extra notes from the preacher: ${o.notes}\n` : '') +
    `\nFollow this structure, with a short bold label for each part:\n` +
    `1. **Opening** — a hook of 1 to 2 sentences (a question or a short story).\n` +
    `2. **The reading in context** — who, where, why, and a brief explanation of the text.\n` +
    `3. **Light from the tradition** — one comment from a Church Father or saint. Quote only from the passages provided below (cite them as [L1], [L2]…); if none fits, mention a saint's teaching in your own words without quotation marks.\n` +
    `4. **The message** — one clear sentence.\n` +
    `5. **For daily life** — two concrete examples suited to the audience.\n` +
    `6. **Closing** — a challenge or a short prayer.\n` +
    `Write it to be spoken aloud: warm, simple sentences.` +
    (o.haveText ? ' The text of the reading (Douay-Rheims) is provided below.' : '') +
    `\nEnd with this line in italics: "Draft for you to pray over and make your own."`
  );
}

export function summaryPrompt(title: string, text: string, max: number) {
  return (
    `Summarize the text below${title ? ` ("${title}")` : ''} using this structure:\n` +
    `**Thesis** — one sentence.\n**Key points** — 5 bullet points.\n**Key terms** — each with a short definition.\n` +
    `**Questions for reflection** — 3 questions.\n**Sections used** — the parts of the text you drew on, using only markers that appear in it ` +
    `(like [Page 4] or headings). Never invent page numbers.\n\n"""\n${cut(text, max)}\n"""`
  );
}

export const STYLES = ['Formal', 'Casual', 'Concise', 'Persuasive', 'Fix grammar'] as const;

export function tonePrompt(style: string, text: string, max: number) {
  const task =
    style === 'Fix grammar'
      ? 'Correct the grammar, spelling and punctuation of the text below. Change as little as possible.'
      : `Rewrite the text below in a ${style.toLowerCase()} tone. Keep the writer's meaning and voice.`;
  return (
    `${task}\nReply with the new text first. Then **What changed** with 2 to 4 short bullet points. ` +
    `Then one line offering a shorter or longer version.\n\n"""\n${cut(text, max)}\n"""`
  );
}
