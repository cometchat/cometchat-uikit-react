/* eslint-disable @typescript-eslint/no-unnecessary-condition */
/**
 * CometChatStreamMessageBubble
 *
 * Renders a live-streaming AI response with three states:
 * 1. Thinking — "Thinking..." text with shimmer animation (before first text chunk)
 * 2. Tool execution — tool name/execution text while a tool is running
 * 3. Streaming text — accumulated markdown content rendered progressively
 *
 * Architecture:
 * - Subscribes to CometChatAIStreamingService via useSyncExternalStore
 * - No Suspense — the bubble is always rendered (thinking state is the initial UI)
 * - Markdown rendered via CometChatMarkdownFormatter + DOMPurify sanitization
 * - Offline error detection via window online/offline events
 *
 */

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CometChatCardView, type CometChatCardActionEvent } from '@cometchat/cards-react';
import type { CometChatStreamMessageBubbleProps } from './ai.types';
import {
  getStreamState,
  subscribeToStreamState,
  setStreamError,
} from './CometChatAIStreamingService';
import { CometChatMarkdownFormatter } from '../../formatters/CometChatMarkdownFormatter';
import { sanitizeAIHtml } from './CometChatAISanitize';
import { useCometChatFrameContext } from '../../context/CometChatFrameContext';
import { useTheme } from '../../context/ThemeContext';
import { usePublishEvent } from '../../hooks/usePublishEvent';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatStreamMessageBubble.css';
import { useLocale } from '../../context/locale/LocaleContext';
import { localizeWithFallback } from '../../utils/localizeWithFallback';
import copyIcon from '../../assets/Copy.svg';
import { MIRROR_ICON_CLASS } from '../../utils/mirroredIcons';

// Singleton markdown formatter
const markdownFormatter = new CometChatMarkdownFormatter();


