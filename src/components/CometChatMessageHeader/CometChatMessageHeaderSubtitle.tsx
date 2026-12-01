import React from 'react';
import type { CometChatMessageHeaderSubtitleProps } from './CometChatMessageHeader.types';
import { useCometChatMessageHeaderContext } from './CometChatMessageHeader.context';
import { useLocale } from '../../context/locale/LocaleContext';
import { usePresenceSuppressed } from '../../utils/offline/presence';
import {
  dateLiteral,
  formatDateFromPattern,
  formatDateWithConfig,
  formatLocaleNumber,
} from '../../resources/CometChatLocalize/dateFormat.utils';
import { localizeWithFallback } from '../../utils/localizeWithFallback';
import { localizeCount } from '../../resources/CometChatLocalize/localizeCount';
import type { CometChatDateFormatConfig } from '../base/CometChatDate/CometChatDate.types';
import './CometChatMessageHeader.css';

/**
 * CometChatMessageHeaderSubtitle — displays status, typing indicator, or member count.
 *
 * User conversations:
 * - Typing: animated dots + "typing" (`typing_indicator_typing`)
 * - Online: "Online"
 * - Offline: "Last seen" + timestamp (`lastActiveAtDateTimeFormat` over the global calendar format)
 *
 * Group conversations:
 * - Typing: "{name} is typing", "{first} and {second} are typing",
 *   "{name} and {count} others are typing" (`typing_indicator_one`, `typing_indicator_two`,
 *   `typing_indicator_others`); "typing" when no name is known
 * - Not typing: "{count} Members" / "{count} Member"
 */
export const CometChatMessageHeaderSubtitle: React.FC<CometChatMessageHeaderSubtitleProps> = ({
  className,
}) => {
  const {
    isUserConversation,
    isGroupConversation,
    isTyping,
    typingText,
    userStatus,
    hideUserStatus,
    lastActiveAt,
    lastActiveAtDateTimeFormat,
    groupMemberCount,
    user,
  } = useCometChatMessageHeaderContext();
  const { getLocalizedString, calendarObject, timezone, language, dateLocaleLanguage } = useLocale();
  const presenceHidden = usePresenceSuppressed();

  const rootClasses = ['cometchat-message-header__subtitle-wrapper', className]
    .filter(Boolean)
    .join(' ');

  // Offline on and not connected: no typing (none can arrive) and no presence for a user.
  // A group keeps its member count.
  if (presenceHidden && !isGroupConversation) {
    return <div className={rootClasses} />;
  }

  // --- Typing indicator (both user and group) ---
  if (isTyping && !presenceHidden) {
    return (
      <div className={rootClasses} aria-live="polite" aria-atomic="true">
        <span
          className={[
            'cometchat-message-header__subtitle',
            'cometchat-message-header__subtitle--typing',
          ].join(' ')}
          role="status"
        >
          <span className={'cometchat-message-header__typing-dots'} aria-hidden="true">
            <span className={'cometchat-message-header__typing-dot'} />
            <span className={'cometchat-message-header__typing-dot'} />
            <span className={'cometchat-message-header__typing-dot'} />
          </span>
          <span className={'cometchat-message-header__typing-text'}>{typingText}</span>
        </span>
      </div>
    );
  }

  // --- User conversation subtitle ---
  if (isUserConversation && !hideUserStatus) {
    const isBlocked = user ? user.getBlockedByMe() || user.getHasBlockedMe() : false;
    if (isBlocked) {
      return <div className={rootClasses} />;
    }

    if (userStatus === 'online') {
      return (
        <div className={rootClasses}>
          <span
            className={[
              'cometchat-message-header__subtitle',
              'cometchat-message-header__subtitle--online',
            ].join(' ')}
          >
            {getLocalizedString('message_header_online')}
          </span>
        </div>
      );
    }

    // Offline with last active
    if (lastActiveAt) {
      const formattedDate =
        lastActiveAtDateTimeFormat || calendarObject
          ? formatDateWithConfig(
              toSeconds(lastActiveAt),
              {
                ...defaultLastActiveFormat(getLocalizedString),
                ...calendarObject,
                ...lastActiveAtDateTimeFormat,
              },
              { timezone, locale: dateLocaleLanguage }
            )
          : formatLastActive(lastActiveAt, getLocalizedString, dateLocaleLanguage, language);
      return (
        <div className={rootClasses}>
          <span
            className={[
              'cometchat-message-header__subtitle',
              'cometchat-message-header__subtitle--last-active',
            ].join(' ')}
          >
            <span className={'cometchat-message-header__last-seen-label'}>
              {getLocalizedString('message_header_last_seen')}
            </span>{' '}
            {/* <bdi>: the date keeps its own order inside a right-to-left layout. */}
            <bdi>{formattedDate}</bdi>
          </span>
        </div>
      );
    }

    // Offline without last active — show "Offline"
    return (
      <div className={rootClasses}>
        <span
          className={[
            'cometchat-message-header__subtitle',
            'cometchat-message-header__subtitle--offline',
          ].join(' ')}
        >
          {getLocalizedString('message_header_offline')}
        </span>
      </div>
    );
  }

  // --- Group conversation subtitle ---
  if (isGroupConversation) {
    const memberText = localizeCount(
      getLocalizedString,
      language,
      'group_member_count',
      groupMemberCount,
      formatLocaleNumber(groupMemberCount, dateLocaleLanguage)
    );
    return (
      <div className={rootClasses}>
        <span
          className={[
            'cometchat-message-header__subtitle',
            'cometchat-message-header__subtitle--members',
          ].join(' ')}
        >
          {/* In the UI language's digits and plural form ("٥ أعضاء", "عضوان" in Arabic). */}
          {memberText}
        </span>
      </div>
    );
  }

  // --- No user or group ---
  return <div className={rootClasses} />;
};

