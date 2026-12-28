export const PAGE_MAX_CHARS = 60000;

export interface PageReadResult {
  title: string;
  url: string;
  text: string;
  chars: number;
  truncated: boolean;
  container: string;
}

export interface TextBlock {
  tag: string;
  text: string;
}

const NOISE_SELECTOR = [
  'script',
  'style',
  'noscript',
  'iframe',
  'svg',
  'canvas',
  'template',
  'form',
  'button',
  'select',
  'input',
  'textarea',
  'nav',
  'footer',
  'aside',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="complementary"]',
  '[aria-hidden="true"]',
  '.ad',
  '.ads',
  '.advertisement',
  '.advert',
  '.cookie',
  '.cookie-banner',
  '.popup',
  '.modal',
  '.share',
  '.sidebar',
  '.comments',
  '#comments',
  '.related',
  '.recommend',
  '.newsletter',
  '.promo',
  '.banner',
].join(',');

const BLOCK_SELECTOR = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'li',
  'pre',
  'blockquote',
  'td',
  'th',
  'dt',
  'dd',
  'figcaption',
].join(',');

const HEADINGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const BLOCK_TAGS = new Set(BLOCK_SELECTOR.split(', '));

/** Normalize whitespace without destroying paragraph breaks or code indentation. */
export function cleanPageText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Convert extracted block nodes into readable Markdown-ish plain text. */
export function blocksToText(blocks: TextBlock[]): string {
  const lines: string[] = [];
  let prev = '';
  for (const b of blocks) {
    let text = b.tag === 'PRE' ? b.text.replace(/\r\n?/g, '\n').trimEnd() : cleanPageText(b.text);
    if (!text) continue;
    if (HEADINGS.has(b.tag)) text = `${b.tag === 'H1' || b.tag === 'H2' ? '##' : '###'} ${text}`;
    else if (b.tag === 'LI') text = `- ${text}`;
    else if (b.tag === 'BLOCKQUOTE') text = `> ${text}`;
    if (text === prev) continue;
    lines.push(text);
    prev = text;
  }
  return lines.join('\n\n');
}

export function truncatePageText(
  text: string,
  maxChars = PAGE_MAX_CHARS,
): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  return { text: `${text.slice(0, maxChars)}\n\n…（正文过长，已截断）…`, truncated: true };
}

/** Extract readable main text from the current page without mutating its DOM. */
export function extractPageContent(doc: Document, loc: Location, maxChars = PAGE_MAX_CHARS): PageReadResult {
  const h1 = doc.querySelector('h1')?.textContent?.trim() ?? '';
  const title = h1.length >= 4 && h1.length <= 100 ? h1 : doc.title.trim() || loc.hostname;
  const article = doc.querySelector('article');
  const main = doc.querySelector('main') ?? doc.querySelector('[role="main"]');
  const container = article && (article.textContent?.length ?? 0) > 80 ? article : (main ?? doc.body);

  const clone = container.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(NOISE_SELECTOR).forEach((el) => el.remove());
  // Drop nested block elements already covered by an ancestor block (e.g. <li><p>).
  const blocks: TextBlock[] = [];
  clone.querySelectorAll(BLOCK_SELECTOR).forEach((el) => {
    let parent = el.parentElement;
    while (parent && parent !== clone) {
      if (BLOCK_TAGS.has(parent.tagName.toLowerCase())) return;
      parent = parent.parentElement;
    }
    const text = el.textContent ?? '';
    if (text.trim()) blocks.push({ tag: el.tagName, text });
  });

  let body = blocksToText(blocks);
  // Fallback for SPA / div-soup pages that rarely use semantic block tags.
  if ((blocks.length === 0 || body.length < 80) && (clone.textContent?.length ?? 0) > body.length) {
    body = cleanPageText(clone.textContent ?? '');
  }
  const { text, truncated } = truncatePageText(body, maxChars);
  return {
    title,
    url: loc.href,
    text,
    chars: text.length,
    truncated,
    container: container.tagName.toLowerCase(),
  };
}