export const CometChatStreamMessageBubble: React.FC<CometChatStreamMessageBubbleProps> = ({
  chatId,
  runId,
  alignment = 'left',
  className,
  message,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const { getLocalizedString } = useLocale();
  const { theme } = useTheme();
  const publish = usePublishEvent();
  const NO_INTERNET_TEXT = getLocalizedString('ai_assistant_chat_no_internet');
  const THINKING_TEXT = localizeWithFallback(getLocalizedString, 'ai_assistant_chat_thinking', 'Thinking...');
  // Subscribe to stream state via useSyncExternalStore for tear-free reads
  const subscribe = useCallback(
    (listener: () => void) => subscribeToStreamState(chatId, listener),
    [chatId]
  );
  const getSnapshot = useCallback(() => getStreamState(chatId), [chatId]);

  const streamState = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [copied, setCopied] = useState(false);
  const IframeContext = useCometChatFrameContext();

  const getCurrentDocument = useCallback(() => {
    return IframeContext.iframeDocument ?? document;
  }, [IframeContext.iframeDocument]);

  const getCurrentWindow = useCallback(() => {
    return IframeContext.iframeWindow ?? window;
  }, [IframeContext.iframeWindow]);

  const isOwner = runId ? streamState.currentRunId === runId : true;

  const [snapshotText, setSnapshotText] = useState<string | null>(null);
  const lastSeenTextRef = React.useRef('');

  useEffect(() => {
    if (snapshotText !== null) return;

    if (!isOwner) {
      if (lastSeenTextRef.current) {
        setSnapshotText(lastSeenTextRef.current);
      } else {
        setSnapshotText('');
      }
      return;
    }

    if (streamState.hasContent && streamState.text) {
      lastSeenTextRef.current = streamState.text;
    }

    if (streamState.isComplete && streamState.text) {
      setSnapshotText(streamState.text);
    }
  }, [streamState, snapshotText, isOwner]);

  // Determine which text to display:
  // - If we have a snapshot, always use it (this bubble is done)
  // - Otherwise use the live stream state text (only if we're the owner)
  const displayText = snapshotText ?? (isOwner ? streamState.text : '');
  const isThinking =
    snapshotText === null && isOwner && streamState.isThinking && !streamState.hasContent;
  const hasContent =
    snapshotText !== null ? snapshotText.length > 0 : isOwner && streamState.hasContent;
  const activeToolCall = snapshotText === null && isOwner ? streamState.activeToolCall : null;
  const toolExecutionText = snapshotText === null && isOwner ? streamState.toolExecutionText : '';
  const hasError = snapshotText === null && isOwner && streamState.hasError;
  // Streamed card lifecycle entries — only while this bubble owns the live run.
  const streamCards = snapshotText === null && isOwner ? streamState.streamCards : [];

  // Forward a streamed card action to the app via the event bus.
  const handleCardAction = useCallback(
    (event: CometChatCardActionEvent) => {
      if (!message) return;
      publish({ type: 'ui:card/action', message, action: event.action });
    },
    [message, publish]
  );
  const isStreamComplete = snapshotText !== null || (isOwner && streamState.isComplete);

  // Detect offline errors
  useEffect(() => {
    const handleOffline = () => {
      setStreamError(chatId);
    };
    getCurrentWindow().addEventListener('offline', handleOffline);
    return () => {
      getCurrentWindow().removeEventListener('offline', handleOffline);
    };
  }, [chatId, getCurrentWindow]);

  // Render markdown to HTML
  const renderedHtml = useMemo(() => {
    if (!displayText) return '';
    try {
      const html = markdownFormatter.format(displayText);
      return sanitizeAIHtml(html);
    } catch {
      return sanitizeAIHtml(displayText);
    }
  }, [displayText]);

  const handleCopy = useCallback(() => {
    if (!displayText) return;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(displayText).then(() => {
        setCopied(true);
        setTimeout(() => {
          setCopied(false);
        }, 2000);
      });
    } else {
      const textarea = getCurrentDocument().createElement('textarea');
      textarea.value = displayText;
      getCurrentDocument().body.appendChild(textarea);
      textarea.select();
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      getCurrentDocument().execCommand('copy');
      getCurrentDocument().body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
      }, 2000);
    }
  }, [displayText, getCurrentDocument]);

  const rootClasses = ['cometchat-stream-message-bubble', className].filter(Boolean).join(' ');

  return (
    <CometChatLayoutDirectionScope direction={dir}>
      <div dir={dir} className={rootClasses} aria-live="polite" aria-atomic="true" data-alignment={alignment}>
        {hasError ? (
          <span className={'cometchat-stream-message-bubble__error'}>{NO_INTERNET_TEXT}</span>
        ) : (
          <>
            {/* Thinking state — shown before first text chunk */}
            {isThinking && (
              <span className={'cometchat-stream-message-bubble__thinking'}>{THINKING_TEXT}</span>
            )}

            {/* Tool execution state */}
            {activeToolCall && (
              <span className={'cometchat-stream-message-bubble__tool-execution'}>
                {toolExecutionText || `Executing ${activeToolCall}...`}
              </span>
            )}

            {/* Streamed markdown content */}
            {hasContent && (
              <div
                className={'cometchat-stream-message-bubble__content'}
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            )}

            {/* Copy button — shown only once the response has finished streaming */}
            {hasContent && isStreamComplete && (
              <button
                className={'cometchat-stream-message-bubble__copy'}
                title={copied ? getLocalizedString('ai_copied') : getLocalizedString('ai_copy')}
                aria-label={
                  copied
                    ? getLocalizedString('ai_copied')
                    : getLocalizedString('accessibility_copy_message')
                }
                onClick={handleCopy}
                type="button"
              >
                <img
                  src={copyIcon}
                  className={MIRROR_ICON_CLASS}
                  alt=""
                  width={20}
                  height={20}
                  aria-hidden="true"
                  draggable={false}
                  style={{ opacity: copied ? 1 : 0.6 }}
                />
              </button>
            )}

            {/* Streamed cards — loader while generating, rendered card once it arrives */}
            {streamCards.map((entry, index) =>
              entry.card != null ? (
                <div key={`card-${entry.cardId || String(index)}`} className="cometchat-card-bubble">
                  <CometChatCardView
                    cardJson={JSON.stringify(entry.card)}
                    themeMode={theme}
                    onAction={handleCardAction}
                  />
                </div>
              ) : (
                <div
                  key={`card-loader-${entry.cardId || String(index)}`}
                  className={'cometchat-card-bubble cometchat-stream-message-bubble__card-loader'}
                  role="status"
                  aria-busy="true"
                  aria-label={entry.executionText || getLocalizedString('accessibility_loading_card')}
                >
                  {/* Card-shaped skeleton: image block, title/text lines, action buttons */}
                  <div className={'cometchat-stream-message-bubble__card-loader-image'} />
                  <div className={'cometchat-stream-message-bubble__card-loader-body'}>
                    <div
                      className={
                        'cometchat-stream-message-bubble__card-loader-line cometchat-stream-message-bubble__card-loader-line--title'
                      }
                    />
                    <div
                      className={
                        'cometchat-stream-message-bubble__card-loader-line cometchat-stream-message-bubble__card-loader-line--text'
                      }
                    />
                    <div className={'cometchat-stream-message-bubble__card-loader-actions'}>
                      <div className={'cometchat-stream-message-bubble__card-loader-button'} />
                      <div className={'cometchat-stream-message-bubble__card-loader-button'} />
                    </div>
                  </div>
                </div>
              )
            )}
          </>
        )}
      </div>
    </CometChatLayoutDirectionScope>
  );
};

CometChatStreamMessageBubble.displayName = 'CometChatStreamMessageBubble';

export default CometChatStreamMessageBubble;