CometChatMessageHeaderSubtitle.displayName = 'CometChatMessageHeaderSubtitle';

/** Last active times arrive in seconds or, from presence events, in milliseconds. */
function toSeconds(timestamp: number): number {
  return timestamp < 1e12 ? timestamp : Math.floor(timestamp / 1000);
}

/**
 * The parts of the default that a custom format leaves out: relative times within a day, as
 * `formatLastActive` gives them. Localized words go into date patterns only as literals, where
 * a word such as Turkish "Dün" would otherwise be read as tokens.
 */
function defaultLastActiveFormat(
  getLocalizedString: (key: string) => string
): CometChatDateFormatConfig {
  return {
    today: dateLiteral(getLocalizedString('date_today')),
    yesterday: dateLiteral(getLocalizedString('date_yesterday')),
    relativeTime: {
      minute: `1 ${getLocalizedString('message_header_minute_ago')}`,
      minutes: `%d ${getLocalizedString('message_header_minutes_ago')}`,
      hour: `1 ${getLocalizedString('message_header_hour_ago')}`,
      hours: `%d ${getLocalizedString('message_header_hours_ago')}`,
    },
  };
}

/**
 * Format a last active timestamp into a human-readable string.
 * Uses relative time for recent activity, absolute date for older.
 */
function formatLastActive(
  timestamp: number,
  getLocalizedString: (key: string) => string,
  locale?: string,
  language = 'en-us'
): string {
  // Handle both seconds and milliseconds timestamps
  const ms = timestamp < 1e12 ? timestamp * 1000 : timestamp;
  const now = Date.now();
  const diffMs = now - ms;
  const diffMinutes = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);

  if (diffMinutes < 1)
    return localizeWithFallback(getLocalizedString, 'message_header_just_now', 'just now');
  // Numbers in the locale's digits, like the date below, in the language's plural form
  // ("منذ ٥ دقائق", "منذ دقيقتين" in Arabic).
  const ago = (key: string, value: number) =>
    localizeCount(getLocalizedString, language, key, value, formatLocaleNumber(value, locale));
  if (diffMinutes < 60) return ago('last_seen_minutes_ago', diffMinutes);
  if (diffHours < 24) return ago('last_seen_hours_ago', diffHours);

  // Older than 24 hours — show date
  const date = new Date(ms);
  const day = date.getDate();
  const monthKeys = [
    'month_january_short',
    'month_february_short',
    'month_march_short',
    'month_april_short',
    'month_may_short',
    'month_june_short',
    'month_july_short',
    'month_august_short',
    'month_september_short',
    'month_october_short',
    'month_november_short',
    'month_december_short',
  ];
  const month = getLocalizedString(monthKeys[date.getMonth()] ?? 'month_january_short');
  // The time in the UI language, with its own AM/PM ("12:31 PM", "12:31 م"), as message bubbles
  // show it.
  const time = formatDateFromPattern(date, 'h:mm A', { locale });

  return `${formatLocaleNumber(day, locale)} ${month} ${getLocalizedString('message_header_at')} ${time}`;
}
