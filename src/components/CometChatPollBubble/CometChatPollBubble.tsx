/**
 * CometChatPollBubble
 *
 * Renders poll messages with voting functionality.
 *
 * Self-extracting: takes the SDK CustomMessage and derives the question, options,
 * vote counts, total votes and the logged-in user's voted option itself. The
 * logged-in user (from useLoggedInUser) and localization (from useLocale) come
 * from hooks, so the bubble can be used directly without a plugin.
 *
 * Features:
 * - Optimistic UI with rollback on vote error
 * - Vote change support (click different option to change vote)
 * - Non-blocking API calls (fire-and-forget)
 * - Stacked voter avatars (up to 3)
 * - Progress bars with sender/receiver color variants
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import type {
  CometChatPollBubbleProps,
  CometChatPollData,
  CometChatPollBubbleOption,
} from './CometChatPollBubble.types';
import { extractPollData, processPollOptions } from './polls.utils';
import { POLLS_CONSTANTS } from '../../constants/CometChatExtensionConstants';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatPollBubble.css';
import { useLocale } from '../../hooks/useLocale';
import { useLoggedInUser } from '../../hooks/useLoggedInUser';
import { getBubbleAlignment } from '../../utils/getBubbleAlignment';
import { fillTemplate } from '../../utils/fillTemplate';
import { formatLocaleNumber } from '../../resources/CometChatLocalize/dateFormat.utils';

export const CometChatPollBubble: React.FC<CometChatPollBubbleProps> = ({
  message,
  alignment,
  disableInteraction = false,
  onVoteSubmit,
  onVoteError,
  className,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const { getLocalizedString, dateLocaleLanguage } = useLocale();
  const loggedInUser = useLoggedInUser();
  const isOutgoing = (alignment ?? getBubbleAlignment(message, loggedInUser)) === 'right';
  const loggedInUserUid = loggedInUser?.getUid();

  const initialPollData = useMemo(() => extractPollData(message), [message]);
  const [pollData, setPollData] = useState<CometChatPollData | null>(initialPollData);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    const newData = extractPollData(message);
    if (newData) {
      setPollData(newData);
    }
  }, [message]);

  const pollOptions = useMemo(
    () => (pollData ? processPollOptions(pollData, loggedInUserUid) : []),
    [pollData, loggedInUserUid]
  );

  const handleOptionClick = useCallback(
    (option: CometChatPollBubbleOption) => {
      if (disableInteraction || !pollData) return;

      const previousPollData = pollData;
      const newResults = { ...pollData.results };
      newResults.options = { ...newResults.options };

      const previouslySelected = pollOptions.find(opt => opt.selectedByLoggedInUser);

      // Decrement previous option if changing vote
      if (previouslySelected && previouslySelected.id !== option.id) {
        const prevResult = newResults.options[previouslySelected.id];
        if (prevResult) {
          if (loggedInUserUid) {
            // Omit the current user's vote from the voters map via destructuring.
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { [loggedInUserUid]: _removed, ...rest } = prevResult.voters;
            newResults.options[previouslySelected.id] = {
              ...prevResult,
              count: Math.max(0, prevResult.count - 1),
              voters: rest,
            };
          } else {
            newResults.options[previouslySelected.id] = {
              ...prevResult,
              count: Math.max(0, prevResult.count - 1),
              voters: { ...prevResult.voters },
            };
          }
        }
        newResults.total = Math.max(0, newResults.total - 1);
      }

      // Increment selected option if different from current
      if (previouslySelected?.id !== option.id && loggedInUserUid) {
        const selectedResult = newResults.options[option.id] ?? { count: 0, voters: {} };
        newResults.options[option.id] = {
          ...selectedResult,
          count: selectedResult.count + 1,
          voters: {
            ...selectedResult.voters,
            [loggedInUserUid]: {
              name: loggedInUser?.getName() ?? '',
              avatar: loggedInUser?.getAvatar(),
            },
          },
        };
        newResults.total = newResults.total + 1;
      }

      setPollData({ ...pollData, results: newResults });

      CometChat.callExtension(
        POLLS_CONSTANTS.extensionName,
        POLLS_CONSTANTS.postMethod,
        POLLS_CONSTANTS.voteEndpoint,
        { vote: option.id, id: pollData.id }
      )
        .then(() => {
          onVoteSubmit?.({
            pollId: pollData.id,
            optionId: option.id,
            optionText: option.text,
            message,
          });
          setAnnouncement(
            fillTemplate(getLocalizedString('accessibility_vote_submitted'), { option: option.text })
          );
        })
        .catch((error: unknown) => {
          setPollData(previousPollData);
          onVoteError?.({
            pollId: pollData.id,
            optionId: option.id,
            error: error instanceof Error ? error : new Error(String(error)),
            message,
          });
        });
    },
    [
      disableInteraction,
      pollData,
      pollOptions,
      loggedInUserUid,
      loggedInUser,
      message,
      onVoteSubmit,
      onVoteError,
      getLocalizedString,
    ]
  );

  const handleOptionKeyDown = useCallback(
    (event: React.KeyboardEvent, option: CometChatPollBubbleOption) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        handleOptionClick(option);
      }
    },
    [handleOptionClick]
  );

  if (!pollData) return null;

  const variantClass = isOutgoing
    ? 'cometchat-poll-bubble--outgoing'
    : 'cometchat-poll-bubble--incoming';

  const rootClasses = ['cometchat-poll-bubble', variantClass, className].filter(Boolean).join(' ');

  return (
    <CometChatLayoutDirectionScope direction={dir}>
      <div
        className={rootClasses}
        role="group"
        aria-label={fillTemplate(getLocalizedString('accessibility_poll_question'), { question: pollData.question })}
        dir={dir}
      >
        {/* Question */}
        {/* <bdi>: the question and options are the sender's own text. Each keeps its own order
            ("Lunch on Friday?") while the poll stays aligned to the layout's start (RTL). */}
        <div className={'cometchat-poll-bubble__question'}>
          <bdi>{pollData.question}</bdi>
        </div>

        {/* Options */}
        <ul
          className={'cometchat-poll-bubble__options'}
          role="radiogroup"
          aria-label={getLocalizedString('accessibility_poll_options')}
        >
          {pollOptions.map(option => (
            <li
              key={option.id}
              className={'cometchat-poll-bubble__option'}
              role="radio"
              aria-checked={option.selectedByLoggedInUser}
              aria-label={`${option.text}, ${fillTemplate(getLocalizedString('accessibility_vote_count'), { count: String(option.count) })}, ${option.percent}`}
              tabIndex={disableInteraction ? -1 : 0}
              onClick={() => {
                handleOptionClick(option);
              }}
              onKeyDown={e => {
                handleOptionKeyDown(e, option);
              }}
            >
              {/* Radio circle */}
              <div className={'cometchat-poll-bubble__option-radio'} aria-hidden="true">
                <div
                  className={[
                    'cometchat-poll-bubble__option-radio-circle',
                    option.selectedByLoggedInUser
                      ? 'cometchat-poll-bubble__option-radio-circle--selected'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                />
              </div>

              {/* Body */}
              <div className={'cometchat-poll-bubble__option-body'}>
                {/* Content row: text + tail */}
                <div className={'cometchat-poll-bubble__option-content'}>
                  <div className={'cometchat-poll-bubble__option-text'}>
                    <bdi>{option.text}</bdi>
                  </div>
                  <div className={'cometchat-poll-bubble__option-tail'} aria-hidden="true">
                    {/* Voter avatars */}
                    {option.voters.length > 0 && (
                      <div className={'cometchat-poll-bubble__option-avatars'}>
                        {option.voters.map((voter, index) => {
                          const isLast = index === option.voters.length - 1;
                          return (
                            <div
                              key={index}
                              className={[
                                'cometchat-poll-bubble__option-avatar',
                                isLast ? 'cometchat-poll-bubble__option-avatar--last' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              style={{ zIndex: index }}
                            >
                              {voter.avatar ? (
                                <img
                                  src={voter.avatar}
                                  alt={voter.name}
                                  loading="lazy"
                                  decoding="async"
                                />
                              ) : (
                                <span className={'cometchat-poll-bubble__option-avatar-initials'}>
                                  {voter.name.charAt(0).toUpperCase()}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {/* Vote count, in the locale's digits ("٣" in Arabic), like the dates */}
                    <div className={'cometchat-poll-bubble__option-count'}>
                      {formatLocaleNumber(option.count, dateLocaleLanguage)}
                    </div>
                  </div>
                </div>

                {/* Progress bar */}
                <div
                  className={'cometchat-poll-bubble__option-progress'}
                  role="progressbar"
                  aria-valuenow={parseInt(option.percent)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={fillTemplate(getLocalizedString('accessibility_of_votes'), { percent: option.percent })}
                >
                  <div
                    className={'cometchat-poll-bubble__option-progress-bar'}
                    style={{ width: option.percent }}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>

        {/* Screen reader announcement */}
        <div aria-live="polite" aria-atomic="true" className={'cometchat-poll-bubble__sr-only'}>
          {announcement}
        </div>
      </div>
    </CometChatLayoutDirectionScope>
  );
};

CometChatPollBubble.displayName = 'CometChatPollBubble';

export default CometChatPollBubble;
