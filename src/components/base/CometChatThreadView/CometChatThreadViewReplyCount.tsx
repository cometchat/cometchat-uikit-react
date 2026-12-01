import React from 'react';
import type { CometChatThreadViewReplyCountProps } from './CometChatThreadView.types';
import { useCometChatThreadViewContext } from './CometChatThreadView.context';
import { useLocale } from '../../../context/locale/LocaleContext';
import { formatLocaleNumber } from '../../../resources/CometChatLocalize/dateFormat.utils';
import { localizeCount } from '../../../resources/CometChatLocalize/localizeCount';
import './CometChatThreadView.css';

/**
 * Formats the display count in the locale's digits ("٥" in Arabic, like the dates): caps at
 * "999+" for values over 999.
 */
function formatCount(count: number, locale: string): string {
  return count > 999 ? `${formatLocaleNumber(999, locale)}+` : formatLocaleNumber(count, locale);
}

/**
 * Displays the formatted reply count text (e.g., "3 Replies", "1 Reply").
 * Reads `replyCount` from context unless a `text` override is provided.
 * Counts over 999 display as "999+".
 */
export const CometChatThreadViewReplyCount: React.FC<CometChatThreadViewReplyCountProps> = ({
  text,
  className,
}) => {
  const { replyCount } = useCometChatThreadViewContext();
  const { getLocalizedString, language, dateLocaleLanguage } = useLocale();

  // The language's plural form ("رد واحد", "ردّان" in Arabic).
  const displayText =
    text ??
    localizeCount(
      getLocalizedString,
      language,
      'thread_view_reply_count',
      // "999+" takes the form of the number shown.
      Math.min(replyCount, 999),
      formatCount(replyCount, dateLocaleLanguage)
    );

  const baseClass = 'cometchat-thread-view__count';
  const cls = className ? `${baseClass} ${className}` : baseClass;

  return <span className={cls}>{displayText}</span>;
};
