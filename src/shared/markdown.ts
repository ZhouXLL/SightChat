import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { parseTimestamp } from './time';

/**
 * Model output is untrusted input. Everything rendered as HTML goes through
 * DOMPurify with a strict allowlist: no scripts, no inline handlers, no
 * `javascript:` / `data:` URLs.
 */
const ALLOWED_TAGS = [
  'p',
  'br',
  'hr',
  'strong',
  'em',
  'del',
  'ins',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'img',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'span',
  'div',
  'sup',
  'sub',
];

const ALLOWED_ATTR = [
  'href',
  'title',
  'src',
  'alt',
  'width',
  'height',
  'align',
  'start',
  'class',
  'target',
  'rel',
];

const FORBID_TAGS = [
  'style',
  'script',
  'iframe',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'object',
  'embed',
  'svg',
  'math',
];

export function renderMarkdown(source: string): string {
  const raw = marked.parse(source ?? '', { async: false, gfm: true, breaks: true });
  const html = typeof raw === 'string' ? raw : '';
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    FORBID_TAGS,
    FORBID_ATTR: ['style'],
    ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#)/i,
    RETURN_TRUSTED_TYPE: false,
  });
  const tpl = document.createElement('template');
  tpl.innerHTML = clean;
  tpl.content.querySelectorAll('a').forEach((a) => {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });
  return tpl.innerHTML;
}

/**
 * Turn `[MM:SS]` / `[HH:MM:SS]` mentions produced by video summarization into
 * clickable seek buttons. Only text nodes between tags are touched so HTML
 * attributes and code fences with markup stay intact.
 */
export function decorateTimestamps(html: string, videoIndex: number): string {
  if (!html.includes('[')) return html;
  const idx = Number.isFinite(videoIndex) ? Math.max(0, Math.floor(videoIndex)) : 0;
  let codeDepth = 0;
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (/^<(?:code|pre)\b/i.test(part)) codeDepth++;
        else if (/^<\/(?:code|pre)>/i.test(part)) codeDepth = Math.max(0, codeDepth - 1);
        return part;
      }
      if (codeDepth > 0) return part;
      return part.replace(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g, (full, ts: string) => {
        const sec = parseTimestamp(ts);
        if (sec === null) return full;
        return `<button type="button" class="sc-ts" data-act="seek" data-vindex="${idx}" data-time="${sec}" title="跳转到视频 ${escapeHtml(ts)}">${full}</button>`;
      });
    })
    .join('');
}

/** Plain-text fallback used when a streaming chunk is not yet valid Markdown. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
