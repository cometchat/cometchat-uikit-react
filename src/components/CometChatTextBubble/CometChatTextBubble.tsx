import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import type {
  CometChatTextBubbleProps,
  CometChatLinkPreviewData,
} from './CometChatTextBubble.types';
import type { CometChatTextFormatter } from '../../formatters/CometChatTextFormatter';
import { CometChatMentionsFormatter } from '../../formatters/CometChatMentionsFormatter';
import { sanitizeHtml, escapeUserHtml, stripInvalidMentionFormats } from '../../utils/sanitizeHtml';
import { convertHtmlToMarkdown } from '../../utils/HtmlToMarkdown';
import { selectDestinationPreviews } from '../../utils/linkPreviewTargets';
import { useLocale } from '../../context/locale/LocaleContext';
import { useLoggedInUser } from '../../hooks/useLoggedInUser';
import { usePublishEvent } from '../../hooks/usePublishEvent';
import { useCometChatFrameContext } from '../../context/CometChatFrameContext';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import { isolateEmailsIn } from '../../utils/isolateEmails';
import './CometChatTextBubble.css';

// --- Utility functions ---

/** "@" or an HTML character reference that decodes to it (&#64;, &#x40;, &commat;). */
const MAY_CONTAIN_AT = /@|&#0*64(?![0-9])|&#x0*40(?![0-9a-f])|&commat;/i;

/**
 * Detect if text is a single emoji using Intl.Segmenter with regex fallback.
 */
