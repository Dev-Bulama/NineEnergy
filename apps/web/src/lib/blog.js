/**
 * Blog post text → blocks, rendered as React elements (never as HTML).
 *   ## Heading · ### Smaller heading · "- " bullets · "1. " numbered items · "> " a note
 *   ![alt](/media/…) a picture on its own line · [words](link) and **bold** inside text.
 * Blank lines separate paragraphs.
 */
export function postBlocks(text = '') {
  const blocks = [];
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  let para = [];
  let list = null;
  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', text: para.join(' ') });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push(list);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushPara();
      flushList();
      continue;
    }
    let m;
    if ((m = /^(#{2,3})\s+(.+)$/.exec(line))) {
      flushPara();
      flushList();
      blocks.push({ type: m[1].length === 2 ? 'h2' : 'h3', text: m[2] });
    } else if ((m = /^!\[([^\]]*)\]\((\/media\/[^\s)]+)\)$/.exec(line))) {
      flushPara();
      flushList();
      blocks.push({ type: 'img', alt: m[1], src: m[2] });
    } else if ((m = /^[-*]\s+(.+)$/.exec(line))) {
      flushPara();
      if (list?.type !== 'ul') flushList();
      list ??= { type: 'ul', items: [] };
      list.items.push(m[1]);
    } else if ((m = /^\d+[.)]\s+(.+)$/.exec(line))) {
      flushPara();
      if (list?.type !== 'ol') flushList();
      list ??= { type: 'ol', items: [] };
      list.items.push(m[1]);
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      flushPara();
      flushList();
      const last = blocks[blocks.length - 1];
      if (last?.type === 'note') last.text += ` ${m[1]}`;
      else blocks.push({ type: 'note', text: m[1] });
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return blocks;
}

/** Inline text → [{ text } | { bold } | { link, href }]. Links: https://, mailto:, tel: or a site path. */
export function inlineParts(text = '') {
  const parts = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(((?:https?:\/\/|mailto:|tel:|\/)[^\s)]*)\)/g;
  let at = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    if (m[1]) parts.push({ bold: m[1] });
    else parts.push({ link: m[2], href: m[3] });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/** "2027-01-31T09:00:00Z" → "31 January 2027" in Lagos time. */
export const postDate = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString('en-NG', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Africa/Lagos',
      })
    : '';

/** About how long a post takes to read (200 words a minute). */
export const readingMinutes = (body = '') =>
  Math.max(1, Math.round(String(body).split(/\s+/).filter(Boolean).length / 200));
