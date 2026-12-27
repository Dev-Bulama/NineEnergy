export const EMPLOYMENT_TYPES = [
  ['full_time', 'Full-time'],
  ['part_time', 'Part-time'],
  ['contract', 'Contract'],
  ['internship', 'Internship'],
];
export const LEVELS = [
  ['entry', 'Entry level'],
  ['mid', 'Mid level'],
  ['senior', 'Senior'],
  ['lead', 'Lead'],
];
export const levelLabel = (l) => LEVELS.find(([k]) => k === l)?.[1] || l;
export const employmentLabel = (t) => EMPLOYMENT_TYPES.find(([k]) => k === t)?.[1] || t;

/** "2027-01-31" → "31 January 2027" (dates without a time zone shift). */
export const formatDay = (iso) =>
  iso
    ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '';

/** mailto: link with the role in the subject, so applications arrive labelled. */
export const applyHref = (job) =>
  job.applyUrl ||
  `mailto:${job.applyEmail}?subject=${encodeURIComponent(`Application: ${job.title}`)}`;

/**
 * Plain-text description → blocks. Blank lines split paragraphs; consecutive lines starting
 * "- " or "* " form a bulleted list. Rendered as text, never HTML.
 */
export function descriptionBlocks(text = '') {
  const blocks = [];
  for (const chunk of String(text)
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)) {
    const lines = chunk
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    let para = [];
    let list = null;
    const flushPara = () => {
      if (para.length) blocks.push({ type: 'p', text: para.join(' ') });
      para = [];
    };
    for (const line of lines) {
      const m = /^[-*•]\s+(.*)$/.exec(line);
      if (m) {
        flushPara();
        if (!list) blocks.push((list = { type: 'ul', items: [] }));
        list.items.push(m[1]);
      } else {
        list = null;
        para.push(line);
      }
    }
    flushPara();
  }
  return blocks;
}
