import React from 'react';
import type { CometChatThreadHeaderReplyCountProps } from './CometChatThreadHeader.types';
import { useCometChatThreadHeaderContext } from './CometChatThreadHeader.context';
import { useLocale } from '../../hooks/useLocale';
import { formatLocaleNumber } from '../../resources/CometChatLocalize/dateFormat.utils';
import { localizeCount } from '../../resources/CometChatLocalize/localizeCount';
import './CometChatThreadHeader.css';

/**
 * CometChatThreadHeaderReplyCount — displays the reply count with a divider line.
 *
 * Shows singular/plural localized text. Caps display at "999+".
 * Has aria-live="polite" to announce count changes to screen readers.
 */
export const CometChatThreadHeaderReplyCount: React.FC<CometChatThreadHeaderReplyCountProps> = ({
  showDivider = true,
  className,
}) => {
  const { getLocalizedString, language, dateLocaleLanguage } = useLocale();
  const { replyCount, hideReplyCount } = useCometChatThreadHeaderContext();

  // If hideReplyCount is set in context, don't render
  if (hideReplyCount) {
    return null;
  }

  // In the locale's digits ("٥ ردود" in Arabic), like the dates.
  const displayCount =
    replyCount > 999
      ? `${formatLocaleNumber(999, dateLocaleLanguage)}+`
      : formatLocaleNumber(replyCount, dateLocaleLanguage);
  // The language's plural form ("رد واحد", "ردّان" in Arabic).
  const fullText = localizeCount(
    getLocalizedString,
    language,
    'thread_reply_count',
    Math.min(replyCount, 999),
    displayCount
  );

  const replyCountClasses = ['cometchat-thread-header__reply-count', className]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={replyCountClasses} aria-live="polite" aria-atomic="true">
      <span className={'cometchat-thread-header__reply-count-text'}>{fullText}</span>
      {showDivider && (
        <span className={'cometchat-thread-header__reply-count-divider'} aria-hidden="true" />
      )}
    </div>
  );
};

CometChatThreadHeaderReplyCount.displayName = 'CometChatThreadHeaderReplyCount';
