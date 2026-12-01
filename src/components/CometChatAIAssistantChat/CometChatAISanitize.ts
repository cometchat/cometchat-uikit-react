/**
 * Shared AI-specific HTML sanitization utilities.
 *
 * Used by CometChatStreamMessageBubble and CometChatAIAssistantBubble
 * to sanitize markdown-rendered HTML with a permissive tag/attribute allowlist
 * suitable for AI-generated content.
 */

import DOMPurify from 'dompurify';
import { firstStrongDirection } from '../../utils/layoutDirection';

/** Tags allowed in AI-generated HTML content. */
export const AI_ALLOWED_TAGS = [
  'span',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'del',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
  'a',
  'br',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'img',
  'hr',
];

/** Attributes allowed in AI-generated HTML content. */
export const AI_ALLOWED_ATTR = [
  'class',
  'href',
  'target',
  'rel',
  'src',
  'alt',
  'width',
  'height',
  'style',
  'data-uid',
  'data-mention-type',
];

/**
 * Sanitize HTML produced by AI markdown rendering.
 * Uses DOMPurify with an AI-specific allowlist of tags and attributes.
 *
 * Each list also gets the direction of its first letter (`dir`), as a list in a text bubble or the
 * composer does: an English list in an Arabic UI reads "1. Wash the fruits" with its markers on
 * the left, not ".1" on the right (RTL). Paragraphs and headings take their own direction from the
 * stylesheet (`unicode-bidi: plaintext`), but a list item can't: its marker follows the list's
 * direction. A list with no letter (only numbers) gets no `dir` and follows the layout.
 */
export function sanitizeAIHtml(html: string): string {
  if (!html) return '';
  const config = { ALLOWED_TAGS: AI_ALLOWED_TAGS, ALLOWED_ATTR: AI_ALLOWED_ATTR };
  if (!DOMPurify.isSupported || !/<(?:ul|ol)\b/i.test(html)) {
    return DOMPurify.sanitize(html, config);
  }
  // The sanitized nodes, so the attribute is set on what was kept and serialized once.
  const fragment = DOMPurify.sanitize(html, { ...config, RETURN_DOM_FRAGMENT: true });
  for (const list of Array.from(fragment.querySelectorAll('ul, ol'))) {
    const direction = firstStrongDirection(list.innerHTML);
    if (direction) list.setAttribute('dir', direction);
  }
  const container = fragment.ownerDocument.createElement('div');
  container.appendChild(fragment);
  return container.innerHTML;
}
