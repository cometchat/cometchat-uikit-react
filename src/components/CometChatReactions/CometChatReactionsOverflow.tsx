import React from 'react';
import type { CometChatReactionsOverflowProps } from './CometChatReactions.types';
import { useLocale } from '../../context/locale/LocaleContext';
import { formatLocaleNumber } from '../../resources/CometChatLocalize/dateFormat.utils';
import './CometChatReactions.css';

/**
 * CometChatReactionsOverflow — "+N more" button for overflow reactions.
 *
 * Rendered when the number of reactions exceeds maxVisible.
 * Opens the ReactionList popover when clicked.
 */
export const CometChatReactionsOverflow: React.FC<CometChatReactionsOverflowProps> = ({
  count,
  className,
}) => {
  const { getLocalizedString, dateLocaleLanguage } = useLocale();
  const overflowClass = ['cometchat-reactions__overflow', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={overflowClass}
      aria-label={getLocalizedString('accessibility_more_reactions').replace(
        '{count}',
        String(count)
      )}
    >
      {/* dir="ltr": "+3" keeps the plus in front in a right-to-left layout (RTL); the number is
          in the locale's digits ("+٣" in Arabic), like the dates. */}
      <span className={'cometchat-reactions__overflow-count'} dir="ltr">
        +{formatLocaleNumber(count, dateLocaleLanguage)}
      </span>
    </button>
  );
};
