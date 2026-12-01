import React, { useCallback } from 'react';
import { useCometChatMessageListContext } from './CometChatMessageList.context';
import { useLocale } from '../../context/locale/LocaleContext';
import { formatLocaleNumber } from '../../resources/CometChatLocalize/dateFormat.utils';
import './CometChatMessageList.css';

export interface CometChatMessageListScrollToBottomProps {
  /** Reference to the scroll container for scrollToBottom. */
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
}

/**
 * CometChatMessageListScrollToBottom — scroll-to-bottom button with new message count badge.
 */
export const CometChatMessageListScrollToBottom: React.FC<
  CometChatMessageListScrollToBottomProps
> = ({ scrollContainerRef }) => {
  const { isAtBottom, newMessageCount, unreadCount, isLoading, hasReachedLatest, scrollToBottom } =
    useCometChatMessageListContext();
  const { getLocalizedString, dateLocaleLanguage } = useLocale();

  // Show the higher of newMessageCount (real-time) or unreadCount (from conversation/mark-as-unread)
  const badgeCount = Math.max(newMessageCount, unreadCount);

  const handleScrollToBottom = useCallback(() => {
    const result = scrollToBottom();

    if (result === 'scroll-dom' && scrollContainerRef?.current) {
      const container = scrollContainerRef.current;
      container.scrollTop = container.scrollHeight;
    }
  }, [scrollContainerRef, scrollToBottom]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleScrollToBottom();
      }
    },
    [handleScrollToBottom]
  );

  const showButton = (!isAtBottom || !hasReachedLatest) && !isLoading;

  if (!showButton) return null;

  return (
    <div
      className={'cometchat-message-list__scroll-to-bottom'}
      role="button"
      tabIndex={0}
      aria-label={
        badgeCount > 0
          ? getLocalizedString('accessibility_scroll_to_bottom_new_messages').replace(
              '{count}',
              String(badgeCount)
            )
          : getLocalizedString('accessibility_scroll_to_bottom')
      }
      onClick={handleScrollToBottom}
      onKeyDown={handleKeyDown}
    >
      <div className={'cometchat-message-list__scroll-to-bottom-icon'} />
      {badgeCount > 0 && (
        <span className={'cometchat-message-list__scroll-to-bottom-badge'}>
          {/* In the locale's digits ("٥" in Arabic), like the dates. */}
          {badgeCount > 999
            ? `${formatLocaleNumber(999, dateLocaleLanguage)}+`
            : formatLocaleNumber(badgeCount, dateLocaleLanguage)}
        </span>
      )}
    </div>
  );
};

CometChatMessageListScrollToBottom.displayName = 'CometChatMessageListScrollToBottom';
