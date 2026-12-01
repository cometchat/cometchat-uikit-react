import React, { useCallback } from 'react';
import type { CometChatReactionsChipProps } from './CometChatReactions.types';
import { useCometChatReactionsContext } from './CometChatReactions.context';
import { useLocale } from '../../context/locale/LocaleContext';
import './CometChatReactions.css';
import { fillTemplate } from '../../utils/fillTemplate';
import { formatLocaleNumber } from '../../resources/CometChatLocalize/dateFormat.utils';

/**
 * CometChatReactionsChip — a single reaction chip button.
 *
 * Displays the emoji and count. Highlights when the logged-in user has reacted.
 * Fires onReactionClick on click/Enter/Space.
 */
export const CometChatReactionsChip = React.memo<CometChatReactionsChipProps>(
  function CometChatReactionsChip({ reaction, className }) {
    const { onReactionClick } = useCometChatReactionsContext();
    const { getLocalizedString, dateLocaleLanguage } = useLocale();
    const emoji = reaction.getReaction();
    const count = reaction.getCount();
    const reactedByMe = reaction.getReactedByMe();

    const handleClick = useCallback(() => {
      onReactionClick(emoji);
    }, [emoji, onReactionClick]);

    const chipClass = [
      'cometchat-reactions__chip',
      reactedByMe ? 'cometchat-reactions__chip--active' : '',
      className ?? '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <button
        type="button"
        className={chipClass}
        onClick={handleClick}
        aria-label={fillTemplate(getLocalizedString('accessibility_reacted_by'), { emoji, count: String(count) })}
        aria-pressed={reactedByMe}
      >
        <span className={'cometchat-reactions__chip-emoji'}>{emoji}</span>
        {/* In the locale's digits ("٣" in Arabic), like the dates. */}
        <span className={'cometchat-reactions__chip-count'}>
          {formatLocaleNumber(count, dateLocaleLanguage)}
        </span>
      </button>
    );
  },
  (prev, next) =>
    prev.reaction.getReaction() === next.reaction.getReaction() &&
    prev.reaction.getCount() === next.reaction.getCount() &&
    prev.reaction.getReactedByMe() === next.reaction.getReactedByMe() &&
    prev.className === next.className
);
