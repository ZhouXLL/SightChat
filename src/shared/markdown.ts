import DOMPurify from 'dompurify';
import { marked } from 'marked';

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

/** Plain-text fallback used when a streaming chunk is not yet valid Markdown. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