function detectSingleEmoji(text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;

  // Basic regex check
  const basicRegex =
    /^(?:\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F|\u200D\p{Extended_Pictographic})*|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)$/u;
  if (basicRegex.test(trimmed)) return true;

  // Intl.Segmenter for complex ZWJ sequences
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const SegmenterCtor = (
        Intl as unknown as {
          Segmenter: new (
            locale: string,
            options: { granularity: string }
          ) => { segment: (input: string) => Iterable<{ segment: string }> };
        }
      ).Segmenter;
      const segmenter = new SegmenterCtor('en', { granularity: 'grapheme' });
      const segments = Array.from(segmenter.segment(trimmed));
      if (segments.length !== 1) return false;
      const segment = segments[0]?.segment ?? '';
      return (
        /^\p{Extended_Pictographic}/u.test(segment) ||
        /^\p{Regional_Indicator}{2}$/u.test(segment) ||
        /^[0-9#*]\uFE0F?\u20E3$/u.test(segment)
      );
    } catch {
      // fall through
    }
  }

  // Fallback for complex ZWJ
  const complexRegex =
    /^(?:(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\p{Emoji_Modifier}|\uFE0F)?(?:\u200D(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\p{Emoji_Modifier}|\uFE0F)?)*|[0-9#*]\uFE0F?\u20E3)$/u;
  return complexRegex.test(trimmed);
}

/**
 * Extract link preview data from message metadata.
 * Path: metadata["@injected"]["extensions"]["link-preview"]["links"]
 */
function extractLinkPreviews(message?: {
  getMetadata?: () => unknown;
}): CometChatLinkPreviewData[] {
  if (!message) return [];
  try {
    const metadata = message.getMetadata?.();
    if (!metadata || typeof metadata !== 'object') return [];
    const injected = (metadata as Record<string, unknown>)['@injected'];
    if (!injected || typeof injected !== 'object') return [];
    const extensions = (injected as Record<string, unknown>).extensions;
    if (!extensions || typeof extensions !== 'object') return [];
    const linkPreview = (extensions as Record<string, unknown>)['link-preview'];
    if (!linkPreview || typeof linkPreview !== 'object') return [];
    const links = (linkPreview as Record<string, unknown>).links;
    if (!Array.isArray(links)) return [];

    return links
      .filter(
        (link): link is Record<string, unknown> =>
          link != null &&
          typeof link === 'object' &&
          typeof (link as Record<string, unknown>).url === 'string'
      )
      .map(link => ({
        url: link.url as string,
        title: typeof link.title === 'string' ? link.title : undefined,
        description: typeof link.description === 'string' ? link.description : undefined,
        image: typeof link.image === 'string' ? link.image : undefined,
        favicon: typeof link.favicon === 'string' ? link.favicon : undefined,
      }));
  } catch {
    return [];
  }
}

/**
 * Extract translated text from message metadata.
 * Path: metadata["translated_message"]
 */
function extractTranslation(message?: { getMetadata?: () => unknown }): string {
  if (!message) return '';
  try {
    const metadata = message.getMetadata?.();
    if (!metadata || typeof metadata !== 'object') return '';
    const translated = (metadata as Record<string, unknown>).translated_message;
    return typeof translated === 'string' ? translated : '';
  } catch {
    return '';
  }
}

/** Extract domain from a URL. */
function getDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Apply the formatter pipeline to text.
 *
 * 1. convertFormattingHtmlToMarkdown — if text contains HTML formatting tags, convert to markdown
 * 2. escapeUserHtml — escape remaining dangerous HTML, preserving SDK mention patterns
 * 3. Run formatters in priority order (markdown → mentions → URLs)
 * 4. Strip invalid mention formats
 * 5. Sanitize final HTML output
 */
function applyFormatters(
  text: string,
  formatters: CometChatTextFormatter[],
  message?: { getMentionedUsers?: () => (CometChat.User | CometChat.GroupMember)[] }
): string {
  if (!text) return '';

  // Step 1: If text contains HTML formatting tags (from other platforms or rich text),
  // convert them to markdown so the markdown formatter can process them uniformly.
  let processedText = text;
  const formattingTagPattern =
    /<\/?(b|strong|i|em|u|s|strike|del|code|pre|blockquote|a|ol|ul|li|p|div)[\s>]/i;
  if (formattingTagPattern.test(text)) {
    processedText = convertFormattingHtmlToMarkdown(text);
  }

  // Step 2: Escape user HTML preserving SDK mention patterns
  let result = escapeUserHtml(processedText);

  // Step 3: Sort formatters by priority (lower = first) and run pipeline
  const sorted = [...formatters].sort((a, b) => a.priority - b.priority);

  for (const formatter of sorted) {
    try {
      if (!formatter.shouldFormat(result)) continue;

      // Special handling for mentions formatter with SDK format
      if (formatter instanceof CometChatMentionsFormatter && formatter.hasSdkMentions(result)) {
        const mentionedUsers = message?.getMentionedUsers?.() ?? [];
        const formatted = formatter.formatSdkMentions(result, mentionedUsers);
        if (typeof formatted === 'string') {
          result = formatted;
        }
      } else {
        const formatted = formatter.format(result);
        if (typeof formatted === 'string') {
          result = formatted;
        }
      }
    } catch (error) {
      console.warn('CometChatTextBubble: Error applying text formatter', error);
    }
  }

  // Step 4 & 5: Strip invalid mentions and sanitize
  result = stripInvalidMentionFormats(result);
  return sanitizeHtml(result);
}

/**
 * Convert known rich-text HTML formatting tags to markdown.
 * Handles messages that arrive with raw HTML (from other platforms or older clients)
 * so they can be processed by the markdown formatter on the bubble side.
 * Also handles HTML-entity-escaped tags (e.g., &lt;i&gt;text&lt;/i&gt;).
 */
function convertFormattingHtmlToMarkdown(text: string): string {
  if (!text || typeof text !== 'string') return text;
  if (typeof document === 'undefined') return text;

  // Protect code spans before conversion so their content stays literal and is never
  // DOM-parsed (which could mis-format it or execute embedded HTML via innerHTML).
  const codePlaceholders: string[] = [];
  let decoded = text.replace(/```[\s\S]*?```|`[^`]*`/g, match => {
    const idx = codePlaceholders.length;
    codePlaceholders.push(match);
    return `\u200B__CODE_${String(idx)}__\u200B`;
  });

  // Decode HTML entities for formatting tags so they can be detected
  const entityPattern =
    /&lt;(\/?)(b|strong|i|em|u|s|strike|del|code|pre|blockquote|a|ol|ul|li)((?:\s[^&]*)?)&gt;/gi;
  if (entityPattern.test(decoded)) {
    decoded = decoded.replace(
      /&lt;(\/?)(b|strong|i|em|u|s|strike|del|code|pre|blockquote|a|ol|ul|li)((?:\s[^&]*)?)&gt;/gi,
      '<$1$2$3>'
    );
  }

  // Preserve mention tokens (<@uid:...> and <@all:...>) before DOM parsing
  const mentionPlaceholders: string[] = [];
  decoded = decoded.replace(/<@(uid|all):[^>]+>/g, match => {
    const idx = mentionPlaceholders.length;
    mentionPlaceholders.push(match);
    return `\u200B__MENTION_${String(idx)}__\u200B`;
  });

  // SECURITY: convertHtmlToMarkdown parses via innerHTML, so sanitize first — an
  // <img onerror>/<svg onload> would otherwise fire during parsing.
  decoded = sanitizeHtml(decoded);

  // Use the existing HTML→markdown converter
  const markdown = convertHtmlToMarkdown(decoded);

  // Restore mention tokens
  const result = markdown.replace(/\u200B__MENTION_(\d+)__\u200B/g, (_, idx) => {
    return mentionPlaceholders[parseInt(idx as string, 10)] ?? '';
  });

  // Restore code spans; the markdown formatter downstream escapes + wraps their content.
  const withCode = result.replace(/\u200B__CODE_(\d+)__\u200B/g, (_, idx) => {
    return codePlaceholders[parseInt(idx as string, 10)] ?? '';
  });

  return withCode;
}

/**
 * CometChatTextBubble — renders text messages with formatting, link previews,
 * translations, emoji detection, and content truncation.
 */
export const CometChatTextBubble: React.FC<CometChatTextBubbleProps> = ({
  message,
  text,
  isSentByMe = true,
  textFormatters = [],
  disableTruncation = false,
  className,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const contentRef = useRef<HTMLDivElement>(null);
  const [isTruncated, setIsTruncated] = useState(false);
  // The original text above a translation is clamped too, with no "Read more".
  const originalRef = useRef<HTMLDivElement>(null);
  const [isOriginalClamped, setIsOriginalClamped] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const { getLocalizedString } = useLocale();
  const loggedInUser = useLoggedInUser();
  const IframeContext = useCometChatFrameContext();

  const getCurrentWindow = useCallback(() => {
    return IframeContext.iframeWindow ?? window;
  }, [IframeContext.iframeWindow]);

  // Self-extract: render an explicit `text` (e.g. a media caption) when provided,
  // otherwise pull the content from the message itself.
  const effectiveText = useMemo(() => {
    if (typeof text === 'string') return text;
    try {
      return (message as CometChat.TextMessage | undefined)?.getText() ?? '';
    } catch {
      return '';
    }
  }, [text, message]);

  // Configure the mentions formatter from the message (logged-in user, alignment,
  // mentioned users) so mention styling resolves correctly. Previously done by the plugin.
  useMemo(() => {
    for (const formatter of textFormatters) {
      if (formatter instanceof CometChatMentionsFormatter) {
        if (loggedInUser) formatter.setLoggedInUser(loggedInUser);
        formatter.setMessageBubbleAlignment(isSentByMe ? 'right' : 'left');
        try {
          const mentioned =
            (message as CometChat.TextMessage | undefined)?.getMentionedUsers() ?? [];
          if (mentioned.length > 0) formatter.setUsers(mentioned);
        } catch {
          /* message has no mentions accessor */
        }
      }
    }
  }, [textFormatters, loggedInUser, isSentByMe, message]);

  // Reset expanded state when text changes
  useEffect(() => {
    setIsExpanded(false);
  }, [effectiveText]);

  // Run the formatter pipeline on the text.
  // The text already contains SDK mention tokens (<@uid:xxx>) and markdown formatting.
  // applyFormatters handles HTML→markdown conversion only when the text itself contains
  // HTML tags (from other platforms/older clients).
  const formattedHtml = useMemo(() => {
    return applyFormatters(effectiveText, textFormatters, message);
  }, [effectiveText, textFormatters, message]);

  // Detect single emoji
  const isSingleEmoji = useMemo(() => detectSingleEmoji(effectiveText), [effectiveText]);

  // Extract link previews from message metadata, keeping only those for
  // addresses the message's links actually open.
  const linkPreviews = useMemo(
    () =>
      selectDestinationPreviews(
        extractLinkPreviews(message as CometChat.TextMessage | undefined),
        effectiveText
      ),
    [message, effectiveText]
  );

  // Extract translation from message metadata
  const translatedText = useMemo(
    () => extractTranslation(message as CometChat.TextMessage | undefined),
    [message]
  );
  const formattedTranslation = useMemo(
    () => (translatedText ? applyFormatters(translatedText, textFormatters, message) : ''),
    [translatedText, textFormatters, message]
  );

  // Email addresses stay left-to-right inside right-to-left text (RE3.2). Runs on the rendered
  // text, after the formatters and the sanitizer; React rewrites it only when the HTML changes.
  const bubbleRef = useRef<HTMLDivElement>(null);
  useIsomorphicLayoutEffect(() => {
    // A text node can hold "@" only if the HTML has one or a character reference to it; without
    // either there is no address to isolate, so the DOM walk is skipped.
    if (!MAY_CONTAIN_AT.test(formattedHtml) && !MAY_CONTAIN_AT.test(formattedTranslation)) return;
    bubbleRef.current
      ?.querySelectorAll('.cometchat-text-bubble__text, .cometchat-text-bubble__translation-text')
      .forEach(isolateEmailsIn);
  }, [formattedHtml, formattedTranslation]);

  // Measure content height for truncation.
  // The CSS applies line-clamp on the text element. We check if the content
  // overflows its clamped container (scrollHeight > clientHeight) to determine
  // whether to show the "Read more" button.
  // Uses requestAnimationFrame to measure after browser layout/paint.
  useEffect(() => {
    if (disableTruncation || !contentRef.current) {
      setIsTruncated(false);
      return;
    }
    requestAnimationFrame(() => {
      if (!contentRef.current) return;
      // Tolerance accounts for inline elements (e.g. <code>) whose padding/border
      // add a few extra pixels to scrollHeight without visually overflowing.
      const tolerance = 8;
      const isOverflowing =
        contentRef.current.scrollHeight - contentRef.current.clientHeight > tolerance;
      setIsTruncated(isOverflowing);
    });
  }, [formattedHtml, disableTruncation]);

  useEffect(() => {
    if (!translatedText || !originalRef.current) {
      setIsOriginalClamped(false);
      return;
    }
    const frame = requestAnimationFrame(() => {
      const el = originalRef.current;
      if (el) setIsOriginalClamped(el.scrollHeight - el.clientHeight > 8);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [formattedHtml, translatedText]);

  // Toggle read more/less
  const toggleReadMore = useCallback(() => {
    setIsExpanded(prev => !prev);
  }, []);

  const publish = usePublishEvent();

  // Get mentioned users from the message for click handling
  const mentionedUsers: CometChat.User[] = useMemo(() => {
    try {
      return (message as CometChat.TextMessage | undefined)?.getMentionedUsers() ?? [];
    } catch {
      return [];
    }
  }, [message]);

  // Handle clicks on mentions and links via event delegation
  const handleTextClick = useCallback(
    (event: React.MouseEvent) => {
      const target = event.target as HTMLElement;

      // URL link click
      if (target.tagName === 'A' && target.classList.contains('cometchat-link')) {
        event.preventDefault();
        event.stopPropagation();
        const url = target.getAttribute('href');
        if (url) {
          getCurrentWindow().open(url, '_blank', 'noopener,noreferrer');
        }
        return;
      }

      // Mention click — open chat with the mentioned user (skip @all)
      if (target.classList.contains('cometchat-mentions')) {
        event.preventDefault();
        event.stopPropagation();
        const uid = target.getAttribute('data-uid');
        const mentionType = target.getAttribute('data-mention-type');
        if (!uid || uid === 'all' || mentionType === 'channel') return;

        const user = mentionedUsers.find(u => u.getUid() === uid);
        if (user) {
          publish({ type: 'ui:open-chat', user });
        }
      }
    },
    [publish, mentionedUsers, getCurrentWindow]
  );

  // Handle link preview click
  const handleLinkPreviewClick = useCallback(
    (url: string) => {
      if (url) {
        getCurrentWindow().open(url, '_blank', 'noopener,noreferrer');
      }
    },
    [getCurrentWindow]
  );

  const handleLinkPreviewKeyDown = useCallback(
    (event: React.KeyboardEvent, url: string) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleLinkPreviewClick(url);
      }
    },
    [handleLinkPreviewClick]
  );

  // Build root class names
  const rootClasses = [
    'cometchat-text-bubble',
    isSentByMe ? 'cometchat-text-bubble--outgoing' : 'cometchat-text-bubble--incoming',
    isSingleEmoji ? 'cometchat-text-bubble--single-emoji' : '',
    linkPreviews.length > 0 ? 'cometchat-text-bubble--has-link-preview' : '',
    // Plain global classes for external CSS targeting (e.g. AI chat overrides)
    'cometchat-text-bubble',
    isSentByMe ? 'cometchat-text-bubble-outgoing' : 'cometchat-text-bubble-incoming',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <CometChatLayoutDirectionScope direction={dir}>
      <div ref={bubbleRef} dir={dir} className={rootClasses}>
        {/* Link Previews */}
        {linkPreviews.length > 0 && (
          <div className={'cometchat-text-bubble__link-preview-container'}>
            {linkPreviews.map(preview => (
              <div
                key={preview.url}
                className={'cometchat-text-bubble__link-preview'}
                role="article"
                aria-label={getLocalizedString('accessibility_link_preview_for').replace(
                  '{domain}',
                  getDomainFromUrl(preview.url)
                )}
                tabIndex={0}
                onClick={() => {
                  handleLinkPreviewClick(preview.url);
                }}
                onKeyDown={e => {
                  handleLinkPreviewKeyDown(e, preview.url);
                }}
              >
                {preview.image && (
                  <div className={'cometchat-text-bubble__link-preview-image-container'}>
                    <img
                      className={'cometchat-text-bubble__link-preview-image'}
                      src={preview.image}
                      alt={preview.title ?? getLocalizedString('accessibility_link_preview_image')}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                )}
                <div className={'cometchat-text-bubble__link-preview-content'}>
                  <div className={'cometchat-text-bubble__link-preview-text'}>
                    {preview.title && (
                      <span className={'cometchat-text-bubble__link-preview-title'} dir="auto">
                        {preview.title}
                      </span>
                    )}
                    {preview.description && (
                      <span className={'cometchat-text-bubble__link-preview-description'} dir="auto">
                        {preview.description}
                      </span>
                    )}
                    <span className={'cometchat-text-bubble__link-preview-domain'}>
                      {getDomainFromUrl(preview.url)}
                    </span>
                  </div>
                  {preview.favicon && !preview.image && (
                    <img
                      className={'cometchat-text-bubble__link-preview-favicon-large'}
                      src={preview.favicon}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Translation or main text */}
        {translatedText ? (
          <div className={'cometchat-text-bubble__translation-container'}>
            {/* Original text */}
            {/* dir="auto": the text keeps its own direction; the bubble stays on its side (RE3.2). */}
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events */}
            <div
              ref={originalRef}
              className={[
                'cometchat-text-bubble__text',
                isOriginalClamped ? 'cometchat-text-bubble__text--clamped' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              dir="auto"
              dangerouslySetInnerHTML={{ __html: formattedHtml }}
              onClick={handleTextClick}
            />
            <div className={'cometchat-text-bubble__translation-separator'} />
            <span className={'cometchat-text-bubble__translation-label'}>
              {getLocalizedString('message_translation_label')}
            </span>
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events */}
            <div
              className={'cometchat-text-bubble__translation-text'}
              dir="auto"
              dangerouslySetInnerHTML={{ __html: formattedTranslation }}
              onClick={handleTextClick}
            />
          </div>
        ) : (
          <div className={'cometchat-text-bubble__content'}>
            {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events */}
            <div
              ref={contentRef}
              className={[
                'cometchat-text-bubble__text',
                isExpanded ? 'cometchat-text-bubble__text--expanded' : '',
                disableTruncation ? 'cometchat-text-bubble__text--no-truncation' : '',
                isTruncated && !isExpanded && !disableTruncation
                  ? 'cometchat-text-bubble__text--clamped'
                  : '',
                // Plain global class for external CSS targeting
                'cometchat-text-bubble__body-text',
              ]
                .filter(Boolean)
                .join(' ')}
              dir="auto"
              dangerouslySetInnerHTML={{ __html: formattedHtml }}
              onClick={handleTextClick}
            />
          </div>
        )}

        {/* Read more / show less */}
        {isTruncated && !disableTruncation && (
          <div className={'cometchat-text-bubble__read-more'}>
            <button
              type="button"
              className={'cometchat-text-bubble__read-more-button'}
              aria-label={
                isExpanded
                  ? getLocalizedString('text_message_show_less')
                  : getLocalizedString('text_message_read_more')
              }
              aria-expanded={isExpanded}
              onClick={toggleReadMore}
            >
              {isExpanded
                ? getLocalizedString('text_message_show_less')
                : getLocalizedString('text_message_read_more')}
            </button>
          </div>
        )}
      </div>
    </CometChatLayoutDirectionScope>
  );
};

CometChatTextBubble.displayName = 'CometChatTextBubble';
